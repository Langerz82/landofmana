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

// Converted from AMD (define) + Class.extend to a native ES6 module/class.
// globalstate.js is imported first (side effect) since Game transitively owns InventoryDialog/BankDialog,
// which rely on the shared DragItem/DragBank/ShortcutData globals seeded there.
import './globalstate.js';

import Detect from './detect.js';
import InfoManager from './infomanager.js';
import BubbleManager from './bubble.js';
import Renderer from './renderer/renderer.js';
import Map from './map/map.js';
import fetchJsonSync from './lib/fetchjsonsync.js';
import Animation from './animation.js';
import Sprite from './sprite.js';
import Sprites from './sprites.js';
import AnimatedTile from './tile.js';
import GameClient from './gameclient/gameclient.js';
import ClientCallbacks from './clientcallback/clientcallbacks.js';
import AudioManager from './audio.js';
import Updater from './updater/updater.js';
import Pathfinder from './pathfinder.js';
import Entity from './entity/entity.js';
import Item from './entity/item.js';
import Items from './data/items.js';
import ItemLoot from './data/itemlootdata.js';
import AppearanceData from './data/appearancedata.js';
import AppearanceDialog from './dialog/appearance/appearancedialog.js';
import Mob from './entity/mob.js';
import NpcStatic from './entity/npcstatic.js';
import NpcMove from './entity/npcmove.js';
import NpcData from './data/npcdata.js';
import Player from './entity/player/player.js';
import Character from './entity/character/character.js';
import Block from './entity/block.js';
import Node from './entity/node.js';
import MobData from './data/mobdata.js';
import config from './config.js';
import ChatHandler from './chathandler/chathandler.js';
import PlayerPopupMenu from './playerpopupmenu.js';
import Quest from './quest.js';
import QuestHandler from './questhandler.js';
import AchievementHandler from './achievementhandler.js';
import UserAlarm from './useralarm.js';
import EquipmentHandler from './equipmenthandler.js';
import InventoryHandler from './inventoryhandler.js';
import InventoryDialog from './inventorydialog/inventorydialog.js';
import ShortcutHandler from './shortcut/shortcuthandler.js';
import BankHandler from './bankhandler.js';
import SocialHandler from './socialhandler.js';
import LeaderboardHandler from './leaderboardhandler.js';
import SettingsHandler from './settingshandler.js';
import StoreHandler from './storehandler.js';
import SkillHandler from './skillhandler.js';
import SkillData from './data/skilldata.js';
import StatDialog from './dialog/statdialog.js';
import SkillDialog from './dialog/skilldialog.js';
import ConfirmDialog from './dialog/confirmdialog.js';
import NotifyDialog from './dialog/notifydialog.js';
import StoreDialog from './dialog/store/storedialog.js';
import AuctionDialog from './dialog/auction/auctiondialog.js';
import CraftDialog from './dialog/craft/craftdialog.js';
import BankDialog from './dialog/bank/bankdialog.js';
import GamePad from './gamepad/gamepad.js';

// Game's own behavior is split across these mixin modules for readability (game.js had grown
// to ~2500 lines). Each install* call below merges plain-function methods onto Game.prototype;
// they're not subclasses/separate instances, just Game's own methods living in separate files.
import { installGameCursor } from './game/gamecursor.js';
import { installGameEntityQueries } from './game/gameentityqueries.js';
import { installGameMovement } from './game/gamemovement.js';
import { installGameCallbacks } from './game/gamecallbacks.js';
import { installGameInteractionTarget } from './game/gameinteractiontarget.js';
import { installGameInteractionCombat } from './game/gameinteractioncombat.js';
import { installGameInteractionInput } from './game/gameinteractioninput.js';
import { installGameDialogue } from './game/gamedialogue.js';
import { installGameUI } from './game/gameui.js';

/* global Types, ItemTypes, Utils, log, _, Detect, lang, Container, G_TILESIZE, ATTACK_MAX, user, game, app, localforage */

// FIX: 'sprites' was a bare implicit global (assigned in setSpriteJSON, read in loadSprites);
// confirmed single-file usage via grep, so it's declared here as a module-scoped variable.
let sprites;

