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

class_name HudChat
extends HudPart
## The chat log and the line to type in.

const MAX_CHAT_LINES := 60
## Chat log lines are removed this long after they were added (ms).
const CHAT_LINE_LIFETIME_MS := 30000
var _chat_log: RichTextLabel
var input_line: LineEdit
var _chat_lines: Array = []
var _chat_times: Array = []   # ms tick each _chat_lines entry was added
## Admin mode: the chat log keeps every line (no MAX_CHAT_LINES cap, no
## CHAT_LINE_LIFETIME_MS expiry) and scrolls with the mouse wheel.
var _keep_chat := false
var _chat_wanted := true   # Settings -> Chat log (shown unless CrazyGames disables chat)
var log_box: VBoxContainer
const CHAT_OPACITY := 0.75     # default chat log opacity (UI Settings -> Chat opacity)
const CHAT_OPACITY_MIN := 0.1
## Chat log size, as fractions of the HUD area (screen size / UI scale):
## CHAT_WIDTH_FRAC of its width, CHAT_HEIGHT_FRAC of its shorter side (height
## or width) tall when opened, and CHAT_PAD_FRAC of its shorter side in from the left and bottom edges (on
## top of the safe area the HUD already sits in: camera cutouts, rounded
## corners, gesture bar).
const CHAT_WIDTH_FRAC := 0.45
const CHAT_HEIGHT_FRAC := 0.4
const CHAT_PAD_FRAC := 0.025
## Closed (the default), the log is this many lines of text tall; a click /
## tap on the strip along its bottom opens it (CHAT_HEIGHT_FRAC) and back.
const CHAT_CLOSED_LINES := 3
const CHAT_TOGGLE_HEIGHT := 18.0   # the bottom strip (HUD units)
## Phones / tablets: a taller strip, and a tap anywhere on the log opens /
## closes it too (_on_chat_log_input).
const CHAT_TOGGLE_HEIGHT_MOBILE := 34.0
const CHAT_TAP_SLOP := 12.0        # a touch that moves further than this is a drag, not a tap
var _chat_tap_from = null          # where a touch on the chat log started (null = none)
var _chat_toggle: Button
var _chat_expanded := false   # Settings file: [ui] chatexpanded


func build(root: Control) -> void:
	var box := VBoxContainer.new()
	log_box = box
	box.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	box.grow_vertical = Control.GROW_DIRECTION_BEGIN
	box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(box)
	_chat_log = RichTextLabel.new()
	_chat_log.bbcode_enabled = true
	_chat_log.scroll_following = true
	_chat_log.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_chat_log.mouse_filter = _chat_log_mouse_filter()
	_chat_log.gui_input.connect(_on_chat_log_input)
	_chat_log.add_theme_constant_override("outline_size", 3)
	_chat_log.add_theme_color_override("font_outline_color", Color.BLACK)
	_chat_log.add_theme_font_size_override("normal_font_size", 16)
	# Solid black background behind the chat log; the whole log (background
	# and text) is then faded by UI Settings -> "Chat opacity" (set_chat_opacity).
	var chat_bg := StyleBoxFlat.new()
	chat_bg.bg_color = Color(0, 0, 0, 0.5)
	chat_bg.set_corner_radius_all(4)
	chat_bg.set_content_margin_all(6)
	chat_bg.content_margin_bottom = _chat_toggle_height() + 2   # room for the open / close strip
	_chat_log.add_theme_stylebox_override("normal", chat_bg)
	box.add_child(_chat_log)
	set_chat_opacity(chat_opacity())
	# Strip along the bottom of the log: click / tap to open it to
	# CHAT_HEIGHT_FRAC of the screen's shorter side, or close it to CHAT_CLOSED_LINES.
	_chat_expanded = bool(Config.get_setting("ui", "chatexpanded", false))
	_chat_toggle = Button.new()
	_chat_toggle.flat = true
	_chat_toggle.focus_mode = Control.FOCUS_NONE   # Enter must still open the chat line
	_chat_toggle.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	_chat_toggle.add_theme_font_size_override("font_size", 18 if UiStyle.is_mobile() else 12)
	_chat_toggle.add_theme_color_override("font_color", Color(1, 1, 1, 0.7))
	var strip := StyleBoxFlat.new()
	strip.bg_color = Color(1, 1, 1, 0.08)
	strip.corner_radius_bottom_left = 4
	strip.corner_radius_bottom_right = 4
	strip.set_content_margin_all(0)
	var strip_hover := strip.duplicate() as StyleBoxFlat
	strip_hover.bg_color = Color(1, 1, 1, 0.2)
	_chat_toggle.add_theme_stylebox_override("normal", strip)
	_chat_toggle.add_theme_stylebox_override("hover", strip_hover)
	_chat_toggle.add_theme_stylebox_override("pressed", strip_hover)
	_chat_toggle.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	_chat_toggle.offset_top = -_chat_toggle_height()
	_chat_toggle.offset_bottom = 0
	_chat_toggle.pressed.connect(func(): set_chat_expanded(not _chat_expanded))
	_chat_log.add_child(_chat_toggle)
	# The closed height follows the text size (Settings -> Font size).
	_chat_log.theme_changed.connect(layout, CONNECT_DEFERRED)
	input_line = LineEdit.new()
	input_line.placeholder_text = "Type a message and press Enter..."
	input_line.max_length = 256
	Types.filter_input(input_line, Types.strip_chat)  # no < > in chat
	input_line.visible = false
	input_line.text_submitted.connect(_on_chat_submitted)
	box.add_child(input_line)


