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

import Types from './gametypes.js';
import ItemTypes from './itemtypes.js';

const Utils = {};

// The Utils.* functions, by name; what they need but don't export is at the end.

Utils.ArrayParseInt = function (arr) {
    return arr.map(function (x) {
        return parseInt(x, 10);
    });
};

// Unpacks what BinArrayToBase64() below makes: one bit per array element. `limit`
// is the number of elements. Trailing `=` padding is allowed but not needed.
// Data in the old format needs Utils.LegacyBase64ToBinArray() instead.
Utils.Base64ToBinArray = function (base64, limit) {
    const packed = base64ToPackedBytes(base64);
    const bitLength = limit == null ? packed.length * 8 : limit;
    const uint8array = new Uint8Array(bitLength);
    for (let i = 0; i < bitLength; i++) {
        uint8array[i] = (packed[i >> 3] >> (i & 7)) & 1;
    }
    return uint8array;
};

// Packs an array of 0s and 1s (the `looks` appearance flags) 8 to a byte, as base64.
// No `=` padding: Base64ToBinArray() is told the length.
Utils.BinArrayToBase64 = function (uint8array) {
    const byteLen = Math.ceil(uint8array.length / 8);
    const packed = new Uint8Array(byteLen);
    for (let i = 0; i < uint8array.length; i++) {
        if (uint8array[i]) packed[i >> 3] |= 1 << (i & 7);
    }
    return packedBytesToBase64(packed);
};

// MIGRATION-ONLY: these two are the original (pre-rework) implementations
// of Base64ToBinArray()/BinArrayToBase64() above, kept under new names
// purely so existing values already sitting in Redis under the old u:<username>
// "looks2" field -- written with the old comma-joined-32-bit-decimal-chunk
// format -- can be read back correctly and re-saved through the new packed
// codec, under the new "looks_b64" field. See
// userserver/js/database/redis/migration.js's migrateLooksToBase64(), the
// one caller of these two. Nothing else in live game code should call
// them. Deliberately placed here (next to the codec they're a legacy
// counterpart to) rather than in alphabetical order, and safe to delete
// once migrateLooksToBase64() has run against every environment's Redis
// (it's idempotent and safe to leave in indefinitely -- see its own
// comment -- so there's no rush).
Utils.LegacyBase64ToBinArray = function (base64, limit) {
    const data = base64.toString('binary');
    const arr = data.split(',');
    const uint8array = new Uint8Array(arr.length * 32);
    for (let i = 0; i < arr.length; ++i) {
        const dec = parseInt(arr[i]);
        const bin = dec.toString(2);
        const l = bin.length;
        const index = (i + 1) * 32 - l;
        for (let j = 0; j < l; ++j) uint8array[index + j] = bin[j];
    }
    return uint8array.slice(0, limit);
};

Utils.btoa = function (val) {
    return Buffer.from(val, 'base64').toString('utf8');
};


// Every character a username or player name may NOT contain -- the
// complement of what checkInputName() below allows: English letters and
// digits only. So no spaces, punctuation, symbols or non-English letters,
// and in particular nothing usable to inject HTML (< > " ' & etc.). The
// clients strip these as the player types (Utils.stripNameChars); the
// servers reject them with checkInputName(); names saved before this rule are
// renamed at userserver startup (database/redis/migration.js).
Utils.NAME_DISALLOWED_CHARS = /[^A-Za-z0-9]/g;

Utils.stripNameChars = function (name) {
    if (name === null || typeof name === 'undefined') return '';
    return String(name).replace(Utils.NAME_DISALLOWED_CHARS, '');
};

// Chat: no '<' or '>' -- no HTML tag can be formed without them, so chat
// can never insert HTML, even in a client that wrongly treats it as HTML
// (the current clients show it as plain text anyway). The clients strip them
// as the player types; the gameserver strips them again (Utils.cleanText).
Utils.CHAT_DISALLOWED_CHARS = /[<>]/g;

Utils.stripChatChars = function (text) {
    if (text === null || typeof text === 'undefined') return '';
    return String(text).replace(Utils.CHAT_DISALLOWED_CHARS, '');
};

Utils.checkInputName = function (name) {
    if (name === null) return false;
    else if (name === '') return false;
    else if (name === ' ') return false;

    for (let i = 0; i < name.length; i++) {
        const c = name.charCodeAt(i);

        // English letters and digits only (Korean used to be allowed too).
        if (!(
            (0x61 <= c && c <= 0x7a) ||
            (0x41 <= c && c <= 0x5a) || // English (lowercase and uppercase)
            (0x30 <= c && c <= 0x39) // Numbers
            //|| (c === 0x20) || (c === 0x5f)                                       // Space and underscore
            //|| (c === 0x28) || (c === 0x29)                                       // Parentheses
            //|| (c === 0x5e)
        )) {
            // Caret
            return false;
        }
    }
    return true;
};

