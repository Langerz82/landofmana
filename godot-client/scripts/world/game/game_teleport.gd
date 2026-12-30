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

class_name GameTeleport
extends WorldModule
## Going to another map: loading it, asking the server, and showing it. The
## server's answers are handled in callbacks/map_callbacks.gd. Port of
## teleportMaps() in client/js/game/gamemovement.js.

const WARP_PORTAL := -2         # portal id of the admin-only "/warp" command (the server checks)

## Load maps on the main thread. Forced on builds without thread support
## (the default Web export), where Thread.start() never runs the loader.
var sync_map_loading := not can_use_threads()
var loading_threads: Array[Thread] = []   # more than one when a teleport replaces another
var map_cache: Dictionary = {}  # map index -> MapData
var pending_request = null      # the teleport to ask for once its map has loaded
var reveal_token := 0           # cancels a pending reveal when a new teleport starts
var _load_token := 0


func _exit_tree() -> void:
	for thread in loading_threads:
		thread.wait_to_finish()


func teleport_maps(index: int, tx: int = -1, ty: int = -1, portal_id: int = -1) -> void:
	# A map index the map list doesn't have (MapList.flatten) has no map to load.
	if not world.map_list.maps.is_empty() and str(world.map_list.maps.get(index, "")) == "":
		return
	# Matte black from here until the new map is loaded and the server has
	# placed us on it (on_teleport_map status 2 -> reveal_map).
	reveal_token += 1
	if hud:
		hud.set_blackout(true)
	# The player is frozen (player.freeze) from here until the teleport is complete: the destination map has
	# loaded and the player stands on it. map_status stays below 2 until then (on_teleport_map sets it to 2
	# only once the player is placed, or when the server refuses the teleport), and while it is below 2 a stop
	# can't clear the freeze (Player.stop()). Key input and click-to-move are ignored meanwhile.
	world.map_status = 0
	world.movement.freeze_for_teleport()
	if current_map != null:
		world.prev_map = current_map
		if index == current_map.map_index:
			cancel_loading()
			client.send_teleport_map(index, 0, tx, ty, portal_id)
			return
	if hud:
		hud.set_loading(true, "Loading %s..." % world.map_list.maps[index])
	pending_request = [index, tx, ty, portal_id]
	_load_token += 1
	if map_cache.has(index):
		_on_map_loaded(map_cache[index])
		return
	# the game server's version of this map, asked for now if its pushed zip
	# couldn't be used (ClientData); otherwise this build's own file
	var token := _load_token
	await ClientData.ensure_map(world.map_list.maps[index])
	if token != _load_token:
		return   # a newer teleport replaced this one
	if not sync_map_loading:
		var thread := Thread.new()
		if thread.start(_thread_load_map.bind(thread, index, token)) == OK:
			loading_threads.append(thread)
			return
	_sync_load_map(index, token)


## Forgets the map being loaded, if any: the player isn't going there after all.
func cancel_loading() -> void:
	_load_token += 1
	pending_request = null
	if hud:
		hud.set_loading(false)


## True when this build can run a Thread (desktop, or a Web export with
## "Thread Support" turned on and served cross-origin isolated).
static func can_use_threads() -> bool:
	if OS.has_feature("nothreads"):
		return false
	return OS.has_feature("threads") or not OS.has_feature("web")


func _sync_load_map(index: int, token: int) -> void:
	# Let the black screen / "Loading..." text draw before the parse blocks.
	await get_tree().process_frame
	await get_tree().process_frame
	if token != _load_token:
		return   # a newer teleport replaced this one
	var m := MapData.load_map(index, world.map_list.maps[index])
	if token != _load_token:
		return
	map_cache[m.map_index] = m
	_on_map_loaded(m)


func _thread_load_map(thread: Thread, index: int, token: int) -> void:
	var m := MapData.load_map(index, world.map_list.maps[index])
	call_deferred("_on_map_thread_done", thread, m, token)


func _on_map_thread_done(thread: Thread, m: MapData, token: int) -> void:
	thread.wait_to_finish()
	loading_threads.erase(thread)
	map_cache[m.map_index] = m
	if token == _load_token:   # else a newer teleport replaced this one
		_on_map_loaded(m)


