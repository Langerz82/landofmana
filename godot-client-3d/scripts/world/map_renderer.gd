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
## each CHUNK x CHUNK block of tiles is built into a mesh:
##
## * ground: the bottom tile of each cell, flat on y = 0 (alpha scissor, opaque)
## * decor: the cell's other low tiles, stacked just above it (alpha blended,
##   drawn in the map's layer order, so soft shadows / edges look as in 2D)
## * roof: the map.high tiles (drawn over entities in 2D), lifted to
##   View3D.HIGH_H and moved south by View3D.high_shift() so from the camera
##   they sit where the 2D art puts them - over the trunk / walls under them.
##   Characters walk behind and under them for real; the roof is faded
##   around the local player (set_fade()) so they never vanish under it.
## * cells with only roof tiles (the 2D roof hid the ground there) get the
##   ground tile of a neighbour, so no holes show once the roof is lifted.
##
## 1 tile = 1 3D unit. The chunk meshes are MeshInstance3D children (a Node3D
## under this Node2D is simply placed in world space). Chunks on screen are
## built at once, the ring around them over the next frames within
## FRAME_BUDGET_USEC, and freed KEEP chunks off screen, like the 2D version.

const TS := Constants.G_TILESIZE
const CHUNK := 16
const MAX_LAYERS := 6
const PREFETCH := 1
const KEEP := 2
const FRAME_BUDGET_USEC := 2500
const NO_LIMIT := 1 << 62
const TILESET_PATH := "res://assets/img/common/ts-1-1.png"
const LAYER_GAP := 0.004             # height between stacked tiles of a cell
const UV_INSET := 0.02               # texels, against bleeding from neighbour tiles

var map: MapData
var view3d: View3D = null            # set by World (pitch -> roof offset)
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
var _mat_roof: ShaderMaterial
const ROOF_SHADER := """
shader_type spatial;
render_mode unshaded, cull_disabled, blend_mix, depth_draw_opaque;
uniform sampler2D tex : source_color, filter_nearest;
uniform vec3 fade_center = vec3(-1000.0);
uniform vec2 fade_radius = vec2(1.6, 2.2);
uniform float fade_min = 0.25;
varying vec3 wpos;
void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	vec4 c = texture(tex, UV);
	vec2 d = (wpos.xz - fade_center.xz) / fade_radius;
	float k = smoothstep(0.55, 1.0, length(d));
	ALBEDO = c.rgb;
	ALPHA = c.a * mix(fade_min, 1.0, k);
}
"""
var _roof_shift := 0.0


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
	_mat_roof = ShaderMaterial.new()
	var sh := Shader.new()
	sh.code = ROOF_SHADER
	_mat_roof.shader = sh
	_mat_roof.set_shader_parameter("tex", _tex)
	_mat_roof.render_priority = 2


## Fade the roof layer around this 3D point (on the roof plane), or switch
## the fade off with null.
func set_fade(center) -> void:
	_mat_roof.set_shader_parameter("fade_center", center if center != null else Vector3(-1000, 0, -1000))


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


func set_map(m: MapData) -> void:
	map = m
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
	var shift := view3d.high_shift() if view3d != null else 0.0
	if not is_equal_approx(shift, _roof_shift):
		_roof_shift = shift
		clear_all()   # camera tilt changed: rebuild the roofs at the new offset
	var cs := float(CHUNK * TS)
	var half := view_size / 2.0
	var p0 := Vector2i(floori((center.x - half.x) / cs), floori((center.y - half.y) / cs))
	var p1 := Vector2i(floori((center.x + half.x) / cs), floori((center.y + half.y) / cs)) + Vector2i.ONE
	var all := Rect2i(Vector2i.ZERO, Vector2i(ceili(map.width / float(CHUNK)), ceili(map.height / float(CHUNK))))
	var vis := Rect2i(p0, p1 - p0).intersection(all)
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


func _new_surface() -> Dictionary:
	return {"v": PackedVector3Array(), "uv": PackedVector2Array(), "i": PackedInt32Array()}


func _start_build(c: Vector2i) -> Dictionary:
	return {"key": c, "row": 0, "count": 0,
		"ground": _new_surface(), "decor": _new_surface(), "roof": _new_surface(), "nodes": []}


