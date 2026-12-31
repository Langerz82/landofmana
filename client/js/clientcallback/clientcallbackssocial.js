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

// Login, chat messages, disconnect handling, notifications, party updates. Added to
// ClientCallbacks.prototype by clientcallbacks.js.
import { game } from '../context.js';

export function installClientCallbacksSocial(proto) {
    proto.onChatMessage = function ({ id: entityId, text: message, name }) {

        if (!game.chathandler.processReceiveMessage(entityId, message)) {
            const entity = game.getEntityById(entityId);
            if (entity) {
                if (game.camera.isVisible(entity))
                    game.bubbleManager.create(entity, message);

                game.chathandler.addNormalChat(entity, message);
            } else if (name) {
                // Someone we can't see (another map): the server sends the name.
                game.chathandler.addNormalChat({ name }, message);
            }
        }
        game.audioManager.playSound('chat');
    };

    proto.onNotify = function ({ group, text, vars }) {
        // The server telling us whether admin mode is on (gameserver
        // player.js sendAdminMode()): not a chat message.
        if (group === 'ADMIN_MODE') {
            // kept on the game, not the player object, so it holds whenever
            // the player object is created
            game.adminMode = Number(vars[0]) === 1;
            if (game.chathandler) game.chathandler.setAdminLog(game.adminMode);
            return;
        }
        // NPCs on this map with no more quests for us (gameserver
        // PlayerQuests.sendNpcQuestState()): no guide arrows to them.
        if (group === 'NPC_NO_QUESTS') {
            game.npcNoQuests = {};
            for (const id of vars) game.npcNoQuests[Number(id)] = true;
            return;
        }
        // At login: NPCs holding a quest reward we haven't collected yet
        // (gameserver PlayerQuests.sendPendingRewards()) -- go back to them.
        if (group === 'QUEST_REWARDS_PENDING') {
            for (const id of vars) game.questReturn[Number(id)] = true;
            return;
        }
        game.showNotification([group, text, ...vars]);
    };

    proto.onParty = function ({ kind, members, id, name }) {
        if (kind === 1) {
            game.socialHandler.setPartyMembers(members);
        }
        if (kind === 2) {
            const player = game.getEntityById(id);
            // (not in view, e.g. on another map: just the name the server sent)
            if (player || name) game.socialHandler.inviteParty(player || { name });
        }
    };

    proto.onGuild = function (news) {
        const sh = game.socialHandler;
        if (news.kind === 1) {
            const members = [];
            for (let i = 0; i + 1 < news.members.length; i += 2) {
                members.push({ name: String(news.members[i]), online: Number(news.members[i + 1]) === 1 });
            }
            sh.setGuild(news.id, news.name, members);
        } else if (news.kind === 2) {
            sh.inviteGuild(news.id, news.name, news.inviter);
        } else if (news.kind === 3) {
            game.chathandler.addLine(
                '[Guild] ' + news.sender + ': ' + news.text,
                'rgba(120, 255, 140, 1)'
            );
            game.audioManager.playSound('chat');
        }
    };
}
