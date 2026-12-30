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
## In-game HUD. Replaces the HTML/CSS HUD of the JS client. What is on it is made by
## its parts (hud/*.gd); here are the game windows, the death / error windows, the
## scale of it all and the hotkeys.

signal respawn_pressed
signal back_to_login

var status := HudStatus.new()
var chat := HudChat.new()
var dialogue := HudDialogue.new()
var alarms := HudAlarms.new()
var menu := HudMenu.new()
var touch := HudTouch.new()
var popups := HudPopups.new()

const KOMIKA := preload("res://assets/fonts/KOMIKAH.ttf")

var world = null
var _died_panel: PanelContainer
var _respawn_button: Button
var _respawn_at := 0   # Time.get_ticks_msec() from which the player can respawn
var _error_panel: PanelContainer
var _error_text: Label
var _blackout: ColorRect
var ui_root: Control
var windows: Dictionary = {}     # name -> GameWindow
var modals: Modals
var shortcut_bar: ShortcutBar
## Phones (not tablets): windows are as tall as the screen beside the
## shortcut bar and stay clear of it (window_sheet_area()). Worked out once: is_tablet() asks the browser on web.
var phone := false
const SHEET_MARGIN := 6.0      # gap between a window sheet and the screen edges
const SHEET_MIN_SIZE := Vector2(240, 180)   # smaller than this: back to normal windows
var gamepad: Gamepad
const BAR_MARGIN := 12.0      # gap between the menu / shortcut bars and the screen edge, and between the two bars
var _hover = null
var styled_panels: Array = []
var _landscape = null   # last screen orientation seen on mobile (null = not known yet)


func _init() -> void:
	for part: HudPart in [status, chat, dialogue, alarms, menu, touch, popups]:
		part.attach(self)


func _ready() -> void:
	layer = 10
	CrazySDK.settings_changed.connect(chat.on_crazy_settings)
	phone = UiStyle.is_mobile() and not UiStyle.is_tablet()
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
	status.build_player_panel(root)
	status.build_target_panel(root)
	chat.build(root)
	status.build_center_texts(root)
	dialogue.build(root)
	_build_died(root)
	_build_error(root)
	ui_root = root
	UiStyle.load_settings()
	UiStyle.install_font_scaling(get_tree())
	if world != null and world.get("data") != null:
		_build_game_ui(root)
	UiStyle.set_hud_root(root)
	apply_ui_scale()
	_landscape = _is_landscape()
	get_viewport().size_changed.connect(_on_viewport_size_changed)
	status.announce("Welcome to Land Of Mana!", 5000)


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


func make_label(text: String, size := 14, font: Font = null, color := Color.WHITE) -> Label:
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
	var t := make_label(title, 18, KOMIKA)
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
		# the gamepad emits `pressed` itself, even on a disabled button
		if _respawn_wait() > 0:
			return
		_died_panel.visible = false
		respawn_pressed.emit())[0]
	_respawn_button = _died_panel.find_children("*", "Button", true, false)[0]


## How long (ms) until the player can respawn.
func _respawn_wait() -> int:
	return maxi(0, _respawn_at - Time.get_ticks_msec())


## The Respawn button, counting down: "Respawn (3)".
func _update_respawn_button() -> void:
	var wait := _respawn_wait()
	_respawn_button.disabled = wait > 0
	_respawn_button.text = "Respawn (%d)" % ceili(wait / 1000.0) if wait > 0 else "Respawn"


func _process(_delta: float) -> void:
	if _died_panel.visible:
		_update_respawn_button()


func _build_error(root: Control) -> void:
	var r := _modal(root, "", "Back to login", func():
		_error_panel.visible = false
		back_to_login.emit())
	_error_panel = r[0]
	_error_text = r[1]


# ---------------------------------------------------------------- update

## Solid black screen for map transitions (see GameTeleport.teleport_maps).
func set_blackout(on: bool) -> void:
	if _blackout:
		_blackout.visible = on


func is_blacked_out() -> bool:
	return _blackout != null and _blackout.visible


## Distance from the bottom of the screen for the dialogue / alarm box, so it
## stays above whatever sits at the bottom centre (shortcut bar or menu icons,
## depending on the shortcut layout).
func bottom_clearance() -> float:
	var bottom := 16.0
	var vp := ui_size()
	for c in [shortcut_bar, menu.bar]:
		if c == null or not c.visible:
			continue
		var r: Rect2 = c.get_rect()   # in HUD units (children of the scaled root)
		if r.position.x < vp.x / 2 + 270 and r.end.x > vp.x / 2 - 270 and r.end.y > vp.y * 0.6:
			bottom = maxf(bottom, vp.y - r.position.y + 10)
	return bottom


