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


class_name MapRenderer
extends Node2D
## 3D map (godot-client-3d). Same interface and chunk streaming as the 2D
## client's MapRenderer (set_map / set_area / update_view / clear_all), but
## each CHUNK x CHUNK block of tiles is built into meshes:
##
## * ground: the bottom tile of each walkable cell, flat on y = 0
## * decor: the other flat tiles of a cell, just above it (alpha blended in
##   the map's layer order, so soft shadows / edges look as in 2D)
## * upright: everything that is not ground - trees, houses, rocks, fences,
##   cliff walls, bones... - stands up on its foot line (the bottom edge of the
##   object on the map), facing the camera like the character sprites, so the
##   art looks as in 2D and characters really walk behind / in front of it.
##   Objects in front of the local player are dithered away (set_fade()).
## * roof: overhead tiles with nothing to stand on (rare) are lifted to
##   View3D.HIGH_H instead.
##
## Which cells are objects (the maps have no such data, it is worked out from
## collision and the "high" tiles; see MapShapes):
##   - a vertical run of solid cells (collision / high) with a high tile in it
##     (trees, houses, ...): stands on the bottom of the run; canopy hanging
##     over grass stands on the foot of the nearest trunk;
##   - a thin run of collision cells (at most THIN_RUN tall: cliff faces,
##     rocks, fences) stands on its bottom; thick ones (water, lava, the big
##     inner walls) and runs made of pool "fill" tiles stay flat;
##   - a walkable door cell set in a wall belongs to the wall.
##   In an object cell, the tiles that are ground elsewhere (grass, sand...)
##   stay flat on the ground; cells left without ground get a neighbour's.
##
## 1 tile = 1 3D unit. Chunks on screen are built at once, the ring around
## them over the next frames within FRAME_BUDGET_USEC, and freed KEEP chunks
## off screen, like the 2D version.

const TS := Constants.G_TILESIZE
const CHUNK := 16
const MAX_LAYERS := 6
const PREFETCH := 1
const KEEP := 2
const FRAME_BUDGET_USEC := 2500
const NO_LIMIT := 1 << 62
const TILESET_PATH := "res://assets/img/common/ts-1-1.png"
const LAYER_GAP := 0.004             # height between stacked flat tiles of a cell
const UPRIGHT_GAP := 0.004           # stacked upright tiles, towards the camera
const UV_INSET := 0.02               # texels, against bleeding from neighbour tiles
const FOOT_Z := 0.45                 # upright objects stand this far into their foot cell
const THIN_RUN := 4                  # collision-only runs up to this tall stand up
const RUN_LIMIT := 24
const OVERHANG_DX := [0, -1, 1, -2, 2, -3, 3]
const OVERHANG_DY := 8
const FLAT := -1
const ROOF := -2

var map: MapData
var view3d: View3D = null            # set by World (camera tilt)
var _chunks: Dictionary = {}
var _queue: Array = []
var _queued: Dictionary = {}
var _building = null
var _tex: Texture2D
var _uv: Array[Rect2] = []           # tile id - 1 -> UV rect in the tileset
var _area_rect = null
var _last_vis := Rect2i()
var _dirty := true
var _mat_ground: StandardMaterial3D
var _mat_decor: StandardMaterial3D
var _mat_solid: ShaderMaterial        # upright objects and roofs
var _pitch := -1.0
var _up := Vector3.UP                 # camera up: the direction upright objects rise in
var _toward := Vector3.BACK           # towards the camera
var _roof_shift := 0.0
var _foot_cache: Dictionary = {}      # Vector2i -> foot row / FLAT / ROOF
var _ground_ids: Dictionary = {}      # tile id -> true: tiles that are ground (stay flat)
var _fill_ids: Dictionary = {}        # tile id -> true: inside of pools (water, lava)

const SOLID_SHADER := """
shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_opaque;
uniform sampler2D tex : source_color, filter_nearest;
uniform vec3 fade_body = vec3(-1000.0);
uniform vec3 view_dir = vec3(0.0, -0.766, -0.643);
uniform vec2 fade_radius = vec2(1.4, 1.8);
uniform float fade_min = 0.3;
varying vec3 wpos;
const float BAYER[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0,
	3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	vec4 c = texture(tex, UV);
	if (c.a < 0.5) {
		discard;
	}
	vec3 r = wpos - fade_body;
	if (dot(r, view_dir) < -0.1) {
		vec3 up = normalize(cross(vec3(1.0, 0.0, 0.0), view_dir));
		vec2 d = vec2(r.x, dot(r, up)) / fade_radius;
		float vis = mix(fade_min, 1.0, smoothstep(0.6, 1.0, length(d)));
		int i = (int(FRAGCOORD.x) % 4) + (int(FRAGCOORD.y) % 4) * 4;
		if (vis < 1.0 && (BAYER[i] + 0.5) / 16.0 > vis) {
			discard;
		}
	}
	ALBEDO = c.rgb;
}
"""


