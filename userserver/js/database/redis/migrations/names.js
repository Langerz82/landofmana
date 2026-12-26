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

// Poisoned usernames and player names: renamed to plain letters/digits, with
// a notice (and an optional e-mail) for each affected account. Startup.

import { nameListCodec, auctionCodec } from '../../storageformat.js';
import { client, bans } from './deps.js';
import { catchCallbackErrors, keepCallbackErrors } from '../redisclient.js';

// ---------------------------------------------------------------------------
// NAME CLEANUP (runs on every start, part of migrationReady)
//
// Usernames and player names may only use English letters and digits
// (Utils.checkInputName -- Korean used to be allowed too), but names saved
// before that rule -- or written by some other path -- can hold anything:
// HTML, quotes, commas (which break the comma-separated "players" list on
// u:<username> and the auction records), invisible bidi characters...
// sanitizeNames() renames every such "poisoned" account and character:
//  - the bad characters are stripped (and the name capped at 16; usernames
//    are also lower-cased, as logins always are);
//  - if fewer than 2 characters are left (the clients' minimum), or what is
//    left collides with another name (case-insensitively, like name lookups),
//    it becomes "userX" / "playerX", X counting up from 1 and skipping any
//    name already taken.
// Names that are already clean are never touched. Poisoned names are handled
// in sorted order, so the result doesn't depend on Redis's set ordering.
//
// USERNAMES: u:<old> moves to u:<new> (RENAMENX, never overwriting another
// account), plus the "usr" set and the ban list (us:userbans). The stored
// password is bcrypt(sha1(username + password)) -- computed by the client
// with the OLD name -- so the old name is kept in the account's
// "legacy_name" field: the first login after the rename proves the password
// against it and re-saves it for the new name (user/credentials.js checkRenamed).
//
// PLAYER NAMES: p:<old> moves to p:<new>, plus the "player" set, the
// owner's u:<username> "players" list and the seller name of any auction
// listing (gs:auction-<world>).
//
// Every affected account gets a one-time notice saying what changed (JSON
// array in its "notices" field), shown by the clients after the next login
// and then cleared (user/loginhandler.js sendNotices). Accounts whose username changed are
// also queued in RENAME_EMAIL_QUEUE, so the userserver e-mails the new
// username to the account's address, if it has one (renamenotices.js).
//
// It runs before any gameserver can connect (migrationReady), so nobody is
// online to save an old name back.
// ---------------------------------------------------------------------------

export const NAME_BAD_CHARS = /[^A-Za-z0-9]/g;

export const NAME_MAX_LEN = 16;

export const NAME_MIN_LEN = 2;

export const RENAME_EMAIL_QUEUE = 'migrations:rename_emails';

// The name with every disallowed character removed, capped at 16.
export function stripName(name) {
    if (name === null || typeof name === 'undefined') return '';
    return String(name).replace(NAME_BAD_CHARS, '').substring(0, NAME_MAX_LEN);
}

// names: every stored name of one kind. Returns [[oldName, newName], ...]
// for the poisoned ones only (pure: reads and writes nothing).
// opts.prefix: "user" / "player"; opts.lowerCase: usernames are lower-case.
export function planRenames(names, opts) {
    const fix = (n) => (opts.lowerCase ? stripName(n).toLowerCase() : stripName(n));
    const taken = new Set();
    const poisoned = [];
    for (const name of names) {
        if (typeof name === 'string' && name !== '' && fix(name) === name) {
            taken.add(name.toLowerCase());
        } else {
            poisoned.push(String(name));
        }
    }
    poisoned.sort();

    let next = 1;
    const placeholder = () => {
        while (taken.has(opts.prefix + next)) next++;
        return opts.prefix + next++;
    };
    const renames = [];
    for (const oldName of poisoned) {
        let newName = fix(oldName);
        if (newName.length < NAME_MIN_LEN || taken.has(newName.toLowerCase()))
            newName = placeholder();
        taken.add(newName.toLowerCase());
        renames.push([oldName, newName]);
    }
    return renames;
}

