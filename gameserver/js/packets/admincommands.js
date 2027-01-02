// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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
import MapEntityStore from '../map/mapentitystore.js';
import { G_TILESIZE } from '../core/constants.js';
import { logChat } from '../core/chatlog.js';
import { mixin } from '../../shared/js/mixin.js';
import SpawnCommands from './admin/spawncommands.js';
import QuestCommands from './admin/questcommands.js';
import AreaCommands from './admin/areacommands.js';
import { SPAWN_USAGE, ADDAREA_USAGE, DELAREA_USAGE, ADDQUEST_USAGE } from './admin/adminutil.js';

// ADMIN: chat commands for players whose account has the Redis admin flag
// (u:<username> admin=1 -- set with the userserver console command
// `setadmin <username>`). Typed into the normal chat box; the server
// swallows them, so they are never broadcast as chat.
//
//   /admin                          list these commands
//   /setadmin on|off [player]       switch admin mode on or off for this session only (not saved) --
//                                   your own, or an online player's. Your own works while it's off, for
//                                   any account with admin rights; a player given it this way loses it
//                                   when they log out.
//   /spawn <type> <kindId> [options] place an entity where you stand
//   /despawn [entityId]             remove an admin-placed entity
//   /spawnlist                      admin-placed entities near you
//   /pos                            your map + coordinates
//   /addarea mob <w> <h> count=N include=1,5 [options]  add a mob area / entity area at your tile (gx, gy), w x h
//   /delarea mob|entity [id]        remove a mob / entity area by id: its entities despawn and it
//                                   is taken out of entityarea.json. Without an id, lists the
//                                   areas you are standing in. Areas from the Tiled map (not
//                                   "admin") come back the next time the map is converted.
//   /addarea entity <w> <h> kind=N count=N [options]
//                                   tiles. It spawns at once and is saved to the map's
//                                   data/maps/<map>/entityarea.json marked "admin" (the map
//                                   converter keeps those). Options, all key=value:
//                                     both:   anchor=center|topleft (default center: the
//                                             area is centred on you; topleft: your tile
//                                             is its top-left corner), elipse=1 (an ellipse
//                                             instead of a rectangle)
//                                     mob:    count=N and include=1,5 (the mob kinds it
//                                             spawns) are required; level=N or level=N-N
//                                             (or min=N max=N; default 1),
//                                             kindweight=4,2,1 (one per include kind: how
//                                             often each spawns; default 1 each, not stored),
//                                             levelweight=3,2,1 (one per level; default 1 each, not stored),
//                                             bonus=N (drop multiplier), boss=N,
//                                             spawndelay=N (seconds a dead mob waits to
//                                             respawn; default its kind's own time, x boss)
//                                     entity: type=node|mob|npcmove|npcstatic|block (default
//                                             node), kind=N, count=N, level=N, name=,
//                                             weapon= (weaponType),
//                                             sprite= (spriteName; any type), apart=N (tiles kept
//                                             between entities), durability=N,
//                                             durabilityMax=N
//   /select [entityId]              select any entity on this map by id (the clients send
//                                   it when an admin clicks one), or the nearest
//                                   entity.json NPC if no id is given; shows what it is,
//                                   and an NPC's quests
//   /addquest kill <mobKind> <count> [options]
//   /addquest get <mobKind> <lootKind> <count> [chance=N] [options]
//   /addquest use <nodeKind> <count> [options]
//                                   add a quest to the selected NPC (or the nearest one):
//                                   kill <count> mobs, get <count> loot items dropped by
//                                   mobs (chance = drop chance, default 20), or use
//                                   <count> nodes. Options: name="...", gold=N, exp=N
//                                   (XP multiplier), level=N (lowest player level that can
//                                   take it) or level=N-M (a range, both ends included). Its id is generated
//                                   (1 + map + entity id + the NPC's next quest number,
//                                   questid.js) -- which is also how it's tied to the NPC --
//                                   it's saved to shared/data/quests.json and works at once.
//                                   Its text is the game's standard text for the type.
//
// <type> is one of: mob, npc (alias npcmove), npcstatic, node.
// Options are key=value, in any order, all optional:
//   name=Bob  name="Old Bob"   (blank / omitted = the default name)
//   level=10                   (mob and node only; omitted = random/1)
//   o=u|d|l|r                  facing up/down/left/right (default down)
//   boss=3                     (mob only) boss multiplier above 1: HP, respawn time
//                              and equipment drop rates x3 (MobRespawn.createBoss)
//   spawndelay=300             (mob and node) seconds until it comes back after dying
//                              or being used up; wins over boss='s longer respawn
//   weapon=hammer              (node only) the tool it takes to harvest it: axe, hammer
//                              or any (the default: a hammer for ore, none for the rest)
// e.g.
//   /spawn mob 5 level=10 o=l
//   /spawn mob 8 level=20 boss=3 name="Ogre Chief"
//   /spawn mob 10 level=40 boss=10 spawndelay=4800
//   /spawn npcstatic 5 name="Bob"   (then /select it and /addquest to give it quests)
//
// Spawned entities are saved to gameserver/data/maps/<map>/entity.json and
// respawned on every server start -- see map/mapentitystore.js.

const COMMANDS = {
    '/admin': 'handleHelp',
    '/adminhelp': 'handleHelp',
    '/spawn': 'handleSpawn',
    '/despawn': 'handleDespawn',
    '/spawnlist': 'handleSpawnList',
    '/pos': 'handlePos',
    '/select': 'handleSelect',
    '/addquest': 'handleAddQuest',
    '/addarea': 'handleAddArea',
    '/delarea': 'handleDelArea',
    '/setadmin': 'handleSetAdmin'
};