func _ready() -> void:
	_tex = load(TILESET_PATH)
	var tw := float(_tex.get_width())
	var th := float(_tex.get_height())
	var cols := int(tw / TS)
	var rows := int(th / TS)
	_uv.resize(cols * rows)
	for i in range(cols * rows):
		var px := Vector2((i % cols) * TS + UV_INSET, (i / cols) * TS + UV_INSET)
		var sz := Vector2(TS - UV_INSET * 2.0, TS - UV_INSET * 2.0)
		_uv[i] = Rect2(px.x / tw, px.y / th, sz.x / tw, sz.y / th)
	_mat_ground = _material(BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR, 0)
	_mat_decor = _material(BaseMaterial3D.TRANSPARENCY_ALPHA, 1)
	_mat_solid = ShaderMaterial.new()
	var sh := Shader.new()
	sh.code = SOLID_SHADER
	_mat_solid.shader = sh
	_mat_solid.set_shader_parameter("tex", _tex)


func _material(transparency: int, priority: int) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_texture = _tex
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
	m.transparency = transparency
	m.alpha_scissor_threshold = 0.5
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	m.render_priority = priority
	return m


## Dither away the objects between the camera and this point (the local
## player's body), or switch that off with null.
func set_fade(body) -> void:
	_mat_solid.set_shader_parameter("fade_body", body if body != null else Vector3(-1000, 0, -1000))
	if view3d != null and view3d.camera != null:
		_mat_solid.set_shader_parameter("view_dir", -view3d.camera.global_basis.z)


func set_map(m: MapData) -> void:
	map = m
	_foot_cache.clear()
	_classify_tiles()
	clear_all()


func clear_all() -> void:
	for key in _chunks.keys():
		_free_chunk(key)
	_building = null
	_queue.clear()
	_queued.clear()
	_dirty = true


func set_area(rect) -> void:
	if rect == _area_rect:
		return
	_area_rect = rect
	clear_all()


func used_cell_count() -> int:
	var n := 0
	for b in _chunks.values():
		n += int(b.count)
	return n


## Ensure the chunks around `center` (map pixels) covering `view_size` (map
## pixels) are built. Called every frame; also spends the frame's budget on
## prefetching.
func update_view(center: Vector2, view_size: Vector2) -> void:
	if map == null or not map.loaded:
		return
	var pitch := view3d.pitch if view3d != null else View3D.PITCH_DEFAULT
	if not is_equal_approx(pitch, _pitch):
		_pitch = pitch   # camera tilt changed: objects lean to face it again
		var pr := deg_to_rad(pitch)
		_up = Vector3(0, cos(pr), -sin(pr))
		_toward = Vector3(0, sin(pr), cos(pr))
		_roof_shift = View3D.HIGH_H / tan(pr)
		clear_all()
	var cs := float(CHUNK * TS)
	var half := view_size / 2.0
	var p0 := Vector2i(floori((center.x - half.x) / cs), floori((center.y - half.y) / cs))
	var p1 := Vector2i(floori((center.x + half.x) / cs), floori((center.y + half.y) / cs)) + Vector2i.ONE
	var all := Rect2i(Vector2i.ZERO, Vector2i(ceili(map.width / float(CHUNK)), ceili(map.height / float(CHUNK))))
	# objects standing south of the view rise into it: build a chunk row more there
	var vis := Rect2i(p0, p1 - p0 + Vector2i(0, 1)).intersection(all)
	if _dirty or vis != _last_vis:
		_dirty = false
		_last_vis = vis
		_refresh(vis, all)
	_process_queue()


