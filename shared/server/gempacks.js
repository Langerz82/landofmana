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


// The gem packs sold in the shop: what each costs and how many gems it gives.
// Only the userserver decides either (userserver/js/services/gemshop.js); the
// clients' shop windows show the same list (client/debug.html #shopSKU,
// godot-client gem_shop_window.gd), and client/test/app/gempacks.test.js compares them.

export const CURRENCY = 'USD';

// price: as PayPal wants it, text with two decimals.
export const GEM_PACKS = {
    GEMS10: { price: '10.00', gems: 2000 },
    GEMS30: { price: '30.00', gems: 6500 },
    GEMS50: { price: '50.00', gems: 13500 }
};
