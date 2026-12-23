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

// The page around the game: the account screens before it starts (screens/),
// and the bars, chat box, menu and small dialogs over it (hud/).
//
// Imported for its side effect: it sets the global `localforage`. Here because
// main.js imports App before Game, so it's there for everything else.
import '../lib/localforage.js';
/* global localforage */
import User from '../userclient/user.js';
import UserClient from '../userclient/userclient.js';
import config from '../config.js';
import { game, setApp } from '../context.js';
import lang from '../data/langdata.js';
import log from '../log.js';
import ANSWERS from './answers.js';
import { clearFormErrors, filterChat, filterNames, showFormError } from './forms.js';
import LoginScreen from './screens/loginscreen.js';
import RegisterScreen from './screens/registerscreen.js';
import ForgotScreen from './screens/forgotscreen.js';
import SettingsScreen from './screens/settingsscreen.js';
import InviteScreen from './screens/invitescreen.js';
import CharacterScreen from './screens/characterscreen.js';
import ChatBox from './hud/chatbox.js';
import CountDialog from './hud/countdialog.js';
import GameMenu from './hud/gamemenu.js';
import PlayerBars from './hud/playerbars.js';
import SpeakerPortrait from './hud/speakerportrait.js';
import TargetFrame from './hud/targetframe.js';

export default class App {
    constructor() {
        setApp(this); // first: code called from here already uses `app`

        // The account, which the screens share.
        this.userclient = null;
        this.userReady = false; // the user server takes logins
        this.hashChallenge = ''; // for this connection's password hashes (UC_VERSION)
        this.user = null; // who's logging in, or logged in
        this.loggedIn = false;
        this.isGuest = false;

        this.jqAboutButton = $('#aboutbutton');
        this.login = new LoginScreen(this);
        this.register = new RegisterScreen(this);
        this.forgot = new ForgotScreen(this);
        this.settings = new SettingsScreen(this);
        this.invite = new InviteScreen(this);
        this.characters = new CharacterScreen(this);
        this.screens = [this.login, this.register, this.forgot, this.settings, this.invite, this.characters];

        // Over the game, once it's on.
        this.bars = new PlayerBars();
        this.targetFrame = new TargetFrame();
        this.portrait = new SpeakerPortrait();
        this.chatBox = new ChatBox();
        this.menu = new GameMenu(this);
        this.moveDialog = new CountDialog('drop'); // how many items, or how much gold
        this.priceDialog = new CountDialog('auctionSell');

        filterNames('#user_name, #register_name, #forgot_name, #player_name, #shopUsername');
        filterChat('#chatinput');
        this.applySavedColors();

        this.login.load();
        this.register.readInviteCode();
        config.waitForConfig(() => {
            this.userclient = new UserClient(config.build, this.useServer);
        });
    }

    // The colours chosen in the game's settings (settingshandler.js, which only
    // runs once the game starts), for the login screens too.
    applySavedColors() {
        const jqButtons = $('div.frame-new-button');
        localforage.getItem('menucolor', (err, color) => {
            if (!color) return;
            $(':root').css('--pixel-bg', color);
            $('#buttonmenucolor').val(color);
        });
        localforage.getItem('buttoncolor', (err, color) => {
            if (!color) return;
            jqButtons.css('background-color', color);
            $('#buttonbuttoncolor').val(color);
        });
    }

    // ---- Account

    onUserReady() {
        this.userReady = true;
        this.login.serverReady();
    }

    // Who the next request is for.
    setUser(username, password) {
        this.user = new User(this.userclient, username, password);
        this.userclient.user = this.user;
        return this.user;
    }

    // Any answer from the user server but the player list (answers.js), or why
    // the connection failed.
    answered(data) {
        this.login.continueAnswered(data[0]);
        if (!this.login.guestAnswered(data)) {
            const answer = ANSWERS.get(data[0]);
            if (answer) answer(this, data);
            else this.showError('LAUNCH_FAILED', [data[0] || lang.data['REASON_UNKNOWN']]);
        }
        this.register.guestSave = null;
    }

    // ---- Errors on the account screens

    text(key, args) {
        const text = lang.data[key] || key;
        return args ? text.format(args) : text;
    }

    showError(key, args) {
        this.showFormError(null, this.text(key, args));
    }

    // field: the input it's about, or null.
    showFormError(field, text) {
        if (field) this.login.reveal(field);
        showFormError(field, text);
    }

    // The server closes the connection right after this: the error window will
    // give the same reason (net/connection.js).
    closedBecause(key) {
        this.showError(key);
        this.userclient.disconnectReason = this.text(key);
    }

    clearFormErrors() {
        const open = this.screens.find((screen) => screen.isOpen());
        if (open) clearFormErrors(open.fields);
    }

    // The fields of the open account window.
    accountFields() {
        const open = this.screens.find((screen) => screen !== this.characters && screen.isOpen());
        return (open || this.login).fields;
    }

    // The error window is a separate one, over everything (net/connection.js).
    showErrorWindow() {
        this.jqAboutButton.hide();
        this.characters.jqSettings.hide();
        this.characters.jqInvite.hide();
        $('#errorwindow').show();
    }

    // ---- Starting the game

    setGame(game) {
        this.bars.listen(game);
        $(window).resize(() => this.resize());
    }

    startGame(server, ps) {
        if (game.started) return;
        log.debug('Starting game with build config.');
        game.useServer = server;
        this.center();
        game.run(server, ps);
        game.start();
    }

    // Scrolls an old phone browser's address bar away.
    center() {
        window.scrollTo(0, 1);
    }

    resize() {
        if (!game.started) return;
        game.resize(game.zoom); // also the health and exp bars
        this.bars.showLook();
    }
}
