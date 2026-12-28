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

class_name Hud
extends CanvasLayer
## In-game HUD: player bars, target frame, chat, announcements, NPC dialogue,
## death / error windows. Replaces the HTML/CSS HUD of the JS client.

signal respawn_pressed
signal back_to_login

const KOMIKA := preload("res://assets/fonts/KOMIKAH.ttf")
const PIXEL := preload("res://assets/fonts/graphicpixel-webfont.ttf")
## Base font size of the entity names in the HUD: the player's name in the
## player panel and the target's name in the target frame (scaled by the Font
## size and UI scale settings like all HUD text). Names above the entities in
## the world: overlay.gd NAME_SIZE.
const HUD_NAME_SIZE := 12
const MAX_CHAT_LINES := 60
## Chat log lines are removed this long after they were added (ms).
const CHAT_LINE_LIFETIME_MS := 30000

var world = null
var _name_label: Label
var _hp_bar: SmoothBar
var _ep_bar: ProgressBar
var _xp_bar: ProgressBar
var _hp_text: Label
var _ep_text: Label
var _gold_label: Label
var _target_panel: PanelContainer
var _player_panel: PanelContainer
var _help: Label   # key hints, top right (desktop only)
var _target_name: Label
var _target_bar: SmoothBar
var _chat_log: RichTextLabel
var _chat_input: LineEdit
var _announce: Label
var _dialogue_panel: PanelContainer
var _dialogue_text: Label
var _dialogue_name: Label
var _dialogue_pic: TextureRect
var _died_panel: PanelContainer
var _error_panel: PanelContainer
var _error_text: Label
var _loading: Label
var _blackout: ColorRect
var _debug: Label
var _debug_on := false  # FPS / coordinates: off until /debug on (or F3)
const ANNOUNCE_PX := 20.0   # page / logical pixels (_size_announcement)
const ANNOUNCE_MAX := 18
var _announcements: Array = []
var _announce_until := 0
var _target = null
var _chat_lines: Array = []
var _chat_times: Array = []   # ms tick each _chat_lines entry was added
## Admin mode: the chat log keeps every line (no MAX_CHAT_LINES cap, no
## CHAT_LINE_LIFETIME_MS expiry) and scrolls with the mouse wheel.
var _keep_chat := false
var _chat_wanted := true   # Settings -> Chat log (shown unless CrazyGames disables chat)
var _root: Control
var windows: Dictionary = {}     # name -> GameWindow
var modals: Modals
var shortcut_bar: ShortcutBar
var joystick: TouchJoystick
var _touch_buttons: Control   # holds the Action and Target touch buttons
## Phones (not tablets): windows are as tall as the screen beside the
## shortcut bar and stay clear of it (window_sheet_area()). Worked out once: is_tablet() asks the browser on web.
var _phone := false
const SHEET_MARGIN := 6.0      # gap between a window sheet and the screen edges
const SHEET_MIN_SIZE := Vector2(240, 180)   # smaller than this: back to normal windows
var gamepad: Gamepad
var _menu: BoxContainer
var _menu_panel: PanelContainer
var _menu_toggle: Button   # before the menu icons (left of a row / above a column): hides / shows them
var _menu_row: BoxContainer   # toggle + icons, laid out the same way as the icons
var _menu_flyout: PanelContainer   # the open group's icons, beside its menu button
var _flyout_box: BoxContainer
var _flyout_group := ""            # MENU_LAYOUT id of the open group ("" = closed)
var _flyout_button: Control        # the group button the flyout belongs to
# Alarm box (quest / achievement alerts): same size and place as the NPC
# dialogue box, one at a time, never together with a dialogue.
const ALARM_GAP_MS := 500      # wait before each alert
const ALARM_DELAY_MS := 1000   # the same after a dialogue closes
const ALARM_SHOW_MS := 4000    # how long an alert stays up
const ALARM_BUSY_MS := 2500    # the same for news with more news waiting
const ALARM_STALE_MS := 10000  # news that has waited this long is old
const ALARM_FADE_MS := 400     # fade-out at the end
var _alarm: PanelContainer
var _alarm_icon: TextureRect
var _alarm_title: Label
var _alarm_text: Label
# News first: [title, text, kind, ms (left to show), icon, tag, total ms, queued at]
var _alarm_queue: Array = []
var _alarm_current: Array = []
var _alarm_until := 0          # >0 while an alert is showing
var _alarm_ready_at := 0       # earliest time the next alert may show
var _alarm_blocked_at := 0     # last time alerts were held back (_alarm_blocked)
var _player_menu: PopupMenu
var _sheet: Control = null   # open action sheet (its full-screen tap catcher)
const SHEET_WIDTH := 260.0
const SHEET_BUTTON_HEIGHT := 40.0
var _menu_player = null
var _chat_box: VBoxContainer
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
const BAR_MARGIN := 12.0      # gap between the menu / shortcut bars and the screen edge, and between the two bars
## Menu bar buttons: base size (HUD units) and an extra scale on top of the UI
## scale for the icon buttons and the show / hide button. Code-only setting.
const MENU_BUTTON_SIZE := 42.0
const MENU_BUTTON_SCALE := 1.0
var _chat_toggle: Button
var _chat_expanded := false   # Settings file: [ui] chatexpanded
var _hover = null
var _panels: Array = []
var _landscape = null   # last screen orientation seen on mobile (null = not known yet)


func _ready() -> void:
	layer = 10
	CrazySDK.settings_changed.connect(_on_crazy_settings)
	_phone = UiStyle.is_mobile() and not UiStyle.is_tablet()
	var root := Control.new()
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)
	# Map transitions: solid black over the world (under the HUD panels and the
	# "Loading..." text) until the new map is loaded and the teleport is done.
	_blackout = ColorRect.new()
	_blackout.color = Color.BLACK
	_blackout.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_blackout.mouse_filter = Control.MOUSE_FILTER_STOP   # no clicks into the old map
	_blackout.visible = false
	root.add_child(_blackout)
	_build_player_panel(root)
	_build_target_panel(root)
	_build_chat(root)
	_build_center_texts(root)
	_build_dialogue(root)
	_build_died(root)
	_build_error(root)
	_root = root
	UiStyle.load_settings()
	UiStyle.install_font_scaling(get_tree())
	if world != null and world.get("data") != null:
		_build_game_ui(root)
	UiStyle.set_hud_root(root)
	apply_ui_scale()
	_landscape = _is_landscape()
	get_viewport().size_changed.connect(_on_viewport_size_changed)
	announce("Welcome to Land Of Mana!", 5000)


# ------------------------------------------------------------- building

static func panel_style(alpha := 0.6) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.set_meta("panel_alpha", alpha)
	sb.bg_color = UiStyle.panel_bg_for(alpha)
	sb.border_color = UiStyle.panel_border
	sb.set_border_width_all(2)
	sb.set_corner_radius_all(6)
	sb.content_margin_left = 8
	sb.content_margin_right = 8
	sb.content_margin_top = 6
	sb.content_margin_bottom = 6
	return sb


func _bar(color: Color, height := 14, smooth := false) -> ProgressBar:
	var b: ProgressBar = SmoothBar.new() if smooth else ProgressBar.new()
	b.custom_minimum_size = Vector2(200, height)
	b.show_percentage = false
	var bg := StyleBoxFlat.new()
	bg.bg_color = Color(0, 0, 0, 0.7)
	bg.set_corner_radius_all(3)
	var fg := StyleBoxFlat.new()
	fg.bg_color = color
	fg.set_corner_radius_all(3)
	b.add_theme_stylebox_override("background", bg)
	b.add_theme_stylebox_override("fill", fg)
	return b


func _label(text: String, size := 14, font: Font = null, color := Color.WHITE) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	if font:
		l.add_theme_font_override("font", font)
	l.add_theme_color_override("font_color", color)
	l.add_theme_color_override("font_outline_color", Color.BLACK)
	l.add_theme_constant_override("outline_size", 4)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l


func _build_player_panel(root: Control) -> void:
	var p := PanelContainer.new()
	p.add_theme_stylebox_override("panel", panel_style())
	_panels.append(p)
	_player_panel = p
	p.position = Vector2(10, 10)
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(p)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 3)
	p.add_child(v)
	_name_label = _label("", HUD_NAME_SIZE, KOMIKA, Color(1, 1, 0))
	v.add_child(_name_label)
	var hp_row := Control.new()
	hp_row.custom_minimum_size = Vector2(220, 16)
	_hp_bar = _bar(Color(0.8, 0.1, 0.1), 16, true)
	_hp_bar.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	hp_row.add_child(_hp_bar)
	_hp_text = _label("", 11)
	_hp_text.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_hp_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_hp_text.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	hp_row.add_child(_hp_text)
	v.add_child(hp_row)
	var ep_row := Control.new()
	ep_row.custom_minimum_size = Vector2(220, 12)
	_ep_bar = _bar(Color(0.15, 0.45, 0.95), 12)
	_ep_bar.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	ep_row.add_child(_ep_bar)
	_ep_text = _label("", 10)
	_ep_text.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_ep_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_ep_text.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	ep_row.add_child(_ep_text)
	v.add_child(ep_row)
	_xp_bar = _bar(Color(0.2, 0.9, 0.9), 6)
	_xp_bar.custom_minimum_size = Vector2(220, 6)
	v.add_child(_xp_bar)
	_gold_label = _label("", 12, null, Color(1, 0.85, 0.3))
	v.add_child(_gold_label)


func _build_target_panel(root: Control) -> void:
	_target_panel = PanelContainer.new()
	_target_panel.add_theme_stylebox_override("panel", panel_style())
	_target_panel.set_anchors_preset(Control.PRESET_CENTER_TOP)
	_target_panel.position = Vector2(-120, 30)
	_target_panel.custom_minimum_size = Vector2(240, 0)
	_target_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_target_panel.visible = false
	root.add_child(_target_panel)
	_target_panel.resized.connect(_layout_target_panel)
	_target_panel.minimum_size_changed.connect(_layout_target_panel)
	var v := VBoxContainer.new()
	_target_panel.add_child(v)
	_target_name = _label("", HUD_NAME_SIZE, KOMIKA)
	_target_name.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	v.add_child(_target_name)
	_target_bar = _bar(Color(0.85, 0.15, 0.15), 16, true)   # same height as the player HP bar
	v.add_child(_target_bar)
	_player_panel.resized.connect(_layout_player_panel)   # also places the target frame
	_player_panel.minimum_size_changed.connect(_layout_player_panel)