// Optional account e-mail (create-account window in both clients, checked
// again by userserver's handleCreateUser). Deliberately simple: something@
// something.tld, no whitespace and none of the characters the userserver's
// sanitizer would escape (< > " ' & `), at most 254 characters. Blank is
// handled by the callers (it means "no e-mail"), not here.
Utils.checkInputEmail = function (email) {
    if (typeof email !== 'string') return false;
    if (email.length < 6 || email.length > 254) return false;
    return /^[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}$/.test(
        email
    );
};

Utils.clamp = function (min, max, value) {
    return Math.max(min, Math.min(max, value));
};

Utils.distanceTo = function (x, y, x2, y2) {
    //console.info("x="+x+",y="+y+",x2="+x2+",y2="+y2);
    const distX = Math.abs(x - x2);
    const distY = Math.abs(y - y2);

    return distX > distY ? distX : distY;
};

Utils.fixGridPosition = function (gridSize, x, y) {
    return {
        x: (Math.floor(x / gridSize) + 0.5) * gridSize,
        y: (Math.floor(y / gridSize) + 0.5) * gridSize
    };
};

Utils.floorToGrid = function (num, nth) {
    return Math.floor(num / nth) * nth;
};

// Calls fn(value, key) for each entry until it returns true. Entries with a falsy
// value (0, "", false, null) are skipped.
Utils.forEach = function (obj, fn) {
    for (const key in obj) {
        if (obj.hasOwnProperty(key)) {
            if (obj[key] && fn && fn(obj[key], key)) return true;
        }
    }
    return false;
};

Utils.getGridPosition = function (x, y) {
    return { gx: x >> 4, gy: y >> 4 };
};

Utils.GetGroupCountArray = function (groupArray, field) {
    const group = groupBy(groupArray, field);
    const array = [];
    for (const rec in group) {
        array.push([rec, group[rec].length]);
    }
    array.sort(function (a, b) {
        return a[1] - b[1];
    });
    return array;
};

Utils.getNumShortHand = function (val, fixed) {
    if (fixed == null) fixed = 2;

    if (val <= 1000) return val;
    if (val <= 1000000) return (val / 1000).toFixed(fixed) + 'K';
    if (val <= 1000000000) return (val / 1000000).toFixed(fixed) + 'M';
    if (val <= 1000000000000) return (val / 1000000000).toFixed(fixed) + 'B';
    else return (val / 1000000000000).toFixed(fixed) + 'T';
};

Utils.getPositionFromGrid = function (gx, gy) {
    return { x: gx << 4, y: gy << 4 };
};

Utils.isBetween = function (num, a, b) {
    return num >= Math.min(a, b) && num <= Math.max(a, b);
};

Utils.max = function (array, colIndex) {
    return Math.max.apply(
        Math,
        array.map(function (v) {
            return v[colIndex];
        })
    );
};

Utils.min = function (array, colIndex) {
    return Math.min.apply(
        Math,
        array.map(function (v) {
            return v[colIndex];
        })
    );
};

Utils.minProp = function (arr, prop) {
    return arr.reduce(function (prev, curr) {
        return prev[prop] < curr[prop] ? prev : curr;
    });
};

Utils.NaN2Zero = function (num) {
    if (isNaN(num * 1)) {
        return 0;
    } else {
        return num * 1;
    }
};

Utils.pad = function (val, size) {
    let s = val + '';
    while (s.length < size) s = '0' + s;
    return s;
};

Utils.Percent = function (val, fixed) {
    if (fixed == null) fixed = 0;

    return Number(val * 100).toFixed(fixed) + '%';
};

Utils.random = function (range) {
    return Math.floor(Math.random() * range);
};

Utils.randomInt = (max) => Math.floor(Math.random() * (max + 1));

Utils.randomOrientation = function () {
    let o,
        r = Utils.random(4);

    if (r === 0) o = Types.Orientations.LEFT;
    if (r === 1) o = Types.Orientations.RIGHT;
    if (r === 2) o = Types.Orientations.UP;
    if (r === 3) o = Types.Orientations.DOWN;
    //console.info("orientation: " + o);
    return o;
};

Utils.randomRangeInt = (min, max) =>
    min + Math.floor(Math.random() * (max - min + 1));

Utils.realDistance = function (p1, p2) {
    return ~~Math.pow(
        Math.pow(p2[0] - p1[0], 2) + Math.pow(p2[1] - p1[1], 2),
        0.5
    );
};

