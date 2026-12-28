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


// The console's `gemorders` command: gem shop orders that aren't settled
// (services/gemshop.js).
//   gemorders            lists them
//   gemorders done <id>  one that needed attention has been dealt with

import { DBLogic } from '../core/context.js';
import { finishReviewedOrder, listGemOrders } from '../services/gemshop.js';

export async function gemOrders(args) {
    if (!DBLogic) {
        console.error('gemorders: database not ready yet.');
        return;
    }
    if (args[0] === 'done' && args[1]) {
        console.info(
            (await finishReviewedOrder(args[1]))
                ? 'gemorders: ' + args[1] + ' is closed. No gems were given by this.'
                : 'gemorders: ' + args[1] + ' is not an order that needs attention.'
        );
        return;
    }
    if (args[0]) {
        console.info('usage: gemorders [done <id>]');
        return;
    }
    const orders = await listGemOrders();
    if (orders.length === 0) console.info('gemorders: every payment is settled.');
    for (const o of orders) {
        console.info(
            '  ' + o.id + '  ' + new Date(Number(o.created)).toISOString() + '  ' + o.pack + ' for ' + o.username + ', ' +
                o.price + ' ' + o.currency + ' (' + o.mode + '): ' +
                (o.status === 'review' ? 'NEEDS ATTENTION: ' + o.why : o.status)
        );
    }
}
