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

class_name HudAlarms
extends HudPart
## The alarm box: quest, achievement and level-up alerts and tips, one at a time and
## never together with an NPC dialogue. See alarm().

# Alarm box (quest / achievement alerts): same size and place as the NPC
# dialogue box, one at a time, never together with a dialogue.
const ALARM_GAP_MS := 500      # wait before each alert
const ALARM_DELAY_MS := 1000   # the same after a dialogue closes
const ALARM_SHOW_MS := 4000    # how long an alert stays up
const ALARM_BUSY_MS := 2500    # the same for news with more news waiting
const ALARM_STALE_MS := 10000  # news that has waited this long is old
const ALARM_FADE_MS := 400     # fade-out at the end
var _alarm: PanelContainer
var _alarm_icon: TextureRect
var _alarm_title: Label
var _alarm_text: Label
# News first: [title, text, kind, ms (left to show), icon, tag, total ms, queued at]
var _alarm_queue: Array = []
var _alarm_current: Array = []
var _alarm_until := 0          # >0 while an alert is showing
var _alarm_ready_at := 0       # earliest time the next alert may show
var _alarm_blocked_at := 0     # last time alerts were held back (_alarm_blocked)


func build(root: Control) -> void:
	# Same look, width and spot as the NPC dialogue box (hud.dialogue.build).
	_alarm = PanelContainer.new()
	_alarm.add_theme_stylebox_override("panel", Hud.panel_style(0.85))
	_alarm.anchor_left = 0.5
	_alarm.anchor_right = 0.5
	_alarm.anchor_top = 1.0
	_alarm.anchor_bottom = 1.0
	_alarm.grow_horizontal = Control.GROW_DIRECTION_BOTH
	_alarm.grow_vertical = Control.GROW_DIRECTION_BEGIN
	_alarm.offset_left = -270
	_alarm.offset_right = 270
	_alarm.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_alarm.visible = false
	root.add_child(_alarm)
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 12)
	h.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_alarm.add_child(h)
	var frame := PanelContainer.new()
	var fsb := StyleBoxFlat.new()
	fsb.bg_color = Color(0, 0, 0, 0.35)
	fsb.border_color = Color(1, 0.85, 0.3)
	fsb.set_border_width_all(2)
	frame.add_theme_stylebox_override("panel", fsb)
	frame.custom_minimum_size = Vector2(72, 72)
	frame.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	frame.mouse_filter = Control.MOUSE_FILTER_IGNORE
	h.add_child(frame)
	_alarm_icon = TextureRect.new()
	_alarm_icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_alarm_icon.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	_alarm_icon.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	_alarm_icon.custom_minimum_size = Vector2(68, 68)
	_alarm_icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	frame.add_child(_alarm_icon)
	var v := VBoxContainer.new()
	v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	h.add_child(v)
	_alarm_title = hud.make_label("", 16, Hud.KOMIKA, Color(1, 0.85, 0.3))
	v.add_child(_alarm_title)
	_alarm_text = hud.make_label("", 16)
	_alarm_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_alarm_text.custom_minimum_size = Vector2(420, 0)
	v.add_child(_alarm_text)


## Queue an alert for the alarm box. The first line of `text` is the title
## ("Quest Found", "Achievement Completed"...), the rest the message.
## `kind` picks the icon ("quest", "achievement", "levelup" = the menu
## bar's player icon); `ms` 0 = ALARM_SHOW_MS. `icon`, when given, replaces the
## icon picked by `kind` (e.g. a skill's icon). `tag` names the alert so
## remove_alarms(tag) can take it away again; one with the same tag and text as
## an alert still waiting or showing isn't added again.
## News (an alert with no tag: a level up, a quest completed...) is shown while
## it is news. It goes before the tagged ones, which stay true until something
## replaces them (tips, where the story goes next). While it waits, the alert
## showing goes early: other news after ALARM_BUSY_MS, a tagged one after half its
## time. News still waiting after ALARM_STALE_MS isn't shown at all (time under a
## dialogue or a map change doesn't count).
## Alerts show one at a time, ALARM_GAP_MS apart, never while an NPC
## dialogue (or a map change) is on screen. Either one takes a showing alert away;
## it comes back for the time it had left, unless it was already up for half its
## time: starting over each time, a tip came back after every NPC talked to.
## Same in the web client (useralarm.js).
func alarm(text: String, ms := 0, kind := "", icon: Texture2D = null, tag := "") -> void:
	var lines := text.split("\n", false, 1)
	var title: String = lines[0] if lines.size() > 1 else ""
	var body: String = lines[1] if lines.size() > 1 else text
	var same := func(a: Array) -> bool: return a.size() > 5 and str(a[5]) == tag and str(a[1]) == body
	if tag != "" and (same.call(_alarm_current) or _alarm_queue.any(same)):
		return
	var total := ms if ms > 0 else ALARM_SHOW_MS
	_queue_alarm([title, body, kind, total, icon, tag, total, Time.get_ticks_msec()])


