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

extends "res://tests/npc_dialogue_test.gd"
## Chat log size and the open / close strip along its bottom: 45% of the
## screen wide, 2.5% of the shorter screen side in from the left and bottom; closed it is 3 lines
## of text tall, a click on the strip opens it to 40% of the screen height or
## width, whichever is shorter
## (saved in the settings) and another click closes it again.
## Run: godot res://tests/chat_resize_test.tscn [-- --shots=DIR]


func click(at: Vector2) -> void:
	var m := InputEventMouseMotion.new()
	m.position = at
	m.global_position = at
	get_viewport().push_input(m)
	await get_tree().process_frame
	for pressed in [true, false]:
		var b := InputEventMouseButton.new()
		b.button_index = MOUSE_BUTTON_LEFT
		b.pressed = pressed
		b.position = at
		b.global_position = at
		get_viewport().push_input(b)
		await get_tree().process_frame
	await get_tree().process_frame


func box_rect() -> Rect2:
	return hud.chat.log_box.get_global_rect()


func toggle_center() -> Vector2:
	return hud.chat._chat_toggle.get_global_rect().get_center()


func run() -> void:
	check("enter world", await until(func(): return world.started and world.map_status >= 2, 15000))
	await wait(800)
	var saved = Config.get_setting("ui", "chatexpanded", false)
	hud.set_chat_expanded(false)
	await wait(100)
	var vp := get_viewport().get_visible_rect().size
	var k: float = hud.ui_root.scale.y
	var r0 := box_rect()
	check("width is 45% of the screen", absf(r0.size.x - vp.x * 0.45) < 3, str(r0))
	var pad := minf(vp.x, vp.y) * 0.025
	check("gap from the left edge", absf(r0.position.x - pad) < 2, str(r0))
	check("same gap from the bottom edge", absf(r0.end.y - (vp.y - pad)) < 2, str(r0))
	check("closed: 3 lines tall", absf(r0.size.y - hud.chat._chat_closed_height() * k) < 2, "%s vs %.1f" % [r0, hud.chat._chat_closed_height() * k])
	var open_h := minf(vp.x, vp.y) * 0.4
	check("closed is shorter than open", r0.size.y < open_h, str(r0))
	await shot("chat_closed")
	var p: Player = world.player
	var pos0 := Vector2i(p.x, p.y)
	await click(toggle_center())
	await wait(100)
	var r1 := box_rect()
	check("click opens it", hud.is_chat_expanded())
	check("open: 40% of the shorter screen side", absf(r1.size.y - open_h) < 3, str(r1))
	check("bottom edge stays put", absf(r1.end.y - r0.end.y) < 1, str(r1))
	check("open state saved", bool(Config.get_setting("ui", "chatexpanded", false)))
	await shot("chat_open")
	await click(toggle_center())
	await wait(100)
	check("second click closes it", not hud.is_chat_expanded() and absf(box_rect().size.y - r0.size.y) < 1, str(box_rect()))
	check("clicking did not move the player", Vector2i(p.x, p.y) == pos0 and not p.is_moving_path(), "%d,%d" % [p.x, p.y])
	# relayout keeps the state
	hud.set_chat_expanded(true)
	hud.apply_shortcut_style()
	await wait(200)
	check("relayout keeps it open", absf(box_rect().size.y - open_h) < 3, str(box_rect()))
	hud.set_chat_expanded(bool(saved))
	_report()
