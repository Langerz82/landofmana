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


// The gem shop: gems bought with PayPal. The page client/paypal.html (opened from
// both clients' shop window) asks for an order, the buyer approves it at PayPal,
// and the page then asks for it to be completed (the requests: app/shoproutes.js).
//
// SECURITY: the browser only ever says which pack, and for whom. The price is set
// here (shared/server/gempacks.js), the payment is taken and checked here, and the
// gems are given here.
//
// Every order is a "gemOrder" record (database/storage/shopstore.js), by PayPal's
// order id. Its status:
//   created   waiting for the buyer (deleted after a week)
//   paying    PayPal has been asked to take the payment
//   pending   PayPal has it, but hasn't cleared it yet (e.g. a bank transfer)
//   credited  the gems have been given
//   refunded  ... and taken back, as the payment was (checkPaidOrders(), or the
//             console: gemorders refund)
//   closed    not paid; nothing was given
//   review    paid, but the gems can't be given: for an admin (console: gemorders)
//
// Gems are given exactly once: under the order's lock, and in the same database
// step that marks the order credited (creditGemOrder()). An order is on the open
// list from before PayPal is asked for the money until it is settled, so a payment
// whose answer was lost -- a timeout, a crash, a restart -- is found again by
// checkOpenOrders().
//
// The gems are staged in "gemsoffline", like invite rewards (invites.js), so they
// are safe if the player is in the game; they arrive when a character next enters it.
//
// Settings (app/config.js): paypal_client_id, paypal_client_secret, paypal_mode.

import crypto from 'crypto';
import { DBLogic, MainConfig } from '../core/context.js';
import { inBackground } from '../core/background.js';
import { withLock } from '../database/keylock.js';
import { cleanUsername } from '../user/credentials.js';
import { CURRENCY, GEM_PACKS } from '../../shared/server/gempacks.js';
import {
    PAYPAL_ORDER_ID_RE, PayPalError, capturePayPalOrder, createPayPalOrder, getPayPalOrder, getPayPalPayment, paymentOf,
    paypalConfigured
} from './paypal.js';

const CHECK_EVERY_MS = 60 * 1000;
// How long until an order that is still open is looked at again: doubled each time.
const RETRY_MIN_MS = 60 * 1000;
const RETRY_MAX_MS = 60 * 60 * 1000;
// A payment the buyer approved, but whose answer was lost, is asked for again for
// this long. Later than that it would come as a surprise.
const RECAPTURE_MS = 60 * 60 * 1000;
// An order PayPal still hasn't settled by then is left to an admin.
const GIVE_UP_MS = 30 * 24 * 60 * 60 * 1000;
// A paid order is looked at once a day for a refund, for as long as PayPal takes them
// (180 days) and a while longer; and only so many at a time.
const REFUND_CHECK_MS = 24 * 60 * 60 * 1000;
const REFUND_UNTIL_MS = 190 * REFUND_CHECK_MS;
const REFUND_CHECKS_AT_ONCE = 10;

let ready = false;
const nextCheck = new Map(); // order id -> { at, wait }
const paidChecks = new Map(); // paid order id -> { at, status }: when it was looked at, and what PayPal said

const lockOrder = (id, fn) => withLock('gemorder:' + id, fn);
const gemsText = (gems) => Number(gems).toLocaleString('en-US') + ' gems';
const about = (id, order) => 'Gem order ' + id + ' (' + order.pack + ' for ' + order.username + ')';

export const shopIsOpen = () => ready && paypalConfigured();

// What the page needs to show the PayPal buttons.
export const shopInfo = () => ({
    clientId: MainConfig.paypal_client_id,
    currency: CURRENCY,
    packs: GEM_PACKS
});

// The pack a link names. Clients from before the price was decided here put it in
// the link ("GEMS10_10.00"); that part is ignored.
export function packOf(sku) {
    const pack = typeof sku === 'string' ? sku.split('_', 1)[0] : '';
    return Object.hasOwn(GEM_PACKS, pack) ? pack : null;
}

