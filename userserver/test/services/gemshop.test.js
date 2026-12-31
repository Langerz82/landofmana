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


// The gem shop, from the web request to the gems on the account, against an
// in-memory database and a stand-in for PayPal.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DBLogic, MainConfig, setDatabase, setMainConfig } from '../../js/core/context.js';
import { withDefaults } from '../../js/app/config.js';
import { shopRoutes } from '../../js/app/shoproutes.js';
import DatabaseLogic from '../../js/database/databaselogic.js';
import { gemOrders } from '../../js/console/gemorders.js';
import { checkOpenOrders, checkPaidOrders, packOf, startGemShop } from '../../js/services/gemshop.js';
import { memoryDb } from '../helpers/memorydb.js';

let lastOrder = 0;
let nextIp = 1;

// PayPal: approve() is the buyer's part. fail(method, path) may return an HTTP
// answer, or 'lost' (it does what was asked, but the answer never arrives).
function fakePayPal() {
    const orders = new Map();
    const paypal = {
        orders, calls: [], fail: () => null, captureStatus: 'COMPLETED', captures: 0,
        approve: (id) => (orders.get(id).status = 'APPROVED'),
        order: () => [...orders.values()].at(-1)
    };
    const answers = new Map(); // by PayPal-Request-Id
    const reply = (status, json) => ({ status, json });
    const act = (method, path, body, requestId) => {
        if (path === '/v1/oauth2/token') return reply(200, { access_token: 'token', expires_in: 32000 });
        if (requestId && answers.has(requestId)) return answers.get(requestId);
        const [, , kind, , id, action] = path.split('/');
        if (kind === 'payments') {
            const order = [...orders.values()].find((o) => 'PAY' + o.id === id);
            if (!order) return reply(404, { name: 'RESOURCE_NOT_FOUND' });
            const [capture] = order.purchase_units[0].payments.captures;
            return reply(200, { ...capture, supplementary_data: { related_ids: { order_id: order.id } } });
        }
        const order = orders.get(id);
        let answer;
        if (method === 'POST' && !id) {
            const made = { id: 'ORDER' + String(++lastOrder).padStart(5, '0'), status: 'CREATED', purchase_units: body.purchase_units };
            orders.set(made.id, made);
            answer = reply(201, made);
        } else if (!order) return reply(404, { name: 'RESOURCE_NOT_FOUND', details: [{ issue: 'INVALID_RESOURCE_ID' }] });
        else if (action !== 'capture') return reply(200, order);
        else if (order.status === 'COMPLETED') return reply(422, { details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] });
        else if (order.status !== 'APPROVED') answer = reply(422, { details: [{ issue: 'ORDER_NOT_APPROVED' }] });
        else {
            paypal.captures++;
            order.status = 'COMPLETED';
            const { currency_code, value } = order.purchase_units[0].amount;
            order.purchase_units[0].payments = {
                captures: [{ id: 'PAY' + id, status: paypal.captureStatus, amount: { currency_code, value: paypal.charge || value } }]
            };
            answer = reply(201, order);
        }
        if (requestId) answers.set(requestId, answer);
        return answer;
    };
    paypal.fetch = async (url, { method = 'GET', headers = {}, body }) => {
        const { origin, pathname } = new URL(url);
        assert.equal(origin, 'https://api-m.sandbox.paypal.com');
        paypal.calls.push(method + ' ' + pathname);
        const failure = paypal.fail(method, pathname);
        if (failure && failure !== 'lost') return new Response(JSON.stringify(failure.json || {}), { status: failure.status });
        const json = body && body.startsWith('{') ? JSON.parse(body) : null;
        const { status, json: out } = act(method, pathname, json, headers['PayPal-Request-Id']);
        if (failure === 'lost') throw new TypeError('fetch failed');
        return new Response(JSON.stringify(out), { status });
    };
    return paypal;
}

