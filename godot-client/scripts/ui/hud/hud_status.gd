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

class_name HudStatus
extends HudPart
## The player's and the target's bars, the texts over the world (announcements,
## "Loading...", FPS / coordinates) and the key hints.

const PIXEL := preload("res://assets/fonts/graphicpixel-webfont.ttf")
## Base font size of the entity names in the HUD: the player's name in the
## player panel and the target's name in the target frame (scaled by the Font
## size and UI scale settings like all HUD text). Names above the entities in
## the world: overlay.gd NAME_SIZE.
const HUD_NAME_SIZE := 12
var _name_label: Label
var _hp_bar: SmoothBar
var _ep_bar: ProgressBar
var _xp_bar: ProgressBar
var _hp_text: Label
var _ep_text: Label
var _gold_label: Label
var _target_panel: PanelContainer
var _player_panel: PanelContainer
var _help: Label   # key hints, top right (desktop only)
var _target_name: Label
var _target_bar: SmoothBar
var _announce: Label
var _loading: Label
var _debug: Label
var _debug_on := false  # FPS / coordinates: off until /debug on (or F3)
const ANNOUNCE_PX := 20.0   # page / logical pixels (size_announcement)
const ANNOUNCE_MAX := 18
var _announcements: Array = []
var _announce_until := 0
var _target = null

const PLAYER_PANEL_POS := Vector2(10, 10)
const PANEL_GAP := 6.0

## Entity types that never show the target frame (name + health bar) when
## targeted: resource nodes and NPCs.
const NO_TARGET_FRAME_TYPES := [Types.EntityType.NODE, Types.EntityType.NPCSTATIC, Types.EntityType.NPCMOVE]


func _bar(color: Color, height := 14, smooth := false) -> ProgressBar:
	var b: ProgressBar = SmoothBar.new() if smooth else ProgressBar.new()
	b.custom_minimum_size = Vector2(200, height)
	b.show_percentage = false
	var bg := StyleBoxFlat.new()
	bg.bg_color = Color(0, 0, 0, 0.7)
	bg.set_corner_radius_all(3)
	var fg := StyleBoxFlat.new()
	fg.bg_color = color
	fg.set_corner_radius_all(3)
	b.add_theme_stylebox_override("background", bg)
	b.add_theme_stylebox_override("fill", fg)
	return b


func build_player_panel(root: Control) -> void:
	var p := PanelContainer.new()
	p.add_theme_stylebox_override("panel", Hud.panel_style())
	hud.styled_panels.append(p)
	_player_panel = p
	p.position = Vector2(10, 10)
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(p)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 3)
	p.add_child(v)
	_name_label = hud.make_label("", HUD_NAME_SIZE, Hud.KOMIKA, Color(1, 1, 0))
	v.add_child(_name_label)
	var hp_row := Control.new()
	hp_row.custom_minimum_size = Vector2(220, 16)
	_hp_bar = _bar(Color(0.8, 0.1, 0.1), 16, true)
	_hp_bar.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	hp_row.add_child(_hp_bar)
	_hp_text = hud.make_label("", 11)
	_hp_text.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_hp_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_hp_text.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	hp_row.add_child(_hp_text)
	v.add_child(hp_row)
	var ep_row := Control.new()
	ep_row.custom_minimum_size = Vector2(220, 12)
	_ep_bar = _bar(Color(0.15, 0.45, 0.95), 12)
	_ep_bar.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	ep_row.add_child(_ep_bar)
	_ep_text = hud.make_label("", 10)
	_ep_text.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_ep_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_ep_text.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	ep_row.add_child(_ep_text)
	v.add_child(ep_row)
	_xp_bar = _bar(Color(0.2, 0.9, 0.9), 6)
	_xp_bar.custom_minimum_size = Vector2(220, 6)
	v.add_child(_xp_bar)
	_gold_label = hud.make_label("", 12, null, Color(1, 0.85, 0.3))
	v.add_child(_gold_label)


