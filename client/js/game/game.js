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

import Detect from '../detect.js';
import InfoManager from '../renderer/infomanager.js';
import BubbleManager from '../renderer/bubble.js';
import Renderer from '../renderer/renderer.js';
import fetchJson from '../net/fetchjson.js';
import Animation from '../sprite/animation.js';
import Sprite from '../sprite/sprite.js';
import Sprites from '../sprite/sprites.js';
import AudioManager from '../audio.js';
import Updater from '../updater/updater.js';
import AppearanceDialog from '../dialog/appearance/appearancedialog.js';
import config from '../config.js';
import ChatHandler from '../chathandler/chathandler.js';
import QuestHandler from '../quest/questhandler.js';
import AchievementHandler from '../quest/achievementhandler.js';
import UserAlarm from '../app/hud/useralarm.js';
import EquipmentHandler from '../inventory/equipmenthandler.js';
import InventoryHandler from '../inventory/inventoryhandler.js';
import InventoryDialog from '../inventory/inventorydialog.js';
import ShortcutHandler from '../shortcut/shortcuthandler.js';
import BankHandler from '../dialog/bank/bankhandler.js';
import SocialHandler from '../social/socialhandler.js';
import LeaderboardHandler from '../social/leaderboardhandler.js';
import SettingsHandler from '../dialog/settingshandler.js';
import StoreHandler from '../dialog/storehandler.js';
import StatDialog from '../dialog/statdialog.js';
import SkillDialog from '../skill/skilldialog.js';
import ConfirmDialog from '../dialog/confirmdialog.js';
import NotifyDialog from '../dialog/notifydialog.js';
import StoreDialog from '../dialog/store/storedialog.js';
import AuctionDialog from '../dialog/auction/auctiondialog.js';
import CraftDialog from '../dialog/craft/craftdialog.js';
import BankDialog from '../dialog/bank/bankdialog.js';
import GamePad from '../gamepad/gamepad.js';

// Game's methods are spread over several files; each install* call below adds one file's methods to
// Game.prototype.
import { installGameCursor } from './gamecursor.js';
import { installGameEntityQueries } from './gameentityqueries.js';
import { installGameMovement } from './gamemovement.js';
import { installGameCallbacks } from './gamecallbacks.js';
import { installGameInteractionTarget } from './gameinteractiontarget.js';
import { installGameInteractionCombat } from './gameinteractioncombat.js';
import { installGameInteractionInput } from './gameinteractioninput.js';
import { installGameDialogue } from './gamedialogue.js';
import { installGameUI } from './gameui.js';
import { app, game } from '../context.js';
import Utils from '../utils.js';
import Container from '../renderer/container.js';
import log from '../log.js';

let sprites;

