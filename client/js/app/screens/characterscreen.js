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

// The character list (#player_window), once logged in: PLAY one, or CREATE
// another. The SETTINGS, INVITE and (for a guest) SAVE ACCOUNT buttons are here.
import lang from '../../data/langdata.js';
import Types from '../../../shared/js/gametypes.js';
import { PlayerSummary } from '../../userclient/user.js';
import { clearErrorsOnEdit, playerNameProblem } from '../forms.js';
import Screen from './screen.js';
/* global localforage */

export default class CharacterScreen extends Screen {
    constructor(app) {
        super(app, '#player_window');
        this.jqSelect = $('#player_select');
        this.jqSelectLabel = $('#lbl_player_select');
        this.jqServer = $('#player_server');
        this.jqPlay = $('#player_load');
        this.jqCreate = $('#player_create');
        this.jqCreateForm = $('#player_create_form');
        this.jqName = $('#player_name');
        this.jqInfo = $('#player_window .validation-summary');
        this.jqSaveGuest = $('#player_save');
        this.jqSettings = $('#user_settings');
        this.jqInvite = $('#user_invite');
        this.fields = [this.jqName];

        // Lower-cased names the server said are taken (they're unique whatever
        // their case): CREATE stays disabled while the field holds one.
        this.takenNames = new Set();
        this.sentName = '';

        this.jqCreateForm.hide();
        this.jqPlay.hide();
        this.jqCreate.show();
        this.updateCreate();

        this.jqSelect.change(() => {
            this.jqPlay.show();
            this.jqCreateForm.hide();
            this.updateCreate();
        });
        this.jqName.on('input', () => this.updateCreate());
        this.jqPlay.click(() => {
            if (!this.isBusy()) this.play();
        });
        this.jqCreate.click(() => {
            if (this.isBusy() || this.jqCreate.hasClass('disabled')) return;
            if (this.jqCreateForm.is(':visible')) this.create();
            if (this.jqName.val() === '') {
                this.showCreate();
                this.jqName.focus();
            }
        });
        // BACK from creating another character
        $('#player_cancel').click(() => {
            if (this.jqCreate.hasClass('loading')) return;
            app.clearFormErrors();
            this.jqName.val('');
            this.showList();
        });
        this.jqSettings.click(() => app.settings.open());
        this.jqInvite.click(() => app.invite.open());
        this.jqSaveGuest.click(() => app.register.openForGuest());
        this.onKeys({
            enter: () => {
                this.leaveInputs();
                if (this.jqCreateForm.is(':visible')) this.create();
                else if (this.jqPlay.is(':visible')) this.play();
            }
        });
    }

    // Logged in, or back from another window.
    open() {
        const { login, register, forgot, settings, invite } = this.app;
        for (const screen of [login, register, forgot, settings, invite]) screen.jqWindow.hide();
        login.jqContinueWindow.hide();
        login.continueMode = null;
        this.app.jqAboutButton.hide();
        this.jqWindow.show();
        this.jqSettings.show();
        this.jqInvite.show();
        this.updateGuest();
    }

    // The account's characters (user.playerSum), just after logging in.
    fill(user) {
        const characters = user.playerSum;
        characters.forEach((ps, i) => {
            this.jqSelect.append(new Option(ps.name + ' Lv' + Types.getLevel(ps.exp), i));
        });
        this.open();
        this.jqSelect.focus();
        if (characters.length === 0) {
            this.showCreate();
            return;
        }

        this.jqSelect.find('option').last().attr('selected', true);
        this.showList();
        // Rather the one last played on this device, if it's still there.
        localforage
            .getItem('last_player_' + user.username)
            .then((last) => {
                const i = last ? characters.findIndex((ps) => ps.name === last) : -1;
                if (i >= 0) this.jqSelect.val(String(i));
            })
            .catch(() => {});
    }

