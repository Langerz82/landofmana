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

// Constants used all over the server, and the few settings read so often that
// they are live bindings here (G_DEBUG, G_MAX_LATENCY).
export const G_LATENCY = 75;
export const G_ROUNDTRIP = G_LATENCY * 2;

export const G_TILESIZE = 16;

export const G_FRAME_INTERVALS = 2;
export const G_FRAME_INTERVAL_EXACT = 1000 / 60;
export const G_FRAME_INTERVAL = ~~G_FRAME_INTERVAL_EXACT;
export const G_UPDATE_INTERVAL = ~~(G_FRAME_INTERVAL * G_FRAME_INTERVALS);
export const G_INTERVAL = G_UPDATE_INTERVAL * G_FRAME_INTERVALS;

// Fixed simulation frame rate for entity movement (transition.js), and the
// length of one frame in ms. Must match client/js/constants.js.
export const MOVE_FPS = 60;
export const MOVE_FRAME_MS = 1000 / MOVE_FPS;

// Global movement speed multiplier for every moving entity (players, mobs,
// NPCs).
export const MOVE_SPEED_SCALE = 0.75;

// Never simulate more than this much missed movement time in one
// Transition.step() (e.g. after a tab was backgrounded for minutes) -- avoids
// teleport-length bursts.
export const MAX_CATCHUP_MS = 1000;

// Float tolerance for Transition's fixed-frame / pixel-progress comparisons.
export const EPSILON = 1e-9;

// PERF: spatial-hash cell size (in tiles) used by map/mapentities.js's spatial
// grid (getSpatialEntities/addSpatial/removeSpatial), which backs every
// proximity query in the game -- sendNeighbours()/processWho() (r=64, the most
// frequent: on essentially every move/attack/chat/spawn/despawn/harvest/block
// broadcast), MobAI.Roaming() (r=32, once/sec/player), MobAI.checkAggro() (r=4,
// once/sec/mob, and a populated map can have hundreds), and checkChase()'s
// overlap check (r=1).
//
// Benchmarked with the real mob layout of map1 (~875 mobs) and the query mix
// above, for cell sizes 8-48, maps of 1024/2048/4096 tiles and 20/60/120
// players. Smaller cells make every query visit dozens of mostly empty buckets;
// larger ones drag in 2-3x more candidates than match. 24 was fastest overall,
// and more so with more players.
export const G_SPATIAL_SIZE = 24;

export const G_SCREEN_WIDTH = 34;
export const G_SCREEN_HEIGHT = 18;

// A player's attack rate: one attack per ATTACK_INTERVAL ms, the same 1000ms
// cooldown the clients use. An attack that arrives early is held until it's
// due (packets/combathandler.js handleAttack).
export const ATTACK_INTERVAL = 1000;

export const PLAYER_SAVE_INTERVAL = 1800000;

// STUCK is never set. mobai.js's checkReturn() accepts it, for a state visibly
// different from chasing (e.g. for its own animation in the clients); a mob
// that can't reach its target stays CHASING and is sent home from there.
export const mobState = {
    IDLE: 1,
    ROAMING: 2,
    AGGRO: 3,
    CHASING: 4,
    ATTACKING: 5,
    RETURNING: 6,
    STUCK: 7
};

// PERF: master switch for verbose per-tick/per-packet debug logging:
// config.json's "debug", set at startup (app/bootstrap.js). Those lines would
// run on every incoming packet, every combat hit and every pathfind, and
// building the text costs CPU whether or not anyone reads it.
//
// A live binding: importers always see the current value, but only this module
// can change it, through setG_DEBUG().
export let G_DEBUG = false;

export function setG_DEBUG(value) {
    G_DEBUG = value;
}

// How many ms early or late a player's movement packet may be before
// packets/movevalidator.js rejects it as too fast. Set from config.json's
// "max_latency" at startup (a live binding, as G_DEBUG above).
export let G_MAX_LATENCY = 100;

export function setG_MAX_LATENCY(ms) {
    G_MAX_LATENCY = ms;
}

// Constant movement delay (ms), matching the client's G_MOVE_DELAY
// (client/js/constants.js): the client sends a move packet straight away and
// starts walking G_MOVE_DELAY later. A move packet that reaches the server
// sooner than that (by its client world-time stamp) is held until the same
// point, at most G_MOVE_DELAY, so both sides start the move together
// (packets/movementhandler.js's defer()).
export const G_MOVE_DELAY = 100;

// Makes an npcQuestId unique for every NPC (entity/npcstatic.js,
// entity/npcmove.js): `npcQuestId = questMapIndex * G_NPC_QUEST_ID_MAP_OFFSET +
// entity.id`, where questMapIndex is the map's base index (100 for every part
// of split map1; entity/entity.js) and entity.id is unique in the map's whole
// entity.json (map/mapentitystore.js), so it is the same however the map is
// split.
//
// It is also the same on every start: map indexes are given in list order
// before any map has loaded, and entity ids count up within one map, whose
// entities are always created in the same order.
export const G_NPC_QUEST_ID_MAP_OFFSET = 1000000;

// Highest fixed entity id an entity.json record can have (map/
// mapentitystore.js); also sets the entity id's width in quest ids
// (questid.js). Below G_NPC_QUEST_ID_MAP_OFFSET, the per-map span of
// npcQuestId (map index * offset + entity id).
export const MAX_FIXED_ID = 999999;

// Time (ms) each line of NPC dialogue / quest speech stays on screen before
// the client advances to the next one; also used by the server to time quest
// activation at the end of an offer dialogue (EntityQuests.offerQuest()).
// Only sent to the client when it differs from the protocol default
// (Types.DIALOGUE_DELAY_DEFAULT = 5000, shared/js/gametypes.js), so at 5000
// no delay goes over the wire at all.
export const G_DIALOGUE_DELAY = 5000;
