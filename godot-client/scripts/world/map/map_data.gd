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

class_name MapData
extends RefCounted
## Port of client/js/map/*.js and shared/js/map/*.js (data side): tiles, collision grid, doors,
## camera areas and the collision queries used by movement/pathfinding.

const TS := Constants.G_TILESIZE

var map_index := 0
var map_name := ""
var width := 0
var height := 0
var tilesize := 16
var tiles: Array = []                  # flat, each entry int or Array[int]
var collision := PackedByteArray()     # flat, 1 = blocked
var high: Dictionary = {}              # tile id -> true (drawn above entities)
var doors: Array = []                  # Array[Dictionary]
var camera_areas: Array = []           # Array[Dictionary]: {id, rect}
var _prev_camera_areas: Array = []     # those the player was in at the last get_camera_area()
var loaded := false
var world_x := 0                       # split map sections: this file's top-left tile in the full map
var world_y := 0


static func load_map(index: int, n: String) -> MapData:
	var m := MapData.new()
	m.map_index = index
	m.map_name = n
	# a sectional map's part is listed with its folder ("map2/map2_0_0" -> maps/map2/map2_0_0.json)
	# the game server's pushed copy (ClientData), else this build's own res://assets/maps/...
	var path := ClientData.map_path(ClientData.map_file(n))
	var text := FileAccess.get_file_as_string(path)
	if text == "":
		push_error("MapData: cannot read %s" % path)
		return m
	var d = JSON.parse_string(text)
	text = ""
	if not (d is Dictionary):
		push_error("MapData: invalid json %s" % path)
		return m
	m._init_from(d)
	return m


func _init_from(d: Dictionary) -> void:
	width = int(d.get("width", 0))
	height = int(d.get("height", 0))
	tilesize = int(d.get("tilesize", 16))
	world_x = int(d.get("worldX", 0))
	world_y = int(d.get("worldY", 0))
	tiles = d.get("data", [])
	var col: Array = d.get("collision", [])
	collision.resize(width * height)
	for i in range(mini(col.size(), collision.size())):
		collision[i] = 1 if int(col[i]) == 1 else 0
	for h in d.get("high", []):
		high[int(h)] = true
	var count := 0
	for door in d.get("doors", []):
		var w := int(door.get("width", 1)) if door.get("width") else 1
		var hh := int(door.get("height", 1)) if door.get("height") else 1
		var tmap_v = door.get("tmap")
		doors.append({
			"id": count,
			"rect": Rect2i(int(door.x), int(door.y), w, hh),
			"tmap": int(tmap_v) if tmap_v != null and float(tmap_v) >= 0 else map_index,
			"tx": int(door.tx) if door.get("tx") != null and float(door.tx) >= 0 else -1,
			"ty": int(door.ty) if door.get("ty") != null and float(door.ty) >= 0 else -1,
			"orientation": int(door.to) if door.get("to") else 2,
			"minLevel": int(door.get("tminLevel", 0)) if door.get("tminLevel") else 0,
			"maxLevel": int(door.get("tmaxLevel", 200)) if door.get("tmaxLevel") else 200,
			# whether the map set a maximum (200 is only the default)
			"hasMaxLevel": door.get("tmaxLevel") != null and float(door.get("tmaxLevel")) > 0,
			# edge door between map sections: the server keeps the player's position along it
			"rel": float(door.get("rel", 0)) != 0.0,
		})
		count += 1
	for ca in d.get("camera", []):
		camera_areas.append({"id": int(ca.get("id", 0)),
			"rect": Rect2i(int(ca.x), int(ca.y), int(ca.w), int(ca.h))})
	loaded = true


# --------------------------------------------------------------- queries

func pixel_width() -> int:
	return width * TS


func pixel_height() -> int:
	return height * TS


func is_out_of_bounds(gx: int, gy: int) -> bool:
	return gx < 0 or gy < 0 or gx >= width or gy >= height


func is_colliding_cell(gx: int, gy: int) -> bool:
	return collision[gy * width + gx] == 1


