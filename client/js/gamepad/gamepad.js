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
// TODO - Add Menu Option Navigation. (Assign Skill, Add stat points, Change Settings, View Leaderboard etc).
/* global PxGamepad */

export const Navigate = {
    NONE: 0,
    LEFT: 1,
    RIGHT: 2,
    UP: 3,
    DOWN: 4
};

// FIX: was a bare global assignment (no var), which throws ReferenceError under ES module
// strict mode. Kept private here (not exported directly) since ES module imports are
// read-only live bindings - gamepadbuttons.js, which needs to reassign this, goes through
// the getGamePadShortcut()/setGamePadShortcut() functions below instead.
let GamePadShortcut = null;

export function getGamePadShortcut() {
    return GamePadShortcut;
}
export function setGamePadShortcut(v) {
    GamePadShortcut = v;
}

// PERF: previously declared as a closure inside interval(), which runs once per game tick
// whenever a gamepad is connected - that allocated a new function object every ~1 tick for no
// reason, since it doesn't capture any per-instance state (`stick`/`deadzone` are just
// parameters). Hoisted to a module-level function so it's created once.
// Gamepad cursor speed, as a fraction of the old (ts >> 3) * scale pixels per
// tick at full stick deflection (that felt a little too fast).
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
    playerPopupMenuContainer: '#playerPopupMenuPartyInvite',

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

// Gamepad's own behavior is split across these mixin modules for readability (gamepad.js
// had grown to ~1270 lines, almost entirely inside the constructor). Unlike the plain-
// function install*(Class.prototype) mixins used elsewhere in this codebase, this class
// builds its methods as per-instance closures (self.xxx = function(){}) rather than
// prototype methods, so these are imported as plain functions instead:
//  - runGamepadNavigation(self, navigate): the funcNavigation() UI-context dispatch
//  - installGamepadButtons(self): registers all the PxGamepad button handlers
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

        // These were previously module-level `export const jqXxx = $(...)` singletons in this
        // file, shared by import across gamepadbuttonsaction.js/cancel.js/face.js/dpad.js/
        // navigation.js. Since only one Gamepad instance is ever created, they're now set once
        // here, in the constructor, and threaded through to those mixin files via `self`
        // (which they already receive as their install*(self) parameter) instead of being
        // imported as shared module bindings.
        self.jqInventoryWindow = $('#allinventorywindow');
        self.jqMenuWindow = $('#menucontainer');
        self.jqSkillWindow = $('#skillsDialog');
        self.jqStatWindow = $('#statsDialog');
        self.jqPlayerPopupWindow = $('#playerPopupMenuContainer');
        self.jqInviteWindow = $('#partyconfirm');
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
        // Shared by installGamepadButtonsAction/installGamepadButtonsFace (both previously
        // declared their own identical `const jqCharacterMenu = $('#charactermenu')`).
        self.jqCharacterMenu = $('#charactermenu');
        // Used by runGamepadNavigation() (gamepadnavigation.js), which - unlike the
        // install*(self) mixins above - runs on every navigation tick rather than once, so
        // its own selector caching has to live here in the constructor rather than in that
        // function itself. jqChangeLookNext is also used by installGamepadButtonsAction
        // (previously its own separate `const jqChangeLookNext = $('#changeLookNext')`).
        self.jqStorePageNavPrev = $('#storePageNavPrev');
        self.jqStorePageNavNext = $('#storePageNavNext');
        self.jqChangeLookPrev = $('#changeLookPrev');
        self.jqChangeLookNext = $('#changeLookNext');

        self.shopPageIndex = 0;
        self.craftPageIndex = 0;
        self.invPageIndex = 0;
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
        self.craftDialogButtons = '#craftDialogStore{0}Button';
        self.storeDialogBuyButton = '#storeDialogStore{0}BuyButton';

        self.bankPages = [
            '#bankDialog0Button',
            '#bankDialog1Button',
            '#bankDialog2Button',
            '#bankDialog3Button',
            '#bankDialogStoreButton',
            '#bankGoldFrame'
        ];
        self.bankPageIndex = 0;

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
        /*if (self.pxgamepad.getGamepad())
	{
		self.enableSelectItem();
	}*/

        installGamepadButtonsFace(self);
        installGamepadButtonsAction(self);
        installGamepadButtonsCancel(self);
        installGamepadButtonsDpad(self);
    }

    interval() {
        if (this.pxgamepad.getGamepad() === null) return;

        const self = this;

        self.pxgamepad.update();

        applyDeadZone(self.pxgamepad.leftStick, 0.1);
        applyDeadZone(self.pxgamepad.rightStick, 0.1);

        self.navigate = Navigate.NONE;

        const p = game.player;
        if (!p || !game.started || !game.ready) return;

        const o = p.orientation;
        if (game.joystick && game.usejoystick) {
            if (!game.joystick.isActive()) {
                self.navigate = Navigate.NONE;
            }
            if (game.joystick.right()) {
                self.navigate = Navigate.RIGHT;
            }
            if (game.joystick.left()) {
                self.navigate = Navigate.LEFT;
            }
            if (game.joystick.up()) {
                self.navigate = Navigate.UP;
            }
            if (game.joystick.down()) {
                self.navigate = Navigate.DOWN;
            }
        }
        if (game.joystick && game.joystick.isActive()) {
            clearInterval(game.autotalk);
        }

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

        const navigate = self.navigate;

        // Walk like a held movement key (main/maininput.js's keyboard()
        // press / release): press once when the pad direction changes, release
        // when it changes again or goes neutral, and never re-press while it's
        // held. FIX: this used to call p.move(dir, true) on every gamepad tick
        // whenever !p.keyMove - and keyMove is briefly false at each tile step
        // and while move() waits out its throttle, so the held direction was
        // "pressed" again and again, each time resetting the walk animation
        // (idle()) and the movement state: the player stuttered. The release
        // check `(p.keyMove & this.movePad) > 0` treated the boolean keyMove as
        // a bit mask (true & 2 and true & 4 are 0), so letting go of down /
        // right was never seen. A window opening or cursor mode now also
        // releases the walk instead of leaving it running.
        let padDir = 0;
        if (!self.isDialogOpen() && !self.navMouse) {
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

        game.movecursor();
        game.updateCursorLogic();

        /*if (!self.isDialogOpen()) {
        self.funcNavigation();
      }*/

        if (navigate !== 0) {
            if (!self.navInterval) self.funcNavigation();
            if (self.navInterval == null) self.resetNavInterval(200);
        } else {
            clearInterval(self.navInterval);
            self.navInterval = null;
        }
    }

    // NOTE (perf): called every gamepad tick (movePad(), ~60/s while a gamepad is
    // connected) and does up to ~20 `.is(':visible')` jQuery calls, each of which
    // forces a layout/style read. The game.*.visible checks above are cheap plain
    // property reads and are deliberately ordered first so the `||` chain
    // short-circuits before reaching the jQuery checks in the common case, but
    // with everything closed this still walks the full list every tick. A real
    // fix would track visibility via the dialogs' own show/hide calls instead of
    // polling the DOM - left as-is since that's a bigger refactor than this pass.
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
            this.jqPlayerPopupWindow.is(':visible') ||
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

    navActive() {
        if (this.pxgamepad.getGamepad() === null) return true;
        return this.navigate !== 0;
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
