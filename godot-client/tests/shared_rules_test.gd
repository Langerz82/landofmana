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
extends Node
## The rules in shared/js that this client has its own port of: prices, levels, combat
## ratings, reach, collisions, doors... shared/test/rules.json has what shared/js answers in
## many cases (client/test/app/sharedrules.test.js writes it), and the port must answer
## the same. Needs no server.
## Run: godot --headless res://tests/shared_rules_test.tscn

const RULES := "res://../shared/test/rules.json"
const SHOWN := 3   # wrong answers printed for each rule


## A map with nothing on it; `blocked`: everything is.
class FakeMap extends MapData:
	var blocked := false

	func is_colliding(_px: int, _py: int) -> bool:
		return blocked

	func has_clear_shot(_x1: int, _y1: int, _x2: int, _y2: int) -> bool:
		return true


class FakeQueries extends EntityQueries:
	var others: Array = []

	func get_entities_near(_px: int, _py: int, _dist: int) -> Array:
		return others


var ok := true
var world: World
var others: FakeQueries


func _ready() -> void:
	var rules: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(ProjectSettings.globalize_path(RULES)))
	var data: Dictionary = rules.data
	GameData.item_kinds = {}
	GameData.mob_kinds = {}
	GameData.crafts = data.crafts
	GameData._load_items(data.items)
	GameData._load_mobs(data.mobs)
	var map := MapData.new()
	map.map_index = 7
	map._init_from(data.map)
	world = World.new()
	world.queries.free()
	others = FakeQueries.new()
	world.queries = others
	world.add_child(others)
	world.current_map = FakeMap.new()

	compare("constants", [[null, rules.constants]], func(_in): return {
		"G_TILESIZE": Constants.G_TILESIZE, "G_MOVE_DELAY": Constants.G_MOVE_DELAY, "ATTACK_INTERVAL": Constants.ATTACK_MAX,
		"REVIVE_DELAY_MS": Constants.REVIVE_DELAY_MS, "CHEST_KIND": Types.NODE_CHEST_KIND, "MOVE_FPS": Constants.MOVE_FPS,
		"MOVE_SPEED_SCALE": Constants.MOVE_SPEED_SCALE, "MAX_CATCHUP_MS": Constants.MAX_CATCHUP_MS,
		"DIALOGUE_DELAY_DEFAULT": Types.DIALOGUE_DELAY_DEFAULT})
	compare("items", rules.items, _item)
	compare("prices", rules.prices, _prices)
	compare("lists", rules.lists, func(q): return ItemTypes.get_item_list(int(q[0]), int(q[1]), int(q[2])).map(
		func(i): return [i.kind, i.buyPrice, i.craftPrice, i.buyCount]))
	compare("mobs", rules.mobs, _mob)
	compare("levels", rules.levels, func(xp): return [Types.get_level(int(xp)), Types.get_attack_level(int(xp)),
		Types.get_defense_level(int(xp)), Types.get_weapon_level(int(xp)), PlayerData.skill_level(int(xp))])
	compare("skillProgress", rules.skillProgress, func(xp): return PlayerData.skill_progress(int(xp)))
	compare("combat", rules.combat, _combat)
	compare("harvestWeapon", rules.harvestWeapon, _harvest_weapon)
	compare("moveDelays", rules.moveDelays, _move_delay)
	compare("reach", rules.reach, _reach)
	compare("spots", rules.spots, _spot)
	compare("doors", rules.doors, func(id): return _door(map.doors[int(id)]))
	compare("map", rules.map, func(at): return _tile(map, int(at[0]), int(at[1])))
	compare("shots", rules.shots, func(s): return map.has_clear_shot(int(s[0][0]), int(s[0][1]), int(s[1][0]), int(s[1][1])))
	compare("paths", rules.paths, func(way): return _path(map, way[0], way[1]))
	var shown := [null]
	compare("camera", rules.camera, func(at):
		shown[0] = map.get_camera_area(int(at[0]), int(at[1]), shown[0])
		return shown[0].id if shown[0] != null else -1)
	compare("lines", rules.lines, func(raw): return Quest.normalize_lines(raw))
	compare("shortNumbers", rules.shortNumbers, func(n): return ItemTypes.short_number(int(n[0]), int(n[1])))
	compare("messages", rules.messages, func(_in): return Types.Messages)
	compare("packets", rules.packets, func(m): return Packets.read(Types.Messages[m[0]], m[1]))
	compare("names", rules.names, func(n): return Types.strip_name(n))

	for rule in rules:
		if rule != "data" and not rule in _compared:
			ok = false
			print("FAIL ", rule, ": not checked here")
	world.free()
	get_tree().quit(0 if ok else 1)


var _compared: Array = []


## Each case is [what goes in, what must come out].
func compare(rule: String, cases: Array, answer: Callable) -> void:
	_compared.append(rule)
	var wrong: Array = []
	for c in cases:
		var got = answer.call(c[0])
		if _plain(got) != _plain(c[1]):
			wrong.append("  %s: %s, not %s" % [c[0], _plain(got), _plain(c[1])])
	ok = ok and wrong.is_empty()
	print("PASS " if wrong.is_empty() else "FAIL ", rule, " (%d)" % cases.size() if wrong.is_empty() else ": %d of %d" % [wrong.size(), cases.size()])
	for line in wrong.slice(0, SHOWN):
		print(line)


## As JSON (the file's numbers are read as floats), with keys in order.
func _plain(v) -> String:
	return JSON.stringify(JSON.parse_string(JSON.stringify(v)), "", true)


