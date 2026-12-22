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

import Messages from '../net/message.js';
import { check as formatCheck } from '../net/format.js';
import PartyHandler from './partyhandler.js';
import GuildHandler from './guildhandler.js';
import ShopHandler from './shophandler.js';
import CombatHandler from './combathandler.js';
import MovementHandler from './movementhandler.js';
import SkillActionHandler from './skillactionhandler.js';
import ItemActionHandler from './itemactionhandler.js';
import WorldActionHandler from './worldactionhandler.js';
import PlayerHandler from './playerhandler.js';
import { Types } from '../core/common.js';
import SkillData from '../data/skilldata.js';
import { G_DEBUG } from '../core/constants.js';
import { hashes, players } from '../core/context.js';
import { handleClientDataPacket } from '../net/clientdata.js';
import { lingerLeftMs, REJOIN_MS } from '../net/linger.js';

const LEADERBOARD_REQUEST_MS = 2000;
const INVITE_INTERVAL_MS = 2000;
// EXPLOIT FIX: a revive was honoured the instant it arrived, in place and at
// full HP. The normal client only offers Respawn after the death animation,
// but a modified one could revive immediately -- making PvP deaths free and
// letting two accounts farm kills (XP, item XP, leaderboard kill stats) on
// each other. A revive that arrives earlier than this after death is held
// and carried out once the delay is up, so a normal client still revives.
const REVIVE_DELAY_MS = 5000;

// This file used to be a single ~1300-line class handling every incoming
// packet type directly. It's now just the connection lifecycle (listen/
// onClose), the dispatch table below, and a handful of small, genuinely
// generic packet handlers (sync time, the CW_REQUEST sub-router, who, and
// config) that didn't obviously belong to any one domain. Everything else
// moved out into sibling files that follow the same constructor(packetHandler)
// convention already established by partyhandler.js/shophandler.js:
//   combathandler.js       -- CW_ATTACK, damage calc, the attack queue
//   movementhandler.js     -- CW_MOVE/CW_MOVEPATH/CW_TELEPORT_MAP
//   skillactionhandler.js  -- CW_SKILL
//   itemactionhandler.js   -- CW_ITEMSLOT/CW_LOOT/appearance
//   worldactionhandler.js  -- CW_CHAT/CW_QUEST/CW_TALKTONPC/CW_BLOCK_MODIFY/harvest
//   playerhandler.js       -- CW_GOLD/CW_STATADD
// (partyhandler.js/shophandler.js already covered CW_PARTY and the
// store/craft/auction traffic before this split.)

