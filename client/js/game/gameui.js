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

// Mixin extracted from game.js: HUD/callback plumbing: onGameStart/onPlayerDeath/etc callback registration, resize, updateBars/updateExpBar, showNotification, say, respawnPlayer.
// Applied onto Game.prototype via install*(...) call in game.js; not a standalone class.
/* global Types, lang, game */
import { langVariant } from '../quest.js';

export function installGameUI(proto) {
    proto.say = function (message) {
        // Admin "/select" with no entity id: select the entity the player has
        // targeted, by sending its id (the server checks the player is an
        // admin and that it's a selectable NPC -- gameserver
        // packets/admincommands.js).
        if (/^\/select(\s|$)/i.test(String(message).trim())) {
            if (/^\/select\s*$/i.test(String(message).trim())) {
                const target = this.player && this.player.target;
                if (target) message = '/select ' + target.id;
            }
            // a typed /select replaces whatever a click selected
            // (gameinteractioninput.js adminSelectEntity())
            this.adminSelected = null;
        }
        //All commands must be handled server sided.
        if (!this.chathandler.processSendMessage(message)) {
            this.client.sendChat(message);
        }
    };

    proto.respawnPlayer = function () {
        log.debug('Beginning respawn');

        this.player.revive();

        this.updateBars();

        this.initPlayer(true);

        this.started = true;
        this.client.sendPlayerRevive();

        log.debug('Finished respawn');
    };

    proto.onGameStart = function (callback) {
        this.gamestart_callback = callback;
    };

    proto.onClientError = function (callback) {
        this.clienterror_callback = callback;
    };

    proto.onDisconnect = function (callback) {
        this.disconnect_callback = callback;
    };

    proto.onPlayerDeath = function (callback) {
        this.playerdeath_callback = callback;
    };

    proto.onUpdateTarget = function (callback) {
        this.updatetarget_callback = callback;
    };

    proto.onPlayerExpChange = function (callback) {
        this.playerexp_callback = callback;
    };

    proto.onPlayerHealthChange = function (callback) {
        this.playerhp_callback = callback;
    };

    proto.onBarStatsChange = function (callback) {
        this.barstats_callback = callback;
    };

    proto.onPlayerHurt = function (callback) {
        this.playerhurt_callback = callback;
    };

    proto.onNotification = function (callback) {
        this.notification_callback = callback;
    };

    proto.resize = function (zoomMod) {
        this.renderer.resizeCanvases(zoomMod);
        this.updateBars();
        this.updateExpBar();

        this.inventoryDialog.refreshInventory();
        if (this.storeDialog.visible) this.storeDialog.rescale();
        if (this.bankDialog.visible) {
            this.bankDialog.rescale();
        }
    };

    proto.updateBars = function () {
        const p = this.player;
        if (p && this.playerhp_callback) {
            this.playerhp_callback(p.stats.hp, p.stats.hpMax);
        }
    };

    proto.updateExpBar = function () {
        if (this.player && this.playerexp_callback) {
            const exp = this.player.stats.exp.base;
            const level = Types.getLevel(exp);
            this.playerexp_callback(level, exp);
        }
    };

    // One tutorial tip (a lang.json key) as a yellow "[TUTORIAL]: ..." chat
    // line.
    // Phones and tablets get the "<key>_TOUCH" version when there is one
    // (quest.js langVariant).
    // popup: also show it in the alert box, like an achievement, so it can't be
    // missed (the chat line stays, to read again later) -- the welcome tip for
    // a character with 0 exp (gamecallbacks.js).
    proto.showTutorialTip = function (key, popup) {
        const tip = langVariant(lang.data, key);
        if (!tip || !this.chathandler) return;
        this.chathandler.addGameNotification(
            '[' + lang.data['TUTORIAL'] + ']',
            tip
        );
        if (popup && this.userAlarm) {
            const title = lang.data['TUTORIAL_WELCOME_TITLE'] || 'Welcome!';
            this.userAlarm.alert(title, tip, 'quest', 7000, null, 'welcome');
        }
    };

    // The beginner NPC (gameserver/data/maps/map1/entity.json), whom the welcome
    // tips point new players to. Same in the Godot client (world.gd).
    const TUTORIAL_GUIDE_NAME = 'Guide Aria';

    // A conversation with `entity` started (gamedialogue.js createMessage): if
    // it's the beginner NPC, the welcome is done -- take away the welcome alert
    // (showing or waiting) and the welcome tips not shown yet, which tell the
    // player to go and find her.
    proto.onTalkTo = function (entity) {
        if (!entity || entity.name !== TUTORIAL_GUIDE_NAME) return;
        if (this.userAlarm) this.userAlarm.remove('welcome');
        (this.tutorialTipTimers || []).forEach((t) => clearTimeout(t));
        this.tutorialTipTimers = [];
    };

    proto.showNotification = function (data) {
        const group = data.shift();
        const text = data.shift();

        // Tutorial tips from the server (gameserver tutorial.js).
        if (group === 'TUTORIAL') {
            this.showTutorialTip(text);
            return;
        }

        let message = lang.data[text];
        if (message && data.length > 0) message = lang.data[text].format(data);

        if (group.indexOf('GLOBAL') === 0) {
            message = text;
            game.renderer.pushAnnouncement(message, 10000);
            return;
        }

        if (group.indexOf('NOTICE') === 0) {
            game.renderer.pushAnnouncement(message, 10000);
            return;
        }

        if (group.indexOf('SHOP') === 0 || group.indexOf('INVENTORY') === 0) {
            if (this.craftDialog.visible) {
                game.notifyDialog.notify(message);
            } else if (this.storeDialog.visible) {
                game.notifyDialog.notify(message);
            } else if (this.auctionDialog.visible) {
                game.notifyDialog.notify(message);
            } else if (this.appearanceDialog.visible) {
                if (group.indexOf('SHOP') === 0) {
                    game.notifyDialog.notify(message);
                }
            }
        }
        this.chathandler.addNotification(message);
    };
}
