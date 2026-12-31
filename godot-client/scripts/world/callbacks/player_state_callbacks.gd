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

class_name PlayerStateCallbacks
extends WorldModule
## The player's own data: everything at login, then stats and levels. Port of
## client/js/clientcallback/clientcallbacksplayerstate.js.


func on_player(pkt: Array) -> void:
	var d := pkt.duplicate()
	d.pop_front()
	d.pop_front()
	var p := player
	p.id = Types.to_int(d.pop_front())
	p.ename = str(d.pop_front())
	p.map_index = Types.to_int(d.pop_front())
	p.orientation = Types.Orientation.DOWN
	var px := Types.to_int(d.pop_front())
	var py := Types.to_int(d.pop_front())
	p.set_pos_spawn(px, py)
	for bar in Types.BARS:
		p.set_bar_max(bar, Types.to_int(d.pop_front()))
	var xp := {}
	for k in ["base", "attack", "defense", "move", "sword", "bow", "hammer", "axe", "logging", "mining"]:
		xp[k] = Types.to_int(d.pop_front())
	p.stats["exp"] = xp
	p.level = Types.get_level(xp.base)
	p.colors = [Types.to_int(d.pop_front()), Types.to_int(d.pop_front())]
	p.gold = [Types.to_int(d.pop_front()), Types.to_int(d.pop_front())]
	p.gems = Types.to_int(d.pop_front())
	data.set_gold(p.gold[0], p.gold[1], p.gems)
	p.set_move_rate(500)
	for k in ["attack", "defense", "health", "luck", "free"]:
		p.stats[k] = Types.to_int(d.pop_front())
	# equipment
	var count := Types.to_int(d.pop_front())
	data.read_rooms(PlayerData.Store.EQUIPMENT, d, count, true)
	update_weapon()
	var aid := Types.to_int(d.pop_front())
	var wid := Types.to_int(d.pop_front())
	p.set_sprite_by_index(0, aid)
	p.set_sprite_by_index(1, wid)
	# inventory + bank
	count = Types.to_int(d.pop_front())
	data.read_rooms(PlayerData.Store.INVENTORY, d, count, true)
	p.set_range()
	count = Types.to_int(d.pop_front())
	data.read_rooms(PlayerData.Store.BANK, d, count, true)
	# quests (14 fields each: 13 quest fields + the server-resolved quest
	# text as URI-encoded JSON, decoded in Quest.set_text())
	count = Types.to_int(d.pop_front())
	data.quests.clear()
	world.quest_return.clear()
	world.story = null
	for i in range(count):
		var q: Array = []
		for j in range(14):
			q.append(d.pop_front())
		data.set_quest(q)
	# achievements (7 fields each)
	count = Types.to_int(d.pop_front())
	data.achievements.clear()
	for i in range(count):
		var a: Array = []
		for j in range(7):
			a.append(d.pop_front())
		data.achievements.append(Quest.achievement_from(a))
	data.achievements_changed.emit()
	# skills (one exp per skill)
	count = Types.to_int(d.pop_front())
	data.skill_exps.clear()
	for i in range(count):
		data.skill_exps.append(Types.to_int(d.pop_front()))
	data.skills_changed.emit()
	# shortcuts (slot, type, id)
	count = Types.to_int(d.pop_front())
	for i in range(count):
		var slot := Types.to_int(d.pop_front())
		var t := Types.to_int(d.pop_front())
		var id := Types.to_int(d.pop_front())
		data.set_shortcut(slot, t, id)
	world.player_callbacks.on_player_load()


func update_weapon() -> void:
	player.weapon_kind = data.weapon_kind()
	player.set_range()


func on_stat(d: Array) -> void:
	var stat_type := str(d[0])
	var value := Types.to_int(d[1])
	var change := Types.to_int(d[2])
	var parts := stat_type.split(".")
	if parts.size() == 2:
		if not player.stats.has(parts[0]) or not (player.stats[parts[0]] is Dictionary):
			player.stats[parts[0]] = {}
		player.stats[parts[0]][parts[1]] = value
	else:
		player.stats[stat_type] = value
	if stat_type == "exp.base":
		player.level = Types.get_level(value)
		if change > 0:
			world.texts.add_info("+%d exp" % change, player.x, player.y, "experience", 3000)
		if hud:
			hud.update_bars(player)


func on_stat_info(d: Array) -> void:
	var keys := ["attack", "defense", "health", "luck", "free"]
	for bar in Types.BARS:
		keys.append_array([bar, bar + "Max"])
	for i in range(mini(keys.size(), d.size())):
		player.stats[keys[i]] = Types.to_int(d[i])
	data.stats_changed.emit()
	if hud:
		hud.update_bars(player)


func on_level_up(d: Array) -> void:
	var t := str(d[0])
	var lvl := Types.to_int(d[1])
	if t == "base":
		# lang.json LEVELUP_STRONGER, same as the web client.
		var msg := GameData.tr_lang("LEVELUP_STRONGER")
		if msg == "LEVELUP_STRONGER":   # cached shared data older than this key
			msg = "You reached level {0} and have grown stronger!"
		world.texts.level_alarm(Types.format(msg, [lvl]))
		# Always shown: WC_STAT exp.base usually sets player.level first.
		world.texts.level_info("Level %d" % lvl, "levelUp", 5000)
		if player.level != lvl:
			player.level = lvl
			if hud:
				hud.update_bars(player)
	else:
		world.texts.level_info("%s Level %d" % [t.capitalize(), lvl], "minorLevelUp", 3500)
		world.texts.level_alarm("%s level %d" % [t.capitalize(), lvl])
		if player.stats.exp is Dictionary and d.size() > 2:
			player.stats.exp[t] = Types.to_int(d[2])


func on_item_level_up(d: Array) -> void:
	var t := Types.to_int(d[0])
	var lvl := Types.to_int(d[1])
	# d[0] is the equipment slot the item sits in.
	var r = data.equipment[t] if t >= 0 and t < data.equipment.size() else null
	var item_name := ItemTypes.name_of(int(r.kind)) if r != null else ("Weapon" if t == PlayerData.WEAPON_SLOT else "Armor")
	world.texts.level_info("%s +%d" % [item_name, lvl], "minorLevelUp", 3500)
	world.texts.level_alarm("%s is now +%d" % [item_name, lvl])


## WC_PLAYERINFO (stat dialog): exp values.
func on_player_info(d: Array) -> void:
	var keys := ["base", "attack", "defense", "sword", "bow", "hammer", "axe", "logging", "mining"]
	if not (player.stats.get("exp") is Dictionary):
		player.stats["exp"] = {}
	for i in range(mini(keys.size(), d.size())):
		player.stats.exp[keys[i]] = Types.to_int(d[i])
	data.player_info_changed.emit()
