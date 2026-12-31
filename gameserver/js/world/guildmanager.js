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
import Utils from '../../shared/server/serverutils.js';
import { isProfaneName } from '../../shared/server/profanity.js';
import protocol from '../net/protocol.js';

// Guilds: named, persistent groups of players. Unlike parties (playergroup.js,
// which only live while their members are online) a guild is kept across
// logins and server restarts: the whole list is sent to the userserver as one
// JSON string (WU_SAVE_GUILDS, stored in redis as gs:guilds-<world>) and
// loaded back when this gameserver connects (UW_LOAD_GUILDS).
//
// Members are kept by player name, leader first, in the case the player
// typed it; every lookup is case-insensitive.
//
// All client-facing messages go straight down each member's own connection
// (sendDirect) rather than through player.sendToPlayer(), which queues on the
// SENDER's map and so silently drops anything for a player on another map --
// guildmates are rarely on the same map.

export const GUILD_NAME_MIN = 3;
export const GUILD_NAME_MAX = 16;
export const GUILD_MEMBERS_MAX = 30;
export const GUILDS_MAX = 500;
// The userserver refuses a larger save (shared LIMITS.guildsJsonMax).
export const GUILDS_JSON_MAX = protocol.LIMITS.guildsJsonMax;
export const GUILD_INVITE_MS = 60000;
// Gold (from the inventory, not the bank) taken to found a guild.
export const GUILD_CREATE_COST = 1000;
const SAVE_DELAY_MS = 3000;

// Letters and digits, single spaces between words.
const GUILD_NAME_RE = /^[A-Za-z0-9]+( [A-Za-z0-9]+)*$/;

export function cleanGuildName(name) {
    if (typeof name !== 'string') return null;
    const n = name.trim().replace(/\s+/g, ' ');
    if (n.length < GUILD_NAME_MIN || n.length > GUILD_NAME_MAX) return null;
    if (!GUILD_NAME_RE.test(n)) return null;
    if (isProfaneName(n.replace(/ /g, ''))) return null; // moderation (profanity.js)
    return n;
}

const lc = (s) => String(s).toLowerCase();

class Guild {
    constructor(id, name, members) {
        this.id = id;
        this.name = name;
        this.members = members; // names, leader first
    }

    get leader() {
        return this.members[0];
    }

    indexOf(name) {
        const l = lc(name);
        return this.members.findIndex((m) => lc(m) === l);
    }

    has(name) {
        return this.indexOf(name) >= 0;
    }

    isLeader(name) {
        return lc(this.leader) === lc(name);
    }
}

class GuildManager {
    constructor(world) {
        this.world = world;
        this.guilds = new Map(); // id -> Guild
        this.byMember = new Map(); // lower-case player name -> Guild
        this.nextId = 1;
        // Nothing may change (or be saved over the stored list) until the
        // userserver has sent this world's saved guilds.
        this.loaded = false;
        this._saveTimer = null;
    }

    // ---- persistence -------------------------------------------------

    // json: '' (nothing saved yet) or [[id, name, leader, [members]], ...].
    load(json) {
        if (this.loaded) {
            // The userserver link came back (e.g. the userserver restarted):
            // what's in memory is newer than what it holds, so push ours.
            this.scheduleSave();
            return;
        }
        this.guilds.clear();
        this.byMember.clear();
        let rows = [];
        if (json) {
            try {
                rows = JSON.parse(json);
            } catch (err) {
                console.error('guilds - load: bad JSON, starting empty: ' + err);
                rows = [];
            }
        }
        if (!Array.isArray(rows)) rows = [];
        for (const row of rows) {
            if (!Array.isArray(row) || row.length < 4) continue;
            const id = parseInt(row[0]);
            // Not cleanGuildName(): the rules for a new name (the profanity list
            // above all) may have changed since this guild was founded, and a
            // guild left out here is gone for good with the next save.
            const name = typeof row[1] === 'string' ? row[1].trim() : '';
            if (!(id > 0) || !name || name.length > protocol.LIMITS.guildNameLenMax || this.guilds.has(id)) {
                console.error('guilds - load: unusable guild left out: ' + JSON.stringify(row));
                continue;
            }
            if (!cleanGuildName(name))
                console.warn('guilds - load: the name of guild ' + id + ', "' + name +
                    '", is no longer allowed for new guilds. Kept.');
            const members = [];
            const list = Array.isArray(row[3]) ? row[3] : [];
            // leader (row[2]) first, then the rest in their saved order
            for (const m of [row[2]].concat(list)) {
                if (typeof m !== 'string' || !m) continue;
                if (members.some((x) => lc(x) === lc(m))) continue;
                if (this.byMember.has(lc(m))) continue; // one guild per player
                members.push(m);
            }
            if (members.length === 0) continue;
            const guild = new Guild(id, name, members);
            this.guilds.set(id, guild);
            for (const m of members) this.byMember.set(lc(m), guild);
            if (id >= this.nextId) this.nextId = id + 1;
        }
        this.loaded = true;
        console.info('guilds - loaded ' + this.guilds.size + ' guild(s).');

        // Anyone already online gets their guild now.
        for (const player of this.world.players) {
            this.dropStaleMembership(player);
            this.sendMembersTo(player);
        }
    }