func _refresh(vis: Rect2i, all: Rect2i) -> void:
	var want := vis.grow(PREFETCH).intersection(all)
	var keep := vis.grow(KEEP).intersection(all)
	for key in _chunks.keys():
		if not keep.has_point(key):
			_free_chunk(key)
	if _building != null and not want.has_point(_building.key):
		_building = null
	if not _queue.is_empty():
		_queue = _queue.filter(func(k): return want.has_point(k))
		_queued.clear()
		for k in _queue:
			_queued[k] = true
	for cy in range(vis.position.y, vis.end.y):
		for cx in range(vis.position.x, vis.end.x):
			var k := Vector2i(cx, cy)
			if _chunks.has(k):
				continue
			if _building != null and _building.key == k:
				_build_rows(_building, NO_LIMIT)
				_building = null
			else:
				_build_rows(_start_build(k), NO_LIMIT)
	var added := false
	for cy in range(want.position.y, want.end.y):
		for cx in range(want.position.x, want.end.x):
			var k := Vector2i(cx, cy)
			if not _chunks.has(k) and not _queued.has(k):
				_queue.append(k)
				_queued[k] = true
				added = true
	if added:
		var mid := Vector2(vis.position) + Vector2(vis.size) / 2.0
		_queue.sort_custom(func(a, b): return (Vector2(a) - mid).length_squared() < (Vector2(b) - mid).length_squared())


func _process_queue() -> void:
	if _building == null and _queue.is_empty():
		return
	var end := Time.get_ticks_usec() + FRAME_BUDGET_USEC
	while Time.get_ticks_usec() < end:
		if _building == null:
			if _queue.is_empty():
				return
			var k: Vector2i = _queue.pop_front()
			_queued.erase(k)
			if _chunks.has(k):
				continue
			_building = _start_build(k)
		if _build_rows(_building, end):
			_building = null


# ------------------------------------------------------------ classification

## Tile statistics over the map (sampled): which tiles are ground (the bottom
## tile of walkable cells) and which fill the inside of pools (cells deep in
## a large collision area: water, lava).
func _classify_tiles() -> void:
	_ground_ids.clear()
	_fill_ids.clear()
	if map == null or not map.loaded:
		return
	var ground_n: Dictionary = {}
	var fill_n: Dictionary = {}
	var step := 3
	for gy in range(0, map.height, step):
		for gx in range(0, map.width, step):
			var ids := map.get_tiles(gx, gy)
			if ids.is_empty():
				continue
			if map.is_colliding_cell(gx, gy):
				if _deep_inside(gx, gy):
					for id in ids:
						fill_n[int(id)] = int(fill_n.get(int(id), 0)) + 1
			elif not _has_high(gx, gy):
				var t := int(ids[0])
				ground_n[t] = int(ground_n.get(t, 0)) + 1
	for t in ground_n:
		if ground_n[t] >= 3:
			_ground_ids[t] = true
	for t in fill_n:
		if fill_n[t] >= 2 and not _ground_ids.has(t):
			_fill_ids[t] = true


## All cells within 2 of this one are collision with tiles (pools; not the
## empty void behind a wall).
func _deep_inside(gx: int, gy: int) -> bool:
	for dy in range(-2, 3):
		for dx in range(-2, 3):
			if not _collides(gx + dx, gy + dy) or map.get_tiles(gx + dx, gy + dy).is_empty():
				return false
	return true


func _has_high(gx: int, gy: int) -> bool:
	for id in map.get_tiles(gx, gy):
		if map.is_high_tile(int(id)):
			return true
	return false


func _collides(gx: int, gy: int) -> bool:
	return not map.is_out_of_bounds(gx, gy) and map.is_colliding_cell(gx, gy)


## A cell with tiles that blocks or is drawn overhead (empty blocked cells,
## the void around indoor rooms, are not part of any object).
func _solid(gx: int, gy: int) -> bool:
	if map.is_out_of_bounds(gx, gy) or map.get_tiles(gx, gy).is_empty():
		return false
	return map.is_colliding_cell(gx, gy) or _has_high(gx, gy)


## A walkable passage set in a wall (a door, a ladder): wall on both sides,
## not plain ground, and the wall above it (possibly over more such cells).
func _door_in_wall(gx: int, gy: int) -> bool:
	for up in range(4):
		var y := gy - up
		if map.is_out_of_bounds(gx, y):
			return false
		if up > 0 and _solid(gx, y):
			return true
		if map.is_colliding_cell(gx, y) or _has_high(gx, y):
			return false
		var ids := map.get_tiles(gx, y)
		if ids.is_empty():
			return false
		# the floor of a narrow corridor continues south; a ladder / door does not
		var below := map.get_tiles(gx, y + 1)
		if ids.size() == 1 and not below.is_empty() and int(below[0]) == int(ids[0]):
			return false
		if not (_collides(gx - 1, y) and _collides(gx + 1, y)):
			return false
	return false


