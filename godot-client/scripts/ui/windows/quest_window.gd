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

class_name QuestWindow
extends GameWindow
## Quest log (questhandler.js): QUESTS -- active quests with an icon, summary
## and progress -- and DAILY -- today's daily tasks (gameserver
## world/dailytasks.js) with their progress, reward and when they reset.

var data: PlayerData
var _list: VBoxContainer
var _tab := "quests"
var _tab_quests: Button
var _tab_daily: Button
var _reset_timer: Timer   # keeps "New tasks in ..." current on the Daily tab


func _init() -> void:
	super._init("QUESTS", Vector2(420, 0))


func build() -> void:
	var tabs := HBoxContainer.new()
	tabs.add_theme_constant_override("separation", 8)
	content.add_child(tabs)
	_tab_quests = _tab_button("QUESTS", "quests")
	tabs.add_child(_tab_quests)
	_tab_daily = _tab_button(GameData.tr_lang("DAILY_TASKS").to_upper() if GameData.tr_lang("DAILY_TASKS") != "DAILY_TASKS" else "DAILY", "daily")
	tabs.add_child(_tab_daily)
	_reset_timer = Timer.new()
	_reset_timer.wait_time = 30.0
	_reset_timer.timeout.connect(func():
		if visible and _tab == "daily":
			refresh())
	add_child(_reset_timer)
	var scroll := ScrollContainer.new()
	flex_scroll = scroll
	flex_height = 280
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	content.add_child(scroll)
	_list = VBoxContainer.new()
	_list.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(_list)


func bind(d: PlayerData) -> void:
	data = d
	d.quests_changed.connect(func():
		if visible and _tab == "quests":
			refresh())
	d.daily_changed.connect(func():
		if visible and _tab == "daily":
			refresh())


func _tab_button(text: String, tab: String) -> Button:
	var b := Button.new()
	b.text = text
	b.toggle_mode = true
	b.button_pressed = tab == _tab
	b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	b.pressed.connect(func(): show_tab(tab))
	return b


func show_tab(tab: String) -> void:
	_tab = "daily" if tab == "daily" else "quests"
	_tab_quests.button_pressed = _tab == "quests"
	_tab_daily.button_pressed = _tab == "daily"
	if _tab == "daily":
		_request_daily()
		_reset_timer.start()
	else:
		_reset_timer.stop()
	refresh()


## Asks the game server for a fresh copy (CW_REQUEST 5 -> WC_DAILY_TASKS).
func _request_daily() -> void:
	if world and world.client:
		world.client.send([Types.Messages.CW_REQUEST, 5])


func refresh() -> void:
	for c in _list.get_children():
		c.queue_free()
	if _tab == "daily":
		_refresh_daily()
		return
	var n := 0
	for q in data.quests.values():
		if q.status == Quest.Status.COMPLETE:
			continue
		n += 1
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 8)
		var icon := TextureRect.new()
		icon.custom_minimum_size = Vector2(40, 40)
		icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		icon.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		icon.texture = _icon(q)
		row.add_child(icon)
		var l := UiStyle.label(q.summary if q.summary != "" else "Quest %d" % q.id, 14)
		l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		row.add_child(l)
		row.add_child(UiStyle.label(q.progress_text(), 14, Color(0.6, 1, 0.6)))
		_list.add_child(row)
	if n == 0:
		_list.add_child(UiStyle.label("No active quests. Talk to the NPCs!", 14, Color(1, 1, 1, 0.7)))


func _refresh_daily() -> void:
	if _reset_timer and _reset_timer.is_stopped():
		_reset_timer.start()   # the window opened on the Daily tab
	if data == null or not data.daily_loaded:
		_list.add_child(UiStyle.label("Loading...", 14, Color(1, 1, 1, 0.7)))
		return
	for t in data.daily_tasks:
		var done: bool = t.progress >= t.target
		var box := VBoxContainer.new()
		box.add_theme_constant_override("separation", 2)
		var top := HBoxContainer.new()
		top.add_theme_constant_override("separation", 8)
		var l := UiStyle.label(PlayerData.daily_task_text(t), 14)
		l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		top.add_child(l)
		var gold := Color(1, 0.85, 0.3)
		top.add_child(UiStyle.label("Done" if done else "%d / %d" % [t.progress, t.target], 14,
			gold if done else Color(0.6, 1, 0.6)))
		box.add_child(top)
		var bar := ProgressBar.new()
		bar.show_percentage = false
		bar.custom_minimum_size = Vector2(0, 6)
		bar.max_value = maxi(1, int(t.target))
		bar.value = mini(int(t.progress), int(t.target))
		box.add_child(bar)
		box.add_child(UiStyle.label(GameData.tr_lang("DAILY_TASK_REWARD", [t.xp, t.gold]), 12, Color(1, 1, 1, 0.75)))
		_list.add_child(box)
		_list.add_child(HSeparator.new())
	var left := maxi(0, int(round((data.daily_reset_at - Time.get_ticks_msec()) / 60000.0)))
	var when := "%dh %dm" % [left / 60, left % 60] if left >= 60 else "%dm" % left
	_list.add_child(UiStyle.label(GameData.tr_lang("DAILY_TASKS_RESET", [when]), 12, Color(1, 1, 1, 0.75)))
	# Past the reset: ask for the new day's tasks.
	if data.daily_reset_at <= Time.get_ticks_msec():
		_request_daily()


func _icon(q: Quest) -> Texture2D:
	match q.type:
		Quest.QuestType.GETITEMKIND:
			if q.object2 != null:
				return ItemTypes.icon(1000 + int(q.object2.kind))
		Quest.QuestType.KILLMOBKIND:
			if q.object != null:
				return UiStyle.sprite_frame(str(GameData.get_mob(int(q.object.kind)).get("spriteName", "")))
		Quest.QuestType.USENODE:
			if q.object != null:
				return UiStyle.sprite_frame("nodeset%d" % int(q.object.kind), "node%d" % q.data1)
	return null
