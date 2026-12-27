// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
//
// SECURITY: a service packet (shop, bank, craft, enchant, repair, auction, looks)
// is only honoured if the player is standing next to an NPC with that title
// (npcs.json "name") on their map: the same Entity.isNextTooEntity() test (within
// one tile) the clients use before they open these windows.

import NpcData from '../data/npcdata.js';

// The NPCs a player talks to for their window, not for quests.
const SERVICE_TITLES = [
    'Beginner shop', 'Bank', 'Craft', 'Enchant', 'Repair', 'Auction', 'Looks'
];

function npcTitle(npc) {
    const data = NpcData.Kinds[npc.kind];
    return data ? data.name || data.uid : null;
}

export function isServiceNpc(npc) {
    return SERVICE_TITLES.includes(npcTitle(npc));
}

export function isNearServiceNpc(player, ...titles) {
    const entities = player && player.map && player.map.entities;
    if (!entities) return false;
    for (const group of [entities.npcs, entities.npcplayers]) {
        if (!group) continue;
        for (const npc of group.values()) {
            if (!titles.includes(npcTitle(npc))) continue;
            if (player.isNextTooEntity(npc)) return true;
        }
    }
    return false;
}

export default isNearServiceNpc;
