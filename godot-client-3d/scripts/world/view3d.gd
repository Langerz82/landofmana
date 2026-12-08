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


class_name View3D
extends Node3D
## The 3D presentation of the world (godot-client-3d). The game logic is the
## same as the 2D client: every position is still in integer map pixels and
## World / the entities / the network code are unchanged. This node only
## turns map pixels into 3D space and back:
##
##   map pixel (x, y)  ->  3D point (x / TS, height, y / TS)
##
## i.e. one map tile is one 3D unit, the ground is the y = 0 plane, map "up"
## (north, -y) is -Z. A perspective camera looks down at the player from the
## south at `pitch` degrees. Characters are upright Sprite3D billboards (see
## Entity), the map is a mesh (MapRenderer) with the overhead ("high") tiles
## lifted on a roof layer, so walking behind a tree or under a roof really
## goes behind / under it.
##
## Screen offsets in the Overlay (names, bars, bubbles) are in "map pixels x
## World.game_scale" like in 2D: the camera distance is picked so a map pixel
## at the player is game_scale screen pixels tall. The sprites face the
## camera (pivoting on their feet), so they look exactly like the 2D art at
## any camera tilt.

const TS := Constants.G_TILESIZE
const FOV := 40.0                  # vertical field of view (degrees)
const PITCH_DEFAULT := 50.0        # camera angle below the horizon (degrees)
const PITCH_MIN := 30.0
const PITCH_MAX := 80.0
const PITCH_STEP := 5.0
const FAR := 120.0                 # tiles
const HIGH_H := 2.5                # height of the overhead tile layer (tiles)
const FOOT_PX := 3.0               # sprite pixels below the feet (shadow / empty rows)

var camera: Camera3D
var pitch := PITCH_DEFAULT
var focus := Vector2.ZERO          # map pixels the camera looks at
var _env: WorldEnvironment


func _ready() -> void:
	name = "View3D"
	pitch = clampf(float(Config.get_setting("ui", "camerapitch", PITCH_DEFAULT)), PITCH_MIN, PITCH_MAX)
	camera = Camera3D.new()
	camera.name = "Camera3D"
	camera.fov = FOV
	camera.near = 0.5
	camera.far = FAR
	add_child(camera)
	camera.make_current()
	_env = WorldEnvironment.new()
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0, 0, 0)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(1, 1, 1)
	# a light haze far away, so the far edge of the view fades instead of popping
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_DEPTH
	env.fog_light_color = Color(0.62, 0.72, 0.85)
	env.fog_depth_begin = 30.0
	env.fog_depth_end = FAR
	env.fog_depth_curve = 1.6
	env.fog_sky_affect = 0.0   # beyond the map stays black, as in 2D
	_env.environment = env
	add_child(_env)


## Changes the camera tilt (degrees below the horizon). Returns true when it changed.
func set_pitch(p: float) -> bool:
	p = clampf(p, PITCH_MIN, PITCH_MAX)
	if is_equal_approx(p, pitch):
		return false
	pitch = p
	Config.set_setting("ui", "camerapitch", pitch)
	return true


## How far south the overhead tile layer is moved so it lines up with the
## ground art straight under it seen from the camera (tiles).
func high_shift() -> float:
	return HIGH_H / tan(deg_to_rad(pitch))


## From the feet to the middle of a sprite `sprite_h_px` logical pixels tall
## (the sprites stand facing the camera, so "up" is the camera's up). The
## Overlay anchors names / bars at the middle of a usual 32 pixel sprite.
func body_offset(sprite_h_px: float = 32.0) -> Vector3:
	var up := camera.global_basis.y if camera != null else Vector3.UP
	return up * ((sprite_h_px * 0.5 - FOOT_PX) / TS)


## Where the roof tiles in front of a character's body are (map ground point
## `p`): the roof layer is faded there so the player never vanishes under a
## tree or a roof.
func roof_point_over(p: Vector2) -> Vector3:
	var body := to3d(p) + body_offset()
	var d := (camera.global_position - body).normalized() if camera != null else Vector3.UP
	if d.y <= 0.01:
		return body
	return body + d * ((HIGH_H - body.y) / d.y)


static func to3d(p: Vector2, h: float = 0.0) -> Vector3:
	return Vector3(p.x / TS, h, p.y / TS)


## Place the camera so it looks at `focus_px`, with a map pixel there drawn
## `game_scale` screen pixels tall.
func update_camera(focus_px: Vector2, game_scale: float) -> void:
	focus = focus_px
	var vh := get_viewport().get_visible_rect().size.y
	var view_tiles := vh / maxf(game_scale * TS, 0.001)
	var dist := (view_tiles * 0.5) / tan(deg_to_rad(FOV * 0.5))
	var target := to3d(focus_px, 0.6)
	var pr := deg_to_rad(pitch)
	var back := Vector3(0, sin(pr), cos(pr))   # from the target towards the camera
	camera.position = target + back * dist
	camera.look_at(target, Vector3.UP)
	camera.far = maxf(FAR, dist * 3.0)


## Screen position of map pixel `p` at `h` tiles above the ground, or (h < 0)
## at the middle of a character's body standing there.
func project(p: Vector2, h: float = -1.0) -> Vector2:
	var v := to3d(p, h) if h >= 0.0 else to3d(p) + body_offset()
	if camera.is_position_behind(v):
		return Vector2(-100000, -100000)
	return camera.unproject_position(v)


## Map pixel on the ground under screen position `screen` (null-safe: always returns a point).
func screen_to_ground(screen: Vector2, h: float = 0.0) -> Vector2:
	var o := camera.project_ray_origin(screen)
	var d := camera.project_ray_normal(screen)
	if absf(d.y) < 0.0001:
		d.y = -0.0001
	var t := (h - o.y) / d.y
	if t < 0.0:
		t = camera.far
	var g := o + d * t
	return Vector2(g.x * TS, g.z * TS)


## Map-pixel bounding box of the ground the camera sees (clamped to `max_dist`
## tiles from the focus so a flat camera doesn't ask for the whole map).
func visible_ground_rect(max_dist: float = 60.0) -> Rect2:
	var sz := get_viewport().get_visible_rect().size
	var r := Rect2(screen_to_ground(Vector2.ZERO), Vector2.ZERO)
	for c in [Vector2(sz.x, 0), Vector2(0, sz.y), sz, Vector2(sz.x * 0.5, 0)]:
		r = r.expand(screen_to_ground(c))
	var lim := Rect2(focus - Vector2.ONE * max_dist * TS, Vector2.ONE * max_dist * TS * 2.0)
	return r.intersection(lim) if r.intersects(lim) else lim


## Canvas transform for the 2D effects layer (skill particles, arrows): the
## best flat (affine) fit of the 3D view around the focus, at body height.
func canvas_affine() -> Transform2D:
	var o := project(focus)
	var ax := project(focus + Vector2(TS, 0)) - o
	var ay := project(focus + Vector2(0, TS)) - o
	return Transform2D(ax / TS, ay / TS, o - (ax / TS) * focus.x - (ay / TS) * focus.y)


## Screen pixels per map pixel at map pixel `p` (perspective: things further
## away are smaller).
func scale_at(p: Vector2) -> float:
	return (project(p + Vector2(TS, 0)) - project(p)).length() / TS