func _is_obj(gx: int, gy: int) -> bool:
	return _solid(gx, gy) or _door_in_wall(gx, gy)


## The row an object cell stands on (its foot), FLAT for ground, or ROOF
## for overhead tiles with nothing to stand on.
func foot_of(gx: int, gy: int) -> int:
	var k := Vector2i(gx, gy)
	if _foot_cache.has(k):
		return _foot_cache[k]
	var f := _compute_foot(gx, gy)
	_foot_cache[k] = f
	return f


func _compute_foot(gx: int, gy: int) -> int:
	if not _is_obj(gx, gy):
		return FLAT
	var top := gy
	while top > gy - RUN_LIMIT and _is_obj(gx, top - 1):
		top -= 1
	var bot := gy
	while bot < gy + RUN_LIMIT and _is_obj(gx, bot + 1):
		bot += 1
	var high := false
	for r in range(top, bot + 1):
		if _has_high(gx, r):
			high = true
			break
	if not high:
		# collision only: cliff faces, rocks, fences stand; pools, thick walls lie flat
		if bot - top + 1 > THIN_RUN:
			return FLAT
		for r in range(top, bot + 1):
			for id in map.get_tiles(gx, r):
				if _fill_ids.has(int(id)):
					return FLAT
		return bot
	if _collides(gx, bot) or _door_in_wall(gx, bot):
		return bot
	# canopy hanging over the ground: stand on the nearest trunk / wall below
	# nearest rows first, then nearest columns, so another object further
	# south never wins over the trunk beside
	for yy in range(gy, gy + OVERHANG_DY):
		for dx in OVERHANG_DX:
			if _collides(gx + dx, yy) and _solid_run_has_high(gx + dx, yy):
				var b := yy
				while b < yy + RUN_LIMIT and (_collides(gx + dx, b + 1) or _door_in_wall(gx + dx, b + 1)):
					b += 1
				return b
	return ROOF


## The run of solid cells through (gx, gy) holds a high tile: a trunk or a
## wall under a canopy / roof, not a rock or a cliff beside the tree.
func _solid_run_has_high(gx: int, gy: int) -> bool:
	var r := gy
	while r > gy - RUN_LIMIT and _solid(gx, r):
		if _has_high(gx, r):
			return true
		r -= 1
	return false


# ------------------------------------------------------------------ building

func _new_surface() -> Dictionary:
	return {"v": PackedVector3Array(), "uv": PackedVector2Array(), "i": PackedInt32Array()}


func _start_build(c: Vector2i) -> Dictionary:
	return {"key": c, "row": 0, "count": 0,
		"ground": _new_surface(), "decor": _new_surface(), "solid": _new_surface(), "nodes": []}


func _build_rows(b: Dictionary, end: int) -> bool:
	var c: Vector2i = b.key
	var x0 := c.x * CHUNK
	var y0 := c.y * CHUNK
	var x1 := mini(x0 + CHUNK, map.width)
	var y1 := mini(y0 + CHUNK, map.height)
	var area: Rect2i = _area_rect if _area_rect != null else Rect2i()
	var use_area := _area_rect != null
	var nsrc := _uv.size()
	var gy: int = y0 + int(b.row)
	while gy < y1:
		for gx in range(x0, x1):
			if use_area and not area.has_point(Vector2i(gx * TS + 8, gy * TS + 8)):
				continue
			var ids := map.get_tiles(gx, gy)
			if ids.is_empty():
				continue
			var lx := gx - x0
			var ly := gy - y0
			var foot := foot_of(gx, gy)
			var flat: Array = []
			var up: Array = []
			for id in ids:
				var tid := int(id)
				if tid <= 0 or tid > nsrc:
					continue
				if foot == FLAT and not map.is_high_tile(tid):
					flat.append(tid)
				elif foot == ROOF or foot == FLAT:
					up.append(tid)   # overhead tile over ground: roof layer
				elif map.is_high_tile(tid) or not _ground_ids.has(tid):
					up.append(tid)
				else:
					flat.append(tid)
			if flat.is_empty() and not up.is_empty():
				var fill := _neighbour_ground(gx, gy)
				if fill > 0:
					flat.append(fill)
			for i in range(mini(flat.size(), MAX_LAYERS)):
				_quad(b.ground if i == 0 else b.decor, lx, ly, i * LAYER_GAP, flat[i])
				b.count += 1
			for i in range(mini(up.size(), MAX_LAYERS)):
				if foot >= 0:
					_upright(b.solid, lx, foot - y0, foot - gy, i, up[i])
				else:
					_quad(b.solid, lx, ly + _roof_shift, View3D.HIGH_H + i * LAYER_GAP, up[i])
				b.count += 1
		gy += 1
		b.row = gy - y0
		if Time.get_ticks_usec() >= end:
			break
	if gy < y1:
		return false
	var origin := Vector3(x0, 0, y0)
	for k in [["ground", _mat_ground], ["decor", _mat_decor], ["solid", _mat_solid]]:
		var mi := _mesh_instance(b[k[0]], k[1])
		if mi != null:
			mi.position = origin
			add_child(mi)
			b.nodes.append(mi)
	b.erase("ground")
	b.erase("decor")
	b.erase("solid")
	_chunks[c] = b
	return true


