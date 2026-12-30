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

/* global PxGamepad */

export const Navigate = {
    NONE: 0,
    LEFT: 1,
    RIGHT: 2,
    UP: 3,
    DOWN: 4
};

// Not exported: an import can't be assigned to. gamepadbuttons.js uses
// getGamePadShortcut()/setGamePadShortcut() below.
let GamePadShortcut = null;

export function getGamePadShortcut() {
    return GamePadShortcut;
}
export function setGamePadShortcut(v) {
    GamePadShortcut = v;
}

// Gamepad cursor speed, as a fraction of (ts >> 3) * scale pixels per tick at full stick
// deflection.
const CURSOR_SPEED = 0.6;

function applyDeadZone(stick, deadzone) {
    const dzx = Math.abs(stick.x);
    if (dzx < deadzone) stick.x = 0;
    const dzy = Math.abs(stick.y);
    if (dzy < deadzone) stick.y = 0;
}

const selectFirstItem = {
    socialconfirm: '#socialconfirmyes',
    diedwindow: '#respawn',
    dialogModalConfirm: '#dialogModalConfirmButton1',
    dialogModalNotify: '#dialogModalNotifyButton1',
    dropDialog: '#dropAccept',

    allinventorywindow: '#equipBackground0',
    statsDialog: '#charAddAttack',
    skillsDialog: '#skill0 div.skillbody',
    questlog: '#questCloseButton',
    socialwindow: '#socialclose',
    settings: '#settingchat',
    auctionSellDialog: '#auctionSellAccept',
    bankDialog: '#bankDialogBank0Background',
    appearanceDialog: '#storeDialogStore1Button',
    craftDialog: '#craftDialogStore0Button',
    shopDialog: '#shopSKU',
    storeDialog: '#storeDialogStore0Button',

    menucontainer: '#inventorybutton',

    shortcut_bar: '#shortcut0',
    combatContainer: '#shortcut0'
};

// Unlike the other classes here, Gamepad makes its methods in the constructor, so these are plain
// functions that take the Gamepad:
// - runGamepadNavigation(self, navigate): moves the selection in whichever window is open
// - installGamepadButtons(self): the button handlers
import { runGamepadNavigation } from './gamepadnavigation.js';
import { installGamepadButtonsFace } from './gamepadbuttonsface.js';
import { installGamepadButtonsAction } from './gamepadbuttonsaction.js';
import { installGamepadButtonsCancel } from './gamepadbuttonscancel.js';
import { installGamepadButtonsDpad } from './gamepadbuttonsdpad.js';
import { game } from '../context.js';
import { G_TILESIZE } from '../constants.js';
import Utils from '../utils.js';

