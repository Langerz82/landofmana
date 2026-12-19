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
// NOTE: 'lib/localforage.js' is a UMD/browserify bundle (checks for CommonJS `module.exports`,
// then AMD `define.amd`, then falls back to `window.localforage = ...`). It has no ES `export`
// of its own, so it can't be given a named/default binding - but since neither `module`/`exports`
// nor a RequireJS-style `define` exist in this native-ES-module setup, importing it purely for
// its side effect still correctly falls through to the `window.localforage` branch, exactly as
// it did as a classic <script> tag. This is the earliest point in the import graph
// (main.js imports App before Game), so it's imported here once rather than in every consumer.
/* global Mob, Item, Types, Utils, log, TRANSITIONEND, localforage, lang */
import Detect from '../detect.js';
import Mob from '../entity/mob.js';
import Item from '../entity/item.js';
import MobData from '../data/mobdata.js';
import User, { PlayerSummary } from '../user.js';
import UserClient from '../userclient/userclient.js';
import config from '../config.js';
import PlayerAnim from '../playeranim.js';
import '../lib/localforage.js';

// App's own behavior is split across these mixin modules for readability (app.js had
// grown to ~930 lines). Each install* call below merges plain-function methods onto
// App.prototype; they're not subclasses/separate instances, just App's own methods living
// in separate files.
import { installAppValidation } from './appvalidation.js';
import { installAppUI } from './appui.js';

