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

class_name PadDropdown
extends GamepadPart
## The open list of a dropdown (OptionButton).


## The open list of a dropdown (OptionButton), if any.
func open_list() -> PopupMenu:
	for w in get_viewport().get_embedded_subwindows():
		if w is PopupMenu and w.visible and w.get_parent() is OptionButton:
			return w
	return null


## Open dropdown list: A picks the highlighted item, B closes it unchanged.
func handle(ed: Array) -> void:
	var pop := open_list()
	if pop:
		pad.used = true
		if ed[0]:
			_pick(pop)
		elif ed[1]:
			_close(pop)


func _pick(pop: PopupMenu) -> void:
	var ob: OptionButton = pop.get_parent()
	var i := pop.get_focused_item()
	if i >= 0 and i < ob.item_count and not ob.is_item_disabled(i) and not ob.is_item_separator(i) \
			and i != ob.selected:
		ob.select(i)
		ob.item_selected.emit(i)
	_close(pop)


func _close(pop: PopupMenu) -> void:
	var ob: OptionButton = pop.get_parent()
	pop.hide()
	ob.grab_focus.call_deferred()
