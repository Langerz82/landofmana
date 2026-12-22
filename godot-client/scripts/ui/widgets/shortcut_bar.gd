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

class_name ShortcutBar
extends PanelContainer
## Shortcut bar (shortcut/*.js): six slots for consumables and weapons
## (type 1; a weapon is equipped when triggered) and skills (type 2), keys
## 1-6, cooldown display, drag to install/swap, plus the attack button
## (#attack-shortcut).

var data: PlayerData
var actions: ItemActions
var world = null
var slots: Array = []
var _box: BoxContainer
var _attack: ItemSlot
var style := "horizontal-asc"
const ATTACK_ICON := preload("res://assets/img/3/misc/sword.png")


func _ready() -> void:
	add_theme_stylebox_override("panel", UiStyle.panel(0.6))
	mouse_filter = Control.MOUSE_FILTER_STOP
	_rebuild_box()


func _rebuild_box() -> void:
	if _box:
		for c in _box.get_children():
			_box.remove_child(c)
		_box.queue_free()
	_box = VBoxContainer.new() if style.begins_with("vertical") else HBoxContainer.new()
	_box.add_theme_constant_override("separation", 4)
	add_child(_box)
	if slots.is_empty():
		for i in range(PlayerData.SHORTCUT_COUNT):
			var s := ItemSlot.new()
			s.index = i
			s.drag_kind = "shortcut"
			s.key_label = str(i + 1)
			s.accepts = ["item", "skill", "shortcut"]
			s.focus_mode = Control.FOCUS_NONE
			s.pressed.connect(_on_slot_pressed)
			s.secondary.connect(func(sl: ItemSlot): actions.install_shortcut(sl.index, 0, -1))
			s.dropped.connect(_on_dropped)
			s.long_pressed.connect(_on_slot_long_pressed)
			s.tooltip_text = "Shortcut %d (key %d). Select a skill, potion or weapon and click here (or drag it here); right click to clear." % [i + 1, i + 1]
			slots.append(s)
		# Attack button: a shortcut slot (same background) with the sword in the centre.
		_attack = ItemSlot.new()
		_attack.icon = ATTACK_ICON
		_attack.icon_native = true
		_attack.draggable = false
		_attack.focus_mode = Control.FOCUS_NONE
		_attack.pressed.connect(func(_s): world.make_player_interact_next_to())
		_attack.activated.connect(func(_s): world.make_player_interact_next_to())
		_attack.tooltip_text = "Attack / interact (Space)"
		_attack.long_pressed.connect(func(sl: ItemSlot): _show_sheet(sl, "Attack", "Attack, talk to or pick up what you face (Space).", []))
	var order: Array = []
	order.append(_attack)
	order.append_array(slots)
	if style.ends_with("desc"):
		order.reverse()
	for c in order:
		_box.add_child(c)


## Shows the gamepad buttons on the slots (L+A ...) and the attack button (A),
## next to the slots' keys. Gamepad turns it on while a controller is in use.
func set_pad_labels(on: bool) -> void:
	for i in range(slots.size()):
		slots[i].pad_label = Gamepad.shortcut_label(i) if on else ""
		slots[i].queue_redraw()
	if _attack:
		_attack.pad_label = "A" if on else ""
		_attack.queue_redraw()


## Gamepad Select: the attack button and the slots, in bar order.
func pad_controls() -> Array:
	var out: Array = []
	if _box:
		out.append_array(_box.get_children())
	return out


func bind(w, d: PlayerData, a: ItemActions) -> void:
	world = w
	data = d
	actions = a
	d.shortcuts_changed.connect(refresh)
	d.skills_changed.connect(refresh)
	d.equipment_changed.connect(refresh)   # weapon shortcuts track what's equipped
	refresh()


func set_style(s: String) -> void:
	style = s
	_rebuild_box()
	reset_size()