// FIX (conversion): 'InventoryMode' used to be a bare cross-script global (gametypes.js's
// top-level `const InventoryMode` was visible to sibling classic <script> tags even without a
// window property). Now that gametypes.js is a real ES module, its top-level consts are scoped
// to that module only, so this is aliased from Types.InventoryMode instead.
const InventoryMode = Types.InventoryMode;

// maplist.json's "maps" -> { map index: file name }: map<N>'s files get N x 100 + their sub-index.
// The older flat list (["map0", "map1", ...], index = position) still reads.
export function flattenMapList(maps) {
    const out = {};
    if (Array.isArray(maps)) {
        maps.forEach(function (name, i) {
            if (name) out[i] = name;
        });
        return out;
    }
    for (const group in maps) {
        const m = /^map(\d+)$/.exec(group);
        if (!m || !Array.isArray(maps[group])) continue;
        maps[group].slice(0, 100).forEach(function (name, sub) {
            if (name) out[Number(m[1]) * 100 + sub] = name;
        });
    }
    return out;
}

export default class Game {
    constructor(app) {
        const self = this;

        this.app = app;
        this.app.config = config;
        this.ready = false;
        this.started = false;
        this.hasNeverStarted = true;
        this.hasServerPlayer = false;

        this.client = null;
        this.renderer = null;
        this.camera = null;
        this.updater = null;
        this.pathfinder = null;
        this.chatinput = null;
        this.bubbleManager = null;
        this.audioManager = null;

        // Game state
        // PERF: was a plain object keyed by entity id, iterated everywhere
        // (updater.js's updateCharacters()/updateTransitions() -- both run
        // every single frame, over every known entity, via forEachEntity()
        // below -- plus getEntityById/entityIdExists/getEntityByName) via
        // `for...in`, which yields string keys and pays a hasOwnProperty
        // check per entry. A Map avoids that per-entry check and iterates
        // faster than for...in over an object -- same rationale, and same
        // fix, already applied gameserver-side to the equivalent registries
        // (see gameserver/js/map/mapentities.js's `entities`/`players`/etc.
        // and map/mapbroadcaster.js's `packets`). Every touch point --
        // addEntity/removeEntity/removeObsoleteEntities below,
        // entityIdExists/getEntityById/getEntityByName/forEachEntity in
        // gameentityqueries.js, the map-transition reset in
        // clientcallbacksmap.js, and the one direct read in
        // rendererdrawentities.js -- is updated to Map's get/set/has/delete
        // and value/entry iteration; nothing outside those reaches
        // `game.entities` directly (confirmed via a repo-wide grep).
        // Deliberately NOT touching the separate `camera.entities`/
        // `camera.outEntities` (camera.js) here -- those are a different,
        // already-bounded-small (on-screen-only) structure with their own
        // existing "left as a plain object, evaluated and not worth the
        // added complexity" comment (see gameentityqueries.js's
        // getEntityAt()), not the same cost profile as this one.
        //
        // FIX: this file itself does `import Map from './map/map.js'` (the
        // game-world map class, `this.currentMap` in gamemovement.js) --
        // that import binds the name `Map` to that class for this whole
        // module, shadowing the built-in. A plain `new Map()` here would
        // silently construct the *map class* instead (its constructor is
        // `(game, mapIndex, mapName)`, so calling it with no arguments would
        // throw once its own mapcamera.js-mixin logic tries to use them, e.g.
        // building the zip URL from an undefined mapName). `globalThis.Map`
        // reaches the real built-in explicitly, bypassing the local import
        // binding.
        this.entities = new globalThis.Map();
        this.npc = {};
        // Quest NPCs (by npcQuestId) the player has to go back to: one of
        // their quests with a reward completed and the reward not collected
        // yet. Cleared when the NPC hands it over (QUESTS_REWARD speech,
        // onSpeech). Drawn as guide arrows by the renderer (drawGuideArrows).
        this.questReturn = {};
        // NPCs (by npcQuestId) on this map with no more quests for the
        // player (server WC_NOTIFY "NPC_NO_QUESTS"): no plain guide arrows.
        this.npcNoQuests = {};
        this.pathingGrid = [];
        this.tileGrid = [];
        this.itemGrid = [];

        this.currentCursor = null;
        this.mouse = { x: 0, y: 0 };
        this.previousClickPosition = {};

        this.cursorVisible = true;
        this.selectedX = 0;
        this.selectedY = 0;
        this.selectedCellVisible = false;
        this.targetColor = 'rgba(255, 255, 255, 0.5)';
        this.targetCellVisible = true;
        this.hoveringTarget = false;
        this.hoveringPlayer = false;
        this.hoveringMob = false;
        this.hoveringItem = false;
        this.hoveringCollidingTile = false;
        this.hoveringEntity = null;

        // Global chats
        this.chats = 0;
        this.maxChats = 3;
        this.globalChatColor = '#A6FFF9';

        // Item Info

        // combat
        this.infoManager = new InfoManager(this);
        this.questhandler = new QuestHandler(this);
        this.achievementHandler = new AchievementHandler();
        this.chathandler = new ChatHandler(this);
        this.socialHandler = new SocialHandler(this);

        this.leaderboardHandler = new LeaderboardHandler(this);
        this.storeHandler = new StoreHandler(this, this.app);

        // Move Sync
        this.lastCurrentTime = 0;
        this.updateCurrentTime = 0;
        this.logicTime = 0;
        this.currentTime = Utils.getTime();

        this.cursors = {};

        this.sprites = {};

        // tile animation
        this.animatedTiles = null;

        this.dialogs = [];
        this.statDialog = new StatDialog();
        this.skillDialog = new SkillDialog();
        this.userAlarm = new UserAlarm();

        this.dialogs.push(this.statDialog);
        this.dialogs.push(this.skillDialog);

        //New Stuff
        this.soundButton = null;

        this.expMultiplier = 1;

        this.showInventory = 0;

        this.selectedSkillIndex = 0;

        this.usejoystick = false;
        this.joystick = null;
        this.clickMove = false;

        this.inputLatency = 0;
        this.keyInterval = null;

        this.optimized = true;

        this.products = null;

        /**
         * Settings - For player
         */

        this.musicOn = true;
        this.sfxOn = true;
        this.ignorePlayer = false;

        this.mapStatus = 0;

        // The maps, from maps/maplist.json (written by tools/maps/generator/split.py, read by the
        // gameserver too). The file groups each map's files under the map's name ({"map1":
        // ["map1/map1_0_0", ...]}); mapList.maps is { map index: file name }, where a file's index is
        // its map's number x 100 + its sub-index (map1/map1_3_1 -> 107, map3 -> 300), as on the
        // gameserver (map/mapmanager.js). mapList.warps: the file "/warp map2" goes to.
        // mapList.areas: each split map part's area in the full map, name -> [worldX, worldY, width, height].
        this.mapList = { maps: {}, warps: [], areas: {} };
        try {
            const list = fetchJsonSync('./shared/maps/maplist.json');
            if (list && list.maps && typeof list.maps === 'object') this.mapList.maps = flattenMapList(list.maps);
            if (list && Array.isArray(list.warps)) this.mapList.warps = list.warps;
            if (list && list.areas && typeof list.areas === 'object') this.mapList.areas = list.areas;
        } catch (err) {
            console.error('Could not load maps/maplist.json: ' + err);
        }

        this.gameTime = 0;
        this.updateTime = 0;

        this.previousDelta = 0;
        // FIX (dead code): removed this.animFrame - always evaluated to false (requestAnimFrame
        // was never actually defined on window, see utils.js) and had no readers anywhere in
        // the codebase.

        this.spritesReady = false;

        // FIX: removed this.unknownEntities = [] -- it was only ever pushed to
        // (onEntityMove/onEntityMovePath in clientcallbacksmovement.js) and never
        // read anywhere, so it grew forever for the life of the session with no
        // consumer. The actual diagnostic data lives in unknownEntityDrops below.
        // DEBUG-VERIFY (monster teleport bug): tracks move/movePath packets that were
        // dropped because the entity wasn't spawned client-side yet, keyed by entity id.
        // Read by spawnEntity() in clientcallbacksspawn.js to prove/disprove that dropped
        // moves are the cause of monsters appearing to jump to a new spot. Safe to remove
        // once confirmed - it's diagnostic only, doesn't change behavior.
        this.unknownEntityDrops = {};
        // FIX: was never initialized anywhere, so removeObsoleteEntities()'s `this.obsoleteEntities.push(...)`
        // would throw as soon as its (separately fixed) loop condition could actually reach it.
        this.obsoleteEntities = [];
        this.removeObsoleteEntitiesChunk = 32;

        this.inventoryMode = 0;

        this.spriteJSON = new Sprites();

        this.jqDialogueWindow = $('#npcDialog');
        this.jqNpcText = $('#npcText');
        this.jqNpcName = $('#npcName');

        // NOTE: cached here (rather than lazily in game/gamecallbacks.js, where they're
        // used) since gamecallbacks.js's proto.onVersionGame/onPlayerLoad are mixed onto
        // Game.prototype and run with `this` bound to this Game instance - see
        // installGameCallbacks(Game.prototype) below.
        this.jqContainer = $('#container');
        this.jqValidationSummary = $('.validation-summary');
        this.jqPlayerWindow = $('#player_window');
        this.jqIntro = $('#intro');

        this.isFirefox = Detect.isFirefox();
        this.isCanary = Detect.isCanaryOnWindows();
        this.isEdge = Detect.isEdgeOnWindows();
        this.isSafari = Detect.isSafari();
        this.isTablet = Detect.isTablet(window.innerWidth);
        this.isMobile = Detect.isMobile();
        this.isDesktop = !(this.isMobile || this.isTablet);

        setInterval(function () {
            self.removeObsoleteEntities();
        }, 30000);
    }

