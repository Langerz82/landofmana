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

// Mixin extracted from clientcallbacks.js: Login, chat messages, disconnect handling, notifications, party updates.
// Applied onto ClientCallbacks.prototype via install*(...) call in clientcallbacks.js; not a standalone class.
import { game } from '../context.js';

export function installClientCallbacksSocial(proto) {
    proto.onLogin = function () {
        this.client.sendLogin(game.player);
    };

    proto.onChatMessage = function (data) {
        // FIX: gameserver/js/net/message.js's Messages.Chat sends [WC_CHAT,
        // playerId, group, message] -- after gameclient.js's receiveAction()
        // strips the type byte, `data` here is [playerId, group, message], so
        // the real chat text is data[2], not data[1] (that's the group,
        // e.g. "world"/"whisper"). Every chat message -- not just the new
        // whisper command -- was rendering as the literal group name instead
        // of what the player actually typed.
        const entityId = Number(data[0]);
        const message = data[2];

        if (!game.chathandler.processReceiveMessage(entityId, message)) {
            const entity = game.getEntityById(entityId);
            if (entity) {
                if (game.camera.isVisible(entity))
                    game.bubbleManager.create(entity, message);

                game.chathandler.addNormalChat(entity, message);
            } else if (data[3]) {
                // Someone we can't see (another map): the server sends the name.
                game.chathandler.addNormalChat({ name: String(data[3]) }, message);
            }
        }
        game.audioManager.playSound('chat');
    };

    // TODO - Try and reconnect on dc.
    proto.onDisconnected = function (message) {
        if (game.player) {
            game.player.die();
        }
        if (game.disconnect_callback) {
            game.disconnect_callback(message);
        }
        for (let dialog of game.dialogs) dialog.hide();
    };

    proto.onNotify = function (data) {
        // The server telling us whether admin mode is on (gameserver
        // player.js sendAdminMode()): not a chat message.
        if (data[0] === 'ADMIN_MODE') {
            // kept on the game, not the player object, so it holds whenever
            // the player object is created
            game.adminMode = Number(data[2]) === 1;
            if (game.chathandler) game.chathandler.setAdminLog(game.adminMode);
            return;
        }
        // NPCs on this map with no more quests for us (gameserver
        // PlayerQuests.sendNpcQuestState()): no guide arrows to them.
        if (data[0] === 'NPC_NO_QUESTS') {
            game.npcNoQuests = {};
            for (const id of data.slice(2)) game.npcNoQuests[Number(id)] = true;
            return;
        }
        // At login: NPCs holding a quest reward we haven't collected yet
        // (gameserver PlayerQuests.sendPendingRewards()) -- go back to them.
        if (data[0] === 'QUEST_REWARDS_PENDING') {
            for (const id of data.slice(2)) game.questReturn[Number(id)] = true;
            return;
        }
        game.showNotification(data);
    };

    proto.onParty = function (data) {
        const partyType = Number(data.shift());
        if (partyType === 1) {
            game.socialHandler.setPartyMembers(data);
        }
        if (partyType === 2) {
            const id = Number(data[0]);
            const player = game.getEntityById(id);
            // (not in view, e.g. on another map: just the name the server sent)
            if (player || data[1]) game.socialHandler.inviteParty(player || { name: String(data[1]) });
        }
    };

    // WC_GUILD (gameserver/js/net/message.js Messages.Guild/GuildInvite/GuildChat)
    proto.onGuild = function (data) {
        const type = Number(data.shift());
        const sh = game.socialHandler;
        if (type === 1) {
            // [guildId, guildName, name, online, name, online, ...]
            const id = Number(data.shift());
            const name = String(data.shift() || '');
            const members = [];
            for (let i = 0; i + 1 < data.length; i += 2) {
                members.push({ name: String(data[i]), online: Number(data[i + 1]) === 1 });
            }
            sh.setGuild(id, name, members);
        } else if (type === 2) {
            // [guildId, guildName, inviterName]
            sh.inviteGuild(Number(data[0]), String(data[1]), String(data[2]));
        } else if (type === 3) {
            // [senderName, message]
            game.chathandler.addLine(
                '[Guild] ' + data[0] + ': ' + data[1],
                'rgba(120, 255, 140, 1)'
            );
            game.audioManager.playSound('chat');
        }
    };
}
