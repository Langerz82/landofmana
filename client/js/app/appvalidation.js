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

// Mixin extracted from app.js: Login/character-create form validation: tryUserAction/tryPlayerAction, field-level validators, error display/clearing.
// Applied onto App.prototype via install*(...) call in app.js; not a standalone class.
import User, { PlayerSummary } from '../user.js';
import Utils from '../utils.js';
import lang from '../data/langdata.js';
/* global localforage */

// PLAY AS GUEST: guest accounts are "guest" + 8 lowercase letters/digits (the
// userserver checks the same shape, userserver/js/user.js GUEST_NAME_RE) with a
// random password. Both are kept on this device (localforage guest_name /
// guest_pw) - they're all that gets the player back into the account until it's
// saved with SAVE ACCOUNT.
const GUEST_NAME_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const GUEST_PW_CHARS =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function randomChars(chars, count) {
    const values = new Uint32Array(count);
    window.crypto.getRandomValues(values);
    let out = '';
    for (let i = 0; i < count; i++) out += chars[values[i] % chars.length];
    return out;
}

export function makeGuestName() {
    return 'guest' + randomChars(GUEST_NAME_CHARS, 8);
}

function makeGuestPassword() {
    return randomChars(GUEST_PW_CHARS, 24);
}

export function installAppValidation(proto) {
    /**
     * PLAY AS GUEST / CONTINUE AS GUEST on the login window. With a guest account
     * saved on this device (this.guestCreds, read from localforage in app.js), logs in
     * to it like any account; otherwise makes up a new guest username and password,
     * saves them on the device first (so they aren't lost if the page closes), and
     * creates the account (CU_CREATE_GUEST). Either way the server answers with the
     * player list, as for a normal login.
     */
    proto.tryGuestPlay = function () {
        if (this.starting || !this.userReady) return;
        if (this.guestPending) return;
        this.clearValidationErrors();

        let creds = this.guestCreds;
        this.guestCreating = !creds;
        if (!creds) {
            creds = { name: makeGuestName(), pw: makeGuestPassword() };
            this.setGuestCreds(creds);
        }
        this.guestPending = true;
        this.jqUserGuest.addClass('loading');

        const user = (this.user = new User(this.userclient, creds.name, creds.pw));
        this.userclient.user = user;
        if (this.guestCreating) this.userclient.sendCreateGuest(user);
        else this.userclient.sendLoginUser(user);
    };

    /** CONTINUE: log in with the remember-me token, or play the guest account. */
    proto.tryContinue = function () {
        if (!this.continueMode || !this.userReady || this.starting) return;
        if (this.jqStartContinue.hasClass('loading')) return;
        this.clearValidationErrors();
        this.jqStartContinue.addClass('loading');
        if (this.continueMode === 'guest') {
            this.tryGuestPlay();
            return;
        }
        const user = (this.user = new User(this.userclient, this.savedLogin.name, ''));
        this.userclient.user = user;
        this.wantLoginToken = false; // the token CONTINUE used stays valid
        this.userclient.sendLoginToken(this.savedLogin.name, this.savedLogin.token);
    };

    // A new guest's made-up name was taken ('userexists' - astronomically unlikely):
    // try again with another one, keeping the same password.
    proto.retryGuestCreate = function () {
        this.setGuestCreds({ name: makeGuestName(), pw: this.guestCreds.pw });
        this.guestPending = false;
        this.tryGuestPlay();
    };

    // Saves (creds = {name, pw}) or forgets (creds = null) this device's guest
    // account, and relabels the guest button to match.
    proto.setGuestCreds = function (creds) {
        this.guestCreds = creds;
        if (creds) {
            localforage.setItem('guest_name', creds.name);
            localforage.setItem('guest_pw', creds.pw);
        } else {
            localforage.removeItem('guest_name');
            localforage.removeItem('guest_pw');
        }
        this.jqUserGuest.text(
            lang.data[creds ? 'GUEST_CONTINUE' : 'GUEST_PLAY']
        );
    };

    // A server answer to the guest button's request arrived (app.js info_callback):
    // the button can be pressed again.
    proto.guestRequestDone = function () {
        this.guestPending = false;
        this.jqUserGuest.removeClass('loading');
    };

    proto.tryUserAction = function (action) {
        if (this.starting) return; // Already loading

        // CREATE on the create-account window opened as SAVE ACCOUNT (appui.js
        // showUpgradeWindow): renames the logged-in guest account and gives it a
        // password, instead of creating a new account.
        if (action === 2 && this.upgradingGuest) {
            this.tryUpgradeGuest();
            return;
        }

        if (action > 0) {
            // action 2 (create account) reads the create-account window's fields
            // (#register_window); login (1) and remove (3) read the login window's.
            const registering = action === 2;
            const username = registering
                ? this.jqRegisterName.val().trim()
                : this.jqUsernameInput.val();
            let userpw;
            if (action === 3) userpw = this.jqRemovePassword.val();
            else if (registering) userpw = this.jqRegisterPassword.val();
            else userpw = this.jqUserPasswordInput.val();
            // A password is needed (there's no saved one any more - CONTINUE uses a
            // remember-me token instead, see tryContinue).
            if (action === 1 && userpw === '' && username) {
                this.addValidationError(this.jqUserPasswordInput, lang.data['PASSWORD_LENGTH']);
                return;
            }

            let email = '';
            if (registering) {
                email = this.jqRegisterEmail.val().trim();
                if (
                    !this.validateRegisterForm(
                        username,
                        userpw,
                        this.jqRegisterPassword2.val(),
                        email
                    )
                )
                    return;
            } else if (!this.validateUserForm(username, userpw)) return;

            const user = (this.user = new User(
                this.userclient,
                username,
                userpw
            ));
            user.email = email;
            // CREATE ACCOUNT's optional invite code (spaces/dashes allowed; the server
            // checks it - a bad one just isn't rewarded, the account is still made).
            user.inviteCode = registering
                ? this.jqRegisterInvite.val().replace(/[^A-Za-z0-9]/g, '').toUpperCase()
                : '';
            this.userclient.user = this.user;

            // "Remember me" on the login window - unticked unless the player ticks it:
            // keep the username and ask for a remember-me token once logged in
            // (onUserInfo) so CONTINUE works next time. Unticked forgets any saved login.
            // A new account (action 2) never gets one - its form has no "Remember me";
            // the player can tick it on their next login.
            this.wantLoginToken = action === 1 && this.jqUserSave.is(':checked');
            if (action === 1) {
                if (this.wantLoginToken) localforage.setItem('user_name', username);
                else this.forgetSavedLogin(true);
            }

            if (action === 1) this.userclient.sendLoginUser(this.user);
            if (action === 2) this.userclient.sendCreateUser(this.user);
            if (action === 3) this.userclient.sendRemoveUser(this.user);
        }
    };

    /**
     * SAVE ACCOUNT window (the create-account window, see appui.js showUpgradeWindow):
     * the same checks as creating an account, then CU_UPGRADE_GUEST with the new
     * password hashed for the new username. Answered with 'guestupgraded' (app.js
     * info_callback), which updates this.user.
     */
    proto.tryUpgradeGuest = function () {
        if (this.upgradePending || !this.loggedIn || !this.isGuest) return;
        const username = this.jqRegisterName.val().trim();
        const userpw = this.jqRegisterPassword.val();
        const email = this.jqRegisterEmail.val().trim();
        if (
            !this.validateRegisterForm(
                username,
                userpw,
                this.jqRegisterPassword2.val(),
                email
            )
        )
            return;
        if (/^guest[a-z0-9]{8}$/i.test(username)) {
            this.addValidationError(
                this.jqRegisterName,
                lang.data['GUEST_NAME_RESERVED']
            );
            return;
        }
        const newUser = new User(this.userclient, username, userpw);
        this.upgradePending = { username: newUser.username, password: userpw, hash: newUser.hash };
        const inviteCode = this.jqRegisterInvite.val().replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        this.userclient.sendUpgradeGuest(newUser.username, newUser.hash, email, inviteCode);
    };

    // Invite window SEND: [friend's e-mail] ('' = just a link) with CU_SEND_INVITE
    // (userclientsend.js sendInvite); answered with 'invitesent' etc. (app.js
    // info_callback -> inviteAnswered in appui.js). One request at a time.
    proto.trySendInvite = function () {
        if (this.invitePending || !this.loggedIn || this.isGuest) return;
        this.clearValidationErrors();
        const email = this.jqInviteEmail.val().trim();
        if (email !== '' && !Utils.checkInputEmail(email)) {
            this.addValidationError(this.jqInviteEmail, lang.data['EMAIL_INVALID']);
            return;
        }
        this.invitePending = true;
        this.jqInviteSend.addClass('disabled');
        this.jqInviteInfo.text('');
        this.userclient.sendInvite(email);
    };

    // Forgot-password window: sends [username, email] (userclientsend.js
    // sendForgotPassword). The server e-mails a temporary password if they match.
    proto.tryForgotPassword = function () {
        if (this.starting) return; // Already loading

        const username = this.jqForgotName.val().trim();
        const email = this.jqForgotEmail.val().trim();
        if (!this.validateUserForm(username, '', this.jqForgotName)) return;
        if (!Utils.checkInputEmail(email)) {
            this.addValidationError(
                this.jqForgotEmail,
                lang.data['EMAIL_REQUIRED']
            );
            return;
        }
        this.userclient.sendForgotPassword(username.toLowerCase(), email);
    };

    // Settings window: saves the e-mail field (blank removes it) with CU_UPDATE_EMAIL
    // (userclientsend.js sendUpdateEmail); answered with 'emailupdated' (app.js).
    // Settings window SAVE: sends whatever changed - the e-mail (CU_UPDATE_EMAIL, blank
    // removes it) and/or the new password (CU_CHANGE_PASSWORD, hashed the same way as a
    // login by User's constructor, for the logged-in account). Each gets its own answer
    // (app.js info_callback -> settingsSaveAnswered in appui.js); SAVE stays disabled
    // until they've all arrived.
    proto.trySaveSettings = function () {
        // Disabled while there's nothing (valid) to save, or a save is in progress.
        if (this.jqSettingsSave.hasClass('disabled')) return;
        if (!this.user) return; // not logged in

        const email = this.jqSettingsEmail.val().trim();
        const emailChanged = email !== (this.userEmail || '');
        const pw = this.jqSettingsPassword.val();
        this.clearValidationErrors();
        this.jqSettingsInfo.text('');
        if (emailChanged && email !== '' && !Utils.checkInputEmail(email)) {
            this.addValidationError(
                this.jqSettingsEmail,
                lang.data['EMAIL_INVALID']
            );
            return;
        }

        this.settingsMessages = [];
        this.settingsPending = (emailChanged ? 1 : 0) + (pw !== '' ? 1 : 0);
        this.updateSettingsSaveButton(); // disabled until answered
        if (emailChanged) {
            this.settingsSentEmail = email;
            this.userclient.sendUpdateEmail(email);
        }
        if (pw !== '') {
            const newUser = new User(this.userclient, this.user.username, pw);
            this.userclient.sendChangePassword(newUser.hash);
        }
    };

    proto.tryPlayerAction = function (action) {
        if (this.starting) return; // Already loading

        // Empty or already-taken name: CREATE is disabled (appui.js
        // updatePlayerCreateButton); Enter in the name field (maininput.js) also
        // lands here, so check again.
        if (action === 4 && !this.canCreatePlayer()) return;

        if (action === 3 || action === 4) {
            this.jqPlayerLoad.addClass('loading');
            this.jqPlayerCreate.addClass('loading');

            const username = this.jqPlayerNameInput.val();
            const playerIndex = parseInt(this.jqPlayerSelect.val());
            if (action === 4 && !this.validatePlayerForm(username)) return;

            // Reuses UserClient's own cached lookup (userclient/userclient.js caches
            // this.jqPlayerServer for the same '#player_server' element already) instead of
            // re-querying the DOM here.
            const server = parseInt(this.userclient.jqPlayerServer.val());

            let ps = null;
            if (action === 3) {
                this.userclient.sendLoginPlayer(server, playerIndex);
                ps = this.user.playerSum[playerIndex];
            }
            if (action === 4) {
                this.pendingPlayerName = username;
                this.userclient.sendCreatePlayer(server, username);
                // FIX: bare `user` referenced an undeclared identifier (ReferenceError under ES module strict mode); this.user is the User instance created in tryUserAction
                ps = new PlayerSummary(this.user.playerSum.length, {
                    name: username
                });
            }
            // Remembered on this device so the character list selects it next time
            // (userclientcallbacks.js onPlayerSummary).
            if (ps && ps.name && this.user && this.user.username) {
                localforage.setItem('last_player_' + this.user.username, String(ps.name));
            }
            if (ps) this.startGame(server, ps);
        }
    };

    proto.userFormActive = function () {
        return this.jqUserWindow.is(':visible');
    };

    proto.playerFormActive = function () {
        return this.jqPlayerWindow.is(':visible');
    };

    proto.registerFormActive = function () {
        return this.jqRegisterWindow.is(':visible');
    };

    proto.forgotFormActive = function () {
        return this.jqForgotWindow.is(':visible');
    };

    proto.settingsFormActive = function () {
        return this.jqSettingsWindow.is(':visible');
    };

    proto.inviteFormActive = function () {
        return this.jqInviteWindow.is(':visible');
    };

    // The fields of whichever account window (login, create account, forgot password,
    // settings) is showing - for clearing a server-sent error once the player edits them.
    proto.activeAccountFormFields = function () {
        if (this.registerFormActive()) return this.registerFormFields;
        if (this.forgotFormActive()) return this.forgotFormFields;
        if (this.settingsFormActive()) return this.settingsFormFields;
        if (this.inviteFormActive()) return this.inviteFormFields;
        return this.userFormFields;
    };

    /**
     * Performs some basic validation on the login / create new character forms (required fields are filled
     * out, passwords match, email looks valid). Assumes either the login or the create new character form
     * is currently active.
     */

    // nameField/pwField: the inputs to highlight on an error - the login window's by
    // default; validateRegisterForm passes the create-account window's.
    proto.validateUserForm = function (username, userpw, nameField, pwField) {
        nameField = nameField || this.jqUsernameInput;
        pwField = pwField || this.jqUserPasswordInput;
        this.clearValidationErrors();

        if (!username) {
            this.addValidationError(
                nameField,
                lang.data['USERNAME_REQUIRED']
            );
            return false;
        }
        // FIX: `&&` made this condition impossible to hit (length can't be both <2 and >16); use `||` so it actually rejects bad lengths
        if (username.length < 2 || username.length > 16) {
            this.addValidationError(
                nameField,
                lang.data['USERNAME_LENGTH']
            );
            return false;
        }
        // Same rule the userserver applies (Utils.checkInputName): English
        // letters and digits only -- nothing usable to inject HTML.
        if (!Utils.checkInputName(username)) {
            this.addValidationError(
                nameField,
                lang.data['USERNAME_ALPHANUMERIC']
            );
            return false;
        }

        if (userpw.length > 0) {
            // FIX: `&&` made this condition impossible to hit (length can't be both <6 and >32); use `||` so it actually rejects bad lengths
            if (userpw.length < 6 || userpw.length > 32) {
                this.addValidationError(
                    pwField,
                    lang.data['PASSWORD_LENGTH']
                );
                return false;
            }
            if (
                userpw ===
                userpw.replace(
                    /^[A-Za-z0-9@!#\$\^%&*()+=\-\[\]\\\';\.\/\{\}\|\":<>\? ]+$/,
                    ''
                )
            ) {
                this.addValidationError(
                    pwField,
                    lang.data['PASSWORD_CHARS']
                );
                return false;
            }
        }
        return true;
    };

    /**
     * Validates the create-account window: the same username/password rules as the
     * login form, except a password is required (there's no saved hash to fall back
     * on), the confirm field must match it, and the e-mail is optional but must look
     * like an address if given (Utils.checkInputEmail - the userserver checks it again).
     */
    /**
     * Settings window's new password: the same rules as a new account's (6-32 allowed
     * characters) and must match the confirm field. Returns null if it can be saved,
     * otherwise the lang.data key saying why not (shown by updateSettingsSaveButton).
     */
    proto.settingsPasswordProblem = function (newpw, newpw2) {
        if (newpw.length < 6 || newpw.length > 32) return 'PASSWORD_LENGTH';
        if (
            newpw ===
            newpw.replace(
                /^[A-Za-z0-9@!#\$\^%&*()+=\-\[\]\\\';\.\/\{\}\|\":<>\? ]+$/,
                ''
            )
        )
            return 'PASSWORD_CHARS';
        if (newpw !== newpw2) return 'PASSWORD_MISMATCH';
        return null;
    };

    proto.validateRegisterForm = function (username, userpw, userpw2, email) {
        if (
            !this.validateUserForm(
                username,
                userpw,
                this.jqRegisterName,
                this.jqRegisterPassword
            )
        )
            return false;

        if (userpw.length === 0) {
            this.addValidationError(
                this.jqRegisterPassword,
                lang.data['PASSWORD_LENGTH']
            );
            return false;
        }
        if (userpw !== userpw2) {
            this.addValidationError(
                this.jqRegisterPassword2,
                lang.data['PASSWORD_MISMATCH']
            );
            return false;
        }
        if (email !== '' && !Utils.checkInputEmail(email)) {
            this.addValidationError(
                this.jqRegisterEmail,
                lang.data['EMAIL_INVALID']
            );
            return false;
        }
        // The Terms of Service / Privacy Policy checkbox (#register_agree). Not in
        // shared/data/lang.json: that file is part of the shared hash the game server checks.
        if (!this.jqRegisterAgree.is(':checked')) {
            this.addValidationError(
                this.jqRegisterAgree,
                'Please tick the box to agree to the Terms and Privacy Policy.'
            );
            return false;
        }
        return true;
    };

    proto.validatePlayerForm = function (playername) {
        this.clearValidationErrors();

        if (!playername) {
            this.addValidationError(
                this.jqPlayerNameInput,
                lang.data['PLAYERNAME_REQUIRED']
            );
            return false;
        }
        // FIX: `&&` made this condition impossible to hit (length can't be both <2 and >16); use `||` so it actually rejects bad lengths
        if (playername.length < 2 || playername.length > 16) {
            this.addValidationError(
                this.jqPlayerNameInput,
                lang.data['PLAYERNAME_LENGTH']
            );
            return false;
        }
        // Same rule the userserver applies (Utils.checkInputName).
        if (!Utils.checkInputName(playername)) {
            this.addValidationError(
                this.jqPlayerNameInput,
                lang.data['PLAYERNAME_ALPHANUMERIC']
            );
            return false;
        }

        return true;
    };

    /**
     * Name inputs (selector) only ever hold allowed characters: anything else
     * (spaces, symbols, < > " ' & ...) is removed as it's typed or pasted,
     * keeping the cursor where it was. Skipped while an IME is still composing
     * (non-English keyboards), and run again when the composition ends.
     */
    proto.installNameFilters = function (selector) {
        this.installInputFilter(selector, Utils.stripNameChars);
    };

    // The chat box drops '<' and '>' as they're typed (Utils.stripChatChars).
    proto.installChatFilter = function (selector) {
        this.installInputFilter(selector, Utils.stripChatChars);
    };

    // Inputs (selector) that drop whatever strip(text) removes, as it's typed
    // or pasted -- names (installNameFilters) and the chat box (no < >).
    proto.installInputFilter = function (selector, strip) {
        const filter = function (input) {
            const value = input.value;
            const clean = strip(value);
            if (clean === value) return;
            const caret = input.selectionStart;
            const removedBeforeCaret =
                caret === null
                    ? 0
                    : value.slice(0, caret).length -
                      strip(value.slice(0, caret)).length;
            input.value = clean;
            if (caret !== null) {
                const pos = caret - removedBeforeCaret;
                input.setSelectionRange(pos, pos);
            }
        };
        $(document).on('input', selector, function (e) {
            if (e.originalEvent && e.originalEvent.isComposing) return;
            filter(this);
        });
        $(document).on('compositionend', selector, function () {
            filter(this);
        });
    };

    proto.addValidationError = function (field, errorText) {
        // An error for a login field (wrong password, log in again...) while the
        // welcome window shows its buttons: show the login form first.
        if (
            field &&
            this.jqUserWindow.is(':visible') &&
            !this.jqUserWindow.hasClass('login-mode') &&
            (field.is(this.jqUsernameInput) || field.is(this.jqUserPasswordInput))
        ) {
            this.setLoginMode(true);
        }
        // this.jqValidationSummary cached once in App's constructor (app.js).
        this.jqValidationSummary.html('');
        $('<span/>', {
            class: 'validation-error blink',
            text: errorText
        }).appendTo(this.jqValidationSummary);

        if (field) {
            field.addClass('field-error').select();
            field.keypress(function (event) {
                field.removeClass('field-error');
                // TODO: '.validation-error' spans are created/destroyed dynamically (see the
                // $('<span/>', ...) above) rather than being static page elements, so this
                // must re-query live DOM state on every keypress instead of reusing a lookup
                // cached at construction time - a cached reference would go stale as soon as
                // addValidationError() creates a new span or this handler removes the old one.
                $('.validation-error').remove();
                $(this).unbind(event);
            });
        }
    };

    /**
     * Wires up a listener on each of `fields` so that once any of them is edited to a
     * different value than it currently holds, the active validation error (message +
     * field highlighting) is cleared.
     *
     * Uses the `input` event rather than `keypress` (which is what addValidationError's
     * own built-in clear-on-keypress above uses) - `keypress` doesn't fire reliably on
     * mobile virtual keyboards (autocomplete/predictive-text taps, swipe typing, and many
     * IME-driven soft keyboards commit text without dispatching key events at all), so an
     * error/disabled state tied to it could get stuck on mobile even after the player
     * changed the value. Compares against each field's value at call time rather than
     * clearing on the first event, so retyping the exact same (still-invalid) value
     * doesn't clear the error either.
     *
     * `extraCleanup`, if given, runs once alongside the built-in clearing (e.g.
     * re-enabling a disabled button tied to the same error).
     */
    proto.clearErrorOnFieldsChange = function (fields, extraCleanup) {
        const originalValues = fields.map(function (field) {
            return field.val();
        });

        const clear = function () {
            fields.forEach(function (field) {
                field.off('input.errorRetry');
                field.removeClass('field-error');
            });
            // TODO: not cached - '.validation-error' spans are created/destroyed dynamically
            // (see addValidationError above), so this must re-query live DOM state each time.
            $('.validation-error').remove();
            if (extraCleanup) extraCleanup();
        };

        fields.forEach(function (field, i) {
            field.off('input.errorRetry').on('input.errorRetry', function () {
                if (field.val() !== originalValues[i]) clear();
            });
        });
    };

    proto.clearValidationErrors = function () {
        let fields;
        if (this.userFormActive()) fields = this.userFormFields;
        else if (this.registerFormActive()) fields = this.registerFormFields;
        else if (this.forgotFormActive()) fields = this.forgotFormFields;
        else if (this.settingsFormActive()) fields = this.settingsFormFields;
        else if (this.inviteFormActive()) fields = this.inviteFormFields;
        else if (this.playerFormActive()) fields = this.playerFormFields;

        if (fields) {
            fields.forEach((field) => {
                if (field.hasClass('field-error'))
                    field.removeClass('field-error');
            });
            // TODO: not cached - '.validation-error' spans are created/destroyed dynamically
            // (see addValidationError above), so this must re-query live DOM state each time.
            $('.validation-error').remove();
        }
    };
}