const PLAYER_PANEL_POS := Vector2(10, 10)
const PANEL_GAP := 6.0

## Top edge of the status panels: the same as the player panel's usual spot,
## or just below the key hints (help text) when they are showing. In HUD units.
func _status_panels_top() -> float:
	var text := _help_text_rect()
	if text.has_area():
		return maxf(PLAYER_PANEL_POS.y, text.end.y + PANEL_GAP)
	return PLAYER_PANEL_POS.y


## Player status panel in the top-left corner, below the key hints when they
## are showing. Then the target frame is placed again, as it depends on the
## player panel. In HUD units.
func _layout_player_panel() -> void:
	if _player_panel == null:
		return
	_player_panel.reset_size()   # shrink to its content
	_player_panel.position = Vector2(PLAYER_PANEL_POS.x, _status_panels_top())
	_layout_target_panel()


## Area the key hints' text really covers (the label itself is much wider than
## its right-aligned text). Empty when there are no key hints. In HUD units.
func _help_text_rect() -> Rect2:
	if _help == null or not is_instance_valid(_help) or not _help.visible:
		return Rect2()
	var r := _help.get_rect()
	var font := _help.get_theme_font("font")
	var text_w := font.get_string_size(_help.text, HORIZONTAL_ALIGNMENT_LEFT, -1, _help.get_theme_font_size("font_size")).x
	var bottom := maxf(r.end.y, r.position.y + _help.get_combined_minimum_size().y)
	return Rect2(r.end.x - text_w, r.position.y, text_w, bottom - r.position.y)


## Target frame at the top middle, level with the player status panel (so
## also below the key hints when they are showing). If it would cover the
## player panel (narrow screen, big UI scale or font), it goes just below the
## player panel instead. Always sized to its content, so there is no empty
## space under the health bar. In HUD units.
func _layout_target_panel() -> void:
	if _target_panel == null or _player_panel == null:
		return
	var sz := _target_panel.get_combined_minimum_size()
	var parent_w := _target_panel.get_parent_area_size().x
	var want := Rect2(Vector2((parent_w - sz.x) / 2.0, _status_panels_top()), sz)
	var player := _player_panel.get_rect()
	if want.intersects(player):
		want.position = Vector2(player.position.x, player.end.y + PANEL_GAP)
	_target_panel.offset_left = want.position.x - _target_panel.anchor_left * parent_w
	_target_panel.offset_right = _target_panel.offset_left + sz.x
	_target_panel.offset_top = want.position.y
	_target_panel.offset_bottom = want.position.y + sz.y


func _build_chat(root: Control) -> void:
	var box := VBoxContainer.new()
	_chat_box = box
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
	_chat_log.theme_changed.connect(_layout_chat, CONNECT_DEFERRED)
	_chat_input = LineEdit.new()
	_chat_input.placeholder_text = "Type a message and press Enter..."
	_chat_input.max_length = 256
	Types.filter_input(_chat_input, Types.strip_chat)  # no < > in chat
	_chat_input.visible = false
	_chat_input.text_submitted.connect(_on_chat_submitted)
	box.add_child(_chat_input)


func _build_center_texts(root: Control) -> void:
	_announce = _label("", ANNOUNCE_MAX, KOMIKA, Color(1, 1, 0))   # see _size_announcement
	_announce.set_anchors_preset(Control.PRESET_TOP_WIDE)
	_announce.position.y = 120
	_announce.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	root.add_child(_announce)
	_loading = _label("", 24, KOMIKA)
	_loading.set_anchors_preset(Control.PRESET_CENTER)
	_loading.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_loading.grow_horizontal = Control.GROW_DIRECTION_BOTH
	root.add_child(_loading)
	_debug = _label("", 14, PIXEL)
	_debug.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	_debug.offset_left = -300
	_debug.offset_right = -10
	_debug.offset_top = 30
	_debug.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	root.add_child(_debug)
	# Mobile: no keyboard, so no key hints; FPS / coordinates take the top-right corner.
	if UiStyle.is_mobile():
		_debug.offset_top = 8
		return
	var help := _label("Space: attack/talk   T/Y: target   1-6: shortcuts   I: items   C: player   K: skills   Q: quests   Enter: chat   Esc: settings", 11, null, Color(1, 1, 1, 0.6))
	help.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	help.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	help.offset_left = -900
	help.offset_right = -10
	help.offset_top = 8
	help.offset_bottom = 26
	root.add_child(help)
	_help = help
	help.resized.connect(_layout_player_panel)
	help.minimum_size_changed.connect(_layout_player_panel)
	_layout_player_panel.call_deferred()


func _build_dialogue(root: Control) -> void:
	# #npcDialog: speaker portrait + text, centred above the shortcut bar. Same
	# layout as the alarm box (_build_alarm): the portrait in a gold frame, the
	# speaker's name as a gold title, the line under it.
	# It ignores the mouse like the HTML one, so clicks reach the world
	# (a click next to the NPC shows the next line).
	_dialogue_panel = PanelContainer.new()
	_dialogue_panel.add_theme_stylebox_override("panel", panel_style(0.85))
	_dialogue_panel.anchor_left = 0.5
	_dialogue_panel.anchor_right = 0.5
	_dialogue_panel.anchor_top = 1.0
	_dialogue_panel.anchor_bottom = 1.0
	_dialogue_panel.grow_horizontal = Control.GROW_DIRECTION_BOTH
	_dialogue_panel.grow_vertical = Control.GROW_DIRECTION_BEGIN
	_dialogue_panel.offset_left = -270
	_dialogue_panel.offset_right = 270
	_dialogue_panel.offset_bottom = -92
	_dialogue_panel.offset_top = -92
	_dialogue_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_dialogue_panel.visible = false
	root.add_child(_dialogue_panel)
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 12)
	h.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_dialogue_panel.add_child(h)
	var frame := PanelContainer.new()
	var fsb := StyleBoxFlat.new()
	fsb.bg_color = Color(0, 0, 0, 0.35)
	fsb.border_color = Color(1, 0.85, 0.3)
	fsb.set_border_width_all(2)
	frame.add_theme_stylebox_override("panel", fsb)
	frame.custom_minimum_size = Vector2(72, 72)
	frame.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	frame.mouse_filter = Control.MOUSE_FILTER_IGNORE
	h.add_child(frame)
	_dialogue_pic = TextureRect.new()
	_dialogue_pic.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_dialogue_pic.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	_dialogue_pic.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	_dialogue_pic.custom_minimum_size = Vector2(68, 68)
	_dialogue_pic.mouse_filter = Control.MOUSE_FILTER_IGNORE
	frame.add_child(_dialogue_pic)
	var v := VBoxContainer.new()
	v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	h.add_child(v)
	_dialogue_name = _label("", 16, KOMIKA, Color(1, 0.85, 0.3))
	v.add_child(_dialogue_name)
	_dialogue_text = _label("", 16)
	_dialogue_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_dialogue_text.custom_minimum_size = Vector2(420, 0)
	v.add_child(_dialogue_text)
	var hint := _label("Space / click to continue", 11)
	hint.modulate = Color(1, 1, 1, 0.55)
	hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	v.add_child(hint)


func _modal(root: Control, title: String, button_text: String, cb: Callable) -> Array:
	var panel := PanelContainer.new()
	panel.add_theme_stylebox_override("panel", panel_style(0.92))
	panel.set_anchors_preset(Control.PRESET_CENTER)
	panel.custom_minimum_size = Vector2(380, 150)
	panel.position = Vector2(-190, -75)
	panel.visible = false
	root.add_child(panel)
	var v := VBoxContainer.new()
	v.alignment = BoxContainer.ALIGNMENT_CENTER
	v.add_theme_constant_override("separation", 12)
	panel.add_child(v)
	var t := _label(title, 18, KOMIKA)
	t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	t.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	t.custom_minimum_size = Vector2(360, 0)
	v.add_child(t)
	var b := Button.new()
	b.text = button_text
	b.custom_minimum_size = Vector2(160, 36)
	b.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	b.pressed.connect(cb)
	v.add_child(b)
	return [panel, t]


func _build_died(root: Control) -> void:
	_died_panel = _modal(root, "You have died...", "Respawn", func():
		_died_panel.visible = false
		respawn_pressed.emit())[0]


func _build_error(root: Control) -> void:
	var r := _modal(root, "", "Back to login", func():
		_error_panel.visible = false
		back_to_login.emit())
	_error_panel = r[0]
	_error_text = r[1]


# ---------------------------------------------------------------- update

func on_player_loaded(p) -> void:
	update_bars(p)


func update_bars(p) -> void:
	if p == null:
		return
	_name_label.text = "%s  Lv %d" % [p.ename, p.level]
	var hp_max: int = maxi(1, int(p.stats.get("hpMax", 1)))
	var ep_max: int = maxi(1, int(p.stats.get("epMax", 1)))
	_hp_bar.set_smooth(int(p.stats.get("hp", 0)), hp_max)
	_hp_text.text = "%d / %d" % [int(p.stats.get("hp", 0)), hp_max]
	_ep_bar.max_value = ep_max
	_ep_bar.value = int(p.stats.get("ep", 0))
	_ep_text.text = "%d / %d" % [int(p.stats.get("ep", 0)), ep_max]
	var xp := 0
	if p.stats.get("exp") is Dictionary:
		xp = int(p.stats.exp.get("base", 0))
	var r := Types.exp_range_for_level(p.level)
	_xp_bar.max_value = maxi(1, r.y - r.x)
	# The last level has no next one: a full bar.
	_xp_bar.value = clampi(xp - r.x, 0, r.y - r.x) if r.y > r.x else _xp_bar.max_value
	_gold_label.text = "Gold: %d    Gems: %d" % [int(p.gold[0]), int(p.gems)]


## Entity types that never show the target frame (name + health bar) when
## targeted: resource nodes and NPCs.
const NO_TARGET_FRAME_TYPES := [Types.EntityType.NODE, Types.EntityType.NPCSTATIC, Types.EntityType.NPCMOVE]


