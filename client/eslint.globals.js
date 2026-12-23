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

// Every global name the client's code uses besides the browser's own: only
// libraries, and where each one comes from. The client's own things are
// imported by name (the running game and app from js/context.js).
// eslint.config.js lets the code use these names (and reports any other
// undeclared one), and test/app/globals.test.js checks that each is really there
// -- lib/pako.js once wasn't loaded by anything, so every compressed server
// message was dropped.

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
    VirtualJoystick: 'js/lib/virtualjoystick.js',
    PxGamepad: 'js/lib/pxgamepad.js'
};

// Set by a library that one of the client's own modules imports.
export const moduleGlobals = {
    localforage: 'js/lib/localforage.js',
    pako: 'js/lib/pako.js',
    jsSHA: 'js/lib/sha1.js'
};

// Not there in a normal browser. The code must cope without them.
export const optionalGlobals = {
    StatusBar: 'Cordova builds only, always behind a typeof check',
    BISON: 'js/lib/bison.js isn\'t loaded: only used if useBison is turned on'
};
