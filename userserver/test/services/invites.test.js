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


import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setMainConfig } from '../../js/core/context.js';
import { withDefaults } from '../../js/app/config.js';
import { inviteLink } from '../../js/services/invites.js';

const linkWith = (config) => {
    setMainConfig(withDefaults({ port: 1, ...config }));
    return inviteLink('ABCDEFGH23');
};

test('invite links open the Godot web build, or the page set in client_url', () => {
    assert.equal(linkWith({}), 'https://www.landofmana.com/play-godot/index.html?invite=ABCDEFGH23');
    assert.equal(linkWith({ client_url: 'https://example.com/game/' }), 'https://example.com/game/?invite=ABCDEFGH23');
    // its name in older config files
    assert.equal(linkWith({ invite_url: 'https://example.com/old/' }), 'https://example.com/old/?invite=ABCDEFGH23');
    assert.equal(linkWith({ client_url: 'https://example.com/?lang=en' }), 'https://example.com/?lang=en&invite=ABCDEFGH23');
});
