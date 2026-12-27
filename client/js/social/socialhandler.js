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

// How long an invite waits for its answer.
const INVITE_SHOW_MS = 10 * 1000;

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
        this.jqSocialTitle = $('#socialtitle');
        this.jqParty = $('#party');
        this.jqGuild = $('#guild');
        this.section = 'party';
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

        // Guild state comes from the server (WC_GUILD 1, see
        // clientcallbackssocial.js onGuild): guildmembers are names, leader
        // first; guildOnline holds whether each one is online.
        this.guildId = 0;
        this.guildName = '';
        this.guildmembers = [];
        this.guildOnline = [];
        this.guildInvite = null; // { guildId, guildName, inviter, time }
        this.jqGuildLeave.click(function (event) {
            self.game.client.sendLeaveGuild();
            self.show();
        });
        const jqSocialClose = $('#socialclose');
        jqSocialClose.click(function (e) {
            self.hide();
        });
    }

    // An invite that isn't answered goes away after a while: the one showing now,
    // not one that came after it.
    hideInviteLater() {
        clearTimeout(this.inviteTimer);
        this.inviteTimer = setTimeout(() => this.jqSocialConfirm.hide(), INVITE_SHOW_MS);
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

        this.hideInviteLater();
    }

    inviteGuild(guildId, guildName, invitorName) {
        const self = this;

        // Also answerable with "/guild accept yes|no" for a minute (the
        // server's limit), after this prompt has closed.
        this.guildInvite = {
            guildId: guildId,
            guildName: guildName,
            inviter: invitorName,
            time: Date.now()
        };
        if (this.game.chathandler) {
            this.game.chathandler.addNotification(
                invitorName + ' invited you to the guild ' + guildName +
                    '. Type /guild accept yes or /guild accept no.'
            );
        }

        // .text(): guild names are never parsed as HTML
        this.jqSocialConfirmTitle.text('Join Guild ' + guildName + '?');

        this.jqSocialConfirm.show();
        // FIX: missing .off() before rebinding meant repeated guild invites stacked duplicate click handlers,
        // sending sendGuildInviteReply() multiple times per click
        this.jqSocialConfirmYes.off().on('click', function (event) {
            self.game.client.sendGuildInviteReply(guildId, true);
            self.guildInvite = null;
            self.jqSocialConfirm.hide();
        });
        this.jqSocialConfirmNo.off().on('click', function (event) {
            self.game.client.sendGuildInviteReply(guildId, false);
            self.guildInvite = null;
            self.jqSocialConfirm.hide();
        });

        this.hideInviteLater();
    }

    // section: 'party' or 'guild' -- the menu's PARTY / GUILD entries (both
    // under the SOCIAL group) open this window on that section. Pressing the
    // entry that is already showing closes it; no section toggles the window.
    show(section) {
        if (this.toggle && (section === undefined || section === this.section)) {
            this.hide();
            return;
        }
        if (section) this.section = section;
        const guild = this.section === 'guild';
        this.jqSocialTitle.text(guild ? 'GUILD' : 'PARTY');
        this.jqParty.toggle(!guild);
        this.jqGuild.toggle(guild);
        this.displayParty();
        this.displayGuild();
        this.toggle = true;
        this.jqSocialWindow.css('display', 'block');
    }

    hide() {
        this.toggle = false;
        this.jqSocialWindow.css('display', 'none');
    }
    setPartyMembers(members) {
        this.partymembers = members;
        this.displayParty();
    }

    // members: [{ name, online }], leader first. id 0 = not in a guild.
    setGuild(id, name, members) {
        this.guildId = id;
        this.guildName = id ? name : '';
        this.guildmembers = id ? members.map((m) => m.name) : [];
        this.guildOnline = id ? members.map((m) => m.online) : [];
        if (id) this.guildInvite = null;
        this.displayGuild();
    }

    hasGuild() {
        return this.guildId > 0;
    }

    // The invite still answerable, or null.
    pendingGuildInvite() {
        const inv = this.guildInvite;
        if (inv && Date.now() - inv.time < 60000) return inv;
        this.guildInvite = null;
        return null;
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
        if (!this.hasGuild() || this.guildmembers.length <= 0) {
            this.jqGuildNames.text('No guild. Type /guild create <name> to found one (1000 gold).');
            this.jqGuildLeave.hide();
            return;
        }
        this.jqGuildLeave.show();

        const online = this.guildOnline;
        const count = online.filter(Boolean).length;
        // .text(): guild and player names are never parsed as HTML
        const title = $('<div>').text(
            this.guildName + ' (' + count + '/' + this.guildmembers.length + ' online)'
        );
        const table = this.memberTable(this.guildmembers);
        table.find('td').each(function (i) {
            if (!online[i]) $(this).css('opacity', 0.5);
        });
        this.jqGuildNames.empty().append(title, table);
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
