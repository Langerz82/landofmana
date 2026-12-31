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

// What must not get into the logs (shared/server/redact.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hideSecrets, redact } from '../../shared/server/redact.js';

test('the server\'s own secrets are stripped wherever they are', () => {
    const secret = 'long "random" \\ value';
    const config = { user_password: secret, redis_password: 'short', world_name: 'World' };
    assert.equal(redact(secret), secret);
    hideSecrets([secret, 'short', '', undefined]);
    assert.equal(redact('password is ' + secret + '!'), 'password is [REDACTED]!');
    assert.deepEqual(JSON.parse(redact(JSON.stringify(config))), { ...config, user_password: '[REDACTED]' });
    // ... also in a packet, where nothing says what it is
    assert.equal(redact(JSON.stringify([100, 'World', secret, 'na1'])), '[100,"World","[REDACTED]","na1"]');
});

test('player password material is stripped as before', () => {
    const line = 'login ' + JSON.stringify({ name: 'bob', hash: 'abc', salt: 'def' }) + ' VTJGc2RHVmtYabc123==';
    assert.equal(redact(line), 'login {"name":"bob","hash":"[REDACTED]","salt":"[REDACTED]"} [REDACTED]');
});