export default class App {
    constructor() {
        window.app = this; // FIX (conversion): was a bare `app = this` assignment; this is the canonical declaration site for the cross-file `app` global, made explicit for ES module strict mode (see js/globalstate.js for the same pattern applied to other legacy shared globals)

        this.currentPage = 1;
        this.blinkInterval = null;
        this.ready = false;

        // Cached here (previously a separate initFormFields() method, called both from here
        // and from every appui.js loadWindow() call even though these are static form fields
        // that never change after the DOM is ready) - moved directly into the constructor and
        // set once. Must run before this.loadWindow(...) below, which uses jqAboutButton/
        // jqUserRemove.
        this.jqUserLoad = $('#user_load');
        // The first window is picked by chooseStartWindow() (appui.js) once the saved
        // login / guest account have been read below:
        // - Continue window (#start_window): a device that remembers a login (savedLogin,
        //   {name, token} - CONTINUE logs in with the remember-me token) or has a guest
        //   account (CONTINUE plays it). Its link opens the login window.
        // - Welcome window (#user_window) otherwise: PLAY NOW (guest), LOGIN, REGISTER, and links to the
        //   create-account and forgot-password windows.
        this.jqStartWindow = $('#start_window');
        this.jqStartText = $('#start_text');
        this.jqStartContinue = $('#start_continue');
        this.jqStartOther = $('#start_other');
        this.jqStartInfo = $('#startInfo');
        this.continueMode = null; // 'login' / 'guest' while the continue window is up
        this.savedLogin = null;
        // Ask the server for a remember-me token once logged in ("Remember me" ticked).
        this.wantLoginToken = false;
        this.jqUserCreate = $('#user_register');
        // PLAY GUEST / CONTINUE GUEST (appvalidation.js tryGuestPlay). guestCreds
        // is this device's guest account ({name, pw}, from localforage below) or null;
        // isGuest is whether the logged-in account is a guest one (UC_USER_INFO).
        this.jqUserGuest = $('#user_guest');
        // Welcome window: LOGIN shows the login form, BACK the three buttons again
        // (appui.js setLoginMode).
        this.jqUserLoginOpen = $('#user_login_open');
        this.jqUserLoginBack = $('#user_login_back');
        this.jqUserHeading = $('#userHeading');
        this.guestCreds = null;
        this.guestPending = false;
        this.guestCreating = false;
        this.isGuest = false;
        // SAVE ACCOUNT: the create-account window is open for upgrading the guest
        // account (appui.js showUpgradeWindow), and the request in flight, if any.
        this.upgradingGuest = false;
        this.upgradePending = null;
        // Logged in to an account on this connection (the player list has arrived).
        this.loggedIn = false;
        this.jqPlayerCancel = $('#player_cancel');
        // DELETE on the settings window (#settings_window) - opens #remove_window, as the
        // old DELETE button on the character-select screen did.
        this.jqUserRemove = $('#settings_delete');
        this.jqAboutButton = $('#aboutbutton');
        this.jqRemovePassword = $('#remove_password');
        // FIX: selector referenced '#user_save', which doesn't exist in any of the HTML
        // shells (index.html/debug.html use id="user_remember" for the "Remember Login"
        // checkbox - see index.html line ~133). jqUserSave resolved to an empty jQuery
        // collection, so `this.jqUserSave.is(':checked')` in appvalidation.js's
        // tryUserAction was always false and the save-login branch (localforage.setItem for
        // user_name/user_hash) never ran, no matter what the user checked.
        this.jqUserSave = $('#user_remember');

        // Login form fields
        this.jqUsernameInput = $('#user_name');
        this.jqUserPasswordInput = $('#user_password');
        this.jqUserHashInput = $('#user_hash');
        this.userFormFields = [this.jqUsernameInput, this.jqUserPasswordInput];

        // Create-account window (#register_window), opened by the REGISTER button on the
        // login window - see showRegisterWindow()/hideRegisterWindow() in appui.js and
        // tryUserAction(2)/validateRegisterForm() in appvalidation.js. Cached before the
        // loadWindow(...) call below, which hides it once the player list loads.
        this.jqRegisterWindow = $('#register_window');
        this.jqRegisterName = $('#register_name');
        this.jqRegisterPassword = $('#register_password');
        this.jqRegisterPassword2 = $('#register_password2');
        this.jqRegisterEmail = $('#register_email');
        // Optional invite code: filled in from an invite link (?invite=, kept in
        // this.inviteCode - see readInviteCode below) or typed. Sent with CREATE /
        // SAVE ACCOUNT; the friend who sent it gets gems (userserver/js/invites.js).
        this.jqRegisterInvite = $('#register_invite');
        // "I agree to the Terms of Service and Privacy Policy" - required to create an account.
        this.jqRegisterAgree = $('#register_agree');
        this.jqLblRegisterInvite = $('#lbl_register_invite');
        this.jqRegisterInviteLink = $('#register_invite_link');
        this.inviteCode = '';
        this.jqRegisterSubmit = $('#register_submit');
        this.jqRegisterBack = $('#register_back');
        this.registerFormFields = [
            this.jqRegisterName,
            this.jqRegisterPassword,
            this.jqRegisterPassword2,
            this.jqRegisterEmail,
            this.jqRegisterInvite
        ];

        // Forgot-password window (#forgot_window), opened by "Forgot password?" on the
        // login window - see showForgotWindow()/hideForgotWindow() in appui.js and
        // tryForgotPassword() in appvalidation.js.
        this.jqForgotWindow = $('#forgot_window');
        this.jqForgotLink = $('#user_forgot');
        this.jqForgotName = $('#forgot_name');
        this.jqForgotEmail = $('#forgot_email');
        this.jqForgotSubmit = $('#forgot_submit');
        this.jqForgotBack = $('#forgot_back');
        this.forgotFormFields = [this.jqForgotName, this.jqForgotEmail];

        // Account settings window (#settings_window), opened once logged in by the SETTINGS
        // button on the character-select screen: e-mail (CU_UPDATE_EMAIL) and new password
        // (CU_CHANGE_PASSWORD), saved together by SAVE, and delete account (#remove_window).
        // See showSettingsWindow()/updateSettingsSaveButton()/settingsSaveAnswered() in
        // appui.js and trySaveSettings() in appvalidation.js. this.userEmail is the account's
        // saved e-mail, from UC_USER_INFO (userclientcallbacks.js onUserInfo).
        this.jqSettingsButton = $('#user_settings');
        this.jqSettingsWindow = $('#settings_window');
        this.jqSettingsEmail = $('#settings_email');
        this.jqSettingsPassword = $('#settings_password');
        this.jqSettingsPassword2 = $('#settings_password2');
        this.jqSettingsSave = $('#settings_save');
        this.jqSettingsBack = $('#settings_back');
        this.settingsFormFields = [
            this.jqSettingsEmail,
            this.jqSettingsPassword,
            this.jqSettingsPassword2
        ];
        this.userEmail = '';
        // Answers still expected for the last SAVE (one per changed item), and the
        // messages from those that have arrived - see settingsSaveAnswered() in appui.js.
        this.settingsPending = 0;
        this.settingsMessages = [];

        // Invite window (#invite_window), opened once logged in by the INVITE button on
        // the character-select screen (non-guest accounts). See showInviteWindow()/
        // hideInviteWindow()/inviteAnswered() in appui.js and trySendInvite() in
        // appvalidation.js. inviteRewardGems comes from UC_USER_INFO.
        this.jqInviteButton = $('#user_invite');
        this.jqInviteWindow = $('#invite_window');
        this.jqInviteText = $('#invite_text');
        this.jqInviteEmail = $('#invite_email');
        this.jqInviteSend = $('#invite_send');
        this.jqInviteLink = $('#invite_link');
        this.jqInviteCopy = $('#invite_copy');
        this.jqInviteInfo = $('#inviteInfo');
        this.jqInviteMore = $('#invite_more');
        this.jqInviteBack = $('#invite_back');
        this.inviteFormFields = [this.jqInviteEmail];
        this.invitePending = false;
        this.inviteRewardGems = 1000;

        // Create new character form fields
        this.jqPlayerNameInput = $('#player_name');
        this.playerFormFields = [this.jqPlayerNameInput];

        // Username / player name boxes drop disallowed characters as they're
        // typed or pasted (appvalidation.js installNameFilters).
        this.installNameFilters(
            '#user_name, #register_name, #forgot_name, #player_name, #shopUsername'
        );
        // Chat box: no '<' or '>' (appvalidation.js installChatFilter).
        this.installChatFilter('#chatinput');

        this.dropDialogPopuped = false;
        this.auctionsellDialogPopuped = false;

        this.inventoryNumber = 0;

        this.userReady = false;

        this.classNames = ['user_window', 'player_window'];

        // Hoisted above the localforage callbacks below (was previously declared further
        // down, just before the first place it was needed) so those callbacks - which are
        // plain (non-arrow) functions and don't have their own bound `this` - can close over
        // `self` to reuse the already-cached form-field lookups instead of re-querying.
        const self = this;

        // This device's saved login (username, and a remember-me token if "Remember me"
        // was ticked) and guest account (if PLAY GUEST was used here before) decide the
        // first window - see chooseStartWindow() in appui.js. 'user_hash' was the old
        // "remember" value: a password blob encrypted for one connection only, so it
        // never worked for a later visit - dropped.
        localforage.removeItem('user_hash');
        Promise.all(
            ['user_name', 'login_token', 'guest_name', 'guest_pw'].map(function (key) {
                return localforage.getItem(key).catch(function () {
                    return null;
                });
            })
        ).then(function (vals) {
            const name = vals[0], token = vals[1], guestName = vals[2], guestPw = vals[3];
            if (guestName && guestPw) self.setGuestCreds({ name: guestName, pw: guestPw });
            if (name) {
                self.jqUsernameInput.val(name);
                self.jqUserPasswordInput.val('');
            }
            // Ticked only if the player chose "Remember me" before (a token is saved).
            self.jqUserSave.prop('checked', !!(name && token));
            self.savedLogin = name && token ? { name: String(name), token: String(token) } : null;
            self.chooseStartWindow();
        });
        this.readInviteCode();

        // FIX: menucolor/buttoncolor were only ever read from localforage and applied
        // inside SettingsHandler's constructor (settingshandler.js), which isn't created
        // until game.run() - i.e. after the player logs in/is created. The login and
        // character-select screens (#user_window/#player_window, both already in the DOM
        // at this point) use the same --pixel-bg CSS var and .frame-new-button background
        // as the in-game UI, so they were stuck showing the default colors instead of the
        // player's saved choice until after login. Applied here too, at App construction
        // (i.e. as soon as the document is ready - see main.js's $(document).ready that
        // creates App), so the login screen picks up the saved colors immediately.
        // SettingsHandler.apply()/constructor still re-applies these once the game starts
        // (harmless - same value) and remains the place the color-picker inputs' change
        // handlers get bound.
        localforage.getItem('menucolor', function (e, val) {
            if (!val) return;
            self.jqRoot.css('--pixel-bg', val);
            self.jqButtonMenuColor.val(val);
        });
        localforage.getItem('buttoncolor', function (e, val) {
            if (!val) return;
            self.jqFrameNewButton.css('background-color', val);
            self.jqButtonButtonColor.val(val);
        });

        // NOTE: previously wrapped in its own `$(document).ready(function () {...})`, but
        // App is only ever constructed from inside main.js's own `$(document).ready(...)`
        // (the only `new App()` call site in the codebase) - by the time this constructor
        // runs, the DOM is already guaranteed ready, so that inner wrapper only ever fired
        // synchronously anyway. Flattened out so these are direct constructor-level
        // assignments instead of being nested inside a callback.
        this.jqUserWindow = $('#user_window');
        this.jqPlayerWindow = $('#player_window');

        this.jqPlayerSelect = $('#player_select');
        this.jqPlayerLoad = $('#player_load');
        this.jqPlayerCreate = $('#player_create');
        // Lower-cased character names the server has answered "playerexists" for
        // (names are unique regardless of case - userserver reservePlayerNameLock).
        // CREATE stays disabled while the name field holds one of them
        // (appui.js updatePlayerCreateButton).
        this.takenPlayerNames = new Set();
        this.pendingPlayerName = '';
        this.jqPlayerCreateForm = $('#player_create_form');
        this.jqLblPlayerSelect = $('#lbl_player_select');

        // Cached here for appui.js's showChat/showChatLog/hideChatLog/showDropDialog/
        // hideDropDialog/showAuctionSellDialog/hideAuctionSellDialog (mixed onto
        // App.prototype via installAppUI, so `this` there is this same App instance) -
        // those previously re-queried these on every call instead of reusing a cached lookup.
        this.jqChatbox = $('#chatbox');
        this.jqChatInput = $('#chatinput');
        this.jqChatButton = $('#chatbutton');
        this.jqChatLog = $('#chatLog');
        this.jqDropDialog = $('#dropDialog');
        this.jqAuctionSellDialog = $('#auctionSellDialog');

        this.jqLoginInfo = $('#loginInfo');
        this.jqRegisterInfo = $('#registerInfo');
        this.jqRegisterHeading = $('#registerHeading');
        // Message line on the character-select screen (guest notice, "account saved").
        this.jqPlayerSummary = $('#player_window .validation-summary');
        // SAVE ACCOUNT in the character-list window, shown for guest accounts only.
        this.jqPlayerSave = $('#player_save');
        this.jqForgotInfo = $('#forgotInfo');
        this.jqSettingsInfo = $('#settingsInfo');
        this.jqGameHeading = $('#gameheading');

        // Cached here for appui.js's initTargetHud/initExpBar/initHealthBar/blinkHealthBar/
        // initMenuButton/initCombatBar/npcDialoguePic/hideIntro/showDropDialog/
        // showAuctionSellDialog and appvalidation.js's addValidationError (mixed onto
        // App.prototype via installAppUI/installAppValidation) - those methods run repeatedly
        // over the app's lifetime (e.g. initTargetHud/initExpBar/initHealthBar via
        // resizeUi(), npcDialoguePic per dialogue line, showDropDialog/showAuctionSellDialog
        // per dialog open) and previously re-queried these static elements fresh on every
        // call instead of reusing a single lookup made once here.
        this.jqTarget = $('#target');
        this.jqTargetName = $('#target .name');
        this.jqTargetHealth = $('#target-health');
        this.jqTargetHealthText = $('#target-healthtext');
        this.jqTargetHealthChild = $('#target .health');
        this.jqCombatContainer = $('#combatContainer');
        this.jqExp = $('#exp');
        this.jqExpBar = $('#expbar');
        this.jqExpLevel = $('#explevel');
        this.jqStatBars = $('#statbars');
        this.jqHealth = $('#health');
        this.jqHealthText = $('#healthtext');
        this.jqMenuContainer = $('#menucontainer');
        this.jqCharacterMenu = $('#charactermenu');
        this.jqNpcDialoguePic = $('#npcDialoguePic');
        this.jqBody = $('body');
        this.jqDropCount = $('#dropCount');
        this.jqAuctionSellCount = $('#auctionSellCount');
        this.jqValidationSummary = $('.validation-summary');
        // Used by the localforage 'menucolor'/'buttoncolor' callbacks above - those callbacks
        // fire asynchronously (after this constructor has already finished running), so
        // computing these here instead of inside the callbacks doesn't change behavior, it
        // just avoids nesting the selector lookups inside a callback closure.
        this.jqRoot = $(':root');
        this.jqButtonMenuColor = $('#buttonmenucolor');
        this.jqFrameNewButton = $('div.frame-new-button');
        this.jqButtonButtonColor = $('#buttonbuttoncolor');

        const jqErrorRefresh = $('#error_refresh');
        jqErrorRefresh.click(function (event) {
            location.reload();
        });

        const jqCmdQuit = $('#cmdQuit');
        jqCmdQuit.click(function (event) {
            navigator.app.exitApp();
        });

        const jqRemoveWindow = $('#remove_window');
        const jqRemoveConfirm = $('#remove_confirm');

        // DELETE on the settings window: closes it and opens the delete-account window
        // (#remove_window); its BACK button, close button and Escape go back to settings.
        this.jqUserRemove.click(function (event) {
            self.showDeleteWindow();
        });
        const jqUserClose = $('#user_close');
        jqUserClose.click(function (event) {
            self.hideDeleteWindow();
        });
        $('#user_remove_back').click(function (event) {
            self.hideDeleteWindow();
        });
        jqRemoveWindow.keydown(function (e) {
            if (e.which === 27) {
                self.hideDeleteWindow();
                return false;
            }
        });

        const jqUserRemoveConfirm = $('#user_remove_confirm');
        jqUserRemoveConfirm.click(function (event) {
            const rpawd = jqRemoveConfirm.val();
            if (rpawd === 'YES') {
                if (confirm('DANGER - Remove your account PERMANENTLY?')) {
                    if (
                        confirm(
                            'DANGER - Are you really sure to remove your account FOREVER?'
                        )
                    ) {
                        app.tryUserAction(3);
                        // The user server answers and closes the connection
                        // (removed_user_ok / removed_user_fail, see info_callback).
                        jqRemoveWindow.hide();
                    }
                }
                // Cancelled either confirm: stay on this window (BACK returns to settings).
            }
        });

        self.jqPlayerWindow.ready(function () {
            self.jqPlayerCreateForm.hide();
            self.jqPlayerLoad.hide();
            self.jqPlayerCreate.show();
            self.updatePlayerCreateButton();
        });

        self.jqPlayerSelect.change(function () {
            if ($(this).val() === -1) {
                self.jqPlayerLoad.hide();
                self.jqPlayerCreate.show();
                self.jqPlayerCreateForm.show();
            } else {
                self.jqPlayerLoad.show();
                self.jqPlayerCreateForm.hide();
            }
            self.updatePlayerCreateButton();
        });

        // CREATE is disabled while the name is empty or one the server said is taken.
        self.jqPlayerNameInput.on('input', function () {
            self.updatePlayerCreateButton();
        });

        self.jqPlayerCreate.click(function () {
            if (self.jqPlayerLoad.hasClass('loading')) return;

            if (self.jqPlayerCreate.hasClass('loading')) return;
            if (self.jqPlayerCreate.hasClass('disabled')) return;

            if (self.jqPlayerCreateForm.is(':visible')) self.tryPlayerAction(4);

            if (self.jqPlayerNameInput.val() === '') {
                app.showPlayerCreate();
                self.jqPlayerNameInput.focus();
            }
        });

        // TODO - revise below.
        this.info_callback = function (data) {
            // CONTINUE logs in like the login window does; any answer here (rather than
            // the player list) means it didn't work - carry on from the login window,
            // where the error is shown. A refused remember-me token is forgotten.
            if (self.continueMode && data[0] !== 'logintoken') {
                self.jqStartContinue.removeClass('loading');
                if (data[0] === 'invalidtoken') self.forgetSavedLogin(false);
                self.showLoginWindow();
            }
            // Any answer ends the guest button's request (a retry starts a new one) and
            // the SAVE ACCOUNT request ('guestupgraded' reads it first, below).
            const guestCreating = self.guestCreating;
            const guestRequest = self.guestPending;
            if (guestRequest) self.guestRequestDone();
            const upgrade = self.upgradePending;
            self.upgradePending = null;

            // A new guest account's made-up name was taken: quietly try another.
            if (guestRequest && guestCreating && data[0] === 'userexists' && data[1] > 0) {
                self.retryGuestCreate();
                return;
            }
            // Logging in to this device's guest account failed - it no longer exists
            // (or its password no longer matches). Forget it so the button makes a new one.
            if (guestRequest && !guestCreating && data[0] === 'invalidlogin') {
                self.setGuestCreds(null);
                self.addValidationError(null, lang.data['GUEST_NOT_FOUND']);
                return;
            }

            switch (data[0]) {
                case 'accountlimit':
                    // userserver/js/user.js handleCreateUser: too many new accounts
                    // from this IP address this hour.
                    self.addValidationError(null, lang.data['ACCOUNT_LIMIT']);
                    break;

                case 'guestlimit':
                    // userserver/js/user.js handleCreateGuest: too many new guests from this
                    // IP address. The made-up name was never used - forget it.
                    self.setGuestCreds(null);
                    self.addValidationError(null, lang.data['GUEST_LIMIT']);
                    break;

                case 'guestupgraded':
                    // SAVE ACCOUNT succeeded: data[1] is the account's new username. The
                    // guest login on this device is no longer needed; remember the new
                    // username for the login window instead.
                    if (self.user && upgrade) {
                        self.user.username = upgrade.username;
                        self.user.password = upgrade.password;
                        self.user.hash = upgrade.hash;
                    }
                    self.isGuest = false;
                    self.setGuestCreds(null);
                    self.forgetInviteCode(); // sent with the SAVE ACCOUNT request
                    localforage.setItem('user_name', String(data[1]));
                    localforage.removeItem('login_token');
                    self.jqUsernameInput.val(String(data[1]));
                    self.hideRegisterWindow();
                    self.jqPlayerSummary.text(
                        lang.data['GUEST_UPGRADED'].format([String(data[1])])
                    );
                    break;

                case 'upgradefail':
                    self.addValidationError(
                        null,
                        lang.data['GUEST_UPGRADE_FAILED']
                    );
                    break;

                case 'timeout':
                    self.addValidationError(null, lang.data['TIMEOUT_CONNECT']);
                    break;

                case 'invalidlogin':
                    {
                        // FIX: server now tracks failed-password attempts (User.checkUser in
                        // userserver/js/user.js) and sends how many attempts remain as data[1]
                        // (configurable via MainConfig.max_password_attempts, default 3),
                        // closing the connection only once exhausted, instead of the old fixed
                        // (and inconsistently-off-by-one) threshold. data[1] is only present for
                        // a wrong-password hit against a real account - the "username doesn't
                        // exist at all" case (redis.js loadUser) reuses this same "invalidlogin"
                        // code deliberately, with no count, to avoid revealing whether the
                        // username exists.
                        const triesRemaining = data[1];
                        if (typeof triesRemaining !== 'number') {
                            self.addValidationError(null, lang.data['LOGIN_INVALID']);
                        } else if (triesRemaining > 0) {
                            self.addValidationError(
                                null,
                                lang.data['LOGIN_INVALID_TRIES'].format([
                                    triesRemaining,
                                    triesRemaining === 1 ? '' : 's'
                                ])
                            );
                        } else {
                            // FIX: the connection is actually closed at this point (server-side
                            // lockout after MainConfig.max_password_attempts), but the shown
                            // message was identical to the plain "incorrect" case above/below -
                            // nothing told the player they'd been disconnected rather than just
                            // getting the password wrong again. Say so explicitly.
                            self.jqLoginInfo.text('Disconnected.');
                            self.addValidationError(null, lang.data['LOGIN_LOCKED_OUT']);
                            // FIX: the server sends this UC_ERROR and closes the socket right
                            // after (see userserver/js/user.js's checkUser) - the actual socket
                            // 'disconnect' event fires moments later with only a generic
                            // transport-level reason ('transport close' etc, see userclient.js's
                            // disconnect handler), which would otherwise overwrite this specific
                            // message with something far less useful. Stash it on the UserClient
                            // instance so that handler can show the real reason instead.
                            self.userclient.disconnectReason =
                                lang.data['LOGIN_LOCKED_OUT'];
                        }
                        // FIX: clear this error (whether retryable or the disconnected message
                        // above) as soon as the player edits either field, instead of leaving a
                        // stale "incorrect"/"disconnected" message up after they've already
                        // started fixing their input.
                        self.clearErrorOnFieldsChange(self.activeAccountFormFields());
                    }
                    break;

                case 'userexists':
                    {
                        // FIX: server (userserver/js/redis.js DatabaseHandler.createUser) no
                        // longer disconnects on the first "username taken" hit - it now allows a
                        // configurable number of retries (MainConfig.max_username_attempts,
                        // default 5) before closing, and sends how many attempts remain as
                        // data[1]. Only show "Disconnected." once the connection was actually
                        // closed (triesRemaining === 0); otherwise tell the player how many
                        // attempts they have left and let them retry with a different name.
                        const triesRemaining = data[1];
                        if (triesRemaining > 0) {
                            self.addValidationError(
                                self.registerFormActive()
                                    ? self.jqRegisterName
                                    : self.jqUsernameInput,
                                lang.data['USERNAME_TAKEN_TRIES'].format([
                                    triesRemaining,
                                    triesRemaining === 1 ? '' : 's'
                                ])
                            );
                        } else {
                            // FIX: the connection is actually closed at this point (server-side
                            // lockout after MainConfig.max_username_attempts), but the shown
                            // message was identical to the plain "not available" retry case
                            // above - nothing told the player they'd been disconnected rather
                            // than just needing to pick another name. Say so explicitly.
                            self.jqLoginInfo.text('Disconnected.');
                            self.jqRegisterInfo.text('Disconnected.');
                            self.addValidationError(null, lang.data['USERNAME_LOCKED_OUT']);
                            // FIX: same reasoning as the invalidlogin lockout branch above -
                            // stash so the real reason survives into the disconnect window
                            // instead of being overwritten by a generic transport-level message.
                            self.userclient.disconnectReason =
                                lang.data['USERNAME_LOCKED_OUT'];
                        }
                        // FIX: clear this error (whether retryable or the disconnected message
                        // above) as soon as the player edits either field, instead of leaving a
                        // stale "not available"/"disconnected" message up after they've already
                        // started changing their input.
                        self.clearErrorOnFieldsChange(
                            self.registerFormActive()
                                ? self.registerFormFields
                                : self.userFormFields
                        );
                    }
                    break;

                case 'playerexists':
                // FIX: tryPlayerAction() adds the "loading" class to jqPlayerLoad/
                // jqPlayerCreate before sending the create/login request (used to block
                // double-submits while a request is in flight), but nothing ever removed
                // it again for the player-create/-load buttons specifically (unlike
                // onUserReady(), which does this for the user-level buttons). Since the
                // server doesn't close the connection for this error (it's meant to be
                // retryable - just pick another name), the buttons were staying permanently
                // disabled after the first failed attempt, silently swallowing every retry
                // via the "hasClass('loading') return;" guards in the click handlers.
                //
                // Kept disabled on purpose until the player actually edits the name field
                // to something different (resubmitting the exact same taken name should
                // still no-op rather than silently retry).
                case 'invalidname':
                    // Remember the taken name: CREATE stays disabled until the name
                    // field holds a different one (updatePlayerCreateButton).
                    if (data[0] === 'playerexists' && self.pendingPlayerName) {
                        self.takenPlayerNames.add(
                            self.pendingPlayerName.trim().toLowerCase()
                        );
                    }
                    // FIX: server (userserver/js/user.js handleCreatePlayer) sends
                    // "invalidname" for a rejected player name, not "invalidusername" - that
                    // code is only ever sent for the separate user-account flow. This case
                    // never matched anything before, so a bad player name fell through to
                    // the generic `default` branch (confusing message) and had the same
                    // stuck-button bug as 'playerexists' above.
                    self.addValidationError(
                        self.jqPlayerNameInput,
                        data[0] === 'playerexists'
                            ? lang.data['PLAYERNAME_TAKEN']
                            : lang.data['PLAYERNAME_ALPHANUMERIC']
                    );

                    // FIX: also re-enables the Create/Load buttons (see the "loading" class
                    // comment above) once the name is actually edited - clearErrorOnFieldsChange
                    // uses `input` rather than `keypress` specifically so this isn't reliant
                    // on key events, which mobile virtual keyboards (autocomplete/predictive-
                    // text taps, swipe typing, IME-driven soft keyboards) don't always fire.
                    self.clearErrorOnFieldsChange(
                        [self.jqPlayerNameInput],
                        function () {
                            self.jqPlayerLoad.removeClass('loading');
                            self.jqPlayerCreate.removeClass('loading');
                        }
                    );
                    self.updatePlayerCreateButton();
                    break;

                case 'invalidusername':
                    // The username contains characters that are not allowed (rejected by the sanitizer)
                    self.addValidationError(
                        self.registerFormActive()
                            ? self.jqRegisterName
                            : self.forgotFormActive()
                              ? self.jqForgotName
                              : null,
                        lang.data['USERNAME_INVALID_CHARS']
                    );
                    break;

                // Answers to the settings window's SAVE (one per changed item - see
                // settingsSaveAnswered() in appui.js, which collects their messages).
                case 'passwordChanged':
                    // userserver/js/user.js handleChangePassword saved the new password.
                    // A remembered login hash was made from the old password.
                    self.jqUserHashInput.val('');
                    // The server logged out every remembered device - remember this one again.
                    if (self.savedLogin) self.userclient.sendMakeLoginToken();
                    self.jqSettingsPassword.val('');
                    self.jqSettingsPassword2.val('');
                    self.settingsSaveAnswered(lang.data['PASSWORD_CHANGED']);
                    break;

                case 'emailupdated':
                    // userserver/js/user.js handleUpdateEmail saved the e-mail sent by SAVE.
                    self.userEmail = self.settingsSentEmail;
                    self.settingsSaveAnswered(
                        self.userEmail
                            ? lang.data['EMAIL_UPDATED']
                            : lang.data['EMAIL_REMOVED']
                    );
                    break;

                case 'emailfail':
                    self.settingsSaveAnswered(
                        lang.data['EMAIL_UPDATE_FAILED'],
                        self.jqSettingsEmail
                    );
                    break;

                case 'removed_user_ok':
                case 'removed_user_fail':
                    // Delete account (settings window -> #remove_window): the user server
                    // closes the connection right after either answer (userserver/js/
                    // database/databaselogic.js removeUser) - stash the reason so the
                    // disconnect window shows it instead of a generic message.
                    self.userclient.disconnectReason =
                        data[0] === 'removed_user_ok'
                            ? lang.data['USER_REMOVED']
                            : lang.data['USER_REMOVE_FAILED'];
                    if (data[0] === 'removed_user_ok') {
                        self.forgetSavedLogin(true);
                    }
                    break;

                case 'passwordfail':
                    self.settingsSaveAnswered(
                        lang.data['PASSWORD_CHANGE_FAILED'],
                        self.jqSettingsPassword
                    );
                    break;

                case 'invalidemail':
                    // The optional e-mail on the create-account window was rejected by
                    // userserver/js/user.js's handleCreateUser (Utils.checkInputEmail). The
                    // connection stays open, so the player can fix it or clear it and retry.
                    // (Also answers the settings window's SAVE.)
                    if (self.settingsFormActive()) {
                        self.settingsSaveAnswered(
                            lang.data['EMAIL_INVALID'],
                            self.jqSettingsEmail
                        );
                        break;
                    }
                    if (self.inviteFormActive()) {
                        self.inviteAnswered(data);
                        break;
                    }
                    self.addValidationError(
                        self.forgotFormActive()
                            ? self.jqForgotEmail
                            : self.settingsFormActive()
                              ? self.jqSettingsEmail
                              : self.jqRegisterEmail,
                        self.forgotFormActive()
                            ? lang.data['EMAIL_REQUIRED']
                            : lang.data['EMAIL_INVALID']
                    );
                    break;

                // Answers to the invite window's SEND (userserver/js/user.js
                // handleSendInvite) - see inviteAnswered() in appui.js.
                case 'invitesent':
                case 'invitelimit':
                case 'inviteguest':
                case 'inviteself':
                case 'invitefail':
                    self.inviteAnswered(data);
                    break;

                // CONTINUE's remember-me token was refused (expired, or the password was
                // changed): the username is still filled in.
                case 'invalidtoken':
                    self.addValidationError(self.jqUserPasswordInput, lang.data['LOGIN_AGAIN']);
                    break;

                // "Remember me": the remember-me token for CONTINUE next time
                // (userserver/js/user.js handleMakeLoginToken).
                case 'logintoken':
                    if (self.user && self.user.username) {
                        self.savedLogin = { name: self.user.username, token: String(data[1]) };
                        localforage.setItem('user_name', self.savedLogin.name);
                        localforage.setItem('login_token', self.savedLogin.token);
                    }
                    break;

                case 'passwordreset':
                    // userserver/js/user.js handleForgotPassword - the same answer whether
                    // or not the username and e-mail matched an account. Back to the login
                    // window with the username filled in, ready for the temporary password.
                    self.hideForgotWindow();
                    self.jqUserPasswordInput.val('');
                    self.jqLoginInfo.text(lang.data['PASSWORD_RESET_SENT']);
                    break;

                case 'resetwait':
                    self.addValidationError(null, lang.data['PASSWORD_RESET_WAIT']);
                    break;

                case 'mailunavailable':
                    self.addValidationError(null, lang.data['MAIL_UNAVAILABLE']);
                    break;

                case 'loggedin':
                    // Attempted to log in with the same user multiple times simultaneously.
                    // Server closes the connection right after sending this (see
                    // userserver/js/user.js's handleLoginPlayer) - stash the reason (see the
                    // invalidlogin/userexists lockout branches above for the full rationale)
                    // so the disconnect window shows it instead of a generic message.
                    self.addValidationError(null, lang.data['USER_ALREADY_LOGGEDIN']);
                    self.userclient.disconnectReason =
                        lang.data['USER_ALREADY_LOGGEDIN'];
                    break;

                case 'ban':
                    // Server closes the connection right after sending this (see
                    // userserver/js/user.js's checkUser) - stash the reason.
                    self.addValidationError(null, lang.data['USER_BANNED']);
                    self.userclient.disconnectReason = lang.data['USER_BANNED'];
                    break;

                case 'full':
                    self.addValidationError(null, lang.data['SERVERS_FULL']);
                    self.userclient.disconnectReason = lang.data['SERVERS_FULL'];
                    break;

                case 'noserver':
                    // Server closes the connection right after sending this (see
                    // userserver/js/main.js's handleConnectUser) - stash the reason.
                    self.jqLoginInfo.text('Disconnected.');
                    self.addValidationError(null, lang.data['NOSERVER']);
                    self.userclient.disconnectReason = lang.data['NOSERVER'];
                    break;

                case 'servererror':
                    // The userserver couldn't read or write the database for
                    // this request (login, character list, loading a
                    // character). FIX: this used to go to `default`, which
                    // left the clicked button marked "loading" -- its click
                    // handler ignores clicks while it is -- so the player
                    // couldn't try again without reloading the page.
                    self.addValidationError(
                        null,
                        lang.data['SERVER_ERROR'] || 'A server error occurred. Please try again.'
                    );
                    self.jqPlayerLoad.removeClass('loading');
                    self.jqPlayerCreate.removeClass('loading');
                    self.jqUserLoad.removeClass('loading');
                    self.jqUserCreate.removeClass('loading');
                    self.jqUserGuest.removeClass('loading');
                    self.updatePlayerCreateButton();
                    break;

                default:
                    // FIX: `result` was not in scope here (would throw ReferenceError); use `data[0]`, the switch's own subject
                    self.addValidationError(
                        null,
                        lang.data['LAUNCH_FAILED'].format([
                            data[0] ? data[0] : lang.data['REASON_UNKNOWN']
                        ])
                    );
                    break;
            }
        };

        this.start();
        this.connect();
    }

