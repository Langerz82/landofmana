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

class_name ItemSlot
extends Control
## One square slot showing an item (or skill / shortcut). Supports click,
## double click, right click, drag & drop and a cooldown overlay.
## Replaces the inventory/bank/equipment/shortcut DOM cells of the JS client.

signal pressed(slot: ItemSlot)
signal activated(slot: ItemSlot)        # double click / Enter / A button
signal secondary(slot: ItemSlot)        # right click / X button
signal dropped(slot: ItemSlot, data: Dictionary)
signal drag_released_outside(slot: ItemSlot)
signal long_pressed(slot: ItemSlot)    # touch held still for LONG_PRESS_MS (phones' right click)

const SIZE := 52
## Touch: held this long without moving = long press (no tap then).
const LONG_PRESS_MS := 500
## Touch: moving further than this (dp) cancels the tap and the long press.
const TOUCH_SLOP_DP := 10.0

var store_type := -1      # PlayerData.Store or -1 (shortcut, skill, ...)
var index := -1
var drag_kind := "item"   # what _get_drag_data reports: item / skill / shortcut
var accepts: Array = []   # drag kinds this slot accepts
var draggable := true
var icon: Texture2D = null
var background: Texture2D = null
var count_text := ""
var corner_text := ""     # top-left (durability %, level...)
var key_label := ""       # hotkey shown top-left, kept when the item changes (shortcut bar)
var selected := false
var dimmed := false
var cooldown_text := ""
var payload = null        # whatever the owner wants to keep here
var pad_label := ""       # gamepad button(s) shown top-right (ShortcutBar.set_pad_labels)
var icon_native := false  # draw the icon at its own size (centred) instead of 44x44

var _drag_started := false
var highlight := false    # shortcut bar: something is picked to go here
## Touch: a tap acts when the finger lifts (not when it lands), so a long
## press or a drag doesn't also select / use / run the slot.
var _touch_down := false
var _touch_start := Vector2.ZERO
var _touch_token := 0
var _long_fired := false
var _tap_pending := false


func _init() -> void:
	custom_minimum_size = Vector2(SIZE, SIZE)
	focus_mode = Control.FOCUS_ALL
	mouse_filter = Control.MOUSE_FILTER_STOP
	if background == null:
		background = UiStyle.plain_slot_background()


func set_item(tex: Texture2D, count := "", corner := "") -> void:
	icon = tex
	count_text = count
	corner_text = corner
	queue_redraw()


func clear() -> void:
	set_item(null)
	tooltip_text = ""
	payload = null


func set_selected(v: bool) -> void:
	selected = v
	queue_redraw()


func set_dimmed(v: bool) -> void:
	dimmed = v
	queue_redraw()


func set_cooldown(seconds_left: int) -> void:
	var t := str(seconds_left) if seconds_left > 0 else ""
	if t != cooldown_text:
		cooldown_text = t
		queue_redraw()


func has_content() -> bool:
	return icon != null


func _draw() -> void:
	var r := Rect2(Vector2.ZERO, size)
	if background:
		draw_texture_rect(background, r, false)
	else:
		draw_rect(r, Color(0, 0, 0, 0.5))
	if icon:
		# 44x44 in a standard 52px slot; scaled up with the slot when it is
		# made bigger (bank / inventory windows).
		var isz := icon.get_size() if icon_native else Vector2(44, 44) * (minf(size.x, size.y) / SIZE)
		draw_texture_rect(icon, Rect2((size - isz) / 2.0, isz), false)
	var font := get_theme_default_font()
	# Slot text follows the Font size setting, capped so it still fits the slot.
	var k := clampf(UiStyle.font_scale, UiStyle.FONT_SCALE_MIN, 1.5)
	var s11 := roundi(11 * k)
	var s12 := roundi(12 * k)
	var s13 := roundi(13 * k)
	var s18 := roundi(18 * k)
	if corner_text != "":
		draw_string_outline(font, Vector2(3, 1 + s11), corner_text, HORIZONTAL_ALIGNMENT_LEFT, -1, s11, 3, Color.BLACK)
		draw_string(font, Vector2(3, 1 + s11), corner_text, HORIZONTAL_ALIGNMENT_LEFT, -1, s11, Color(1, 1, 0))
	if count_text != "":
		var w := font.get_string_size(count_text, HORIZONTAL_ALIGNMENT_LEFT, -1, s12).x
		var at := Vector2(size.x - w - 3, size.y - 4)
		draw_string_outline(font, at, count_text, HORIZONTAL_ALIGNMENT_LEFT, -1, s12, 3, Color.BLACK)
		draw_string(font, at, count_text, HORIZONTAL_ALIGNMENT_LEFT, -1, s12, Color.WHITE)
	if dimmed:
		draw_rect(r, Color(0, 0, 0, 0.47))
	if cooldown_text != "":
		draw_rect(r, Color(1, 0, 0, 0.47))
		var w2 := font.get_string_size(cooldown_text, HORIZONTAL_ALIGNMENT_LEFT, -1, s18).x
		var at2 := Vector2((size.x - w2) / 2, size.y / 2 + s18 * 0.4)
		draw_string_outline(font, at2, cooldown_text, HORIZONTAL_ALIGNMENT_LEFT, -1, s18, 4, Color.BLACK)
		draw_string(font, at2, cooldown_text, HORIZONTAL_ALIGNMENT_LEFT, -1, s18, Color.WHITE)
	if key_label != "":
		var kp := Vector2(4, 1 + s13)
		draw_string_outline(font, kp, key_label, HORIZONTAL_ALIGNMENT_LEFT, -1, s13, 4, Color.BLACK)
		draw_string(font, kp, key_label, HORIZONTAL_ALIGNMENT_LEFT, -1, s13, Color(1, 0.9, 0.4))
	if pad_label != "":
		# Smaller if needed to stay clear of the hotkey.
		var room := size.x - 9.0
		if key_label != "":
			room -= font.get_string_size(key_label, HORIZONTAL_ALIGNMENT_LEFT, -1, s13).x
		var sp := s13
		while sp > 8 and font.get_string_size(pad_label, HORIZONTAL_ALIGNMENT_LEFT, -1, sp).x > room:
			sp -= 1
		var pp := Vector2(size.x - 3 - font.get_string_size(pad_label, HORIZONTAL_ALIGNMENT_LEFT, -1, sp).x, 1 + s13)
		draw_string_outline(font, pp, pad_label, HORIZONTAL_ALIGNMENT_LEFT, -1, sp, 4, Color.BLACK)
		draw_string(font, pp, pad_label, HORIZONTAL_ALIGNMENT_LEFT, -1, sp, Color.WHITE)
	if highlight and not selected:
		var a := 0.55 + 0.45 * sin(Time.get_ticks_msec() / 160.0)
		draw_rect(r.grow(-1), Color(1, 0.85, 0.3, a), false, 3.0)
	if selected:
		draw_rect(r.grow(-1), Color.WHITE, false, 3.0)
	elif has_focus():
		draw_rect(r.grow(-1), Color(0.3, 0.5, 1), false, 3.0)