func build_target_panel(root: Control) -> void:
	_target_panel = PanelContainer.new()
	_target_panel.add_theme_stylebox_override("panel", Hud.panel_style())
	_target_panel.set_anchors_preset(Control.PRESET_CENTER_TOP)
	_target_panel.position = Vector2(-120, 30)
	_target_panel.custom_minimum_size = Vector2(240, 0)
	_target_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_target_panel.visible = false
	root.add_child(_target_panel)
	_target_panel.resized.connect(_layout_target_panel)
	_target_panel.minimum_size_changed.connect(_layout_target_panel)
	var v := VBoxContainer.new()
	_target_panel.add_child(v)
	_target_name = hud.make_label("", HUD_NAME_SIZE, Hud.KOMIKA)
	_target_name.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	v.add_child(_target_name)
	_target_bar = _bar(Color(0.85, 0.15, 0.15), 16, true)   # same height as the player HP bar
	v.add_child(_target_bar)
	_player_panel.resized.connect(layout)   # also places the target frame
	_player_panel.minimum_size_changed.connect(layout)


## Top edge of the status panels: the same as the player panel's usual spot,
## or just below the key hints (help text) when they are showing. In HUD units.
func _status_panels_top() -> float:
	var text := _help_text_rect()
	if text.has_area():
		return maxf(PLAYER_PANEL_POS.y, text.end.y + PANEL_GAP)
	return PLAYER_PANEL_POS.y


## Player status panel in the top-left corner, below the key hints when they
## are showing. Then the target frame is placed again, as it depends on the
## player panel. In HUD units.
func layout() -> void:
	if _player_panel == null:
		return
	_player_panel.reset_size()   # shrink to its content
	_player_panel.position = Vector2(PLAYER_PANEL_POS.x, _status_panels_top())
	_layout_target_panel()


## Area the key hints' text really covers (the label itself is much wider than
## its right-aligned text). Empty when there are no key hints. In HUD units.
func _help_text_rect() -> Rect2:
	if _help == null or not is_instance_valid(_help) or not _help.visible:
		return Rect2()
	var r := _help.get_rect()
	var font := _help.get_theme_font("font")
	var text_w := font.get_string_size(_help.text, HORIZONTAL_ALIGNMENT_LEFT, -1, _help.get_theme_font_size("font_size")).x
	var bottom := maxf(r.end.y, r.position.y + _help.get_combined_minimum_size().y)
	return Rect2(r.end.x - text_w, r.position.y, text_w, bottom - r.position.y)


## Target frame at the top middle, level with the player status panel (so
## also below the key hints when they are showing). If it would cover the
## player panel (narrow screen, big UI scale or font), it goes just below the
## player panel instead. Always sized to its content, so there is no empty
## space under the health bar. In HUD units.
func _layout_target_panel() -> void:
	if _target_panel == null or _player_panel == null:
		return
	var sz := _target_panel.get_combined_minimum_size()
	var parent_w := _target_panel.get_parent_area_size().x
	var want := Rect2(Vector2((parent_w - sz.x) / 2.0, _status_panels_top()), sz)
	var player := _player_panel.get_rect()
	if want.intersects(player):
		want.position = Vector2(player.position.x, player.end.y + PANEL_GAP)
	_target_panel.offset_left = want.position.x - _target_panel.anchor_left * parent_w
	_target_panel.offset_right = _target_panel.offset_left + sz.x
	_target_panel.offset_top = want.position.y
	_target_panel.offset_bottom = want.position.y + sz.y


func build_center_texts(root: Control) -> void:
	_announce = hud.make_label("", ANNOUNCE_MAX, Hud.KOMIKA, Color(1, 1, 0))   # see size_announcement
	_announce.set_anchors_preset(Control.PRESET_TOP_WIDE)
	_announce.position.y = 120
	_announce.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	root.add_child(_announce)
	_loading = hud.make_label("", 24, Hud.KOMIKA)
	_loading.set_anchors_preset(Control.PRESET_CENTER)
	_loading.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_loading.grow_horizontal = Control.GROW_DIRECTION_BOTH
	root.add_child(_loading)
	_debug = hud.make_label("", 14, PIXEL)
	_debug.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	_debug.offset_left = -300
	_debug.offset_right = -10
	_debug.offset_top = 30
	_debug.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	root.add_child(_debug)
	# Mobile: no keyboard, so no key hints; FPS / coordinates take the top-right corner.
	if UiStyle.is_mobile():
		_debug.offset_top = 8
		return
	var help := hud.make_label("Space: attack/talk   T/Y: target   1-6: shortcuts   I: items   C: player   K: skills   Q: quests   Enter: chat   Esc: settings", 11, null, Color(1, 1, 1, 0.6))
	help.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	help.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	help.offset_left = -900
	help.offset_right = -10
	help.offset_top = 8
	help.offset_bottom = 26
	root.add_child(help)
	_help = help
	help.resized.connect(layout)
	help.minimum_size_changed.connect(layout)
	layout.call_deferred()