// Dispatch table for incoming packets: maps a packet's numeric action code
// (Types.Messages.*) to the handler that services it. This used to be a
// ~30-case switch inline in the connection.listen() callback below -- same
// behavior, but as a Map: it's built once at module load (not re-built or
// re-parsed per connection or per packet), adding/removing a packet type is
// a one-line table entry instead of editing control flow, and dispatch is
// a single Map#get instead of a linear scan through cases. Each entry is a
// thin `(handler, message) => ...` wrapper rather than a bare method
// reference so calls that need to go through `shopHandler`/`partyHandler`
// (instead of a method directly on the PacketHandler) look the same as
// everything else in the table.
const PACKET_HANDLERS = new Map([
    [Types.Messages.BI_SYNCTIME, (h, message) => h.handleSyncTime(message)],
    [Types.Messages.CW_REQUEST, (h, message) => h.handleRequest(message)],
    [Types.Messages.CW_WHO, (h, message) => h.handleWho(message)],
    [
        Types.Messages.CW_CLIENTDATA,
        (h, message) => handleClientDataPacket(h.connection, message)
    ],
    [
        Types.Messages.CW_CHAT,
        (h, message) => h.worldActionHandler.handleChat(message)
    ],
    [
        Types.Messages.CW_MOVE,
        (h, message) => h.movementHandler.handleMoveEntity(message)
    ],
    [
        Types.Messages.CW_MOVEPATH,
        (h, message) => h.movementHandler.handleMovePath(message)
    ],
    [
        Types.Messages.CW_ATTACK,
        (h, message) => h.combatHandler.handleAttack(message)
    ],
    [
        Types.Messages.CW_ITEMSLOT,
        (h, message) => h.itemActionHandler.handleItemSlot(message)
    ],
    [
        Types.Messages.CW_STORESELL,
        (h, message) => h.shopHandler.handleStoreSell(message)
    ],
    [
        Types.Messages.CW_STOREBUY,
        (h, message) => h.shopHandler.handleStoreBuy(message)
    ],
    [
        Types.Messages.CW_CRAFT,
        (h, message) => h.shopHandler.handleCraft(message)
    ],
    [
        Types.Messages.CW_APPEARANCEUNLOCK,
        (h, message) => h.itemActionHandler.handleAppearanceUnlock(message)
    ],
    [
        Types.Messages.CW_LOOKUPDATE,
        (h, message) => h.itemActionHandler.handleLookUpdate(message)
    ],
    [
        Types.Messages.CW_AUCTIONSELL,
        (h, message) => h.shopHandler.handleAuctionSell(message)
    ],
    [
        Types.Messages.CW_AUCTIONBUY,
        (h, message) => h.shopHandler.handleAuctionBuy(message)
    ],
    [
        Types.Messages.CW_AUCTIONOPEN,
        (h, message) => h.shopHandler.handleAuctionOpen(message)
    ],
    [
        Types.Messages.CW_AUCTIONDELETE,
        (h, message) => h.shopHandler.handleAuctionDelete(message)
    ],
    [
        Types.Messages.CW_STORE_MODITEM,
        (h, message) => h.shopHandler.handleStoreModItem(message)
    ],
    [
        Types.Messages.CW_TELEPORT_MAP,
        (h, message) => h.movementHandler.handleTeleportMap(message)
    ],
    [
        Types.Messages.CW_LOOT,
        (h, message) => h.itemActionHandler.handleLoot(message)
    ],
    [
        Types.Messages.CW_TALKTONPC,
        (h, message) => h.worldActionHandler.handleTalkToNPC(message)
    ],
    [
        Types.Messages.CW_QUEST,
        (h, message) => h.worldActionHandler.handleQuest(message)
    ],
    [
        Types.Messages.CW_GOLD,
        (h, message) => h.playerHandler.handleGold(message)
    ],
    [
        Types.Messages.CW_STATADD,
        (h, message) => h.playerHandler.handleStatAdd(message)
    ],
    [
        Types.Messages.CW_SKILL,
        (h, message) => h.skillActionHandler.handleSkill(message)
    ],
    [Types.Messages.CW_SHORTCUT, (h, message) => h.handleShortcut(message)],
    [
        Types.Messages.CW_BLOCK_MODIFY,
        (h, message) => h.worldActionHandler.handleBlock(message)
    ],
    [
        Types.Messages.CW_PARTY,
        (h, message) => h.partyHandler.handleParty(message)
    ],
    [
        Types.Messages.CW_GUILD,
        (h, message) => h.guildHandler.handleGuild(message)
    ],
    [
        Types.Messages.CW_HARVEST,
        (h, message) => h.worldActionHandler.handleHarvest(message)
    ],
    [
        Types.Messages.CW_USE_NODE,
        (h, message) => h.worldActionHandler.handleUseNode(message)
    ],
    [Types.Messages.CW_CONFIG, (h, message) => h.handleConfig(message)]
]);

// Packets the client sends on its own, with no player input, so they must
// not count as "activity" for the idle timeout: the client sends a
// CW_REQUEST 3 (who request) every few seconds while standing still (see
// client/js/game/gamecallbacks.js's zoneCheckInterval), plus CW_WHO entity
// cleanup, BI_SYNCTIME clock sync and CW_CONFIG on camera/window resize.
// Anything not listed here is treated as the player actively playing.
// EXPLOIT FIX: nothing limited how fast a client could send packets, so a
// script could flood expensive requests (who/spatial queries, the appearance
// list, store and item actions) to burn server CPU and bandwidth. Per
// connection, packets beyond RATE_SOFT_LIMIT in one RATE_WINDOW_MS window are
// dropped; reaching RATE_HARD_LIMIT disconnects the client. A normal client
// stays far below both.
const RATE_WINDOW_MS = 1000;
const RATE_SOFT_LIMIT = 60;
const RATE_HARD_LIMIT = 200;

