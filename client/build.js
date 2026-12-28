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

// npm run build: makes everything index.html, the released page, needs.
//
//   index.html      from debug.html, the page to edit
//   js/compress.js  from js/home.js and everything it imports
//   css/min.css     from the stylesheets debug.html links, in that order
//
// All three are generated: don't edit them by hand. debug.html itself runs the
// unbuilt code, so it needs no build. Its "build:" comments mark what
// index.html gets one built file in place of. index.html links the built files
// with a "?v=" that changes when they do, so players get new ones straight away.
//
// npm run build -- --check only reports whether they're up to date.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const read = (path) => readFileSync(file(path), 'utf8');

const BLOCK = /<!-- build:(css|js) (\S+) -->([\s\S]*?)<!-- endbuild -->/g;
const NOTICE = '<!-- Generated from debug.html by "npm run build": edit that file, not this one. -->';
const LOCAL_SERVERS = ' http://127.0.0.1:* ws://127.0.0.1:*'; // in debug.html's connect-src
const TAGS = {
    css: (path) => '<link rel="stylesheet" href="' + path + '" type="text/css">',
    js: (path) => '<script type="module" src="' + path + '"></script>'
};

// "css/min.css?v=1a2b3c4d5e": a file's address, which changes whenever the file
// does, so that browsers don't go on using an old copy of it. Line ends don't
// count: they depend on where it was built.
export function versioned(path, text) {
    const hash = createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex');
    return path + '?v=' + hash.slice(0, 10);
}

// index.html's text, from debug.html's. `built` has the built files' contents
// by path, and `localServer` is whether it's for a server on 127.0.0.1, which
// the page otherwise isn't allowed to connect to.
export function releasePage(html, { built = {}, localServer = false } = {}) {
    const kinds = [...html.matchAll(BLOCK)].map((m) => m[1]).sort();
    if (kinds.join() !== 'css,js')
        throw new Error('debug.html needs one "build:css" and one "build:js" block, found: ' + (kinds.join() || 'none'));
    if (!localServer) html = html.replace(LOCAL_SERVERS, '');
    return html
        .replace(BLOCK, (block, kind, path) => TAGS[kind](path in built ? versioned(path, built[path]) : path))
        // debug.html's own notice at the top, swapped for this one
        .replace(/^(<!DOCTYPE html>)(\s*<!--[\s\S]*?-->)?/i, (m, doctype) => doctype + '\n' + NOTICE);
}

// The stylesheets debug.html links, in order. Throws if one of css/'s files
// isn't among them, since it would be missing from the game.
export function stylesheets(html, cssFiles) {
    const block = [...html.matchAll(BLOCK)].find((m) => m[1] === 'css');
    const linked = [...block[3].matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    const unused = cssFiles.filter((path) => !linked.includes(path));
    if (unused.length) throw new Error('debug.html does not link ' + unused.join(', '));
    return linked;
}

export const cssFiles = () =>
    readdirSync(file('css/'))
        .filter((name) => name.endsWith('.css') && name !== 'min.css')
        .map((name) => 'css/' + name);

// Every generated file's contents, by path.
async function generate() {
    // here, not at the top, so the tests can use the functions above without it
    const esbuild = await import('esbuild');
    const html = read('debug.html');

    const bundle = await esbuild.build({
        absWorkingDir: file('.'),
        entryPoints: ['js/home.js'],
        outfile: 'js/compress.js',
        bundle: true,
        minify: true,
        format: 'esm',
        write: false,
        logLevel: 'warning',
        // lib/pako.js and lib/localforage.js look for CommonJS and, without
        // it, set a global: the client uses the global.
        logOverride: { 'commonjs-variable-in-esm': 'silent' }
    });

    let css = '';
    for (const path of stylesheets(html, cssFiles())) {
        const result = await esbuild.transform(read(path), {
            loader: 'css',
            minify: true,
            sourcefile: path,
            logLevel: 'warning'
        });
        css += result.code;
    }

    const built = { 'js/compress.js': bundle.outputFiles[0].text, 'css/min.css': css };
    const { host } = JSON.parse(read('config/config_build_live.json')); // index.html's server
    return { 'index.html': releasePage(html, { built, localServer: host === '127.0.0.1' }), ...built };
}

async function main() {
    const check = process.argv.includes('--check');
    const outputs = await generate(); // all of them, before any is written
    let stale = 0;
    for (const [path, text] of Object.entries(outputs)) {
        let old = null;
        try {
            old = read(path);
        } catch (err) {
            if (err.code !== 'ENOENT') throw err;
        }
        const same = old !== null && old.replaceAll('\r\n', '\n') === text.replaceAll('\r\n', '\n');
        if (!same) {
            stale++;
            if (!check) writeFileSync(file(path), text);
        }
        const state = same ? 'up to date' : check ? 'OUT OF DATE' : 'written';
        console.log(path.padEnd(16) + (Buffer.byteLength(text) / 1024).toFixed(1).padStart(7) + ' KB  ' + state);
    }
    if (check && stale) {
        console.error('Run "npm run build".');
        process.exitCode = 1;
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