func on_player_loaded(p) -> void:
	update_bars(p)


func update_bars(p) -> void:
	if p == null:
		return
	_name_label.text = "%s  Lv %d" % [p.ename, p.level]
	var hp_max: int = maxi(1, int(p.stats.get("hpMax", 1)))
	var ep_max: int = maxi(1, int(p.stats.get("epMax", 1)))
	_hp_bar.set_smooth(int(p.stats.get("hp", 0)), hp_max)
	_hp_text.text = "%d / %d" % [int(p.stats.get("hp", 0)), hp_max]
	_ep_bar.max_value = ep_max
	_ep_bar.value = int(p.stats.get("ep", 0))
	_ep_text.text = "%d / %d" % [int(p.stats.get("ep", 0)), ep_max]
	var xp := 0
	if p.stats.get("exp") is Dictionary:
		xp = int(p.stats.exp.get("base", 0))
	var r := Types.exp_range_for_level(p.level)
	_xp_bar.max_value = maxi(1, r.y - r.x)
	# The last level has no next one: a full bar.
	_xp_bar.value = clampi(xp - r.x, 0, r.y - r.x) if r.y > r.x else _xp_bar.max_value
	_gold_label.text = "Gold: %d    Gems: %d" % [int(p.gold[0]), int(p.gems)]


func set_target(e) -> void:
	var changed: bool = e != _target
	_target = e
	if e == null or not is_instance_valid(e) or e.type in NO_TARGET_FRAME_TYPES:
		_target_panel.visible = false
		return
	_target_panel.visible = true
	var title: String = e.ename
	if e is Mob:
		title = "%s  (Lv %d)" % [str(e.data.get("name", e.ename)), e.level]
	elif e is ItemEntity:
		title = e.display_name()
	_target_name.text = title
	_layout_target_panel.call_deferred()
	var has_hp: bool = e.stats.has("hpMax") and int(e.stats.hpMax) > 0
	_target_bar.visible = has_hp
	if has_hp:
		# A different entity snaps; the same one slides.
		_target_bar.set_smooth(int(e.stats.hp), int(e.stats.hpMax), changed)


func update_debug(w) -> void:
	if _target != null and not is_instance_valid(_target):
		set_target(null)
	elif _target != null and _target_bar.visible:
		_target_bar.set_smooth(int(_target.stats.get("hp", 0)), maxi(1, int(_target.stats.get("hpMax", 1))))
	var now := Time.get_ticks_msec()
	if _announce_until > 0 and now > _announce_until:
		_announce_until = 0
		_announce.text = ""
	if _announce_until == 0 and not _announcements.is_empty():
		var a: Array = _announcements.pop_front()
		_announce.text = a[0]
		_announce_until = now + int(a[1])
	if not _debug_on or w == null or w.player == null:
		_debug.text = ""
		return
	# on a section of a split map, show the position in the full map (the section's world_x/world_y offset)
	var ox := 0
	var oy := 0
	if w.current_map != null:
		ox = w.current_map.world_x
		oy = w.current_map.world_y
	_debug.text = "FPS: %d\ngx:%d,gy:%d" % [Engine.get_frames_per_second(), w.player.gx + ox, w.player.gy + oy]


func toggle_debug() -> void:
	_debug_on = not _debug_on


func set_debug(on: bool) -> void:
	_debug_on = on


func is_debug_on() -> bool:
	return _debug_on


func announce(text: String, duration_ms: int) -> void:
	_announcements.append([text, duration_ms])


func set_loading(on: bool, text := "Loading...") -> void:
	_loading.text = text if on else ""


## Announcement text: ANNOUNCE_PX on screen with the default UI scale and Font
## size, whatever the screen size (the rest of the HUD grows with the screen);
## both settings still change it. Never larger than ANNOUNCE_MAX HUD units,
## which is less than that on phones.
func size_announcement() -> void:
	if _announce == null:
		return
	var px := ANNOUNCE_PX * UiStyle.device_pixel_ratio()
	var base := mini(ANNOUNCE_MAX, roundi(px / (UiStyle.default_font_scale() * UiStyle.default_ui_scale())))
	_announce.set_meta("base_font_size", base)
	_announce.add_theme_font_size_override("font_size", UiStyle.hud_fs(base))
