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

import Character from '../character/character.js';
import { installEffectMods } from '../character/effectstats.js';
import Messages from '../../net/message.js';
import SkillHandler from '../../combat/skillhandler.js';
import SkillEffectHandler from '../../effecthandler/effecthandler.js';
import PlayerQuests from './playerquests.js';
import QuestText from '../../quests/questtext.js';
import PlayerHarvest from './playerharvest.js';
import PlayerItems from './playeritems.js';
import PlayerCombat from './playercombat.js';
import PlayerProgression from './playerprogression.js';
import PlayerPersistence from './playerpersistence.js';
import DailyTasks from '../../world/dailytasks.js';
import Timer from '../../../shared/server/timer.js';
import Utils from '../../core/utils.js';
import { Types, ItemTypes } from '../../core/common.js';
import {
    G_TILESIZE,
    G_SCREEN_WIDTH,
    G_SCREEN_HEIGHT,
    G_DEBUG
} from '../../core/constants.js';

// ms after entering the world before the stats-reset chat notice
// (sendStatsResetNotice()).
const STATS_RESET_NOTICE_DELAY = 3000;

// Split out of this file -- leveling/XP moved to
// components/playerprogression.js, database load/restore moved to
// components/playerpersistence.js, and onKillEntity/dropGold moved into the
// existing components/playercombat.js (onDamage/modHp/modEp/resetBars
// stayed here: onDamage/modHp/modEp override Character and need
// `super.X()`, and resetBars -- despite initially moving to playercombat.js
// too -- turned out not to be a combat concept at all, see the NOTE on it
// below). Every method that had an external caller keeps its name and is
// still callable exactly the same way -- `player.X(...)` -- as a one-line
// delegate, so nothing outside this file needed to change.

class Player extends Character {
    constructor(world, user, connection) {
        const map = world.maps[0];
        super(connection.id, Types.EntityTypes.PLAYER, 1, 0, 0, map, 0);
        const self = this;

        this.user = user;
        this.world = world;

        this.map = map;

        this.mapStatus = 0;
        this.mapIndex = 0;
        this.teleportPending = false;

        this.stats = {
            attack: 0,
            defense: 0,
            health: 0,
            energy: 0,
            luck: 0,
            free: 0,
            hp: 0,
            hpMax: 0,
            ep: 0,
            epMax: 0,
            exp: {}
        };

        // stats.mod.attack / defense / damage: what active skill effects
        // add (entity/character/effectstats.js).
        installEffectMods(this);

        this.skillHandler = new SkillHandler(this);

        this.moveSpeed = 500;
        this.setMoveRate(this.moveSpeed);

        this.attackedTime = new Timer(500);
        this.attackQueue = null;

        this.attackSkill = [];
        // When this player's next attack is due, and an attack held until
        // then (packets/combathandler.js handleAttack).
        this.nextAttackTime = 0;
        this.pendingAttack = null;

        // Last time this player did something themselves (moved, attacked,
        // chatted, used an item, ...). Updated by PacketHandler for every
        // player-initiated packet -- NOT for the client's automatic background
        // traffic (who-requests, time sync, camera config), which keeps
        // flowing while the player is AFK. WorldServer's idle check
        // disconnects the player once this is older than
        // config.idle_timeout_minutes. Replaces the old `idleTimer`, which
        // was restarted on movement but never actually checked anywhere.
        this.lastActivityTime = Date.now();

        this.chatCooldown = new Timer(500);
        this.chatBanEndTime = 0; // ms timestamp; 0 = not muted

        // ADMIN: set from the account's Redis admin flag when the player is
        // loaded (user/userhandler.js handleLoadUserInfo).
        this.isAdmin = false;

        this.quests = new PlayerQuests(this);
        this.harvest = new PlayerHarvest(this);
        this.items = new PlayerItems(this);
        this.combat = new PlayerCombat(this);
        this.progression = new PlayerProgression(this);
        this.persistence = new PlayerPersistence(this);

        this.knownIds = [];

        this.achievements = [];

        // Today's daily tasks (world/dailytasks.js), loaded with the character.
        this.daily = new DailyTasks(this);

        this.pStats = [];
        this.sprites = [];
        this.colors = [];

        this.shortcuts = {};

        this.loaded = 0;

        this.config = {};
        this.config.screenWidth = 50;
        this.config.screenHeight = 50;
    }

