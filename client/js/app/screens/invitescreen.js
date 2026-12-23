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

// Invite a friend (#invite_window), opened from the character list of an
// account that isn't a guest's. SEND asks the user server for an invite link,
// which it e-mails to the friend if an e-mail is given.
import lang from '../../data/langdata.js';
import Utils from '../../utils.js';
import Screen from './screen.js';

export default class InviteScreen extends Screen {
    constructor(app) {
        super(app, '#invite_window');
        this.jqText = $('#invite_text');
        this.jqEmail = $('#invite_email');
        this.jqSend = $('#invite_send');
        this.jqLink = $('#invite_link');
        this.jqCopy = $('#invite_copy');
        this.jqInfo = $('#inviteInfo');
        this.jqMore = $('#invite_more');
        this.fields = [this.jqEmail];

        this.pending = false; // SEND is being answered
        this.rewardGems = 1000; // for each friend who joins (UC_USER_INFO)

        this.jqSend.click(() => this.send());
        this.jqCopy.click(() => this.copy());
        this.jqLink.on('focus click', function () {
            this.select();
        });
        $('#invite_back').click(() => this.close());
        this.onKeys({
            enter: () => {
                this.leaveInputs();
                this.send();
            },
            escape: () => this.close()
        });
    }

    open() {
        if (this.app.isGuest) return;
        const characters = this.app.characters;
        this.app.clearFormErrors();
        this.jqText.text(lang.data['INVITE_INFO'].format([String(this.rewardGems)]));
        this.jqEmail.val('');
        this.jqInfo.text('');
        this.jqLink.val('');
        this.hideLink();
        this.jqSend.toggleClass('disabled', this.pending);
        characters.jqWindow.hide();
        characters.jqSettings.hide();
        characters.jqInvite.hide();
        this.jqWindow.show();
        this.jqEmail.focus();
    }

    close() {
        const characters = this.app.characters;
        this.app.clearFormErrors();
        this.jqWindow.hide();
        characters.jqWindow.show();
        characters.jqSettings.show();
        characters.jqInvite.show();
        characters.updateGuest();
    }

    hideLink() {
        this.jqLink.prop('hidden', true);
        this.jqCopy.prop('hidden', true);
        this.jqMore.text('');
    }

    // The e-mail is optional: without one, it's just a link.
    send() {
        if (this.pending || !this.app.loggedIn || this.app.isGuest) return;
        this.app.clearFormErrors();
        const email = this.jqEmail.val().trim();
        if (email !== '' && !Utils.checkInputEmail(email)) {
            this.fail(this.jqEmail, 'EMAIL_INVALID');
            return;
        }
        this.pending = true;
        this.jqSend.addClass('disabled');
        this.jqInfo.text('');
        this.app.userclient.sendInvite(email);
    }

    // mailed: whether the e-mail, if one was given, could be sent.
    sent(code, link, left, mailed) {
        this.done();
        const email = this.jqEmail.val().trim();
        const info = !email ? 'INVITE_SENT_LINK' : mailed ? 'INVITE_SENT_MAIL' : 'INVITE_MAIL_FAILED';
        this.jqInfo.text(lang.data[info]);
        this.jqLink.val(link).prop('hidden', false);
        this.jqCopy.prop('hidden', false);
        this.jqMore.text(lang.data['INVITE_CODE'].format([code]) + '\n' + lang.data['INVITE_LEFT'].format([left]));
        this.jqEmail.val('');
    }

    // The e-mail was refused.
    badEmail(key) {
        this.done();
        this.hideLink();
        this.fail(this.jqEmail, key);
    }

    failed(key, args) {
        this.done();
        this.hideLink();
        this.jqInfo.text(lang.data[key].format(args || []));
    }

    done() {
        this.pending = false;
        this.jqSend.removeClass('disabled');
    }

    copy() {
        const link = this.jqLink.val();
        if (!link) return;
        const copied = () => this.jqMore.text(lang.data['INVITE_COPIED']);
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(link).then(copied, () => this.jqLink.focus().select());
            return;
        }
        this.jqLink.focus().select();
        try {
            if (document.execCommand('copy')) copied();
        } catch (e) {
            // Selected - the player can copy it themselves.
        }
    }
}