    serialize() {
        const rows = [];
        for (const g of this.guilds.values()) {
            rows.push([g.id, g.name, g.leader, g.members.slice()]);
        }
        return JSON.stringify(rows);
    }

    scheduleSave() {
        if (!this.loaded || this._saveTimer) return;
        this._saveTimer = setTimeout(() => {
            this._saveTimer = null;
            this.save();
        }, SAVE_DELAY_MS);
    }

    // Returns true once handed to the userserver.
    save() {
        if (!this.loaded) return false;
        if (this._saveTimer) {
            clearTimeout(this._saveTimer);
            this._saveTimer = null;
        }
        const json = this.serialize();
        if (json.length > GUILDS_JSON_MAX) {
            console.error('guilds - save: list too large (' + json.length + ').');
            return false;
        }
        const uh = this.world.userServer;
        if (!uh.isConnected()) {
            console.info('guilds - save: userserver not connected.');
            return false;
        }
        uh.sendGuildsData(json);
        return true;
    }

    // ---- lookups -----------------------------------------------------

    getGuildOf(playerName) {
        return this.byMember.get(lc(playerName)) || null;
    }

    getById(id) {
        return this.guilds.get(parseInt(id)) || null;
    }

    nameTaken(name) {
        const l = lc(name);
        for (const g of this.guilds.values()) if (lc(g.name) === l) return true;
        return false;
    }

    onlinePlayer(name) {
        return this.world.getPlayerByName(name) || null;
    }

    // ---- sending -----------------------------------------------------

    sendDirect(player, msg) {
        if (player && player.packetHandler) player.packetHandler.send(msg.serialize());
    }

    notify(player, key, vars) {
        this.sendDirect(player, new Messages.Notify('CHAT', key, vars || []));
    }

    // Every online member except `exceptName`.
    forOnlineMembers(guild, callback, exceptName) {
        for (const m of guild.members) {
            if (exceptName && lc(m) === lc(exceptName)) continue;
            const p = this.onlinePlayer(m);
            if (p) callback(p);
        }
    }

    notifyGuild(guild, key, vars, exceptName) {
        this.forOnlineMembers(guild, (p) => this.notify(p, key, vars), exceptName);
    }

    membersMessage(guild, offlineName) {
        const list = [];
        for (const m of guild.members) {
            const online =
                !(offlineName && lc(m) === lc(offlineName)) && !!this.onlinePlayer(m);
            list.push(m, online ? 1 : 0);
        }
        return new Messages.Guild(guild.id, guild.name, list);
    }

    // Refresh the member list of every online member. offlineName: a player
    // who is logging out and still listed as online for a moment.
    sendMembers(guild, offlineName) {
        const msg = this.membersMessage(guild, offlineName);
        this.forOnlineMembers(guild, (p) => this.sendDirect(p, msg), offlineName);
    }

    sendMembersTo(player) {
        const guild = this.getGuildOf(player.name);
        this.sendDirect(
            player,
            guild ? this.membersMessage(guild) : new Messages.Guild(0, '', [])
        );
    }

    // ---- login / logout ----------------------------------------------

    dropStaleMembership(player) {
        if (!player || !player.isNewCharacter) return;
        player.isNewCharacter = false;
        const guild = this.getGuildOf(player.name);
        if (!guild) return;
        console.info(
            'guilds - new character ' + player.name + ' had an old place in guild ' +
                guild.name + ' (a deleted character of the same name) -- removed.'
        );
        this.removeMember(guild, player.name);
    }

    removeDeletedPlayers(names) {
        if (!this.loaded || !Array.isArray(names)) return;
        for (const name of names) {
            if (typeof name !== 'string' || !name) continue;
            const guild = this.getGuildOf(name);
            if (!guild) continue;
            console.info('guilds - removing deleted character ' + name + ' from ' + guild.name);
            this.removeMember(guild, name);
        }
    }