    // The game client's connection. Called by the login code
    // (user/worldhandler.js) before it builds this player's PacketHandler.
    setConnection(connection) {
        this.connection = connection;
        this.id = connection.id;
    }

    // Called once the connection and packetHandler are set.
    start() {
        this.world.handlePlayerConnect(this);
        this.sendPlayerToClient();
    }

    destroy() {
        // No more daily task updates for a player who has left.
        this.daily.stop();
        // Drop any quest offer still waiting to activate (see
        // PlayerQuests.setPendingOffer()) so its timer can't fire for a
        // player who has left.
        this.quests.clearPendingOffer();
        // Same for an attack held until it was due
        // (packets/combathandler.js handleAttack).
        clearTimeout(this.pendingAttack);
        this.pendingAttack = null;
        this.die();
    }

    getState() {
        return this.progression.getState();
    }

    send(message) {
        this.connection.send(message);
    }

    onKillEntity(entity, damage, dealt) {
        return this.combat.onKillEntity(entity, damage, dealt);
    }

    onDamage(attacker, hpMod, epMod, crit, effects, isAttack) {
        // EXPLOIT FIX: damage to an already-dead player re-ran die() (and its
        // gold/item death drops) on every hit. See combathandler.js's
        // canAttackTarget() for the full story.
        if (this.isDead) return;
        // ADMIN: mobs can't hurt an admin (this also covers mob skills and
        // AoE, which don't go through MobAI.handleHurt()).
        if (
            this.isAdmin &&
            attacker &&
            attacker.type === Types.EntityTypes.MOB
        )
            return;
        let hpDiff = this.stats.hp;
        super.onDamage(attacker, hpMod, epMod, crit, effects, isAttack);
        hpDiff = hpDiff - this.stats.hp;

        attacker.onHitEntity(this, hpDiff);

        if (this.stats.hp <= 0) {
            const self = this;
            for (const attacker of this.attackers.values()) {
                if (attacker.hasOwnProperty('knownIds'))
                    Utils.removeFromArray(attacker.knownIds, self.id);
            }
            this.die(attacker);
        }
    }

    getLevel() {
        return this.progression.getLevel();
    }

    getAttackLevel() {
        return this.progression.getAttackLevel();
    }

    getDefenseLevel() {
        return this.progression.getDefenseLevel();
    }

    incExp(gotexp) {
        return this.progression.incExp(gotexp);
    }

    incAttackExp(gotexp) {
        return this.progression.incAttackExp(gotexp);
    }

    incDefenseExp(gotexp) {
        return this.progression.incDefenseExp(gotexp);
    }

    incWeaponExp(gotexp) {
        return this.progression.incWeaponExp(gotexp);
    }

    getExpBonus() {
        return this.progression.getExpBonus();
    }

    levelUp(prevLevel) {
        return this.progression.levelUp(prevLevel);
    }

