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
import Messages from '../../message.js';
import SkillHandler from '../../skillhandler.js';
import SkillEffectHandler from '../../effecthandler/effecthandler.js';
import PacketHandler from '../../packets/packethandler.js';
import PlayerQuests from './playerquests.js';
import QuestText from '../../questtext.js';
import PlayerHarvest from './playerharvest.js';
import PlayerItems from './playeritems.js';
import PlayerCombat from './playercombat.js';
import PlayerProgression from './playerprogression.js';
import PlayerPersistence from './playerpersistence.js';
import DailyTasks from '../../world/dailytasks.js';
import Timer from '../../../shared/server/timer.js';
import Utils from '../../utils.js';
import { setMoveAnchor } from '../../packets/movevalidator.js';
import { Types, ItemTypes } from '../../common.js';
import {
    G_TILESIZE,
    G_SCREEN_WIDTH,
    G_SCREEN_HEIGHT,
    G_DEBUG
} from '../../constants.js';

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
        // FIX: guards movementhandler.js's handleTeleportMap against
        // processing a second CW_TELEPORT_MAP(status=0) request while a
        // transition is already committed and in flight for this player --
        // see the comment at that check for why. Cleared once the
        // transition's final ack (status=1 from the client) completes.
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

        // FIX: movement (packets/movevalidator.js) and attacks (attackedTime) are
        // both rate-limited, but chat had no cooldown at all -- a client
        // could send CW_CHAT as fast as the socket allowed, and every
        // message is broadcast to the whole world (sendWorld), so this was
        // an easy flood vector. 500ms mirrors the existing attack cooldown.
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

    start(connection) {
        this.connection = connection;
        this.id = connection.id;

        this.packetHandler = new PacketHandler(this);
        this.packetHandler.loadedPlayer = true;

        this.world.connect_callback(this);
        this.sendPlayerToClient();
    }

    // FIX: was an empty stub. removeEntity() (map/mapentities.js) calls
    // destroy() on every entity it removes -- Mob.destroy() already uses
    // that hook to clean up its own combat state (forgetEveryone/
    // clearTarget/endEffects), but Player never did anything equivalent.
    // Since map/mapentities.js's removePlayer() (reached from every
    // disconnect, via worldserver.js's packetHandler.onExit) is the only
    // place a player is actually removed, and nothing else ever told mobs
    // attacking a departed player to let go: any mob whose target was this
    // player kept `target.isDead === false` forever (isDead is only set by
    // die(), never by disconnect) and stayed locked onto a ghost -- landing
    // "damage" that drops loot for nobody, and via mobai.js's checkAggro()
    // early-returning while hasTarget() is true, making that mob
    // permanently unavailable to aggro any real nearby player. This is not
    // a rare edge case -- "player disconnects mid-fight" (tab close,
    // connection drop) happens constantly on a live server. Routing through
    // die() rather than reimplementing cleanup here puts a disconnecting
    // player through the same death path a normal kill uses -- isDead=true,
    // freeze=true, own target/attackers/effects cleared, death_callback
    // fired (safe with `attacker` left undefined: Player's onDeath in
    // playercallback.js only drops loot for a Player attacker, and there
    // isn't one on a disconnect) -- and, per the FIX on this class's own
    // die() override below, immediately returns every attacking Mob to
    // spawn instead of leaving them stuck in place. That override has to
    // live here rather than in the inherited Character.die() (character.js)
    // so it can run its forEachAttacker() walk before super.die() reaches
    // Character's removeAttackers() -- doing the walk after would iterate
    // an already-emptied attackers map and silently return no one to spawn.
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
            // FIX: this callback is a plain function passed to underscore's
            // _.each, so `this` is undefined inside it (ES modules are always
            // strict mode). Reading `this.id` threw a TypeError here on
            // essentially every player death. Capture `self` before the loop and
            // reference the dying player's id through it instead.
            const self = this;
            // SIMPLIFY/PERF: `attackers` is a Map now (see character.js
            // constructor) -- underscore's _.each() reads plain-object keys via
            // Object.keys(), which is always empty for a Map, so the old
            // `_.each(this.attackers, ...)` here would have silently iterated
            // zero attackers after that change. Iterating .values() directly
            // avoids that trap entirely.
            for (const attacker of this.attackers.values()) {
                // FIX/PERF: knownIds is a plain array of numeric entity ids (see
                // mapentities.js addPlayer/addEntity -> knownIds.push(entity.id)),
                // not an object keyed by id -- `delete attacker.knownIds[self.id]`
                // was deleting (at best) an unrelated numeric index, so this dying
                // player's id was never actually removed from the attacker's
                // known-entities list. Worse, `delete` on an array index leaves a
                // hole behind, which knocks V8 out of fast "packed array" mode for
                // every future read of that array for the rest of its lifetime --
                // paid by processWho() (mapentities.js), the single most
                // frequently invoked query in the game, since it reads
                // player.knownIds on essentially every move/attack/chat/spawn.
                // Utils.removeFromArray() (the same helper packethandler.js
                // already uses to forget ids the client has un-learned) does the
                // actual removal without leaving a hole.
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
        // FIX: this used to push Object.keys(self.items.equipment.rooms).length
        // as the item count, then loop `for...in` over every key -- including
        // slots that had been un-equipped and were left sitting there as
        // `null` (Equipment.makeEmptyItem() sets a slot to null rather than
        // actually removing its key -- same underlying pattern as
        // itemroomstore.js's ItemStore, see the _occupiedCount FIX comment
        // there) -- and called item.toArray() on them unconditionally.
        // getState() backs Messages.Spawn.serialize(), so any player who had
        // ever unequipped something would throw a TypeError here on every
        // subsequent login/respawn/spawn-to-nearby-player. Filtering out null
        // slots up front keeps the item list AND the pushed count consistent
        // with each other -- the client parses exactly `count` item entries
        // next, so a mismatch between the two would misalign every field
        // after this in the message, not just the equipment list.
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
        // FIX: same bug as equipment above. `_occupiedCount` (itemroomstore.js)
        // already tracks the real number of occupied rooms incrementally, so
        // it's used for the pushed count here instead of the stale
        // Object.keys(rooms).length; the loop below still null-guards
        // defensively rather than assuming the two can never drift apart.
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
        // NOTE: there used to be an unused `var i = 0;` all the way up near
        // the top of this function (dead -- nothing read it before this loop
        // re-initialized `i` to 0 again anyway, since `var` is function-scoped
        // and this was the only real use). Removed it and scoped `i` to the
        // loop with `let`, which is block-scoped and can't leak/collide the
        // way the old function-wide `var i` could.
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

        if (self.world.enter_callback) {
            self.world.enter_callback(self);
            self.connection.sendUTF8(sendMessage.join(','));
            if (self.isAdmin) self.sendAdminMode();
            self.quests.sendNpcQuestState(true);
            self.quests.sendPendingRewards();
            self.sendStatsResetNotice();
            self.daily.send();
            if (self.world.guilds) self.world.guilds.onPlayerLogin(self);
        }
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
        // PERF: movePath() runs on every click-to-move path packet from every
        // player -- one of the two or three hottest packet types in the game
        // (see the "hottest path" PERF comments in map/mapentities.js's
        // processWho and packets/movevalidator.js). This
        // console.info fired unconditionally, unlike the equivalent per-packet
        // logging already gated behind G_DEBUG everywhere else in this
        // codebase (packethandler.js, playercallback.js, pathfinder.js).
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

    // FIX: added an on-death durability penalty -- respawn() (reached from
    // packethandler.js's handleRevive(), the CW_PLAYER_REVIVE response to a
    // dead player choosing to respawn) previously only cleared isDead/
    // freeze and refilled hp/ep, with no cost at all for dying. Every
    // equipped item (weapon included -- forEachArmor() deliberately skips
    // it, so this uses equipment.js's forEachItem() instead) loses 100
    // durability here. degradeItem() (equipment.js) already does the actual
    // clamping/breaking/client-notify work identically to the existing
    // per-hit combat degrade (playercombat.js) -- durability floors at 0,
    // and an item whose durabilityMax is low enough (<= 30) breaks outright
    // (removed from the slot) rather than sitting at 0 forever, same as a
    // combat-degraded item would.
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
        //try { throw new Error(); } catch (e) { console.info(e.stack); }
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
        // PERF: resetMove() is the server's "reject/correct this move" path --
        // called from movementhandler.js's handleMoveEntity/handleMovePath on
        // every move that movevalidator.js rejects. Rejections can be
        // routine outcomes under ordinary network jitter/lag, not just
        // malicious clients, so this runs on a fairly frequent path. Capturing a full stack trace (throw+catch)
        // purely to log it is real, avoidable cost; gated behind G_DEBUG like
        // the equivalent diagnostic-only stack captures elsewhere in the
        // codebase (e.g. map/mapentities.js's findPath).
        // PERF/FIX: consolidated the try/throw/catch into Utils.captureStack()
        // (utils.js) -- the throw/catch was unnecessary; `new Error().stack`
        // alone gives the same trace. Still gated behind G_DEBUG as before.
        if (G_DEBUG) console.error(Utils.captureStack());
        this.fixMove(x, y);
        setMoveAnchor(this, x, y);
        this.sendCurrentMove();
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

    // FIX: see the comment on destroy() above for the full "mob doesn't
    // return to spawn" bug this closes -- covers both that disconnect path
    // (destroy() -> this.die()) and an ordinary in-combat kill
    // (onDamage() -> this.die(attacker)) the same way. Has to walk
    // forEachAttacker() *before* calling super.die() (Character.die(),
    // character.js): that method's removeAttackers() clears this player's
    // own `attackers` map, so doing the walk after -- e.g. from the
    // death_callback fired at the end of Character.die() -- would iterate
    // an already-emptied map and return nobody to spawn. Tagged via
    // `entity.type === Types.EntityTypes.MOB` rather than `instanceof Mob`
    // -- `Types` (common.js) is already imported here for other reasons, so
    // this reuses it instead of adding a new `import Mob from
    // '../mob/mob.js'` (playercallback.js already does that import safely
    // for the same check, so it'd work here too -- Mob extends Character,
    // not Player, so there's no `class X extends Y`-time cycle danger the
    // way a Character -> Mob import would have; it's just one fewer import
    // to reach for the same answer).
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
