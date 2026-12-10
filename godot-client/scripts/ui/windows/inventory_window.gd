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

class_name InventoryWindow
extends GameWindow
## Equipment + inventory (inventorydialog/*.js, equipmenthandler.js). The
## same window is reused by the shops in their "modes" (sell, enchant,
## repair, bank, auction) exactly like the JS client.

const EQUIP_BG := [Vector2i(1, 0), Vector2i(1, 1), Vector2i(0, 1), Vector2i(1, 2), Vector2i(2, 2)]
const EQUIP_NAMES := ["Helm", "Chest", "Gloves", "Boots", "Weapon"]
## Inventory grid is as wide as the bank grid; rows = INVENTORY_SIZE / 6.
const INV_COLUMNS := BankWindow.COLUMNS
const MODE_TEXT := {0: "DROP", 1: "SELL", 2: "REPAIR", 3: "ENCHANT", 4: "BANK", 5: "LIST"}

var data: PlayerData
var actions: ItemActions
var equip_slots: Array = []
var inv_slots: Array = []
var sel_type := -1
var sel_slot := -1
var select_time := 0      # ms tick of the last selection (shortcut assignment picks the newest)
var back_window: GameWindow = null   # reopened when this closes (inventoryDialog.backPage)
var _gold: Label
var _gems: Label
var _price: Label
var _action: Button
var _mode_label: Label
var _info: Label


func _init() -> void:
	super._init("EQUIPMENT", Vector2(420, 0))


func build() -> void:
	# Shop mode ("Mode: SELL" etc.): own line, only shown outside normal mode,
	# so it doesn't push the equipment slots off centre.
	_mode_label = UiStyle.label("", 13, Color(1, 0.85, 0.3))
	_mode_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_mode_label.visible = false
	content.add_child(_mode_label)
	# Gold + gems along the top, above the slots.
	var top := HBoxContainer.new()
	top.add_theme_constant_override("separation", 12)
	content.add_child(top)
	var gold_btn := Button.new()
	gold_btn.flat = true
	gold_btn.focus_mode = Control.FOCUS_NONE
	gold_btn.tooltip_text = "In bank mode: click to move gold to the bank"
	gold_btn.pressed.connect(func():
		if actions.mode == ItemActions.Mode.BANK:
			actions.transfer_gold(false))
	_gold = UiStyle.label("Gold: 0", 14, Color(1, 0.85, 0.3))
	gold_btn.add_child(_gold)
	gold_btn.custom_minimum_size = Vector2(130, 24)
	gold_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	top.add_child(gold_btn)
	_gems = UiStyle.label("Gems: 0", 14, Color(0.6, 1, 1))
	_gems.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_gems.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	top.add_child(_gems)
	# Equipment + inventory slots in a scroll box that takes the height left
	# over by the rest of the window (GameWindow.flex_scroll); slots past the
	# bottom scroll into view.
	var scroll := ScrollContainer.new()
	flex_scroll = scroll
	flex_height = 280
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.follow_focus = true
	content.add_child(scroll)
	var slots := VBoxContainer.new()
	slots.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	slots.add_theme_constant_override("separation", 8)
	scroll.add_child(slots)
	# Slots with a small gap (same size/gap as the bank), centred. The
	# equipment row (5 slots) sits centred above the 6-wide inventory grid.
	slots.add_child(_section_label("Equipment"))
	var eh := HBoxContainer.new()
	eh.add_theme_constant_override("separation", BankWindow.SLOT_SEP)
	eh.alignment = BoxContainer.ALIGNMENT_CENTER
	slots.add_child(eh)
	for i in range(PlayerData.EQUIPMENT_SIZE):
		var s := _make_slot(PlayerData.Store.EQUIPMENT, i)
		s.background = UiStyle.slot_background(EQUIP_BG[i].x, EQUIP_BG[i].y)
		s.tooltip_text = EQUIP_NAMES[i]
		s.custom_minimum_size = Vector2(BankWindow.SLOT_SIZE, BankWindow.SLOT_SIZE)
		eh.add_child(s)
		equip_slots.append(s)
	slots.add_child(_section_label("Inventory"))
	var grid := GridContainer.new()
	# 6 across x 5 down (PlayerData.INVENTORY_SIZE = 30).
	grid.columns = INV_COLUMNS
	grid.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	grid.add_theme_constant_override("h_separation", BankWindow.SLOT_SEP)
	grid.add_theme_constant_override("v_separation", BankWindow.SLOT_SEP)
	slots.add_child(grid)
	for i in range(PlayerData.INVENTORY_SIZE):
		var s := _make_slot(PlayerData.Store.INVENTORY, i)
		s.custom_minimum_size = Vector2(BankWindow.SLOT_SIZE, BankWindow.SLOT_SIZE)
		grid.add_child(s)
		inv_slots.append(s)
	_info = UiStyle.label("", 12, Color(0.85, 0.85, 1))
	_info.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_info.custom_minimum_size = Vector2(380, 0)
	content.add_child(_info)
	var bottom := HBoxContainer.new()
	bottom.add_theme_constant_override("separation", 12)
	content.add_child(bottom)
	_price = UiStyle.label("", 14, Color(1, 1, 0.5))
	_price.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_price.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	bottom.add_child(_price)
	_action = UiStyle.button("DROP", _on_action_pressed, 100)
	_action.visible = false
	bottom.add_child(_action)


