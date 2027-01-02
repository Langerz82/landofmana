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

class_name GameMovement
extends WorldModule
## Moving about on the current map: what is in the way, paths, being frozen for
## a teleport and being stunned. Port of client/js/game/gamemovement.js.

const TS := Constants.G_TILESIZE


func move_character(c, nx: int, ny: int, skip_overlap := false, skip_grid_check := false) -> bool:
	var o: int = c.orientation
	if o == Types.Orientation.NONE:
		return false
	if current_map.is_colliding(nx, ny):
		return false
	if not skip_overlap and is_overlapping(c, nx, ny):
		return false
	if not skip_grid_check:
		var mid := TS >> 1
		var mx := posmod(nx, TS)
		var my := posmod(ny, TS)
		var check := (my == mid) if (o == 1 or o == 2) else (mx == mid)
		var skm = c.get("stop_key_move")
		var stopping: bool = skm != null and ((skm is bool and skm) or (skm is int and skm != 0))
		if stopping and check:
			c.set_pos(nx, ny)
			return false
	return true


func is_overlapping(e, nx: int, ny: int) -> bool:
	for e2 in entities.values():
		if e2 == e or not (e2 is Entity) or not blocks_movement(e2, e):
			continue
		if not e2.is_within_dist(e.x, e.y, TS - 1) and e2.is_within_dist(nx, ny, TS - 1):
			return true
	return false


## Whether `other` is solid for `mover`. The local player cannot walk into
## anything on screen: mobs, NPCs, other players, items on the ground, harvest
## nodes, chests, blocks and traps (standing on one already, you can still
## walk off it - see is_overlapping). Everyone else keeps the JS client's rule
## (players and items never block), so the client never fights the server
## over where other people are.
func blocks_movement(other, mover) -> bool:
	if other.is_dead or other.is_dying or other.hidden_by_area:
		return false
	# ADMIN: an admin walks (and paths) through every entity; map collisions still apply
	if mover == player and world.admin_mode:
		return false
	if mover == player:
		return true
	return not (other is Player or other is ItemEntity)


## Tiles taken by entities that block `mover` (for the path finder).
func blocked_tiles(mover) -> Dictionary:
	var out := {}
	if current_map == null:
		return out
	var w: int = current_map.width
	for e2 in entities.values():
		if e2 == mover or not (e2 is Entity) or not blocks_movement(e2, mover):
			continue
		out[floori(e2.y / float(TS)) * w + floori(e2.x / float(TS))] = true
	return out


func find_path(c, px: int, py: int) -> Array:
	if current_map == null or world.pathfinder == null or world.map_status < 2:
		return []
	# The local player's paths go around everything on screen.
	world.pathfinder.blocked = blocked_tiles(c) if c == player else {}
	var path := world.pathfinder.find_path(c.x, c.y, px, py)
	world.pathfinder.blocked = {}
	return path


## Freeze the player for a teleport (map_status is already below 2): stop them where they are, which also
## sends the server their final position, and drop any queued key movement. Also used when the server
## starts a map change itself (status 1).
func freeze_for_teleport() -> void:
	var p := player
	if p == null:
		return
	p.freeze = true
	p.cancel_move_retry()
	p.move_orientation = 0
	if p.is_moving_path() or p.movement.in_progress or p.key_move:
		p.force_stop()
	p.key_move = false
	p.stop_key_move = false
	p.freeze = true


## True while a teleport is under way: the player is frozen and the destination isn't loaded yet.
func is_teleporting() -> bool:
	return player != null and player.freeze and world.map_status < 2


func click_move_to(px: int, py: int) -> void:
	if is_teleporting():
		return
	px = (floori(px / float(TS)) + 0.5) * TS
	py = (floori(py / float(TS)) + 0.5) * TS
	if current_map.is_colliding_point(px, py):
		var spots: Array = player.get_spots_around(px, py, 1)
		spots.sort_custom(func(a, b): return a.d < b.d)
		for n in spots:
			if not current_map.is_colliding_point(n.x, n.y):
				player.go(n.x, n.y)
				return
	else:
		player.go(px, py)


## A stun just began or ended on `e` (Character.set_skill_effects()). The server
## stops whoever is stunned and refuses their moves until it wears off.
func on_stun_change(e: Character) -> void:
	var p := player
	if e != p:
		# The server has stopped another player where its last move message
		# says. Monsters keep their path, and carry on along it afterwards.
		if e.is_stunned and e is Player and (e.is_moving() or e.is_moving_path()):
			e.cancel_moving_delay()
			e.force_stop()
			if e.ex >= 0 and e.ey >= 0:
				e.set_pos(e.ex, e.ey)
		return
	if p.is_stunned:
		# A direction still held down is walked again when it wears off.
		var held := p.move_orientation
		p.cancel_move_retry()
		p.force_stop()
		p.move_orientation = held
	elif p.move_orientation != 0:
		p.key_input(p.move_orientation, true)
