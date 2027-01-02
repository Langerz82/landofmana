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
## The gamepad in game: the menu bar, windows, the "how many?" popup digit by digit,
## a dropdown, the colour picker, scroll bars and typing chat. No gamepad needed: its
## buttons are sent as events, and what it polls (stick, D-pad) is called directly.
## Run: godot --headless res://tests/gamepad_test.tscn

const UP := Types.Orientation.UP
const DOWN := Types.Orientation.DOWN
const LEFT := Types.Orientation.LEFT
const RIGHT := Types.Orientation.RIGHT

var pad: Gamepad


func press(button: int) -> void:
	for pressed in [true, false]:
		var e := InputEventJoypadButton.new()
		e.button_index = button
		e.pressed = pressed
		get_viewport().push_input(e)
		await get_tree().process_frame


func stick(dir: int) -> void:
	pad._navigate(0)
	pad._navigate(dir)
	pad._navigate(0)
	await wait(50)


func focus_name() -> String:
	var f := get_viewport().gui_get_focus_owner()
	return "" if f == null else (f.text if f is Button else f.get_class())


func run() -> void:
	check("enter world", await until(func(): return world.started and world.map_status >= 2, 15000))
	await wait(500)
	pad = hud.gamepad

	await press(JOY_BUTTON_START)
	check("Start opens the settings, with something selected", hud.window("settings").visible and focus_name() != "", focus_name())
	var first := get_viewport().gui_get_focus_owner()
	await stick(DOWN)
	check("the stick moves the selection", get_viewport().gui_get_focus_owner() != first, focus_name())
	await press(JOY_BUTTON_B)
	check("B closes the window", not hud.window("settings").visible)

	await press(JOY_BUTTON_BACK)
	check("Select selects the menu bar", pad.bar_mode and hud.menu._menu_toggle.has_focus())
	await press(JOY_BUTTON_A)
	await wait(100)
	check("A opens the menu", hud.window("menu").visible)
	await press(JOY_BUTTON_B)   # leaves the menu bar first
	await press(JOY_BUTTON_B)
	check("and B closes it", not hud.window("menu").visible and not pad.bar_mode)

	var counted := [-1]
	hud.modals.ask_count("How many?", 250, 500, func(n): counted[0] = n)
	await wait(100)
	hud.modals.focus_default()
	await press(JOY_BUTTON_A)
	for dir in [UP, LEFT, UP, LEFT, DOWN, RIGHT, UP]:
		await stick(dir)
	check("a number is edited digit by digit", int(hud.modals._spin.value) == 171, str(hud.modals._spin.value))
	check("with leading zeros", hud.modals._spin.get_line_edit().text == "171", hud.modals._spin.get_line_edit().text)
	await press(JOY_BUTTON_A)   # done editing
	await press(JOY_BUTTON_START)
	check("nothing behind the popup reacts", not hud.window("settings").visible)
	hud.modals._finish(true)
	check("the number is passed on", counted[0] == 171, str(counted[0]))

	hud.open_window("uisettings")
	await wait(200)
	var w := hud.window("uisettings")
	var option: OptionButton = w.find_children("*", "OptionButton", true, false)[0]
	var was := option.selected
	option.show_popup()
	await wait(100)
	await stick(DOWN)
	pad.dropdown.handle([true, false])
	await wait(100)
	check("a dropdown is picked from", option.selected != was and not option.get_popup().visible, "%d -> %d" % [was, option.selected])
	option.select(was)
	option.item_selected.emit(was)

	var button: ColorPickerButton = w.find_children("*", "ColorPickerButton", true, false)[0]
	var color := button.color
	button.get_popup().popup()
	await wait(100)
	pad.colors.poll([false, false], 0)
	pad.colors.poll([true, false], 0)   # edit what is selected first
	for dir in [LEFT, 0, LEFT, 0, RIGHT, 0, LEFT, 0]:
		pad.colors.poll([false, false], dir)
	var changed := button.color
	pad.colors.poll([false, true], 0)   # cancel
	check("a colour is changed, and B takes it back", changed != color and button.color.is_equal_approx(color), "%s %s %s" % [color, changed, button.color])
	pad.colors.poll([false, true], 0)
	check("and closes the picker", not button.get_popup().visible)
	hud.close_all_windows()

	hud.open_window("quests")
	await wait(100)
	var bar := VScrollBar.new()
	bar.max_value = 1000
	bar.page = 100
	hud.add_ui(bar)
	pad.scroll.step_bar(bar, DOWN)
	check("a scroll bar scrolls", bar.value > 0, str(bar.value))
	bar.queue_free()
	hud.close_all_windows()

	pad.set_process(false)   # it would find no gamepad, and hide the keyboard
	hud.open_chat(true)
	pad.used = true
	pad.keyboard.update(true)
	await wait(100)
	check("chat shows the keyboard", pad.keyboard.is_open())
	await press(JOY_BUTTON_A)
	await press(JOY_BUTTON_X)
	await press(JOY_BUTTON_A)
	check("which types", hud.chat_input().text == "q q", hud.chat_input().text)
	await press(JOY_BUTTON_START)
	check("and sends", not hud.is_chat_open())

	world.audio.toggle_music(world.map_index)   # the music key
	hud.open_window("soundsettings")
	check("the sound settings show what the music key did", hud.window("soundsettings")._music.button_pressed == world.audio.music_on)
	world.audio.toggle_music(world.map_index)
	hud.close_all_windows()

	world.player.stats["free"] = 5
	hud.open_window("stats")
	await wait(100)
	pad.used = true
	var plus := func() -> Array: return hud.window("stats")._stats_box.find_children("*", "Button", true, false)
	plus.call()[2].grab_focus()
	pad.keep_focus()
	world.data.stats_changed.emit()   # the window makes its buttons again
	await wait(50)
	pad.keep_focus()
	check("what was selected is still, after the window was made again", plus.call()[2].has_focus(), focus_name())
	hud.close_all_windows()

	pad.cursor.set_nav_mouse(true)
	check("Y moves the cursor instead", pad.cursor.nav_mouse)
	pad.cursor.set_nav_mouse(false)
	_report()
