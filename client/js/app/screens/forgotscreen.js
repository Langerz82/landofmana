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

// Forgot password (#forgot_window), opened from the login form. The server
// e-mails a temporary password if the username and e-mail match an account.
import lang from '../../data/langdata.js';
import Utils from '../../utils.js';
import Screen from './screen.js';

export default class ForgotScreen extends Screen {
    constructor(app) {
        super(app, '#forgot_window');
        this.jqName = $('#forgot_name');
        this.jqEmail = $('#forgot_email');
        this.jqInfo = $('#forgotInfo');
        this.fields = [this.jqName, this.jqEmail];

        $('#forgot_submit').click(() => {
            if (app.userReady) this.submit();
        });
        $('#forgot_back').click(() => this.close());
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
        this.app.clearFormErrors();
        this.jqName.val(this.app.login.jqName.val());
        this.jqInfo.text('');
        this.app.login.jqWindow.hide();
        this.jqWindow.show();
        (this.jqName.val() ? this.jqEmail : this.jqName).focus();
    }

    // Back to the login form, keeping the username.
    close() {
        const login = this.app.login;
        this.app.clearFormErrors();
        if (this.jqName.val()) login.jqName.val(this.jqName.val());
        this.jqWindow.hide();
        login.jqWindow.show();
        login.jqWindow.focus();
    }

    // SEND
    submit() {
        const username = this.jqName.val().trim();
        const email = this.jqEmail.val().trim();
        if (!this.checkAccount(this.jqName, username, null, '')) return;
        if (!Utils.checkInputEmail(email)) {
            this.fail(this.jqEmail, 'EMAIL_REQUIRED');
            return;
        }
        this.app.userclient.sendForgotPassword(username.toLowerCase(), email);
    }

    // The same answer whether or not they matched an account.
    sent() {
        this.close();
        this.app.login.jqPassword.val('');
        this.app.login.jqInfo.text(lang.data['PASSWORD_RESET_SENT']);
    }
}