    sendPlayerToClient() {
        const self = this;

        // Every player enters the world on the start map (WorldServer.getStartMap(), set by
        // onPlayerEnter below), and the clients load the map WC_PLAYER names and ask to enter it --
        // so name that map here, not the one loaded from the save.
        const startMap = self.world.getStartMap ? self.world.getStartMap() : null;
        if (startMap) self.mapIndex = startMap.index;

        console.info('sendMessage');
        let sendMessage = [
            Types.Messages.WC_PLAYER,
            0,
            Date.now(),
            self.id,
            self.name,
            self.mapIndex,
            self.x,
            self.y,
            self.stats.hp,
            self.stats.ep,
            self.stats.exp.base,
            self.stats.exp.attack,
            self.stats.exp.defense,
            self.stats.exp.move,
            self.stats.exp.sword,
            self.stats.exp.bow,
            self.stats.exp.hammer,
            self.stats.exp.axe,
            self.stats.exp.logging,
            self.stats.exp.mining,
            self.colors[0],
            self.colors[1],
            self.items.gold[0],
            self.items.gold[1],
            self.user.gems,
            self.stats.attack,
            self.stats.defense,
            self.stats.health,
            self.stats.energy,
            self.stats.luck,
            self.stats.free
        ];

        console.info('sendMessage - Equipment');
        // Send All Equipment
        const equipItems = self.items.equipment.rooms.filter(Boolean);
        sendMessage.push(equipItems.length);
        for (const item of equipItems) {
            sendMessage = sendMessage.concat(item.toArray());
        }

        self.setRange();

        sendMessage.push(self.getSprite(0));
        sendMessage.push(self.getSprite(1));

        console.info('sendMessage - Inventory');
        // Send All Inventory
        sendMessage.push(self.items.inventory._occupiedCount);
        for (const item of self.items.inventory.rooms) {
            if (!item) continue;
            sendMessage = sendMessage.concat(item.toArray());
        }

        console.info('sendMessage - Bank');
        // Send All Bank
        sendMessage.push(self.items.bank._occupiedCount);
        for (const item of self.items.bank.rooms) {
            if (!item) continue;
            sendMessage = sendMessage.concat(item.toArray());
        }

        // Send All Quests -- 14 fields each: the 13 quest.toClient() fields,
        // then the quest text references (QuestText.getQuestText(): lang
        // paths incl. the summary -- a fresh client has none yet) as
        // URI-encoded JSON. This packet is comma-joined, so the
        // text has to be encoded to keep its commas from splitting fields;
        // encodeURIComponent escapes ',' (and everything else unsafe).
        const quests = self.quests.quests.filter(function (q) {
            return q.status !== Types.QuestStatus.COMPLETE;
        });
        sendMessage.push(quests.length);
        for (let questIndex = 0; questIndex < quests.length; ++questIndex) {
            const q = quests[questIndex];
            if (G_DEBUG) console.info(JSON.stringify(q));
            sendMessage = sendMessage.concat(q.toClient());
            sendMessage.push(
                encodeURIComponent(
                    JSON.stringify(QuestText.getQuestText(q, true))
                )
            );
        }

        // SEND ACHIEVEMENTS
        const achievements = self.achievements;
        sendMessage.push(achievements.length);
        for (
            let achieveIndex = 0;
            achieveIndex < achievements.length;
            ++achieveIndex
        ) {
            const achievement = achievements[achieveIndex];
            sendMessage = sendMessage.concat(achievement.toClient(achievement));
        }

        // Send install skills
        self.effectHandler = new SkillEffectHandler(self);
        sendMessage.push(self.skills.length);
        for (let i = 0; i < self.skills.length; ++i) {
            sendMessage.push(parseInt(self.skills[i].skillXP));
        }

        // Send load Skill slots.
        const len = Object.keys(self.shortcuts).length;
        sendMessage.push(len);
        let sc;
        for (const id in self.shortcuts) {
            sc = self.shortcuts[id];
            if (sc) {
                sendMessage.push(parseInt(sc[0]));
                sendMessage.push(parseInt(sc[1]));
                sendMessage.push(parseInt(sc[2]));
            }
        }

        self.world.handlePlayerEnter(self);
        self.connection.sendUTF8(sendMessage.join(','));
        if (self.isAdmin) self.sendAdminMode();
        self.quests.sendNpcQuestState(true);
        self.quests.sendPendingRewards();
        self.sendStatsResetNotice();
        self.daily.send();
        if (self.world.guilds) self.world.guilds.onPlayerLogin(self);
    }

    // Tells this player's client whether admin mode is on (WC_NOTIFY group
    // "ADMIN_MODE", 1 or 0), so it can offer admin-only conveniences -- e.g.
    // clicking an NPC selects it for /addquest. Sent at login (when on) and
    // whenever /setadmin switches it (packets/admincommands.js). The server
    // still checks isAdmin on every admin command.
    // Sent straight down this player's connection, not through
    // sendPlayer(): that queues on the player's map (mapbroadcaster.js), and
    // at login the player isn't on a map yet, so the message was dropped and
    // the client never knew it was in admin mode.
    sendAdminMode() {
        if (!this.packetHandler) return;
        this.packetHandler.send(
            new Messages.Notify('ADMIN_MODE', '', [this.isAdmin ? 1 : 0]).serialize()
        );
    }

