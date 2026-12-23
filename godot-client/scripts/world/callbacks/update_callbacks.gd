# This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2023-2026 Joshua Langley and contributors
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, version 3 of the License.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program. See the LICENSE file in the project root,
# or <https://www.gnu.org/licenses/>.

class_name UpdateCallbacks
extends WorldModule
## Changes to an entity's look, and blocks being carried. Port of
## client/js/clientcallback/clientcallbacksupdates.js.


func on_set_sprite(d: Array) -> void:
	var e = entities.get(Types.to_int(d[0]))
	if e == null:
		return
	if e is Player:
		e.set_sprite_by_index(0, Types.to_int(d[1]))
		e.set_sprite_by_index(1, Types.to_int(d[2]))
	else:
		var def = GameData.get_sprite(GameData.get_appearance_sprite(Types.to_int(d[1])))
		if def:
			e.set_sprite(def)


## WC_BLOCK_MODIFY: [entityId, type (0 pickup, 1 place), blockId]
func on_block_modify(d: Array) -> void:
	var e = entities.get(Types.to_int(d[0]))
	var b = entities.get(Types.to_int(d[2]))
	if e == null or b == null or not (e is Player):
		return
	if Types.to_int(d[1]) == 0:
		e.holding_block = b
	else:
		e.holding_block = null
