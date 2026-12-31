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

// The limits per address (user/limits.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setMainConfig } from '../../js/core/context.js';
import { withDefaults } from '../../js/app/config.js';
import { newAccounts, newGuests, resets, shopRequests } from '../../js/user/limits.js';

test('one IPv6 network has one allowance, and so has an IPv4 address however it is written', () => {
    setMainConfig(withDefaults({ port: 1, max_accounts_per_ip_per_hour: 3, max_guests_per_ip_per_hour: 3 }));
    for (const [name, limit] of Object.entries({ newAccounts, newGuests, resets, shopRequests })) {
        const allow = (address) => limit.take(address);
        let n = 0;
        while (allow('2001:db8:9:9::' + (n + 1).toString(16)) && n < 100) n++;
        assert.ok(n >= 3 && n <= 30, name + ': ' + n);
        assert.ok(!allow('2001:db8:9:9:1:2:3:4'), name);
        assert.ok(allow('2001:db8:9:a::1'), name + ': another network');
        while (allow('9.9.9.9'));
        assert.ok(!allow('::ffff:9.9.9.9'), name);
    }
});