    onPlayerLogin(player) {
        if (!this.loaded) return; // load() sends it once the list arrives
        this.dropStaleMembership(player);
        const guild = this.getGuildOf(player.name);
        if (!guild) {
            this.sendMembersTo(player);
            return;
        }
        // Keep the saved spelling in step with the live name.
        const i = guild.indexOf(player.name);
        if (i >= 0 && guild.members[i] !== player.name) {
            guild.members[i] = player.name;
            this.scheduleSave();
        }
        this.sendMembers(guild);
        this.notifyGuild(guild, 'GUILD_MEMBER_ONLINE', [player.name], player.name);
    }

    onPlayerLogout(player) {
        player.pendingGuildInvite = null;
        const guild = this.getGuildOf(player.name);
        if (guild) this.sendMembers(guild, player.name);
    }

    // ---- actions (player = the online Player asking) ------------------
    // Each returns nothing; results go to the players as notifications.

    ready(player) {
        if (this.loaded) return true;
        this.notify(player, 'GUILD_NOT_READY');
        return false;
    }

    create(player, rawName) {
        if (!this.ready(player)) return;
        if (this.getGuildOf(player.name)) {
            this.notify(player, 'GUILD_ALREADY_IN');
            return;
        }
        const name = cleanGuildName(rawName);
        if (!name) {
            this.notify(player, 'GUILD_NAME_INVALID');
            return;
        }
        if (this.nameTaken(name)) {
            this.notify(player, 'GUILD_NAME_TAKEN', [name]);
            return;
        }
        if (this.guilds.size >= GUILDS_MAX) {
            this.notify(player, 'GUILD_TOO_MANY');
            return;
        }
        // Charged last, so a refused name or full world never costs anything.
        // modifyGold() refuses if it would go below 0, and itself sends the
        // new balance and the "gold removed" chat line.
        if (!player.items || !player.items.modifyGold(-GUILD_CREATE_COST, 0)) {
            this.notify(player, 'GUILD_NO_GOLD', [GUILD_CREATE_COST]);
            return;
        }
        const guild = new Guild(this.nextId++, name, [player.name]);
        this.guilds.set(guild.id, guild);
        this.byMember.set(lc(player.name), guild);
        player.pendingGuildInvite = null;
        this.notify(player, 'GUILD_CREATED', [name]);
        this.sendMembers(guild);
        this.scheduleSave();
    }

    invite(player, targetName) {
        if (!this.ready(player)) return;
        const guild = this.getGuildOf(player.name);
        if (!guild) {
            this.notify(player, 'GUILD_NOT_IN');
            return;
        }
        if (!guild.isLeader(player.name)) {
            this.notify(player, 'GUILD_NOT_LEADER');
            return;
        }
        const target = targetName ? this.onlinePlayer(String(targetName).trim()) : null;
        if (!target) {
            this.notify(player, 'NO_PLAYER_EXIST', [targetName || '']);
            return;
        }
        if (target === player) {
            this.notify(player, 'GUILD_SELF');
            return;
        }
        if (this.getGuildOf(target.name)) {
            this.notify(player, 'GUILD_PLAYER_IN_GUILD', [target.name]);
            return;
        }
        if (guild.members.length >= GUILD_MEMBERS_MAX) {
            this.notify(player, 'GUILD_FULL');
            return;
        }
        // One outstanding invite per player; a newer one replaces it.
        target.pendingGuildInvite = {
            guildId: guild.id,
            inviter: player.name,
            expires: Date.now() + GUILD_INVITE_MS
        };
        this.sendDirect(target, new Messages.GuildInvite(guild.id, guild.name, player.name));
        this.notify(player, 'GUILD_INVITE_SENT', [target.name]);
    }

    reply(player, accept) {
        if (!this.ready(player)) return;
        const inv = player.pendingGuildInvite;
        player.pendingGuildInvite = null;
        if (!inv || Date.now() > inv.expires) {
            this.notify(player, 'GUILD_NO_INVITE');
            return;
        }
        const guild = this.getById(inv.guildId);
        if (!guild) {
            this.notify(player, 'GUILD_NO_INVITE');
            return;
        }
        if (!accept) {
            this.notify(player, 'GUILD_YOU_REJECTED', [guild.name]);
            const inviter = this.onlinePlayer(inv.inviter);
            if (inviter) this.notify(inviter, 'GUILD_THEY_REJECTED', [player.name]);
            return;
        }
        if (this.getGuildOf(player.name)) {
            this.notify(player, 'GUILD_ALREADY_IN');
            return;
        }
        if (guild.members.length >= GUILD_MEMBERS_MAX) {
            this.notify(player, 'GUILD_FULL');
            return;
        }
        guild.members.push(player.name);
        this.byMember.set(lc(player.name), guild);
        this.notify(player, 'GUILD_JOINED', [guild.name]);
        this.notifyGuild(guild, 'GUILD_PLAYER_JOINED', [player.name], player.name);
        this.sendMembers(guild);
        this.scheduleSave();
    }