    connect() {
        config.waitForConfig(this.userClient.bind(this));
    }

    userClient() {
        const self = this;
        this.userclient = new UserClient(config.build, this.useServer);

        this.userclient.fail_callback = function (reason) {
            // FIX: info_callback's switch reads `data[0]` (see its cases just
            // above - 'timeout'/'invalidlogin'/etc are all string tags read
            // from data[0]); passing a plain {success, reason} object here
            // meant data[0] was always undefined, so this always fell through
            // to the generic "(reason unknown)" default-branch message
            // regardless of what `reason` actually said. This was also never
            // actually called from anywhere until userclient.js's
            // connect_error/error/disconnect handlers were wired up to invoke
            // it - pass the shape info_callback actually expects now that it
            // is.
            self.info_callback([reason]);
            self.started = false;
        };
    }

    setGame(game) {
        // FIX (dead code): removed `game.client = game.client;` - a no-op self-assignment,
        // likely a leftover from a refactor where this was meant to assign `this.client`
        // (App doesn't currently have/use a `.client` property, so left out rather than
        // guessing that was the intent).

        this.supportsWorkers = !!window.Worker;
        this.ready = true;

        this.initMenuButton();
        this.initCombatBar();
    }

    startGame(server, ps) {
        this.jqGameHeading.css('display', 'none');

        if (game.started) return;

        log.debug('Starting game with build config.');

        game.useServer = server;

        this.center();

        game.run(server, ps);
        game.start();
    }