    // If this player's stats were reset on load (playerpersistence.js
    // _loadPStats(): saved under the old stat point rules, or not matching
    // their level), tells them in the chat log how many free points they now
    // have to assign. Sent a few seconds after entering the world, through
    // the map like tutorial.js's tips, so the client is ready to show it
    // rather than it arriving with the login burst.
    sendStatsResetNotice() {
        if (!this.statsResetNotice) return;
        this.statsResetNotice = false;
        setTimeout(() => {
            if (!this.map || !this.map.entities) return;
            this.sendPlayer(
                new Messages.Notify('CHAT', 'STATS_RESET', [this.stats.free])
            );
        }, STATS_RESET_NOTICE_DELAY);
    }

    fillPlayerInfo(db_player) {
        return this.persistence.fillPlayerInfo(db_player);
    }

    sendChangePoints(health, energy) {
        this.map.entities.sendNeighbours(
            this,
            new Messages.ChangePoints(this, health, energy)
        );
    }

    // BALANCE: Health/Energy points are the main source, with level
    // worth less per point (40 vs 20) so HP still keeps pace with
    // mob damage (MobCombat.baseDamage) for players who skip Health.
    // Was 300 + health*100, which made Health points ~3x more valuable
    // than any other stat (a health/defense build was near-unkillable).
    // Even spread: ~300 HP at lv1, ~2050 at lv25, ~3550 at lv50.
    getHpMax() {
        return 200 + this.level * 20 + this.stats.health * 40;
    }

    // Same curve as HP so Energy and Health points are worth the same.
    getEpMax() {
        return 200 + this.level * 20 + this.stats.energy * 40;
    }

    sendToUserServer(msg) {
        if (this.world) this.world.send(msg.serialize());
        else {
            console.warn(
                'Player, sendToUserServer called without world being set. ' +
                    JSON.stringify(msg)
            );
        }
    }

    save(update) {
        console.info('Player - save, name:' + this.name);

        if (this.connection.worldHandler)
            this.connection.worldHandler.savePlayer(this, update);
        else {
            console.warn(
                'Player, save called without worldHandler being set. '
            );
        }
    }

    setRange() {
        this.setAttackRange(1);
        if (this.isArcher()) {
            this.setAttackRange(10);
        }
    }

    // data = time, interrupted. path
    movePath(data, path) {
        if (G_DEBUG) console.info('set path');

        this.forceStop();
        if (!this.map.entities.pathfinder.isValidPath(path)) return;

        this.setPath(path);
    }

    // Key movement (CW_MOVE state 1): the position has already been
    // validated and applied by the caller (movementhandler.js); this just
    // starts the server-side walk in `orientation` (see updater.js's
    // updatePlayerKeyMovement).
    startKeyMove(orientation) {
        this.startMoving = true;
        this.orientation = orientation;
        this.keyMove = true;
    }

    broadcastSprites() {
        const s1 = this.getSprite(0);
        this.setSprite(0, s1);
        const s2 = this.getSprite(1);
        this.setSprite(1, s2);
        this.packetHandler.broadcast(
            new Messages.setSprite(this, s1, s2),
            false
        );
    }

    sendCurrentMove() {
        const msg = new Messages.Move(
            this,
            this.orientation,
            0,
            this.x,
            this.y
        );
        this.map.entities.sendNeighbours(this, msg);
    }

    respawn() {
        if (this.isDead) {
            const equipment = this.items.equipment;
            equipment.forEachItem(function (id) {
                equipment.degradeItem(id, 100);
            });
        }
        this.isDead = false;
        this.freeze = false;
        this.resetBars();
    }

    setPosition(x, y) {
        super.setPosition(x, y);

        if (this.holdingBlock) {
            const pos = this.getTilePositionNextTo();
            this.holdingBlock.setPosition(pos[0], pos[1]);
        }
    }

    isInScreen(pos) {
        return (
            ~~(Math.abs(this.x - pos[0]) / G_TILESIZE) <=
                ~~(G_SCREEN_WIDTH / 2) &&
            ~~(Math.abs(this.y - pos[1]) / G_TILESIZE) <=
                ~~(G_SCREEN_HEIGHT / 2)
        );
    }

