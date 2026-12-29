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

// Outbound sendXxx() message builders (each just packs args into a Types.Messages.* packet and
// calls sendMessage()). Added to GameClient.prototype by gameclient.js.
import Types from '../../shared/js/gametypes.js';
import Utils from '../utils.js';
import log from '../log.js';

export function installGameClientSend(proto) {
    proto.sendSyncTime = function (date) {
        log.info('sendSyncTime');
        this.sendMessage([Types.Messages.BI_SYNCTIME, date]);
    };

    proto.sendLoginPlayer = function (playername, playerhash) {
        this.sendMessage([
            Types.Messages.CW_LOGIN_PLAYER,
            playername,
            playerhash
        ]);
    };

    proto.sendMoveEntity = function (entity, action) {
        log.debug('sendMoveEntity: x:' + entity.x + ',entity.y:' + entity.y);
        this.sendMessage([
            Types.Messages.CW_MOVE,
            Utils.getWorldTime(),
            entity.id,
            action,
            entity.orientation,
            entity.x,
            entity.y
        ]);
    };

    proto.sendMovePath = function (entity, length, path) {
        const simpath = path;

        const array = [
            Types.Messages.CW_MOVEPATH,
            Utils.getWorldTime(),
            entity.id,
            entity.getOrientation(path[0], path[1]),
            entity.interrupted ? 1 : 0
        ];

        array.push(simpath);
        this.sendMessage(array);
    };

    proto.sendAttack = function (player, mob, spellId) {
        this.sendMessage([
            Types.Messages.CW_ATTACK,
            Utils.getWorldTime(),
            mob.id,
            player.orientation,
            spellId
        ]);
    };

    // No '<' / '>' in chat (Utils.stripChatChars); the gameserver strips them too.
    proto.sendChat = function (text) {
        text = Utils.stripChatChars(text).trim();
        if (text) this.sendMessage([Types.Messages.CW_CHAT, text]);
    };

    // map, status, x, y
    proto.sendTeleportMap = function (data) {
        this.sendMessage([
            Types.Messages.CW_TELEPORT_MAP,
            data[0],
            data[1],
            data[2],
            data[3],
            data[4]
        ]);
    };

    proto.sendWho = function (ids) {
        this.sendMessage([Types.Messages.CW_WHO, ids]);
    };

    proto.sendWhoRequest = function () {
        this.sendMessage([Types.Messages.CW_REQUEST, 3]);
    };

    proto.sendTalkToNPC = function (type, npcId) {
        this.sendMessage([Types.Messages.CW_TALKTONPC, type, npcId]);
    };

    proto.sendQuest = function (entityId, questId, status) {
        this.sendMessage([Types.Messages.CW_QUEST, entityId, questId, status]);
    };

    // category, type, inventoryNumber, count, x, y
    proto.sendItemSlot = function (data) {
        this.sendMessage([Types.Messages.CW_ITEMSLOT].concat(data));
    };

    proto.sendSkill = function (type, targetId) {
        this.sendMessage([Types.Messages.CW_SKILL, type, targetId]);
    };

    proto.sendShortcut = function (index, type, shortcutId) {
        this.sendMessage([Types.Messages.CW_SHORTCUT, index, type, shortcutId]);
    };

    proto.sendStoreSell = function (type, inventoryNumber) {
        this.sendMessage([Types.Messages.CW_STORESELL, type, inventoryNumber]);
    };

    proto.sendStoreBuy = function (itemType, itemKind, itemCount) {
        this.sendMessage([
            Types.Messages.CW_STOREBUY,
            itemType,
            itemKind,
            itemCount
        ]);
    };

    proto.sendStoreCraft = function (itemKind, itemCount) {
        this.sendMessage([Types.Messages.CW_CRAFT, itemKind, itemCount]);
    };

    proto.sendPlayerInfo = function () {
        this.sendMessage([Types.Messages.CW_REQUEST, 2]);
    };

    // Daily tasks (questhandler.js Daily tab); answered with WC_DAILY_TASKS.
    proto.sendDailyTasks = function () {
        this.sendMessage([Types.Messages.CW_REQUEST, 5]);
    };

    // Rankings (leaderboardhandler.js); answered with WC_LEADERBOARD.
    proto.sendLeaderboard = function () {
        this.sendMessage([Types.Messages.CW_REQUEST, 4]);
    };

    proto.sendAuctionOpen = function (type) {
        this.sendMessage([Types.Messages.CW_AUCTIONOPEN, type]);
    };

    proto.sendAuctionSell = function (type, inventoryNumber, sellValue) {
        this.sendMessage([
            Types.Messages.CW_AUCTIONSELL,
            inventoryNumber,
            sellValue,
            type
        ]);
    };

    proto.sendAuctionBuy = function (index, type) {
        this.sendMessage([Types.Messages.CW_AUCTIONBUY, index, type]);
    };

    proto.sendAuctionDelete = function (index, type) {
        this.sendMessage([Types.Messages.CW_AUCTIONDELETE, index, type]);
    };

    // type 0 = inventory, 2 = equipment. The server takes nothing else here (1 is the bank).
    proto.sendStoreEnchant = function (type, index) {
        // type 0 = Inventory, 2 = Equipment.
        this.sendMessage([Types.Messages.CW_STORE_MODITEM, 1, type, index]);
    };

    proto.sendStoreRepair = function (type, index) {
        // type 0 = Inventory, 2 = Equipment.
        this.sendMessage([Types.Messages.CW_STORE_MODITEM, 0, type, index]);
    };

    proto.sendGold = function (type, amount, type2) {
        this.sendMessage([
            Types.Messages.CW_GOLD,
            parseInt(type),
            parseInt(amount),
            parseInt(type2)
        ]);
    };

    proto.sendPlayerRevive = function () {
        this.sendMessage([Types.Messages.CW_REQUEST, 1]);
    };

    proto.sendAppearanceList = function () {
        this.sendMessage([Types.Messages.CW_REQUEST, 0]);
    };

    proto.sendAppearanceUnlock = function (index, buy) {
        buy = buy || 0;
        this.sendMessage([Types.Messages.CW_APPEARANCEUNLOCK, index, buy]);
    };

    proto.sendLook = function (type, id) {
        this.sendMessage([Types.Messages.CW_LOOKUPDATE, type, id]);
    };

    proto.sendAddStat = function (statType, points) {
        this.sendMessage([Types.Messages.CW_STATADD, statType, points]);
    };

    proto.sendLootMove = function (item) {
        this.sendMessage([Types.Messages.CW_LOOT, item.id, item.x, item.y]);
    };

    proto.sendBlock = function (type, id, x, y) {
        this.sendMessage([Types.Messages.CW_BLOCK_MODIFY, type, id, x, y]);
    };

    proto.sendPartyInvite = function (name, status) {
        // 0 for request, 1, for yes, 2 for no.
        this.sendMessage([Types.Messages.CW_PARTY, 1, name, status]);
    };

    proto.sendPartyKick = function (name) {
        this.sendMessage([Types.Messages.CW_PARTY, 2, name, 0]);
    };

    proto.sendPartyLeader = function (name) {
        this.sendMessage([Types.Messages.CW_PARTY, 3, name, 0]);
    };

    proto.sendPartyLeave = function () {
        // A leave has no player name. It must be null: the server closes the connection on an empty
        // name.
        this.sendMessage([Types.Messages.CW_PARTY, 4, null, 0]);
    };

    // Guilds -- CW_GUILD [action, text|null, number|null]; see
    // gameserver/js/packets/guildhandler.js.
    proto.sendNewGuild = function (name) {
        this.sendMessage([Types.Messages.CW_GUILD, 1, String(name), null]);
    };

    proto.sendGuildInvite = function (name) {
        this.sendMessage([Types.Messages.CW_GUILD, 2, String(name), null]);
    };

    // The server keeps the pending invite itself; guildId is only kept in
    // the signature for the existing callers.
    proto.sendGuildInviteReply = function (guildId, accept) {
        this.sendMessage([Types.Messages.CW_GUILD, 3, null, accept ? 1 : 0]);
    };

    proto.sendLeaveGuild = function () {
        this.sendMessage([Types.Messages.CW_GUILD, 4, null, null]);
    };

    proto.sendGuildKick = function (name) {
        this.sendMessage([Types.Messages.CW_GUILD, 5, String(name), null]);
    };

    proto.sendGuildLeader = function (name) {
        this.sendMessage([Types.Messages.CW_GUILD, 6, String(name), null]);
    };

    proto.talkToGuild = function (message) {
        const text = String(message).trim().substring(0, 256);
        if (text) this.sendMessage([Types.Messages.CW_GUILD, 7, text, null]);
    };

    proto.sendHarvest = function (x, y) {
        this.sendMessage([Types.Messages.CW_HARVEST, x, y]);
    };

    proto.sendHarvestEntity = function (entity) {
        this.sendMessage([Types.Messages.CW_USE_NODE, entity.id]);
    };

    proto.sendConfig = function (arr) {
        this.sendMessage([Types.Messages.CW_CONFIG, arr]);
    };
}
