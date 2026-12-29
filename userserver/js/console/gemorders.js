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


// The console's `gemorders` command: gem shop orders (services/gemshop.js).
//   gemorders                    lists those that aren't settled
//   gemorders done <id>          one that needed attention has been dealt with
//   gemorders refund <id>        its payment was refunded: takes the gems back
//   gemorders refund <id> force  the same, whatever PayPal says of the payment

import { DBLogic } from '../core/context.js';
import { finishReviewedOrder, listGemOrders, refundGemOrder } from '../services/gemshop.js';
import { PayPalError } from '../services/paypal.js';

// ref: the order's id, or PayPal's transaction id.
async function refund(ref, force) {
    let answer;
    try {
        answer = await refundGemOrder(ref, { force });
    } catch (err) {
        if (!(err instanceof PayPalError)) throw err;
        console.error('gemorders: nothing was done: ' + err.message + '. ' + FORCE_HINT + ref + ' force');
        return;
    }
    const { result, id, order, status } = answer;
    if (result === 'unknown') return console.info('gemorders: there is no order or transaction ' + ref + '.');
    const what = 'order ' + id + ' (' + order.pack + ' for ' + order.username + ')';
    if (result === 'refunded')
        console.info(
            'gemorders: ' + what + ': ' + order.gems + ' gems are taken back when a character next enters the game. ' +
                'If fewer are left, the account goes to 0.'
        );
    else if (result === 'notcredited') console.info('gemorders: ' + what + ' has no gems to take back: it is ' + order.status + '.');
    else
        console.info(
            'gemorders: nothing was done: PayPal says the payment of ' + what + ' is ' + (status || 'unknown') +
                ', not REFUNDED. ' + FORCE_HINT + ref + ' force'
        );
}

const FORCE_HINT = 'To take the gems back anyway, e.g. for a chargeback: gemorders refund ';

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
    if (args[0] === 'refund' && args[1] && (args.length === 2 || (args.length === 3 && args[2] === 'force'))) {
        await refund(args[1], args[2] === 'force');
        return;
    }
    if (args[0]) {
        console.info('usage: gemorders [done <id> | refund <order or transaction id> [force]]');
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