// A new order: { id }, or { error }: 'unknownpack', 'unknownuser', 'guest'.
// Rejects if PayPal or the database fails.
export async function createGemOrder(rawUsername, sku) {
    const pack = packOf(sku);
    if (!pack) return { error: 'unknownpack' };
    const username = typeof rawUsername === 'string' ? cleanUsername(rawUsername) : '';
    const account = username ? await DBLogic.loadShopAccount(username) : null;
    if (!account) return { error: 'unknownuser' };
    // A guest account is lost with the device it is on, and gets another name when
    // it is saved.
    if (account.guest) return { error: 'guest' };

    const { price, gems } = GEM_PACKS[pack];
    const id = await createPayPalOrder({
        price,
        currency: CURRENCY,
        description: gemsText(gems) + ' for ' + username,
        customId: username + ' ' + pack,
        requestId: crypto.randomUUID()
    });
    // (If this fails the page never gets the id, so nothing can be paid.)
    await DBLogic.saveUnpaidGemOrder(id, {
        username, pack, gems, price,
        currency: CURRENCY,
        mode: MainConfig.paypal_mode,
        status: 'created',
        created: Date.now(),
        attempt: 1
    });
    console.info('Gem order ' + id + ' (' + pack + ' for ' + username + ') created: ' + price + ' ' + CURRENCY);
    return { id };
}

// The buyer approved the order: takes the payment and gives the gems. Safe to call
// again. { status, username, gems }, where status is
//   credited     done
//   pending      PayPal will clear the payment later
//   checking     no clear answer yet: checkOpenOrders() sees to it
//   declined     PayPal refused this way of paying: another can be tried
//   notapproved  the buyer hasn't approved it
//   closed, review  as above
// or null if there is no such order.
export function completeGemOrder(id) {
    return lockOrder(id, async () => {
        const order = await DBLogic.loadGemOrder(id);
        if (!order) return null;
        let status = order.status;
        if (status === 'created') {
            // (on the open list before PayPal is asked)
            await DBLogic.openGemOrder(id, { status: 'paying', paying: Date.now() });
            status = await takePayment(id, order);
        } else if (status === 'paying') {
            status = await takePayment(id, order);
        }
        return { status, username: order.username, gems: Number(order.gems) };
    });
}

// Asks PayPal for the money. Under the order's lock.
async function takePayment(id, order) {
    let paypalOrder;
    try {
        paypalOrder = await capturePayPalOrder(id, 'gems-' + id + '-' + order.attempt);
    } catch (err) {
        if (!(err instanceof PayPalError)) throw err;
        console.warn(about(id, order) + ': ' + err.message);
        if (!err.refused) return 'checking';
        if (err.issue !== 'ORDER_ALREADY_CAPTURED') {
            await tryAgain(id, order);
            return err.issue === 'ORDER_NOT_APPROVED' || err.issue === 'PAYER_ACTION_REQUIRED' ? 'notapproved' : 'declined';
        }
        try {
            paypalOrder = await getPayPalOrder(id);
        } catch (err2) {
            if (!(err2 instanceof PayPalError)) throw err2;
            return 'checking';
        }
    }
    const status = await settle(id, order, paymentOf(paypalOrder));
    if (status !== 'declined') return status || 'checking';
    await tryAgain(id, order);
    return 'declined';
}

// PayPal took nothing: the buyer may try another way of paying. A new attempt
// number, or PayPal would only repeat its last answer.
function tryAgain(id, order) {
    nextCheck.delete(id);
    return DBLogic.saveUnpaidGemOrder(id, { status: 'created', attempt: (Number(order.attempt) || 1) + 1 });
}

// Acts on what PayPal says of the payment: the order's new status, 'declined', or
// null if there is no payment. Under the order's lock.
async function settle(id, order, payment) {
    switch (payment?.status) {
        case 'COMPLETED': {
            if (payment.currency !== order.currency || Number(payment.value) !== Number(order.price)) {
                return needsReview(id, order, 'PayPal took ' + payment.value + ' ' + payment.currency + ', not ' +
                    order.price + ' ' + order.currency);
            }
            // Not to a deleted account: it would make a new, empty record.
            if (!(await DBLogic.userExists(order.username))) return needsReview(id, order, 'there is no such account any more');
            await DBLogic.creditGemOrder(id, order.username, Number(order.gems), payment.id);
            nextCheck.delete(id);
            console.info(about(id, order) + ' paid: ' + payment.value + ' ' + payment.currency + ', PayPal transaction ' +
                payment.id + ', ' + gemsText(order.gems) + ' given');
            inBackground(
                DBLogic.addUserNotice(
                    order.username,
                    gemsText(order.gems) + ' from the gem shop have been added to your account. Thank you for supporting the game!'
                ),
                'notice for gem order ' + id
            );
            return 'credited';
        }
        case 'PENDING':
            await DBLogic.openGemOrder(id, { status: 'pending', transaction: payment.id });
            return 'pending';
        case 'DECLINED':
        case 'FAILED':
            return 'declined';
        case 'REFUNDED':
            await close(id, order, 'the payment was refunded');
            return 'closed';
        case undefined:
            return null;
        default:
            return needsReview(id, order, 'the payment is ' + payment.status);
    }
}