## Heading shown above the equipment row / inventory grid.
func _section_label(text: String) -> Label:
	var l := UiStyle.label(text, 14, Color(0.85, 0.85, 1))
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	return l


func bind(d: PlayerData, a: ItemActions) -> void:
	data = d
	actions = a
	d.inventory_changed.connect(_refresh_inventory)
	d.equipment_changed.connect(_refresh_equipment)
	d.gold_changed.connect(_refresh_gold)
	a.mode_changed.connect(func(_m): refresh())


func _make_slot(t: int, i: int) -> ItemSlot:
	var s := ItemSlot.new()
	s.store_type = t
	s.index = i
	s.accepts = ["item"]
	s.pressed.connect(_on_slot_pressed)
	s.activated.connect(_on_slot_activated)
	s.secondary.connect(_on_slot_activated)
	s.dropped.connect(_on_slot_dropped)
	s.drag_released_outside.connect(_on_drag_outside)
	s.long_pressed.connect(_on_slot_long_pressed)
	return s


## Touch: long press shows the item with what can be done to it (right click
## and dragging out of the window are awkward on a touch screen).
func _on_slot_long_pressed(s: ItemSlot) -> void:
	var t := s.store_type
	var i := s.index
	var r = data.get_room(t, i)
	if r == null or hud == null:
		return
	var kind := int(r.kind)
	var acts: Array = []
	if actions.mode == ItemActions.Mode.NORMAL:
		if t == PlayerData.Store.EQUIPMENT:
			acts.append(["Unequip", func(): actions.activate_item(t, i)])
		elif ItemTypes.is_equippable(kind):
			acts.append(["Equip", func(): actions.activate_item(t, i)])
		elif ItemTypes.is_consumable(kind):
			acts.append(["Use", func(): actions.activate_item(t, i)])
		if t == PlayerData.Store.INVENTORY and ItemTypes.is_shortcut_item(kind):
			acts.append(["Add to shortcut", func(): _select(t, i)])
		if t == PlayerData.Store.INVENTORY:
			acts.append(["Drop", func(): actions.drop_item(t, i)])
	elif actions.selectable_in_mode(r):
		acts.append([str(MODE_TEXT.get(actions.mode, "OK")).capitalize(), func(): actions.activate_item(t, i, true)])
	hud.show_action_sheet(ItemTypes.name_of(kind), ItemTypes.info_text(r), acts, s.get_global_transform_with_canvas() * (s.size / 2.0))


func _on_slot_activated(slot: ItemSlot) -> void:
	_deselect()
	actions.activate_item(slot.store_type, slot.index)


func refresh() -> void:
	if data == null:
		return
	_mode_label.text = "" if actions.mode == ItemActions.Mode.NORMAL else "Mode: " + str(MODE_TEXT.get(actions.mode, ""))
	_mode_label.visible = _mode_label.text != ""
	_deselect()
	_refresh_inventory()
	_refresh_equipment()
	_refresh_gold()


func _fill(s: ItemSlot, r) -> void:
	if r == null:
		s.clear()
		s.set_dimmed(false)
		return
	var kind := int(r.kind)
	s.set_item(ItemTypes.icon(kind), ItemTypes.slot_label(r), ItemTypes.durability_percent(r))
	s.tooltip_text = ItemTypes.info_text(r)
	s.payload = r
	s.set_dimmed(actions.mode != ItemActions.Mode.NORMAL and not actions.selectable_in_mode(r))


func _refresh_inventory() -> void:
	for i in range(inv_slots.size()):
		_fill(inv_slots[i], data.inventory[i])
	_update_cooldowns()


func _refresh_equipment() -> void:
	for i in range(equip_slots.size()):
		_fill(equip_slots[i], data.equipment[i])


func _refresh_gold() -> void:
	_gold.text = "Gold: " + ItemTypes.short_number(int(data.gold[0]))
	_gems.text = "Gems: %d" % data.gems


func _process(_d: float) -> void:
	if visible:
		_update_cooldowns()


func _update_cooldowns() -> void:
	var left := int(ceil(actions.item_cooldown_left() / 1000.0)) if actions else 0
	for s in inv_slots:
		var r = s.payload
		s.set_cooldown(left if (r != null and ItemTypes.is_consumable(int(r.kind))) else 0)


# ------------------------------------------------------------ selection

