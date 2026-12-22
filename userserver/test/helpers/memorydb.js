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

// An in-memory stand-in for database/redis/redis.js: the same calls, answered
// on a later turn of the event loop like the real one.

const noop = () => {};
const list = (v) => (Array.isArray(v) ? v : [v]);

export function memoryDb() {
    const store = new Map();
    const key = (c, id) => c + ':' + (id ?? '');
    const record = (c, id) => store.get(key(c, id));
    const make = (c, id, value) => {
        if (!store.has(key(c, id))) store.set(key(c, id), value);
        return store.get(key(c, id));
    };
    const ops = {
        getRecord: (c, id) => (record(c, id) ? { ...record(c, id) } : null),
        getField: (c, id, f) => record(c, id)?.[f] ?? null,
        getFields: (c, id, fields) => fields.map((f) => record(c, id)?.[f] ?? null),
        setFields: (c, id, values) => {
            const r = make(c, id, {});
            for (const f in values) r[f] = String(values[f]);
        },
        deleteFields: (c, id, fields) => {
            for (const f of list(fields)) if (record(c, id)) delete record(c, id)[f];
        },
        incrementField: (c, id, f, by) => {
            const r = make(c, id, {});
            r[f] = String((Number(r[f]) || 0) + Number(by));
            return Number(r[f]);
        },
        setFieldIfNew: (c, id, f, value) => {
            const r = make(c, id, {});
            if (f in r) return false;
            r[f] = String(value);
            return true;
        },
        takeField: (c, id, f) => {
            const value = record(c, id)?.[f] ?? null;
            if (record(c, id)) delete record(c, id)[f];
            return value;
        },
        exists: (c, id) => store.has(key(c, id)),
        remove: (c, id) => void store.delete(key(c, id)),
        rename: (c, from, to) => {
            if (!store.has(key(c, from)) || store.has(key(c, to))) return false;
            store.set(key(c, to), record(c, from));
            store.delete(key(c, from));
            return true;
        },
        expire: noop,
        getValue: (c, id) => record(c, id) ?? null,
        setValue: (c, id, value, options = {}) => {
            if (options.onlyIfNew && store.has(key(c, id))) return false;
            store.set(key(c, id), value);
            return true;
        },
        setAdd: (c, id, members) => {
            const s = make(c, id, new Set());
            const before = s.size;
            for (const m of list(members)) s.add(m);
            return s.size - before;
        },
        setRemove: (c, id, members) => {
            for (const m of list(members)) record(c, id)?.delete(m);
        },
        setHas: (c, id, member) => !!record(c, id)?.has(member),
        setMembers: (c, id) => [...(record(c, id) || [])]
    };
    const db = {
        ops,
        batches: [], // the calls of every batch()
        batch(calls, callback = noop) {
            db.batches.push(calls);
            setImmediate(() => callback(null, calls.map(([name, ...args]) => ops[name](...args))));
        }
    };
    for (const name of Object.keys(ops)) {
        db[name] = (...args) => {
            const callback = typeof args.at(-1) === 'function' ? args.pop() : noop;
            setImmediate(() => callback(null, ops[name](...args)));
        };
    }
    return db;
}