    leave(player) {
        if (!this.ready(player)) return;
        const guild = this.getGuildOf(player.name);
        if (!guild) {
            this.notify(player, 'GUILD_NOT_IN');
            return;
        }
        this.removeMember(guild, player.name);
        this.notify(player, 'GUILD_YOU_LEFT', [guild.name]);
        this.sendDirect(player, new Messages.Guild(0, '', []));
        if (this.guilds.has(guild.id)) {
            this.notifyGuild(guild, 'GUILD_PLAYER_LEFT', [player.name]);
        }
    }

    kick(player, targetName) {
        if (!this.ready(player)) return;
        const guild = this.getGuildOf(player.name);
        if (!guild) {
            this.notify(player, 'GUILD_NOT_IN');
            return;
        }
        if (!guild.isLeader(player.name)) {
            this.notify(player, 'GUILD_NOT_LEADER');
            return;
        }
        const i = targetName ? guild.indexOf(String(targetName).trim()) : -1;
        if (i < 0) {
            this.notify(player, 'GUILD_NOT_MEMBER', [targetName || '']);
            return;
        }
        const name = guild.members[i];
        if (lc(name) === lc(player.name)) {
            this.notify(player, 'GUILD_SELF');
            return;
        }
        this.removeMember(guild, name);
        const target = this.onlinePlayer(name);
        if (target) {
            this.notify(target, 'GUILD_YOU_KICKED', [guild.name]);
            this.sendDirect(target, new Messages.Guild(0, '', []));
        }
        this.notifyGuild(guild, 'GUILD_PLAYER_KICKED', [name]);
    }

    setLeader(player, targetName) {
        if (!this.ready(player)) return;
        const guild = this.getGuildOf(player.name);
        if (!guild) {
            this.notify(player, 'GUILD_NOT_IN');
            return;
        }
        if (!guild.isLeader(player.name)) {
            this.notify(player, 'GUILD_NOT_LEADER');
            return;
        }
        const i = targetName ? guild.indexOf(String(targetName).trim()) : -1;
        if (i < 0) {
            this.notify(player, 'GUILD_NOT_MEMBER', [targetName || '']);
            return;
        }
        if (i === 0) {
            this.notify(player, 'GUILD_SELF');
            return;
        }
        Utils.SwapElements(guild.members, 0, i);
        this.notifyGuild(guild, 'GUILD_NEW_LEADER', [guild.leader]);
        this.sendMembers(guild);
        this.scheduleSave();
    }

    chat(player, text) {
        if (!this.ready(player)) return;
        const guild = this.getGuildOf(player.name);
        if (!guild) {
            this.notify(player, 'GUILD_NOT_IN');
            return;
        }
        const msg = new Messages.GuildChat(player.name, text);
        this.forOnlineMembers(guild, (p) => this.sendDirect(p, msg));
    }

    // Removes a member (by stored name); the next member becomes leader if
    // the leader left, and an empty guild is disbanded.
    removeMember(guild, name) {
        const i = guild.indexOf(name);
        if (i < 0) return;
        const wasLeader = i === 0;
        guild.members.splice(i, 1);
        this.byMember.delete(lc(name));
        if (guild.members.length === 0) {
            this.guilds.delete(guild.id);
            this.scheduleSave();
            return;
        }
        if (wasLeader) this.notifyGuild(guild, 'GUILD_NEW_LEADER', [guild.leader]);
        this.sendMembers(guild);
        this.scheduleSave();
    }

    // Admin console: delete a guild outright.
    disband(guild) {
        for (const m of guild.members) {
            this.byMember.delete(lc(m));
            const p = this.onlinePlayer(m);
            if (p) {
                this.notify(p, 'GUILD_DISBANDED', [guild.name]);
                this.sendDirect(p, new Messages.Guild(0, '', []));
            }
        }
        this.guilds.delete(guild.id);
        this.scheduleSave();
    }
}

export default GuildManager;
