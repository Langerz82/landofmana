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

import Utils from '../shared/js/utils.js';
import log from './log.js';

// ---------------------------------------------------------------------------
// Utils.* API, alphabetical by name. Kept in this exact order in
// gameserver/js/core/utils.js, userserver/js/utils.js and client/js/utils.js so
// the three copies line up function-for-function and are easy to diff.
// (This file also has some browser-only members -- DOM/animation-frame/URL/
// rendering specific, no server-side equivalent -- interleaved in their
// alphabetical position same as everything else.)
// Native prototype extensions and other non-Utils module-local helpers are
// grouped separately, below this block.
// ---------------------------------------------------------------------------

// For server or player text that goes into .html()/.append().
Utils.escapeHtml = function (str) {
    if (str === null || typeof str === 'undefined') return str;
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};

Utils.fixed = function (value, length) {
    const buffer = '00000000' + value;
    return buffer.substring(buffer.length - length);
};

Utils.getTime = function () {
    return Date.now();
};

Utils.getWorldTime = function () {
    return WORLDTIME + (Date.now() - LOCALTIME);
};

Utils.isInt = function (n) {
    return n % 1 === 0;
};

Utils.padding = function (val, size) {
    return String(val).padStart(size, '0');
};

Utils.setWorldTime = function (localTime, remoteTime) {
    const diff = ~~((Date.now() - localTime) / 2);
    WORLDTIME = parseInt(remoteTime);
    LOCALTIME = parseInt(localTime + diff);
    log.debug('setWorldTime: diff=' + diff + ', local=' + LOCALTIME + ', world=' + WORLDTIME);
};

Utils._base64ToArrayBuffer = function (base64) {
    const bin_string = window.atob(base64);
    const l = bin_string.length;
    const bytes = new Uint8Array(l);
    for (let i = 0; i < l; ++i) {
        bytes[i] = bin_string.charCodeAt(i);
    }
    return bytes.buffer;
};

// ---------------------------------------------------------------------------
// Native prototype extensions and other module-local helpers (not part of
// the Utils.* namespace, so not part of the alphabetical ordering above).
// ---------------------------------------------------------------------------

let WORLDTIME = null;
let LOCALTIME = null;

if (!Array.prototype.In) {
    Object.defineProperty(Array.prototype, 'In', {
        value: function (index) {
            return index >= 0 && index < this.length;
        }
    });
}

Number.prototype.mod = function (n) {
    return ((this % n) + n) % n;
};

Number.prototype.roundTo = function (num) {
    return Math.round(this / num) * num;
};

Number.prototype.between = function (a, b) {
    const min = Math.min(a, b),
        max = Math.max(a, b);

    return this >= min && this <= max;
};

String.prototype.capitalizeFirstLetter = function () {
    return this.charAt(0).toUpperCase() + this.slice(1);
};

String.prototype.format = function (args) {
    // Storing arguments into an array
    const tmp = Array.isArray(args) ? args : arguments;
    // Using replace for iterating over the string
    // Select the match and check whether related arguments are present.
    // If yes, then replace the match with the argument.

    return this.replace(/{([0-9]+)}/g, function (match, index) {
        // checking whether the argument is present
        return typeof tmp[index] === 'undefined' ? match : tmp[index];
    });
};
String.prototype.f = String.prototype.format;

export default Utils;
