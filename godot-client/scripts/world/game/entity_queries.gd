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

class_name EntityQueries
extends WorldModule
## Finding entities: by position, near something, on screen. Port of
## client/js/game/gameentityqueries.js.

const TS := Constants.G_TILESIZE
## Touch: a tap that misses every sprite still picks the nearest mob / NPC /
## item / node within this many dp (fingers are wider than a mouse pointer).
const TAP_RADIUS_DP := 24.0


func get_entity_at(px: int, py: int):
	if current_map == null:
		return null
	var own = null
	for e in entities.values():
		if e == null or e.hidden_by_area:
			continue
		if e.is_over_position(px, py):
			# Prefer what lies under the local player (e.g. an item dropped
			# at its feet) over the player itself.
			if e == player:
				own = e
				continue
			return e
	if own != null:
		return own
	# Characters are drawn about a tile taller than their tile: let a click on
	# the head / upper body pick them too (the JS client only took the tile).
	for e in entities.values():
		if e == null or e == player or e.hidden_by_area or not (e is Character):
			continue
		if absi(px - e.x) <= (TS >> 1) and py < e.y - (TS >> 1) and py >= e.y - TS - (TS >> 1):
			return e
	return null


func get_entities_near(px: int, py: int, dist: int) -> Array:
	var out: Array = []
	for e in entities.values():
		if absi(e.x - px) <= dist and absi(e.y - py) <= dist:
			out.append(e)
	return out


func visible_rect(extra_tiles: int = 0) -> Rect2:
	var view := world.get_viewport_rect().size / world.game_scale
	var r := Rect2(world.camera.position - view / 2.0, view)
	return r.grow(extra_tiles * TS)


func is_visible_entity(e, extra_tiles: int = 0) -> bool:
	return visible_rect(extra_tiles).has_point(Vector2(e.x, e.y))


func entities_in_screen(origin) -> Array:
	var out: Array = []
	var r := visible_rect()
	for e in entities.values():
		if e == origin or e.hidden_by_area:
			continue
		if r.has_point(Vector2(e.x, e.y)):
			out.append(e)
	return out


## The entity a click / tap at world pixel (px, py) means. Touch screens: if
## the tap is on no sprite, the nearest mob / NPC / player / item / node
## within TAP_RADIUS_DP (at most a tile) counts.
func pick_entity_for_tap(px: int, py: int):
	var e = get_entity_at(px, py)
	if (e != null and e != player) or not UiStyle.is_mobile():
		return e
	var r := minf(TAP_RADIUS_DP * UiStyle.device_pixel_ratio() / maxf(world.game_scale, 0.01), float(TS))
	var tap := Vector2(px, py)
	var best = null
	var best_d := r
	for c in entities.values():
		if c == null or c == player or c.hidden_by_area:
			continue
		if not (c is Character or c is ItemEntity or (c is StaticEntity and c.type == Types.EntityType.NODE)):
			continue
		var d := minf(tap.distance_to(Vector2(c.x, c.y)), tap.distance_to(Vector2(c.x, c.y - (TS >> 1))))
		if d <= best_d:
			best_d = d
			best = c
	return best if best != null else e