    // type 0=Armor, 1=Weapon
    setSprite(type, id) {
        if (type === 0) {
            if (this.isArcher()) this.sprites[2] = id;
            else this.sprites[0] = id;
        } else if (type === 1) {
            if (this.isArcher()) this.sprites[3] = id;
            else this.sprites[1] = id;
        }
    }

    // type 0=Armor, 1=Weapon
    getSprite(type) {
        let item = null;
        if (type === 1) {
            item = this.items.equipment.getWeapon();
            if (item) {
                return ItemTypes.getSpriteCode(item.itemKind);
            } else {
                if (this.isArcher()) return 50;
                else return 0;
            }
        } else if (type === 0) {
            if (this.isArcher()) return this.sprites[2];
            else return this.sprites[0];
        }
    }

    resetMove(x, y) {
        if (G_DEBUG) console.error(Utils.captureStack());
        this.fixMove(x, y);
        this.setMoveAnchor(x, y);
        this.sendCurrentMove();
    }

    // The last position the server accepted for this player's movement:
    // packets/movevalidator.js checks each move against it.
    setMoveAnchor(x, y, now = Date.now()) {
        this.moveAnchor = { map: this.map, x: x, y: y, path: null, at: now };
        this.moveClock = now;
    }

    fixMove(x, y) {
        this.forceStop();
        this.setPosition(x, y);
    }

    sendPlayer(msg) {
        this.map.entities.sendToPlayer(this, msg);
    }

    sendToPlayer(player, msg) {
        this.map.entities.sendToPlayer(player, msg);
    }

    onKilled(callback) {
        this.on_killed_callback = callback;
    }

    onTeleport(callback) {
        this.on_teleport_callback = callback;
    }

    handleTeleport() {
        if (this.on_teleport_callback) this.on_teleport_callback();
    }

    getXP() {
        return this.progression.getXP();
    }

    setMap(map) {
        this.map.entities.removeSpatial(this);
        this.map = map;
    }

    forceStop() {
        this.orientation = 0;
        this._forceStop();
        this.keyMove = false;
    }

    modHp(hp) {
        if (this.isDead) return;

        const msg = super.modHp(hp);
        this.sendChangePoints(hp, 0);
        return msg;
    }

    modEp(ep) {
        const msg = super.modEp(ep);
        this.sendChangePoints(0, ep);
        return msg;
    }

    // NOTE: kept here rather than in components/playercombat.js -- it's built
    // directly from modHp/modEp above (same reasoning: not really a combat
    // concept), and its actual callers (respawn() below, progression.js's
    // levelUp(), persistence.js's _initDerivedStats()) are lifecycle/
    // progression/load, not combat. Mob has its own separate resetBars()
    // (mob.js), so this isn't shared Character behavior either.
    resetBars() {
        const hp = this.stats.hp;
        const ep = this.stats.ep;
        const hpDiff = this.stats.hpMax - hp;
        const epDiff = this.stats.epMax - ep;
        this.modHp(hpDiff);
        this.modEp(epDiff);
    }

    getSubPath(x, y) {
        x = x || this.x;
        y = y || this.y;

        const path = this.map.entities.pathfinder.getSubPath(this.path, x, y);
        return path;
    }

    interruptPath(x, y) {
        if (this.isMovingPath()) {
            this.setPosition(x, y);
            this.interrupted = true;
            this.forceStop();
        }
    }

    isArcher() {
        const weapon = this.items.getWeapon();
        return !!(weapon && ItemTypes.isArcherWeapon(weapon.itemKind));
    }

    dropGold() {
        return this.combat.dropGold();
    }

    die(attacker) {
        // When this player died -- packethandler.js handleRevive() won't
        // revive them until REVIVE_DELAY_MS after this.
        this.deathTime = Date.now();
        this.forEachAttacker(function (entity) {
            if (entity.type === Types.EntityTypes.MOB) {
                entity.returnToSpawn();
            }
        });

        super.die(attacker);
    }
}

export default Player;
