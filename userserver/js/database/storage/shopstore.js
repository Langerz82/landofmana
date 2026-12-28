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


// Gem shop storage for DatabaseLogic (services/gemshop.js): "gemOrder" records, by
// PayPal's order id, and "openGemOrders", the ids of those not settled yet. Mixed
// into DatabaseLogic.prototype by ../databaselogic.js.

export default class ShopStore {
    // { guest }, or null if there is no such account.
    async loadShopAccount(username) {
        const [name, guest] = await this.db.getFields('user', username, ['username', 'guest']);
        return name ? { guest: String(guest) === '1' } : null;
    }

    // An order's fields as stored (text), or null.
    loadGemOrder(id) {
        return this.db.getRecord('gemOrder', id);
    }

    saveGemOrder(id, fields) {
        return this.db.batch([['setFields', 'gemOrder', id, fields]]);
    }

    // Changes an order and puts it on the open list.
    openGemOrder(id, fields) {
        return this.db.batch([
            ['setFields', 'gemOrder', id, fields],
            ['setAdd', 'openGemOrders', null, id]
        ]);
    }

    // Changes an order and takes it off the open list.
    closeGemOrder(id, fields) {
        return this.db.batch([
            ['setFields', 'gemOrder', id, fields],
            ['setRemove', 'openGemOrders', null, id]
        ]);
    }

    // Gives the account an order's gems (staged, as addUserGemsOffline() does) and
    // marks the order credited: both or neither. Not kept in failed_saves.log if it
    // fails: the order is still open, so it is tried again, and storing it by hand
    // as well would give the gems twice.
    async creditGemOrder(id, username, gems, transaction) {
        if (!Number.isSafeInteger(gems) || gems <= 0) throw new Error('gem order ' + id + ': bad number of gems');
        await this.db.batch([
            ['incrementField', 'user', username, 'gemsoffline', gems],
            ['setFields', 'gemOrder', id, { status: 'credited', transaction, credited: Date.now() }],
            ['setRemove', 'openGemOrders', null, id]
        ]);
    }

    listOpenGemOrders() {
        return this.db.setMembers('openGemOrders', null);
    }
}