async function needsReview(id, order, why) {
    await DBLogic.openGemOrder(id, { status: 'review', why });
    nextCheck.delete(id);
    console.error(about(id, order) + ' NEEDS ATTENTION: ' + why + '. Settle it in PayPal, then: gemorders done ' + id);
    return 'review';
}

async function close(id, order, why) {
    await DBLogic.closeGemOrder(id, { status: 'closed', why });
    nextCheck.delete(id);
    console.info(about(id, order) + ' closed: ' + why);
}

// --- orders whose payment isn't settled

function later(id) {
    const wait = Math.min(RETRY_MAX_MS, (nextCheck.get(id)?.wait || RETRY_MIN_MS / 2) * 2);
    nextCheck.set(id, { at: Date.now() + wait, wait });
}

function checkOrder(id) {
    return lockOrder(id, async () => {
        const order = await DBLogic.loadGemOrder(id);
        if (!order || !['paying', 'pending'].includes(order.status)) return;
        // (made with the other kind of PayPal account: it can't be looked up now)
        if (order.mode !== MainConfig.paypal_mode) return;
        later(id);
        const age = Date.now() - Number(order.created);
        let paypalOrder;
        try {
            paypalOrder = await getPayPalOrder(id);
        } catch (err) {
            if (!(err instanceof PayPalError)) throw err;
            console.warn(about(id, order) + ' could not be checked: ' + err.message);
            if (age > GIVE_UP_MS) await needsReview(id, order, 'PayPal has not said for 30 days whether it was paid');
            return;
        }
        const status = await settle(id, order, paymentOf(paypalOrder));
        if (status === 'declined') await close(id, order, 'PayPal did not get the money');
        else if (status === 'pending' && age > GIVE_UP_MS) await needsReview(id, order, 'the payment is pending for 30 days');
        else if (status === null) {
            // Never taken, so nothing was paid.
            if (paypalOrder.status === 'APPROVED' && Date.now() - Number(order.paying) < RECAPTURE_MS) await takePayment(id, order);
            else await close(id, order, 'it was not paid');
        }
    });
}

let checking = false;
export async function checkOpenOrders() {
    if (checking || !shopIsOpen()) return;
    checking = true;
    try {
        for (const id of await DBLogic.listOpenGemOrders()) {
            if ((nextCheck.get(id)?.at || 0) > Date.now()) continue;
            // One that fails must not hold up the others.
            await checkOrder(id).catch((err) => console.error('Gem order ' + id + ': ' + ((err && err.stack) || err)));
        }
    } finally {
        checking = false;
    }
}

// The open orders, for the console: [{ id, ...record }].
export async function listGemOrders() {
    const ids = await DBLogic.listOpenGemOrders();
    const orders = await Promise.all(ids.map(async (id) => ({ id, ...(await DBLogic.loadGemOrder(id)) })));
    return orders.sort((a, b) => Number(a.created) - Number(b.created));
}

// An admin has settled an order that needed review: whether it was one.
export function finishReviewedOrder(id) {
    return lockOrder(id, async () => {
        if ((await DBLogic.loadGemOrder(id))?.status !== 'review') return false;
        await DBLogic.closeGemOrder(id, { status: 'closed' });
        return true;
    });
}

// --- refunds

