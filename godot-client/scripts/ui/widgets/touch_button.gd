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

extends Control
## Round on-screen button for touch screens (Action / Target, Settings ->
## Touch buttons). Reacts to a touch with any finger, so it works while the
## other thumb holds the joystick (a normal Button only sees the first
## finger, through the emulated mouse). Draws `icon`, or a crosshair when
## `crosshair` is set.

signal triggered

const PRESS_SHOW_MS := 120     # how long it looks pressed after a tap
const DUPLICATE_MS := 150      # a touch and its emulated mouse click count once

var radius := 40.0
var icon: Texture2D = null
var crosshair := false
var _last_fire := -100000
var _pressed_until := 0


func _ready() -> void:
	custom_minimum_size = Vector2(radius * 2, radius * 2)
	size = custom_minimum_size
	mouse_filter = Control.MOUSE_FILTER_STOP
	focus_mode = Control.FOCUS_NONE


func _draw() -> void:
	var c := size / 2.0
	var down := Time.get_ticks_msec() < _pressed_until
	draw_circle(c, radius, Color(1, 1, 1, 0.30 if down else 0.14))
	draw_arc(c, radius - 1.0, 0, TAU, 48, Color(1, 1, 1, 0.6), 2.0)
	if icon:
		var s := radius * 1.1
		draw_texture_rect(icon, Rect2(c - Vector2(s, s) / 2.0, Vector2(s, s)), false, Color(1, 1, 1, 0.9))
	elif crosshair:
		var col := Color(1, 1, 1, 0.85)
		var r := radius * 0.45
		draw_arc(c, r, 0, TAU, 32, col, 2.0)
		for d in [Vector2.UP, Vector2.DOWN, Vector2.LEFT, Vector2.RIGHT]:
			draw_line(c + d * r * 0.4, c + d * r * 1.4, col, 2.0)


func _has_point(p: Vector2) -> bool:
	return p.distance_to(size / 2.0) <= radius


func _gui_input(e: InputEvent) -> void:
	var pressed := false
	if e is InputEventScreenTouch:
		pressed = e.pressed
	elif e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
		pressed = e.pressed
	elif not (e is InputEventScreenDrag or e is InputEventMouseMotion):
		return
	accept_event()
	if not pressed:
		return
	var now := Time.get_ticks_msec()
	if now - _last_fire < DUPLICATE_MS:
		return
	_last_fire = now
	_pressed_until = now + PRESS_SHOW_MS
	queue_redraw()
	get_tree().create_timer(PRESS_SHOW_MS / 1000.0).timeout.connect(queue_redraw)
	triggered.emit()