// "a,b,c" with every whole entry equal to a renamed old name replaced. Works
// on the whole list (not split(',')), so an old name holding a comma still
// matches exactly. Also returns which renames were found in it.
export function renameInCsv(csv, renames) {
    let padded = ',' + csv + ',';
    const found = [];
    for (const [oldName, newName] of renames) {
        const parts = padded.split(',' + oldName + ',');
        if (parts.length > 1) {
            found.push([oldName, newName]);
            padded = parts.join(',' + newName + ',');
        }
    }
    return { csv: padded.slice(1, -1), found };
}

// Appends one line to u:<username> "notices" (a JSON array of strings).
// Same as renameInCsv() for a JSON list of names: { names, found }.
export function renameInList(names, renames) {
    const found = [];
    const out = names.map((name) => {
        for (const [oldName, newName] of renames) {
            if (name === oldName) {
                found.push([oldName, newName]);
                return newName;
            }
        }
        return name;
    });
    return { names: out, found };
}

export function addNotice(username, text, callback) {
    const uKey = 'u:' + username;

    client.hget(uKey, 'notices', (err, raw) => {
        let list = [];
        try {
            const parsed = raw ? JSON.parse(raw) : [];
            if (Array.isArray(parsed)) list = parsed;
        } catch (e) {
            list = [];
        }
        list.push(text);

        client.hset(uKey, 'notices', JSON.stringify(list), (err2) => {
            if (callback) callback(err || err2 || null);
        });
    });
}

// Runs fn(item, next) for each item in turn, then done().
export function eachSeries(items, fn, done, onError) {
    // done() runs with the caller's error handler, not the last item's.
    const outer = keepCallbackErrors();
    const step = (i) => {
        if (i >= items.length) {
            outer(done);
            return;
        }
        // An exception (or rejected promise) from one item is reported and
        // the walk carries on -- before, it stopped the walk and its
        // done() never came, leaving the startup migrations waiting.
        let moved = false;
        const next = () => {
            if (moved) return;
            moved = true;
            step(i + 1);
        };
        const fail = (err) => {
            console.error(
                'name cleanup: ' + JSON.stringify(items[i]) + ' failed: ' + ((err && err.stack) || err)
            );
            if (onError) onError(err);
            next();
        };
        // ...including one thrown in a Redis callback down this item's
        // chain (catchCallbackErrors(), redisclient.js).
        const failOnce = (err) => {
            if (moved) {
                console.error('name cleanup: error after ' + JSON.stringify(items[i]) + ' finished: ' + ((err && err.stack) || err));
                return;
            }
            fail(err);
        };
        catchCallbackErrors(failOnce, () => {
            let ret;
            try {
                ret = fn(items[i], next);
            } catch (err) {
                failOnce(err);
                return;
            }
            if (ret && typeof ret.then === 'function') ret.catch(failOnce);
        });
    };
    step(0);
}

