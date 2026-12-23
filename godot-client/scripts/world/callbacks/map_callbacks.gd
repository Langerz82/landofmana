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

class_name MapCallbacks
extends WorldModule
## The game server's messages about changing maps. Port of
## client/js/clientcallback/clientcallbacksmap.js.


func on_teleport_map(d: Array) -> void:
	var map_id := Types.to_int(d[0])
	var status := Types.to_int(d[1])
	var tx := Types.to_int(d[2])
	var ty := Types.to_int(d[3])
	var portal_id := Types.to_int(d[4]) if d.size() > 4 else -1
	# status 2 (placed on the new map) only counts once the player stands on it (below): until then the
	# player stays frozen (freeze_for_teleport(), Player.stop())
	if status != 2:
		world.map_status = status
	var p := player
	if status == -1:
		# The server refused the transition and keeps us on map `map_id` (the map we were on):
		# go back to it if another map was already loaded.
		if world.prev_map != null and world.prev_map.map_index == map_id and current_map != world.prev_map:
			world.teleport.use_map(world.prev_map)
		world.teleport.pending_request = null
		world.map_index = map_id
		world.map_status = 2
		p.force_stop()
		p.clear_target()
		p.freeze = false
		p.suppress_teleport_check = false
		world.doors.refused_pos = Vector2(p.x, p.y)
		if hud:
			hud.set_loading(false)
			hud.set_blackout(false)
		return
	if status == 1:
		# Also covers map changes the server starts (e.g. revive at a spawn).
		world.teleport.reveal_token += 1
		if hud:
			hud.set_blackout(true)
		world.movement.freeze_for_teleport()     # also covers map changes the server starts itself (e.g. a respawn)
		p.force_stop()
		world.map_index = map_id
		p.map_index = map_id
		p.clear_target()
		world.init_player(false)
		p.freeze = true
		world.doors.teleport_orientation = -1
		if world.prev_map != null and portal_id >= 0 and portal_id < world.prev_map.doors.size():
			p.orientation = world.prev_map.doors[portal_id].orientation
			p.suppress_teleport_check = true
			world.doors.teleport_orientation = p.orientation
		world.clear_entities()
		client.send_teleport_map(map_id, 1, tx, ty, -1)
	elif status == 2:
		p.set_pos_spawn(tx, ty)
		world.add_entity(p)
		world.map_status = 2
		p.force_stop()
		p.freeze = false
		p.suppress_teleport_check = false
		# also after a warp or respawn that lands on a door, with the orientation the player arrived with
		world.doors.arrival_door = current_map.get_door(p.x, p.y) if current_map != null else null
		world.doors.arrival_orientation = world.doors.teleport_orientation if world.doors.teleport_orientation >= 0 else p.orientation
		world.doors.teleport_orientation = -1
		# Movement keys held through the teleport (or pressed while it was loading, when key input is ignored)
		# keep moving the player straight away -- the most recently pressed one. While they stay held the arrival
		# door stays inactive (see arrival_until_release), so the key that walked the player in can't send them
		# straight back.
		var held := world.player_input.held_direction()
		world.doors.arrival_until_release = world.doors.arrival_door != null and held != Types.Orientation.NONE
		if held != Types.Orientation.NONE:
			p.key_input(held, true)
		else:
			# No movement key held now that the teleport has finished (e.g. it was let go while the next section
			# was loading): make sure the player stands still -- no walk left over from before the teleport and
			# no queued move retry starting one.
			p.cancel_move_retry()
			p.key_move = false
			p.stop_key_move = false
			p.move_orientation = 0
			p.force_stop()
		world.started = true
		if audio:
			audio.play_map_music(world.map_index)
		if hud:
			hud.set_loading(false)
		world.teleport.reveal_map()
