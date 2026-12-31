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


func on_set_sprite(p: Dictionary) -> void:
	var e = entities.get(p.id)
	if e == null:
		return
	if e is Player:
		e.set_sprite_by_index(0, p.sprite0)
		e.set_sprite_by_index(1, p.sprite1)
	else:
		var def = GameData.get_sprite(GameData.get_appearance_sprite(p.sprite0))
		if def:
			e.set_sprite(def)


func on_block_modify(p: Dictionary) -> void:
	var e = entities.get(p.id)
	var b = entities.get(p.block)
	if e == null or b == null or not (e is Player):
		return
	if p.action == 0:
		e.holding_block = b
	else:
		e.holding_block = null
