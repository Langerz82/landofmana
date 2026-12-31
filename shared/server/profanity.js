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
// 3->e, 4->a, 5->s, 7->t, @, $, !), look-alike letters of other alphabets,
// characters that don't show, stretched letters ("fuuuuck") and dots / dashes /
// underscores / asterisks between letters ("f.u.c.k"). Spaces between letters are
// NOT bridged, so "this hit" never reads as a bad word.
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

// Letter swaps.
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i', '|': 'i' };

// Cyrillic and Greek letters that look like Latin ones. Only read as those in a word
// that has Latin letters too, so ordinary Russian or Greek is left alone.
const LOOKALIKES = {
    '\u0430': 'a', '\u0432': 'b', '\u0435': 'e', '\u0456': 'i', '\u0458': 'j', '\u043a': 'k', '\u043c': 'm',
    '\u043d': 'h', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c', '\u0442': 't', '\u0443': 'u', '\u0445': 'x',
    '\u0455': 's', '\u03b1': 'a', '\u03b5': 'e', '\u03b9': 'i', '\u03ba': 'k', '\u03bd': 'v', '\u03bf': 'o',
    '\u03c1': 'p', '\u03c4': 't', '\u03c5': 'u', '\u03c7': 'x'
};

// Accents typed as characters of their own, and characters that don't show at all
// (zero-width spaces, soft hyphens...).
const UNSEEN = /[\p{M}\p{Cf}]/u;

// The text as it is matched: { norm, from, to }. Character i of norm is what
// text.slice(from[i], to[i]) reads as. They needn't be as long as each other: some
// characters are left out, and some turn into several.
function normalise(text) {
    let norm = '';
    const from = [];
    const to = [];
    let pos = 0;
    for (const word of text.split(/(\s+)/)) {
        const isLatin = /[a-z]/i.test(word);
        for (const ch of word) {
            // NFKC: full-width and other fancy letters as plain ones
            for (const c of ch.normalize('NFKC').toLowerCase()) {
                if (UNSEEN.test(c)) continue;
                const out = LEET[c] || (isLatin && LOOKALIKES[c]) || c;
                norm += out;
                for (let i = 0; i < out.length; i++) {
                    from.push(pos);
                    to.push(pos + ch.length);
                }
            }
            pos += ch.length;
        }
    }
    return { norm, from, to };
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
    const { norm, from, to } = normalise(text);
    let out = '';
    let last = 0; // how much of text is in out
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
        const start = Math.max(last, from[s]);
        const end = to[m.index + m[0].length - 1];
        out += text.slice(last, start) + '*'.repeat(Math.max(0, end - start));
        last = Math.max(last, end);
    }
    return last === 0 ? text : out + text.slice(last);
}

export function containsProfanity(text) {
    return typeof text === 'string' && censor(text) !== text;
}

export function isProfaneName(name) {
    if (typeof name !== 'string' || name === '') return false;
    const norm = normalise(name).norm.replace(/[^a-z]/g, '');
    return NAME_PATTERN.test(norm) || containsProfanity(name);
}

export default { censor, containsProfanity, isProfaneName };