    setSpriteJSON() {
        sprites = this.spriteJSON.sprites;
        this.loadSprites();
        this.spritesReady = true;
    }

    // TODO - Revise.
    setup(input) {
        this.bubbleManager = new BubbleManager();
        this.renderer = new Renderer(this);
        this.tilesize = this.renderer.tilesize;

        this.camera = this.renderer.camera;

        this.bankHandler = new BankHandler(this);
        this.setChatInput(input);

        this.storeDialog = new StoreDialog(this);
        this.dialogs.push(this.storeDialog);
        this.craftDialog = new CraftDialog(this);
        this.dialogs.push(this.craftDialog);

        this.bankDialog = new BankDialog(this);
        this.dialogs.push(this.bankDialog);
        this.auctionDialog = new AuctionDialog(this);
        this.dialogs.push(this.auctionDialog);
        this.appearanceDialog = new AppearanceDialog(this);
        this.dialogs.push(this.appearanceDialog);
        this.confirmDialog = new ConfirmDialog();
        this.notifyDialog = new NotifyDialog();

        this.inventoryDialog = new InventoryDialog();
        this.inventoryHandler = new InventoryHandler(this.inventoryDialog);
        // FIX: constructor takes `game` and stores it as `this.game`, but no
        // argument was ever passed here, so `this.game` was permanently
        // undefined. Every method in EquipmentHandler works around this by
        // reading the bare global `game` instead, which happens to resolve
        // via window.game -- but that makes the constructor param/this.game
        // dead and misleading. Pass it through like InventoryHandler does.
        this.equipmentHandler = new EquipmentHandler(this);

        this.inventory = this.inventoryHandler;
        this.equipment = this.equipmentHandler;
        this.shortcuts = new ShortcutHandler();
    }

