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

// Node kinds (shared/data/nodes.json): one kind per kind of node -- Coal,
// Campfire, Chest (99)... Each has a display name, the sprite the clients
// draw it with, and optionally its drop table ({itemKind: chance}) and the tool
// it takes to harvest it (weaponType: "hammer" for ore; none: no tool). A node's
// level is separate: it sets harvest time and loot scaling, not its kind.
import NodesJSON from '../../shared/data/nodes.json' with { type: 'json' };

const Kinds = {};
for (const data of NodesJSON) Kinds[data.kind] = data;

const isNode = function (kind) {
    return !!Kinds[kind];
};

export { Kinds, isNode };
export default { Kinds, isNode };
