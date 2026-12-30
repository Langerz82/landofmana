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

class_name StatsWindow
extends GameWindow
## Character stats (dialog/statdialog.js): levels with progress, stat points
## (+ buttons) and base combat values (PlayerCombat).

var data: PlayerData
var actions: ItemActions
var _levels: GridContainer
var _stats_box: VBoxContainer
var _combat: GridContainer


func _init() -> void:
	super._init("PLAYER", Vector2(400, 0))


func build() -> void:
	# Two columns that fit the 420 max width: levels + combat on the left,
	# stat points on the right.
	var cols := HBoxContainer.new()
	cols.add_theme_constant_override("separation", 12)
	content.add_child(cols)
	var left := VBoxContainer.new()
	cols.add_child(left)
	_levels = GridContainer.new()
	_levels.columns = 3
	_levels.add_theme_constant_override("h_separation", 10)
	left.add_child(_levels)
	left.add_child(HSeparator.new())
	_combat = GridContainer.new()
	_combat.columns = 2
	_combat.add_theme_constant_override("h_separation", 10)
	left.add_child(_combat)
	_stats_box = VBoxContainer.new()
	cols.add_child(_stats_box)


func bind(d: PlayerData, a: ItemActions) -> void:
	data = d
	actions = a
	d.player_info_changed.connect(_refresh_contents)
	d.stats_changed.connect(_refresh_contents)
	d.equipment_changed.connect(_refresh_contents)


func open() -> void:
	super.open()
	actions.client().send([Types.Messages.CW_REQUEST, 2])   # sendPlayerInfo


func refresh() -> void:
	_refresh_contents()


static func _ratio(xp: int, lvl: int, table: Array) -> String:
	if lvl >= table.size():
		return "100%"   # the last level
	if xp == 0 or lvl <= 0:
		return "0%"
	var lo := float(table[lvl - 1])
	var hi := float(table[lvl])
	return "%d%%" % int((xp - lo) / maxf(1, hi - lo) * 100)


func _refresh_contents() -> void:
	if not visible or world == null:
		return
	var p = world.player
	var xp: Dictionary = p.stats.get("exp", {})
	Types._ensure_tables()
	var skill_tab := PlayerData.skill_exp_table()
	var rows_l: Array = []
	rows_l.append(["Name", p.ename, ""])
	var b := int(xp.get("base", 0))
	rows_l.append(["Level", Types.get_level(b), _ratio(b, Types.get_level(b), Types.exp_for_level)])
	var at := int(xp.get("attack", 0))
	rows_l.append(["Attack Level", Types.get_attack_level(at), _ratio(at, Types.get_attack_level(at), Types.attack_exp)])
	var df := int(xp.get("defense", 0))
	rows_l.append(["Defense Level", Types.get_defense_level(df), _ratio(df, Types.get_defense_level(df), Types.defense_exp)])
	for w in ["sword", "bow", "hammer", "axe"]:
		var wx := int(xp.get(w, 0))
		var wl := Types.get_weapon_level(wx)
		rows_l.append(["%s Level" % w.capitalize(), wl, _ratio(wx, wl, Types.weapon_exp)])
	for w in ["logging", "mining"]:
		var sx := int(xp.get(w, 0))
		var sl := PlayerData.skill_level(sx)
		# At the skill level cap there's no next level to progress toward.
		var sr := "100%" if sl >= PlayerData.SKILL_MAX_LEVEL else _ratio(sx, sl, skill_tab)
		rows_l.append(["%s Level" % w.capitalize(), sl, sr])
	_fill_grid(_levels, rows_l)
	for c in _stats_box.get_children():
		_stats_box.remove_child(c)
		c.queue_free()
	var free := int(p.stats.get("free", 0))
	_stats_box.add_child(UiStyle.label("Free Points: %d" % free, 14, Color(0.6, 1, 0.6)))
	var rows := [["Attack", "attack", 1], ["Defense", "defense", 2], ["Health", "health", 3], ["Energy", "energy", 0], ["Luck", "luck", 4]]
	for r in rows:
		var h := HBoxContainer.new()
		var l := UiStyle.label("%s: %d" % [r[0], int(p.stats.get(r[1], 0))], 14)
		l.custom_minimum_size = Vector2(110, 0)
		h.add_child(l)
		if free > 0 and int(r[2]) > 0:
			var stat_type: int = r[2]
			h.add_child(UiStyle.button("+", func(): actions.client().send_add_stat(stat_type, 1)))
		_stats_box.add_child(h)
	var combat := PlayerCombat.new(p, data.equipment)
	var dmg := combat.base_damage()
	var def := combat.base_damage_def()
	_fill_grid(_combat, [["Base Crit", combat.base_crit()], ["Base Crit Def", combat.base_crit_def()],
		["Base Damage", "%d-%d" % dmg], ["Base Damage Def", "%d-%d" % def]], Color(1, 0.9, 0.6))


func _fill_grid(g: GridContainer, rows_in: Array, col := Color.WHITE) -> void:
	for c in g.get_children():
		g.remove_child(c)
		c.queue_free()
	for r in rows_in:
		for i in range(r.size()):
			g.add_child(UiStyle.label(str(r[i]), 14, col if i == 0 else Color(0.85, 0.95, 1)))