// EXPLOIT FIX: only attacks, skills and item-slot actions checked isDead, so
// a dead player could still loot, trade, craft, bank, harvest, talk to NPCs,
// etc. while waiting to revive. These packet types are ignored while dead.
const DEAD_BLOCKED = new Set([
    Types.Messages.CW_LOOT,
    Types.Messages.CW_STORESELL,
    Types.Messages.CW_STOREBUY,
    Types.Messages.CW_CRAFT,
    Types.Messages.CW_STORE_MODITEM,
    Types.Messages.CW_APPEARANCEUNLOCK,
    Types.Messages.CW_LOOKUPDATE,
    Types.Messages.CW_AUCTIONSELL,
    Types.Messages.CW_AUCTIONBUY,
    Types.Messages.CW_AUCTIONDELETE,
    Types.Messages.CW_TALKTONPC,
    Types.Messages.CW_QUEST,
    Types.Messages.CW_GOLD,
    Types.Messages.CW_STATADD,
    Types.Messages.CW_BLOCK_MODIFY,
    Types.Messages.CW_HARVEST,
    Types.Messages.CW_USE_NODE,
    // EXPLOIT FIX: moving wasn't blocked either, so a dead (unseen) player
    // could walk around before reviving. Their position is corrected by the
    // Move the server sends on revive.
    Types.Messages.CW_MOVE,
    Types.Messages.CW_MOVEPATH
]);

// Starting a map change (status 0) is refused while dead too -- otherwise a
// dead player could go through a door before reviving. The arrival
// confirmation (status 1) is still let through so a transition already in
// progress can't get stuck.
function isDeadBlocked(action, message) {
    if (DEAD_BLOCKED.has(action)) return true;
    return (
        action === Types.Messages.CW_TELEPORT_MAP && parseInt(message[1]) === 0
    );
}

function isPassivePacket(action, message) {
    switch (action) {
        case Types.Messages.BI_SYNCTIME:
        case Types.Messages.CW_WHO:
        case Types.Messages.CW_CONFIG:
        case Types.Messages.CW_CLIENTDATA:
            return true;
        case Types.Messages.CW_REQUEST:
            return parseInt(message[0]) === 3; // who request
        default:
            return false;
    }
}

