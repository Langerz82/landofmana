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

class_name Entity
extends Node2D
## Port of client/js/entity/entity.js. Logical position is kept in integer
## pixels (x, y) exactly like the JS client; the Node2D position is synced
## from it every frame by sync_view().
##
## godot-client-3d: the sprite layers are Sprite3D billboards standing on the
## ground at (x, y) (see View3D), with a soft blob shadow under them. The
## Node2D itself only carries the 2D skill effect particles (drawn through
## View3D.canvas_affine()).

const TS := Constants.G_TILESIZE

var id := 0
var type := 0
var kind := 0
var map_index := 0
var ename := ""
var level := 0
var x := 0
var y := 0
var gx := 0
var gy := 0
var orientation := Types.Orientation.DOWN
var idle_speed := 1000

var sprites: Array = [null]       # GameData.SpriteDef per layer (0 = body, 1 = weapon)
var old_sprites: Array = [null]
var animations: Dictionary = {}
var current_anim: AnimState = null
var flip_x := false
var fsm := "IDLE"
var is_dying := false
var is_dead := false
var hidden_by_area := false
var draw_offset := Vector2.ZERO
var stats: Dictionary = {}

var _views: Array = []            # Sprite3D per sprite layer
var _shadow: MeshInstance3D = null
const LAYER_DEPTH := 0.02         # weapon layer in front of the body (towards the camera)
static var _shadow_mesh: PlaneMesh = null
var world = null                  # World (set by World.add_entity)


func _init() -> void:
	y_sort_enabled = false


func is_character() -> bool:
	return false


func is_moving_entity() -> bool:
	return false


# ------------------------------------------------------------------ sprites

func set_sprite(def, index: int = 0) -> void:
	if def == null:
		push_warning("Entity %d: missing sprite (layer %d)" % [id, index])
		return
	while sprites.size() <= index:
		sprites.append(null)
		old_sprites.append(null)
	if def == sprites[index]:
		return
	old_sprites[index] = sprites[index]
	sprites[index] = def
	if index == 0:
		animations = def.animations
	_ensure_view(index)
	var view: Sprite3D = _views[index]
	view.texture = def.texture
	view.pixel_size = 1.0 / float(TS * GameData.SPRITE_SCALE)
	# The frame rectangle still belongs to the previous sheet until the next
	# sync; drawing the new texture with it shows a stretched, mostly white
	# smear for a frame (e.g. a mob switching to the death smoke). Re-sync now.
	_refresh_view()


func restore_sprite(index: int = 0) -> void:
	if index < old_sprites.size() and old_sprites[index] != null:
		set_sprite(old_sprites[index], index)


func get_sprite(index: int = 0):
	return sprites[index] if index < sprites.size() else null


func _ensure_view(index: int) -> void:
	while _views.size() <= index:
		var s := Sprite3D.new()
		s.centered = true
		s.region_enabled = true
		s.visible = false
		s.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		s.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
		s.alpha_cut = SpriteBase3D.ALPHA_CUT_DISCARD
		s.shaded = false
		s.double_sided = true
		s.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(s)
		_views.append(s)
	if _shadow == null and has_shadow():
		_shadow = MeshInstance3D.new()
		_shadow.mesh = shadow_mesh()
		_shadow.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_shadow.visible = false
		add_child(_shadow)


## Whether a blob shadow is drawn under the sprite (not for items on the ground).
func has_shadow() -> bool:
	return true


static func shadow_mesh() -> PlaneMesh:
	if _shadow_mesh == null:
		var g := Gradient.new()
		g.set_color(0, Color(0, 0, 0, 0.45))
		g.set_color(1, Color(0, 0, 0, 0))
		var gt := GradientTexture2D.new()
		gt.gradient = g
		gt.fill = GradientTexture2D.FILL_RADIAL
		gt.fill_from = Vector2(0.5, 0.5)
		gt.fill_to = Vector2(0.5, 0.0)
		gt.width = 32
		gt.height = 32
		var m := StandardMaterial3D.new()
		m.albedo_texture = gt
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		m.render_priority = 1
		_shadow_mesh = PlaneMesh.new()
		_shadow_mesh.size = Vector2(0.9, 0.55)
		_shadow_mesh.material = m
	return _shadow_mesh


func is_loaded() -> bool:
	return sprites.size() > 0 and sprites[0] != null


# --------------------------------------------------------------- animation

func has_animation(prefix: String) -> bool:
	return current_anim != null and current_anim.anim_name.begins_with(prefix)


## Entity.animate(): orientation-aware animation names (left = flipped right).
func animate(anim: String, speed: int, count: int = 0, on_end: Callable = Callable()) -> void:
	var o := orientation if orientation != 0 else Types.Orientation.DOWN
	flip_x = false
	if anim in ["atk", "walk", "idle"]:
		var suffix := "right" if o == Types.Orientation.LEFT else Types.orientation_as_string(o)
		anim += "_" + suffix
		flip_x = orientation == Types.Orientation.LEFT
	set_animation(anim, speed, count, on_end)


