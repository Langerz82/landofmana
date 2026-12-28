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

// The first windows, before logging in:
// - Continue (#start_window), on a device that remembers a login (CONTINUE
//   logs in with its remember-me token) or has a guest account (CONTINUE plays
//   it). Its link opens the next one.
// - Welcome (#user_window): PLAY NOW (guest), LOGIN, REGISTER. LOGIN turns it
//   into the login form (class "login-mode", menu.css).
import lang from '../../data/langdata.js';
import Screen from './screen.js';
/* global localforage */

// PLAY NOW: guest accounts are "guest" + 8 lowercase letters/digits (the
// userserver checks the same shape, userserver/js/user.js GUEST_NAME_RE) with a
// random password. Both are kept on this device (localforage guest_name /
// guest_pw) - they're all that gets the player back into the account until it's
// saved with SAVE ACCOUNT.
const GUEST_NAME_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const GUEST_PW_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function randomChars(chars, count) {
    const values = new Uint32Array(count);
    window.crypto.getRandomValues(values);
    let out = '';
    for (let i = 0; i < count; i++) out += chars[values[i] % chars.length];
    return out;
}

const makeGuestName = () => 'guest' + randomChars(GUEST_NAME_CHARS, 8);
const makeGuestPassword = () => randomChars(GUEST_PW_CHARS, 24);

export default class LoginScreen extends Screen {
    constructor(app) {
        super(app, '#user_window');
        this.jqHeading = $('#userHeading');
        this.jqName = $('#user_name');
        this.jqPassword = $('#user_password');
        this.jqRemember = $('#user_remember');
        this.jqInfo = $('#loginInfo');
        this.jqSubmit = $('#user_load');
        this.jqGuest = $('#user_guest');
        this.jqRegister = $('#user_register');
        this.fields = [this.jqName, this.jqPassword];

        this.jqContinueWindow = $('#start_window');
        this.jqContinueText = $('#start_text');
        this.jqContinue = $('#start_continue');
        this.jqContinueOther = $('#start_other');
        this.jqContinueInfo = $('#startInfo');

        this.continueMode = null; // 'login' / 'guest' while the continue window is up
        this.savedLogin = null; // { name, token }: this device's remembered login
        this.wantToken = false; // "Remember me": ask for a token once logged in
        this.guest = null; // { name, pw }: this device's guest account
        this.guestPending = false; // a guest login or new guest is being answered
        this.guestCreating = false; // ... and it's a new one

        this.jqSubmit.click(() => {
            if (!this.jqSubmit.hasClass('loading')) this.submit();
        });
        this.jqGuest.click(() => {
            if (!this.jqGuest.hasClass('loading')) this.playAsGuest();
        });
        this.jqRegister.click(() => {
            if (!this.jqRegister.hasClass('loading')) app.register.open();
        });
        $('#user_forgot').click(() => app.forgot.open());
        $('#user_login_open').click(() => this.showForm(true));
        $('#user_login_back').click(() => this.showForm(false));
        this.jqContinue.click(() => this.continue());
        this.jqContinueOther.click(() => this.leaveContinue());

        this.jqContinueWindow.keydown((e) => {
            if (e.which !== 13 || Screen.pressesFocused(e)) return;
            this.continue();
            return false;
        });
        this.jqWindow.keydown((e) => {
            if (e.which !== 13 || !app.userReady || Screen.pressesFocused(e)) return;
            this.leaveInputs();
            // Enter on the three buttons means PLAY NOW; on the login form, log in.
            if (this.jqWindow.hasClass('login-mode')) this.submit();
            else if (!this.jqGuest.hasClass('loading')) this.playAsGuest();
            return false;
        });
    }

    // Reads this device's saved login and guest account, which decide the
    // first window.
    load() {
        // An old "remember me": a password encrypted for one connection only.
        localforage.removeItem('user_hash');
        const read = (key) => localforage.getItem(key).catch(() => null);
        Promise.all(['user_name', 'login_token', 'guest_name', 'guest_pw'].map(read)).then(
            ([name, token, guestName, guestPw]) => {
                if (guestName && guestPw) this.setGuest({ name: guestName, pw: guestPw });
                if (name) {
                    this.jqName.val(name);
                    this.jqPassword.val('');
                }
                // Ticked only if the player chose "Remember me" before.
                this.jqRemember.prop('checked', !!(name && token));
                this.savedLogin = name && token ? { name: String(name), token: String(token) } : null;
                this.openFirst();
            }
        );
    }

    openFirst() {
        if (this.app.loggedIn) return;
        if (this.savedLogin) this.openContinue('login');
        else if (this.guest) this.openContinue('guest');
        else this.open();
    }

    openContinue(mode) {
        this.app.clearFormErrors();
        this.continueMode = mode;
        if (mode === 'login') {
            this.jqContinueText.text(lang.data['START_WELCOME_BACK'].format([this.savedLogin.name]));
            this.jqContinueOther.text(lang.data['START_NOT_YOU']);
        } else {
            this.jqContinueText.text(lang.data['START_GUEST_BACK']);
            this.jqContinueOther.text(lang.data['START_SIGN_IN_OTHER']);
        }
        this.jqContinue.toggleClass('loading', !this.app.userReady);
        this.jqWindow.hide();
        this.app.register.jqWindow.hide();
        this.app.forgot.jqWindow.hide();
        this.jqContinueWindow.show();
        this.app.jqAboutButton.show();
        this.jqContinueWindow.focus();
    }

    open() {
        this.app.clearFormErrors();
        this.continueMode = null;
        this.jqContinueWindow.hide();
        this.app.register.jqWindow.hide();
        this.app.forgot.jqWindow.hide();
        this.jqWindow.show();
        this.app.jqAboutButton.show();
        this.showForm(false);
    }