export default class Gamepad {
    constructor(game) {
        const self = this;

        // Used by the gamepadbuttons*.js and gamepadnavigation.js files.
        self.jqInventoryWindow = $('#allinventorywindow');
        self.jqMenuWindow = $('#menucontainer');
        self.jqSkillWindow = $('#skillsDialog');
        self.jqStatWindow = $('#statsDialog');
        self.jqInviteWindow = $('#socialconfirm');
        self.jqQuestWindow = $('#questlog');
        self.jqSocialWindow = $('#socialwindow');
        self.jqSettingsWindow = $('#settings');
        self.jqLeaderWindow = $('#leaderboard');
        self.jqDropWindow = $('#dropDialog');
        self.jqInputWindow = $('#inputDialog');
        self.jqConfirmWindow = $('#dialogModalConfirm');
        self.jqNotifyWindow = $('#dialogModalNotify');
        self.jqDiedWindow = $('#diedwindow');
        self.jqAuctionSellWindow = $('#auctionSellDialog');
        self.jqAchievementWindow = $('#achievementlog');
        self.jqShopWindow = $('#shopDialog');
        self.jqBankWindow = $('#bankDialog');
        self.jqLooksWindow = $('#appearanceDialog');
        self.jqLooksPreview = $('#looksDialogPlayer');
        self.jqCharacterMenu = $('#charactermenu');
        // Used by runGamepadNavigation() (gamepadnavigation.js), which runs every tick.
        self.jqStorePageNavPrev = $('#storePageNavPrev');
        self.jqStorePageNavNext = $('#storePageNavNext');
        self.jqCraftPageNavPrev = $('#craftPageNavPrev');
        self.jqCraftPageNavNext = $('#craftPageNavNext');
        self.jqChangeLookPrev = $('#changeLookPrev');
        self.jqChangeLookNext = $('#changeLookNext');

        self.shopPageIndex = 0;
        self.craftPageIndex = 0;
        self.storeDialogSide = [
            '#storeDialogStore0Button',
            '#storeDialogStore1Button',
            '#storeDialogStore2Button',
            '#storeDialogStore3Button'
        ];
        self.looksDialogSide = [
            '#storeDialogStore0Button',
            '#storeDialogStore3Button'
        ];
        self.craftDialogSide = [
            '#craftDialogStore0Button',
            '#craftDialogStore1Button',
            '#craftDialogStore2Button'
        ];
        self.storeDialogBuyButton = '#storeDialogStore{0}BuyButton';
        self.craftDialogBuyButton = '#craftDialogStore{0}BuyButton';

        self.playerInventory = '#inventoryitembackground{0}';
        self.playerBank = '#bankDialogBank{0}Background';
        self.playerEquipment = [
            '#equipBackground0',
            '#equipBackground1',
            '#equipBackground2',
            '#equipBackground3',
            '#equipBackground4'
        ];
        self.playerShortcut = [
            '#attack-shortcut',
            '#scbackground0',
            '#scbackground1',
            '#scbackground2',
            '#scbackground3',
            '#scbackground4',
            '#scbackground5'
        ];

        self.playerDialogSkill = '#skill{0} div.skillbody';
        self.playerDialogStat = [
            '#charAddAttack',
            '#charAddDefense',
            '#charAddHealth',
            /*"#charAddEnergy",*/ '#charAddLuck'
        ];
        self.playerSettings = [
            '#buttonchat',
            '#buttonsound',
            '#buttonjoystick',
            '#buttonmenucolor',
            '#buttonbuttoncolor'
        ];
        self.leaderboardselect = ['#lbselect', '#lbindex'];

        self.mainButtonsActive = false;
        self.mainButtons = ['#charactermenu', '#chatbutton'];

        // Every MENU window button in order (index.html #menucontainer);
        // gamepadnavigation.js skips any not showing.
        self.menuButtons = [
            '#chatmenutile',
            '#inventorybutton',
            '#characterbutton',
            '#skillbutton',
            '#helpbutton',
            '#achievementbutton',
            '#rankingsbutton',
            '#partybutton',
            '#guildbutton',
            '#warpbutton',
            '#storebutton',
            '#settingsbutton'
        ];

        self.navMouse = false;

        self.navigate = Navigate.NONE;
        self.navNone = false;

        self.movePad = false;

        self.shortcutAssign = 0;
        self.selectedItem = null;
        self.dpadX = 0;
        self.dpadY = 0;

        self.resetNavInterval = function (speed) {
            clearInterval(self.navInterval);
            self.navInterval = setInterval(function () {
                self.funcNavigation();
            }, speed);
        };

        self.funcNavigation = function () {
            if (self.navNone) {
                return;
            }
            if (!self.isActive()) {
                return;
            }

            const navigate = self.navigate;

            runGamepadNavigation(self, navigate);
        };

        self.setSelectedItem = function (val) {
            //{
            const defHighlight = '3px solid rgb(0, 0, 255)';
            if (self.selectedItem) {
                if (
                    !GamePadShortcut ||
                    GamePadShortcut.item !== self.selectedItem
                ) {
                    self.selectedItem.css('border', self.selectedItemBorder);
                    self.selectedItemBorder = null;
                }
            }

            if (val) {
                self.selectedItemBorder = val.css('border');
                val.css({ border: defHighlight });
                self.selectedItem = val;
            }
            //}
        };

        self.pxgamepad = new PxGamepad();

        self.pxgamepad.start();

        // The shortcut bar shows the gamepad combos (L+A ...) only while a gamepad
        // is connected. Browsers report one once a button on it is pressed.
        const showGamepadLabels = function () {
            $('body').toggleClass('gamepad-connected', self.pxgamepad.getGamepad() !== null);
        };
        $(window).on('gamepadconnected gamepaddisconnected', showGamepadLabels);
        showGamepadLabels();

        self.joystickSide = 0;
        self.joystickIndex = 0;
        self.joystickX = 0;
        self.joystickY = 0;
        self.dpadActive = false;

        installGamepadButtonsFace(self);
        installGamepadButtonsAction(self);
        installGamepadButtonsCancel(self);
        installGamepadButtonsDpad(self);
    }

