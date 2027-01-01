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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cssFiles, releasePage, stylesheets, versioned } from '../../build.js';

const debugHtml = readFileSync(new URL('../../debug.html', import.meta.url), 'utf8');

const page = (css, js) =>
    '<!DOCTYPE html>\n<head>\n    <!-- build:css css/min.css -->\n' + css + '    <!-- endbuild -->\n</head>\n' + js;
const JS = '<!-- build:js js/compress.js -->\n<script type="module" src="js/home.js"></script>\n<!-- endbuild -->\n';

test('index.html gets the built files in place of debug.html\'s own', () => {
    const debug = page('    <link rel="stylesheet" href="css/a.css">\n', JS);
    const html = releasePage(debug);
    assert.equal(releasePage(debug.replace('<head>', '<!-- edit\nme -->\n<head>')), html, 'without its own notice');
    assert.match(html, /^<!DOCTYPE html>\n<!-- Generated from debug\.html/);
    assert.match(html, /\n {4}<link rel="stylesheet" href="css\/min\.css" type="text\/css">\n<\/head>/);
    assert.match(html, /\n<script type="module" src="js\/compress\.js"><\/script>\n/);
    assert.doesNotMatch(html, /a\.css|home\.js|build:|endbuild/);
});

test('the built files are linked with a version that changes when they do', () => {
    const debug = page('    <link rel="stylesheet" href="css/a.css">\n', JS);
    const link = (css, js) => releasePage(debug, { built: { 'css/min.css': css, 'js/compress.js': js } });
    assert.match(link('a', 'b'), /href="css\/min\.css\?v=[0-9a-f]{10}"/);
    assert.match(link('a', 'b'), /src="js\/compress\.js\?v=[0-9a-f]{10}"/);
    assert.equal(link('a', 'b'), link('a', 'b'));
    assert.notEqual(link('a', 'b'), link('a', 'c'));
    assert.equal(versioned('x', 'a\r\nb'), versioned('x', 'a\nb'), 'whichever line ends it has');
});

test('index.html may only connect to 127.0.0.1 when its own server is there', () => {
    const policy = (html) => html.match(/connect-src[^;]*;/)[0];
    assert.match(policy(debugHtml), /127\.0\.0\.1/);
    assert.doesNotMatch(policy(releasePage(debugHtml)), /127\.0\.0\.1/);
    assert.match(policy(releasePage(debugHtml)), /'self' https:/);
    assert.equal(policy(releasePage(debugHtml, { localServer: true })), policy(debugHtml));
});

test('the page runs its own code after every library', () => {
    const html = debugHtml.replace(/<!--[\s\S]*?-->/g, '');
    const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="[^>]*>/g)].map((m) => m[0]);
    assert.match(scripts.pop(), /type="module" src="js\/home\.js"/);
    for (const script of scripts) assert.match(script, /^<script defer /);
});

test('the page has no inline scripts, which its policy refuses', () => {
    for (const html of [debugHtml, releasePage(debugHtml)]) {
        assert.doesNotMatch(html.match(/script-src[^;]*;/)[0], /unsafe-inline/);
        const shown = html.replace(/<!--[\s\S]*?-->/g, '');
        for (const [tag] of shown.matchAll(/<script\b[^>]*>/g)) assert.match(tag, / src="/);
        assert.doesNotMatch(shown, /<[^>]*\son[a-z]+\s*=|javascript:/i);
    }
});

test('every <label> is for a field that exists', () => {
    const ids = new Set([...debugHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    for (const [, id] of debugHtml.matchAll(/<label\b[^>]*\bfor="([^"]+)"/g)) assert.ok(ids.has(id), id);
});

test('a page without both blocks is refused', () => {
    assert.throws(() => releasePage(page('', '')), /build:js/);
    assert.throws(() => releasePage(JS), /build:css/);
});

test('a stylesheet debug.html forgets to link is reported', () => {
    const html = page('<link href="css/b.css"><link href="css/a.css">', JS);
    assert.deepEqual(stylesheets(html, ['css/a.css', 'css/b.css']), ['css/b.css', 'css/a.css']);
    assert.throws(() => stylesheets(html, ['css/a.css', 'css/new.css']), /css\/new\.css/);
});

test('debug.html can be built, and links every stylesheet', () => {
    const html = releasePage(debugHtml);
    assert.ok(html.includes('src="js/compress.js"') && html.includes('href="css/min.css"'));
    assert.ok(!html.includes('js/home.js'));
    stylesheets(debugHtml, cssFiles());
});