func refresh() -> void:
	if data == null:
		return
	for i in range(slots.size()):
		var s: ItemSlot = slots[i]
		var sc: Dictionary = data.shortcuts[i]
		var t := int(sc.type)
		var id := int(sc.id)
		if t == 1 and id > 0 and ItemTypes.is_weapon(id):
			# No count; dimmed when there's nothing to equip (not carried and
			# not the weapon already in hand).
			var carried := data.item_total_count(id) > 0
			s.set_item(ItemTypes.icon(id), "")
			s.set_dimmed(not carried and data.weapon_kind() != id)
			s.payload = {"type": t, "id": id}
		elif t == 1 and id > 0:
			var n := data.item_total_count(id)
			s.set_item(ItemTypes.icon(id), str(n))
			s.set_dimmed(n == 0)
			s.payload = {"type": t, "id": id}
		elif t == 2 and id >= 0:
			s.set_item(ItemTypes.skill_icon(id), "")
			s.set_dimmed(data.skill_level_of(id) <= 0)
			s.payload = {"type": t, "id": id}
		else:
			s.clear()
			s.set_dimmed(false)


func _process(_d: float) -> void:
	if actions == null:
		return
	# An item / skill is selected in its window: light the slots up, so a tap
	# on one puts it there (tap-to-assign).
	var hud = world.hud if world else null
	var picking: bool = hud != null and hud.has_method("peek_shortcut_pick") and not hud.peek_shortcut_pick().is_empty()
	for i in range(slots.size()):
		var sc: Dictionary = data.shortcuts[i]
		slots[i].set_cooldown(int(ceil(actions.cooldown_left(int(sc.type), int(sc.id)) / 1000.0)))
		slots[i].set_highlight(picking)


## Touch: long press on a slot shows what's on it, with Clear.
func _on_slot_long_pressed(s: ItemSlot) -> void:
	var sc: Dictionary = data.shortcuts[s.index]
	var t := int(sc.type)
	var id := int(sc.id)
	var title := "Shortcut %d" % (s.index + 1)
	var text := "Empty. Select a skill, potion or weapon in its window, then tap this slot to put it here."
	var acts: Array = []
	if (t == 1 and id > 0) or (t == 2 and id >= 0):
		title = ItemTypes.name_of(id) if t == 1 else str(GameData.get_skill(id).get("name", "Skill"))
		text = "Shortcut %d. Tap it to use." % (s.index + 1)
		var i := s.index
		acts.append(["Clear shortcut", func(): actions.install_shortcut(i, 0, -1)])
	_show_sheet(s, title, text, acts)


func _show_sheet(s: ItemSlot, title: String, text: String, acts: Array) -> void:
	var hud = world.hud if world else null
	if hud and hud.has_method("show_action_sheet"):
		hud.show_action_sheet(title, text, acts, s.get_global_transform_with_canvas() * (s.size / 2.0))


func _on_slot_pressed(s: ItemSlot) -> void:
	press(s.index)


## A shortcut slot was pressed -- clicked, its key (1-6) or the gamepad
## L1 / R1 combo. With a skill selected in the skills window or an item in
## the inventory, the slot gets that skill / item type; otherwise it runs the
## shortcut.
func press(index: int) -> void:
	if index < 0 or index >= slots.size():
		return
	var hud = world.hud if world else null
	if hud and hud.has_method("take_shortcut_pick"):
		var pick: Dictionary = hud.take_shortcut_pick()
		if not pick.is_empty():
			if pick.get("allowed", true):
				actions.install_shortcut(index, int(pick.type), int(pick.id))
			else:
				hud.add_notification("Only potions, food and weapons can go on the shortcut bar.")
			return
	actions.exec_shortcut(index)


func _on_dropped(s: ItemSlot, d: Dictionary) -> void:
	match str(d.drag):
		"item":
			var r = data.get_room(int(d.store), int(d.slot))
			if r != null and int(d.store) == 0 and ItemTypes.is_shortcut_item(int(r.kind)):
				actions.install_shortcut(s.index, 1, int(r.kind))
		"skill":
			actions.install_shortcut(s.index, 2, int(d.slot))
		"shortcut":
			actions.swap_shortcuts(int(d.slot), s.index)