    interval() {
        const self = this;
        const connected = self.isActive();
        // The on-screen joystick (Settings) walks too, with or without a gamepad.
        const joystick = game.usejoystick ? game.joystick : null;
        // movePad: still walking for one of them, which was unplugged or turned off.
        if (!connected && !joystick && !self.movePad) return;

        if (connected) {
            self.pxgamepad.update();

            applyDeadZone(self.pxgamepad.leftStick, 0.1);
            applyDeadZone(self.pxgamepad.rightStick, 0.1);
        }

        self.navigate = Navigate.NONE;

        const p = game.player;
        if (!p || !game.started || !game.ready) return;

        if (joystick && joystick.isActive()) {
            if (joystick.right()) self.navigate = Navigate.RIGHT;
            else if (joystick.left()) self.navigate = Navigate.LEFT;
            else if (joystick.up()) self.navigate = Navigate.UP;
            else self.navigate = Navigate.DOWN;
            clearInterval(game.autotalk);
        }
        if (connected) self.readSticks();

        const navigate = self.navigate;

        // Walk like a held movement key (main/maininput.js's keyboard() press / release): press
        // once when the pad direction changes, release when it changes again or goes neutral, and
        // never re-press while it's held - each press resets the walk animation. Don't go by
        // p.keyMove for this: it's briefly false at every tile step. A window opening or cursor
        // mode also releases the walk.
        let padDir = 0;
        if (navigate !== Navigate.NONE && !self.isDialogOpen() && !self.navMouse) {
            if (navigate === Navigate.LEFT) padDir = 3;
            else if (navigate === Navigate.RIGHT) padDir = 4;
            else if (navigate === Navigate.UP) padDir = 1;
            else if (navigate === Navigate.DOWN) padDir = 2;
        }
        if (padDir !== (this.movePad || 0)) {
            if (this.movePad) p.move(this.movePad, false);
            this.movePad = padDir;
            if (padDir) p.move(padDir, true);
        }

        if (connected) {
            game.movecursor();
            game.updateCursorLogic();
        }

        if (navigate !== 0) {
            if (!self.navInterval) self.funcNavigation();
            if (self.navInterval == null) self.resetNavInterval(200);
        } else {
            clearInterval(self.navInterval);
            self.navInterval = null;
        }
    }

    // The gamepad's sticks and d-pad: a direction to walk or navigate in, and moving the cursor.
    readSticks() {
        const self = this;
        const ignorezone = 0.25;
        const modx = self.dpadX || self.pxgamepad.leftStick.x,
            mody = self.dpadY || self.pxgamepad.leftStick.y;

        const modxa = Math.abs(modx),
            modya = Math.abs(mody);
        const mod = Math.max(modxa, modya);
        if (mod > ignorezone) {
            if (modxa > modya) {
                self.navigate = modx > 0 ? Navigate.RIGHT : Navigate.LEFT;
            } else {
                self.navigate = mody > 0 ? Navigate.DOWN : Navigate.UP;
            }
        }

        const mouse = game.mouse,
            width = game.renderer.renderer.screen.width,
            height = game.renderer.renderer.screen.height,
            ts = G_TILESIZE,
            speed = (ts >> 3) * game.renderer.scale * CURSOR_SPEED;

        const modx2 = self.navMouse
                ? self.dpadX || self.pxgamepad.leftStick.x
                : self.pxgamepad.rightStick.x,
            mody2 = self.navMouse
                ? self.dpadY || self.pxgamepad.leftStick.y
                : self.pxgamepad.rightStick.y;
        const modxa2 = Math.abs(modx2),
            modya2 = Math.abs(mody2),
            mod2 = Math.max(modxa2, modya2);

        if (mod2 > ignorezone) {
            mouse.x += modx2 * speed;
            mouse.y += mody2 * speed;
        }

        game.mouse.x = ~~Utils.clamp(0, width - 1, mouse.x);
        game.mouse.y = ~~Utils.clamp(0, height - 1, mouse.y);
    }

    // Runs every gamepad tick. The cheap `visible` properties come first, because each
    // .is(':visible') makes the browser check the layout.
    isDialogOpen() {
        return (
            game.storeDialog.visible ||
            game.bankDialog.visible ||
            game.auctionDialog.visible ||
            game.appearanceDialog.visible ||
            game.craftDialog.visible ||
            this.jqMenuWindow.is(':visible') ||
            this.jqInventoryWindow.is(':visible') ||
            this.jqSkillWindow.is(':visible') ||
            this.jqStatWindow.is(':visible') ||
            this.jqInviteWindow.is(':visible') ||
            this.jqQuestWindow.is(':visible') ||
            this.jqAchievementWindow.is(':visible') ||
            this.jqSocialWindow.is(':visible') ||
            this.jqSettingsWindow.is(':visible') ||
            this.jqLeaderWindow.is(':visible') ||
            this.jqDropWindow.is(':visible') ||
            this.jqInputWindow.is(':visible') ||
            this.jqConfirmWindow.is(':visible') ||
            this.jqNotifyWindow.is(':visible') ||
            this.jqAuctionSellWindow.is(':visible') ||
            this.jqDiedWindow.is(':visible') ||
            this.jqShopWindow.is(':visible') ||
            this.jqLooksWindow.is(':visible') ||
            this.jqLooksPreview.is(':visible') ||
            this.mainButtonsActive
        );
    }

    isActive() {
        return this.pxgamepad.getGamepad() !== null;
    }

    dialogNavigate(direction) {
        this.joystickSide = 0;
        this.joystickIndex = 0;
        this.joystickX = 0;
        this.joystickY = 0;
    }

    dialogOpen(dialog) {
        this.setSelectedItem(null);
        for (let k in selectFirstItem) {
            if ($('#' + k).is(':visible')) {
                this.setSelectedItem($(selectFirstItem[k]));
                break;
            }
        }
        this.dialogNavigate();
    }

    dialogClose() {}
}