func set_animation(anim_name: String, speed: int, count: int = 0, on_end: Callable = Callable()) -> void:
	if not is_loaded():
		return
	var already := current_anim != null and current_anim.anim_name == anim_name
	if already and (count == 0 or current_anim.count > 0):
		return
	if (is_dying or is_dead) and current_anim != null and current_anim.anim_name == "death":
		return
	if fsm == "ATTACK" and not already and current_anim != null and current_anim.anim_name.begins_with("atk"):
		fsm = "IDLE"
	if not animations.has(anim_name):
		if Config.log_packets:
			print("Entity %d: no animation %s" % [id, anim_name])
		return
	if not already:
		current_anim = AnimState.from_def(anim_name, animations[anim_name], sprites[0].width, sprites[0].height)
	current_anim.reset()
	current_anim.speed = speed
	var cb := on_end
	if not cb.is_valid():
		cb = func(): idle(orientation)
	current_anim.set_count(count, cb)
	if not already:
		_refresh_view()


## Re-apply the current frame to the sprite layers right away (instead of
## waiting for the next rendered frame's sync_view()).
func _refresh_view() -> void:
	if is_inside_tree():
		sync_view()


func idle(_o: int = 0) -> void:
	pass


func update_animation(time: int) -> void:
	if current_anim != null:
		current_anim.update(time)


# ----------------------------------------------------------------- position

func set_pos(nx: int, ny: int) -> void:
	x = nx
	y = ny
	gx = int(nx / TS)
	gy = int(ny / TS)


func set_pos_spawn(nx: int, ny: int) -> void:
	set_pos(nx, ny)


func set_orientation(o: int) -> void:
	if o != 0:
		orientation = o


func get_distance_to_entity(e) -> int:
	return maxi(absi(e.x - x), absi(e.y - y))


func is_within_dist(px: int, py: int, dist: int = TS) -> bool:
	return Types.real_distance(x, y, px, py) <= dist


func is_within_dist_entity(e, dist: int = TS) -> bool:
	return is_within_dist(e.x, e.y, dist)


func is_next_too_entity(e) -> bool:
	return is_within_dist(e.x, e.y, TS)


func is_next_too_tile(px: int, py: int) -> bool:
	var cx := (floori(px / float(TS)) + 0.5) * TS
	var cy := (floori(py / float(TS)) + 0.5) * TS
	return is_within_dist(int(cx), int(cy), TS)


func is_adjacent_entity(e, dist: int = TS) -> bool:
	return absi(x - e.x) + absi(y - e.y) <= dist


func is_over_position(px: int, py: int) -> bool:
	return is_within_dist(px, py, TS >> 1)


func is_overlapping_entity(e) -> bool:
	return is_within_dist(e.x, e.y, TS - 1)


func get_tile_position_next_to(o: int = 0, dist: int = 1) -> Vector2i:
	if o == 0:
		o = orientation
	var d := dist * TS
	var p := Vector2i(x, y)
	match o:
		Types.Orientation.LEFT: p.x -= d
		Types.Orientation.RIGHT: p.x += d
		Types.Orientation.UP: p.y -= d
		Types.Orientation.DOWN: p.y += d
	return p


func clean() -> void:
	pass


# --------------------------------------------------------------------- view

## Called every rendered frame: copies logical state into the scene graph.
func sync_view() -> void:
	position = Vector2(x, y) + draw_offset
	var show_it := not is_dead and not hidden_by_area
	_sync_layer(0, show_it)
	place_views()


## Stands the sprite layers on the ground at (x, y): each billboard pivots
## on the body's feet (View3D.FOOT_PX above the bottom of the body sprite,
## raised by -draw_offset.y), all layers sharing the body's centre like in
## 2D, each further layer a little nearer the camera so it covers the body.
func place_views(scale_f: float = 1.0) -> void:
	if _views.is_empty() or world == null or world.view3d == null:
		return
	var def = sprites[0] if sprites.size() > 0 else null
	var h_px := float(def.height) if def != null else float(TS * 2)
	var base := Vector3(x / float(TS), 0.0, y / float(TS))
	var s := float(GameData.SPRITE_SCALE)
	# Sprite3D.offset is in texture pixels (2x logical), +y = up
	var off := Vector2(draw_offset.x, h_px * 0.5 - View3D.FOOT_PX - draw_offset.y) * s
	for i in range(_views.size()):
		var view: Sprite3D = _views[i]
		if view == null:
			continue
		view.position = base + Vector3(0, 0.0, LAYER_DEPTH * i)
		view.offset = off
		view.scale = Vector3.ONE * scale_f
	if _shadow != null:
		_shadow.position = base + Vector3(0, 0.012, 0)
		_shadow.visible = _views[0] != null and _views[0].visible


func _sync_layer(index: int, show_it: bool) -> void:
	if index >= _views.size():
		return
	var view: Sprite3D = _views[index]
	var def = sprites[index] if index < sprites.size() else null
	if def == null or def.texture == null or current_anim == null or not show_it:
		view.visible = false
		return
	var s := GameData.SPRITE_SCALE
	var r := Rect2(def.width * current_anim.frame_col() * s,
		def.height * current_anim.row * s, def.width * s, def.height * s)
	if not frame_fits(def.texture, r):
		view.visible = false   # animation of another sheet; never draw garbage
		return
	view.region_rect = r
	view.flip_h = flip_x
	view.visible = true


static func frame_fits(tex: Texture2D, r: Rect2) -> bool:
	var sz := tex.get_size()
	return r.position.x >= 0 and r.position.y >= 0 and r.end.x <= sz.x + 0.5 and r.end.y <= sz.y + 0.5
