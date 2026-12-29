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


// PayPal's Orders API (v2), as far as the gem shop needs it (gemshop.js): make an
// order, take the payment of one the buyer approved, look one up.
//   https://developer.paypal.com/docs/api/orders/v2/
//
// Settings (app/config.js): paypal_client_id, paypal_client_secret, paypal_mode.

import { MainConfig } from '../core/context.js';

const API_URLS = {
    sandbox: 'https://api-m.sandbox.paypal.com',
    live: 'https://api-m.paypal.com'
};
const TIMEOUT_MS = 15 * 1000;
// A token is replaced this long before it runs out.
const TOKEN_MARGIN_MS = 60 * 1000;

// refused: PayPal said no, for the reason in `issue` ('INSTRUMENT_DECLINED'...).
// Otherwise it isn't known whether PayPal did what was asked: no answer, or an
// error of its own.
export class PayPalError extends Error {
    constructor(message, { refused = false, issue = '' } = {}) {
        super(message);
        this.refused = refused;
        this.issue = issue;
    }
}

export const paypalConfigured = () => !!(MainConfig.paypal_client_id && MainConfig.paypal_client_secret);

let token = null; // { key, value, expires }

// The answer's status and JSON ({} if it has none).
async function request(path, options) {
    try {
        const response = await fetch(API_URLS[MainConfig.paypal_mode] + path, {
            ...options,
            signal: AbortSignal.timeout(TIMEOUT_MS)
        });
        const text = await response.text();
        let json = {};
        try {
            json = JSON.parse(text) || {};
        } catch (err) {
            // (an error page)
        }
        return { status: response.status, ok: response.ok, json };
    } catch (err) {
        throw new PayPalError('no answer from PayPal: ' + ((err.cause && err.cause.message) || err.message));
    }
}

async function accessToken() {
    const { paypal_client_id: id, paypal_client_secret: secret, paypal_mode: mode } = MainConfig;
    const key = mode + '|' + id;
    if (token && token.key === key && Date.now() < token.expires) return token.value;
    const { ok, status, json } = await request('/v1/oauth2/token', {
        method: 'POST',
        headers: {
            Authorization: 'Basic ' + Buffer.from(id + ':' + secret).toString('base64'),
            'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: 'grant_type=client_credentials'
    });
    if (!ok || typeof json.access_token !== 'string') {
        throw new PayPalError(
            'PayPal did not accept paypal_client_id / paypal_client_secret for "' + mode + '" (HTTP ' + status + ')'
        );
    }
    token = { key, value: json.access_token, expires: Date.now() + (Number(json.expires_in) || 0) * 1000 - TOKEN_MARGIN_MS };
    return token.value;
}

// requestId: PayPal does what a repeated call with the same one asks only once.
async function call(method, path, { body, requestId } = {}) {
    const send = async () =>
        request(path, {
            method,
            headers: {
                Authorization: 'Bearer ' + (await accessToken()),
                'Content-Type': 'application/json',
                Prefer: 'return=representation',
                ...(requestId ? { 'PayPal-Request-Id': requestId } : {})
            },
            body: body && JSON.stringify(body)
        });
    let answer = await send();
    if (answer.status === 401) {
        token = null; // withdrawn early: once more with a new one
        answer = await send();
    }
    const { ok, status, json } = answer;
    if (ok) return json;
    const issue = String(json.details?.[0]?.issue || json.name || '');
    throw new PayPalError('PayPal answered HTTP ' + status + ' ' + issue + ' (debug id ' + (json.debug_id || '-') + ')', {
        // (401, 403: our settings. 409, 429: busy.)
        refused: status === 400 || status === 404 || status === 422,
        issue
    });
}

// Makes an order for the buyer to approve: its id.
export async function createPayPalOrder({ price, currency, description, customId, requestId }) {
    const amount = { currency_code: currency, value: price };
    const order = await call('POST', '/v2/checkout/orders', {
        requestId,
        body: {
            intent: 'CAPTURE',
            purchase_units: [{
                custom_id: customId,
                description,
                amount: { ...amount, breakdown: { item_total: amount } },
                items: [{ name: description, quantity: '1', category: 'DIGITAL_GOODS', unit_amount: amount }]
            }],
            application_context: {
                brand_name: MainConfig.server_name,
                shipping_preference: 'NO_SHIPPING',
                user_action: 'PAY_NOW'
            }
        }
    });
    if (typeof order.id !== 'string' || !PAYPAL_ORDER_ID_RE.test(order.id)) throw new PayPalError('PayPal gave no order id');
    return order.id;
}

export const PAYPAL_ORDER_ID_RE = /^[A-Za-z0-9-]{8,40}$/;

const orderPath = (id) => '/v2/checkout/orders/' + encodeURIComponent(id);

// Takes the payment of an approved order: the order.
export const capturePayPalOrder = (id, requestId) => call('POST', orderPath(id) + '/capture', { body: {}, requestId });

export const getPayPalOrder = (id) => call('GET', orderPath(id));

// A payment that was taken, by its own id (PayPal's "transaction ID"): { status,
// orderId }. orderId is '' if PayPal doesn't say.
export async function getPayPalPayment(id) {
    const payment = await call('GET', '/v2/payments/captures/' + encodeURIComponent(id));
    return {
        status: String(payment.status || ''),
        orderId: String(payment.supplementary_data?.related_ids?.order_id || '')
    };
}

// The payment in an order: { id, status, currency, value }, or null if none was
// tried. After a refused one the buyer may try again, so the best one counts.
export function paymentOf(order) {
    const captures = (order.purchase_units || []).flatMap((unit) => unit.payments?.captures || []);
    const best = ['COMPLETED', 'PENDING'].map((s) => captures.find((c) => c.status === s)).find(Boolean) || captures.at(-1);
    if (!best) return null;
    return { id: String(best.id), status: best.status, currency: best.amount?.currency_code, value: best.amount?.value };
}
