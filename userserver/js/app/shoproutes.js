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


// The gem shop's web requests, on the port players connect to: made by
// client/paypal.html, answered with JSON. What they do is in services/gemshop.js.
//
//   GET  /shop                       { clientId, currency, packs }
//   POST /shop/orders                { username, sku } -> { id }
//   POST /shop/orders/<id>/complete  -> { status, username, gems }
//
// An error is { error }: a code the page has a text for.

import { allowShopRequestFrom } from '../user/limits.js';
import { completeGemOrder, createGemOrder, shopInfo, shopIsOpen } from '../services/gemshop.js';
import { PAYPAL_ORDER_ID_RE, PayPalError } from '../services/paypal.js';

const MAX_BODY_BYTES = 1024;
const COMPLETE_RE = /^\/shop\/orders\/([^/]+)\/complete$/;

const HEADERS = {
    // The game's page is on another port or host. Nothing here depends on who is
    // asking (no cookies, no login), so any page may.
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
};

function answer(res, status, body) {
    res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
}

// The request's JSON object, or null if it isn't one or is too long.
async function readBody(req) {
    const chunks = [];
    let size = 0;
    // (the connection is still needed for the answer)
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) return null;
        chunks.push(chunk);
    }
    try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        return body && typeof body === 'object' ? body : null;
    } catch (err) {
        return null;
    }
}

async function handle(req, res, path, lifecycle, address) {
    if (req.method === 'OPTIONS') {
        res.writeHead(204, HEADERS);
        res.end();
        return;
    }
    const orderId = COMPLETE_RE.exec(path)?.[1];
    const method = path === '/shop' ? 'GET' : 'POST';
    if (path !== '/shop' && path !== '/shop/orders' && !orderId) return answer(res, 404, { error: 'notfound' });
    if (req.method !== method) return answer(res, 405, { error: 'notfound' });
    // Shutting down: no new orders, but one already approved is still completed.
    if (!shopIsOpen() || (!lifecycle.isRunning && !orderId)) return answer(res, 503, { error: 'closed' });
    if (path === '/shop') return answer(res, 200, shopInfo());

    if (!allowShopRequestFrom(address)) return answer(res, 429, { error: 'toomany' });
    if (orderId) {
        const result = PAYPAL_ORDER_ID_RE.test(orderId) ? await completeGemOrder(orderId) : null;
        return result ? answer(res, 200, result) : answer(res, 404, { error: 'unknownorder' });
    }
    const body = await readBody(req);
    if (!body) return answer(res, 400, { error: 'badrequest' });
    const result = await createGemOrder(body.username, body.sku);
    answer(res, result.error ? 400 : 200, result);
}

// For WebsocketServer.onHttpRequest(): whether the request was for the shop.
export function shopRoutes(lifecycle) {
    return (req, res, address = req.socket.remoteAddress) => {
        const path = req.url.split('?', 1)[0];
        if (path !== '/shop' && !path.startsWith('/shop/')) return false;
        handle(req, res, path, lifecycle, address).catch((err) => {
            console.error('Gem shop: ' + req.method + ' ' + path + ': ' +
                (err instanceof PayPalError ? err.message : (err && err.stack) || err));
            if (!res.headersSent) answer(res, 502, { error: 'failed' });
        });
        return true;
    };
}
