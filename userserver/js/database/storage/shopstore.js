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
// PayPal's order id, "openGemOrders", the ids of those not settled yet, and
// "paidGemOrders", of those that may still be refunded. Mixed into
// DatabaseLogic.prototype by ../databaselogic.js.

// An order nobody pays is deleted after this long. PayPal has dropped it by then.
const UNPAID_ORDER_MS = 7 * 24 * 60 * 60 * 1000;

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

    // Changes (or makes) an order that is waiting for its buyer: off the open
    // list, and deleted if they never pay.
    saveUnpaidGemOrder(id, fields) {
        return this.db.batch([
            ['setFields', 'gemOrder', id, fields],
            ['expire', 'gemOrder', id, UNPAID_ORDER_MS],
            ['setRemove', 'openGemOrders', null, id]
        ]);
    }

    // Changes an order and puts it on the open list. It is kept from now on.
    openGemOrder(id, fields) {
        return this.db.batch([
            ['setFields', 'gemOrder', id, fields],
            ['keep', 'gemOrder', id],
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
            ['setRemove', 'openGemOrders', null, id],
            ['setAdd', 'paidGemOrders', null, id]
        ]);
    }

    // The other way: takes a credited order's gems off the account (staged too,
    // so at the next character load, and never to below 0) and marks it refunded.
    async refundGemOrder(id, username, gems) {
        if (!Number.isSafeInteger(gems) || gems <= 0) throw new Error('gem order ' + id + ': bad number of gems');
        await this.db.batch([
            ['incrementField', 'user', username, 'gemsoffline', -gems],
            ['setFields', 'gemOrder', id, { status: 'refunded', refunded: Date.now() }],
            ['setRemove', 'paidGemOrders', null, id]
        ]);
    }

    listPaidGemOrders() {
        return this.db.setMembers('paidGemOrders', null);
    }

    // It is no longer looked at for a refund.
    forgetPaidGemOrder(id) {
        return this.db.setRemove('paidGemOrders', null, id);
    }

    listOpenGemOrders() {
        return this.db.setMembers('openGemOrders', null);
    }
}
