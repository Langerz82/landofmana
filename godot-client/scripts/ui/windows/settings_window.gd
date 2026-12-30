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

class_name SettingsWindow
extends GameWindow
## Settings (settingshandler.js): chat log, on-screen joystick, fullscreen and
## zoom. Sound, music and their volumes are in the Sound Settings window, and
## health bar speed, font size, UI scale, shortcut bar
## layout and colours in the UI Settings window (buttons below). Saved in
## user://settings.cfg.

var _scroll: ScrollContainer
var _zoom: SpinBox
var _fullscreen: CheckButton
var _pickers: Dictionary = {}   # setting key -> [ColorPickerButton, default]

const BAR_SPEEDS := [["Instant", 0], ["Fast (250 ms)", 250], ["Normal (500 ms)", 500], ["Slow (1000 ms)", 1000]]
const SHORTCUT_STYLES := [["Horizontal ascending", "horizontal-asc"], ["Horizontal descending", "horizontal-desc"],
	["Vertical ascending", "vertical-asc"], ["Vertical descending", "vertical-desc"]]


func _init() -> void:
	super._init("SETTINGS", Vector2(380, 0))


## Rows go in a scroll box: it scrolls when large fonts make them taller than
## the screen. (Shared with UiSettingsWindow.)
func _begin_rows() -> void:
	_scroll = ScrollContainer.new()
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	content.add_child(_scroll)
	flex_scroll = _scroll   # takes the height left (GameWindow.fit_content())
	var rows := VBoxContainer.new()
	rows.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	rows.add_theme_constant_override("separation", 6)
	_scroll.add_child(rows)
	content = rows


func build() -> void:
	_begin_rows()
	_toggle("Chat log", "ui", "chat", true, func(v): hud.set_chat_visible(v))
	_toggle("Joystick", "ui", "joystick", UiStyle.is_mobile(), func(v): hud.set_joystick_visible(v))
	_toggle("Touch buttons", "ui", "touchbuttons", UiStyle.is_mobile(), func(v): hud.set_touch_buttons_visible(v))
	# CrazyGames has its own fullscreen button; in-game ones are not allowed there.
	if not CrazySDK.is_build():
		_fullscreen = _toggle("Fullscreen", "ui", "fullscreen", false, func(v):
			DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_FULLSCREEN if v else DisplayServer.WINDOW_MODE_WINDOWED))
	# Zoom: a number field in steps of 0.1; lower = closer, higher = further.
	var zoom := SpinBox.new()
	zoom.min_value = World.ZOOM_MIN
	zoom.max_value = World.ZOOM_MAX
	zoom.step = World.ZOOM_STEP
	zoom.value = snappedf(float(Config.get_setting("ui", "gamezoom", World.default_zoom())), World.ZOOM_STEP)
	zoom.tooltip_text = "Lower = closer, higher = further, %.1f to %.1f (default %.1f)" % [World.ZOOM_MIN, World.ZOOM_MAX, World.DEFAULT_ZOOM]
	zoom.value_changed.connect(func(v: float):
		var z := snappedf(clampf(v, World.ZOOM_MIN, World.ZOOM_MAX), World.ZOOM_STEP)
		Config.set_setting("ui", "gamezoom", z)
		world.set_zoom(z))
	_row("Zoom", zoom)
	_zoom = zoom
	content.add_child(UiStyle.button("UI Settings", open_ui_settings))
	content.add_child(UiStyle.button("Sound Settings", open_sound_settings))
	content.add_child(UiStyle.button("Terms of Service", func(): Config.open_terms()))
	content.add_child(UiStyle.button("Privacy Policy", func(): Config.open_privacy_policy()))
	content.add_child(HSeparator.new())
	# Guest-only (CrazyGames): back to the character list, there's no other account to log in to.
	var leave := "Log out" if Config.account_login_allowed() else "Change character"
	content.add_child(UiStyle.button(leave, func(): hud.back_to_login.emit()))


## The zoom can also change by pinching the map, and a browser leaves fullscreen
## on Escape: show how they are now.
func refresh() -> void:
	if _fullscreen and OS.has_feature("web"):
		var on := DisplayServer.window_get_mode() == DisplayServer.WINDOW_MODE_FULLSCREEN
		_fullscreen.set_pressed_no_signal(on)
		_fullscreen.text = "On" if on else "Off"
	if _zoom:
		_zoom.set_value_no_signal(snappedf(float(Config.get_setting("ui", "gamezoom", World.default_zoom())), World.ZOOM_STEP))


## Swap this window for the UI Settings window (colours, font size, UI scale).
func open_ui_settings() -> void:
	close()
	hud.open_window("uisettings")


## Swap this window for the Sound Settings window (sound, music, volumes).
func open_sound_settings() -> void:
	close()
	hud.open_window("soundsettings")


## Show all rows when they fit, otherwise as many as fit (GameWindow
## fit_content() sizes the height via flex_scroll) and scroll.
func _place() -> void:
	if _scroll:
		var rows: Control = _scroll.get_child(0)
		_scroll.custom_minimum_size.x = rows.get_combined_minimum_size().x
	super._place()


func _row(text: String, c: Control) -> void:
	var h := HBoxContainer.new()
	var l := UiStyle.label(text, 14)
	l.custom_minimum_size = Vector2(130, 0)
	h.add_child(l)
	c.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	h.add_child(c)
	content.add_child(h)


func _toggle(text: String, section: String, key: String, default_value: bool, apply: Callable) -> CheckButton:
	var b := CheckButton.new()
	b.button_pressed = bool(Config.get_setting(section, key, default_value))
	b.text = "On" if b.button_pressed else "Off"
	b.toggled.connect(func(v: bool):
		b.text = "On" if v else "Off"
		Config.set_setting(section, key, v)
		apply.call(v))
	_row(text, b)
	return b


## A colour setting; `with_alpha` also lets the player pick the opacity.
func _color(text: String, key: String, default_value: String, with_alpha := false) -> void:
	var cp := ColorPickerButton.new()
	cp.color = Color(str(Config.get_setting("ui", key, default_value)))
	cp.edit_alpha = with_alpha
	cp.custom_minimum_size = Vector2(80, 28)
	cp.color_changed.connect(func(c: Color):
		Config.set_setting("ui", key, "#" + c.to_html(with_alpha))
		UiStyle.load_settings()
		hud.restyle())
	_pickers[key] = [cp, default_value]
	_row(text, cp)


func _reset_colors() -> void:
	for key in _pickers:
		var cp: ColorPickerButton = _pickers[key][0]
		Config.set_setting("ui", key, _pickers[key][1])
		cp.color = Color(str(_pickers[key][1]))
	UiStyle.load_settings()
	hud.restyle()