func _item(k) -> Dictionary:
	var kind := int(k)
	var d := ItemTypes.data(kind)
	return {
		"level": d.get("level"), "cooldown": d.get("cooldown"), "crafts": d.get("craft", []).size(),
		"slot": ItemTypes.get_equipment_slot(kind), "buy": ItemTypes.get_buy_price(kind), "craftPrice": ItemTypes.get_craft_price(kind),
		"equipment": ItemTypes.is_equipment(kind), "weapon": ItemTypes.is_weapon(kind), "archer": ItemTypes.is_archer_weapon(kind),
		"harvest": ItemTypes.is_harvest_weapon(kind), "stacked": ItemTypes.is_stacked_item(kind), "healing": ItemTypes.is_healing_item(kind),
	}


func _prices(room: Dictionary) -> Dictionary:
	return {
		"enchant": ItemTypes.get_enchant_price(room),
		"sell": ItemTypes.get_enchant_sell_price(room), "auction": ItemTypes.get_auction_price(room), "repair": ItemTypes.get_repair_price(room), "canRepair": ItemTypes.can_repair(room),
	}


func _mob(kind) -> Dictionary:
	var mob := GameData.get_mob(int(kind)).duplicate()
	mob.erase("kind")
	return mob


func _combat(p: Dictionary) -> Dictionary:
	var player := Player.new()
	player.level = int(p.level)
	player.stats = p.stats
	var c := PlayerCombat.new(player, p.equipment)
	var got := {"crit": c.base_crit(), "critDef": c.base_crit_def(), "damage": c.base_damage(), "damageDef": c.base_damage_def()}
	player.free()
	return got


func _harvest_weapon(c: Dictionary) -> int:
	world.player = Player.new()
	world.player.level = int(c.level)
	world.data = PlayerData.new()
	world.data.inventory = c.bag
	var slot := world.combat.harvest_weapon_slot(c.type)
	world.player.free()
	world.player = null
	return slot


func _move_delay(speed) -> int:
	var p := Player.new()
	p.set_move_rate(int(speed))
	var delay := roundi(p.move_delay * 1e6)
	p.free()
	return delay


func _player(at: Array, o) -> Player:
	var p := Player.new()
	p.world = world
	p.set_pos(int(at[0]), int(at[1]))
	p.orientation = int(o)
	return p


static func _xy(v: Vector2i) -> Array:
	return [v.x, v.y]


func _reach(c: Dictionary) -> Dictionary:
	var e := _player(c.at, c.o)
	var other := _player(c.to, 1)
	e.attack_range = int(c.range)
	var got := {
		"distance": Types.real_distance(e.x, e.y, other.x, other.y), "direction": e.get_orientation_to(other.x, other.y),
		"facing": e.is_facing_entity(other), "canReach": e.can_reach(other), "nextTo": e.is_next_too_entity(other),
		"adjacent": e.is_adjacent_entity(other), "over": e.is_over_position(other.x, other.y),
		"nextToTile": e.is_next_too_tile(other.x, other.y), "inReach": e.is_in_reach(other.x, other.y),
		"nextTile": _xy(e.next_tile()), "beside": _xy(e.get_tile_position_next_to(0, 2)),
	}
	got["turnsTo"] = e.look_at_xy(other.x, other.y)
	e.free()
	other.free()
	return got


func _spot(c: Dictionary):
	var me := _player(c.at, 1)
	var target := _player(c.to, 1)
	var e := _player(c.other.at, c.other.o)
	e.move_path = c.other.get("path")
	if c.other.has("redirect"):
		e.new_destination = Vector2i(int(c.other.redirect[0]), int(c.other.redirect[1]))
	e.movement.in_progress = c.other.doing != "standing"
	# Only the other one's way is blocked, not the spots.
	var open_world := world
	var blocked_world := World.new()
	blocked_world.current_map = FakeMap.new()
	blocked_world.current_map.blocked = c.other.blocked
	e.world = blocked_world
	me.world = open_world
	others.others = [e]
	var spot = me.get_closest_spot(target, 1, int(c.range))
	others.others = []
	for n in [me, target, e, blocked_world]:
		n.free()
	return _xy(spot) if spot != null else null


func _door(d: Dictionary) -> Dictionary:
	var r: Rect2i = d.rect
	return {
		"rect": [r.position.x, r.position.y, r.size.x, r.size.y], "tmap": d.tmap, "to": [d.tx, d.ty], "orientation": d.orientation,
		"minLevel": d.minLevel, "maxLevel": d.maxLevel, "hasMaxLevel": d.hasMaxLevel, "rel": d.rel,
	}


func _tile(map: MapData, px: int, py: int) -> Dictionary:
	var door = map.get_door(px, py)
	return {
		"box": map.is_colliding(px, py), "point": map.is_colliding_point(px, py), "door": door.id if door != null else -1,
		"harvest": map.harvest_tile_type(floori(px / 16.0), floori(py / 16.0)),
	}


## Whether there is a way, and what is wrong with the one found, if anything: the
## server refuses a path that isn't made of straight legs over free tiles.
func _path(map: MapData, from: Array, to: Array):
	var p := Pathfinder.new(map).find_path(int(from[0]), int(from[1]), int(to[0]), int(to[1]))
	if p.is_empty():
		return false
	if not Pathfinder.is_valid_path(p) or p.size() > Pathfinder.MAX_NODES or _plain([p[0], p[-1]]) != _plain([from, to]):
		return "not a valid path: %s" % [p]
	for i in range(1, p.size()):
		var at := Vector2i(int(p[i - 1][0]), int(p[i - 1][1]))
		var end := Vector2i(int(p[i][0]), int(p[i][1]))
		while at != end:
			at += (end - at).sign()
			if map.is_colliding_point(at.x, at.y):
				return "through a wall at %s: %s" % [at, p]
	return true