    start() {
        const self = this;
        this.jqUserLoad.click(function () {
            if (self.jqUserLoad.hasClass('loading')) return;
            self.tryUserAction(1);
        });
        // REGISTER on the login window now opens the create-account window instead of
        // registering the login fields directly; CREATE there sends the request.
        this.jqUserCreate.click(function () {
            if (self.jqUserCreate.hasClass('loading')) return;
            self.showRegisterWindow();
        });
        // SAVE ACCOUNT in the character-list window, for a guest account.
        this.jqPlayerSave.click(function () {
            self.showUpgradeWindow();
        });
        // INVITE on the character-select screen, and the invite window's buttons.
        this.jqInviteButton.click(function () {
            self.showInviteWindow();
        });
        this.jqInviteSend.click(function () {
            self.trySendInvite();
        });
        this.jqInviteCopy.click(function () {
            self.copyInviteLink();
        });
        this.jqInviteLink.on('focus click', function () {
            this.select();
        });
        this.jqInviteBack.click(function () {
            self.hideInviteWindow();
        });
        this.jqInviteWindow.keydown(function (e) {
            if (e.which === 13) {
                $('input').blur(); // exit keyboard on mobile
                self.trySendInvite();
                return false;
            }
            if (e.which === 27) {
                self.hideInviteWindow();
                return false;
            }
        });
        // Create-account window: "Have an invite code?" shows the invite code row.
        this.jqRegisterInviteLink.click(function () {
            self.updateRegisterInviteRow(true);
        });
        // Continue window: CONTINUE, and "Not you?" / "Sign in or create an account".
        this.jqStartContinue.click(function () {
            self.tryContinue();
        });
        this.jqStartOther.click(function () {
            self.leaveContinueWindow();
        });
        this.jqStartWindow.keydown(function (e) {
            if (e.which === 13) {
                self.tryContinue();
                return false;
            }
        });
        this.jqUserGuest.click(function () {
            if (self.jqUserGuest.hasClass('loading')) return;
            self.tryGuestPlay();
        });
        this.jqUserLoginOpen.click(function () {
            self.setLoginMode(true);
        });
        this.jqUserLoginBack.click(function () {
            self.setLoginMode(false);
        });
        this.jqRegisterSubmit.click(function () {
            if (!self.userReady) return;
            // Greyed out until the Terms / Privacy checkbox is ticked (updateRegisterSubmit).
            if (self.jqRegisterSubmit.hasClass('disabled')) return;
            self.tryUserAction(2);
        });
        this.jqRegisterBack.click(function () {
            self.hideRegisterWindow();
        });
        this.jqRegisterAgree.change(function () {
            self.jqRegisterAgree.removeClass('field-error');
            self.updateRegisterSubmit();
        });
        this.jqForgotLink.click(function () {
            self.showForgotWindow();
        });
        this.jqForgotSubmit.click(function () {
            if (!self.userReady) return;
            self.tryForgotPassword();
        });
        this.jqForgotBack.click(function () {
            self.hideForgotWindow();
        });
        this.jqForgotWindow.keydown(function (e) {
            if (e.which === 13) {
                if (self.userReady) {
                    $('input').blur(); // exit keyboard on mobile
                    self.tryForgotPassword();
                }
                return false;
            }
            if (e.which === 27) {
                self.hideForgotWindow();
                return false;
            }
        });
        this.jqSettingsButton.click(function () {
            self.showSettingsWindow();
        });
        this.jqSettingsSave.click(function () {
            self.trySaveSettings();
        });
        // SAVE only enabled once the e-mail differs from the saved one, or a valid new
        // password is entered twice (`input` also catches mobile keyboards' autocomplete/
        // swipe input, unlike keypress).
        this.settingsFormFields.forEach(function (field) {
            field.on('input', function () {
                self.updateSettingsSaveButton(true);
            });
        });
        this.jqSettingsBack.click(function () {
            self.hideSettingsWindow();
        });
        this.jqSettingsWindow.keydown(function (e) {
            if (e.which === 13) {
                $('input').blur(); // exit keyboard on mobile
                self.trySaveSettings();
                return false;
            }
            if (e.which === 27) {
                self.hideSettingsWindow();
                return false;
            }
        });
        this.jqRegisterWindow.keydown(function (e) {
            if (e.which === 13) {
                if (self.userReady) {
                    $('input').blur(); // exit keyboard on mobile
                    self.tryUserAction(2);
                }
                return false;
            }
            if (e.which === 27) {
                self.hideRegisterWindow();
                return false;
            }
        });
        this.jqPlayerLoad.click(function () {
            if (self.jqPlayerLoad.hasClass('loading')) return;
            if (self.jqPlayerCreate.hasClass('loading')) return;

            self.tryPlayerAction(3);
        });
        // BACK while creating another character: back to the character list.
        this.jqPlayerCancel.click(function () {
            if (self.jqPlayerCreate.hasClass('loading')) return;
            self.clearValidationErrors();
            self.jqPlayerNameInput.val('');
            self.showPlayerLoad();
            self.updatePlayerCreateButton();
        });
    }
}

installAppValidation(App.prototype);
installAppUI(App.prototype);