## `died_at`: when the player died (Time.get_ticks_msec()).
func show_died(died_at: int) -> void:
	_respawn_at = died_at + Constants.REVIVE_DELAY_MS
	_update_respawn_button()
	_died_panel.visible = true
	CrazySDK.gameplay_stop()


func show_error(message: String) -> void:
	_error_text.text = message
	_error_panel.visible = true


func add_ui(c: Control) -> void:
	ui_root.add_child(c)


func _input(event: InputEvent) -> void:
	if menu.flyout and menu.flyout.visible:
		if event is InputEventMouseButton and event.pressed:
			var p: Vector2 = event.position
			if not menu.flyout.get_global_rect().has_point(p) and not menu.bar.get_global_rect().has_point(p):
				menu.close_menu_flyout()
		elif event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
			menu.close_menu_flyout()
			get_viewport().set_input_as_handled()
			return
	if event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_ESCAPE and chat.input_line.visible:
			chat.input_line.text = ""
			chat.open_chat(false)
			get_viewport().set_input_as_handled()
		elif (event.keycode == KEY_ENTER or event.keycode == KEY_KP_ENTER) and not chat.input_line.visible:
			if _error_panel.visible or _died_panel.visible:
				return
			if modals and modals.takes_enter():
				modals.focus_inside()   # Enter goes on to the button or number box
				return
			chat.open_chat(true)
			get_viewport().set_input_as_handled()


# ======================================================================
# Game windows, menu, shortcut bar, modals (the rest of the JS client UI)
# ======================================================================

# preloaded rather than a class_name, so no global class cache refresh is needed
const GUILD_WINDOW := preload("res://scripts/ui/windows/guild_window.gd")
const MenuWindow := preload("res://scripts/ui/windows/menu_window.gd")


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
	if menu.is_compact():
		var mw := MenuWindow.new()
		mw.entries = menu.all_entries()
		_add_window(wlayer, "menu", mw)
	# shortcut bar
	shortcut_bar = ShortcutBar.new()
	root.add_child(shortcut_bar)
	shortcut_bar.bind(world, data, actions)
	menu.apply_shortcut_style()
	menu.build(root)
	# Windows draw (and take clicks) over the shortcut bar and menu bar where
	# they overlap them; modals, the alarm and the popup menu added below
	# still go on top of the windows.
	root.move_child(wlayer, -1)
	# modals, alarm, popup menu, joystick
	modals = Modals.new()
	root.add_child(modals)
	alarms.build(root)
	popups.build(root)
	touch.build(root, wlayer)
	# "You have died" and "Connection lost" go over everything, windows included.
	_died_panel.move_to_front()
	_error_panel.move_to_front()
	chat.set_chat_visible(bool(Config.get_setting("ui", "chat", true)))
	data.achievement_completed.connect(func(a): alarms.alarm("Achievement Completed\n" + str(a.summary), 0, "achievement"))
	data.party_invite.connect(popups.on_party_invite)
	data.guild_invite.connect(popups.on_guild_invite)
	data.gold_changed.connect(func(): status.update_bars(world.player))
	gamepad = Gamepad.new()
	gamepad.hud = self
	gamepad.world = world
	add_child(gamepad)


## Gamepad: the button of the died / error panel when one is up (A / B press
## it). The error panel is drawn on top, so it comes first.
func pad_panel_button() -> Button:
	for p in [_error_panel, _died_panel]:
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
	if not phone or ui_root == null:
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
	if vertical_bar and menu.bar and menu.bar.visible:
		right = minf(right, menu.bar.get_rect().position.x - BAR_MARGIN)
	var r := Rect2(left, top, right - left, bottom - top)
	if r.size.x < SHEET_MIN_SIZE.x or r.size.y < SHEET_MIN_SIZE.y:
		return Rect2()
	return r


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


# ------------------------------------------------------------- settings

func place_open_windows() -> void:
	for w in windows.values():
		if w.visible:
			w._place()


## Re-applies menu/button colours after a settings change.
func restyle() -> void:
	# Panel border / background colours, in place (keeps each panel's shape).
	UiStyle.recolor_tree(self)
	for p in styled_panels:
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
	if ui_root == null:
		return
	var s := UiStyle.ui_scale
	var vp := get_viewport().get_visible_rect().size
	# Phones: keep the HUD out of camera cutouts, rounded corners and the
	# gesture bar (the map still fills the whole screen).
	var safe := UiStyle.safe_area_rect(vp)
	ui_root.set_anchors_and_offsets_preset(Control.PRESET_TOP_LEFT)
	ui_root.position = safe.position
	ui_root.scale = Vector2(s, s)
	ui_root.size = safe.size / s
	UiStyle.update_hud_fonts(get_tree())
	status.size_announcement()
	status.layout.call_deferred()   # also places the target frame
	if chat.log_box:
		chat.layout.call_deferred()
	if touch.joystick:
		touch.layout.call_deferred()
	if not windows.is_empty():
		relayout_windows.call_deferred()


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
	if ui_root == null:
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
	return ui_root.size if ui_root else get_viewport().get_visible_rect().size