class PacketHandler {
    constructor(player, connection, worldServer) {
        this.player = player;
        this.user = player.user;
        this.connection = player.connection;
        this.world = player.world;
        this.partyHandler = new PartyHandler(this);
        this.guildHandler = new GuildHandler(this);
        this.shopHandler = new ShopHandler(this);
        this.combatHandler = new CombatHandler(this);
        this.movementHandler = new MovementHandler(this);
        this.skillActionHandler = new SkillActionHandler(this);
        this.itemActionHandler = new ItemActionHandler(this);
        this.worldActionHandler = new WorldActionHandler(this);
        this.playerHandler = new PlayerHandler(this);

        // Set by World.handlePlayerEnter(); until then nothing is broadcast
        // and a disconnect has no world state to clean up.
        this.inWorld = false;
        this.leaveNow = false; // see leave()
        this.exited = false;
        this._leaveTimer = null;
        this._lastPacketAt = Date.now();

        this._rateWindowStart = 0;
        this._rateCount = 0;
        this._lastInviteTime = 0;

        const self = this;

        this.connection.listen(function (message) {
            // A compressed packet can be unpacked after its client has gone, when
            // the player has already been saved and taken out of the world.
            if (self.connection.isClosed) return;
            self._lastPacketAt = Date.now();
            // Shutting down: nothing may change any more (app/lifecycle.js).
            if (self.world.closing) return;
            if (G_DEBUG) console.info('recv=' + JSON.stringify(message));
            const action = parseInt(message[0]);
            if (isNaN(action)) {
                self.connection.close('Invalid message');
                return;
            }

            if (!self._checkRate()) return;

            if (!formatCheck(message)) {
                self.connection.close(
                    'Invalid ' +
                        Types.getMessageTypeAsString(action) +
                        ' message format: ' +
                        message
                );
                return;
            }
            message.shift();

            if (self.player.isDead && isDeadBlocked(action, message)) return;

            if (!isPassivePacket(action, message)) {
                self.player.lastActivityTime = Date.now();
            }

            const run = function () {
                // Again: either may have happened while this was held (below).
                if (self.world.closing) return;
                if (self.player.isDead && isDeadBlocked(action, message)) return;
                try {
                    const handler = PACKET_HANDLERS.get(action);
                    if (handler) handler(self, message);
                } catch (err) {
                    console.error(
                        'PacketHandler: error handling action=' +
                            action +
                            ' for player ' +
                            (self.player && self.player.name) +
                            ': ' +
                            ((err && err.stack) || err)
                    );
                }
            };

            // Move packets are held until G_MOVE_DELAY after the client sent
            // them (message[0] is the client's world-time stamp), so the
            // server starts the move when the client does. Anything else that
            // arrives while a move is still held queues behind it, keeping the
            // player's packets in order. BI_SYNCTIME is never held: it
            // measures the round trip that keeps those stamps comparable.
            const mh = self.movementHandler;
            if (
                action === Types.Messages.CW_MOVE ||
                action === Types.Messages.CW_MOVEPATH
            ) {
                mh.defer(message[0], run);
            } else if (action !== Types.Messages.BI_SYNCTIME && mh.hasPending()) {
                mh.defer(null, run);
            } else {
                run();
            }
        });

        this.connection.onClose(function () {
            if (self.movementHandler) self.movementHandler.close();
            if (self.player.reviveTimer) {
                clearTimeout(self.player.reviveTimer);
                self.player.reviveTimer = null;
            }
            const wait = lingerLeftMs(
                self.connection.closeReason,
                Date.now() - self._lastPacketAt
            );
            if (!self.inWorld || self.leaveNow || self.world.closing || !(wait > 0)) {
                self.exitWorld();
                return;
            }
            console.info(
                'Player: ' + self.player.name + ' lost connection, leaving the world in ' + wait + 'ms.'
            );
            self._stopActing();
            self._leaveAt = Date.now() + wait;
            // Holding them for a login only once, or one could be repeated to keep
            // a character standing there for good.
            self._leaveAtLatest = self._leaveAt + REJOIN_MS;
            self._leaveTimer = setTimeout(() => self.exitWorld(), wait);
            self.world.userHandler.sendPlayerLost(self.player);
        });
    }

    // The connection is gone but the player is still in the world: they stand
    // there, and can be hit, until exitWorld().
    _stopActing() {
        const p = this.player;
        clearTimeout(p.pendingAttack);
        p.pendingAttack = null;
        p.attackQueue = null;
        p.harvest.cancel();
        p.dropBlock();
        if (!p.isDead) p.resetMove(p.x, p.y);
    }

    // Waiting to leave the world: the player can still come back.
    get isLost() {
        return this._leaveTimer !== null && !this.exited;
    }

    // The player is logging back in: wait for them a little longer.
    holdForRejoin() {
        if (!this.isLost) return;
        const until = Math.min(Date.now() + REJOIN_MS, this._leaveAtLatest);
        if (until <= this._leaveAt) return;
        this._leaveAt = until;
        clearTimeout(this._leaveTimer);
        this._leaveTimer = setTimeout(() => this.exitWorld(), until - Date.now());
    }

    // The player is back on a new connection, with a PacketHandler of its own
    // (Player.rejoin()).
    handOver() {
        clearTimeout(this._leaveTimer);
        this._leaveTimer = null;
        this.exited = true;
    }

    // Disconnects the player and takes them out of the world without the wait
    // (idle, banned, in game on another world).
    leave() {
        this.leaveNow = true;
        if (this.connection.isClosed) this.exitWorld();
        else this.connection.disconnect();
    }

    // Saves the player and takes them out of the world, once.
    exitWorld() {
        if (this.exited) return;
        this.exited = true;
        clearTimeout(this._leaveTimer);
        // A key to come back with is no good any more.
        for (const [key, waiting] of hashes) if (waiting === this.player) hashes.delete(key);
        console.info(
            'Player: ' + this.player.name + ' has exited the world.'
        );

        // After a shutdown's save nothing more is saved (app/lifecycle.js).
        try {
            if (!this.world.closingSaved) {
                this.player.applyDeathWear();
                this.player.save();
            }
        } catch (err) {
            console.error(
                'PacketHandler onClose: save failed for ' +
                    this.player.name +
                    ': ' +
                    ((err && err.stack) || err)
            );
        }

        console.info('REMOVING PLAYER FROM WORLD.');

        // Only a player who got as far as entering the world is in it. One
        // who didn't must still be logged out.
        if (this.inWorld) this.world.handlePlayerExit(this.player);
        else {
            players.delete(this.user.name);
            this.world.handlePlayerRemoved(this.player);
        }
    }