func set_target(e) -> void:
	var changed: bool = e != _target
	_target = e
	if e == null or not is_instance_valid(e) or e.type in NO_TARGET_FRAME_TYPES:
		_target_panel.visible = false
		return
	_target_panel.visible = true
	var title: String = e.ename
	if e is Mob:
		title = "%s  (Lv %d)" % [str(e.data.get("name", e.ename)), e.level]
	elif e is ItemEntity:
		title = e.display_name()
	_target_name.text = title
	_layout_target_panel.call_deferred()
	var has_hp: bool = e.stats.has("hpMax") and int(e.stats.hpMax) > 0
	_target_bar.visible = has_hp
	if has_hp:
		# A different entity snaps; the same one slides.
		_target_bar.set_smooth(int(e.stats.hp), int(e.stats.hpMax), changed)


func update_debug(w) -> void:
	if _target != null and not is_instance_valid(_target):
		set_target(null)
	elif _target != null and _target_bar.visible:
		_target_bar.set_smooth(int(_target.stats.get("hp", 0)), maxi(1, int(_target.stats.get("hpMax", 1))))
	var now := Time.get_ticks_msec()
	if _announce_until > 0 and now > _announce_until:
		_announce_until = 0
		_announce.text = ""
	if _announce_until == 0 and not _announcements.is_empty():
		var a: Array = _announcements.pop_front()
		_announce.text = a[0]
		_announce_until = now + int(a[1])
	if not _debug_on or w == null or w.player == null:
		_debug.text = ""
		return
	# on a section of a split map, show the position in the full map (the section's world_x/world_y offset)
	var ox := 0
	var oy := 0
	if w.current_map != null:
		ox = w.current_map.world_x
		oy = w.current_map.world_y
	_debug.text = "FPS: %d\ngx:%d,gy:%d" % [Engine.get_frames_per_second(), w.player.gx + ox, w.player.gy + oy]


func toggle_debug() -> void:
	_debug_on = not _debug_on


func set_debug(on: bool) -> void:
	_debug_on = on


func is_debug_on() -> bool:
	return _debug_on


func announce(text: String, duration_ms: int) -> void:
	_announcements.append([text, duration_ms])


func set_loading(on: bool, text := "Loading...") -> void:
	_loading.text = text if on else ""


## Solid black screen for map transitions (see GameTeleport.teleport_maps).
func set_blackout(on: bool) -> void:
	if _blackout:
		_blackout.visible = on


func is_blacked_out() -> bool:
	return _blackout != null and _blackout.visible


func _push_line(bb: String) -> void:
	_chat_lines.append(bb)
	_chat_times.append(Time.get_ticks_msec())
	if not _keep_chat and _chat_lines.size() > MAX_CHAT_LINES:
		_chat_lines.pop_front()
		_chat_times.pop_front()
	_chat_log.text = "\n".join(_chat_lines)


## Drops chat log lines older than CHAT_LINE_LIFETIME_MS.
func _expire_chat_lines(now: int) -> void:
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


## game.createMessage(): show one dialogue line with the speaker's portrait
## (speakerportrait.js). `entity` may be null.
func show_dialogue(speaker: String, text: String, entity = null) -> void:
	_dialogue_name.text = speaker
	_dialogue_text.text = text
	_dialogue_pic.texture = portrait(entity)
	_dialogue_pic.get_parent().visible = _dialogue_pic.texture != null
	var bottom := _bottom_clearance()
	_dialogue_panel.offset_bottom = -bottom
	_dialogue_panel.offset_top = -bottom
	_dialogue_panel.visible = true


## Distance from the bottom of the screen for the dialogue / alarm box, so it
## stays above whatever sits at the bottom centre (shortcut bar or menu icons,
## depending on the shortcut layout).
func _bottom_clearance() -> float:
	var bottom := 16.0
	var vp := ui_size()
	for c in [shortcut_bar, _menu_panel]:
		if c == null or not c.visible:
			continue
		var r: Rect2 = c.get_rect()   # in HUD units (children of the scaled root)
		if r.position.x < vp.x / 2 + 270 and r.end.x > vp.x / 2 - 270 and r.end.y > vp.y * 0.6:
			bottom = maxf(bottom, vp.y - r.position.y + 10)
	return bottom


## The dialogue portrait (NPCs and the player): the upper half of the entity in
## its first idle frame facing down, zoomed to fill the frame.
## Where the character is in its frame is found from its pixels (frames have
## empty space around the character, different for players and NPCs): exactly
## the character's upper half (its whole width, top half of its height). Same
## crop as the web client (js/app/hud/speakerportrait.js).
static var _bust_cache := {}
## How much of the character, from the top, the portrait shows: down to the
## waist (the sprites have big heads, so half the height ends at the chin).
## Same in speakerportrait.js.
const PORTRAIT_UPPER_BODY := 0.8

static func portrait(entity) -> Texture2D:
	if entity == null or not is_instance_valid(entity) or entity.sprites.is_empty():
		return null
	var def = entity.sprites[0]
	if def == null or def.texture == null:
		return null
	var a: Dictionary = def.animations.get("idle_down", {})
	if a.is_empty():
		for k in def.animations:
			a = def.animations[k]
			break
	var s := GameData.SPRITE_SCALE
	var frame := Rect2i(
		int(a.get("col", 0)) * def.width * s,
		int(a.get("row", 0)) * def.height * s,
		def.width * s, def.height * s)
	var key := str(def.texture.get_rid().get_id()) + ":" + str(frame)
	if not _bust_cache.has(key):
		_bust_cache[key] = _bust_region(def.texture, frame)
	var at := AtlasTexture.new()
	at.atlas = def.texture
	at.region = _bust_cache[key]
	return at


## The upper half of the character in `frame` of `tex` (see portrait()).
static func _bust_region(tex: Texture2D, frame: Rect2i) -> Rect2:
	var used := Rect2i(Vector2i.ZERO, frame.size)   # the character, inside the frame
	var img := tex.get_image()
	if img != null:
		if img.is_compressed():
			img.decompress()
		# Pixels more than faintly visible (alpha > 16, as the web client), so a
		# soft shadow doesn't count as the character.
		var part := img.get_region(frame)
		var x1 := part.get_width()
		var y1 := part.get_height()
		var x2 := -1
		var y2 := -1
		for y in range(part.get_height()):
			for x in range(part.get_width()):
				if part.get_pixel(x, y).a8 > 16:
					x1 = mini(x1, x)
					x2 = maxi(x2, x)
					y1 = mini(y1, y)
					y2 = maxi(y2, y)
		if x2 >= x1 and y2 >= y1:
			used = Rect2i(x1, y1, x2 - x1 + 1, y2 - y1 + 1)
	# The character's upper body: its whole width, from the top of its head down
	# to the waist (PORTRAIT_UPPER_BODY of its height). The TextureRect (keep aspect, centred)
	# zooms it to fill the frame.
	return Rect2(
		frame.position.x + used.position.x,
		frame.position.y + used.position.y,
		maxi(1, used.size.x),
		maxi(1, roundi(used.size.y * PORTRAIT_UPPER_BODY)))


func hide_dialogue() -> void:
	_dialogue_panel.visible = false


func show_died() -> void:
	_died_panel.visible = true
	CrazySDK.gameplay_stop()


func show_error(message: String) -> void:
	_error_text.text = message
	_error_panel.visible = true


func is_chat_open() -> bool:
	return _chat_input.visible


func open_chat(open: bool) -> void:
	if CrazySDK.disable_chat:
		open = false   # CrazyGames "disable chat" setting
	_chat_input.visible = open
	_layout_chat()   # the chat line goes below the log, which keeps its height
	if open:
		_chat_input.grab_focus()
		if world:
			world.release_keys()
	else:
		_chat_input.release_focus()


## Gamepad on-screen keyboard: the chat line it types into, sending it, and
## adding the keyboard to the (UI-scaled) HUD.
func chat_input() -> LineEdit:
	return _chat_input


func submit_chat() -> void:
	_on_chat_submitted(_chat_input.text)


func add_ui(c: Control) -> void:
	_root.add_child(c)


func _on_chat_submitted(text: String) -> void:
	if world and text.strip_edges() != "":
		world.say(text)
	_chat_input.text = ""
	open_chat(false)


func _input(event: InputEvent) -> void:
	if _menu_flyout and _menu_flyout.visible:
		if event is InputEventMouseButton and event.pressed:
			var p: Vector2 = event.position
			if not _menu_flyout.get_global_rect().has_point(p) and not _menu_panel.get_global_rect().has_point(p):
				close_menu_flyout()
		elif event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
			close_menu_flyout()
			get_viewport().set_input_as_handled()
			return
	if event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_ESCAPE and _chat_input.visible:
			_chat_input.text = ""
			open_chat(false)
			get_viewport().set_input_as_handled()
		elif (event.keycode == KEY_ENTER or event.keycode == KEY_KP_ENTER) and not _chat_input.visible:
			if _error_panel.visible or _died_panel.visible:
				return
			open_chat(true)
			get_viewport().set_input_as_handled()


# ======================================================================
# Game windows, menu, shortcut bar, modals (the rest of the JS client UI)
# ======================================================================

const MENU := [
	# [window, icon x, icon y, tooltip, hotkey]; icon x can be an image path instead
	["chat", "res://assets/img/common/messenger.png", 0, "Chat (Enter)", 0],
	["inventory", 0, 32, "Equipment & items (I)", KEY_I],
	["stats", 128, 0, "Player (C)", KEY_C],
	["skills", 96, 0, "Skills (K)", KEY_K],
	["quests", 352, 0, "Quests (Q)", KEY_Q],
	["achievements", 448, 0, "Achievements (J)", KEY_J],
	["party", 416, 0, "Party (O)", KEY_O],
	["guild", 64, 64, "Guild (G)", KEY_G],
	["town", 480, 0, "Warp to town", 0],
	["settings", 32, 0, "Settings (Esc)", 0],
	["gemshop", 160, 0, "Store (gems)", 0],
]
# preloaded rather than a class_name, so no global class cache refresh is needed
const GUILD_WINDOW := preload("res://scripts/ui/windows/guild_window.gd")
const TouchButton := preload("res://scripts/ui/widgets/touch_button.gd")
const MenuWindow := preload("res://scripts/ui/windows/menu_window.gd")
## Action / Target touch buttons (Settings -> Touch buttons): sizes in HUD units.
const ACTION_BUTTON_RADIUS := 40.0
const TARGET_BUTTON_RADIUS := 26.0
const TOUCH_BUTTONS_SIZE := Vector2(122, 122)
const RANKINGS_ENTRY := ["rankings", 384, 32, "Rankings", 0]   # only when LeaderboardWindow.available()