class AdminCommands {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.player = packetHandler.player;
    }

    // Returns true when `text` was an admin command (handled or refused),
    // so the caller must not broadcast it as chat.
    handle(text) {
        text = String(text || '').trim();
        const cmd = commandName(text);
        const method = Object.hasOwn(COMMANDS, cmd) ? COMMANDS[cmd] : null;
        if (!method) return false;

        const p = this.player;
        // "/setadmin" stays open to an admin account whose admin mode is switched off, so it can switch it
        // back on
        if (!p.isAdmin && !(cmd === '/setadmin' && p.isAdminAccount)) {
            this.ph.sendPlayer(new Messages.Notify('CHAT', 'ADMIN_DENIED'));
            return true;
        }

        console.info('ADMIN ' + p.name + ': ' + text);
        // Audit trail in chat.log alongside normal chat.
        logChat(p, 'admin', text);
        const args = text.substring(cmd.length).trim();
        try {
            this[method](args);
        } catch (err) {
            console.error('AdminCommands ' + cmd + ' failed: ' + err.stack);
            this.reply('Command failed: ' + err.message);
        }
        return true;
    }

    reply(text) {
        this.ph.sendPlayer(new Messages.Notify('CHAT', 'ADMIN_MESSAGE', [text]));
    }

    store() {
        const map = this.player.map;
        if (!map || !map.entities) return null;
        if (!map.entityStore) map.entityStore = new MapEntityStore(map);
        return map.entityStore;
    }

    // "/setadmin on|off [player]": switches admin mode (isAdmin: admin commands, mobs ignoring you, no
    // attacking) for this session only -- the caller's own, or an online player's. Nothing is saved: the
    // account's admin flag isn't touched, so an admin account is an admin again at its next login, and a
    // player given admin mode this way loses it when they log out. An admin account whose own mode is off
    // can still run this (to switch it back on); switching someone else needs admin mode on.
    handleSetAdmin(args) {
        const p = this.player;
        const words = String(args || '').split(/\s+/).filter(Boolean);
        const usage = 'Usage: /setadmin on|off [player], e.g. /setadmin off or /setadmin on Bob';
        const mode = (words[0] || '').toLowerCase();
        let flag;
        if (['on', '1', 'yes', 'true'].includes(mode)) flag = true;
        else if (['off', '0', 'no', 'false'].includes(mode)) flag = false;
        if (flag === undefined || words.length > 2) {
            this.reply(usage);
            return;
        }
        let target = p;
        if (words[1]) {
            target = p.world ? p.world.getPlayerByName(words[1]) : null;
            if (!target) {
                this.reply(words[1] + ' is not online.');
                return;
            }
        }
        const self = target === p;
        // Only real admin accounts can change someone else's admin mode.
        // Temporary admins (made with "/setadmin on <player>") keep every
        // other command, but can't make more admins or switch off another
        // admin's mode.
        if (!self && !p.isAdminAccount) {
            this.reply('Only admin accounts can change another player\'s admin mode.');
            return;
        }
        if (!self && !p.isAdmin) {
            this.reply('Switch your own admin mode on first ("/setadmin on").');
            return;
        }
        if (target.isAdmin === flag) {
            this.reply((self ? 'Your admin mode is' : target.name + '\'s admin mode is') + ' already ' + (flag ? 'on.' : 'off.'));
            return;
        }
        target.isAdmin = flag;
        target.sendAdminMode();
        if (self) {
            this.reply(flag
                ? 'Admin mode on.'
                : 'Admin mode off for this session (not saved). "/setadmin on" switches it back on.');
            return;
        }
        target.sendPlayer(new Messages.Notify('CHAT', 'ADMIN_MESSAGE', [flag
            ? p.name + ' switched your admin mode on for this session.'
            : p.name + ' switched your admin mode off for this session.']));
        this.reply(target.name + '\'s admin mode is ' + (flag ? 'on' : 'off') + ' for this session (not saved).');
    }

    handleHelp() {
        this.reply(SPAWN_USAGE);
        this.reply(
            'types: ' +
                MapEntityStore.typeNames.join(', ') +
                ' -- e.g. /spawn mob 5 level=10 o=l, /spawn npcstatic 5 name="Bob"'
        );
        this.reply('/despawn [entityId] -- removes the nearest (or given) placed entity');
        this.reply('/spawnlist -- placed entities near you');
        this.reply('/pos -- your map and coordinates');
        this.reply('/select [entityId] -- select the nearest (or given) entity.json NPC and list its quests');
        this.reply(ADDQUEST_USAGE + ' -- adds a quest to the selected NPC');
        this.reply(ADDAREA_USAGE + ' -- adds a mob/entity area at your tile');
        this.reply(DELAREA_USAGE);
        this.reply('/setadmin on|off [player] -- switch your own, or an online player\'s, admin mode for this session (not saved)');
    }

    handlePos() {
        const p = this.player;
        this.reply(
            (p.map ? p.map.name : '?') +
                ' tile ' +
                Math.floor(p.x / G_TILESIZE) +
                ',' +
                Math.floor(p.y / G_TILESIZE) +
                ' (x ' +
                p.x +
                ', y ' +
                p.y +
                ')'
        );
    }
}

function commandName(text) {
    const trimmed = String(text).trim();
    const i = trimmed.search(/\s/);
    return (i === -1 ? trimmed : trimmed.substring(0, i)).toLowerCase();
}

// The commands themselves live in packets/admin/, one file per group.
mixin(AdminCommands, SpawnCommands, QuestCommands, AreaCommands);

export default AdminCommands;