export function sanitizeUsernames(callback) {
    let failed = null;
    const movedUsers = [];

    client.smembers('usr', (err, names) => {
        if (err) {
            console.error('sanitizeUsernames: smembers failed: ' + JSON.stringify(err));
            if (callback) callback(err);
            return;
        }
        const renames = planRenames(names || [], { prefix: 'user', lowerCase: true });
        console.info(
            'sanitizeUsernames: checked ' + (names || []).length + ' username(s), ' +
                (renames.length > 0 ? 'renaming ' + renames.length + '.' : 'all clean.')
        );

        eachSeries(
            renames,
            ([oldName, newName], next) => {
                client.renamenx('u:' + oldName, 'u:' + newName, (err2, ok) => {
                    const noRecord = err2 && /no such key/i.test(String(err2));
                    if (err2 && !noRecord) {
                        console.error('sanitizeUsernames: ' + JSON.stringify(oldName) + ': ' + err2);
                        failed = err2;
                        next();
                        return;
                    }
                    if (!err2 && ok !== 1) {
                        console.error('sanitizeUsernames: u:' + newName + ' already exists, skipped ' + JSON.stringify(oldName));
                        next();
                        return;
                    }
                    const m = client.multi().srem('usr', oldName).sadd('usr', newName);
                    if (!noRecord) {
                        m.hset('u:' + newName, 'username', newName);
                        // Only the FIRST old name: it's the one the password was hashed with.
                        m.hsetnx('u:' + newName, 'legacy_name', oldName);
                        m.sadd(RENAME_EMAIL_QUEUE, newName);
                    }

                    m.exec((err3) => {
                        if (err3) {
                            console.error('sanitizeUsernames: ' + JSON.stringify(oldName) + ': ' + err3);
                            failed = err3;
                            next();
                            return;
                        }
                        console.info('sanitizeUsernames: ' + JSON.stringify(oldName) + ' -> ' + newName);
                        if (noRecord) {
                            next();
                            return;
                        }
                        movedUsers.push([oldName, newName]);

                        client.hget(bans.BANS_KEY, oldName, (err4, banTime) => {
                            const done = () =>
                                addNotice(
                                    newName,
                                    'Your username has been changed to "' + newName +
                                        '" because the old one ("' + oldName +
                                        '") used characters that are no longer allowed. ' +
                                        'Log in with "' + newName + '" from now on; your password is unchanged.',
                                    (err5) => {
                                        if (err5) failed = err5;
                                        next();
                                    }
                                );
                            if (err4 || banTime === null || typeof banTime === 'undefined') {
                                done();
                                return;
                            }

                            client.multi()
                                .hset(bans.BANS_KEY, newName, banTime)
                                .hdel(bans.BANS_KEY, oldName)
                                .exec(() => {
                                    done();
                                });
                        });
                    });
                });
            },
            () => {
                fixUsernameReferences(movedUsers, (err6) => {
                    if (callback) callback(failed || err6);
                });
            },
            (e) => {
                failed = e;
            }
        );
    });
}

// Everything else that holds a renamed username (FIX: these were left
// pointing at the old name): the inviter of unused invite codes (inv:*),
// accounts' "invitedBy", the invite rate-limit log (invlog:*), and login
// tokens -- those are revoked instead, since the player has to log in with
// the new name anyway (the notice tells them so). callback(first error).
function fixUsernameReferences(moved, callback) {
    if (moved.length === 0) return callback(null);
    const newNameOf = new Map(moved);
    let failed = null;
    const note = (what, err) => {
        console.error('sanitizeUsernames: ' + what + ': ' + err);
        failed = failed || err;
    };
    const onError = (e) => {
        failed = failed || e;
    };

    // Sets `field` to the new name in every key matching `pattern` whose
    // `field` holds a renamed username.
    const renameField = (pattern, field, done) => {
        client.scanKeys(pattern, (errScan, keys) => {
            if (errScan) note('scan ' + pattern, errScan);
            eachSeries(
                keys || [],
                (key, next) => {
                    client.hget(key, field, (err, value) => {
                        if (err) {
                            note(key, err);
                            return next();
                        }
                        if (!newNameOf.has(value)) return next();
                        client.hset(key, field, newNameOf.get(value), (err2) => {
                            if (err2) note(key, err2);
                            next();
                        });
                    });
                },
                done,
                onError
            );
        });
    };

    renameField('inv:*', 'inviter', () => {
        renameField('u:*', 'invitedBy', () => {
            eachSeries(
                moved,
                ([oldName, newName], next) => {
                    client.renamenx('invlog:' + oldName, 'invlog:' + newName, (err) => {
                        if (err && !/no such key/i.test(String(err))) note('invlog:' + oldName, err);

                        client.smembers('ltoks:' + oldName, (err2, hashes) => {
                            if (err2) {
                                note('ltoks:' + oldName, err2);
                                return next();
                            }
                            const keys = (hashes || []).map((h) => 'ltok:' + h).concat('ltoks:' + oldName);
                            client.del(keys, (err3) => {
                                if (err3) note('ltoks:' + oldName, err3);
                                next();
                            });
                        });
                    });
                },
                () => callback(failed),
                onError
            );
        });
    });
}

