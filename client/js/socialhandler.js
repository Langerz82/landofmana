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
/* global Utils */

export default class SocialHandler {
    constructor(game) {
        const self = this;

        this.game = game;
        this.toggle = false;

        this.jqPartyLeave = $('#partyleave');
        this.jqPartyNames = $('#partynames');
        this.jqGuildLeave = $('#guildleave');
        this.jqGuildNames = $('#guildnames');
        this.jqSocialWindow = $('#socialwindow');
        this.jqSocialConfirmTitle = $('#socialconfirmtitle');
        this.jqSocialConfirm = $('#socialconfirm');
        this.jqSocialConfirmYes = $('#socialconfirmyes');
        this.jqSocialConfirmNo = $('#socialconfirmno');

        this.partymembers = [];
        this.jqPartyLeave.click(function (event) {
            self.game.client.sendPartyLeave();
            self.jqPartyNames.html('');
            self.show();
        });
        const jqPartyClose = $('#partyclose');
        jqPartyClose.click(function (e) {
            self.show();
        });

        this.guildmembers = [];
        this.jqGuildLeave.click(function (event) {
            self.game.client.sendLeaveGuild();
            self.jqGuildNames.html('');
            self.show();
        });
        const jqSocialClose = $('#socialclose');
        jqSocialClose.click(function (e) {
            self.show();
        });
    }

    inviteParty(invitee) {
        const self = this;

        // .text(): player names are never parsed as HTML
        this.jqSocialConfirmTitle.text('Party ' + invitee.name + '?');

        this.jqSocialConfirm.show();
        // FIX: missing .off() before rebinding meant repeated party invites stacked duplicate click handlers on #socialconfirmyes,
        // sending sendPartyInvite() multiple times per click; unbind first like #socialconfirmno already does
        this.jqSocialConfirmYes.off().on('click', function (event) {
            self.game.client.sendPartyInvite(invitee.name, 1);
            self.jqSocialConfirm.hide();
        });
        this.jqSocialConfirmNo.off().on('click', function (event) {
            self.game.client.sendPartyInvite(invitee.name, 2);
            self.jqSocialConfirm.hide();
        });

        setTimeout(function () {
            self.jqSocialConfirm.hide();
        }, 10000);
    }

    inviteGuild(guildId, guildName, invitorName) {
        const self = this;

        // .text(): guild names are never parsed as HTML
        this.jqSocialConfirmTitle.text('Join Guild ' + guildName + '?');

        this.jqSocialConfirm.show();
        // FIX: missing .off() before rebinding meant repeated guild invites stacked duplicate click handlers,
        // sending sendGuildInviteReply() multiple times per click
        this.jqSocialConfirmYes.off().on('click', function (event) {
            self.game.client.sendGuildInviteReply(guildId, true);
            self.jqSocialConfirm.hide();
        });
        this.jqSocialConfirmNo.off().on('click', function (event) {
            self.game.client.sendGuildInviteReply(guildId, false);
            self.jqSocialConfirm.hide();
        });

        setTimeout(function () {
            self.jqSocialConfirm.hide();
        }, 10000);
    }

    show() {
        this.toggle = !this.toggle;
        if (this.toggle) {
            this.displayParty();
            this.displayGuild();
            this.jqSocialWindow.css('display', 'block');
        } else {
            this.jqSocialWindow.css('display', 'none');
        }
    }
    setPartyMembers(members) {
        this.partymembers = members;
        this.displayParty();
    }

    setGuildMembers(members) {
        this.guildmembers = members;
        this.displayGuild();
    }

    displayParty() {
        if (this.partymembers.length <= 1) {
            this.jqPartyNames.html('No party.');
            return;
        } else {
            this.jqPartyLeave.show();
        }

        this.jqPartyNames.empty().append(this.memberTable(this.partymembers));
    }

    displayGuild() {
        if (this.guildmembers.length <= 0) {
            this.jqGuildNames.html('No guild.');
            return;
        } else {
            this.jqGuildLeave.show();
        }

        this.jqGuildNames.empty().append(this.memberTable(this.guildmembers));
    }

    // Member list table; names are player-controlled, so cells use .text().
    // The first member is the leader.
    memberTable(members) {
        const table = $('<table>').append($('<tr>').append($('<th>').text('Name')));
        members.forEach(function (name, i) {
            table.append(
                $('<tr>').append($('<td>').text(String(name) + (i === 0 ? ' (L)' : '')))
            );
        });
        return table;
    }

    isPartyLeader(name) {
        return name === this.partymembers[0];
    }

    isPartyMember(name) {
        return this.partymembers.indexOf(name) > -1;
    }

    isGuildLeader(name) {
        return name === this.guildmembers[0];
    }

    isGuildMember(name) {
        return this.guildmembers.indexOf(name) > -1;
    }
}