func _is_news(a: Array) -> bool:
	return str(a[5]) == ""


## Behind the rest of its kind, news before the tagged alerts; `back`: the alert
## that was showing, in front of the rest of its kind.
func _queue_alarm(a: Array, back := false) -> void:
	var at := 0
	if not (back and _is_news(a)):
		while at < _alarm_queue.size() and (_is_news(_alarm_queue[at]) or not (back or _is_news(a))):
			at += 1
	_alarm_queue.insert(at, a)


## Takes away the alerts tagged `tag`: waiting ones, and (unless `waiting_only`) the one showing.
func remove_alarms(tag: String, waiting_only := false) -> void:
	if tag == "":
		return
	_alarm_queue = _alarm_queue.filter(func(a): return a.size() <= 5 or str(a[5]) != tag)
	if not waiting_only and _alarm_until > 0 and _alarm_current.size() > 5 and str(_alarm_current[5]) == tag:
		_hide_alarm()
		_alarm_ready_at = Time.get_ticks_msec() + ALARM_GAP_MS


func is_alarm_showing() -> bool:
	return _alarm != null and _alarm.visible


func _alarm_blocked() -> bool:
	return (hud.dialogue.box != null and hud.dialogue.box.visible) or hud.is_blacked_out()


func _show_alarm(a: Array) -> void:
	_alarm_current = a
	_alarm_title.text = str(a[0])
	_alarm_title.visible = str(a[0]) != ""
	_alarm_text.text = str(a[1])
	var icon: Texture2D = a[4] if a.size() > 4 else null
	if icon == null:
		# Same icons as the menu bar buttons (quests, achievements, player).
		var icon_xy := Vector2i(352, 0)
		match str(a[2]):
			"achievement": icon_xy = Vector2i(448, 0)
			"levelup": icon_xy = Vector2i(128, 0)
		icon = UiStyle.menu_icon(icon_xy.x, icon_xy.y)
	_alarm_icon.texture = icon
	# Same height as the dialogue box, at the same place.
	_alarm.custom_minimum_size.y = hud.dialogue.box.get_combined_minimum_size().y if hud.dialogue.box else 0.0
	var bottom := hud.bottom_clearance()
	_alarm.offset_bottom = -bottom
	_alarm.offset_top = -bottom
	_alarm.modulate.a = 1.0
	_alarm.visible = true
	_alarm_until = Time.get_ticks_msec() + int(a[3])


func _hide_alarm() -> void:
	_alarm.visible = false
	_alarm_until = 0
	_alarm_current = []


func _process(_d: float) -> void:
	if _alarm == null:
		return
	var now := Time.get_ticks_msec()
	var blocked := _alarm_blocked()
	if blocked:
		_alarm_blocked_at = now
	elif not _alarm_queue.is_empty():
		_alarm_queue = _alarm_queue.filter(func(a): return not _is_news(a) or now - maxi(int(a[7]), _alarm_blocked_at) < ALARM_STALE_MS)
	if _alarm_until > 0:
		var left := _alarm_until - now
		if blocked:
			# A dialogue started: show the rest of this alert afterwards, unless
			# there was time to read it (see alarm()).
			if left > int(_alarm_current[6]) / 2.0:
				_alarm_current[3] = left
				_queue_alarm(_alarm_current, true)
			_hide_alarm()
			_alarm_ready_at = 0
			return
		var total := int(_alarm_current[6])
		var enough: float = float(ALARM_BUSY_MS) if _is_news(_alarm_current) else total / 2.0
		if not _alarm_queue.is_empty() and _is_news(_alarm_queue[0]) and total - left >= enough:
			left = mini(left, ALARM_FADE_MS)
			_alarm_until = now + left
		_alarm.modulate.a = clampf(float(left) / ALARM_FADE_MS, 0.0, 1.0)
		if left <= 0:
			_hide_alarm()
			_alarm_ready_at = now + ALARM_GAP_MS
		return
	if _alarm_queue.is_empty():
		if now >= _alarm_ready_at:
			_alarm_ready_at = 0
		return
	if blocked:
		_alarm_ready_at = now + ALARM_DELAY_MS   # count the delay from when it closes
		return
	if _alarm_ready_at == 0:
		_alarm_ready_at = now + ALARM_GAP_MS
	if now >= _alarm_ready_at:
		_show_alarm(_alarm_queue.pop_front())