## Makes `m` the map that is drawn and walked on.
func use_map(m: MapData) -> void:
	world.current_map = m
	world.camera_area = null
	world.map_renderer.set_map(m)
	world.map_renderer.set_area(null)
	world.pathfinder = Pathfinder.new(m)


func _on_map_loaded(m: MapData) -> void:
	use_map(m)
	var r = pending_request
	pending_request = null
	if hud:
		hud.set_loading(false)
	if r != null:
		client.send_teleport_map(r[0], 0, r[1], r[2], r[3])


## Lift the black screen once the camera is on the player and the map
## around it has been drawn (two frames after the teleport finished).
func reveal_map() -> void:
	reveal_token += 1
	var token := reveal_token
	await get_tree().process_frame
	await get_tree().process_frame
	if token == reveal_token and world.map_status >= 2 and hud:
		hud.set_blackout(false)
		if player and not player.is_dead:
			CrazySDK.gameplay_start()
		world.tutorial.legal_notice_once()


## TOWN button (app.toggleWarp): open to everyone.
func warp_to_town() -> void:
	if world.started and world.map_status >= 2:
		teleport_maps(0)


## "/warp [map] [gx gy]" -- admins only (the server checks; others get "You do not have permission to use
## that command."). The map is a name from maplist.json with or without its folder ("map2_0_0" or
## "map2/map2_0_0"), a map index, or a split map such as "map2" (its warp point); no map means map 0.
## With gx gy it lands on that tile: a map named exactly (or by index) takes its own tiles ("/warp map2_0_0
## 100 100"); a split map named as a whole takes full-map tiles ("/warp map2 300 300"), and the part holding
## the tile is picked from maplist.json's areas. The server refuses a tile outside the map or a solid one.
func warp_to(want: String, sx: String = "", sy: String = "") -> void:
	want = want.strip_edges()
	if not (world.started and world.map_status >= 2):
		return
	var gx := -1
	var gy := -1
	if sx != "" or sy != "":
		if not (sx.is_valid_int() and sy.is_valid_int() and sx.to_int() >= 0 and sy.to_int() >= 0):
			if hud:
				hud.add_game_notification("Notification", "Usage: /warp map [gx gy], e.g. /warp map2 300 300 or /warp map2_0_0 100 100")
			return
		gx = sx.to_int()
		gy = sy.to_int()
	var names: Dictionary = world.map_list.maps   # map index -> file name
	var ids: Array = names.keys()
	ids.sort()
	var areas: Dictionary = world.map_list.areas
	var index: int = 0 if want == "" else (want.to_int() if want.is_valid_int() else -1)
	if index < 0:
		for i in ids:
			if names[i] == want or str(names[i]).get_file() == want:
				index = i
				break
	if index < 0:
		var parts: Array = []
		for i in ids:
			var n = names[i]
			if str(n).begins_with(want + "/") or str(n).get_file().begins_with(want + "_"):
				parts.append(n)
		if gx >= 0 and not parts.is_empty():
			var found = null
			for n in parts:
				var a = areas.get(n)
				if a is Array and a.size() >= 4 and gx >= int(a[0]) and gy >= int(a[1]) \
						and gx < int(a[0]) + int(a[2]) and gy < int(a[1]) + int(a[3]):
					found = n
					break
			if found == null:
				if hud:
					hud.add_game_notification("Notification", "No part of %s holds tile %d,%d" % [want, gx, gy])
				return
			index = world.map_list.index_of(found)
			gx -= int(areas[found][0])
			gy -= int(areas[found][1])
		else:
			for n in world.map_list.warps:
				if str(n).begins_with(want + "/") or str(n).get_file().begins_with(want + "_"):
					index = world.map_list.index_of(n)
					break
	if index < 0 or not names.has(index):
		if hud:
			hud.add_game_notification("Notification", "Unknown map: %s" % want)
		return
	# gx, gy (tiles of the target map) ride in the teleport request's x/y; -1 means its start area
	teleport_maps(index, gx, gy, WARP_PORTAL)