func _build_rows(b: Dictionary, end: int) -> bool:
	var c: Vector2i = b.key
	var x0 := c.x * CHUNK
	var y0 := c.y * CHUNK
	var x1 := mini(x0 + CHUNK, map.width)
	var y1 := mini(y0 + CHUNK, map.height)
	var area: Rect2i = _area_rect if _area_rect != null else Rect2i()
	var use_area := _area_rect != null
	var tiles := map.tiles
	var w := map.width
	var nsrc := _uv.size()
	var gy: int = y0 + int(b.row)
	while gy < y1:
		for gx in range(x0, x1):
			if use_area and not area.has_point(Vector2i(gx * TS + 8, gy * TS + 8)):
				continue
			var t = tiles[gy * w + gx]
			var ids: Array = t if t is Array else ([t] if t != null else [])
			var low := 0
			var hi := 0
			if not ids.is_empty() and not _has_low(ids):
				var fill := _neighbour_ground(gx, gy)
				if fill > 0:
					_quad(b.ground, gx - x0, gy - y0, 0.0, fill)
					low = 1   # the cell's own low tiles (none) stack above it
			for id in ids:
				var tid := int(id)
				if tid <= 0 or tid > nsrc:
					continue
				var lx := gx - x0
				var ly := gy - y0
				if map.is_high_tile(tid):
					if hi < MAX_LAYERS:
						_quad(b.roof, lx, ly + _roof_shift, View3D.HIGH_H + hi * LAYER_GAP, tid)
						b.count += 1
					hi += 1
				else:
					if low < MAX_LAYERS:
						_quad(b.ground if low == 0 else b.decor, lx, ly, low * LAYER_GAP, tid)
						b.count += 1
					low += 1
		gy += 1
		b.row = gy - y0
		if Time.get_ticks_usec() >= end:
			break
	if gy < y1:
		return false
	var origin := Vector3(x0, 0, y0)
	for k in [["ground", _mat_ground], ["decor", _mat_decor], ["roof", _mat_roof]]:
		var mi := _mesh_instance(b[k[0]], k[1])
		if mi != null:
			mi.position = origin
			add_child(mi)
			b.nodes.append(mi)
	b.erase("ground")
	b.erase("decor")
	b.erase("roof")
	_chunks[c] = b
	return true


func _has_low(ids: Array) -> bool:
	for id in ids:
		var tid := int(id)
		if tid > 0 and tid <= _uv.size() and not map.is_high_tile(tid):
			return true
	return false


const _FILL_FROM := [Vector2i(0, 1), Vector2i(0, 2), Vector2i(0, 3), Vector2i(-1, 0), Vector2i(1, 0),
	Vector2i(0, -1), Vector2i(0, 4), Vector2i(-2, 0), Vector2i(2, 0), Vector2i(0, 5)]


## The bottom tile of the nearest cell (looking south first: the ground the
## roof's trunk / wall stands on) that has a ground tile, 0 if none.
func _neighbour_ground(gx: int, gy: int) -> int:
	for o in _FILL_FROM:
		var nx: int = gx + o.x
		var ny: int = gy + o.y
		if map.is_out_of_bounds(nx, ny):
			continue
		for id in map.get_tiles(nx, ny):
			var tid := int(id)
			if tid > 0 and tid <= _uv.size() and not map.is_high_tile(tid):
				return tid
	return 0


## One flat tile, top-left corner at (x, z) in chunk space, `h` above the ground.
func _quad(s: Dictionary, x: float, z: float, h: float, tid: int) -> void:
	var r: Rect2 = _uv[tid - 1]
	var n: int = s.v.size()
	s.v.append(Vector3(x, h, z))
	s.v.append(Vector3(x + 1, h, z))
	s.v.append(Vector3(x + 1, h, z + 1))
	s.v.append(Vector3(x, h, z + 1))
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
	return mi


func _free_chunk(c: Vector2i) -> void:
	var b = _chunks.get(c)
	_chunks.erase(c)
	if b != null:
		for n in b.nodes:
			if is_instance_valid(n):
				n.queue_free()