    setChatInput(element) {
        this.chatinput = element;
    }

    initPlayer(died = false) {
        this.app.initTargetHud();

        this.player.respawn(died);

        this.camera.entities[this.player.id] = this.player;
        this.camera.outEntities[this.player.id] = this.player;

        log.debug('Finished initPlayer');
    }

    initAnimations() {
        this.targetAnimation = new Animation('idle_down', 0, 4, 0, 16, 16);
        this.targetAnimation.setSpeed(50);
    }

    loadSprite(data) {
        this.spritesets[0][data.id] = new Sprite(data, 2, Container.ENTITIES);
    }

    loadSprites() {
        log.info('Loading sprites...');
        this.spritesets = [];
        this.spritesets[0] = {};
        this.sprites = this.spritesets[0];

        let sprite = null;
        for (let key in sprites) {
            sprite = sprites[key];
            this.loadSprite(sprite);
        }
    }

    addEntity(entity) {
        const self = this;

        // PERF: was `this.entities[entity.id] = entity;` followed by
        // re-reading `this.entities[entity.id]` right back out one line
        // later just to hand it to updateCameraEntity() -- `entity` is
        // already that exact value, so the re-read was always redundant
        // (Map or object, before or after this PERF fix). Pass it directly.
        this.entities.set(entity.id, entity);
        this.updateCameraEntity(entity.id, entity);
    }