    // worlds: [index, name, players, most players, ...]
    fillWorlds(worlds) {
        // No World row when there's nothing to choose (menu.css one-world).
        this.jqWindow.toggleClass('one-world', worlds.length <= 4);
        for (let i = 0; i < worlds.length; i += 4)
            this.jqServer.append(new Option(worlds[i + 1] + ' ' + worlds[i + 2] + '/' + worlds[i + 3], worlds[i]));
    }

    showList() {
        this.jqPlay.show();
        this.jqSelect.show();
        this.jqSelectLabel.show();
        this.jqCreateForm.hide();
        this.jqWindow.removeClass('creating-more');
        this.updateCreate();
    }

    // The create form. An account that already has characters gets BACK
    // (menu.css creating-more).
    showCreate() {
        const user = this.app.user;
        this.jqPlay.hide();
        this.jqSelect.hide();
        this.jqSelectLabel.hide();
        this.jqCreateForm.show();
        this.jqWindow.toggleClass('creating-more', !!user && user.playerSum.length > 0);
        this.updateCreate();
    }

    // A guest account has SAVE ACCOUNT instead of SETTINGS and INVITE.
    updateGuest() {
        const guest = !!this.app.isGuest;
        this.jqSaveGuest.toggle(guest);
        this.jqWindow.toggleClass('guest', guest); // taller, see menu.css
        if (guest) {
            this.jqSettings.hide();
            this.jqInvite.hide();
            this.jqInfo.text(lang.data['GUEST_NOTICE']);
        }
    }

    canCreate() {
        const name = (this.jqName.val() || '').trim();
        return name !== '' && !this.takenNames.has(name.toLowerCase());
    }

    // CREATE is disabled while the form is open with a name that can't be sent.
    // (With the form closed, CREATE opens it.)
    updateCreate() {
        // Not :visible: the whole window may still be hidden.
        const formOpen = this.jqCreateForm.css('display') !== 'none';
        this.jqCreate.toggleClass('disabled', formOpen && !this.canCreate());
    }

    // PLAY or CREATE is being answered.
    isBusy() {
        return this.jqPlay.hasClass('loading') || this.jqCreate.hasClass('loading');
    }

    setBusy(busy) {
        this.jqPlay.toggleClass('loading', busy);
        this.jqCreate.toggleClass('loading', busy);
    }

    // PLAY
    play() {
        this.setBusy(true);
        const world = parseInt(this.jqServer.val());
        const index = parseInt(this.jqSelect.val());
        this.app.userclient.sendLoginPlayer(world, index);
        this.enterWorld(world, this.app.user.playerSum[index]);
    }

    // CREATE
    create() {
        if (!this.canCreate()) return;
        const name = this.jqName.val();
        this.app.clearFormErrors();
        // FIX: checked only after marking the buttons busy, so a name that's too
        // short left PLAY, CREATE and BACK dead until the page was reloaded.
        const problem = playerNameProblem(name);
        if (problem) {
            this.fail(this.jqName, problem);
            return;
        }
        this.setBusy(true);
        const world = parseInt(this.jqServer.val());
        this.sentName = name;
        this.app.userclient.sendCreatePlayer(world, name);
        this.enterWorld(world, new PlayerSummary(this.app.user.playerSum.length, { name }));
    }

    enterWorld(world, character) {
        if (!character) return;
        const user = this.app.user;
        if (character.name && user.username)
            localforage.setItem('last_player_' + user.username, String(character.name));
        this.app.startGame(world, character);
    }

    // The name was refused. The buttons stay busy until it's edited: sending
    // the same one again would only get the same answer.
    nameRefused(key, taken) {
        if (taken && this.sentName) this.takenNames.add(this.sentName.trim().toLowerCase());
        this.fail(this.jqName, key);
        clearErrorsOnEdit(this.fields, () => this.setBusy(false));
        this.updateCreate();
    }

    // The request failed for another reason: let the player try again.
    ready() {
        this.setBusy(false);
        this.updateCreate();
    }
}