## What the menu bar shows: a window name is a single icon, an array is a
## group [id, title, [window names], Vector2i icon] -- one icon (its own cell
## in img/common/menuicons.png, with a small corner marker) that opens the
## rest in a flyout beside it. A group left with one item (e.g. no rankings)
## shows that item as a plain icon.
const MENU_LAYOUT := [
	"chat",
	"inventory",
	["character", "Character", ["stats", "skills"], Vector2i(0, 64)],
	["journal", "Journal", ["quests", "achievements", "rankings"], Vector2i(64, 32)],
	["social", "Social", ["party", "guild"], Vector2i(32, 64)],
	["more", "More", ["town", "gemshop", "settings"], Vector2i(384, 0)],
]


func _build_game_ui(root: Control) -> void:
	var data: PlayerData = world.data
	var actions: ItemActions = world.actions
	var wlayer := Control.new()
	wlayer.name = "Windows"
	wlayer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	wlayer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(wlayer)
	var inv := InventoryWindow.new()
	_add_window(wlayer, "inventory", inv)
	inv.bind(data, actions)
	var bank := BankWindow.new()
	_add_window(wlayer, "bank", bank)
	bank.bind(data, actions, inv)
	for pair in [["store", StoreWindow.new()], ["craft", CraftWindow.new()], ["auction", AuctionWindow.new()], ["looks", AppearanceWindow.new()]]:
		_add_window(wlayer, pair[0], pair[1])
		pair[1].bind(data, actions, inv)
	var stats := StatsWindow.new()
	_add_window(wlayer, "stats", stats)
	stats.bind(data, actions)
	var skills := SkillsWindow.new()
	_add_window(wlayer, "skills", skills)
	skills.bind(data, actions)
	var quests := QuestWindow.new()
	_add_window(wlayer, "quests", quests)
	quests.bind(data)
	var ach := AchievementWindow.new()
	_add_window(wlayer, "achievements", ach)
	ach.bind(data)
	var party := SocialWindow.new()
	_add_window(wlayer, "party", party)
	party.bind(data, actions)
	var guild = GUILD_WINDOW.new()
	_add_window(wlayer, "guild", guild)
	guild.bind(data)
	_add_window(wlayer, "settings", SettingsWindow.new())
	_add_window(wlayer, "uisettings", UiSettingsWindow.new())
	_add_window(wlayer, "soundsettings", SoundSettingsWindow.new())
	_add_window(wlayer, "gemshop", GemShopWindow.new())
	_add_window(wlayer, "rankings", LeaderboardWindow.new())
	if _compact_menu():
		var mw := MenuWindow.new()
		mw.entries = _all_menu_entries()
		_add_window(wlayer, "menu", mw)
	# shortcut bar
	shortcut_bar = ShortcutBar.new()
	root.add_child(shortcut_bar)
	shortcut_bar.bind(world, data, actions)
	apply_shortcut_style()
	# menu bar (#charactermenu)
	var mp := PanelContainer.new()
	mp.add_theme_stylebox_override("panel", UiStyle.panel(0.6))
	_panels.append(mp)
	root.add_child(mp)
	_menu_panel = mp
	var mrow := BoxContainer.new()
	mrow.add_theme_constant_override("separation", 4)
	mp.add_child(mrow)
	_menu_row = mrow
	_menu_toggle = Button.new()
	_menu_toggle.focus_mode = Control.FOCUS_NONE
	UiStyle.style_button(_menu_toggle)
	_menu_toggle.pressed.connect(func():
		if _compact_menu():
			toggle_window("menu")
		else:
			set_menu_visible(not _menu.visible))
	_menu_toggle.draw.connect(_draw_menu_icon)
	mrow.add_child(_menu_toggle)
	_menu = BoxContainer.new()
	_menu.add_theme_constant_override("separation", 2)
	mrow.add_child(_menu)
	for item in MENU_LAYOUT:
		if item is String:
			var e := _menu_entry(item)
			if not e.is_empty():
				_menu.add_child(_make_menu_button(e))
			continue
		var group_entries: Array = []
		for n in item[2]:
			var e := _menu_entry(n)
			if not e.is_empty():
				group_entries.append(e)
		if group_entries.size() == 1:
			_menu.add_child(_make_menu_button(group_entries[0]))
		elif group_entries.size() > 1:
			_menu.add_child(_make_group_button(item[0], item[1], group_entries, item[3]))
	# Flyout for the groups (one open at a time).
	_menu_flyout = PanelContainer.new()
	_menu_flyout.add_theme_stylebox_override("panel", UiStyle.panel(0.6))
	_menu_flyout.visible = false
	_panels.append(_menu_flyout)
	root.add_child(_menu_flyout)
	_flyout_box = BoxContainer.new()
	_flyout_box.add_theme_constant_override("separation", 2)
	_menu_flyout.add_child(_flyout_box)
	# Desktop: the menu starts open (maximised). Phones / tablets: hidden at
	# start, only the show / hide button shows until the player opens it.
	set_menu_visible(not UiStyle.is_mobile(), false)
	# Windows draw (and take clicks) over the shortcut bar and menu bar where
	# they overlap them; modals, the alarm and the popup menu added below
	# still go on top of the windows.
	root.move_child(wlayer, -1)
	# modals, alarm, popup menu, joystick
	modals = Modals.new()
	root.add_child(modals)
	_build_alarm(root)
	_player_menu = PopupMenu.new()
	_player_menu.id_pressed.connect(_on_player_menu)
	root.add_child(_player_menu)
	joystick = TouchJoystick.new()
	joystick.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	joystick.direction_changed.connect(func(o): world.joystick_direction(o))
	root.add_child(joystick)
	_build_touch_buttons(root, wlayer)
	root.move_child(joystick, wlayer.get_index())   # under the windows too
	_layout_joystick()
	set_joystick_visible(bool(Config.get_setting("ui", "joystick", UiStyle.is_mobile())))
	set_touch_buttons_visible(bool(Config.get_setting("ui", "touchbuttons", UiStyle.is_mobile())))
	set_chat_visible(bool(Config.get_setting("ui", "chat", true)))
	data.achievement_completed.connect(func(a): alarm("Achievement Completed\n" + str(a.summary), 0, "achievement"))
	data.party_invite.connect(_on_party_invite)
	data.guild_invite.connect(_on_guild_invite)
	data.gold_changed.connect(func(): update_bars(world.player))
	gamepad = Gamepad.new()
	gamepad.hud = self
	gamepad.world = world
	add_child(gamepad)


## Gamepad: the button of the died / error panel when one is up (A / B press it).
func pad_panel_button() -> Button:
	for p in [_died_panel, _error_panel]:
		if p and p.visible:
			var bs: Array = p.find_children("*", "Button", true, false)
			if not bs.is_empty():
				return bs[0]
	return null


## Phones: the area (HUD units) windows stay inside -- the whole screen apart
## from the shortcut bar's side, so items and skills can still be dragged onto
## it: left of the vertical bar (and of the Menu button next to it), or above
## the horizontal bar. Windows take its full height at their normal width.
## Empty elsewhere (tablets, desktop): normal windows.
func window_sheet_area() -> Rect2:
	if not _phone or _root == null:
		return Rect2()
	var vp := ui_size()
	var left := SHEET_MARGIN
	var top := SHEET_MARGIN
	var right := vp.x - SHEET_MARGIN
	var bottom := vp.y - SHEET_MARGIN
	var vertical_bar := UiStyle.shortcut_style().begins_with("vertical")
	if shortcut_bar and shortcut_bar.visible:
		var sb := shortcut_bar.get_rect()
		if vertical_bar:
			right = minf(right, sb.position.x - BAR_MARGIN)
		else:
			bottom = minf(bottom, sb.position.y - BAR_MARGIN)
	if vertical_bar and _menu_panel and _menu_panel.visible:
		right = minf(right, _menu_panel.get_rect().position.x - BAR_MARGIN)
	var r := Rect2(left, top, right - left, bottom - top)
	if r.size.x < SHEET_MIN_SIZE.x or r.size.y < SHEET_MIN_SIZE.y:
		return Rect2()
	return r


## One Menu button (three lines) instead of the icon bar, on every platform;
## it opens the menu window with every option as a big labelled button.
## (The icon bar and its group flyouts are only used when this is false.)
func _compact_menu() -> bool:
	return true


## The menu window's button for a menu option (tests click it), or null.
func menu_window_button(wname: String) -> Button:
	var w := window("menu")
	return w.buttons.get(wname) if w else null


## Every menu option in bar order, groups flattened (rankings only when the
## leaderboard is available).
func _all_menu_entries() -> Array:
	var out: Array = []
	for item in MENU_LAYOUT:
		var names: Array = [item] if item is String else item[2]
		for n in names:
			var e := _menu_entry(n)
			if not e.is_empty():
				out.append(e)
	return out


func _draw_menu_icon() -> void:
	if not _compact_menu() or _menu_toggle == null:
		return
	var sz := _menu_toggle.size
	var w := maxf(2.0, roundf(sz.y * 0.08))
	for i in 3:
		var y := roundf(sz.y * (0.3 + 0.2 * i))
		_menu_toggle.draw_line(Vector2(sz.x * 0.25, y), Vector2(sz.x * 0.75, y), Color.WHITE, w)


## Gamepad Select (gamepad.js mainButtons + menuButtons + playerShortcut):
## the menu toggle, the menu icons and the shortcut bar slots.
func pad_bar_controls() -> Array:
	var out: Array = []
	if _menu_toggle:
		out.append(_menu_toggle)
	if _menu and not _compact_menu():
		out.append_array(_menu.get_children())
	if _menu_flyout and _menu_flyout.visible:
		out.append_array(_flyout_box.get_children())
	if shortcut_bar and shortcut_bar.visible:
		out.append_array(shortcut_bar.pad_controls())
	return out