func relayout_windows() -> void:
	for w in windows.values():
		if w.visible:
			w._place()
		else:
			w.fit_content(false)
			w.reset_size()
	for c in [shortcut_bar, menu.bar, dialogue.box]:
		if c:
			c.reset_size()
	menu.apply_shortcut_style()


func _restyle_buttons(n: Node) -> void:
	for c in n.get_children():
		if c is Button and not (c is CheckButton or c is OptionButton or c is ColorPickerButton):
			UiStyle.style_button(c)
		_restyle_buttons(c)


# --------------------------------------------------------- social / popup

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
	for m in HudMenu.MENU:
		if int(m[4]) != 0 and e.keycode == int(m[4]):
			toggle_window(m[0])
			get_viewport().set_input_as_handled()
			return
	if e.keycode >= KEY_1 and e.keycode <= KEY_6:
		shortcut_bar.press(e.keycode - KEY_1)   # assigns a selected skill / item, else runs it
		get_viewport().set_input_as_handled()


# ------------------------------------------------------------- the parts
# What the rest of the game asks of the HUD, done by its parts.

func on_player_loaded(p) -> void:
	status.on_player_loaded(p)


func update_bars(p) -> void:
	status.update_bars(p)


func set_target(e) -> void:
	status.set_target(e)


func update_debug(w) -> void:
	status.update_debug(w)


func toggle_debug() -> void:
	status.toggle_debug()


func set_debug(on: bool) -> void:
	status.set_debug(on)


func is_debug_on() -> bool:
	return status.is_debug_on()


func announce(text: String, duration_ms: int) -> void:
	status.announce(text, duration_ms)


func set_loading(on: bool, text := "Loading...") -> void:
	status.set_loading(on, text)


func add_chat(who: String, text: String, color := Color(1, 1, 0)) -> void:
	chat.add_chat(who, text, color)


func add_notification(text: String) -> void:
	chat.add_notification(text)


func add_game_notification(kind: String, text: String) -> void:
	chat.add_game_notification(kind, text)


func set_keep_chat(on: bool) -> void:
	chat.set_keep_chat(on)


func is_chat_open() -> bool:
	return chat.is_chat_open()


func open_chat(open: bool) -> void:
	chat.open_chat(open)


func chat_input() -> LineEdit:
	return chat.chat_input()


func submit_chat() -> void:
	chat.submit_chat()


func set_chat_visible(v: bool) -> void:
	chat.set_chat_visible(v)


func chat_opacity() -> float:
	return chat.chat_opacity()


func set_chat_opacity(a: float) -> void:
	chat.set_chat_opacity(a)


func is_chat_expanded() -> bool:
	return chat.is_chat_expanded()


func set_chat_expanded(on: bool) -> void:
	chat.set_chat_expanded(on)


func show_dialogue(speaker: String, text: String, entity = null) -> void:
	dialogue.show_dialogue(speaker, text, entity)


func hide_dialogue() -> void:
	dialogue.hide_dialogue()


func alarm(text: String, ms := 0, kind := "", icon: Texture2D = null, tag := "") -> void:
	alarms.alarm(text, ms, kind, icon, tag)


func remove_alarms(tag: String, waiting_only := false) -> void:
	alarms.remove_alarms(tag, waiting_only)


func is_alarm_showing() -> bool:
	return alarms.is_alarm_showing()


func menu_window_button(wname: String) -> Button:
	return menu.menu_window_button(wname)


func menu_action(wname: String) -> void:
	menu.menu_action(wname)


func pad_bar_controls() -> Array:
	return menu.pad_bar_controls()


func apply_shortcut_style() -> void:
	menu.apply_shortcut_style()


func set_joystick_visible(v: bool) -> void:
	touch.set_joystick_visible(v)


func set_touch_buttons_visible(v: bool) -> void:
	touch.set_touch_buttons_visible(v)


func show_player_menu(p, at := Vector2(-1, -1)) -> void:
	popups.show_player_menu(p, at)


func show_action_sheet(title: String, text: String, actions: Array, at: Vector2) -> void:
	popups.show_action_sheet(title, text, actions, at)
