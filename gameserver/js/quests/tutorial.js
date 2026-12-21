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

// Tutorial tips in the chat window, tied to authored quests.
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
// Each tip goes to the client as WC_NOTIFY group "TUTORIAL" with the lang key
// (the clients look the text up and show it as a yellow [TUTORIAL] chat
// line). Several tips for one step are spread out a few seconds apart so they
// can be read one by one rather than arriving as a wall of text.

import Messages from '../net/message.js';
import { Data as QuestData } from '../data/questdata.js';

// ms between two tips of the same step.
const TIP_GAP = 4000;

function tipsFor(questId, step) {
    const def = QuestData[questId];
    const raw = def && def.data && def.data.raw;
    const tut = raw && raw.tutorial;
    const keys = tut && tut[step];
    return Array.isArray(keys) ? keys : [];
}

// Sends one tutorial tip now, if the player is still in the world.
export function sendTip(player, key) {
    if (!player || !player.map || !player.map.entities) return;
    player.sendPlayer(new Messages.Notify('TUTORIAL', key));
}

// Sends the tips of `step` ("start", "ready" or "reward") of `quest`, if it
// has any.
export function questStep(player, quest, step) {
    if (!quest) return;
    const keys = tipsFor(quest.id, step);
    keys.forEach(function (key, i) {
        if (i === 0) sendTip(player, key);
        else setTimeout(() => sendTip(player, key), i * TIP_GAP);
    });
}

export default { sendTip, questStep };
