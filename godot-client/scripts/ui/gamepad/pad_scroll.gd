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

class_name PadScroll
extends GamepadPart
## Scroll bars: selecting them and scrolling with the stick.

const SB_REPEAT_MS := 60
var direction := 0
var _sb_next := 0
var _sb_since := 0


## The scroll bars of the window the gamepad is in become selectable (Godot
## leaves them out of focus navigation) -- only once the gamepad is used, so
## mouse clicks on a scroll bar don't take the focus otherwise. Only across
## them: a vertical bar is reached moving left / right, a horizontal one
## moving up / down (else going down a list could jump onto the bar beside it).
func prepare(dir: int) -> void:
	var w = pad.top_window()
	if w == null:
		return
	var sideways := dir == Types.Orientation.LEFT or dir == Types.Orientation.RIGHT
	for sc in w.find_children("*", "ScrollContainer", true, false):
		var vb: ScrollBar = sc.get_v_scroll_bar()
		var hb: ScrollBar = sc.get_h_scroll_bar()
		vb.focus_mode = Control.FOCUS_ALL if sideways else Control.FOCUS_NONE
		hb.focus_mode = Control.FOCUS_NONE if sideways else Control.FOCUS_ALL


func scrolls_along(sb: ScrollBar, dir: int) -> bool:
	if sb is VScrollBar:
		return dir == Types.Orientation.UP or dir == Types.Orientation.DOWN
	return dir == Types.Orientation.LEFT or dir == Types.Orientation.RIGHT


func step_bar(sb: ScrollBar, dir: int) -> void:
	var now := Time.get_ticks_msec()
	if dir != direction:
		direction = dir
		_sb_since = now
		_sb_next = now + Gamepad.NAV_REPEAT_MS   # one step, then repeat after a pause
	elif now < _sb_next:
		return
	else:
		_sb_next = now + SB_REPEAT_MS
	var held := now - _sb_since
	var mult := 1.0 if held < 800 else 3.0
	var step := sb.custom_step if sb.custom_step > 0 else maxf(sb.page * 0.15, 16.0)
	var sgn := 1.0 if dir == Types.Orientation.DOWN or dir == Types.Orientation.RIGHT else -1.0
	sb.value = clampf(sb.value + step * mult * sgn, sb.min_value, sb.max_value - sb.page)
