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
## Space and Enter while something asks the player a question, typed as real key
## events: an invite is never answered by them, a question of the player's own
## is answered with Enter. "You have died" and "Connection lost" show over an
## open window, and clearing a shortcut is saved.
## Run: godot --headless res://tests/dialog_keys_test.tscn


class SentClient extends GameClient:
	var sent: Array = []

	func send(message: Array) -> void:
		sent.append(message)


func press_key(code: Key) -> void:
	push_key(code, true)
	await get_tree().process_frame
	push_key(code, false)
	await get_tree().process_frame


## Is `c` drawn over `other`? Both have a parent in the HUD's root.
func drawn_over(c: Control, other: Control) -> bool:
	while other.get_parent() != c.get_parent():
		other = other.get_parent()
	return c.get_index() > other.get_index()


func run() -> void:
	check("enter world", await until(func(): return world.started and world.map_status >= 2, 15000))
	await wait(500)
	var answers := []
	var answer := func(a): answers.append(a)

	# ------------------------------------------------ an invite
	hud.modals.ask_yes_no("Bob invited you to a party. Join?", answer)
	await wait(100)
	await press_key(KEY_SPACE)
	check("Space doesn't answer an invite", hud.modals.is_open() and answers.is_empty(), str(answers))
	await press_key(KEY_ENTER)
	check("Enter opens the chat as usual", hud.is_chat_open() and answers.is_empty(), str(answers))
	hud.open_chat(false)
	hud.modals.focus_default()
	check("a gamepad starts on No", hud.modals._cancel.has_focus())
	hud.modals._finish(false)

	hud.open_chat(true)
	hud.modals.ask_yes_no("Bob invited you to a party. Join?", answer)
	await wait(100)
	check("an invite leaves the player typing", hud.chat_input().has_focus())
	await press_key(KEY_SPACE)
	check("and isn't answered by it", hud.modals.is_open(), str(answers))
	hud.open_chat(false)
	hud.modals._finish(false)

	answers.clear()
	hud.modals.confirm("Sell it?", answer)
	hud.modals.ask_yes_no("Bob invited you to a party. Join?", answer)
	await wait(100)
	await press_key(KEY_SPACE)
	await press_key(KEY_SPACE)
	check("nor when it comes up after another question", hud.modals.is_open() and answers == [true], str(answers))
	hud.modals._finish(false)

	# ------------------------------------------------ the player's own questions
	answers.clear()
	hud.modals.confirm("Sell it?", answer)
	await wait(100)
	await press_key(KEY_ENTER)
	check("Enter answers a question", answers == [true] and not hud.is_chat_open(), str(answers))
	hud.modals.confirm("Sell it?", answer)
	await wait(100)
	get_viewport().gui_release_focus()
	await press_key(KEY_ENTER)
	check("wherever the focus was", answers == [true, true] and not hud.is_chat_open(), str(answers))
	hud.modals.ask_count("How many?", 3, 10, answer)
	await wait(100)
	await press_key(KEY_ENTER)
	check("and gives the number", answers == [true, true, 3] and not hud.is_chat_open(), str(answers))
	await press_key(KEY_ENTER)
	check("with no question, Enter opens the chat", hud.is_chat_open())
	hud.open_chat(false)

	# ------------------------------------------------ over the windows
	hud.open_window("inventory")
	hud.modals.confirm("Sell it?", answer)
	await wait(100)
	for panel: Control in [hud._died_panel, hud._error_panel]:
		check("the panel is over the windows and questions",
			drawn_over(panel, hud.window("inventory")) and drawn_over(panel, hud.modals))
	check("Connection lost over You have died", drawn_over(hud._error_panel, hud._died_panel))
	hud.modals._finish(false)
	hud.close_all_windows()

	# ------------------------------------------------ shortcuts
	var real := world.client
	var fake := SentClient.new()
	world.client = fake
	world.data.set_shortcut(4, 2, 0)
	world.actions.install_shortcut(4, 0, -1)
	world.client = real
	check("clearing a shortcut is saved", fake.sent == [[Types.Messages.CW_SHORTCUT, 4, 0, 0]], str(fake.sent))
	fake.free()
	_report()