    removeEntity(entity) {
        // FIX: was `delete this.npc[id]` using an undefined/wrong `id`; use entity.id so npc entries actually get removed
        if (this.npc[entity.id]) delete this.npc[entity.id];

        if (this.entities.has(entity.id)) {
            const id = entity.id;
            if (this.player.target === entity) {
                // FIX: a harvest node that gets fully depleted is despawned by the
                // server and torn down here via onDespawnEntity -> game.removeEntity()
                // (clientcallbacksspawn.js), which reaches this branch since the node
                // was the player's target. This used to only clearTarget() (a bare
                // `this.target = null`), but Player.harvestOn()'s (player.js) own
                // self-stop check is `if (self.target && !(self.target.type ===
                // NODE)) forceStop()` - it only stops harvesting when the target
                // switches to a *different, non-node* entity, never when the target
                // just goes away to null. So clearing the target here silently left
                // the harvest fsm/interval running forever: the player kept playing
                // the harvest animation (and the harvest bar kept showing, see
                // rendererdrawentities.js's showHarvestBar gate on
                // startHarvestTime > 0) even though the node they were harvesting no
                // longer existed. forceStop() (playerlocalmovement.js) calls
                // harvestOff() first thing and is already called unconditionally from
                // many unrelated places, so it's safe/idempotent here too - use it
                // instead of a bare clearTarget() so losing the target this way
                // actually stops harvesting (and any other target-driven action).
                this.player.forceStop();
                this.player.clearTarget();
                this.player.targetIndex = 0;
            }
            this.renderer.removeEntity(entity);
            this.updateCameraEntity(id, null);
            this.entities.delete(id);
        } else {
            log.info('Cannot remove entity. Unknown ID : ' + entity.id);
        }
    }

    addItem(item) {
        if (this.items) {
            this.items[item.id] = item;
            this.addEntity(item);
        } else {
            console.warn('TODO: Cannot add item. Unknown ID : ' + item.id);
        }
    }

    removeItem(item) {
        if (item) {
            this.removeFromItems(item);
            // FIX (dead code): removed `const id = item.id;` - computed but never read
            // (removeEntity() below is called with `item` directly, not `id`).
            this.removeEntity(item);
        } else {
            log.error('Cannot remove item. Unknown ID : ' + item.id);
        }
    }

    removeFromItems(item) {
        if (item) {
            delete this.items[item.id];
        }
    }

    initGrid() {
        this.camera.focusEntity = this.player;
        this.currentMap.reloadMaps(true);
    }

    // NOTE: no live callers anywhere in gameserver/shared/client - dead code.
    registerEntityPosition(entity) {
        // FIX: was dereferencing entity.gx/entity.gy *before* the `if (entity)`
        // null-check below, so that check could never actually prevent a crash
        // on a null/undefined entity - moved the check first.
        if (entity && entity instanceof Item) {
            const x = entity.gx,
                y = entity.gy;
            this.itemGrid[y][x][entity.id] = entity;
            this.items[entity.id] = entity;
        }
    }

    loadAudio() {
        this.audioManager = new AudioManager(this);
    }

    initMusicAreas() {}

    run(server, ps) {
        const self = this;

        this.player = app.user.createPlayer(ps);

        this.loadGameData();

        this.updater = new Updater(this);
        this.camera = this.renderer.camera;

        this.settingsHandler = new SettingsHandler(this);
        this.settingsHandler.apply();

        setTimeout(function () {
            self.resize(self.zoom);
        }, 2000); // Slight Delay For On-Screen Keybaord to minimize.

        this.gamepad = new GamePad(this);

        this.gameFrame = 0;
        this.pGameFrame = -1;
        this.gameInterval = setInterval(
            this.gametick.bind(this),
            G_UPDATE_INTERVAL
        );
    }

