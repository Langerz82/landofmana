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

// Dedicated reject.log: every rejected packet (a formatChecker.check()
// failure in user/user.js/worldhandler.js, or a raw JSON-parse failure in
// ws/wsbase.js) gets one entry here with both the reason it was rejected
// and the packet itself, written as a ready `replay <packet>` command --
// copy the line, edit/fix the packet's JSON if that's what was wrong with
// it, and paste it straight into the admin console's `Command:` prompt to
// run it (see replay.js for what "run" means -- dispatched as if a
// connected gameserver sent it).
//
// Kept separate from console.log on purpose: console.log still gets a
// short one-line breadcrumb per rejection (see the call sites in
// user/user.js/worldhandler.js/ws/wsbase.js), not the full packet, so the
// day-to-day log doesn't get cluttered with large packet dumps, while
// every reject is still fully captured here for later triage.
import util from 'util';
import { dirname } from 'path';
import { fileURLToPath } from 'url';
import formatChecker from './format.js';
import { redact } from '../../shared/server/redact.js';
import LogFile from '../../shared/server/logfile.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Added to, not started anew like console.log (shared/server/logging.js), when the
// server restarts. When it gets big it goes on in a new file; the last five are kept
// (reject.1.log to reject.5.log).
const rejectLogFile = new LogFile(__dirname + '/../../reject.log', {
    onError: (err) => console.error('rejectlog - write failed: ' + err.message)
});

// Runs formatChecker.check(message), and collects what format.js logs
// meanwhile: its reason for refusing the message ("which field, why"), which
// check() doesn't return.
//
// The capture still calls through to the console methods, so those lines also
// appear in console.log. check() is fully synchronous, so nothing else can log
// anything while it is being captured.
export function checkWithReason(message) {
    const captured = [];
    const original = { info: console.info, warn: console.warn, error: console.error };
    const capture = (fn) => (...args) => {
        captured.push(util.format(...args));
        fn(...args);
    };
    console.info = capture(original.info);
    console.warn = capture(original.warn);
    console.error = capture(original.error);
    let ok;
    try {
        ok = formatChecker.check(message);
    } finally {
        console.info = original.info;
        console.warn = original.warn;
        console.error = original.error;
    }
    return { ok, reason: captured.join(' | ') || '(no reason logged by formatChecker)' };
}

// Appends one entry to reject.log. `reason` is a human-readable line
// (format error text, or a raw JSON-parse error message for a packet that
// never made it past the transport layer). `replayArg` is whatever should
// go right after "replay " to run/re-attempt this exact packet -- callers
// pass JSON.stringify(message) for an already-decoded packet array, or the
// raw wire text as-is (no extra JSON.stringify) for a transport-level
// parse failure -- see replay.js's decodePacketText() for why those need
// different shapes.
// Longest packet text kept per entry. Packets can be up to 1 MB (socket.io's
// limit); writing each one whole let anyone grow reject.log without bound.
const MAX_LOGGED_PACKET_CHARS = 4096;
// The same for the reason: format.js's lines, which quote the packet too.
const MAX_LOGGED_REASON_CHARS = 2048;

export function logRejectedPacket(reason, replayArg) {
    let packet = String(replayArg);
    if (packet.length > MAX_LOGGED_PACKET_CHARS) {
        packet =
            packet.slice(0, MAX_LOGGED_PACKET_CHARS) +
            ' ...[truncated, ' + packet.length + ' chars]';
    }
    const why = String(reason).slice(0, MAX_LOGGED_REASON_CHARS);
    const entry = '[' + new Date().toISOString() + '] ' + why + '\nreplay ' + packet + '\n\n';
    // SECURITY: reject.log holds full packets (including login packets with
    // the encrypted password), so it goes through the same redaction as
    // console.log -- see redact.js.
    rejectLogFile.write(redact(entry));
}
