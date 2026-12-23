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

// Account settings (#settings_window), opened from the character list: e-mail
// and new password, saved together by SAVE, and deleting the account
// (#remove_window).
import lang from '../../data/langdata.js';
import User from '../../userclient/user.js';
import Utils from '../../utils.js';
import { passwordProblem } from '../forms.js';
import Screen from './screen.js';

export default class SettingsScreen extends Screen {
    constructor(app) {
        super(app, '#settings_window');
        this.jqEmail = $('#settings_email');
        this.jqPassword = $('#settings_password');
        this.jqPassword2 = $('#settings_password2');
        this.jqSave = $('#settings_save');
        this.jqInfo = $('#settingsInfo');
        this.fields = [this.jqEmail, this.jqPassword, this.jqPassword2];

        this.savedEmail = ''; // the account's (UC_USER_INFO)
        this.sentEmail = ''; // the one SAVE sent
        this.pending = 0; // answers still to come for the last SAVE, one per change
        this.messages = []; // { text, error }: those that have

        this.jqSave.click(() => this.save());
        $('#settings_back').click(() => this.close());
        for (const field of this.fields) field.on('input', () => this.edited());
        this.onKeys({
            enter: () => {
                this.leaveInputs();
                this.save();
            },
            escape: () => this.close()
        });

        this.jqRemoveWindow = $('#remove_window');
        this.jqRemovePassword = $('#remove_password');
        this.jqRemoveConfirm = $('#remove_confirm');
        $('#settings_delete').click(() => this.openRemove());
        $('#user_close').click(() => this.closeRemove());
        $('#user_remove_back').click(() => this.closeRemove());
        $('#user_remove_confirm').click(() => this.remove());
        this.jqRemoveWindow.keydown((e) => {
            if (e.which !== 27) return;
            this.closeRemove();
            return false;
        });
    }

    open() {
        this.app.clearFormErrors();
        this.jqEmail.val(this.savedEmail);
        this.jqPassword.val('');
        this.jqPassword2.val('');
        this.pending = 0;
        this.messages = [];
        this.jqInfo.text('');
        this.updateSave();
        this.app.characters.jqWindow.hide();
        this.app.characters.jqSettings.hide();
        this.jqWindow.show();
        this.jqWindow.focus();
    }

    close() {
        this.app.clearFormErrors();
        this.jqPassword.val('');
        this.jqPassword2.val('');
        this.jqRemoveWindow.hide();
        this.jqWindow.hide();
        this.app.characters.jqWindow.show();
        this.app.characters.jqSettings.show();
        this.app.characters.jqWindow.focus();
    }

    // The lang.json key for why the new password can't be saved, or null.
    newPasswordProblem() {
        const password = this.jqPassword.val();
        const again = this.jqPassword2.val();
        if (password === '' && again === '') return null;
        return passwordProblem(password) || (password === again ? null : 'PASSWORD_MISMATCH');
    }

    emailChanged() {
        return this.jqEmail.val().trim() !== this.savedEmail;
    }

    // SAVE is enabled when there's something to save, a new password (if any)
    // is valid and typed twice, and the last SAVE has been answered.
    updateSave() {
        const changed = this.emailChanged() || this.jqPassword.val() !== '' || this.jqPassword2.val() !== '';
        const canSave = this.pending === 0 && changed && !this.newPasswordProblem();
        this.jqSave.toggleClass('disabled', !canSave);
    }

    // An edit clears the last SAVE's messages and, once the second password has
    // been started, shows why the new one can't be saved yet.
    edited() {
        this.updateSave();
        this.messages = [];
        this.app.clearFormErrors();
        const problem = this.jqPassword2.val() !== '' && this.newPasswordProblem();
        this.jqInfo.text(problem ? lang.data[problem] : '');
    }

    // SAVE sends whatever changed. Each change gets its own answer (answered()).
    save() {
        if (this.jqSave.hasClass('disabled') || !this.app.user) return;
        const email = this.jqEmail.val().trim();
        const password = this.jqPassword.val();
        const emailChanged = this.emailChanged();
        this.app.clearFormErrors();
        this.jqInfo.text('');
        if (emailChanged && email !== '' && !Utils.checkInputEmail(email)) {
            this.fail(this.jqEmail, 'EMAIL_INVALID');
            return;
        }

        this.messages = [];
        this.pending = (emailChanged ? 1 : 0) + (password !== '' ? 1 : 0);
        this.updateSave();
        if (emailChanged) {
            this.sentEmail = email; // '' removes it
            this.app.userclient.sendUpdateEmail(email);
        }
        if (password !== '') {
            const user = new User(this.app.userclient, this.app.user.username, password);
            this.app.userclient.sendChangePassword(user.hash);
        }
    }

    emailSaved() {
        this.savedEmail = this.sentEmail;
        this.answered(this.savedEmail ? 'EMAIL_UPDATED' : 'EMAIL_REMOVED');
    }

    passwordSaved() {
        // The server logged out every remembered device: remember this one again.
        if (this.app.login.savedLogin) this.app.userclient.sendMakeLoginToken();
        this.jqPassword.val('');
        this.jqPassword2.val('');
        this.answered('PASSWORD_CHANGED');
    }

    // Adds one answer's text to those under the form. errorField: what to mark,
    // for a failure.
    answered(key, errorField) {
        this.pending = Math.max(0, this.pending - 1);
        this.messages.push({ text: lang.data[key], error: !!errorField });
        if (errorField) errorField.addClass('field-error');

        this.jqInfo.empty();
        for (const m of this.messages)
            $('<div/>', { class: m.error ? 'validation-error' : '', text: m.text }).appendTo(this.jqInfo);
        if (this.pending === 0) this.updateSave();
    }

    // ---- Deleting the account

    openRemove() {
        this.app.clearFormErrors();
        this.jqRemovePassword.val('');
        this.jqRemoveConfirm.val('');
        this.jqInfo.text('');
        this.jqWindow.hide();
        this.jqRemoveWindow.show();
        this.jqRemovePassword.focus();
    }

    closeRemove() {
        this.jqRemovePassword.val('');
        this.jqRemoveConfirm.val('');
        this.jqRemoveWindow.hide();
        this.jqWindow.show();
        this.jqWindow.focus();
    }

    // The server answers (removed_user_ok / removed_user_fail) and closes the
    // connection.
    remove() {
        if (this.jqRemoveConfirm.val() !== 'YES') return;
        // FIX: a password that can't be right was refused behind this window,
        // which then closed and left a blank page.
        const password = this.jqRemovePassword.val();
        if (passwordProblem(password)) {
            this.jqRemovePassword.addClass('field-error').focus();
            return;
        }
        this.jqRemovePassword.removeClass('field-error');
        if (!confirm('DANGER - Remove your account PERMANENTLY?')) return;
        if (!confirm('DANGER - Are you really sure to remove your account FOREVER?')) return;
        // FIX: used the login form's username, which is empty after registering.
        const user = this.app.setUser(this.app.user.username, password);
        this.app.userclient.sendRemoveUser(user);
        this.jqRemoveWindow.hide();
    }
}
