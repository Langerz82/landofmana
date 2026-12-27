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

// Every message the game server sends, and what handles it. To add one: its
// type in shared/js/gametypes.js, a line here, and the method it calls (most
// are in clientcallback/, by subject). `data` is the message without its type.
import { game } from '../context.js';
import Types from '../../shared/js/gametypes.js';
import { onMessage as onClientData } from '../net/clientdata.js';

const M = Types.Messages;

const GAME_MESSAGES = new Map([
    // the connection itself (gameclient.js, net/connection.js)
    [M.BI_SYNCTIME, (client, data) => client.onSyncTime(data)],
    [M.WC_VERSION, (client, data) => client.onVersion(data)],
    [M.WC_ERROR, (client, data) => client.onServerError(data)],
    [M.WC_CLIENTDATA, (client, data) => onClientData(data)],

    // the player (clientcallbacksplayerstate.js, clientcallbackscombat.js)
    [M.WC_PLAYER, (client, data) => client.callbacks.onPlayer(data)],
    [M.WC_PLAYERINFO, (client, data) => client.callbacks.onPlayerInfo(data)],
    [M.WC_STAT, (client, data) => client.callbacks.onPlayerStat(data)],
    [M.WC_STATINFO, (client, data) => client.callbacks.onStatInfo(data)],
    [M.WC_LEVELUP, (client, data) => client.callbacks.onPlayerLevelUp(data)],
    [M.WC_ITEMLEVELUP, (client, data) => client.callbacks.onPlayerItemLevelUp(data)],

    // maps and entities (clientcallbacksmap.js, clientcallbacksspawn.js,
    // clientcallbacksmovement.js, clientcallbacksupdates.js)
    [M.WC_TELEPORT_MAP, (client, data) => client.callbacks.onPlayerTeleportMap(data)],
    [M.WC_SPAWN, (client, data) => client.onSpawn(data)],
    [M.WC_DESPAWN, (client, data) => client.callbacks.onDespawnEntity(data)],
    [M.WC_MOVE, (client, data) => client.callbacks.onEntityMove(data)],
    [M.WC_MOVEPATH, (client, data) => client.callbacks.onEntityMovePath(data)],
    [M.WC_SET_SPRITE, (client, data) => client.callbacks.onSetSprite(data)],
    [M.WC_SET_ANIMATION, (client, data) => client.callbacks.onSetAnimation(data)],
    [M.WC_BLOCK_MODIFY, (client, data) => client.callbacks.onBlockModify(data)],

    // combat and skills (clientcallbackscombat.js, clientcallbacksskills.js)
    [M.WC_DAMAGE, (client, data) => client.callbacks.onCharacterDamage(data)],
    [M.WC_CHANGEPOINTS, (client, data) => client.callbacks.onCharacterChangePoints(data)],
    [M.WC_SKILLLOAD, (client, data) => client.callbacks.onSkillLoad(data)],
    [M.WC_SKILL_XP, (client, data) => client.callbacks.onSkillXP(data)],
    [M.WC_SKILL_CAST, (client, data) => client.callbacks.onSkillCast(data)],
    [M.WC_SKILLEFFECTS, (client, data) => client.callbacks.onSkillEffects(data)],

    // items and shops (clientcallbacksinventory.js)
    [M.WC_ITEMSLOT, (client, data) => client.callbacks.onItemSlot(data)],
    [M.WC_GOLD, (client, data) => client.callbacks.onGold(data)],
    [M.WC_AUCTIONOPEN, (client, data) => client.callbacks.onAuction(data)],
    [M.WC_APPEARANCE, (client, data) => client.callbacks.onAppearance(data)],
    [M.WC_HARVEST, (client, data) => client.callbacks.onHarvest(data)],

    // quests (clientcallbacksquest.js)
    [M.WC_QUEST, (client, data) => client.callbacks.onQuest(data)],
    [M.WC_ACHIEVEMENT, (client, data) => client.callbacks.onAchievement(data)],
    [M.WC_DAILY_TASKS, (client, data) => client.callbacks.onDailyTasks(data)],
    [M.WC_STORY, (client, data) => client.callbacks.onStory(data)],
    [M.WC_SPEECH, (client, data) => client.callbacks.onSpeech(data)],

    // other players (clientcallbackssocial.js, leaderboardhandler.js)
    [M.WC_CHAT, (client, data) => client.callbacks.onChatMessage(data)],
    [M.WC_NOTIFY, (client, data) => client.callbacks.onNotify(data)],
    [M.WC_PARTY, (client, data) => client.callbacks.onParty(data)],
    [M.WC_GUILD, (client, data) => client.callbacks.onGuild(data)],
    [M.WC_LEADERBOARD, (client, data) => game.leaderboardHandler.receive(data)]
]);

export default GAME_MESSAGES;
