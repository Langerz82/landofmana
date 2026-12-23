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

// Create account (#register_window), opened by REGISTER on the welcome window.
// Also SAVE ACCOUNT: opened from the character list of a guest account, to
// give that account a name and password instead of making a new one.
import lang from '../../data/langdata.js';
import User from '../../userclient/user.js';
import Utils from '../../utils.js';
import { clearErrorsOnEdit } from '../forms.js';
import Screen from './screen.js';
/* global localforage */

const cleanCode = (code) => code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

export default class RegisterScreen extends Screen {
    constructor(app) {
        super(app, '#register_window');
        this.jqHeading = $('#registerHeading');
        this.jqName = $('#register_name');
        this.jqPassword = $('#register_password');
        this.jqPassword2 = $('#register_password2');
        this.jqEmail = $('#register_email');
        this.jqInvite = $('#register_invite');
        this.jqInviteLabel = $('#lbl_register_invite');
        this.jqInviteLink = $('#register_invite_link');
        this.jqAgree = $('#register_agree');
        this.jqSubmit = $('#register_submit');
        this.jqInfo = $('#registerInfo');
        this.fields = [this.jqName, this.jqPassword, this.jqPassword2, this.jqEmail, this.jqInvite];

        // From an invite link: the friend who sent it gets gems once it's used
        // (userserver/js/invites.js).
        this.inviteCode = '';
        this.savingGuest = false; // open as SAVE ACCOUNT
        this.guestSave = null; // { username, password, hash } while that's being answered

        this.jqSubmit.click(() => {
            if (app.userReady && !this.jqSubmit.hasClass('disabled')) this.submit();
        });
        $('#register_back').click(() => this.close());
        this.jqInviteLink.click(() => this.updateInviteRow(true));
        this.jqAgree.change(() => {
            this.jqAgree.removeClass('field-error');
            this.updateSubmit();
        });
        this.onKeys({
            enter: () => {
                if (!app.userReady) return;
                this.leaveInputs();
                this.submit();
            },
            escape: () => this.close()
        });
    }

    open() {
        const login = this.app.login;
        this.app.clearFormErrors();
        this.reset(login.jqName.val(), 'REGISTER_EMAIL_HINT');
        login.jqWindow.hide();
        login.jqContinueWindow.hide();
        this.jqWindow.show();
        (this.jqName.val() ? this.jqPassword : this.jqName).focus();
    }

    openForGuest() {
        this.app.clearFormErrors();
        this.savingGuest = true;
        this.jqHeading.text(lang.data['GUEST_SAVE_ACCOUNT']);
        this.jqSubmit.text('SAVE');
        this.jqEmail.val('');
        this.reset('', 'GUEST_UPGRADE_INFO');
        this.app.characters.jqWindow.hide();
        this.app.characters.jqSettings.hide();
        this.app.characters.jqInvite.hide();
        this.jqWindow.show();
        this.jqName.focus();
    }

    reset(name, info) {
        this.jqName.val(name);
        this.jqPassword.val('');
        this.jqPassword2.val('');
        this.jqInvite.val(this.inviteCode);
        this.jqAgree.prop('checked', false);
        this.updateSubmit();
        this.updateInviteRow(false);
        this.jqInfo.text(lang.data[info]);
    }

    // Back to where it was opened from.
    close() {
        this.app.clearFormErrors();
        this.jqPassword.val('');
        this.jqPassword2.val('');
        if (this.savingGuest) {
            this.savingGuest = false;
            this.jqHeading.text('NEW ACCOUNT');
            this.jqSubmit.text('CREATE');
            this.jqInfo.text('');
            this.app.characters.open();
            this.app.characters.jqWindow.focus();
            return;
        }
        if (this.jqName.val()) this.app.login.jqName.val(this.jqName.val());
        this.app.login.open();
    }

    // Greyed out until the Terms / Privacy box is ticked.
    updateSubmit() {
        this.jqSubmit.toggleClass('disabled', !this.jqAgree.is(':checked'));
    }

