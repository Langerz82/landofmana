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

// What the player sees of the server's messages: every situation in
// shared/test/servermessages.json, which the Godot client is checked with too
// (see gameserver/test/net/servermessages.test.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: Character } = await import('../../js/entity/character/character.js');
const { default: ChatHandler } = await import('../../js/chathandler/chathandler.js');
const { default: AchievementHandler } = await import('../../js/quest/achievementhandler.js');
const { default: GameClient } = await import('../../js/gameclient/gameclient.js');
const { default: GAME_MESSAGES } = await import('../../js/gameclient/gamemessages.js');

const SITUATIONS = JSON.parse(readFileSync(new URL('../../shared/test/servermessages.json', import.meta.url), 'utf8'));

function character(id, name, { dead, ...stats }) {
    return Object.assign(Object.create(Character.prototype), {
        id, name, x: 0, y: 0, stats, isDead: dead, isDying: false, deaths: 0,
        die() {
            this.isDying = true;
            this.deaths++;
        }
    });
}

for (const { name, bob: before, messages, expect } of SITUATIONS) {
    test('Bob ' + name, () => {
        const viewer = character(1, 'Viewer', before);
        const bob = character(2, 'Bob', before);
        const seen = { texts: [], chat: [], completed: 0 };
        const game = {
            player: Object.assign(viewer, { achievements: [] }),
            getEntityById: (id) => [viewer, bob].find((e) => e.id === id),
            infoManager: { addDamageInfo: (text) => void seen.texts.push(String(text)) },
            camera: { isVisible: () => false },
            audioManager: { playSound() {} },
            userAlarm: { alert: (title) => void (seen.completed += title === 'Achievement Completed') },
            achievementHandler: new AchievementHandler()
        };
        setGame(game);
        game.chathandler = new ChatHandler(game);
        game.chathandler.addLine = (text) => void seen.chat.push(text);

        const client = new GameClient();
        for (const [type, ...data] of messages) GAME_MESSAGES.get(type)(client, data);
        const { hp, hpMax, ep, epMax } = bob.stats;
        assert.deepEqual({ bob: [hp, hpMax, ep, epMax], died: bob.deaths, ...seen }, expect);
    });
}