## The bottom tile of the nearest cell (looking south first) that is plain
## ground, 0 if none.
const _FILL_FROM := [Vector2i(0, 1), Vector2i(0, 2), Vector2i(0, 3), Vector2i(-1, 0), Vector2i(1, 0),
	Vector2i(0, -1), Vector2i(0, 4), Vector2i(-2, 0), Vector2i(2, 0), Vector2i(0, 5), Vector2i(0, -2),
	Vector2i(-3, 0), Vector2i(3, 0), Vector2i(0, 6)]

func _neighbour_ground(gx: int, gy: int) -> int:
	for o in _FILL_FROM:
		var nx: int = gx + o.x
		var ny: int = gy + o.y
		if map.is_out_of_bounds(nx, ny):
			continue
		var ids := map.get_tiles(nx, ny)
		if not ids.is_empty() and _ground_ids.has(int(ids[0])):
			return int(ids[0])
	return 0


## One flat tile, top-left corner at (x, z) in chunk space, `h` above the ground.
func _quad(s: Dictionary, x: float, z: float, h: float, tid: int) -> void:
	_add(s, [Vector3(x, h, z), Vector3(x + 1, h, z), Vector3(x + 1, h, z + 1), Vector3(x, h, z + 1)], tid)


## One upright tile of an object standing on chunk row `foot_z` (chunk
## space), `k` tiles above its foot (0 = the foot tile), `layer`-th tile of
## its cell. Rises along the camera's up so it faces the camera.
func _upright(s: Dictionary, x: float, foot_z: int, k: int, layer: int, tid: int) -> void:
	var base := Vector3(x, 0, foot_z + FOOT_Z) + _up * k + _toward * (layer * UPRIGHT_GAP)
	var top := base + _up
	_add(s, [top, top + Vector3(1, 0, 0), base + Vector3(1, 0, 0), base], tid)


## Corners in order top-left, top-right, bottom-right, bottom-left of the tile art.
func _add(s: Dictionary, corners: Array, tid: int) -> void:
	var r: Rect2 = _uv[tid - 1]
	var n: int = s.v.size()
	for v in corners:
		s.v.append(v)
	s.uv.append(r.position)
	s.uv.append(Vector2(r.end.x, r.position.y))
	s.uv.append(r.end)
	s.uv.append(Vector2(r.position.x, r.end.y))
	s.i.append_array([n, n + 1, n + 2, n, n + 2, n + 3])


func _mesh_instance(s: Dictionary, mat: Material) -> MeshInstance3D:
	if s.v.is_empty():
		return null
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = s.v
	arr[Mesh.ARRAY_TEX_UV] = s.uv
	arr[Mesh.ARRAY_INDEX] = s.i
	var normals := PackedVector3Array()
	normals.resize(s.v.size())
	normals.fill(Vector3.UP)
	arr[Mesh.ARRAY_NORMAL] = normals
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	mesh.surface_set_material(0, mat)
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# upright objects rise out of their chunk's ground box: keep them from being culled
	mi.custom_aabb = AABB(Vector3(-2, -1, -8), Vector3(CHUNK + 4, 12, CHUNK + 16))
	return mi


func _free_chunk(c: Vector2i) -> void:
	var b = _chunks.get(c)
	_chunks.erase(c)
	if b != null:
		for n in b.nodes:
			if is_instance_valid(n):
				n.queue_free()