func _add_window(layer: Control, wname: String, w: GameWindow) -> void:
	w.hud = self
	w.world = world
	w.name = wname.capitalize().replace(" ", "") + "Window"
	layer.add_child(w)
	windows[wname] = w


func window(wname: String) -> GameWindow:
	return windows.get(wname)


func open_window(wname: String) -> GameWindow:
	var w := window(wname)
	if w:
		w.open()
	return w


func toggle_window(wname: String) -> void:
	var w := window(wname)
	if w:
		w.toggle()


## [window, icon x, icon y, tooltip, hotkey] for a menu window name, or []
## (rankings only when the leaderboard is available).
func _menu_entry(wname: String) -> Array:
	# CrazyGames: no external (PayPal) gem shop -- purchases there must go through
	# their in-game purchases programme -- and no chat button when chat is disabled.
	if wname == "gemshop" and CrazySDK.is_build():
		return []
	if wname == "chat" and CrazySDK.disable_chat:
		return []
	if wname == "rankings":
		return RANKINGS_ENTRY if LeaderboardWindow.available() else []
	for m in MENU:
		if m[0] == wname:
			return m
	return []


func _make_menu_button(m: Array) -> TextureButton:
	var b := TextureButton.new()
	b.texture_normal = load(m[1]) if m[1] is String else UiStyle.menu_icon(m[1], m[2])
	b.ignore_texture_size = true
	b.stretch_mode = TextureButton.STRETCH_KEEP_ASPECT_CENTERED
	b.custom_minimum_size = Vector2.ONE * MENU_BUTTON_SIZE * MENU_BUTTON_SCALE
	b.tooltip_text = m[3]
	b.focus_mode = Control.FOCUS_NONE
	var wname: String = m[0]
	b.pressed.connect(func():
		close_menu_flyout()
		menu_action(wname))
	return b


## A group's bar icon: the group's own icon (so it doesn't repeat one of its
## items) plus a small triangle in the bottom-right corner; pressing it opens /
## closes the group's flyout.
func _make_group_button(gid: String, title: String, entries: Array, icon: Vector2i) -> TextureButton:
	var b := _make_menu_button(entries[0])
	b.texture_normal = UiStyle.menu_icon(icon.x, icon.y)
	for c in b.pressed.get_connections():
		b.pressed.disconnect(c.callable)
	var names: Array = []
	for e in entries:
		names.append(str(e[3]).get_slice(" (", 0))
	b.tooltip_text = "%s: %s" % [title, ", ".join(names)]
	b.draw.connect(func():
		var sz := b.size
		var t := roundf(sz.x * 0.22)
		b.draw_colored_polygon(PackedVector2Array([sz, Vector2(sz.x - t, sz.y), Vector2(sz.x, sz.y - t)]), Color(1, 0.85, 0.3, 0.95)))
	b.pressed.connect(func(): _toggle_menu_flyout(gid, b, entries))
	return b


func _toggle_menu_flyout(gid: String, button: Control, entries: Array) -> void:
	if _menu_flyout.visible and _flyout_group == gid:
		close_menu_flyout()
		return
	for c in _flyout_box.get_children():
		_flyout_box.remove_child(c)
		c.queue_free()
	var pad_bar: bool = gamepad != null and gamepad.bar_mode
	for e in entries:
		var b := _make_menu_button(e)
		if pad_bar:
			b.focus_mode = Control.FOCUS_ALL
		_flyout_box.add_child(b)
	_flyout_group = gid
	_flyout_button = button
	# Column menu (right edge): the flyout is a row to its left. Row menu
	# (bottom edge): the flyout is a column above it.
	_flyout_box.vertical = not _menu.vertical
	_menu_flyout.visible = true
	_place_menu_flyout()
	if pad_bar:
		(_flyout_box.get_child(0) as Control).grab_focus()


func _place_menu_flyout() -> void:
	if _menu_flyout == null or not _menu_flyout.visible or _flyout_button == null:
		return
	_menu_flyout.set_anchors_preset(Control.PRESET_TOP_LEFT)
	_menu_flyout.reset_size()
	var fs := _menu_flyout.get_combined_minimum_size()
	var mp := _menu_panel.get_rect()
	# Button rect in HUD units: through the menu panel (same parent as the flyout).
	var inv := _menu_panel.get_global_transform().affine_inverse()
	var bpos: Vector2 = mp.position + inv * _flyout_button.global_position
	var bsize := _flyout_button.size
	var pos: Vector2
	if _menu.vertical:
		pos = Vector2(mp.position.x - fs.x - 4, bpos.y + bsize.y / 2 - fs.y / 2)
	else:
		pos = Vector2(bpos.x + bsize.x / 2 - fs.x / 2, mp.position.y - fs.y - 4)
	var vp := ui_size()
	pos.x = clampf(pos.x, 0, maxf(0, vp.x - fs.x))
	pos.y = clampf(pos.y, 0, maxf(0, vp.y - fs.y))
	_menu_flyout.position = pos
	_menu_flyout.size = fs


func close_menu_flyout() -> void:
	if _menu_flyout == null or not _menu_flyout.visible:
		return
	_menu_flyout.visible = false
	_flyout_group = ""
	_flyout_button = null


func menu_action(wname: String) -> void:
	if wname == "town":
		world.warp_to_town()
		return
	if wname == "chat":
		open_chat(not is_chat_open())
		return
	toggle_window(wname)


func any_window_open() -> bool:
	for w in windows.values():
		if w.visible:
			return true
	return false


func close_all_windows() -> void:
	for w in windows.values():
		w.close()


func is_pointer_over_ui() -> bool:
	var c := get_viewport().gui_get_hovered_control()
	return c != null and not (c is Overlay)


# -------------------------------------------------------------- modals

func confirm(message: String, cb: Callable) -> void:
	modals.confirm(message, cb)


func notify(message: String, cb: Callable = Callable()) -> void:
	modals.notify(message, cb)


func ask_count(message: String, default_value: int, max_value: int, cb: Callable) -> void:
	modals.ask_count(message, default_value, max_value, cb)


## Shop / bank / craft / auction / looks windows (and the inventory open in a
## shop mode) belong to the NPC the player is standing next to -- the server
## only accepts their actions next to that NPC -- so world.gd closes them as
## soon as the player starts moving.
func close_shop_windows() -> void:
	var inv = windows.get("inventory")
	if inv and inv.visible and world.actions.mode != ItemActions.Mode.NORMAL:
		inv.back_window = null  # don't reopen the shop window behind it
		inv.close()
	for n in ["store", "craft", "auction", "looks", "bank"]:
		if windows.has(n) and windows[n].visible:
			windows[n].close()


## Shop-type notifications pop up while a shop window is open (game.showNotification).
func shop_window_open() -> bool:
	for n in ["store", "craft", "auction", "looks", "bank"]:
		if windows.has(n) and windows[n].visible:
			return true
	return windows.has("inventory") and windows["inventory"].visible and world.actions.mode != ItemActions.Mode.NORMAL


# ---------------------------------------------------------------- alarm

func _build_alarm(root: Control) -> void:
	# Same look, width and spot as the NPC dialogue box (_build_dialogue).
	_alarm = PanelContainer.new()
	_alarm.add_theme_stylebox_override("panel", panel_style(0.85))
	_alarm.anchor_left = 0.5
	_alarm.anchor_right = 0.5
	_alarm.anchor_top = 1.0
	_alarm.anchor_bottom = 1.0
	_alarm.grow_horizontal = Control.GROW_DIRECTION_BOTH
	_alarm.grow_vertical = Control.GROW_DIRECTION_BEGIN
	_alarm.offset_left = -270
	_alarm.offset_right = 270
	_alarm.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_alarm.visible = false
	root.add_child(_alarm)
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 12)
	h.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_alarm.add_child(h)
	var frame := PanelContainer.new()
	var fsb := StyleBoxFlat.new()
	fsb.bg_color = Color(0, 0, 0, 0.35)
	fsb.border_color = Color(1, 0.85, 0.3)
	fsb.set_border_width_all(2)
	frame.add_theme_stylebox_override("panel", fsb)
	frame.custom_minimum_size = Vector2(72, 72)
	frame.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	frame.mouse_filter = Control.MOUSE_FILTER_IGNORE
	h.add_child(frame)
	_alarm_icon = TextureRect.new()
	_alarm_icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_alarm_icon.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	_alarm_icon.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	_alarm_icon.custom_minimum_size = Vector2(68, 68)
	_alarm_icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	frame.add_child(_alarm_icon)
	var v := VBoxContainer.new()
	v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	h.add_child(v)
	_alarm_title = _label("", 16, KOMIKA, Color(1, 0.85, 0.3))
	v.add_child(_alarm_title)
	_alarm_text = _label("", 16)
	_alarm_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_alarm_text.custom_minimum_size = Vector2(420, 0)
	v.add_child(_alarm_text)


## Queue an alert for the alarm box. The first line of `text` is the title
## ("Quest Found", "Achievement Completed"...), the rest the message.
## `kind` picks the icon ("quest", "achievement", "levelup" = the menu
## bar's player icon); `ms` 0 = ALARM_SHOW_MS. `icon`, when given, replaces the
## icon picked by `kind` (e.g. a skill's icon). `tag` names the alert so
## remove_alarms(tag) can take it away again; one with the same tag and text as
## an alert still waiting or showing isn't added again.
## News (an alert with no tag: a level up, a quest completed...) is shown while
## it is news. It goes before the tagged ones, which stay true until something
## replaces them (tips, where the story goes next). While it waits, the alert
## showing goes early: other news after ALARM_BUSY_MS, a tagged one after half its
## time. News still waiting after ALARM_STALE_MS isn't shown at all (time under a
## dialogue or a map change doesn't count).
## Alerts show one at a time, ALARM_GAP_MS apart, never while an NPC
## dialogue (or a map change) is on screen. Either one takes a showing alert away;
## it comes back for the time it had left, unless it was already up for half its
## time: starting over each time, a tip came back after every NPC talked to.
## Same in the web client (useralarm.js).
func alarm(text: String, ms := 0, kind := "", icon: Texture2D = null, tag := "") -> void:
	var lines := text.split("\n", false, 1)
	var title: String = lines[0] if lines.size() > 1 else ""
	var body: String = lines[1] if lines.size() > 1 else text
	var same := func(a: Array) -> bool: return a.size() > 5 and str(a[5]) == tag and str(a[1]) == body
	if tag != "" and (same.call(_alarm_current) or _alarm_queue.any(same)):
		return
	var total := ms if ms > 0 else ALARM_SHOW_MS
	_queue_alarm([title, body, kind, total, icon, tag, total, Time.get_ticks_msec()])


