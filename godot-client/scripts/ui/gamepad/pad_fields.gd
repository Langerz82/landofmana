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

class_name PadFields
extends GamepadPart
## Number fields (SpinBox): editing them by step or digit by digit.

var editing: SpinBox = null   # SpinBox in edit mode (A on it; B / A end it)
var _digit := 0                  # digit-by-digit editing: selected digit, 0 = ones


## Edit mode ends when the SpinBox loses the focus.
func check() -> void:
	if editing == null:
		return
	var f := pad.focused()
	if not is_instance_valid(editing) or f == null or spin_box_of(f) != editing:
		end()


func start(spin: SpinBox) -> void:
	editing = spin
	if by_digit(spin):
		_digit = 0
		_show_digits(spin)
	pad.overlay.queue_redraw()


func end() -> void:
	var spin := editing
	editing = null
	if spin and is_instance_valid(spin) and by_digit(spin):
		var le := spin.get_line_edit()
		le.text = str(int(spin.value))   # back to the plain number
		le.deselect()
		le.caret_column = le.text.length()
	pad.overlay.queue_redraw()


## Whole numbers going to 100 or more: edited digit by digit.
func by_digit(spin: SpinBox) -> bool:
	return spin.step >= 1.0 and spin.max_value >= 100.0


func _digit_count(spin: SpinBox) -> int:
	return str(int(spin.max_value)).length()


func edit_digit(spin: SpinBox, dir: int) -> void:
	var n := _digit_count(spin)
	match dir:
		Types.Orientation.LEFT:
			_digit = mini(_digit + 1, n - 1)
		Types.Orientation.RIGHT:
			_digit = maxi(_digit - 1, 0)
		Types.Orientation.UP, Types.Orientation.DOWN:
			var delta := int(pow(10, _digit)) * (1 if dir == Types.Orientation.UP else -1)
			spin.value = clampf(int(spin.value) + delta, spin.min_value, spin.max_value)
			# The SpinBox rewrites its text after a value change (deferred):
			# put the digits / selection back after that.
			_show_digits.call_deferred(spin)
	_show_digits(spin)


## The number with leading zeros, the edited digit selected (highlighted).
func _show_digits(spin: SpinBox) -> void:
	if spin != editing or not is_instance_valid(spin):
		return   # editing ended before this (deferred) call
	var n := _digit_count(spin)
	var le := spin.get_line_edit()
	le.text = str(int(spin.value)).pad_zeros(n)
	var i := n - 1 - _digit
	le.select(i, i + 1)
	le.caret_column = i + 1


func spin_box_of(f: Control) -> SpinBox:
	if f is SpinBox:
		return f
	if f is LineEdit and f.get_parent() is SpinBox:
		return f.get_parent()
	return null


func step_value(spin: SpinBox, dir_sign: int) -> void:
	var step := spin.step if spin.step > 0 else 1.0
	spin.value = spin.value + step * dir_sign   # clamped to min / max by the Range
	# Make sure the text being edited shows the new value (an older SpinBox
	# didn't refresh a focused LineEdit -- modals.gd -- and apply() would
	# parse the old text back). While editing it shows just the number, no
	# prefix / suffix.
	show_value(spin)


func show_value(spin: SpinBox) -> void:
	var step := spin.step if spin.step > 0 else 1.0
	var t := String.num(spin.value, _decimals(step))
	spin.get_line_edit().text = t
	spin.get_line_edit().caret_column = t.length()


static func _decimals(step: float) -> int:
	var d := 0
	var s := step
	while d < 6 and absf(s - roundf(s)) > 0.000001:
		s *= 10.0
		d += 1
	return d
