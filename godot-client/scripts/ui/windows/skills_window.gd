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

class_name SkillsWindow
extends GameWindow
## Skills (skill/*.js): learned skills with
## level, details, cooldown; click twice to use, drag onto the shortcut bar.

const SLOT_SIZE := 58

var data: PlayerData
var actions: ItemActions
var slots: Array = []
var _detail: Label
var _selected := -1
var select_time := 0      # ms tick of the last selection

func _init() -> void:
	super._init("SKILLS", Vector2(380, 0))


func build() -> void:
	var grid := GridContainer.new()
	grid.columns = 4
	grid.add_theme_constant_override("h_separation", 6)
	grid.add_theme_constant_override("v_separation", 6)
	content.add_child(grid)
	for i in range(GameData.skills.size()):
		var s := ItemSlot.new()
		s.index = i
		s.drag_kind = "skill"
		# Same size as the inventory / bank item slots.
		s.custom_minimum_size = Vector2(SLOT_SIZE, SLOT_SIZE)
		s.pressed.connect(_on_pressed)
		s.activated.connect(func(sl: ItemSlot): _use(sl.index))
		s.secondary.connect(func(sl: ItemSlot): _use(sl.index))
		s.long_pressed.connect(_on_long_pressed)
		grid.add_child(s)
		slots.append(s)
	_detail = UiStyle.label("Select a skill. Click it again to use it, or click a shortcut slot to put it there.", 13)
	_detail.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_detail.custom_minimum_size = Vector2(340, 60)
	content.add_child(_detail)


func bind(d: PlayerData, a: ItemActions) -> void:
	data = d
	actions = a
	d.skills_changed.connect(refresh)


func refresh() -> void:
	if data == null:
		return
	for i in range(slots.size()):
		var s: ItemSlot = slots[i]
		var lvl := data.skill_level_of(i) if i < data.skill_exps.size() else 0
		var sk := GameData.get_skill(i)
		s.visible = lvl > 0
		s.draggable = lvl > 0
		s.set_item(ItemTypes.skill_icon(i), "Lv %d" % lvl if lvl > 0 else "")
		s.tooltip_text = "%s Lv: %d (%s)" % [sk.get("name", ""), lvl, PlayerData.skill_progress(int(data.skill_exps[i]))] if lvl > 0 else ""
		s.payload = {"skill": i}
		s.set_selected(i == _selected)
	if _selected >= 0 and data.skill_level_of(_selected) > 0:
		_detail.text = _detail_of(_selected)


func _process(_d: float) -> void:
	if not visible or actions == null:
		return
	for i in range(slots.size()):
		slots[i].set_cooldown(int(ceil(actions.skill_cooldown_left(i) / 1000.0)))


func _on_pressed(s: ItemSlot) -> void:
	if _selected == s.index:
		_use(s.index)
		return
	_selected = s.index
	select_time = Time.get_ticks_msec()
	refresh()


func _detail_of(i: int) -> String:
	var lvl := str(data.skill_level_of(i))
	return str(GameData.get_skill(i).get("detail", "")).replace("[l]", lvl).replace("[u]", lvl) \
		+ "\n" + PlayerData.skill_progress(int(data.skill_exps[i]))


## Touch: long press shows the skill's details with Use / Add to shortcut.
func _on_long_pressed(s: ItemSlot) -> void:
	if hud == null or data == null or data.skill_level_of(s.index) <= 0:
		return
	var i := s.index
	var sk := GameData.get_skill(i)
	var lvl := data.skill_level_of(i)
	var text := _detail_of(i)
	var acts: Array = [
		["Use", func(): _use(i)],
		["Add to shortcut", func(): _pick(s)],
	]
	hud.show_action_sheet("%s Lv %d" % [sk.get("name", ""), lvl], text, acts, s.get_global_transform_with_canvas() * (s.size / 2.0))


## Select the skill (without using it), so a tap on a shortcut slot takes it.
func _pick(s: ItemSlot) -> void:
	if _selected != s.index:
		_on_pressed(s)


## The selected skill, for "click a skill, then a shortcut slot".
func shortcut_pick() -> Dictionary:
	if not visible or _selected < 0 or data == null or data.skill_level_of(_selected) <= 0:
		return {}
	return {"type": 2, "id": _selected}


func clear_shortcut_pick() -> void:
	_selected = -1
	_detail.text = "Select a skill. Click it again to use it, or click a shortcut slot to put it there."
	refresh()


func _use(i: int) -> void:
	actions.execute_skill(i)
