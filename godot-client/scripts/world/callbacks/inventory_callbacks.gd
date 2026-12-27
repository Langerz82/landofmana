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

class_name InventoryCallbacks
extends WorldModule
## Items, gold and harvesting. Port of
## client/js/clientcallback/clientcallbacksinventory.js.


func on_gold(d: Array) -> void:
	var before := int(player.gold[0]) + int(player.gold[1])
	player.gold = [Types.to_int(d[0]), Types.to_int(d[1])]
	# Gold gained (not just moved between inventory and bank).
	if int(player.gold[0]) + int(player.gold[1]) > before and audio:
		audio.play_sound("gold")
	player.gems = Types.to_int(d[2]) if d.size() > 2 else player.gems
	data.set_gold(player.gold[0], player.gold[1], player.gems)
	if hud:
		hud.update_bars(player)


func on_item_slot(d: Array) -> void:
	data.apply_item_slot(d)
	if Types.to_int(d[0]) == PlayerData.Store.EQUIPMENT:
		world.callbacks.player_state.update_weapon()


## WC_HARVEST: [entityId, action (1 start, 2 stop), gx, gy, duration?]
func on_harvest(d: Array) -> void:
	var e = entities.get(Types.to_int(d[0]))
	if e == null or not (e is Player):
		return
	var action := Types.to_int(d[1])
	if action == 1:
		if e.fsm != "HARVEST":
			e.look_at_tile(Types.to_int(d[2]), Types.to_int(d[3]))
			e.harvest_on("")
		if e == player and d.size() > 4:
			player.harvest_duration = Types.to_int(d[4])
	elif action == 2:
		if e != player:   # (our own player's force_stop() ends its harvest itself)
			e.end_harvest()
		e.force_stop()