    // Idle-timeout kick (see WorldServer.run()'s idle check). Sends the
    // shared lang key DISCONNECT_TIMEOUT as a WC_ERROR -- the client shows
    // it as the disconnect reason (gameclient.js onServerError) -- then
    // disconnects the socket, which goes through the normal onClose path
    // above, so the player is saved and removed exactly as if they'd quit.
    // Same pattern as BanManager.kickBannedPlayers().
    // See RATE_SOFT_LIMIT / RATE_HARD_LIMIT above. Returns false if this
    // packet should be dropped.
    _checkRate() {
        const now = Date.now();
        if (now - this._rateWindowStart >= RATE_WINDOW_MS) {
            this._rateWindowStart = now;
            this._rateCount = 0;
        }
        this._rateCount++;
        if (this._rateCount === RATE_HARD_LIMIT) {
            console.warn(
                'PacketHandler: ' + this.player.name + ' sent ' + RATE_HARD_LIMIT +
                    ' packets within ' + RATE_WINDOW_MS + 'ms -- disconnecting.'
            );
            this.connection.disconnect();
            return false;
        }
        return this._rateCount <= RATE_SOFT_LIMIT;
    }

    // Party and guild invites pop up a window on the other player's screen: one
    // per INVITE_INTERVAL_MS. Returns false (and says so) if it's too soon.
    canInvite() {
        const now = Date.now();
        if (now - this._lastInviteTime < INVITE_INTERVAL_MS) {
            this.send([Types.Messages.WC_NOTIFY, 'CHAT', 'CHATFLOOD']);
            return false;
        }
        this._lastInviteTime = now;
        return true;
    }

    timeout() {
        if (this.player.idleKicked) return;
        this.player.idleKicked = true;
        try {
            this.connection.send(
                new Messages.Error('DISCONNECT_TIMEOUT').serialize()
            );
        } catch (err) {
            console.warn('PacketHandler: idle notice send failed: ' + err);
        }
        this.leave();
    }

    // Sends to everyone on the player's map; skips the player themselves
    // unless ignoreSelf is false.
    broadcast(message, ignoreSelf) {
        if (!this.inWorld) return;
        const p = this.player;
        const skipSelf = ignoreSelf === undefined ? true : ignoreSelf;
        p.map.entities.sendBroadcast(message, skipSelf ? p.id : null);
    }

    send(message) {
        this.connection.send(message);
    }

    sendPlayer(message) {
        this.player.sendPlayer(message);
    }

    sendToPlayer(player, message) {
        this.player.sendToPlayer(player, message);
    }

    handleSyncTime(message) {
        console.info('handleSyncTime');
        const clientTime = parseInt(message[0]);
        this.send([Types.Messages.BI_SYNCTIME, clientTime, Date.now()]);
    }

    handleRequest(msg) {
        const type = parseInt(msg);
        const p = this.player;

        switch (type) {
            case 0: // CW_APPEARANCELIST
                this.handleAppearanceList(msg);
                break;
            case 1: // CW_PLAYER_REVIVE
                this.handleRevive(msg);
                break;
            case 2: // CW_PLAYERINFO
                this.handlePlayerInfo(msg);
                break;
            case 3: // CW_WHO REQUEST
                p.map.entities.processWho(p);
                break;
            case 4: // CW_LEADERBOARD
                this.handleLeaderboard();
                break;
            case 5: // CW_DAILY_TASKS (the client's Daily tab)
                this.handleDailyTasks();
                break;
        }
    }

    // At most one answer a second.
    handleDailyTasks() {
        const now = Date.now();
        if (this.lastDailyTime && now - this.lastDailyTime < 1000) return;
        this.lastDailyTime = now;
        this.player.daily.send();
    }