func _ready() -> void:
	set_process(highlight)   # only to pulse the highlight


func set_highlight(v: bool) -> void:
	if v == highlight:
		return
	highlight = v
	set_process(v)
	queue_redraw()


func _process(_d: float) -> void:
	if highlight:
		queue_redraw()   # pulse


func _gui_input(e: InputEvent) -> void:
	if e is InputEventScreenTouch:
		if e.pressed:
			_touch_down = true
			_touch_start = e.position
			_long_fired = false
			_touch_token += 1
			var token := _touch_token
			get_tree().create_timer(LONG_PRESS_MS / 1000.0).timeout.connect(func(): _check_long_press(token))
		else:
			_touch_down = false
		return   # not accepted: scroll containers still see it
	if e is InputEventScreenDrag:
		if _touch_down and e.position.distance_to(_touch_start) > TOUCH_SLOP_DP * UiStyle.device_pixel_ratio():
			_touch_down = false
			_tap_pending = false
		return
	# Mouse events made from a touch: act on release (see _tap_pending).
	if e is InputEventMouseButton and e.device == InputEvent.DEVICE_ID_EMULATION and e.button_index == MOUSE_BUTTON_LEFT:
		if e.pressed:
			if e.double_click:
				_tap_pending = false
				activated.emit(self)
			else:
				_tap_pending = true
		elif _tap_pending:
			_tap_pending = false
			if not _long_fired and not _drag_started:
				pressed.emit(self)
		accept_event()
		return
	if e is InputEventMouseButton and e.pressed:
		if e.button_index == MOUSE_BUTTON_LEFT:
			if e.double_click:
				activated.emit(self)
			else:
				pressed.emit(self)
			accept_event()
		elif e.button_index == MOUSE_BUTTON_RIGHT:
			secondary.emit(self)
			accept_event()
	elif e.is_action_pressed("ui_accept"):
		pressed.emit(self)
		accept_event()
	elif e is InputEventJoypadButton and e.pressed and e.button_index == JOY_BUTTON_X:
		secondary.emit(self)
		accept_event()


func _check_long_press(token: int) -> void:
	if token != _touch_token or not _touch_down or _drag_started or not is_visible_in_tree():
		return
	_long_fired = true
	_tap_pending = false
	long_pressed.emit(self)


func _notification(what: int) -> void:
	if what == NOTIFICATION_FOCUS_ENTER or what == NOTIFICATION_FOCUS_EXIT:
		queue_redraw()
	elif what == NOTIFICATION_DRAG_BEGIN:
		_touch_down = false   # a drag is not a long press
	elif what == NOTIFICATION_DRAG_END and _drag_started:
		_drag_started = false
		if not get_viewport().gui_is_drag_successful():
			drag_released_outside.emit(self)


func _get_drag_data(_at: Vector2) -> Variant:
	if not draggable or icon == null:
		return null
	_drag_started = true
	var preview := TextureRect.new()
	preview.texture = icon
	preview.custom_minimum_size = Vector2(44, 44)
	preview.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	preview.modulate = Color(1, 1, 1, 0.8)
	var c := Control.new()
	c.add_child(preview)
	preview.position = -Vector2(22, 22)
	set_drag_preview(c)
	return {"drag": drag_kind, "store": store_type, "slot": index, "source": self, "payload": payload}


func _can_drop_data(_at: Vector2, data: Variant) -> bool:
	return data is Dictionary and accepts.has(data.get("drag", "")) and data.get("source") != self


func _drop_data(_at: Vector2, data: Variant) -> void:
	dropped.emit(self, data)
