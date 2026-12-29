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

class_name HudMenu
extends HudPart
## The menu button (or icon bar), and where it and the shortcut bar go on the screen.

var _menu: BoxContainer
var bar: PanelContainer
var _menu_toggle: Button   # before the menu icons (left of a row / above a column): hides / shows them
var _menu_row: BoxContainer   # toggle + icons, laid out the same way as the icons
var flyout: PanelContainer   # the open group's icons, beside its menu button
var _flyout_box: BoxContainer
var _flyout_group := ""            # MENU_LAYOUT id of the open group ("" = closed)
var _flyout_button: Control        # the group button the flyout belongs to
## Menu bar buttons: base size (HUD units) and an extra scale on top of the UI
## scale for the icon buttons and the show / hide button. Code-only setting.
const MENU_BUTTON_SIZE := 42.0
const MENU_BUTTON_SCALE := 1.0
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


## The menu bar (#charactermenu).
func build(root: Control) -> void:
	var mp := PanelContainer.new()
	mp.add_theme_stylebox_override("panel", UiStyle.panel(0.6))
	hud.styled_panels.append(mp)
	root.add_child(mp)
	bar = mp
	var mrow := BoxContainer.new()
	mrow.add_theme_constant_override("separation", 4)
	mp.add_child(mrow)
	_menu_row = mrow
	_menu_toggle = Button.new()
	_menu_toggle.focus_mode = Control.FOCUS_NONE
	UiStyle.style_button(_menu_toggle)
	_menu_toggle.pressed.connect(func():
		if is_compact():
			hud.toggle_window("menu")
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
	flyout = PanelContainer.new()
	flyout.add_theme_stylebox_override("panel", UiStyle.panel(0.6))
	flyout.visible = false
	hud.styled_panels.append(flyout)
	root.add_child(flyout)
	_flyout_box = BoxContainer.new()
	_flyout_box.add_theme_constant_override("separation", 2)
	flyout.add_child(_flyout_box)
	# Desktop: the menu starts open (maximised). Phones / tablets: hidden at
	# start, only the show / hide button shows until the player opens it.
	set_menu_visible(not UiStyle.is_mobile(), false)


## One Menu button (three lines) instead of the icon bar, on every platform;
## it opens the menu window with every option as a big labelled button.
## (The icon bar and its group flyouts are only used when this is false.)
func is_compact() -> bool:
	return true


## The menu window's button for a menu option (tests click it), or null.
func menu_window_button(wname: String) -> Button:
	var w := hud.window("menu")
	return w.buttons.get(wname) if w else null


## Every menu option in bar order, groups flattened (rankings only when the
## leaderboard is available).
func all_entries() -> Array:
	var out: Array = []
	for item in MENU_LAYOUT:
		var names: Array = [item] if item is String else item[2]
		for n in names:
			var e := _menu_entry(n)
			if not e.is_empty():
				out.append(e)
	return out


func _draw_menu_icon() -> void:
	if not is_compact() or _menu_toggle == null:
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
	if _menu and not is_compact():
		out.append_array(_menu.get_children())
	if flyout and flyout.visible:
		out.append_array(_flyout_box.get_children())
	if hud.shortcut_bar and hud.shortcut_bar.visible:
		out.append_array(hud.shortcut_bar.pad_controls())
	return out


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
	if flyout.visible and _flyout_group == gid:
		close_menu_flyout()
		return
	for c in _flyout_box.get_children():
		_flyout_box.remove_child(c)
		c.queue_free()
	var pad_bar: bool = hud.gamepad != null and hud.gamepad.bar_mode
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
	flyout.visible = true
	_place_menu_flyout()
	if pad_bar:
		(_flyout_box.get_child(0) as Control).grab_focus()


func _place_menu_flyout() -> void:
	if flyout == null or not flyout.visible or _flyout_button == null:
		return
	flyout.set_anchors_preset(Control.PRESET_TOP_LEFT)
	flyout.reset_size()
	var fs := flyout.get_combined_minimum_size()
	var mp := bar.get_rect()
	# Button rect in HUD units: through the menu panel (same parent as the flyout).
	var inv := bar.get_global_transform().affine_inverse()
	var bpos: Vector2 = mp.position + inv * _flyout_button.global_position
	var bsize := _flyout_button.size
	var pos: Vector2
	if _menu.vertical:
		pos = Vector2(mp.position.x - fs.x - 4, bpos.y + bsize.y / 2 - fs.y / 2)
	else:
		pos = Vector2(bpos.x + bsize.x / 2 - fs.x / 2, mp.position.y - fs.y - 4)
	var vp := hud.ui_size()
	pos.x = clampf(pos.x, 0, maxf(0, vp.x - fs.x))
	pos.y = clampf(pos.y, 0, maxf(0, vp.y - fs.y))
	flyout.position = pos
	flyout.size = fs


func close_menu_flyout() -> void:
	if flyout == null or not flyout.visible:
		return
	flyout.visible = false
	_flyout_group = ""
	_flyout_button = null


func menu_action(wname: String) -> void:
	if wname == "town":
		hud.world.warp_to_town()
		return
	if wname == "chat":
		hud.chat.open_chat(not hud.chat.is_chat_open())
		return
	hud.toggle_window(wname)


func apply_shortcut_style() -> void:
	if hud.shortcut_bar == null:
		return
	var st := UiStyle.shortcut_style()
	hud.shortcut_bar.set_style(st)
	if st.begins_with("vertical"):
		hud.shortcut_bar.set_anchors_preset(Control.PRESET_CENTER_RIGHT)
		hud.shortcut_bar.grow_horizontal = Control.GROW_DIRECTION_BEGIN
		hud.shortcut_bar.grow_vertical = Control.GROW_DIRECTION_BOTH
		# Vertical: Hud.BAR_MARGIN from the right edge, centred on its real height.
		hud.shortcut_bar.offset_left = -Hud.BAR_MARGIN
		hud.shortcut_bar.offset_right = -Hud.BAR_MARGIN
		hud.shortcut_bar.offset_top = 0
		hud.shortcut_bar.offset_bottom = 0
	else:
		# Horizontal: bottom-right corner (the menu is a column at the right middle).
		hud.shortcut_bar.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
		hud.shortcut_bar.grow_horizontal = Control.GROW_DIRECTION_BEGIN
		hud.shortcut_bar.grow_vertical = Control.GROW_DIRECTION_BEGIN
		hud.shortcut_bar.offset_left = -Hud.BAR_MARGIN
		hud.shortcut_bar.offset_right = -Hud.BAR_MARGIN
		hud.shortcut_bar.offset_top = -Hud.BAR_MARGIN
		hud.shortcut_bar.offset_bottom = -Hud.BAR_MARGIN
	hud.shortcut_bar.reset_size()
	_layout_menu()


## Show / hide the menu icons (the toggle button left of them stays). Saved
## in the settings unless `save` is false.
func set_menu_visible(on: bool, save := true) -> void:
	if _menu == null:
		return
	if is_compact():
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
	if bar == null or hud.shortcut_bar == null:
		return
	var vertical_bar := UiStyle.shortcut_style().begins_with("vertical")
	var mp := bar
	_menu.vertical = not vertical_bar
	close_menu_flyout()
	_layout_menu_toggle()
	if vertical_bar:
		mp.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
		mp.grow_horizontal = Control.GROW_DIRECTION_BEGIN
		mp.grow_vertical = Control.GROW_DIRECTION_BEGIN
		mp.offset_left = -Hud.BAR_MARGIN
		mp.offset_right = -Hud.BAR_MARGIN
		mp.offset_top = -Hud.BAR_MARGIN
		mp.offset_bottom = -Hud.BAR_MARGIN
	else:
		mp.set_anchors_preset(Control.PRESET_CENTER_RIGHT)
		mp.grow_horizontal = Control.GROW_DIRECTION_BEGIN
		mp.grow_vertical = Control.GROW_DIRECTION_BOTH
		mp.offset_left = -Hud.BAR_MARGIN
		mp.offset_right = -Hud.BAR_MARGIN
		mp.offset_top = 0
		mp.offset_bottom = 0
	mp.reset_size()
	hud.chat.layout.call_deferred()
	if UiStyle.is_mobile():
		_dock_bars_mobile.call_deferred()
	else:
		_fit_menu.call_deferred()
	hud.touch.layout.call_deferred()   # after the bars have been docked


## The show / hide button sits inline with the icons: left of the row when the
## menu is horizontal, on top of the column when it is vertical. The arrow
## points the way the icons will go.
func _layout_menu_toggle() -> void:
	if _menu_toggle == null:
		return
	if is_compact():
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
## Hud.BAR_MARGIN from the right edge, vertically centred; the horizontal bar sits in
## the bottom-right corner, moved left of the vertical bar if they would overlap.
func _dock_bars_mobile() -> void:
	if bar == null or hud.shortcut_bar == null:
		return
	var vertical_bar := UiStyle.shortcut_style().begins_with("vertical")
	var right: Control = hud.shortcut_bar if vertical_bar else bar
	var bottom: Control = bar if vertical_bar else hud.shortcut_bar
	_dock_bottom_right(bottom, Hud.BAR_MARGIN, Hud.BAR_MARGIN)
	if right.visible:
		_dock_center_right(right)
		if bottom.get_rect().intersects(right.get_rect()):
			_dock_bottom_right(bottom, Hud.BAR_MARGIN + right.get_combined_minimum_size().x + Hud.BAR_MARGIN, Hud.BAR_MARGIN)
	# Phone windows stay inside the space beside the bars: follow them.
	if hud.phone:
		hud.place_open_windows.call_deferred()


## Hud.BAR_MARGIN from the right edge, centred vertically on its real height.
func _dock_center_right(c: Control) -> void:
	c.set_anchors_preset(Control.PRESET_CENTER_RIGHT)
	c.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	c.grow_vertical = Control.GROW_DIRECTION_BOTH
	c.offset_left = -Hud.BAR_MARGIN
	c.offset_right = -Hud.BAR_MARGIN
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
	if bar == null or hud.shortcut_bar == null or not hud.shortcut_bar.visible:
		return
	var m := bar.get_rect()
	var b := hud.shortcut_bar.get_rect()
	if not m.intersects(b):
		return
	if _menu.vertical:
		var dy := maxf(b.position.y - Hud.BAR_MARGIN - m.end.y, Hud.BAR_MARGIN - m.position.y)
		bar.offset_top += dy
		bar.offset_bottom += dy
	else:
		var dx := maxf(b.position.x - Hud.BAR_MARGIN - m.end.x, Hud.BAR_MARGIN - m.position.x)
		bar.offset_left += dx
		bar.offset_right += dx
