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

class_name MovementCallbacks
extends WorldModule
## Other entities moving. Port of
## client/js/clientcallback/clientcallbacksmovement.js.


func on_entity_move(d: Array) -> void:
	var time := Types.to_int(d[0])
	var m := Types.to_int(d[1])
	var id := Types.to_int(d[2])
	var o := Types.to_int(d[3])
	var state := Types.to_int(d[4])
	var speed := Types.to_int(d[5])
	var px := Types.to_int(d[6])
	var py := Types.to_int(d[7])
	if world.map_status < 2 or world.map_index != m or m != player.map_index:
		return
	var e = entities.get(id)
	if e == null or e.is_dying or e.is_dead or not (e is EntityMoving):
		return
	if e == player:
		if not (player.x == px and player.y == py):
			player.reset_position(px, py)
			player.set_freeze(Constants.G_ROUNDTRIP)
			client.send_sync_time(Game.unix_ms())
		return
	e.cancel_path_delay()
	e.set_move_rate(speed)
	e.server_move(time, o, state, px, py)


func on_entity_move_path(pkt: Array) -> void:
	var d := pkt.duplicate()
	var time := Types.to_int(d.pop_front())
	var m := Types.to_int(d.pop_front())
	var id := Types.to_int(d.pop_front())
	d.pop_front() # orientation
	d.pop_front() # interrupted
	var speed := Types.to_int(d.pop_front())
	var path: Array = []
	for n in d:
		if n is Array and n.size() >= 2:
			path.append([Types.to_int(n[0]), Types.to_int(n[1])])
	if world.map_status < 2 or world.map_index != m or m != player.map_index or path.is_empty():
		return
	var e = entities.get(id)
	if e == null or e == player or e.is_dying or e.is_dead or not (e is EntityMoving):
		return
	var lock := Constants.G_LATENCY - (Game.world_time() - time) + Constants.G_UPDATE_INTERVAL
	lock = clampi(lock, 0, Constants.G_LATENCY)
	# (this path is newer than any move still waiting for its moment)
	e.cancel_path_delay()
	if e is Player:
		e.cancel_moving_delay()
	e.force_stop()
	e.set_pos(path[0][0], path[0][1])
	var fn := func():
		if not is_instance_valid(e) or e.is_dying or e.is_dead:
			return
		if path.size() < 2:
			return
		if speed > 0:
			e.set_move_rate(speed)
		e.move_along(path)
	if lock == 0:
		fn.call()
	else:
		e.path_delay = Game.after(lock, fn)
