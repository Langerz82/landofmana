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

class_name PadColorPicker
extends GamepadPart
## The colour picker's popup (ColorPickerButton).

const CP_REPEAT_MS := 80        # value steps while a picker control is held
const CP_SHAPE_STEP := 0.01     # saturation / brightness / hue per step
const CP_EDIT_FRAME := Color(0, 0.8, 0)
var _cp_edit: Control = null    # picker control being edited (A); B cancels
var _cp_orig := Color()         # colour when editing started
var _cp_hsv := Vector3()        # h, s, v while editing the square / hue strip
var _cp_dir := 0
var _cp_next := 0
var _cp_since := 0              # ms the current direction has been held


## The open popup of a ColorPickerButton, if any.
func _open_color_popup() -> PopupPanel:
	for w in get_viewport().get_embedded_subwindows():
		if w is PopupPanel and w.visible and w.get_parent() is ColorPickerButton:
			return w
	return null


## An open menu list (shape / mode) inside the picker popup.
func _picker_list(pop: PopupPanel) -> PopupMenu:
	for w in get_viewport().get_embedded_subwindows():
		if w is PopupMenu and w.visible and pop.is_ancestor_of(w):
			return w
	return null


## While a colour picker is open the gamepad drives it (true = handled).
func poll(ed: Array, dir: int) -> bool:
	var pop := _open_color_popup()
	if pop == null:
		_cp_edit = null
		return false
	pad.used = true
	var button: ColorPickerButton = pop.get_parent()
	var picker := button.get_picker()
	_cp_prepare(pop, picker)
	var frame: Control = pop.get_meta("gamepad_frame")
	frame.queue_redraw()
	var pick: bool = ed[0]   # A: edit / press / pick / keep
	var back: bool = ed[1]   # B: cancel / close
	var list := _picker_list(pop)
	if list:
		_cp_edit = null
		if pick:
			pad.push_action("ui_accept", true)   # forwarded to the list: picks the item
			pad.push_action("ui_accept", false)
		elif back:
			list.hide()
		elif pad.nav_step(dir):
			pad.push_action(Gamepad.UI_ACTIONS[dir], true)
			pad.push_action(Gamepad.UI_ACTIONS[dir], false)
		return true
	var f := pop.gui_get_focus_owner()
	if f != null and not f.is_visible_in_tree():
		f = null
	if _cp_edit and (not is_instance_valid(_cp_edit) or f != _cp_edit):
		_cp_edit = null
	if f == null:
		var first := _first_focusable(picker)
		if first:
			first.grab_focus()
		return true
	if _cp_edit:
		if pick:
			_cp_edit = null   # done: keep the change
		elif back:
			picker.color = _cp_orig   # cancel: back to the colour from before
			picker.color_changed.emit(_cp_orig)
			_cp_edit = null
		else:
			_cp_adjust(picker, dir)
		return true
	if pick:
		_cp_activate(f, picker)
	elif back:
		pop.hide()   # close the picker
		button.grab_focus.call_deferred()
	elif pad.nav_step(dir):
		var n := _cp_neighbor(f, dir, picker)
		if n:
			n.grab_focus()
	return true


## The closest focusable picker control in `dir` (Godot's own neighbour search
## gets stuck in the picker's grid / button rows).
func _cp_neighbor(f: Control, dir: int, picker: ColorPicker) -> Control:
	return pad.neighbor_in(picker, f, dir)


## Once per popup: let the stick reach the sliders (Godot leaves them out of
## focus navigation) and draw the focus frame inside the popup (it is drawn
## above the game's canvas layers, so the frame from pad.overlay would be hidden).
func _cp_prepare(pop: PopupPanel, picker: ColorPicker) -> void:
	if pop.has_meta("gamepad_ready"):
		return
	pop.set_meta("gamepad_ready", true)
	for sl in picker.find_children("*", "HSlider", true, false):
		sl.focus_mode = Control.FOCUS_ALL
	var layer := CanvasLayer.new()
	layer.layer = 100
	var frame := Control.new()
	frame.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	frame.mouse_filter = Control.MOUSE_FILTER_IGNORE
	frame.draw.connect(func(): _draw_cp_frame(pop, frame))
	layer.add_child(frame)
	pop.add_child(layer, false, Node.INTERNAL_MODE_BACK)
	pop.set_meta("gamepad_frame", frame)