    // The login form with BACK (on), or the three buttons.
    showForm(on) {
        this.app.clearFormErrors();
        this.jqWindow.toggleClass('login-mode', on);
        this.jqHeading.text(on ? 'LOGIN' : 'WELCOME');
        if (!on) {
            // The window itself, not a field, so phones don't pop the keyboard up.
            this.jqWindow.focus();
            return;
        }
        (this.jqName.val() ? this.jqPassword : this.jqName).focus();
    }

    // An error is about to mark `field`: if it's one of the login form's, show
    // the form first.
    reveal(field) {
        const own = field.is(this.jqName) || field.is(this.jqPassword);
        if (own && this.isOpen() && !this.jqWindow.hasClass('login-mode')) this.showForm(true);
    }

    // The user server is ready for logins.
    serverReady() {
        this.jqRegister.removeClass('loading');
        this.jqSubmit.removeClass('loading');
        if (!this.guestPending) this.jqGuest.removeClass('loading');
        this.jqInfo.text('Connected.');
        this.jqContinueInfo.text('');
        this.jqContinue.removeClass('loading');
    }

    // A request failed: let the player try again.
    ready() {
        this.jqSubmit.removeClass('loading');
        this.jqRegister.removeClass('loading');
        this.jqGuest.removeClass('loading');
    }

    // LOG IN
    submit() {
        const username = this.jqName.val();
        const password = this.jqPassword.val();
        if (password === '' && username) return this.fail(this.jqPassword, 'PASSWORD_LENGTH');
        if (!this.checkAccount(this.jqName, username, this.jqPassword, password)) return;

        const user = this.app.setUser(username, password);
        // "Remember me" keeps the username and, once logged in (onUserInfo), asks
        // for a token so CONTINUE works next time. Unticked forgets any saved login.
        this.wantToken = this.jqRemember.is(':checked');
        if (this.wantToken) localforage.setItem('user_name', username);
        else this.forgetSavedLogin(true);
        this.app.userclient.sendLoginUser(user);
    }

    // ---- Continue window

    continue() {
        if (!this.continueMode || !this.app.userReady) return;
        if (this.jqContinue.hasClass('loading')) return;
        this.app.clearFormErrors();
        this.jqContinue.addClass('loading');
        if (this.continueMode === 'guest') {
            this.playAsGuest();
            return;
        }
        this.app.setUser(this.savedLogin.name, '');
        this.wantToken = false; // the token CONTINUE used stays valid
        this.app.userclient.sendLoginToken(this.savedLogin.name, this.savedLogin.token);
    }

    // "Not you?" (remembered login) forgets it on this device; "Sign in or create
    // an account" (guest) just opens the login window.
    leaveContinue() {
        if (this.jqContinue.hasClass('loading') && this.app.userReady) return; // in flight
        if (this.continueMode === 'login') {
            this.forgetSavedLogin(true);
            this.jqName.val('');
            this.jqPassword.val('');
        }
        this.open();
    }

    // CONTINUE is answered by the player list. Any other answer means it didn't
    // work: carry on from the login window, where the error is shown.
    continueAnswered(code) {
        if (!this.continueMode || code === 'logintoken') return;
        this.jqContinue.removeClass('loading');
        if (code === 'invalidtoken') this.forgetSavedLogin(false);
        this.open();
    }

    // "Remember me": the token for CONTINUE next time.
    saveToken(name, token) {
        this.savedLogin = { name, token };
        localforage.setItem('user_name', name);
        localforage.setItem('login_token', token);
    }

    forgetSavedLogin(withName) {
        this.savedLogin = null;
        localforage.removeItem('login_token');
        if (withName) localforage.removeItem('user_name');
    }

    // ---- Guest account

    // Logs in to this device's guest account like any other; without one, makes
    // up a name and password, saves them first (so they aren't lost if the page
    // closes) and creates the account.
    playAsGuest() {
        if (!this.app.userReady || this.guestPending) return;
        this.app.clearFormErrors();

        this.guestCreating = !this.guest;
        if (!this.guest) this.setGuest({ name: makeGuestName(), pw: makeGuestPassword() });
        this.guestPending = true;
        this.jqGuest.addClass('loading');

        const user = this.app.setUser(this.guest.name, this.guest.pw);
        if (this.guestCreating) this.app.userclient.sendCreateGuest(user);
        else this.app.userclient.sendLoginUser(user);
    }

    // guest: { name, pw }, or null to forget it.
    setGuest(guest) {
        this.guest = guest;
        if (guest) {
            localforage.setItem('guest_name', guest.name);
            localforage.setItem('guest_pw', guest.pw);
        } else {
            localforage.removeItem('guest_name');
            localforage.removeItem('guest_pw');
        }
        this.jqGuest.text(lang.data[guest ? 'GUEST_CONTINUE' : 'GUEST_PLAY']);
    }

    // An answer that may be to playAsGuest(). True if it's been dealt with.
    guestAnswered(data) {
        if (!this.guestPending) return false;
        this.guestPending = false;
        this.jqGuest.removeClass('loading');

        // The made-up name was taken (very unlikely): quietly try another.
        if (this.guestCreating && data[0] === 'userexists' && data[1] > 0) {
            const pw = this.guest.pw;
            this.setGuest({ name: makeGuestName(), pw });
            this.playAsGuest();
            return true;
        }
        // This device's guest account no longer exists (or its password no
        // longer matches): forget it, so the button makes a new one.
        if (!this.guestCreating && data[0] === 'invalidlogin') {
            this.setGuest(null);
            this.fail(null, 'GUEST_NOT_FOUND');
            return true;
        }
        return false;
    }
}