    // Rankings (world/leaderboard.js). At most one reply per
    // LEADERBOARD_REQUEST_MS per player, so spamming the request can't make
    // the server build and send the payload over and over.
    handleLeaderboard() {
        const now = Date.now();
        if (this.lastLeaderboardTime && now - this.lastLeaderboardTime < LEADERBOARD_REQUEST_MS)
            return;
        this.lastLeaderboardTime = now;
        const lb = this.world.leaderboard;
        if (!lb) return;
        this.sendPlayer(new Messages.Leaderboard(lb.getFor(this.player.name)));
    }

    handleAppearanceList(msg) {
        this.world.looks.sendLooks(this.player);
    }

    handleRevive(msg) {
        const p = this.player;
        if (p.isDead !== true) return;
        const wait = (p.deathTime || 0) + REVIVE_DELAY_MS - Date.now();
        if (wait > 0) {
            if (p.reviveTimer) return; // one held revive is enough
            const self = this;
            p.reviveTimer = setTimeout(function () {
                p.reviveTimer = null;
                // disconnected in the meantime (onClose also clears this)
                if (self.movementHandler.closed || !p.map) return;
                self.handleRevive(msg);
            }, wait);
            if (p.reviveTimer.unref) p.reviveTimer.unref();
            return;
        }
        console.info('handled Revive!!');
        p.respawn();
        p.map.entities.sendNeighbours(p, new Messages.Spawn(p), p);
        const sendMsg = new Messages.Move(p, p.orientation, 2, p.x, p.y);
        this.sendPlayer(sendMsg);
    }

    handlePlayerInfo(msg) {
        this.sendPlayer(new Messages.PlayerInfo(this.player));
    }

    handleWho(message) {
        const ids = message[0] && message[0].length > 0 ? message[0] : [];

        const removeSet = new Set(ids.map(Number));
        this.player.knownIds = this.player.knownIds.filter(
            (id) => !removeSet.has(id)
        );
    }

    static MAX_SCREEN_DIM = 100;

    // NOTE: CW_SHORTCUT binds an item/skill to a hotbar slot -- it doesn't
    // cast a skill or touch an item entity, it's a client-preference write
    // (player.shortcuts), same category as handleConfig() right below. Kept
    // here rather than in skillactionhandler.js/itemactionhandler.js for
    // that reason, even though it needs SkillData for the type===2 bound.
    handleShortcut(message) {
        const slot = parseInt(message[0]);
        const type = parseInt(message[1]);
        const shortcutId = parseInt(message[2]);

        // A shortcut's type is always 1 (item) or 2 (skill) -- there is no
        // type 0. format.js's CW_SHORTCUT schema already enforces this same
        // [1, 2] range, so this is a second explicit guard, not the source
        // of truth for it.
        if (type < 1 || type > 2) return;

        // Slot is always 0-5 (player.js's load path, fillPlayerInfo, only
        // restores slots < 6) regardless of shortcut type. format.js's
        // CW_SHORTCUT schema now enforces this same [0, 5] range via
        // playerShortcutsMax, so -- like the type check above -- this is a
        // second explicit guard, not the source of truth for it.
        if (slot < 0 || slot > 5) return;

        // type === 1 (item): shortcutId is an item kind, already bounded
        // against itemKindMax by format.js's CW_SHORTCUT schema, so no extra
        // check is needed here.
        // type === 2 (skill): shortcutId indexes SkillData.Skills, a much
        // smaller list than itemKindMax, so it needs its own tighter bound.
        if (type === 2) {
            if (shortcutId < 0 || shortcutId >= SkillData.Skills.length) return;
        }

        this.player.shortcuts[slot] = [slot, type, shortcutId];
    }

    handleConfig(msg) {
        const arr = msg[0];
        const p = this.player;

        for (const val of arr) {
            const key = val[0];
            let value = val[1];

            if (!Object.hasOwn(p.config, key)) continue;

            if (key === 'screenWidth' || key === 'screenHeight') {
                if (typeof value !== 'number' || !Number.isFinite(value))
                    continue;
                value = Math.max(
                    1,
                    Math.min(value, PacketHandler.MAX_SCREEN_DIM)
                );
            }

            p.config[key] = value;
        }
    }
}

export default PacketHandler;