async function setup(t, { config = {}, lifecycle = { isRunning: true } } = {}) {
    for (const level of ['log', 'info', 'warn', 'error']) t.mock.method(console, level, () => {});
    // only the shop's own timer and clock, not the network's
    t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() });
    setMainConfig(withDefaults({ port: 1, paypal_client_id: 'id', paypal_client_secret: 'secret', ...config }));
    const db = memoryDb();
    setDatabase(new DatabaseLogic(db));
    db.ops.setFields('user', 'bob', { username: 'bob', gems: 100, guest: 0 });
    db.ops.setFields('user', 'guestabcd1234', { username: 'guestabcd1234', gems: 0, guest: 1 });
    const paypal = fakePayPal();
    const realFetch = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', (url, options) =>
        String(url).startsWith('http://127.0.0.1') ? realFetch(url, options) : paypal.fetch(url, options));
    await startGemShop();

    const ip = '10.9.0.' + nextIp++; // (its own allowance, limits.js)
    const routes = shopRoutes(lifecycle);
    const server = http.createServer((req, res) => {
        Object.defineProperty(req.socket, 'remoteAddress', { value: ip, configurable: true });
        if (!routes(req, res)) {
            res.writeHead(404);
            res.end('not the shop');
        }
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    t.after(() => server.close());
    const ask = async (path, body, method = body ? 'POST' : 'GET') => {
        const res = await realFetch('http://127.0.0.1:' + server.address().port + path, {
            method, body: body && (typeof body === 'string' ? body : JSON.stringify(body))
        });
        const text = await res.text();
        return { http: res.status, ...(text.startsWith('{') ? JSON.parse(text) : { text }) };
    };
    const buy = async (sku = 'GEMS50', username = 'bob') => {
        const { id } = await ask('/shop/orders', { username, sku });
        paypal.approve(id);
        return id;
    };
    return {
        db, paypal, ask, buy,
        complete: (id) => ask('/shop/orders/' + id + '/complete', {}),
        gems: (name = 'bob') => Number(db.ops.getField('user', name, 'gemsoffline')) || 0,
        record: (id) => db.ops.getRecord('gemOrder', id),
        open: () => db.ops.setMembers('openGemOrders', null),
        // a restart forgets what is only in memory; time passes for what is open
        later: async (ms) => {
            t.mock.timers.setTime(Date.now() + ms);
            await checkOpenOrders();
        }
    };
}

test('buying a pack: the server sets the price, takes the payment and gives the gems once', async (t) => {
    const shop = await setup(t);
    assert.equal((await shop.ask('/shop')).packs.GEMS50.price, '50.00');
    const id = await shop.buy('GEMS50');
    const [unit] = shop.paypal.order().purchase_units;
    assert.deepEqual([unit.amount.value, unit.amount.currency_code], ['50.00', 'USD']);
    assert.equal(shop.gems(), 0, 'nothing before it is paid');
    const done = await shop.complete(id);
    assert.deepEqual(done, { http: 200, status: 'credited', username: 'bob', gems: 13500 });
    // the page asks again, and so does a copy of it
    const again = await Promise.all([shop.complete(id), shop.complete(id)]);
    assert.ok(again.every((a) => a.status === 'credited'));
    assert.equal(shop.gems(), 13500);
    assert.equal(shop.paypal.captures, 1);
    assert.deepEqual(shop.open(), []);
    assert.match(JSON.stringify(await DBLogic.loadUserEmailAndNotices('bob')), /13,500 gems/);
    // ... and they arrive with the next character load
    assert.equal((await DBLogic.loadPlayerUserInfo('bob', {}))[0], '13600');
});

test('two requests at once to complete an order take one payment and give the gems once', async (t) => {
    const shop = await setup(t);
    const id = await shop.buy('GEMS10');
    await Promise.all([1, 2, 3, 4].map(() => shop.complete(id)));
    assert.equal(shop.gems(), 2000);
    assert.equal(shop.paypal.captures, 1);
});

test('a price in the link counts for nothing', async (t) => {
    const shop = await setup(t);
    assert.equal(packOf('GEMS50_0.01'), 'GEMS50');
    const id = await shop.buy('GEMS50_0.01');
    assert.equal(shop.paypal.order().purchase_units[0].amount.value, '50.00');
    assert.equal((await shop.complete(id)).gems, 13500);
});

test('orders that make no sense are refused before PayPal is asked', async (t) => {
    const shop = await setup(t);
    const refused = async (username, sku) => (await shop.ask('/shop/orders', { username, sku })).error;
    assert.equal(await refused('bob', 'GEMS99'), 'unknownpack');
    assert.equal(await refused('bob', 'toString'), 'unknownpack');
    assert.equal(await refused('bob', { GEMS10: 1 }), 'unknownpack');
    assert.equal(await refused('nobody', 'GEMS10'), 'unknownuser');
    assert.equal(await refused({}, 'GEMS10'), 'unknownuser');
    assert.equal(await refused('', 'GEMS10'), 'unknownuser');
    assert.equal(await refused('guestabcd1234', 'GEMS10'), 'guest');
    assert.equal((await shop.ask('/shop/orders', '{oops')).error, 'badrequest');
    assert.equal((await shop.ask('/shop/orders', 'null')).error, 'badrequest');
    assert.equal((await shop.ask('/shop/orders', { username: 'x'.repeat(5000), sku: 'GEMS10' })).error, 'badrequest');
    assert.deepEqual(shop.paypal.calls, []);
});

test('an order that is not approved, or not ours, gives nothing', async (t) => {
    const shop = await setup(t);
    const { id } = await shop.ask('/shop/orders', { username: 'BOB', sku: 'GEMS10' });
    assert.equal((await shop.complete(id)).status, 'notapproved');
    assert.equal((await shop.complete('ORDER99999')).error, 'unknownorder');
    assert.equal((await shop.complete('..%2F..%2Fx')).error, 'unknownorder');
    assert.equal(shop.gems(), 0);
    // approved after all
    shop.paypal.approve(id);
    assert.equal((await shop.complete(id)).status, 'credited');
    assert.equal(shop.gems(), 2000);
});

test('a declined payment can be tried again with another card', async (t) => {
    const shop = await setup(t);
    const id = await shop.buy('GEMS10');
    shop.paypal.fail = (method, path) => path.endsWith('/capture') && { status: 422, json: { details: [{ issue: 'INSTRUMENT_DECLINED' }] } };
    assert.equal((await shop.complete(id)).status, 'declined');
    assert.deepEqual([shop.gems(), shop.open()], [0, []]);
    shop.paypal.fail = () => null;
    assert.equal((await shop.complete(id)).status, 'credited');
    assert.equal(shop.gems(), 2000);
});

test('a payment whose answer was lost is found again', async (t) => {
    const shop = await setup(t);
    const id = await shop.buy('GEMS30');
    shop.paypal.fail = (method, path) => path.endsWith('/capture') && 'lost';
    assert.equal((await shop.complete(id)).status, 'checking');
    assert.deepEqual([shop.gems(), shop.open()], [0, [id]]);
    await shop.later(1000);
    assert.equal(shop.gems(), 6500);
    await shop.later(1000);
    assert.equal(shop.gems(), 6500);
    assert.equal(shop.paypal.captures, 1);
    assert.equal((await shop.complete(id)).status, 'credited');
});

test('PayPal down: the payment is asked for again, but not long after the buyer left', async (t) => {
    const shop = await setup(t);
    const [first, second] = [await shop.buy('GEMS10'), await shop.buy('GEMS30')];
    shop.paypal.fail = () => ({ status: 503 });
    assert.equal((await shop.complete(first)).status, 'checking');
    await shop.later(5 * 60 * 1000);
    assert.equal(shop.record(first).status, 'paying');
    shop.paypal.fail = () => null;
    await shop.later(5 * 60 * 1000);
    assert.equal(shop.gems(), 2000, 'paid when PayPal was back');

    shop.paypal.fail = () => ({ status: 503 });
    await shop.complete(second);
    shop.paypal.fail = () => null;
    await shop.later(2 * 60 * 60 * 1000);
    assert.equal(shop.record(second).status, 'closed');
    assert.equal(shop.paypal.captures, 1, 'not charged two hours later');
    assert.equal((await shop.complete(second)).status, 'closed');
});

test('a payment PayPal has to clear first gives its gems when it has, or none', async (t) => {
    const shop = await setup(t);
    shop.paypal.captureStatus = 'PENDING';
    const [clears, bounces] = [await shop.buy('GEMS10'), await shop.buy('GEMS50')];
    for (const id of [clears, bounces]) assert.equal((await shop.complete(id)).status, 'pending');
    const payment = (id) => shop.paypal.orders.get(id).purchase_units[0].payments.captures[0];
    await shop.later(1000);
    assert.equal(shop.gems(), 0);
    payment(clears).status = 'COMPLETED';
    payment(bounces).status = 'DECLINED';
    await shop.later(3 * 24 * 60 * 60 * 1000);
    assert.equal(shop.gems(), 2000);
    assert.deepEqual([shop.record(bounces).status, shop.open()], ['closed', []]);
});

test('the database failing at the last step does not lose or double the gems', async (t) => {
    const shop = await setup(t);
    const id = await shop.buy('GEMS10');
    shop.db.fail = (name, calls) => name === 'batch' && calls.some(([call]) => call === 'incrementField');
    assert.equal((await shop.complete(id)).error, 'failed');
    assert.equal(shop.gems(), 0);
    shop.db.fail = () => false;
    await shop.later(1000);
    await shop.later(60 * 60 * 1000);
    assert.equal(shop.gems(), 2000);
    assert.equal(shop.paypal.captures, 1);
});

test('no payment is taken if the order could not be put on the open list first', async (t) => {
    const shop = await setup(t);
    const id = await shop.buy('GEMS10');
    shop.db.fail = (name) => name === 'batch';
    assert.equal((await shop.complete(id)).error, 'failed');
    assert.equal(shop.paypal.captures, 0);
});

test('paid, but the gems cannot be given: kept for an admin', async (t) => {
    const shop = await setup(t);
    const [gone, less] = [await shop.buy('GEMS10'), await shop.buy('GEMS50')];
    shop.paypal.charge = '0.01';
    assert.equal((await shop.complete(less)).status, 'review');
    shop.paypal.charge = null;
    shop.db.ops.remove('user', 'bob');
    assert.equal((await shop.complete(gone)).status, 'review');
    assert.equal(shop.db.ops.getRecord('user', 'bob'), null, 'no record made for a deleted account');
    await shop.later(24 * 60 * 60 * 1000);
    assert.equal(shop.open().length, 2, 'not touched again');

    const shown = () => console.info.mock.calls.map((c) => c.arguments[0]).join('\n');
    await gemOrders([]);
    assert.match(shown(), /NEEDS ATTENTION: PayPal took 0\.01 USD, not 50\.00 USD/);
    assert.match(shown(), /NEEDS ATTENTION: there is no such account/);
    await gemOrders(['done', gone]);
    await gemOrders(['done', less]);
    assert.deepEqual(shop.open(), []);
});

test('a refunded payment takes its gems back, once', async (t) => {
    const shop = await setup(t);
    const id = await shop.buy('GEMS10');
    const said = () => console.info.mock.calls.at(-1).arguments[0];
    await gemOrders(['refund', id]);
    assert.match(said(), /no gems to take back: it is created/);
    await shop.complete(id);
    await gemOrders(['refund', 'PAY' + id]);
    assert.match(said(), /nothing was done: PayPal says .* COMPLETED/);
    assert.equal(shop.gems(), 2000);

    shop.paypal.orders.get(id).purchase_units[0].payments.captures[0].status = 'REFUNDED';
    await gemOrders(['refund', 'PAY' + id]); // as PayPal shows it
    assert.deepEqual([shop.gems(), shop.record(id).status], [0, 'refunded']);
    await gemOrders(['refund', id, 'force']);
    assert.match(said(), /no gems to take back: it is refunded/);
    assert.equal((await shop.complete(id)).status, 'refunded', 'nor are they given again');
    assert.equal(shop.gems(), 0);
    assert.match(JSON.stringify(await DBLogic.loadUserEmailAndNotices('bob')), /taken off your account/);
    await gemOrders(['refund', 'NOSUCHORDER']);
    assert.match(said(), /no order or transaction/);
});

test('a refund made in PayPal is found by itself, within a day', async (t) => {
    const shop = await setup(t);
    const DAY = 24 * 60 * 60 * 1000;
    const [id, other] = [await shop.buy('GEMS10'), await shop.buy('GEMS30')];
    await shop.complete(id);
    await shop.complete(other);
    const capture = (order) => shop.paypal.orders.get(order).purchase_units[0].payments.captures[0];
    const nextDay = async () => {
        t.mock.timers.setTime(Date.now() + DAY);
        await checkPaidOrders();
    };
    await nextDay();
    assert.equal(shop.gems(), 8500, 'nothing was refunded');
    // asked once a day, not at every check
    const asked = shop.paypal.calls.length;
    await checkPaidOrders();
    assert.equal(shop.paypal.calls.length, asked);

    capture(id).status = 'REFUNDED';
    capture(other).status = 'PARTIALLY_REFUNDED';
    await nextDay();
    assert.deepEqual([shop.gems(), shop.record(id).status, shop.record(other).status], [6500, 'refunded', 'credited']);
    // a partial one is left to an admin, who is told once
    await nextDay();
    const told = console.error.mock.calls.filter((c) => /NEEDS ATTENTION/.test(c.arguments[0]));
    assert.equal(told.length, 1);
    assert.match(told[0].arguments[0], new RegExp('PARTIALLY_REFUNDED.*gemorders refund ' + other + ' force'));
    assert.equal(shop.gems(), 6500);

    // PayPal takes no refunds after 180 days: it is no longer asked
    capture(other).status = 'COMPLETED';
    t.mock.timers.setTime(Date.now() + 200 * DAY);
    const before = shop.paypal.calls.length;
    await checkPaidOrders();
    assert.equal(shop.paypal.calls.length, before);
    assert.deepEqual(shop.db.ops.setMembers('paidGemOrders', null), []);
});

test('PayPal down while looking for refunds: tried again the next day, and the others still are', async (t) => {
    const shop = await setup(t);
    const DAY = 24 * 60 * 60 * 1000;
    const [id, other] = [await shop.buy('GEMS10'), await shop.buy('GEMS30')];
    for (const order of [id, other]) {
        await shop.complete(order);
        shop.paypal.orders.get(order).purchase_units[0].payments.captures[0].status = 'REFUNDED';
    }
    shop.paypal.fail = (method, path) => path.endsWith('PAY' + id) && { status: 503 };
    t.mock.timers.setTime(Date.now() + DAY);
    await checkPaidOrders();
    assert.deepEqual([shop.record(id).status, shop.record(other).status], ['credited', 'refunded']);
    shop.paypal.fail = () => null;
    t.mock.timers.setTime(Date.now() + DAY);
    await checkPaidOrders();
    assert.equal(shop.record(id).status, 'refunded');
    assert.equal(shop.gems(), 0);
});

test('gems of a chargeback are taken back on request, but not below 0', async (t) => {
    const shop = await setup(t);
    const [id, gone] = [await shop.buy('GEMS10'), await shop.buy('GEMS10')];
    await shop.complete(id);
    assert.equal((await DBLogic.loadPlayerUserInfo('bob', {}))[0], '2100');
    shop.db.ops.setFields('user', 'bob', { gems: 500 }); // the rest is spent
    shop.paypal.fail = () => ({ status: 503 });
    await gemOrders(['refund', id]);
    assert.match(console.error.mock.calls.at(-1).arguments[0], /nothing was done.*refund ORDER\d+ force/);
    assert.equal(shop.record(id).status, 'credited');
    await gemOrders(['refund', id, 'force']);
    assert.equal((await DBLogic.loadPlayerUserInfo('bob', {}))[0], '0');
    assert.equal(shop.gems(), 0, 'nothing is owed later');

    shop.paypal.fail = () => null;
    await shop.complete(gone);
    await new Promise((r) => setTimeout(r, 20)); // (the notice is saved)
    shop.db.ops.remove('user', 'bob');
    await gemOrders(['refund', gone, 'force']);
    assert.equal(shop.record(gone).status, 'refunded');
    assert.equal(shop.db.ops.getRecord('user', 'bob'), null, 'no record made for a deleted account');
});

test('an order is deleted if nobody pays it, but never once a payment is asked for', async (t) => {
    const shop = await setup(t);
    // by order: whether it is set to be deleted
    const expiring = () => {
        const set = {};
        for (const [name, collection, id] of shop.db.batches.flat())
            if (collection === 'gemOrder' && (name === 'expire' || name === 'keep')) set[id] = name === 'expire';
        return set;
    };
    const [paid, declined] = [await shop.buy('GEMS10'), await shop.buy('GEMS10')];
    assert.deepEqual(expiring(), { [paid]: true, [declined]: true });
    await shop.complete(paid);
    shop.paypal.fail = (method, path) => path.endsWith('/capture') && 'lost';
    await shop.complete(declined);
    assert.deepEqual(expiring(), { [paid]: false, [declined]: false });
    shop.paypal.fail = (method, path) => path.endsWith('/capture') && { status: 422, json: { details: [{ issue: 'INSTRUMENT_DECLINED' }] } };
    await shop.complete(declined);
    assert.deepEqual(expiring(), { [paid]: false, [declined]: true });
});

test('orders made in the sandbox are left alone once the shop is live', async (t) => {
    const shop = await setup(t);
    const id = await shop.buy('GEMS10');
    shop.paypal.fail = (method, path) => path.endsWith('/capture') && 'lost';
    await shop.complete(id);
    const before = shop.paypal.calls.length;
    MainConfig.paypal_mode = 'live';
    await shop.later(1000);
    assert.equal(shop.paypal.calls.length, before);
    assert.equal(shop.gems(), 0);
});

test('an expired PayPal token is replaced', async (t) => {
    const shop = await setup(t);
    let refused = false;
    shop.paypal.fail = (method, path) => {
        if (refused || !path.startsWith('/v2')) return null;
        refused = true;
        return { status: 401 };
    };
    assert.equal((await shop.complete(await shop.buy('GEMS10'))).status, 'credited');
});

test('the shop is closed without PayPal settings, and takes no new orders while shutting down', async (t) => {
    const lifecycle = { isRunning: true };
    const shop = await setup(t, { lifecycle });
    const id = await shop.buy('GEMS10');
    lifecycle.isRunning = false;
    assert.equal((await shop.ask('/shop/orders', { username: 'bob', sku: 'GEMS10' })).error, 'closed');
    assert.equal((await shop.complete(id)).status, 'credited');
    lifecycle.isRunning = true;
    MainConfig.paypal_client_secret = '';
    assert.deepEqual(await shop.ask('/shop'), { http: 503, error: 'closed' });
});

test('the secret is never sent to the page or logged', async (t) => {
    const shop = await setup(t, { config: { paypal_client_secret: 'TOP-SECRET' } });
    shop.paypal.fail = (method, path) => path.includes('oauth2') && { status: 401 };
    MainConfig.paypal_client_id = 'another'; // (not the token kept from before)
    const answers = [await shop.ask('/shop'), await shop.ask('/shop/orders', { username: 'bob', sku: 'GEMS10' })];
    assert.equal(answers[1].error, 'failed');
    const logged = ['log', 'info', 'warn', 'error'].flatMap((l) => console[l].mock.calls.map((c) => c.arguments.join(' ')));
    assert.doesNotMatch(JSON.stringify(answers) + logged.join('\n'), /TOP-SECRET/);
});

test('one address can only make so many requests', async (t) => {
    const shop = await setup(t);
    let last;
    for (let i = 0; i < 31; i++) last = await shop.ask('/shop/orders', { username: 'bob', sku: 'GEMS99' });
    assert.deepEqual([last.http, last.error], [429, 'toomany']);
});

test('other addresses and methods are not the shop\'s', async (t) => {
    const shop = await setup(t);
    assert.equal((await shop.ask('/shopping')).text, 'not the shop');
    assert.equal((await shop.ask('/shop/other')).http, 404);
    assert.equal((await shop.ask('/shop/orders')).http, 405);
    assert.equal((await shop.ask('/shop/orders', undefined, 'OPTIONS')).http, 204);
});
