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

extends GameWindow
## Every menu option as a big labelled button, opened from the single Menu
## button that replaces the icon bar (HudMenu.is_compact()).

## Short names for the buttons (the bar's tooltips are longer).
const LABELS := {
	"inventory": "Items", "stats": "Player", "town": "Town", "gemshop": "Store",
}
const COLUMNS := 3
const BUTTON_SIZE := Vector2(118, 80)

## [window, icon x, icon y, tooltip, hotkey] entries (HudMenu.MENU), set before
## the window is added.
var entries: Array = []
## window name -> its Button
var buttons := {}


func _init() -> void:
	super._init("MENU")


func build() -> void:
	var grid := GridContainer.new()
	grid.columns = COLUMNS
	grid.add_theme_constant_override("h_separation", 6)
	grid.add_theme_constant_override("v_separation", 6)
	grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	content.add_child(grid)
	for e in entries:
		var b := _button(e)
		buttons[e[0]] = b
		grid.add_child(b)


func _button(e: Array) -> Button:
	var wname: String = e[0]
	var b := Button.new()
	b.text = LABELS.get(wname, str(e[3]).get_slice(" (", 0))
	b.icon = load(e[1]) if e[1] is String else UiStyle.menu_icon(e[1], e[2])
	b.expand_icon = true
	b.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
	b.vertical_icon_alignment = VERTICAL_ALIGNMENT_TOP
	b.add_theme_constant_override("icon_max_width", 36)
	b.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	b.clip_text = true
	b.custom_minimum_size = BUTTON_SIZE
	b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	UiStyle.style_button(b)
	b.pressed.connect(func():
		close()
		hud.menu_action(wname))
	return b