export function sanitizePlayerNames(callback) {
    let failed = null;

    client.smembers('player', (err, names) => {
        if (err) {
            console.error('sanitizePlayerNames: smembers failed: ' + JSON.stringify(err));
            if (callback) callback(err);
            return;
        }
        const renames = planRenames(names || [], { prefix: 'player', lowerCase: false });
        console.info(
            'sanitizePlayerNames: checked ' + (names || []).length + ' player name(s), ' +
                (renames.length > 0 ? 'renaming ' + renames.length + '.' : 'all clean.')
        );
        if (renames.length === 0) {
            if (callback) callback(null);
            return;
        }

        // 1) the player records themselves
        const moved = [];
        eachSeries(
            renames,
            ([oldName, newName], next) => {
                client.renamenx('p:' + oldName, 'p:' + newName, (err2, ok) => {
                    const noRecord = err2 && /no such key/i.test(String(err2));
                    if (err2 && !noRecord) {
                        console.error('sanitizePlayerNames: ' + JSON.stringify(oldName) + ': ' + err2);
                        failed = err2;
                        next();
                        return;
                    }
                    if (!err2 && ok !== 1) {
                        // p:<newName> exists although "player" didn't list it --
                        // leave this one alone rather than overwrite it.
                        console.error('sanitizePlayerNames: p:' + newName + ' already exists, skipped ' + JSON.stringify(oldName));
                        next();
                        return;
                    }
                    const m = client.multi().srem('player', oldName).sadd('player', newName);
                    if (!noRecord) m.hset('p:' + newName, 'name', newName);

                    m.exec((err3) => {
                        if (err3) {
                            console.error('sanitizePlayerNames: ' + JSON.stringify(oldName) + ': ' + err3);
                            failed = err3;
                        } else {
                            console.info('sanitizePlayerNames: ' + JSON.stringify(oldName) + ' -> ' + newName);
                            moved.push([oldName, newName]);
                        }
                        next();
                    });
                });
            },
            () => fixAccounts(moved),
            (e) => {
                failed = e;
            }
        );

        // 2) each owner's "players" list, plus a notice per renamed character
        const fixAccounts = (list) => {
            if (list.length === 0) {
                if (callback) callback(failed);
                return;
            }

            client.smembers('usr', (err4, users) => {
                if (err4) failed = err4;
                eachSeries(
                    err4 ? [] : users || [],
                    (username, next) => {
                        const uKey = 'u:' + username;

                        client.hget(uKey, 'players', (err5, csv) => {
                            if (err5 || !csv) {
                                next();
                                return;
                            }
                            // JSON list (or old comma-joined text, kept as such).
                            const wasJson = nameListCodec.isStored(csv);
                            const result = wasJson
                                ? renameInList(nameListCodec.toArray(csv), list)
                                : renameInCsv(csv, list);
                            if (result.found.length === 0) {
                                next();
                                return;
                            }
                            const saved = wasJson ? nameListCodec.write(result.names) : result.csv;

                            client.hset(uKey, 'players', saved, (err6) => {
                                if (err6) failed = err6;
                                eachSeries(
                                    result.found,
                                    ([oldName, newName], next2) =>
                                        addNotice(
                                            username,
                                            'Your character "' + oldName + '" has been renamed to "' +
                                                newName + '" because its name used characters that are no longer allowed.',
                                            (err7) => {
                                                if (err7) failed = err7;
                                                next2();
                                            }
                                        ),
                                    next,
                                    (e) => {
                                        failed = e;
                                    }
                                );
                            });
                        });
                    },
                    () => fixAuctions(list),
                    (e) => {
                        failed = e;
                    }
                );
            });
        };

        // 3) auction records: "sellerName,price,item..." strings in a set
        // Renames the seller in every auction list: the readable
        // gs:auctions-<world> JSON lists and any old gs:auction-<world> sets.
        const fixGuilds = (list) => {
            renameInGuilds(list, (err12) => {
                if (err12) failed = failed || err12;
                if (callback) callback(failed);
            });
        };

        const fixAuctions = (list) => {
            const renameSeller = (seller) => {
                for (const [oldName, newName] of list) {
                    if (seller === oldName) return newName;
                }
                return null;
            };

            client.scanKeys('gs:auctions-*', (err11, jsonKeys) => {
                eachSeries(
                    err11 ? [] : jsonKeys || [],
                    (key, next) => {
                        client.get(key, (err12, raw) => {
                            const auctions = err12 ? [] : auctionCodec.read(raw);
                            let changes = 0;
                            for (const a of auctions) {
                                const newName = renameSeller(a.seller);
                                if (newName === null) continue;
                                a.seller = newName;
                                changes++;
                            }
                            if (changes === 0) {
                                next();
                                return;
                            }

                            client.set(key, auctionCodec.write(auctions), (err13) => {
                                if (err13) failed = err13;
                                next();
                            });
                        });
                    },
                    () => fixLegacyAuctions(list),
                    (e) => {
                        failed = e;
                    }
                );
            });
        };

        const fixLegacyAuctions = (list) => {
            client.scanKeys('gs:auction-*', (err8, keys) => {
                eachSeries(
                    err8 ? [] : keys || [],
                    (key, next) => {
                        client.smembers(key, (err9, records) => {
                            const m = client.multi();
                            let changes = 0;
                            for (const rec of err9 ? [] : records || []) {
                                for (const [oldName, newName] of list) {
                                    if (rec.startsWith(oldName + ',')) {
                                        m.srem(key, rec);
                                        m.sadd(key, newName + rec.substring(oldName.length));
                                        changes++;
                                        break;
                                    }
                                }
                            }
                            if (changes === 0) {
                                next();
                                return;
                            }

                            m.exec((err10) => {
                                if (err10) failed = err10;
                                next();
                            });
                        });
                    },
                    () => fixGuilds(list),
                    (e) => {
                        failed = e;
                    }
                );
            });
        };
    });
}

