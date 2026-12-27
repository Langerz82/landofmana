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
## Colours, font size and UI scale live in their own "UI Settings" window,
## opened with the "UI Settings" button in Settings (real mouse clicks).
## Run: godot res://tests/ui_settings_window_test.tscn [-- --shots=DIR]


func button(w: Node, text: String) -> Button:
	for b in w.find_children("*", "Button", true, false):
		if b.text == text:
			return b
	return null


func run() -> void:
	check("enter world", await until(func(): return world.started and world.map_status >= 2, 15000))
	await wait(500)
	var sw: GameWindow = hud.window("settings")
	var uw: GameWindow = hud.window("uisettings")
	check("UI Settings window exists", uw != null and uw is UiSettingsWindow)
	sw.open()
	await wait(300)
	check("settings has no colour pickers", sw.find_children("*", "ColorPickerButton", true, false).is_empty())
	var sw_spins := sw.find_children("*", "SpinBox", true, false)
	check("settings has only the zoom field (no font size / UI scale)", sw_spins.size() == 1 and sw_spins[0].tooltip_text.begins_with("Lower = closer"))
	check("settings has no dropdowns (shortcuts and health bars are in UI Settings)", sw.find_children("*", "OptionButton", true, false).is_empty())
	var b := button(sw, "UI Settings")
	check("settings has a UI Settings button", b != null)
	await shot("settings_window")
	await mouse_click(b.get_global_rect().get_center())
	await wait(300)
	check("click opens UI Settings", uw.visible)
	check("settings closes", not sw.visible)
	check("title", uw._title_label.text == "UI SETTINGS", uw._title_label.text)
	check("4 colour pickers", uw.find_children("*", "ColorPickerButton", true, false).size() == 4)
	var spins := uw.find_children("*", "SpinBox", true, false)
	check("font size, UI scale and chat opacity", spins.size() == 3 and spins[0].tooltip_text.begins_with("1 = normal size") and spins[1].tooltip_text.begins_with("Size of the whole"))
	check("reset colours button", button(uw, "Reset colours") != null)
	var hbo: Array = uw.find_children("*", "OptionButton", true, false)
	check("health bars and shortcuts in UI Settings", hbo.size() == 2 and hbo[0].get_item_text(0) == "Instant")
	var order: Array = []
	for r in uw.content.get_children():
		if r is HBoxContainer:
			order.append(r.get_child(0).text)
	check("order: colours at the bottom", order == ["Font size", "UI scale", "Health bars", "Shortcuts", "Chat opacity", "Menu color", "Button color", "Panel border", "Panel background"], str(order))
	var hs := int(Config.get_setting("ui", "healthbarms", 500))
	hbo[0].select(3)
	hbo[0].item_selected.emit(3)
	check("health bar speed saved from here", SmoothBar.duration_ms() == 1000)
	Config.set_setting("ui", "healthbarms", hs)
	var vp := get_viewport().get_visible_rect().size
	var c := uw.get_global_rect().get_center()
	check("UI Settings centred", absf(c.x - vp.x / 2) < 2, str(uw.get_global_rect()))
	await shot("ui_settings_window")
	# A change still applies right away.
	var old_fs := UiStyle.font_scale
	spins[0].value = 1.5
	await wait(200)
	check("font size works from here", is_equal_approx(UiStyle.font_scale, 1.5))
	spins[0].value = old_fs
	await wait(200)
	await mouse_click(button(uw, "Back to Settings").get_global_rect().get_center())
	await wait(300)
	check("Back returns to Settings", sw.visible and not uw.visible)
	sw.close()
	_report()
