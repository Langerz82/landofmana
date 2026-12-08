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


class_name TargetMarker
extends Node2D
## The green square around the player's target (rendererdrawentities.js
## drawEntityTile). godot-client-3d: a flat outline lying on the ground
## under the target, under its sprite and over the map's tiles.

const TS := Constants.G_TILESIZE
const COLOR := Color(0, 1, 0, 0.6)
const LINE := 0.08                 # outline width (tiles)

var world = null
var _mesh: MeshInstance3D


func _init() -> void:
	name = "TargetMarker"


func _ready() -> void:
	_mesh = MeshInstance3D.new()
	_mesh.mesh = _outline_mesh()
	_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_mesh.visible = false
	add_child(_mesh)


func _process(_delta: float) -> void:
	if world == null or world.player == null:
		_mesh.visible = false
		return
	var p = world.player
	if not (p.has_target() and is_instance_valid(p.target)) or p.target.hidden_by_area or p.target.is_dead:
		_mesh.visible = false
		return
	var t = p.target
	_mesh.position = Vector3(t.x / float(TS), 0.02, t.y / float(TS))
	_mesh.visible = true


static func _outline_mesh() -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var a := 0.5
	var b := 0.5 - LINE
	# four strips: top, bottom, left, right (in the XZ plane, centred on 0)
	for r in [Rect2(-a, -a, 2 * a, LINE), Rect2(-a, b, 2 * a, LINE),
			Rect2(-a, -b, LINE, 2 * b), Rect2(b, -b, LINE, 2 * b)]:
		var p0 := Vector3(r.position.x, 0, r.position.y)
		var p1 := Vector3(r.end.x, 0, r.position.y)
		var p2 := Vector3(r.end.x, 0, r.end.y)
		var p3 := Vector3(r.position.x, 0, r.end.y)
		for v in [p0, p1, p2, p0, p2, p3]:
			st.set_normal(Vector3.UP)
			st.add_vertex(v)
	var m := StandardMaterial3D.new()
	m.albedo_color = COLOR
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	m.render_priority = 1
	st.set_material(m)
	return st.commit()