// FIX: guild leader and member lists (gs:guilds-<world>, a JSON list of
// [id, name, leader, [members...]]) kept the old character names, so a
// renamed character dropped out of its guild. callback(first error).
function renameInGuilds(list, callback) {
    const newNameOf = new Map(list);
    let failed = null;
    client.scanKeys('gs:guilds-*', (err, keys) => {
        if (err) return callback(err);
        eachSeries(
            keys || [],
            (key, next) => {
                client.get(key, (err2, raw) => {
                    if (err2) {
                        failed = failed || err2;
                        return next();
                    }
                    let guilds;
                    try {
                        guilds = JSON.parse(raw);
                    } catch (e) {
                        console.warn('sanitizePlayerNames: ' + key + ' is not valid JSON -- left alone.');
                        return next();
                    }
                    if (!Array.isArray(guilds)) return next();
                    let changes = 0;
                    for (const g of guilds) {
                        if (!Array.isArray(g)) continue;
                        if (newNameOf.has(g[2])) {
                            g[2] = newNameOf.get(g[2]);
                            changes++;
                        }
                        if (Array.isArray(g[3])) {
                            g[3] = g[3].map((m) => {
                                if (!newNameOf.has(m)) return m;
                                changes++;
                                return newNameOf.get(m);
                            });
                        }
                    }
                    if (changes === 0) return next();
                    client.set(key, JSON.stringify(guilds), (err3) => {
                        if (err3) failed = failed || err3;
                        next();
                    });
                });
            },
            () => callback(failed),
            (e) => {
                failed = failed || e;
            }
        );
    });
}

// Usernames first, so the character pass finds every account under its new key.
export function sanitizeNames(callback) {
    sanitizeUsernames((err) => {
        sanitizePlayerNames((err2) => {
            if (callback) callback(err || err2 || null);
        });
    });
}