func _is_news(a: Array) -> bool:
	return str(a[5]) == ""


## Behind the rest of its kind, news before the tagged alerts; `back`: the alert
## that was showing, in front of the rest of its kind.
func _queue_alarm(a: Array, back := false) -> void:
	var at := 0
	if not (back and _is_news(a)):
		while at < _alarm_queue.size() and (_is_news(_alarm_queue[at]) or not (back or _is_news(a))):
			at += 1
	_alarm_queue.insert(at, a)


## Takes away the alerts tagged `tag`: waiting ones, and (unless `waiting_only`) the one showing.
func remove_alarms(tag: String, waiting_only := false) -> void:
	if tag == "":
		return
	_alarm_queue = _alarm_queue.filter(func(a): return a.size() <= 5 or str(a[5]) != tag)
	if not waiting_only and _alarm_until > 0 and _alarm_current.size() > 5 and str(_alarm_current[5]) == tag:
		_hide_alarm()
		_alarm_ready_at = Time.get_ticks_msec() + ALARM_GAP_MS


func is_alarm_showing() -> bool:
	return _alarm != null and _alarm.visible


func _alarm_blocked() -> bool:
	return (_dialogue_panel != null and _dialogue_panel.visible) or is_blacked_out()


func _show_alarm(a: Array) -> void:
	_alarm_current = a
	_alarm_title.text = str(a[0])
	_alarm_title.visible = str(a[0]) != ""
	_alarm_text.text = str(a[1])
	var icon: Texture2D = a[4] if a.size() > 4 else null
	if icon == null:
		# Same icons as the menu bar buttons (quests, achievements, player).
		var icon_xy := Vector2i(352, 0)
		match str(a[2]):
			"achievement": icon_xy = Vector2i(448, 0)
			"levelup": icon_xy = Vector2i(128, 0)
		icon = UiStyle.menu_icon(icon_xy.x, icon_xy.y)
	_alarm_icon.texture = icon
	# Same height as the dialogue box, at the same place.
	_alarm.custom_minimum_size.y = _dialogue_panel.get_combined_minimum_size().y if _dialogue_panel else 0.0
	var bottom := _bottom_clearance()
	_alarm.offset_bottom = -bottom
	_alarm.offset_top = -bottom
	_alarm.modulate.a = 1.0
	_alarm.visible = true
	_alarm_until = Time.get_ticks_msec() + int(a[3])


func _hide_alarm() -> void:
	_alarm.visible = false
	_alarm_until = 0
	_alarm_current = []


func _process(_d: float) -> void:
	_expire_chat_lines(Time.get_ticks_msec())
	if _alarm == null:
		return
	var now := Time.get_ticks_msec()
	var blocked := _alarm_blocked()
	if blocked:
		_alarm_blocked_at = now
	elif not _alarm_queue.is_empty():
		_alarm_queue = _alarm_queue.filter(func(a): return not _is_news(a) or now - maxi(int(a[7]), _alarm_blocked_at) < ALARM_STALE_MS)
	if _alarm_until > 0:
		var left := _alarm_until - now
		if blocked:
			# A dialogue started: show the rest of this alert afterwards, unless
			# there was time to read it (see alarm()).
			if left > int(_alarm_current[6]) / 2.0:
				_alarm_current[3] = left
				_queue_alarm(_alarm_current, true)
			_hide_alarm()
			_alarm_ready_at = 0
			return
		var total := int(_alarm_current[6])
		var enough: float = float(ALARM_BUSY_MS) if _is_news(_alarm_current) else total / 2.0
		if not _alarm_queue.is_empty() and _is_news(_alarm_queue[0]) and total - left >= enough:
			left = mini(left, ALARM_FADE_MS)
			_alarm_until = now + left
		_alarm.modulate.a = clampf(float(left) / ALARM_FADE_MS, 0.0, 1.0)
		if left <= 0:
			_hide_alarm()
			_alarm_ready_at = now + ALARM_GAP_MS
		return
	if _alarm_queue.is_empty():
		if now >= _alarm_ready_at:
			_alarm_ready_at = 0
		return
	if blocked:
		_alarm_ready_at = now + ALARM_DELAY_MS   # count the delay from when it closes
		return
	if _alarm_ready_at == 0:
		_alarm_ready_at = now + ALARM_GAP_MS
	if now >= _alarm_ready_at:
		_show_alarm(_alarm_queue.pop_front())


# ------------------------------------------------------------- settings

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
func _on_crazy_settings() -> void:
	set_chat_visible(_chat_wanted)
	if CrazySDK.disable_chat and is_chat_open():
		_chat_input.text = ""
		open_chat(false)


func set_joystick_visible(v: bool) -> void:
	if joystick:
		joystick.visible = v


func set_touch_buttons_visible(v: bool) -> void:
	if _touch_buttons:
		_touch_buttons.visible = v
	_layout_joystick()   # it lines up with the Action button while that shows


## Action (attack / talk / pick up what you face: Space) and Target (next
## target: T) buttons for the right thumb, under the windows so an open
## window covers them.
func _build_touch_buttons(root: Control, wlayer: Control) -> void:
	_touch_buttons = Control.new()
	_touch_buttons.name = "TouchButtons"
	_touch_buttons.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_touch_buttons.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	var action := TouchButton.new()
	action.radius = ACTION_BUTTON_RADIUS
	action.icon = ShortcutBar.ATTACK_ICON
	action.position = TOUCH_BUTTONS_SIZE - Vector2.ONE * ACTION_BUTTON_RADIUS * 2
	action.triggered.connect(func():
		if world:
			world.make_player_interact_next_to())
	_touch_buttons.add_child(action)
	var target := TouchButton.new()
	target.radius = TARGET_BUTTON_RADIUS
	target.crosshair = true
	target.position = Vector2.ZERO
	target.triggered.connect(func():
		if world:
			world.player_target_closest_entity(1))
	_touch_buttons.add_child(target)
	root.add_child(_touch_buttons)
	root.move_child(_touch_buttons, wlayer.get_index())


## Bottom-right corner, BAR_MARGIN above the bar docked along the bottom
## edge and left of the bar docked on the right edge (HUD units).
func _layout_touch_buttons() -> void:
	if _touch_buttons == null:
		return
	var vp := ui_size()
	var right := BAR_MARGIN
	var bottom := BAR_MARGIN
	for c in [shortcut_bar, _menu_panel]:
		if c == null or not c.visible:
			continue
		var r: Rect2 = c.get_rect()
		if r.end.y >= vp.y - BAR_MARGIN - 1.0:   # along the bottom edge
			bottom = maxf(bottom, vp.y - r.position.y + BAR_MARGIN)
		elif r.end.x >= vp.x - BAR_MARGIN - 1.0:   # on the right edge
			right = maxf(right, vp.x - r.position.x + BAR_MARGIN)
	var sz := TOUCH_BUTTONS_SIZE
	_touch_buttons.offset_right = -right
	_touch_buttons.offset_left = -right - sz.x
	_touch_buttons.offset_bottom = -bottom
	_touch_buttons.offset_top = -bottom - sz.y


func apply_shortcut_style() -> void:
	if shortcut_bar == null:
		return
	var st := UiStyle.shortcut_style()
	shortcut_bar.set_style(st)
	if st.begins_with("vertical"):
		shortcut_bar.set_anchors_preset(Control.PRESET_CENTER_RIGHT)
		shortcut_bar.grow_horizontal = Control.GROW_DIRECTION_BEGIN
		shortcut_bar.grow_vertical = Control.GROW_DIRECTION_BOTH
		# Vertical: BAR_MARGIN from the right edge, centred on its real height.
		shortcut_bar.offset_left = -BAR_MARGIN
		shortcut_bar.offset_right = -BAR_MARGIN
		shortcut_bar.offset_top = 0
		shortcut_bar.offset_bottom = 0
	else:
		# Horizontal: bottom-right corner (the menu is a column at the right middle).
		shortcut_bar.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
		shortcut_bar.grow_horizontal = Control.GROW_DIRECTION_BEGIN
		shortcut_bar.grow_vertical = Control.GROW_DIRECTION_BEGIN
		shortcut_bar.offset_left = -BAR_MARGIN
		shortcut_bar.offset_right = -BAR_MARGIN
		shortcut_bar.offset_top = -BAR_MARGIN
		shortcut_bar.offset_bottom = -BAR_MARGIN
	shortcut_bar.reset_size()
	_layout_menu()


## Show / hide the menu icons (the toggle button left of them stays). Saved
## in the settings unless `save` is false.
func set_menu_visible(on: bool, save := true) -> void:
	if _menu == null:
		return
	if _compact_menu():
		on = false   # the Menu button opens the menu window instead
		save = false
	_menu.visible = on
	if not on:
		close_menu_flyout()
	if save:
		Config.set_setting("ui", "menuhidden", not on)
	_layout_menu()


