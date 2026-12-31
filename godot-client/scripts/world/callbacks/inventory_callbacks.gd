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


func on_gold(p: Dictionary) -> void:
	var before := int(player.gold[0]) + int(player.gold[1])
	player.gold = [p.gold, p.bankGold]
	# Gold gained (not just moved between inventory and bank).
	if int(player.gold[0]) + int(player.gold[1]) > before and audio:
		audio.play_sound("gold")
	player.gems = p.gems
	data.set_gold(player.gold[0], player.gold[1], player.gems)
	if hud:
		hud.update_bars(player)


func on_item_slot(p: Dictionary) -> void:
	data.apply_item_slot(p.store, p.count, p.items)
	if p.store == PlayerData.Store.EQUIPMENT:
		world.callbacks.player_state.update_weapon()


func on_harvest(p: Dictionary) -> void:
	var e = entities.get(p.id)
	if e == null or not (e is Player):
		return
	if p.action == 1:
		if e.fsm != "HARVEST":
			e.look_at_tile(p.x, p.y)
			e.harvest_on("")
		if e == player and p.duration != null:
			player.harvest_duration = p.duration
	elif p.action == 2:
		if e != player:   # (our own player's force_stop() ends its harvest itself)
			e.end_harvest()
		e.force_stop()
