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

// Server-only additions to the shared Utils object (shared/js/utils.js).
// Each server calls addServerUtils(Utils, sanitizer) once from its own
// js/utils.js, passing in its "sanitizer" npm package (see README.md for why
// this folder can't import it itself).

export function addServerUtils(Utils, sanitizer) {
    Utils.sanitize = function (string) {
        // Strip unsafe tags, then escape as html entities.
        return sanitizer.escape(sanitizer.sanitize(string));
    };

    // Plain text a player typed (chat). Not HTML-escaped: every client shows
    // chat as text (the web client builds nodes with .text() /
    // Utils.escapeHtml, the Godot client escapes BBCode), so escaping here
    // only garbled messages. Removes control characters and the invisible
    // bidi override/isolate characters (which can make text display reversed
    // or pretend to come from someone else) and '<' / '>' (so chat can never
    // form an HTML tag -- Utils.stripChatChars, shared/js/utils.js), then
    // trims.
    Utils.cleanText = function (string) {
        return Utils.stripChatChars(
            String(string === null || typeof string === 'undefined' ? '' : string)
                .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
        ).trim();
    };

    // The current call stack as a string, for diagnostic logging.
    Utils.captureStack = function () {
        return new Error().stack;
    };

    return Utils;
}