## Shortcut bar horizontal (bottom-right corner): menu icons are a column in
## the middle of the right edge. Shortcut bar vertical (middle of the right
## edge): menu icons are a row in the bottom-right corner.
func _layout_menu() -> void:
	if _menu_panel == null or shortcut_bar == null:
		return
	var vertical_bar := UiStyle.shortcut_style().begins_with("vertical")
	var mp := _menu_panel
	_menu.vertical = not vertical_bar
	close_menu_flyout()
	_layout_menu_toggle()
	if vertical_bar:
		mp.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
		mp.grow_horizontal = Control.GROW_DIRECTION_BEGIN
		mp.grow_vertical = Control.GROW_DIRECTION_BEGIN
		mp.offset_left = -BAR_MARGIN
		mp.offset_right = -BAR_MARGIN
		mp.offset_top = -BAR_MARGIN
		mp.offset_bottom = -BAR_MARGIN
	else:
		mp.set_anchors_preset(Control.PRESET_CENTER_RIGHT)
		mp.grow_horizontal = Control.GROW_DIRECTION_BEGIN
		mp.grow_vertical = Control.GROW_DIRECTION_BOTH
		mp.offset_left = -BAR_MARGIN
		mp.offset_right = -BAR_MARGIN
		mp.offset_top = 0
		mp.offset_bottom = 0
	mp.reset_size()
	_layout_chat.call_deferred()
	if UiStyle.is_mobile():
		_dock_bars_mobile.call_deferred()
	else:
		_fit_menu.call_deferred()
	_layout_joystick.call_deferred()   # after the bars have been docked


## Joystick in the bottom-left corner, BAR_MARGIN above the top of whichever
## bar sits along the bottom of the screen (shortcut bar or menu row, by the
## shortcut layout). With the touch buttons showing, it is centred on the
## same line as the Action button instead (never closer than BAR_MARGIN to
## the bottom edge). Measured in HUD units, so the UI scale and
## MENU_BUTTON_SCALE are taken into account.
func _layout_joystick() -> void:
	_layout_touch_buttons()
	if joystick == null:
		return
	var vp := ui_size()
	var bottom := BAR_MARGIN
	for c in [shortcut_bar, _menu_panel]:
		if c == null or not c.visible:
			continue
		var r: Rect2 = c.get_rect()   # HUD units (children of the scaled root)
		if r.end.y >= vp.y - BAR_MARGIN - 1.0:   # docked along the bottom edge
			bottom = maxf(bottom, vp.y - r.position.y + BAR_MARGIN)
	var sz := joystick.get_combined_minimum_size()
	if sz == Vector2.ZERO:
		sz = Vector2(140, 140)
	if _touch_buttons and _touch_buttons.visible:
		# Action button centre, measured up from the bottom edge: the holder's
		# bottom (it sits in the holder's bottom-right corner) plus its radius.
		var action_center := -_touch_buttons.offset_bottom + ACTION_BUTTON_RADIUS
		bottom = maxf(BAR_MARGIN, action_center - sz.y / 2.0)
	joystick.offset_left = 20
	joystick.offset_right = 20 + sz.x
	joystick.offset_bottom = -bottom
	joystick.offset_top = -bottom - sz.y


## The show / hide button sits inline with the icons: left of the row when the
## menu is horizontal, on top of the column when it is vertical. The arrow
## points the way the icons will go.
func _layout_menu_toggle() -> void:
	if _menu_toggle == null:
		return
	if _compact_menu():
		var side := MENU_BUTTON_SIZE * MENU_BUTTON_SCALE * 1.15
		_menu_toggle.custom_minimum_size = Vector2(side, side)
		_menu_toggle.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		_menu_toggle.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
		_menu_toggle.text = ""
		_menu_toggle.tooltip_text = "Menu"
		_menu_toggle.queue_redraw()
		return
	var vertical := _menu.vertical
	var on := _menu.visible
	_menu_row.vertical = vertical
	# Full button size across, 2/3 of it along the row / column.
	var big := MENU_BUTTON_SIZE * MENU_BUTTON_SCALE
	var small := roundf(big * 2.0 / 3.0)
	if vertical:
		_menu_toggle.custom_minimum_size = Vector2(big, small)
		_menu_toggle.size_flags_vertical = Control.SIZE_FILL
		_menu_toggle.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
		_menu_toggle.text = "^" if on else "v"
	else:
		_menu_toggle.custom_minimum_size = Vector2(small, big)
		_menu_toggle.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		_menu_toggle.size_flags_horizontal = Control.SIZE_FILL
		_menu_toggle.text = ">" if on else "<"
	_menu_toggle.tooltip_text = "Hide menu" if on else "Show menu"


## Mobile: the vertical bar (shortcuts or menu, whichever is vertical) sits
## BAR_MARGIN from the right edge, vertically centred; the horizontal bar sits in
## the bottom-right corner, moved left of the vertical bar if they would overlap.
func _dock_bars_mobile() -> void:
	if _menu_panel == null or shortcut_bar == null:
		return
	var vertical_bar := UiStyle.shortcut_style().begins_with("vertical")
	var right: Control = shortcut_bar if vertical_bar else _menu_panel
	var bottom: Control = _menu_panel if vertical_bar else shortcut_bar
	_dock_bottom_right(bottom, BAR_MARGIN, BAR_MARGIN)
	if right.visible:
		_dock_center_right(right)
		if bottom.get_rect().intersects(right.get_rect()):
			_dock_bottom_right(bottom, BAR_MARGIN + right.get_combined_minimum_size().x + BAR_MARGIN, BAR_MARGIN)
	# Phone windows stay inside the space beside the bars: follow them.
	if _phone:
		_place_open_windows.call_deferred()


func _place_open_windows() -> void:
	for w in windows.values():
		if w.visible:
			w._place()


## BAR_MARGIN from the right edge, centred vertically on its real height.
func _dock_center_right(c: Control) -> void:
	c.set_anchors_preset(Control.PRESET_CENTER_RIGHT)
	c.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	c.grow_vertical = Control.GROW_DIRECTION_BOTH
	c.offset_left = -BAR_MARGIN
	c.offset_right = -BAR_MARGIN
	c.offset_top = 0
	c.offset_bottom = 0
	c.reset_size()


func _dock_bottom_right(c: Control, right_margin: float, bottom_margin := 10.0) -> void:
	c.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	c.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	c.grow_vertical = Control.GROW_DIRECTION_BEGIN
	c.offset_left = -right_margin
	c.offset_right = -right_margin
	c.offset_top = -bottom_margin
	c.offset_bottom = -bottom_margin
	c.reset_size()


## On small screens / big UI scales the menu can reach the shortcut bar:
## slide the menu column up above the bar (horizontal bar), or the menu row
## left of the bar (vertical bar), never past the screen edge.
func _fit_menu() -> void:
	if _menu_panel == null or shortcut_bar == null or not shortcut_bar.visible:
		return
	var m := _menu_panel.get_rect()
	var b := shortcut_bar.get_rect()
	if not m.intersects(b):
		return
	if _menu.vertical:
		var dy := maxf(b.position.y - BAR_MARGIN - m.end.y, BAR_MARGIN - m.position.y)
		_menu_panel.offset_top += dy
		_menu_panel.offset_bottom += dy
	else:
		var dx := maxf(b.position.x - BAR_MARGIN - m.end.x, BAR_MARGIN - m.position.x)
		_menu_panel.offset_left += dx
		_menu_panel.offset_right += dx


## Chat log in the bottom-left corner of the HUD (the safe area), the same
## gap from the left and bottom edges (CHAT_PAD_FRAC of the shorter side),
## CHAT_WIDTH_FRAC of its width. Closed it is
## CHAT_CLOSED_LINES of text tall; opened, CHAT_HEIGHT_FRAC of the screen's
## height or width, whichever is shorter (set_chat_expanded). In HUD units, so the fractions hold at any UI scale.
func _layout_chat() -> void:
	if _chat_box == null:
		return
	var vp := ui_size()
	var w := maxf(100.0, vp.x * CHAT_WIDTH_FRAC)
	var h := minf(vp.x, vp.y) * CHAT_HEIGHT_FRAC
	if not _chat_expanded:
		h = minf(h, _chat_closed_height())
	if _chat_input and _chat_input.visible:
		h += _chat_input.get_combined_minimum_size().y + _chat_box.get_theme_constant("separation")
	var pad := minf(vp.x, vp.y) * CHAT_PAD_FRAC
	# Offsets from the bottom-left anchor (setting `position` here would be absolute).
	_chat_box.custom_minimum_size.x = w
	_chat_box.offset_left = pad
	_chat_box.offset_right = pad + w
	_chat_box.offset_bottom = -pad
	_chat_box.offset_top = -pad - h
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
	_layout_chat()
	if _chat_log:
		_chat_log.scroll_to_line(maxi(0, _chat_log.get_line_count() - 1))


## Re-applies menu/button colours after a settings change.
func restyle() -> void:
	# Panel border / background colours, in place (keeps each panel's shape).
	UiStyle.recolor_tree(self)
	for p in _panels:
		UiStyle.recolor_panel(p.get_theme_stylebox("panel"))
	for w in windows.values():
		w.add_theme_stylebox_override("panel", UiStyle.panel())
		w.restyle_title()
		_restyle_buttons(w)
	if shortcut_bar:
		shortcut_bar.add_theme_stylebox_override("panel", UiStyle.panel(0.6))
		_restyle_buttons(shortcut_bar)


## Re-fit open windows and bars after the font size changed (they grow or
## shrink with their text) and keep them on screen.
## Settings -> UI scale: the HUD root is laid out at screen size / scale and
## drawn scaled, so every anchored panel keeps its screen corner while
## panels, windows, icons and text grow or shrink together.
func apply_ui_scale() -> void:
	if _root == null:
		return
	var s := UiStyle.ui_scale
	var vp := get_viewport().get_visible_rect().size
	# Phones: keep the HUD out of camera cutouts, rounded corners and the
	# gesture bar (the map still fills the whole screen).
	var safe := UiStyle.safe_area_rect(vp)
	_root.set_anchors_and_offsets_preset(Control.PRESET_TOP_LEFT)
	_root.position = safe.position
	_root.scale = Vector2(s, s)
	_root.size = safe.size / s
	UiStyle.update_hud_fonts(get_tree())
	_size_announcement()
	_layout_player_panel.call_deferred()   # also places the target frame
	if _chat_box:
		_layout_chat.call_deferred()
	if joystick:
		_layout_joystick.call_deferred()
	if not windows.is_empty():
		relayout_windows.call_deferred()


