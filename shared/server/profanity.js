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

// Chat and name moderation (CrazyGames multiplayer requirements: player chat
// and user-made names must be moderated).
//
//   censor(text)          -> text with every match replaced by '*' (same length)
//   containsProfanity(s)  -> true if censor() would change anything
//   isProfaneName(name)   -> for character / guild names (letters and digits,
//                            no spaces): also catches a bad word buried inside
//                            the name, e.g. "xXfuckerXx"
//
// Matching is case-insensitive, sees through common letter swaps (0->o, 1->i,
// 3->e, 4->a, 5->s, 7->t, @, $, !), stretched letters ("fuuuuck") and dots /
// dashes / underscores / asterisks between letters ("f.u.c.k"). Spaces between
// letters are NOT bridged, so "this hit" never reads as a bad word.
//
// Three kinds of entry, to avoid the "Scunthorpe problem":
//   ANYWHERE -- never part of an innocent word: matched inside other words.
//   PREFIX   -- matched at the start of a word, with any ending ("bastards",
//               "slutty"), but not inside one ("Scunthorpe").
//   WHOLE    -- short words that hide in innocent ones ("ass" in "class",
//               "rape" in "grape"): matched only as a whole word (an optional
//               plural "s" allowed).
// Add words to the lists below; keep them lower case, letters only (spaces
// are allowed in PHRASES).

const ANYWHERE = [
    'fuck', 'fuk', 'fck', 'motherf', 'shit', 'bitch', 'nigger', 'nigga',
    'faggot', 'whore', 'asshole', 'blowjob', 'handjob'
];

const PREFIX = [
    'cunt', 'bastard', 'slut', 'twat', 'wank', 'bollock', 'piss', 'jizz', 'dildo',
    'porn', 'retard', 'wetback', 'dumbass', 'jackass', 'asshat', 'rapist',
    'nazi', 'cocksuck', 'dickhead', 'penis', 'vagina', 'boob', 'tits'
];

const WHOLE = [
    'ass', 'arse', 'cock', 'dick', 'pussy', 'cum', 'rape', 'raped', 'fag',
    'kike', 'spic', 'chink', 'tranny', 'coon', 'dyke', 'prick', 'kys', 'tit',
    'wtf', 'stfu', 'milf', 'sex', 'sexy', 'nude', 'nudes'
];

const PHRASES = ['kill yourself', 'kill urself', 'kill your self', 'go die'];

// Letter swaps, one character for one (so positions in the text still line up).
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i', '|': 'i' };

function normalise(text) {
    let out = '';
    for (const ch of String(text).toLowerCase()) {
        out += LEET[ch] || ch;
    }
    return out;
}

// "fuck" -> f+[._*-]*u+[._*-]*c+[._*-]*k+  ("fuuuck", "f.u.c.k", "f_u_c_k")
function letters(word) {
    return word
        .split('')
        .map((c) => (c === ' ' ? '\\s+' : c + '+'))
        .join('[._*\\-]*');
}

// \b would treat digits as word characters, but after normalise() digits that
// are letter swaps are already letters; the rest count as part of a word too.
const START = '(?<![a-z0-9])';
const END = '(?![a-z0-9])';

const PATTERN = new RegExp(
    [
        ...ANYWHERE.map((w) => letters(w) + '[a-z]*'),
        ...PREFIX.map((w) => START + letters(w) + '[a-z]*'),
        ...WHOLE.map((w) => START + letters(w) + 's?' + END),
        ...PHRASES.map((w) => START + letters(w) + END)
    ].join('|'),
    'g'
);

// The bad words themselves for names, where everything is one "word".
const NAME_PATTERN = new RegExp(
    [...ANYWHERE, ...PREFIX].map(letters).join('|') +
        '|^(?:' + WHOLE.map(letters).join('|') + ')s?$'
);

export function censor(text) {
    if (typeof text !== 'string' || text === '') return text;
    const norm = normalise(text);
    if (norm.length !== text.length) return text; // (case mapping changed lengths: leave it)
    let out = '';
    let last = 0;
    PATTERN.lastIndex = 0;
    let m;
    while ((m = PATTERN.exec(norm)) !== null) {
        if (m[0].length === 0) {
            PATTERN.lastIndex++;
            continue;
        }
        // An ANYWHERE word found mid-word takes the rest of that word too, and
        // the start of it ("motherfucker"): mask the whole word.
        let s = m.index;
        while (s > 0 && /[a-z0-9]/.test(norm[s - 1])) s--;
        const e = m.index + m[0].length;
        if (s < last) s = last;
        out += text.slice(last, s) + '*'.repeat(e - s);
        last = e;
    }
    return last === 0 ? text : out + text.slice(last);
}

export function containsProfanity(text) {
    return typeof text === 'string' && censor(text) !== text;
}

export function isProfaneName(name) {
    if (typeof name !== 'string' || name === '') return false;
    const norm = normalise(name).replace(/[^a-z]/g, '');
    return NAME_PATTERN.test(norm) || containsProfanity(name);
}

export default { censor, containsProfanity, isProfaneName };
