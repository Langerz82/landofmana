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

// What the account screens' forms share: which names and passwords are
// allowed, showing what's wrong, and clearing it again.
import Utils from '../utils.js';

const PASSWORD_CHARS = /^[A-Za-z0-9@!#$^%&*()+=\-[\]\\';./{}|":<>? ]+$/;

// These return the shared/data/lang.json key saying what's wrong, or null.
// The userserver applies the same rules (Utils.checkInputName).

export function usernameProblem(name) {
    if (!name) return 'USERNAME_REQUIRED';
    if (name.length < 2 || name.length > 16) return 'USERNAME_LENGTH';
    if (!Utils.checkInputName(name)) return 'USERNAME_ALPHANUMERIC';
    return null;
}

export function passwordProblem(password) {
    if (password.length < 6 || password.length > 32) return 'PASSWORD_LENGTH';
    if (!PASSWORD_CHARS.test(password)) return 'PASSWORD_CHARS';
    return null;
}

export function playerNameProblem(name) {
    if (!name) return 'PLAYERNAME_REQUIRED';
    if (name.length < 2 || name.length > 16) return 'PLAYERNAME_LENGTH';
    if (!Utils.checkInputName(name)) return 'PLAYERNAME_ALPHANUMERIC';
    return null;
}

// Shows an error under the form of whichever screen is open (each has a
// .validation-summary), and marks `field`, if it's about one, until a key is
// pressed in it.
export function showFormError(field, text) {
    $('.validation-summary')
        .html('')
        .each(function () {
            $('<span/>', { class: 'validation-error blink', text: text }).appendTo(this);
        });
    if (!field) return;
    field.addClass('field-error').select();
    field.keypress(function (event) {
        field.removeClass('field-error');
        $('.validation-error').remove();
        $(this).unbind(event);
    });
}

export function clearFormErrors(fields) {
    for (const field of fields) field.removeClass('field-error');
    $('.validation-error').remove();
}

// Clears the error once any of `fields` is edited to a different value than it
// has now (so retyping the same wrong one doesn't), and then calls `also`.
// Uses `input`, not key events: phones' keyboards don't always send those.
export function clearErrorsOnEdit(fields, also) {
    const before = fields.map((field) => field.val());
    fields.forEach((field, i) => {
        field.off('input.errorRetry').on('input.errorRetry', () => {
            if (field.val() === before[i]) return;
            for (const f of fields) f.off('input.errorRetry');
            clearFormErrors(fields);
            if (also) also();
        });
    });
}

// Name inputs (selector) only ever hold allowed characters: anything else
// (spaces, symbols, < > " ' & ...) is removed as it's typed or pasted.
export function filterNames(selector) {
    filterInput(selector, Utils.stripNameChars);
}

// The chat box drops '<' and '>'.
export function filterChat(selector) {
    filterInput(selector, Utils.stripChatChars);
}

// Keeps the cursor where it was. Skipped while an IME is still composing
// (non-English keyboards), and run when the composition ends.
function filterInput(selector, strip) {
    const filter = function (input) {
        const clean = strip(input.value);
        if (clean === input.value) return;
        const caret = input.selectionStart;
        const before = caret === null ? '' : strip(input.value.slice(0, caret));
        input.value = clean;
        if (caret !== null) input.setSelectionRange(before.length, before.length);
    };
    $(document).on('input', selector, function (e) {
        if (e.originalEvent && e.originalEvent.isComposing) return;
        filter(this);
    });
    $(document).on('compositionend', selector, function () {
        filter(this);
    });
}