func _draw_cp_frame(pop: PopupPanel, frame: Control) -> void:
	var f := pop.gui_get_focus_owner()
	if f == null or not f.is_visible_in_tree():
		return
	var xf := f.get_global_transform_with_canvas()
	var r := Rect2(xf.origin, f.size * xf.get_scale()).grow(2)
	frame.draw_rect(r, CP_EDIT_FRAME if f == _cp_edit else Gamepad.HIGHLIGHT, false, Gamepad.HIGHLIGHT_WIDTH)


func _first_focusable(root: Node) -> Control:
	for c in root.find_children("*", "Control", true, false):
		if c.is_visible_in_tree() and c.focus_mode == Control.FOCUS_ALL:
			return c
	return null


## The colour square / wheel and the hue strip: plain Controls the picker
## draws itself (they don't react to ui_* actions).
func _cp_is_shape(f: Control, picker: ColorPicker) -> bool:
	return f.get_class() == "Control" and picker.is_ancestor_of(f)


func _cp_activate(f: Control, picker: ColorPicker) -> void:
	if f is Range or pad.fields.spin_box_of(f) != null or _cp_is_shape(f, picker):
		_cp_edit = f
		_cp_orig = picker.color
		_cp_hsv = Vector3(picker.color.h, picker.color.s, picker.color.v)
		_cp_dir = 0
	elif f is MenuButton:
		f.show_popup()
	elif f is BaseButton:
		# Straight into the popup: through the main viewport the press would
		# also reach the ColorPickerButton behind it and close the picker.
		var pop := _open_color_popup()
		for pressed in [true, false]:
			var a := InputEventAction.new()
			a.action = "ui_accept"
			a.pressed = pressed
			pop.push_input(a)
	# The hex LineEdit needs a keyboard to type in: nothing to do with B.


func _cp_adjust(picker: ColorPicker, dir: int) -> void:
	if dir == 0:
		_cp_dir = 0
		return
	var now := Time.get_ticks_msec()
	if dir != _cp_dir:
		_cp_dir = dir
		_cp_since = now
		_cp_next = now + Gamepad.NAV_REPEAT_MS   # one step, then repeat after a pause
	elif now < _cp_next:
		return
	else:
		_cp_next = now + CP_REPEAT_MS
	var held := now - _cp_since
	var mult := 1.0 if held < 600 else (4.0 if held < 1500 else 12.0)
	var sgn := 1.0 if dir == Types.Orientation.RIGHT or dir == Types.Orientation.UP else -1.0
	var f := _cp_edit
	var r: Range = f if f is Range else pad.fields.spin_box_of(f)
	if r:
		var base := maxf(r.step, (r.max_value - r.min_value) / 255.0)
		r.value = r.value + base * mult * sgn   # the picker follows (value_changed)
		if r is SpinBox:
			pad.fields.show_value(r)
		return
	var d := CP_SHAPE_STEP * mult * sgn
	if f.size.x < f.size.y * 0.5:   # narrow: the hue strip
		_cp_hsv.x = fposmod(_cp_hsv.x + d, 1.0)
	elif dir == Types.Orientation.LEFT or dir == Types.Orientation.RIGHT:
		_cp_hsv.y = clampf(_cp_hsv.y + d, 0.0, 1.0)
	else:
		_cp_hsv.z = clampf(_cp_hsv.z + d, 0.0, 1.0)
	var c := Color.from_hsv(_cp_hsv.x, _cp_hsv.y, _cp_hsv.z, picker.color.a)
	picker.color = c
	picker.color_changed.emit(c)   # the button (and the setting) follow
