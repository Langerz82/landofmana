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

extends "res://tests/npc_dialogue_test.gd"
## Map changes show a solid black screen from the moment the teleport starts
## until the new map is loaded and the server has placed the player on it.
## Run: godot res://tests/map_transition_test.tscn [-- --shots=DIR]


func watch_teleport(label: String, start: Callable) -> void:
	var saw_black := false
	var leaked := 0          # frames showing the world before the teleport finished
	var black_after := 0     # frames still black after it finished
	start.call()
	check("%s: black right away" % label, hud.is_blacked_out())
	await RenderingServer.frame_post_draw
	await shot("transition_%s_black" % label)
	var t := Time.get_ticks_msec()
	while Time.get_ticks_msec() - t < 10000:
		await get_tree().process_frame
		var done: bool = world.map_status >= 2 and world.started
		if hud.is_blacked_out():
			saw_black = true
			if done:
				black_after += 1
		elif not done:
			leaked += 1
		if done and not hud.is_blacked_out():
			break
	check("%s: stayed black while loading" % label, saw_black and leaked == 0, "leaked %d frames" % leaked)
	check("%s: map shown once placed" % label, not hud.is_blacked_out() and black_after <= 3, "black %d frames after" % black_after)
	await wait(300)
	await shot("transition_%s_after" % label)


## A door of the current map that leads to another one, with the player walked up
## to it: the server refuses a door the player isn't at.
func walk_to_door():
	for d in world.current_map.doors:
		if d.tmap == world.map_index:
			continue
		var r: Rect2i = d.rect
		var x: int = r.position.x + 8
		var y: int = r.position.y + 8 - Constants.G_TILESIZE   # the tile above it
		world.click(x, y)
		check("walk up to the door", await until(func(): return world.player.x == x and world.player.y == y, 10000),
			"at %d,%d, going to %d,%d" % [world.player.x, world.player.y, x, y])
		return d
	return null


## A teleport while another map is still loading: only the second one counts.
func replaced_teleport() -> void:
	world.warp_to_town()
	await until(func(): return world.map_index == 0 and world.map_status >= 2, 10000)
	var door = await walk_to_door()
	if door == null:
		return
	var other := 100 if door.tmap != 100 else 101   # part of map1
	world.teleport.map_cache.erase(other)   # the second one's is kept: it's there first
	world.teleport_maps(other)
	var drawn := {}
	world.teleport_maps(door.tmap, door.tx, door.ty, door.id)
	var t := Time.get_ticks_msec()
	while Time.get_ticks_msec() - t < 5000:
		await get_tree().process_frame
		drawn[world.current_map.map_index] = true
	check("a replaced teleport: its map is never shown", not drawn.has(other), str(drawn.keys()))
	check("and the player is where the second one goes", world.map_status >= 2 and world.map_index == door.tmap
		and world.current_map.map_index == door.tmap, "%d, not %d" % [world.map_index, door.tmap])
	check("both loads are over", world.teleport.map_cache.has(other) and not hud.is_blacked_out())


func run() -> void:
	check("enter world", await until(func(): return world.started and world.map_status >= 2, 15000))
	await wait(300)
	check("login: map shown", not hud.is_blacked_out())
	await watch_teleport("to_town", func(): world.warp_to_town())
	var door = await walk_to_door()
	if door:
		await watch_teleport("through_door", func(): world.teleport_maps(door.tmap, door.tx, door.ty, door.id))
		check("on the door's map", world.map_index == door.tmap, "%d, not %d" % [world.map_index, door.tmap])
	await replaced_teleport()
	_report()