## Announcement text: ANNOUNCE_PX on screen with the default UI scale and Font
## size, whatever the screen size (the rest of the HUD grows with the screen);
## both settings still change it. Never larger than ANNOUNCE_MAX HUD units,
## which is less than that on phones.
func _size_announcement() -> void:
	if _announce == null:
		return
	var px := ANNOUNCE_PX * UiStyle.device_pixel_ratio()
	var base := mini(ANNOUNCE_MAX, roundi(px / (UiStyle.default_font_scale() * UiStyle.default_ui_scale())))
	_announce.set_meta("base_font_size", base)
	_announce.add_theme_font_size_override("font_size", UiStyle.hud_fs(base))


func _is_landscape() -> bool:
	var vp := get_viewport().get_visible_rect().size
	return vp.x >= vp.y


## Screen resized. On phones / tablets a switch between portrait and landscape
## also resets the UI scale to the default (UiStyle.default_ui_scale():
## UiStyle.mobile_ui_scale() on phones / tablets).
func _on_viewport_size_changed() -> void:
	apply_ui_scale()
	if not UiStyle.is_mobile():
		return
	var land := _is_landscape()
	if _landscape != null and land != _landscape:
		apply_screen_ui_scale.call_deferred()
	_landscape = land


## Set the UI scale (and save it as the setting) from the screen size: the
## smaller of its width and height / UI_SCALE_REF_SIDE, rounded down to 0.05
## (UiStyle.default_ui_scale()). Called
## when the screen orientation changes.
func apply_screen_ui_scale() -> void:
	if _root == null:
		return
	var s := UiStyle.default_ui_scale()
	UiStyle.ui_scale = s
	apply_ui_scale()
	Config.set_setting("ui", "uiscale", snappedf(s, 0.01))
	var us = window("uisettings")
	if us and us.has_method("sync_ui_scale"):
		us.sync_ui_scale()


## Size of the HUD area in HUD units (the screen size divided by the UI scale).
func ui_size() -> Vector2:
	return _root.size if _root else get_viewport().get_visible_rect().size


func relayout_windows() -> void:
	for w in windows.values():
		if w.visible:
			w._place()
		else:
			w.fit_content(false)
			w.reset_size()
	for c in [shortcut_bar, _menu_panel, _dialogue_panel]:
		if c:
			c.reset_size()
	apply_shortcut_style()


func _restyle_buttons(n: Node) -> void:
	for c in n.get_children():
		if c is Button and not (c is CheckButton or c is OptionButton or c is ColorPickerButton):
			UiStyle.style_button(c)
		_restyle_buttons(c)


# --------------------------------------------------------- social / popup

func _on_party_invite(inviter: String) -> void:
	modals.ask_yes_no("%s invited you to a party. Join?" % inviter, func(ok: bool):
		world.client.send([Types.Messages.CW_PARTY, 1, inviter, 1 if ok else 2]))


## Pending "select, then click a shortcut slot" assignment: the most recent
## selection in the skills or inventory window. Clears it when taken.
## What take_shortcut_pick() would give, without clearing the selection
## (the shortcut bar lights its slots up while something is picked).
func peek_shortcut_pick() -> Dictionary:
	var best: Dictionary = {}
	var best_t := -1
	for n in ["skills", "inventory"]:
		var w = window(n)
		if w == null or not w.has_method("shortcut_pick"):
			continue
		var p: Dictionary = w.shortcut_pick()
		if not p.is_empty() and int(w.select_time) > best_t:
			best = p
			best_t = int(w.select_time)
	return best


func take_shortcut_pick() -> Dictionary:
	var best: Dictionary = {}
	var best_win = null
	var best_t := -1
	for n in ["skills", "inventory"]:
		var w = window(n)
		if w == null or not w.has_method("shortcut_pick"):
			continue
		var p: Dictionary = w.shortcut_pick()
		if not p.is_empty() and int(w.select_time) > best_t:
			best = p
			best_win = w
			best_t = int(w.select_time)
	if best_win:
		best_win.clear_shortcut_pick()
	return best


func _on_guild_invite(guild_name: String, inviter: String) -> void:
	add_notification("%s invited you to the guild %s. Type /guild accept yes or /guild accept no." % [inviter, guild_name])
	modals.ask_yes_no("%s invited you to the guild %s. Join?" % [inviter, guild_name], _answer_guild_invite, 30000)


## Unanswered prompts say no after 30s; /guild accept may have answered already.
func _answer_guild_invite(ok: bool) -> void:
	if world.data.has_guild_invite():
		world.data.guild_invite_at = 0
		world.send_guild(3, null, 1 if ok else 0)


## Right click (or, on touch screens, a long press) on another player.
## `at`: screen position to open at (the mouse position when not given).
## Touch screens get a big-buttoned action sheet instead of the popup menu.
func show_player_menu(p, at := Vector2(-1, -1)) -> void:
	_menu_player = p
	var data: PlayerData = world.data
	var me: String = world.player.ename
	var items: Array = []   # [label, id]
	if (data.is_party_leader(me) and not data.is_party_member(p.ename)) or data.party.is_empty():
		items.append(["Invite to party", 1])
	if data.is_party_leader(me) and data.is_party_member(p.ename):
		items.append(["Make party leader", 2])
		items.append(["Kick from party", 3])
	if data.has_guild() and data.is_guild_leader(me) and not data.is_guild_member(p.ename):
		items.append(["Invite to guild", 5])
	if p.level >= 20 and world.player.level >= 20 and world.map_index != 0:
		items.append(["Stop attacking" if world.player.pvp_target == p else "Attack (PvP)", 4])
	if at.x < 0:
		at = get_viewport().get_mouse_position()
	if UiStyle.is_mobile():
		var actions: Array = []
		for it in items:
			var id: int = it[1]
			actions.append([it[0], func(): _on_player_menu(id)])
		var msg := "Whisper: type /w %s and your message in chat." % p.ename
		show_action_sheet(p.ename, msg if actions.is_empty() else "", actions, at)
		return
	_player_menu.clear()
	_player_menu.add_separator(p.ename)
	for it in items:
		_player_menu.add_item(it[0], it[1])
	_player_menu.reset_size()
	_player_menu.position = Vector2i(at)
	_player_menu.popup()


## A small panel for touch screens: a title, an optional text and big buttons
## ([label, Callable] in `actions`), next to screen position `at`. A tap on a
## button runs it and closes the panel; a tap anywhere else just closes it.
## Used for long presses (item / skill / shortcut details, the player menu).
func show_action_sheet(title: String, text: String, actions: Array, at: Vector2) -> void:
	close_action_sheet()
	if _root == null:
		return
	var catcher := Control.new()
	catcher.name = "ActionSheet"
	catcher.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	catcher.mouse_filter = Control.MOUSE_FILTER_STOP
	catcher.gui_input.connect(func(e: InputEvent):
		if (e is InputEventMouseButton and e.pressed) or (e is InputEventScreenTouch and e.pressed):
			close_action_sheet())
	var panel := PanelContainer.new()
	panel.add_theme_stylebox_override("panel", UiStyle.panel())
	panel.mouse_filter = Control.MOUSE_FILTER_STOP
	catcher.add_child(panel)
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 6)
	panel.add_child(box)
	var t := UiStyle.label(title, 16, Color.WHITE, KOMIKA)
	t.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	t.custom_minimum_size = Vector2(SHEET_WIDTH, 0)
	box.add_child(t)
	if text != "":
		var l := UiStyle.label(text, 13, Color(0.85, 0.85, 1))
		l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		l.custom_minimum_size = Vector2(SHEET_WIDTH, 0)
		box.add_child(l)
	for a in actions:
		var cb: Callable = a[1]
		var b := UiStyle.button(str(a[0]), func():
			close_action_sheet()
			cb.call())
		b.custom_minimum_size = Vector2(SHEET_WIDTH, SHEET_BUTTON_HEIGHT)
		b.focus_mode = Control.FOCUS_NONE
		box.add_child(b)
	_root.add_child(catcher)   # on top of everything in the HUD
	_sheet = catcher
	# Next to the finger, kept on screen once the panel knows its size.
	var p: Vector2 = _root.get_global_transform_with_canvas().affine_inverse() * at
	_place_action_sheet.call_deferred(panel, p)


func _place_action_sheet(panel: Control, p: Vector2) -> void:
	if not is_instance_valid(panel):
		return
	panel.reset_size()
	var sz := panel.size
	var vp := ui_size()
	var pos := p + Vector2(12, -sz.y / 2.0)
	if pos.x + sz.x > vp.x:
		pos.x = p.x - sz.x - 12   # left of the finger near the right edge
	panel.position = Vector2(clampf(pos.x, 4, maxf(4, vp.x - sz.x - 4)), clampf(pos.y, 4, maxf(4, vp.y - sz.y - 4))).round()


func close_action_sheet() -> void:
	if _sheet and is_instance_valid(_sheet):
		_sheet.queue_free()
	_sheet = null


func is_action_sheet_open() -> bool:
	return _sheet != null and is_instance_valid(_sheet)


func _on_player_menu(id: int) -> void:
	var p = _menu_player
	if p == null or not is_instance_valid(p):
		return
	var social: SocialWindow = windows.get("party")
	match id:
		1: social.invite(p.ename)
		2: social.make_leader(p.ename)
		3: social.kick(p.ename)
		5: world.send_guild(2, p.ename)
		4:
			if world.player.pvp_target == p:
				world.player.pvp_target = null
			else:
				world.player.pvp_target = p
				world.make_player_attack(p)


# ------------------------------------------------------------- hotkeys

func _unhandled_key_input(e: InputEvent) -> void:
	if windows.is_empty() or not (e is InputEventKey) or not e.pressed or e.echo:
		return
	if modals and modals.is_open():
		return
	if e.keycode == KEY_ESCAPE:
		if any_window_open():
			close_all_windows()
		elif not CrazySDK.is_build():
			# (Not on CrazyGames: there Escape leaves fullscreen -- Settings is
			# in the menu.)
			toggle_window("settings")
		get_viewport().set_input_as_handled()
		return
	for m in MENU:
		if int(m[4]) != 0 and e.keycode == int(m[4]):
			toggle_window(m[0])
			get_viewport().set_input_as_handled()
			return
	if e.keycode >= KEY_1 and e.keycode <= KEY_6:
		shortcut_bar.press(e.keycode - KEY_1)   # assigns a selected skill / item, else runs it
		get_viewport().set_input_as_handled()