## Tile ids at a cell as an Array (empty if none).
func get_tiles(gx: int, gy: int) -> Array:
	if is_out_of_bounds(gx, gy):
		return []
	var t = tiles[gy * width + gx]
	if t is Array:
		return t
	if t == null or int(t) == 0:
		return []
	return [t]


func is_high_tile(id: int) -> bool:
	return high.has(id)


## isCollidingPoint(): the single cell containing (x, y).
func is_colliding_point(px: int, py: int) -> bool:
	var gx := floori(px / float(TS))
	var gy := floori(py / float(TS))
	return is_out_of_bounds(gx, gy) or is_colliding_cell(gx, gy)


## isColliding(): an entity-sized box (just under one tile) centred on (x, y).
func is_colliding(px: int, py: int) -> bool:
	var fx := px / float(TS)
	var fy := py / float(TS)
	var dd := 0.49
	var x1 := floori(fx - dd)
	var y1 := floori(fy - dd)
	var x2 := floori(fx + dd)
	var y2 := floori(fy + dd)
	if x1 < 0 or y1 < 0 or x2 >= width or y2 >= height:
		return true
	return is_colliding_cell(x1, y1) or is_colliding_cell(x2, y1) \
		or is_colliding_cell(x1, y2) or is_colliding_cell(x2, y2)


## hasClearShot(): whether an arrow can fly from one place to another: no tile on the
## straight line between theirs is solid, nor are both of those beside it where it passes
## between two corners.
func has_clear_shot(x1: int, y1: int, x2: int, y2: int) -> bool:
	var at := Vector2i(floori(x1 / float(TS)), floori(y1 / float(TS)))
	var end := Vector2i(floori(x2 / float(TS)), floori(y2 / float(TS)))
	# (from the same side both ways: the same answer for both)
	if at.x > end.x or (at.x == end.x and at.y > end.y):
		var from := at
		at = end
		end = from
	var dx := end.x - at.x
	var dy := absi(end.y - at.y)
	var step_y := 1 if at.y < end.y else -1
	var error := dx - dy
	while at != end:
		var across := 2 * error > -dy
		var along := 2 * error < dx
		if across and along and _is_solid(at.x + 1, at.y) and _is_solid(at.x, at.y + step_y):
			return false
		if across:
			error -= dy
			at.x += 1
		if along:
			error += dx
			at.y += step_y
		if at != end and _is_solid(at.x, at.y):
			return false
	return true


func _is_solid(gx: int, gy: int) -> bool:
	return is_out_of_bounds(gx, gy) or is_colliding_cell(gx, gy)


func get_door(px: int, py: int) -> Variant:
	for door in doors:
		var r: Rect2i = door.rect
		if px >= r.position.x and py >= r.position.y and px < r.end.x and py < r.end.y:
			return door
	return null


## The camera area to show at (x, y). Where two overlap, the one the player has just
## walked into takes over from `current`, the one shown so far. "Just" matters: only an
## area they weren't in at the last check counts, or the view would switch back and
## forth on every check while they're in both.
func get_camera_area(px: int, py: int, current = null) -> Variant:
	if current == null:
		_prev_camera_areas = []
	var containing: Array = []
	var entered = null
	for a in camera_areas:
		if not (a.rect as Rect2i).has_point(Vector2i(px, py)):
			continue
		containing.append(a)
		if entered == null and a != current and not _prev_camera_areas.has(a):
			entered = a
	_prev_camera_areas = containing
	if entered != null:
		return entered
	if current != null and containing.has(current):
		return current
	return containing[0] if not containing.is_empty() else null


const HARVEST_TILE_TYPES := {"axe": [678, 679, 698, 699, 855, 875, 274, 275, 294, 295]}


## The weapon type a tile is harvested with ("axe", ...), "" when it isn't
## a harvest tile.
func harvest_tile_type(gx: int, gy: int) -> String:
	for wt in HARVEST_TILE_TYPES:
		if is_harvest_tile(gx, gy, wt):
			return wt
	return ""


func is_harvest_tile(gx: int, gy: int, weapon_type: String) -> bool:
	if not HARVEST_TILE_TYPES.has(weapon_type):
		return false
	for t in get_tiles(gx, gy):
		if HARVEST_TILE_TYPES[weapon_type].has(int(t)):
			return true
	return false