Utils.realDistanceXY = function (e1, e2) {
    return Utils.realDistance([e1.x, e1.y], [e2.x, e2.y]);
};

Utils.removeFromArray = function (arr, element) {
    const index = arr.indexOf(element);
    if (index >= 0) arr.splice(index, 1);
};

Utils.roundTo = function (val, nearest) {
    return Math.round(val / nearest) * nearest;
};

Utils.setEquipmentBonus = function (kind) {
    if (
        ItemTypes.isWeapon(kind) ||
        ItemTypes.isArcherWeapon(kind) ||
        ItemTypes.isArmor(kind)
    ) {
        const probability = Utils.random(1024);
        let bonus = 0;
        for (let i = 1; i <= 1024; i *= 2) {
            if (probability < i) {
                return Math.max(10 - bonus, 1);
            }
            ++bonus;
        }
    }
    return 1;
};

/**
 * Sets a value inside an object at the specified dot-notated path.
 * @param {Object} obj - The target object.
 * @param {string} path - The dot-separated string path.
 * @param {*} value - The value to set.
 * @returns {Object} - The modified object.
 */
Utils.setValueByPath = function (obj, path, value) {
    const keys = path.split('.');
    const lastKey = keys.pop();

    // Traverse to the second-to-last object
    const lastObj = keys.reduce((acc, key) => {
        // If the next level doesn't exist, create an empty object
        if (!acc[key] || typeof acc[key] !== 'object') {
            acc[key] = {};
        }
        return acc[key];
    }, obj);

    // Set the final value
    lastObj[lastKey] = value;
    return obj;
};

Utils.SwapElements = function (arr, i1, i2) {
    [arr[i1], arr[i2]] = [arr[i2], arr[i1]];
};

const groupBy = function (xs, key) {
    return xs.reduce(function (rv, x) {
        (rv[x[key]] = rv[x[key]] || []).push(x);
        return rv;
    }, {});
};

// Plain-ASCII, dependency-free base64 alphabet/codec used by
// Utils.BinArrayToBase64()/Utils.Base64ToBinArray() above. Written by hand
// instead of relying on Buffer (Node-only) or the newer
// Uint8Array.prototype.toBase64()/fromBase64() methods, since this file is
// shared verbatim across gameserver/userserver (Node) and client (an older
// bundled NW.js/Chromium runtime) -- this keeps identical behavior
// everywhere without depending on a specific engine's base64 support.
const BASE64_CHARS =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = (function () {
    const lookup = {};
    for (let i = 0; i < BASE64_CHARS.length; i++) lookup[BASE64_CHARS[i]] = i;
    return lookup;
})();

// Encodes a byte array as an unpadded base64 string (standard alphabet, no
// trailing `=`), 3 bytes -> 4 chars at a time.
const packedBytesToBase64 = function (bytes) {
    let base64 = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const b0 = bytes[i];
        const b1 = i + 1 < bytes.length ? bytes[i + 1] : undefined;
        const b2 = i + 2 < bytes.length ? bytes[i + 2] : undefined;

        base64 += BASE64_CHARS[b0 >> 2];
        base64 +=
            BASE64_CHARS[((b0 & 0x03) << 4) | (b1 === undefined ? 0 : b1 >> 4)];
        base64 +=
            b1 === undefined
                ? ''
                : BASE64_CHARS[((b1 & 0x0f) << 2) | (b2 === undefined ? 0 : b2 >> 6)];
        base64 += b2 === undefined ? '' : BASE64_CHARS[b2 & 0x3f];
    }
    return base64;
};

// Reverses packedBytesToBase64() above -- decodes a base64 string (padded or
// not; any trailing `=` is stripped and ignored) back into a byte array.
// Any leftover < 8 bits at the end (padding bits from the final base64
// character) are discarded, same as they were never written.
const base64ToPackedBytes = function (base64) {
    const chars = base64.replace(/=+$/, '');
    const byteLen = Math.floor((chars.length * 6) / 8);
    const bytes = new Uint8Array(byteLen);

    let bitBuffer = 0,
        bitCount = 0,
        byteIndex = 0;
    for (let i = 0; i < chars.length; i++) {
        const val = BASE64_LOOKUP[chars[i]];
        if (val === undefined) continue; // ignore stray/invalid characters
        bitBuffer = (bitBuffer << 6) | val;
        bitCount += 6;
        if (bitCount >= 8) {
            bitCount -= 8;
            bytes[byteIndex++] = (bitBuffer >> bitCount) & 0xff;
        }
    }
    return bytes;
};

export default Utils;
