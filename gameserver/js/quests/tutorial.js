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

// Tutorial tips: the welcome for a new character, and tips tied to authored
// quests.
//
// A quest in shared/data/quests.json can carry a "tutorial" block naming the
// lang.json keys of the tips to show at each step of the quest:
//
//   "tutorial": {
//       "start":  ["TUTORIAL_GUIDE_ATTACK", ...],  // quest accepted
//       "ready":  ["TUTORIAL_GUIDE_RETURN"],       // objective done, go back
//       "reward": ["TUTORIAL_GUIDE_POTION", ...]   // reward handed over
//   }
//
// Each character gets each tip once, ever, however many quests name it: the
// ones seen are saved with them (player.tips, playerpersistence.js).
//
// A tip goes to the client as WC_NOTIFY group "TUTORIAL" with the lang key (the
// clients look the text up and show it in the alert box and as a yellow
// [TUTORIAL] chat line), and which kind it is (PART). Several tips for one step
// are spread out a few seconds apart so they can be read one by one rather than
// arriving as a wall of text. A new step takes the place of the one before:
// those of its tips still to come aren't sent, and stay unseen.

import Messages from '../net/message.js';
import { Data as QuestData } from '../data/questdata.js';

// ms between two tips of the same step.
const TIP_GAP = 4000;

// The welcome, for a character with no XP yet: where to find the beginner NPC
// (data/maps/map1/entity.json; the clients know her by name too), whose quests
// teach the rest.
const GUIDE_NAME = 'Guide Aria';
const WELCOME_TIPS = ['TUTORIAL_WELCOME', 'TUTORIAL_1', 'TUTORIAL_TALK'];
const WELCOME_DELAY = 3000;
const WELCOME_GAP = 6000;

// What the clients do with a tip besides showing it.
const PART = {
    WELCOME: 'WELCOME', // taken away when the player talks to the beginner NPC
    STEP: 'STEP', // the first of a quest step: the last step's still waiting go
    MORE: 'MORE' // the rest of a quest step
};

function tipsFor(questId, step) {
    const def = QuestData[questId];
    const raw = def && def.data && def.data.raw;
    const tut = raw && raw.tutorial;
    const keys = tut && tut[step];
    return Array.isArray(keys) ? keys : [];
}

// Sends one tutorial tip now, if the player is still in the world to see it and
// hasn't seen it before. `part`: see PART; none for a tip on its own.
export function sendTip(player, key, part) {
    if (!player || !player.map || !player.map.entities) return;
    if (player.connection.isClosed || player.tips.seen.has(key)) return;
    player.tips.seen.add(key);
    player.sendPlayer(new Messages.Notify('TUTORIAL', key, part ? [part] : []));
}

function sendTipIn(player, ms, key, part) {
    player.tips.timers.push(setTimeout(() => sendTip(player, key, part), ms));
}

// No more of the tips still to come (a new step, or the player is leaving).
export function stop(player) {
    player.tips.timers.forEach(clearTimeout);
    player.tips.timers = [];
}

const unseen = (player, keys) => keys.filter((key) => !player.tips.seen.has(key));

// Sends the tips of `step` ("start", "ready" or "reward") of `quest`, if it
// has any.
export function questStep(player, quest, step) {
    if (!quest) return;
    const keys = tipsFor(quest.id, step);
    if (keys.length === 0) return;
    stop(player);
    unseen(player, keys).forEach((key, i) => {
        if (i === 0) sendTip(player, key, PART.STEP);
        else sendTipIn(player, i * TIP_GAP, key, PART.MORE);
    });
}

// The player has arrived on a map: the first time, a new character is welcomed.
export function welcome(player) {
    if (player.tips.welcomed) return;
    player.tips.welcomed = true;
    if (player.stats.exp.base > 0) return;
    unseen(player, WELCOME_TIPS).forEach((key, i) =>
        sendTipIn(player, WELCOME_DELAY + i * WELCOME_GAP, key, PART.WELCOME)
    );
}

// The player talks to `npc`. Once that's the beginner NPC, the welcome is done:
// it only tells them to go and find her.
export function talkedTo(player, npc) {
    if (npc.name !== GUIDE_NAME) return;
    for (const key of WELCOME_TIPS) player.tips.seen.add(key);
}

export default { sendTip, questStep, welcome, talkedTo, stop };