func _push_line(bb: String) -> void:
	_chat_lines.append(bb)
	_chat_times.append(Time.get_ticks_msec())
	if not _keep_chat and _chat_lines.size() > MAX_CHAT_LINES:
		_chat_lines.pop_front()
		_chat_times.pop_front()
	_chat_log.text = "\n".join(_chat_lines)


## Drops chat log lines older than CHAT_LINE_LIFETIME_MS.
func _process(_d: float) -> void:
	var now := Time.get_ticks_msec()
	if _keep_chat or _chat_log == null or _chat_times.is_empty():
		return
	var n := 0
	while n < _chat_times.size() and now - int(_chat_times[n]) >= CHAT_LINE_LIFETIME_MS:
		n += 1
	if n == 0:
		return
	_chat_lines = _chat_lines.slice(n)
	_chat_times = _chat_times.slice(n)
	_chat_log.text = "\n".join(_chat_lines)


## Admin mode on/off (SocialCallbacks.on_notify ADMIN_MODE): see _keep_chat.
func set_keep_chat(on: bool) -> void:
	_keep_chat = on
	if _chat_log:
		# PASS: takes the mouse wheel to scroll, other clicks go on to the game
		_chat_log.mouse_filter = _chat_log_mouse_filter()
		_chat_log.scroll_to_line(maxi(0, _chat_log.get_line_count() - 1))


func _esc(t: String) -> String:
	return t.replace("[", "[lb]")


func add_chat(who: String, text: String, color := Color(1, 1, 0)) -> void:
	var prefix := (_esc(who) + ": ") if who != "" else ""
	_push_line("[color=#%s]%s%s[/color]" % [color.to_html(false), prefix, _esc(text)])


func add_notification(text: String) -> void:
	_push_line("[color=#80ff80]%s[/color]" % _esc(text))


func add_game_notification(kind: String, text: String) -> void:
	_push_line("[color=#ffff00]%s: %s[/color]" % [_esc(kind), _esc(text)])


func is_chat_open() -> bool:
	return input_line.visible


func open_chat(open: bool) -> void:
	if CrazySDK.disable_chat:
		open = false   # CrazyGames "disable chat" setting
	input_line.visible = open
	layout()   # the chat line goes below the log, which keeps its height
	if open:
		input_line.grab_focus()
		if hud.world:
			hud.world.release_keys()
	else:
		input_line.release_focus()


## Gamepad on-screen keyboard: the chat line it types into, sending it, and
## adding the keyboard to the (UI-scaled) HUD.
func chat_input() -> LineEdit:
	return input_line


func submit_chat() -> void:
	_on_chat_submitted(input_line.text)


func _on_chat_submitted(text: String) -> void:
	if hud.world and text.strip_edges() != "":
		hud.world.say(text)
	input_line.text = ""
	open_chat(false)


func set_chat_visible(v: bool) -> void:
	_chat_wanted = v
	if _chat_log:
		_chat_log.visible = v and not CrazySDK.disable_chat


## Chat log opacity (background and text together), 0.1..1: UI Settings.
func chat_opacity() -> float:
	return clampf(float(Config.get_setting("ui", "chatopacity", CHAT_OPACITY)), CHAT_OPACITY_MIN, 1.0)


