// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
// Portions derived from BrowserQuest (Little Workshop) and BrowserQuest-Asky, MPL-2.0.
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, version 3 of the License.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program. See the LICENSE file in the project root,
// or <https://www.gnu.org/licenses/>.

// Converted from AMD (define) + Class.extend to a native ES6 module/class.
import lang from './data/langdata.js';

// RANKINGS window. The data comes from the game server: CW_REQUEST 4 asks,
// WC_LEADERBOARD answers with, per category, the top 100 [name, value] rows
// plus this player's own rank and value (gameserver/js/world/leaderboard.js;
// the userserver rebuilds the list from the database every few minutes).
//
// Every name is player-controlled, so rows are built with .text(), never
// HTML strings.

const RECORDS_PER_PAGE = 10;

export default class LeaderboardHandler {
    constructor(game) {
        this.game = game;
        this.toggle = false;
        this.data = null; // { key: { top: [[name, value]], rank, value } }

        const self = this;
        this.jqLeaderboard = $('#leaderboard');
        this.jqLbSelect = $('#lbselect');
        this.jqLbIndex = $('#lbindex');
        this.jqLbData = $('#lbdata');

        $('#leaderboardclose').click(function () {
            self.show();
        });

        this.jqLbSelect.off('change').change(function () {
            self.jqLbIndex.val('');
            self.render(true);
        });
        this.jqLbIndex.off('change').change(function () {
            self.render(false);
        });
    }

    show() {
        this.toggle = !this.toggle;
        if (this.toggle) {
            this.jqLeaderboard.css('display', 'block');
            this.display();
        } else {
            this.jqLeaderboard.css('display', 'none');
        }
    }

    display() {
        const self = this;
        const client = this.game.client;
        if (!client) return;
        if (!this.data) this.renderMessage('Loading...');
        client.onLeaderboard(function (data) {
            self.receive(data);
        });
        client.sendLeaderboard();
    }

    // data: [[[key, top, myRank, myValue], ...]] (WC_LEADERBOARD)
    receive(data) {
        const categories = Array.isArray(data) ? data[0] : null;
        if (!Array.isArray(categories)) return;
        this.data = {};
        for (const c of categories) {
            if (!Array.isArray(c) || !Array.isArray(c[1])) continue;
            this.data[String(c[0])] = {
                top: c[1],
                rank: parseInt(c[2], 10) || 0,
                value: c[3]
            };
        }
        this.addAchievementOptions();
        this.render(true);
    }

    // One category per achievement ("ach<index>", gameserver
    // shared/js/leaderboardrank.js), ranked by its running total: added to the
    // CATEGORY list the first time the server sends them, named from lang.json
    // ACHIEVEMENTS_<index>_RANKING.
    addAchievementOptions() {
        const keys = Object.keys(this.data).filter((k) => /^ach\d+$/.test(k));
        if (keys.length === 0) return;
        let group = this.jqLbSelect.find('optgroup.lbachievements');
        if (group.length === 0) {
            group = $('<optgroup>', { class: 'lbachievements', label: 'Achievements' });
            this.jqLbSelect.append(group);
        }
        keys.sort((a, b) => parseInt(a.slice(3), 10) - parseInt(b.slice(3), 10));
        for (const key of keys) {
            if (this.jqLbSelect.find('option[value="' + key + '"]').length) continue;
            const n = key.slice(3);
            const name =
                (typeof lang !== 'undefined' && lang.data && lang.data['ACHIEVEMENTS_' + n + '_RANKING']) ||
                'Achievement ' + n;
            group.append($('<option>').val(key).text(name));
        }
    }

    renderMessage(text) {
        this.jqLbData.empty().append($('<p>').text(text));
        this.jqLbIndex.empty();
    }

    // jumpToPlayer: open on the page holding this player's row.
    render(jumpToPlayer) {
        if (!this.data) return;
        const cat = this.data[this.jqLbSelect.val()];
        if (!cat || cat.top.length === 0) {
            this.renderMessage('No rankings yet.');
            return;
        }

        const leaders = cat.top;
        const pagesCount = Math.ceil(leaders.length / RECORDS_PER_PAGE);
        let pageIndex = parseInt(this.jqLbIndex.val(), 10);
        if (jumpToPlayer || !(pageIndex > 0)) {
            pageIndex =
                cat.rank > 0 && cat.rank <= leaders.length
                    ? Math.floor((cat.rank - 1) / RECORDS_PER_PAGE) + 1
                    : 1;
        }
        pageIndex = Math.min(Math.max(pageIndex, 1), pagesCount);

        const recStart = (pageIndex - 1) * RECORDS_PER_PAGE;
        const recEnd = Math.min(leaders.length, recStart + RECORDS_PER_PAGE);

        const table = $('<table>').append(
            $('<tr>').append(
                $('<th>').text('Rank'),
                $('<th>').text('Name'),
                $('<th>').text('Score')
            )
        );
        for (let i = recStart; i < recEnd; ++i) {
            const leader = leaders[i];
            const row = $('<tr>').append(
                $('<td>').text(i + 1),
                $('<td>').text(String(leader[0])),
                $('<td>').text(String(leader[1]))
            );
            if (i + 1 === cat.rank) row.addClass('lbplayer');
            table.append(row);
        }
        this.jqLbData.empty().append(table);
        if (cat.rank > leaders.length) {
            this.jqLbData.append(
                $('<p>').text('Your rank: #' + cat.rank + ' (' + cat.value + ')')
            );
        }

        this.jqLbIndex.empty();
        for (let i = 1; i <= pagesCount; ++i) {
            this.jqLbIndex.append(
                $('<option>').val(i).text(i).prop('selected', i === pageIndex)
            );
        }
    }
}
