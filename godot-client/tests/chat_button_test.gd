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
## The menu window's first button (Chat, messenger icon) opens the chat input
## bar; choosing it again closes it. Uses real mouse clicks.
## Run: godot res://tests/chat_button_test.tscn [-- --shots=DIR]


func run() -> void:
	check("enter world", await until(func(): return world.started and world.map_status >= 2, 15000))
	await wait(800)
	var mw = hud.window("menu")
	check("menu window exists", mw != null)
	var grid: Control = mw.buttons["chat"].get_parent()
	var b: Button = grid.get_child(0)
	check("first menu button is chat", b == mw.buttons["chat"], b.text)
	check("messenger icon", b.icon != null and b.icon.resource_path.ends_with("messenger.png"), str(b.icon))
	check("inventory button second", grid.get_child(1) == mw.buttons["inventory"])
	check("chat input closed at start", not hud.is_chat_open())
	var p: Player = world.player
	var pos0 := Vector2i(p.x, p.y)
	await mouse_click(hud.menu._menu_toggle.get_global_rect().get_center())   # the Menu button
	await wait(150)
	check("Menu button opens the menu window", mw.visible)
	await mouse_click(b.get_global_rect().get_center())
	await wait(100)
	check("click opens the chat input", hud.is_chat_open())
	check("choosing closes the menu window", not mw.visible)
	check("chat input has keyboard focus", hud.chat.input_line.has_focus())
	check("click did not move the player", Vector2i(p.x, p.y) == pos0 and not p.is_moving_path())
	await shot("chat_button_open")
	# typing + Enter sends and closes
	hud.chat.input_line.text = "hello from the chat button"
	hud.chat.input_line.text_submitted.emit(hud.chat.input_line.text)
	await wait(100)
	check("submitting closes the input", not hud.is_chat_open())
	check("message shows in the chat log", await until(func(): return "hello from the chat button" in hud.chat._chat_log.get_parsed_text(), 3000))
	# toggle
	await mouse_click(hud.menu._menu_toggle.get_global_rect().get_center())   # the Menu button
	await wait(150)
	await mouse_click(b.get_global_rect().get_center())
	await wait(100)
	check("click opens again", hud.is_chat_open())
	await mouse_click(hud.menu._menu_toggle.get_global_rect().get_center())   # the Menu button
	await wait(150)
	await mouse_click(b.get_global_rect().get_center())
	await wait(100)
	check("second click closes it", not hud.is_chat_open())
	_report()
