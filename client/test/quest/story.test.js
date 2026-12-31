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

// The main story in the client (quest/story.js): what the quest log and alerts
// say, and where its green guide arrow points.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/browser.js';

await import('../../js/home.js');
const context = await import('../../js/context.js');
const { setGame } = context;
const { default: ClientCallbacks } = await import('../../js/clientcallback/clientcallbacks.js');
const { default: Story, StoryMode } = await import('../../js/quest/story.js');
const { default: Quest } = await import('../../js/quest/quest.js');
const { installRendererDrawHud } = await import('../../js/renderer/rendererdrawhud.js');
const { installGameEntityQueries } = await import('../../js/game/gameentityqueries.js');
const { default: Container } = await import('../../js/renderer/container.js');
const { default: Types } = await import('../../shared/js/gametypes.js');
const { unpack } = await import('../../shared/js/packets.js');

const { WC_STORY } = Types.Messages;
const HALIUS = 1000071;
const state = (parts = {}) => {
    const s = { mode: StoryMode.FIND, done: 1, id: HALIUS, key: '100:71', name: 'Halius', level: 0, exits: [], town: 0, ...parts };
    return [s.mode, 1, 10, 'missing', s.done, 17, s.id, s.key, s.name, s.level, s.exits, s.town];
};

test('the quest log says where the story goes next', () => {
    const story = (parts) => new Story(unpack(WC_STORY, [1, ...state(parts)]));
    assert.equal(story().title(), 'Chapter 1: Missing Things');
    assert.equal(story().progress(), '1 of 17');
    assert.match(story().description(), /^Next: find Halius /);
    assert.equal(story().arrowLabel(), 'Halius');
    assert.match(story({ level: 13 }).description(), /^Reach level 13, then find Halius /);
    assert.equal(story({ level: 13 }).arrowLabel(), 'Halius (Lv 13)');
    assert.match(story({ mode: StoryMode.HELP }).description(), /Halius asked/);
    assert.match(story({ mode: StoryMode.RETURN }).description(), /talk to Halius/);
    assert.match(story({ town: 1 }).description(), /MENU >> TOWN/);
    const done = story({ mode: StoryMode.ALL_DONE, id: 0, key: '', name: '' });
    for (const text of [done.title(), done.description()]) assert.ok(text && !/[{}]|undefined/.test(text));
});

test('an alert for the next step, for reaching its level and for a finished chapter', () => {
    const alerts = [];
    setGame({
        story: null,
        questhandler: { storyChanged() {} },
        userAlarm: { alert: (title, text) => alerts.push([title, text]), remove() {} }
    });
    const callbacks = Object.create(ClientCallbacks.prototype);
    callbacks.onStory(unpack(WC_STORY, [1, ...state()]));
    assert.deepEqual(alerts, []); // just logged in
    callbacks.onStory(unpack(WC_STORY, [1, ...state({ mode: StoryMode.HELP })]));
    assert.deepEqual(alerts, []);
    callbacks.onStory(unpack(WC_STORY, [1, ...state({ id: 1000074, key: '100:74', name: 'Eldius', level: 2 })]));
    callbacks.onStory(unpack(WC_STORY, [1, ...state({ id: 1000074, key: '100:74', name: 'Eldius' })]));
    callbacks.onStory(unpack(WC_STORY, [2, 1, 'missing', 500]));
    assert.equal(alerts.length, 3);
    assert.match(alerts[0][1], /^Reach level 2, then find Eldius/);
    assert.match(alerts[1][1], /^Next: find Eldius/);
    assert.equal(alerts[2][1], 'Chapter 1: Missing Things (+500 gold)');
});

test('the sign-off follows the thank-you in the same dialogue', () => {
    const quest = new Quest([1010000007102, 2, HALIUS, 5, 2, 0, 0, 2, 5, 0, 4, 43, 5, {
        desc: ['QUESTS', '1010000007102', 3], next: ['NO_MORE_QUESTS', '100', '71'], story: 1
    }]);
    assert.equal(quest.story, true);
    assert.match(quest.desc.at(-2)[1] + quest.desc.at(-3)[1], /Eldius/);
});

// Draws the guide arrows for a 1000x600 screen centred on the player.
function draw(story, npcs, { noQuests = {}, area = null } = {}) {
    const drawn = [];
    const proto = {};
    installRendererDrawHud(proto);
    const queries = {};
    installGameEntityQueries(queries);
    const player = { x: 5000, y: 5000, quests: {} };
    setGame(Object.assign(Object.create(queries), {
        player, story: story && new Story(unpack(WC_STORY, [1, ...story])), questReturn: {}, npcNoQuests: noQuests, entities: new Map(),
        npc: Object.fromEntries(npcs.map((n, i) => [i, { id: i, ...n }])),
        currentMap: { currentCameraArea: area }
    }));
    Object.assign(Object.create(proto), {
        pxSprite: {}, gameScale: 1, tilesize: 16, renderer: { screen: { width: 1000, height: 600 } },
        camera: { x: 4500, y: 4700 },
        drawEdgeArrow: (gfx, n, x, y, W, H, color, a, pulse, now, scale, label) =>
            drawn.push(['arrow', color.toString(16), label || n.name, x, y]),
        drawGuideMarker: (gfx, e, x, y, color) => drawn.push(['marker', color.toString(16), x, y])
    }).drawGuideArrows();
    return drawn;
}
const npc = (name, npcQuestId, x, y) => ({ name, npcQuestId, x, y });
const GREEN = '4dff6a', CYAN = 'ffff', GOLD = 'ffd23f';

test('the story has its own green arrow, whatever is nearer', () => {
    Container.HUD.scale = { x: 1, y: 1 };
    const near = [1, 2, 3, 4, 5].map((i) => npc('Side' + i, i, 5000 + 600 + i, 5000));
    const halius = npc('Halius', HALIUS, 9000, 5000);
    let drawn = draw(state({ level: 3 }), [...near, halius]);
    assert.deepEqual(drawn.map((d) => d[1]).sort(), [GREEN, CYAN, CYAN, CYAN, CYAN].sort());
    assert.deepEqual(drawn.find((d) => d[1] === GREEN), ['arrow', GREEN, 'Halius (Lv 3)', 4500, 300]);
    assert.equal(context.game.getNpcGuideState(halius), 'story');
    assert.equal(context.game.getNpcGuideState(near[0]), 'available');

    // On screen: a green marker. Back for its sign-off: gold, as for a reward.
    drawn = draw(state(), [npc('Halius', HALIUS, 5100, 5000)]);
    assert.deepEqual(drawn, [['marker', GREEN, 600, 300]]);
    drawn = draw(state({ mode: StoryMode.RETURN }), [halius], { noQuests: { [HALIUS]: true } });
    assert.deepEqual(drawn, [['arrow', GOLD, 'Halius', 4500, 300]]);

    // On another map: the nearest exit in this room.
    const exits = [[5100, 4000], [5000, 9000], [100, 100]];
    drawn = draw(state({ exits }), []);
    assert.deepEqual(drawn, [['arrow', GREEN, 'Halius', 600, -700]]);
    drawn = draw(state({ exits }), [], { area: { contains: ({ y }) => y === 9000 } });
    assert.deepEqual(drawn, [['arrow', GREEN, 'Halius', 500, 4300]]);
    assert.deepEqual(draw(state({ exits, mode: StoryMode.HELP }), []), []);
    assert.deepEqual(draw(null, []), []);
});

test('the client and the gameserver agree on the message', () => {
    assert.equal(Types.Messages.WC_STORY, 344);
});
