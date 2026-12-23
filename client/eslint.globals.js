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

// Every global name the client's code uses besides the browser's own, and
// where it comes from. eslint.config.js lets the code use these names (and
// reports any other undeclared one), and test/globals.test.js checks that each
// is really there -- lib/pako.js once wasn't loaded by anything, so every
// compressed server message was dropped.
//
// When a module starts importing one of these instead, everywhere, delete it
// from this list.

// Set by a <script> tag in debug.html (and so in index.html, made from it).
export const pageGlobals = {
    $: 'js/lib/jquery.js',
    Modernizr: 'js/lib/modernizr.js',
    JSZip: 'javascripts/jszip.min.js',
    JSZipUtils: 'javascripts/jszip-utils.js',
    PIXI: 'javascripts/pixi.min.js',
    CryptoJS: 'javascripts/crypto/index.min.js',
    WebFont: 'javascripts/webfontloader.js',
    io: 'js/lib/socket.io.js',
    log: 'js/lib/log.js',
    VirtualJoystick: 'js/lib/virtualjoystick.js',
    PxGamepad: 'js/lib/pxgamepad.js'
};

// Set by one of the client's own modules, or a library that one imports.
export const appGlobals = {
    localforage: 'js/lib/localforage.js',
    pako: 'js/lib/pako.js',
    jsSHA: 'js/lib/sha1.js',
    Types: 'js/globaltypes.js',
    ItemTypes: 'js/globaltypes.js',
    Utils: 'js/globaltypes.js',
    DragItem: 'js/globalstate.js',
    DragBank: 'js/globalstate.js',
    ShortcutData: 'js/globalstate.js',
    ShortcutStyle: 'js/globalstate.js',
    app: 'js/main/main.js',
    game: 'js/main/main.js',
    lang: 'js/main/main.js',
    Container: 'js/main/main.js',
    G_LATENCY: 'js/main/main.js',
    G_ROUNDTRIP: 'js/main/main.js',
    G_UPDATE_INTERVAL: 'js/main/main.js',
    G_TILESIZE: 'js/main/main.js',
    ATTACK_INTERVAL: 'js/main/main.js',
    ATTACK_MAX: 'js/main/main.js'
};

// Not there in a normal browser. The code must cope without them.
export const optionalGlobals = {
    StatusBar: 'Cordova builds only, always behind a typeof check',
    BISON: 'js/lib/bison.js isn\'t loaded: only used if useBison is turned on'
};
