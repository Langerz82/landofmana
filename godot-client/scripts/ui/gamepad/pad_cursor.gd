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

class_name PadCursor
extends GamepadPart
## The mouse cursor, moved with the stick.

const CURSOR_SPEED := 600.0    # screen px / s at full stick deflection
## Cursor mode (gamepad.js navMouse), on while Y is held: the left stick moves
## the cursor (X clicks).
var nav_mouse := false
var pushing := false    # pushing our own mouse events
var position := Vector2(-1, -1)
var shown := false
## Desktop: move the real mouse. Web / mobile can't warp it, so a cursor is
## drawn here and mouse-motion events are sent instead.
var warps := OS.has_feature("pc") and not OS.has_feature("web")


func set_nav_mouse(on: bool) -> void:
	if on == nav_mouse:
		return
	nav_mouse = on
	if on:
		pad.stop_move()
		if pad.bar_mode:
			pad.exit_bar()
		_init_cursor()
		shown = not warps
	pad.overlay.queue_redraw()


func _init_cursor() -> void:
	var vs := get_viewport().get_visible_rect().size
	if warps:
		position = get_viewport().get_mouse_position()
	elif position.x < 0:
		position = vs / 2.0
	position = position.clamp(Vector2.ZERO, vs - Vector2.ONE)


func move(d: Vector2) -> void:
	var vs := get_viewport().get_visible_rect().size
	if warps:
		position = get_viewport().get_mouse_position()
	elif position.x < 0:
		_init_cursor()
	position = (position + d).clamp(Vector2.ZERO, vs - Vector2.ONE)
	if warps:
		get_viewport().warp_mouse(position)
		return
	shown = true
	var m := InputEventMouseMotion.new()
	m.position = position
	m.global_position = position
	m.relative = d
	_push(m)


## Left click at the cursor (gamepad.js game.click()): GUI first, then the world.
func click() -> void:
	if warps:
		position = get_viewport().get_mouse_position()
	elif position.x < 0:
		_init_cursor()
	for pressed in [true, false]:
		var m := InputEventMouseButton.new()
		m.button_index = MOUSE_BUTTON_LEFT
		m.pressed = pressed
		m.button_mask = MOUSE_BUTTON_MASK_LEFT if pressed else 0
		m.position = position
		m.global_position = position
		_push(m)


func _push(e: InputEvent) -> void:
	pushing = true
	get_viewport().push_input(e)
	pushing = false
