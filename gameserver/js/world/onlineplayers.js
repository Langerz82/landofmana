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

// The players in the world, the one list of them (world.players): from the
// login that lets them in (user/playerconnection.js) until they are removed from
// the world, which is a while after their connection is lost (net/linger.js).
// An account has at most one player here, and character names are unique.
//
// Each map also has its own list of who is on it (map.entities.players, by
// entity id).

const nameKey = (name) => String(name).toLowerCase();

class OnlinePlayers {
    constructor() {
        this._byUsername = new Map();
        this._byName = new Map();
    }

    get size() {
        return this._byUsername.size;
    }

    // In the order they came in. Copy it ([...players]) for a loop that may
    // take players out.
    [Symbol.iterator]() {
        return this._byUsername.values();
    }

    add(player) {
        this._byUsername.set(player.user.name, player);
        this._byName.set(nameKey(player.name), player);
    }

    // Takes out this player only, not another who has their account or name.
    remove(player) {
        if (this._byUsername.get(player.user.name) === player)
            this._byUsername.delete(player.user.name);
        if (this._byName.get(nameKey(player.name)) === player)
            this._byName.delete(nameKey(player.name));
    }

    hasUsername(username) {
        return this._byUsername.has(username);
    }

    getByUsername(username) {
        return this._byUsername.get(username);
    }

    // `name` is whatever a client typed: in any case, or not a name at all.
    getByName(name) {
        return this._byName.get(nameKey(name));
    }
}

export default OnlinePlayers;