func _slot_ctrl(t: int, i: int) -> ItemSlot:
	if i < 0:
		return null
	if t == PlayerData.Store.EQUIPMENT:
		return equip_slots[i] if i < equip_slots.size() else null
	return inv_slots[i] if i < inv_slots.size() else null


## Gamepad B (gamepadbuttonscancel.js): deselect the item before closing.
func pad_cancel() -> bool:
	if sel_slot >= 0:
		_deselect()
		return true
	return false


func _deselect() -> void:
	var s := _slot_ctrl(sel_type, sel_slot)
	if s:
		s.set_selected(false)
	sel_type = -1
	sel_slot = -1
	if _action:
		_action.visible = false
		_price.text = ""
		_info.text = ""


func _select(t: int, i: int) -> void:
	_deselect()
	sel_type = t
	sel_slot = i
	select_time = Time.get_ticks_msec()
	var s := _slot_ctrl(t, i)
	s.set_selected(true)
	var r = data.get_room(t, i)
	_info.text = ItemTypes.info_text(r) if r != null else ""
	if r != null and actions.mode == ItemActions.Mode.NORMAL and t == PlayerData.Store.INVENTORY and ItemTypes.is_shortcut_item(int(r.kind)):
		_info.text += "\n%s a lit shortcut slot to put it there." % ("Tap" if UiStyle.is_mobile() else "Click")
	var price := actions.mode_price(t, i)
	_price.text = ("Price: %d" % price) if price >= 0 else ""
	_action.text = str(MODE_TEXT.get(actions.mode, "DROP"))
	_action.visible = not (actions.mode == ItemActions.Mode.NORMAL and t == PlayerData.Store.EQUIPMENT)


## The selected inventory item, for "click an item, then a shortcut slot".
## Returns {type: 1, id: kind, allowed} ({} with nothing selected); allowed
## is true for consumables and weapons (ItemTypes.is_shortcut_item).
func shortcut_pick() -> Dictionary:
	if not visible or actions.mode != ItemActions.Mode.NORMAL or sel_type != PlayerData.Store.INVENTORY or sel_slot < 0:
		return {}
	var r = data.get_room(sel_type, sel_slot)
	if r == null:
		return {}
	return {"type": 1, "id": int(r.kind), "allowed": ItemTypes.is_shortcut_item(int(r.kind))}


func clear_shortcut_pick() -> void:
	_deselect()


## InventoryDialog click logic: first click selects, clicking the selected
## item again activates it, clicking another slot moves/swaps.
func _on_slot_pressed(s: ItemSlot) -> void:
	var r = data.get_room(s.store_type, s.index)
	if sel_slot < 0:
		if r != null and actions.selectable_in_mode(r):
			_select(s.store_type, s.index)
		return
	if s.store_type == sel_type and s.index == sel_slot:
		var t := sel_type
		var i := sel_slot
		_deselect()
		actions.activate_item(t, i)
		return
	var st := sel_type
	var ss := sel_slot
	_deselect()
	if actions.mode != ItemActions.Mode.NORMAL:
		if r != null and actions.selectable_in_mode(r):
			_select(s.store_type, s.index)
		return
	_move(st, ss, s.store_type, s.index)


func _move(src_t: int, src_i: int, dst_t: int, dst_i: int) -> void:
	var r = data.get_room(src_t, src_i)
	if r == null:
		return
	if dst_t == PlayerData.Store.EQUIPMENT:
		if src_t != PlayerData.Store.EQUIPMENT and ItemTypes.is_equippable(int(r.kind)):
			actions.use_item(src_t, src_i)
		return
	if src_t == PlayerData.Store.EQUIPMENT:
		actions.client().send_item_slot([1, 2, src_i, 0, dst_t, dst_i])
		return
	actions.move_item(src_t, src_i, dst_t, dst_i)


func _on_slot_dropped(s: ItemSlot, d: Dictionary) -> void:
	_deselect()
	_move(int(d.store), int(d.slot), s.store_type, s.index)


func _on_drag_outside(s: ItemSlot) -> void:
	# Dropping an item on the game world drops it on the ground.
	if actions.mode != ItemActions.Mode.NORMAL or s.store_type != PlayerData.Store.INVENTORY:
		return
	if hud and hud.is_pointer_over_ui():
		return
	actions.drop_item(s.store_type, s.index)


func _on_action_pressed() -> void:
	if sel_slot < 0:
		return
	var t := sel_type
	var i := sel_slot
	_deselect()
	actions.activate_item(t, i, true)


func close() -> void:
	var was_visible := visible
	super.close()
	if not was_visible:
		return
	if actions and actions.mode != ItemActions.Mode.NORMAL:
		actions.set_mode(ItemActions.Mode.NORMAL)
	if back_window:
		var b := back_window
		back_window = null
		b.open()


## Opens the inventory in a shop mode (store/bank/auction "SELL"/"STORE" buttons).
func open_mode(m: int, back: GameWindow = null) -> void:
	actions.set_mode(m)
	back_window = back
	open()