    // The invite code's row only when there's a code, or it's asked for;
    // otherwise just the link that opens it.
    updateInviteRow(open) {
        const show = open || !!this.jqInvite.val();
        this.jqInvite.toggle(show);
        this.jqInviteLabel.toggle(show);
        this.jqInviteLink.toggle(!show);
        if (open) this.jqInvite.focus();
    }

    // What's been typed, or null after showing what's wrong with it.
    read() {
        const form = {
            username: this.jqName.val().trim(),
            password: this.jqPassword.val(),
            email: this.jqEmail.val().trim(),
            inviteCode: cleanCode(this.jqInvite.val())
        };
        if (!this.checkAccount(this.jqName, form.username, this.jqPassword, form.password)) return null;
        if (form.password === '') this.fail(this.jqPassword, 'PASSWORD_LENGTH');
        else if (form.password !== this.jqPassword2.val()) this.fail(this.jqPassword2, 'PASSWORD_MISMATCH');
        else if (form.email !== '' && !Utils.checkInputEmail(form.email)) this.fail(this.jqEmail, 'EMAIL_INVALID');
        // Not in shared/data/lang.json: that file is part of the shared hash the
        // game server checks.
        else if (!this.jqAgree.is(':checked'))
            this.app.showFormError(this.jqAgree, 'Please tick the box to agree to the Terms and Privacy Policy.');
        else return form;
        return null;
    }

    // CREATE, or SAVE for a guest
    submit() {
        if (this.savingGuest) {
            this.saveGuest();
            return;
        }
        const form = this.read();
        if (!form) return;
        const user = this.app.setUser(form.username, form.password);
        user.email = form.email;
        // The server checks it: a bad one just isn't rewarded.
        user.inviteCode = form.inviteCode;
        this.app.login.wantToken = false; // this form has no "Remember me"
        this.app.userclient.sendCreateUser(user);
    }

    saveGuest() {
        if (this.guestSave || !this.app.loggedIn || !this.app.isGuest) return;
        const form = this.read();
        if (!form) return;
        if (/^guest[a-z0-9]{8}$/i.test(form.username)) {
            this.fail(this.jqName, 'GUEST_NAME_RESERVED');
            return;
        }
        const user = new User(this.app.userclient, form.username, form.password);
        this.guestSave = { username: user.username, password: form.password, hash: user.hash };
        this.app.userclient.sendUpgradeGuest(user.username, user.hash, form.email, form.inviteCode);
    }

    // SAVE ACCOUNT worked: username is the account's new name. The guest login
    // on this device is no longer needed.
    guestSaved(username) {
        if (this.app.user) Object.assign(this.app.user, this.guestSave);
        this.app.isGuest = false;
        this.app.login.setGuest(null);
        this.app.login.forgetSavedLogin(false);
        localforage.setItem('user_name', username);
        this.app.login.jqName.val(username);
        this.forgetInviteCode(); // sent with the request
        this.close();
        this.app.characters.jqInfo.text(lang.data['GUEST_UPGRADED'].format([username]));
    }

    // The username is taken. triesLeft: 0 when the server has closed the connection.
    nameTaken(triesLeft) {
        const form = this.isOpen() ? this : this.app.login;
        if (triesLeft > 0) {
            const text = lang.data['USERNAME_TAKEN_TRIES'].format([triesLeft, triesLeft === 1 ? '' : 's']);
            this.app.showFormError(form.jqName, text);
        } else {
            this.app.closedBecause('USERNAME_LOCKED_OUT');
        }
        clearErrorsOnEdit(form.fields);
    }

    // An invite link's code (?invite=CODE) is kept on this device, so it's still
    // there for SAVE ACCOUNT after playing as a guest, or if the page is reloaded.
    readInviteCode() {
        const code = cleanCode(new URLSearchParams(window.location.search).get('invite') || '').slice(0, 20);
        if (code) {
            this.inviteCode = code;
            this.jqInvite.val(code);
            localforage.setItem('invite_code', code);
            return;
        }
        localforage.getItem('invite_code', (err, saved) => {
            if (!saved) return;
            this.inviteCode = String(saved);
            if (!this.jqInvite.val()) this.jqInvite.val(this.inviteCode);
        });
    }

    forgetInviteCode() {
        this.inviteCode = '';
        localforage.removeItem('invite_code');
    }
}
