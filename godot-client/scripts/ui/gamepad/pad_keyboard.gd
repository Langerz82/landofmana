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

class_name PadKeyboard
extends GamepadPart
## The on-screen keyboard chat is typed with.

var keys: OnScreenKeyboard = null   # chat on-screen keyboard (made on first use)


func is_open() -> bool:
	return keys != null and keys.visible


## Shown while chat is open and the gamepad is the input in use; hidden as
## soon as a real keyboard / mouse is used (then the chat line gets the focus
## back for normal typing) or chat closes.
func update(active: bool) -> void:
	var want: bool = active and pad.used and pad.hud != null and pad.hud.has_method("is_chat_open") and pad.hud.is_chat_open()
	if want:
		if keys == null:
			keys = OnScreenKeyboard.new()
			keys.target = pad.hud.chat_input()
			keys.anchor_left = 0.5
			keys.anchor_right = 0.5
			keys.anchor_top = 1.0
			keys.anchor_bottom = 1.0
			keys.grow_horizontal = Control.GROW_DIRECTION_BOTH
			keys.grow_vertical = Control.GROW_DIRECTION_BEGIN
			keys.offset_bottom = -90   # above the shortcut bar
			keys.send_requested.connect(func(): pad.hud.submit_chat())
			keys.close_requested.connect(func(): pad.hud.open_chat(false))
			pad.hud.add_ui(keys)
		if not keys.visible:
			keys.visible = true
			keys.first_key().grab_focus.call_deferred()
	elif is_open():
		keys.visible = false
		if pad.hud.is_chat_open():
			pad.hud.chat_input().grab_focus()


func press(b: int) -> void:
	match b:
		JOY_BUTTON_A:
			var f := pad.focused()
			if f is BaseButton and keys.is_ancestor_of(f):
				f.pressed.emit()
			else:
				keys.first_key().grab_focus()
		JOY_BUTTON_B:
			if not keys.backspace():
				pad.hud.open_chat(false)   # nothing left to delete: close chat
		JOY_BUTTON_X:
			keys.type_text(" ")
		JOY_BUTTON_Y:
			keys.toggle_caps()
		JOY_BUTTON_LEFT_SHOULDER, JOY_BUTTON_RIGHT_SHOULDER:
			keys.toggle_layer()
		JOY_BUTTON_START:
			pad.hud.submit_chat()
		JOY_BUTTON_BACK:
			pad.hud.open_chat(false)
