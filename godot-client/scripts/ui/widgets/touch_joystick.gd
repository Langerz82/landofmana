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

class_name TouchJoystick
extends Control
## On-screen joystick for touch screens (settings "Joystick", the JS client
## used virtualjoystick.js). Emits the 4-way direction the stick points to.

signal direction_changed(o: int)

var radius := 60.0
var _touch := -1
var _knob := Vector2.ZERO
var _dir := 0


func _ready() -> void:
	custom_minimum_size = Vector2(radius * 2 + 20, radius * 2 + 20)
	mouse_filter = Control.MOUSE_FILTER_STOP


func _draw() -> void:
	var c := size / 2.0
	draw_circle(c, radius, Color(1, 1, 1, 0.12))
	draw_arc(c, radius, 0, TAU, 48, Color(1, 1, 1, 0.5), 2.0)
	draw_circle(c + _knob, radius * 0.4, Color(1, 1, 1, 0.35))


func _gui_input(e: InputEvent) -> void:
	var pos := Vector2.ZERO
	var down := false
	var up := false
	if e is InputEventScreenTouch:
		pos = e.position
		down = e.pressed
		up = not e.pressed
	elif e is InputEventScreenDrag:
		pos = e.position
	elif e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
		pos = e.position
		down = e.pressed
		up = not e.pressed
	elif e is InputEventMouseMotion and _touch >= 0:
		pos = e.position
	else:
		return
	accept_event()
	if down:
		_touch = 0
	if up:
		_let_go()
		return
	if _touch < 0:
		return
	var off := pos - size / 2.0
	_knob = off.limit_length(radius)
	queue_redraw()
	if off.length() < radius * 0.3:
		_set_dir(0)
	elif absf(off.x) > absf(off.y):
		_set_dir(Types.Orientation.RIGHT if off.x > 0 else Types.Orientation.LEFT)
	else:
		_set_dir(Types.Orientation.DOWN if off.y > 0 else Types.Orientation.UP)


func _let_go() -> void:
	_touch = -1
	_knob = Vector2.ZERO
	_set_dir(0)
	queue_redraw()


## The player is in another app, or the joystick was turned off: nothing says that the finger
## is up, and the player would walk on by itself.
func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_FOCUS_OUT or what == NOTIFICATION_APPLICATION_PAUSED \
			or (what == NOTIFICATION_VISIBILITY_CHANGED and not is_visible_in_tree()):
		_let_go()


func _set_dir(o: int) -> void:
	if o != _dir:
		_dir = o
		direction_changed.emit(o)