// Takes back the gems of an order whose payment went back to the buyer: a refund,
// or a chargeback. A full refund is found by checkPaidOrders(); of anything else an
// admin tells us (console: gemorders refund). ref: the order's id, or the payment's (the "transaction ID"
// PayPal shows). force: also if PayPal doesn't say that it was refunded -- it
// may show a chargeback only as a dispute.
// { result, id, order, status }, where result is
//   refunded     done
//   unknown      there is no such order
//   notcredited  its gems weren't given, or have been taken back: see order.status
//   notrefunded  PayPal says the payment is still `status`
// Rejects with a PayPalError if PayPal can't be asked.
export async function refundGemOrder(ref, { force = false } = {}) {
    if (!PAYPAL_ORDER_ID_RE.test(ref)) return { result: 'unknown' };
    const id = await orderIdOf(ref);
    if (!id) return { result: 'unknown' };
    return lockOrder(id, async () => {
        const order = await DBLogic.loadGemOrder(id);
        if (!order) return { result: 'unknown' };
        if (order.status !== 'credited') return { result: 'notcredited', id, order };
        if (!force) {
            const { status } = await getPayPalPayment(order.transaction);
            if (status !== 'REFUNDED') return { result: 'notrefunded', id, order, status };
        }
        const gems = Number(order.gems);
        // Not from a deleted account: it would make a new record.
        if (await DBLogic.userExists(order.username)) {
            await DBLogic.refundGemOrder(id, order.username, gems);
            inBackground(
                DBLogic.addUserNotice(
                    order.username,
                    gemsText(gems) + ' from the gem shop have been taken off your account, as the payment was refunded.'
                ),
                'notice for gem order ' + id
            );
        } else await DBLogic.closeGemOrder(id, { status: 'refunded', refunded: Date.now() });
        paidChecks.delete(id);
        console.info(about(id, order) + ' refunded: ' + gemsText(gems) + ' taken back');
        return { result: 'refunded', id, order };
    });
}

async function orderIdOf(ref) {
    if (await DBLogic.loadGemOrder(ref)) return ref;
    try {
        const { orderId } = await getPayPalPayment(ref);
        return PAYPAL_ORDER_ID_RE.test(orderId) ? orderId : null;
    } catch (err) {
        if (err instanceof PayPalError && err.refused) return null; // no such payment
        throw err;
    }
}

// Looks for paid orders that were refunded since, and takes their gems back. PayPal
// may not show a chargeback as a refund, and a partial one is for an admin to judge.
let checkingPaid = false;
export async function checkPaidOrders() {
    if (checkingPaid || !shopIsOpen()) return;
    checkingPaid = true;
    try {
        const now = Date.now();
        const ids = await DBLogic.listPaidGemOrders();
        const due = ids.filter((id) => now - (paidChecks.get(id)?.at ?? -Infinity) >= REFUND_CHECK_MS);
        for (const id of due.slice(0, REFUND_CHECKS_AT_ONCE)) {
            const before = paidChecks.get(id)?.status;
            paidChecks.set(id, { at: now, status: before });
            // One that fails must not hold up the others: it is tried again tomorrow.
            await checkPaidOrder(id, before).catch((err) =>
                console.error('Gem order ' + id + ' could not be checked for a refund: ' +
                    (err instanceof PayPalError ? err.message : (err && err.stack) || err)));
        }
    } finally {
        checkingPaid = false;
    }
}

async function checkPaidOrder(id, before) {
    const order = await DBLogic.loadGemOrder(id);
    if (order?.status !== 'credited' || Date.now() - Number(order.credited) > REFUND_UNTIL_MS) {
        await DBLogic.forgetPaidGemOrder(id);
        paidChecks.delete(id);
        return;
    }
    if (order.mode !== MainConfig.paypal_mode) return;
    const { status } = await getPayPalPayment(order.transaction);
    if (status === 'REFUNDED') {
        await refundGemOrder(id);
        paidChecks.delete(id);
        return;
    }
    paidChecks.set(id, { at: Date.now(), status });
    if (status !== 'COMPLETED' && status !== before) {
        console.error(about(id, order) + ' NEEDS ATTENTION: the payment is now ' + status + ', and its gems were given. ' +
            'To take them back: gemorders refund ' + id + ' force');
    }
}

// Once the database is ready (app/bootstrap.js).
export async function startGemShop() {
    ready = true;
    if (!paypalConfigured()) {
        console.info('Gem shop closed: paypal_client_id and paypal_client_secret are not set.');
        return;
    }
    if (MainConfig.paypal_mode === 'sandbox') {
        console.warn(
            '*** WARNING: the gem shop is in PayPal\'s sandbox ("paypal_mode"): gems are given for test payments. ' +
                'Never leave it like this on a public server. ***'
        );
    }
    setInterval(() => {
        inBackground(checkOpenOrders(), 'checking gem orders');
        inBackground(checkPaidOrders(), 'checking gem orders for refunds');
    }, CHECK_EVERY_MS).unref();
    const review = (await listGemOrders()).filter((order) => order.status === 'review');
    if (review.length > 0) console.warn(review.length + ' gem order(s) need attention -- see the console command: gemorders');
    await checkOpenOrders();
}