    // FIX (dead code): removed the never-called rAF-driven `render()` method and the
    // `runUpdateInRender` flag it alone relied on. gametick() (setInterval-driven) is the
    // only active loop and always calls updater.update() once per tick; the flag/branch
    // were vestigial from an abandoned rAF loop and, if that loop were ever re-enabled
    // without noticing gametick's unconditional call, would have caused update() to run
    // twice per frame on non-mobile/tablet devices.
    gametick() {
        const self = this;

        this.processLogic = true;

        this.tickTime = Date.now();
        this.currentTime = Utils.getTime();

        if (!this.started || this.isStopped) {
            this.stateChanged = true;
            return;
        }

        this.updateTime = this.currentTime;

        if (self.gamepad) this.gamepad.interval();

        this.updater.update();

        if (this.mapStatus >= 2) {
            this.updateCursorLogic();
        }

        // NOTE: requestAnimFrame's polyfill (utils.js) no longer falls back to a setTimeout
        // shim, so it can be undefined in environments with no native/prefixed
        // requestAnimationFrame - feature-check before using it rather than assuming it's
        // always callable (that assumption was the root cause of the original bug here).
        // When available, render on the browser's next vsync via requestAnimFrame (async,
        // decoupled from this fixed-interval tick - pauses while the tab is backgrounded).
        // Otherwise, fall back to rendering synchronously within the tick, same as before
        // requestAnimFrame was ever wired in here.
        if (typeof requestAnimFrame !== 'undefined')
            requestAnimFrame(this.renderer.renderFrame.bind(this.renderer));
        else {
            this.renderer.renderFrame();
        }

        this.processLogic = false;
    }

    start() {
        this.started = true;
        this.ready = true;
        this.hasNeverStarted = false;
        log.info('Game loop started.');
    }

    stop() {
        log.info('Game stopped.');
        this.isStopped = true;
    }

    loadGameData() {
        const self = this;
        self.loadAudio();

        self.initMusicAreas();

        self.initCursors();
        self.initAnimations();

        self.setCursor('hand');
    }

    removeObsoleteEntities() {
        const entities = game.entities;
        const p = game.player;
        // PERF: iterate the Map directly with for...of instead of the old
        // `for...in` over a plain object -- see the PERF comment on
        // `this.entities`'s declaration above.
        for (const entity of entities.values()) {
            // FIX: inverted condition skipped every truthy (real) entity and fell through to `entity.x` on the
            // rare null one, so obsolete entities were never actually collected for cleanup; should skip nulls.
            // the player's own character is never obsolete (whatever the camera thinks during a map change)
            if (!entity || entity === p) continue;
            // FIX: was culling anything >64px (4 tiles) from the player, but the camera's visible area is far
            // larger than that (screenX/screenY, i.e. the whole viewport in world pixels), so entities still
            // on screen were being removed. Use camera visibility (with the same 10-tile buffer margin used
            // for outEntities elsewhere) instead of a fixed, much-too-small radius.
            if (!game.camera.isVisible(entity, 64))
                this.obsoleteEntities.push(entity);
        }

        const nb = _.size(this.obsoleteEntities),
            self = this,
            delist = [];

        if (nb > 0) {
            // NOTE: this `entity` is a separate binding from the one in the
            // for...of loop above (which is block-scoped to that loop) --
            // was previously the same `var`/`let entity` declared once at
            // the top of the function and reused for both. Needs its own
            // declaration now that the first usage is block-scoped.
            let entity;
            for (let i = 0; i < self.removeObsoleteEntitiesChunk; ++i) {
                if (i === nb) break;
                entity = this.obsoleteEntities.shift();
                log.info('Removed Entity: ' + entity.id);
                delist.push(entity.id);
                self.removeEntity(entity);
            }
            if (delist.length > 0) self.client.sendWho(delist);
        }
    }
}

installGameCursor(Game.prototype);
installGameEntityQueries(Game.prototype);
installGameMovement(Game.prototype);
installGameCallbacks(Game.prototype);
installGameInteractionTarget(Game.prototype);
installGameInteractionCombat(Game.prototype);
installGameInteractionInput(Game.prototype);
installGameDialogue(Game.prototype);
installGameUI(Game.prototype);

// TODO - Overlapping Block Monsters is not working!!!.