// shared/maps/maplist.json (written by tools/maps/generator/split.py, read by the gameserver too),
// loaded once before the game starts. null if it can't be loaded.
let mapListJson = null;
try {
    mapListJson = await fetchJson('./shared/maps/maplist.json');
} catch (err) {
    console.error('Could not load maps/maplist.json: ' + err);
}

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

        this.playerId = null; // our player's entity id
        this.client = null;
        this.renderer = null;
        this.camera = null;
        this.updater = null;
        this.pathfinder = null;
        this.chatinput = null;
        this.bubbleManager = null;
        this.audioManager = null;

        // Game state
        // Every known entity, keyed by numeric id.
        this.entities = new Map();
        this.npc = {};
        // Quest NPCs (by npcQuestId) the player has to go back to: one of
        // their quests with a reward completed and the reward not collected
        // yet. Cleared when the NPC hands it over (QUESTS_REWARD speech,
        // onSpeech). Drawn as guide arrows by the renderer (drawGuideArrows).
        this.questReturn = {};
        // NPCs (by npcQuestId) on this map with no more quests for the
        // player (server WC_NOTIFY "NPC_NO_QUESTS"): no plain guide arrows.
        this.npcNoQuests = {};
        // Where the player stands with the main story (quest/story.js), or null.
        this.story = null;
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
        const list = mapListJson;
        if (list && list.maps && typeof list.maps === 'object') this.mapList.maps = flattenMapList(list.maps);
        if (list && Array.isArray(list.warps)) this.mapList.warps = list.warps;
        if (list && list.areas && typeof list.areas === 'object') this.mapList.areas = list.areas;

        this.gameTime = 0;

        this.previousDelta = 0;

        this.spritesReady = false;

        // Diagnostic only: move packets dropped because the entity hadn't spawned here yet, by
        // entity id. spawnEntity() (clientcallbacksspawn.js) reports them.
        this.unknownEntityDrops = {};
        this.removeObsoleteEntitiesChunk = 32;

        this.inventoryMode = 0;

        this.spriteJSON = new Sprites();

        this.jqDialogueWindow = $('#npcDialog');
        this.jqNpcText = $('#npcText');
        this.jqNpcName = $('#npcName');

        // Used by gamecallbacks.js.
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

    setup(input) {
        this.bubbleManager = new BubbleManager();
        this.renderer = new Renderer(this);
        this.tilesize = this.renderer.tilesize;

        this.camera = this.renderer.camera;

        this.bankHandler = new BankHandler(this);
        this.setChatInput(input);

        this.storeDialog = new StoreDialog();
        this.dialogs.push(this.storeDialog);
        this.craftDialog = new CraftDialog();
        this.dialogs.push(this.craftDialog);

        this.bankDialog = new BankDialog(this);
        this.dialogs.push(this.bankDialog);
        this.auctionDialog = new AuctionDialog();
        this.dialogs.push(this.auctionDialog);
        this.appearanceDialog = new AppearanceDialog();
        this.dialogs.push(this.appearanceDialog);
        this.confirmDialog = new ConfirmDialog();
        this.notifyDialog = new NotifyDialog();

        this.inventoryDialog = new InventoryDialog();
        this.inventoryHandler = new InventoryHandler(this.inventoryDialog);
        this.equipmentHandler = new EquipmentHandler(this);

        this.inventory = this.inventoryHandler;
        this.equipment = this.equipmentHandler;
        this.shortcuts = new ShortcutHandler();
    }

    setChatInput(element) {
        this.chatinput = element;
    }

    initPlayer(died = false) {
        this.app.targetFrame.listen(this);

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
        this.entities.set(entity.id, entity);
        this.updateCameraEntity(entity.id, entity);
    }

    removeEntity(entity) {
        if (this.npc[entity.id]) delete this.npc[entity.id];

        if (this.entities.has(entity.id)) {
            const id = entity.id;
            if (this.player.target === entity) {
                // forceStop() and not just clearTarget(): a used-up harvest node is despawned while
                // it's the target, and harvestOn() only stops by itself when the target changes to
                // something else, so the harvest animation and bar would go on.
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
            log.error('Cannot add item. Unknown ID : ' + item.id);
        }
    }

    removeItem(item) {
        if (item) {
            this.removeFromItems(item);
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

        this.gametick = this.gametick.bind(this);
        requestAnimationFrame(this.gametick);
    }

    // One frame: update the game, then draw it. Runs on requestAnimationFrame, so it
    // follows the display's refresh rate and pauses in background tabs. Movement
    // (transition.js) keeps its own fixed timestep, so the frame rate doesn't change
    // movement speed.
    gametick() {
        requestAnimationFrame(this.gametick);

        this.currentTime = Utils.getTime();
        if (!this.started || this.isStopped) return;

        if (this.gamepad) this.gamepad.interval();

        this.updater.update();

        if (this.mapStatus >= 2) {
            this.updateCursorLogic();
        }

        this.renderer.renderFrame();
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
        // Picked afresh each time: those over the limit below may be back on
        // screen, or on another map, by the next time.
        const obsolete = [];
        for (const entity of entities.values()) {
            // The player's own character is never obsolete (whatever the camera thinks during a map
            // change).
            if (!entity || entity === p) continue;
            if (!game.camera.isVisible(entity, 64))
                obsolete.push(entity);
        }

        const delist = [];
        for (const entity of obsolete.slice(0, this.removeObsoleteEntitiesChunk)) {
            log.info('Removed Entity: ' + entity.id);
            delist.push(entity.id);
            this.removeFromItems(entity); // if it's one
            this.removeEntity(entity);
        }
        if (delist.length > 0) this.client.sendWho(delist);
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