func set_chat_opacity(a: float) -> void:
	if _chat_log:
		_chat_log.modulate.a = clampf(a, CHAT_OPACITY_MIN, 1.0)


## CrazyGames settings changed (disable chat can be switched while playing).
func on_crazy_settings() -> void:
	set_chat_visible(_chat_wanted)
	if CrazySDK.disable_chat and is_chat_open():
		input_line.text = ""
		open_chat(false)


## Chat log in the bottom-left corner of the HUD (the safe area), the same
## gap from the left and bottom edges (CHAT_PAD_FRAC of the shorter side),
## CHAT_WIDTH_FRAC of its width. Closed it is
## CHAT_CLOSED_LINES of text tall; opened, CHAT_HEIGHT_FRAC of the screen's
## height or width, whichever is shorter (set_chat_expanded). In HUD units, so the fractions hold at any UI scale.
func layout() -> void:
	if log_box == null:
		return
	var vp := hud.ui_size()
	var w := maxf(100.0, vp.x * CHAT_WIDTH_FRAC)
	var h := minf(vp.x, vp.y) * CHAT_HEIGHT_FRAC
	if not _chat_expanded:
		h = minf(h, _chat_closed_height())
	if input_line and input_line.visible:
		h += input_line.get_combined_minimum_size().y + log_box.get_theme_constant("separation")
	var pad := minf(vp.x, vp.y) * CHAT_PAD_FRAC
	# Offsets from the bottom-left anchor (setting `position` here would be absolute).
	log_box.custom_minimum_size.x = w
	log_box.offset_left = pad
	log_box.offset_right = pad + w
	log_box.offset_bottom = -pad
	log_box.offset_top = -pad - h
	if _chat_toggle:
		_chat_toggle.text = "v" if _chat_expanded else "^"
		_chat_toggle.tooltip_text = "Show less chat" if _chat_expanded else "Show more chat"


## Height (HUD units) of the closed chat log: CHAT_CLOSED_LINES lines of text
## at the log's current font size, plus its padding and the bottom strip.
func _chat_closed_height() -> float:
	var font := _chat_log.get_theme_font("normal_font")
	var fs := _chat_log.get_theme_font_size("normal_font_size")
	var line_h := font.get_height(fs) + _chat_log.get_theme_constant("line_separation")
	var sb := _chat_log.get_theme_stylebox("normal")
	return CHAT_CLOSED_LINES * line_h + (sb.get_minimum_size().y if sb else 0.0) + 2.0


func _chat_toggle_height() -> float:
	return CHAT_TOGGLE_HEIGHT_MOBILE if UiStyle.is_mobile() else CHAT_TOGGLE_HEIGHT


## Desktop: clicks go through the log to the game (admin mode: PASS, so the
## wheel scrolls it). Phones / tablets: the log takes touches, so a tap on it
## opens / closes it (_on_chat_log_input) instead of walking there.
func _chat_log_mouse_filter() -> Control.MouseFilter:
	if UiStyle.is_mobile():
		return Control.MOUSE_FILTER_STOP
	return Control.MOUSE_FILTER_PASS if _keep_chat else Control.MOUSE_FILTER_IGNORE


## Phones / tablets: a tap on the chat log (a touch that ends close to where
## it started; a drag is left alone so the log can still be scrolled) opens
## or closes it, like the strip along its bottom.
func _on_chat_log_input(event: InputEvent) -> void:
	if not UiStyle.is_mobile():
		return
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			_chat_tap_from = event.position
		elif _chat_tap_from != null:
			if event.position.distance_to(_chat_tap_from) <= CHAT_TAP_SLOP:
				set_chat_expanded(not _chat_expanded)
			_chat_tap_from = null
		_chat_log.accept_event()


func is_chat_expanded() -> bool:
	return _chat_expanded


## Opens (CHAT_HEIGHT_FRAC of the screen's shorter side) or closes (CHAT_CLOSED_LINES) the
## chat log; remembered in the settings.
func set_chat_expanded(on: bool) -> void:
	_chat_expanded = on
	Config.set_setting("ui", "chatexpanded", on)
	layout()
	if _chat_log:
		_chat_log.scroll_to_line(maxi(0, _chat_log.get_line_count() - 1))
