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

// Telling phones, tablets and computers apart (js/detect.js), and how large each draws the game.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/browser.js';

await import('../../js/home.js');
const { setGame } = await import('../../js/context.js');
const { default: config } = await import('../../js/config.js');
const { default: Detect } = await import('../../js/detect.js');
const { installRendererScaling } = await import('../../js/renderer/rendererscaling.js');

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
const DEVICES = [
    // what, user agent, touch points, screen, [phone, tablet], [windows' zoom, map's zoom]
    ['a PC', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0', 10, [1920, 1080], [false, false], [1.25, 0.8]],
    ['a Mac', MAC, 0, [1920, 1080], [false, false], [1.25, 0.8]],
    ['an iPad', MAC, 5, [1032, 1376], [false, true], [1, 0.9]],
    ['an old iPad', 'Mozilla/5.0 (iPad; CPU OS 12_5) Version/12.1 Mobile/15E148 Safari', 5, [768, 1024], [false, true], [1, 0.9]],
    ['a large Android tablet', 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Safari', 10, [1848, 1200], [false, true], [1, 0.9]],
    ['an Android phone', 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari', 5, [412, 915], [true, false], [0.75, 1.2]],
    ['a phone on its side', 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari', 5, [915, 412], [true, false], [0.75, 1.2]],
    ['an iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile/15E148 Safari', 5, [393, 852], [true, false], [0.75, 1.2]]
];

for (const [what, userAgent, maxTouchPoints, [width, height], [phone, tablet], zooms] of DEVICES) {
    test(what, () => {
        globalThis.navigator = { userAgent, maxTouchPoints };
        globalThis.screen = { width, height };
        Object.assign(globalThis, { innerWidth: width, innerHeight: height });
        assert.deepEqual([Detect.isMobile(), Detect.isTablet()], [phone, tablet]);
        setGame({ isMobile: Detect.isMobile(), isTablet: Detect.isTablet() });
        const renderer = {};
        installRendererScaling(renderer);
        assert.deepEqual([renderer.getGuiZoom(), renderer.getGameZoom()], zooms);
    });
}

test('only Android is sent to Google Play for an update', () => {
    config.build = { 'updatepage-android': 'play' };
    const pages = DEVICES.map(([, userAgent]) => {
        globalThis.navigator = { userAgent };
        return config.updatePage();
    });
    assert.deepEqual(pages, ['', '', '', '', 'play', 'play', 'play', '']);
});
