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

class_name PlayerData
extends RefCounted
## Everything the server tells the client about the local player beyond the
## world entity itself: inventory, bank, equipment, gold, quests,
## achievements, skills, shortcuts, appearances, party and auction lists.
## Port of the data side of inventoryhandler.js, bankhandler.js,
## equipmenthandler.js, questhandler.js, achievementhandler.js,
## skillhandler.js, shortcuthandler.js, socialhandler.js and the
## clientcallbacks* parsers. UI windows listen to the signals.

signal inventory_changed
signal bank_changed
signal equipment_changed
signal gold_changed
signal quests_changed
signal daily_changed
signal achievements_changed
signal achievement_completed(a: Dictionary)
signal skills_changed
signal shortcuts_changed
signal appearances_changed
signal party_changed
signal party_invite(player_name: String)
signal guild_changed
signal guild_invite(guild_name: String, inviter: String)
signal auction_changed(type: int)
signal player_info_changed
signal stats_changed

enum Store { INVENTORY = 0, BANK = 1, EQUIPMENT = 2 }
const INVENTORY_SIZE := 30
const BANK_SIZE := 96
const EQUIPMENT_SIZE := 5
const WEAPON_SLOT := 4
const SHORTCUT_COUNT := 6

var inventory: Array = []
var bank: Array = []
var equipment: Array = []
var gold: Array = [0, 0]      # [inventory, bank]
var gems := 0
var quests: Dictionary = {}   # id -> Quest
## Today's daily tasks (gameserver world/dailytasks.js): [{kind, target,
## progress, xp, gold}], empty until the server sends them, and when they reset
## (Time.get_ticks_msec()).
var daily_tasks: Array = []
var daily_loaded := false
var daily_reset_at := 0
var achievements: Array = []  # Dictionaries (Quest.achievement_from)
var skill_exps: Array = []
var shortcuts: Array = []     # {type: 0 none/1 item/2 skill, id}
var appearances := PackedByteArray()
var appearance_prices: Array = []
var party: Array = []         # member names, [0] = leader
var guild_id := 0             # 0 = not in a guild
var guild_name := ""
var guild: Array = []         # {name, online}, [0] = leader
var guild_invite_at := 0      # msec of the last guild invite (answerable for a minute)
var auctions: Dictionary = {} # type -> Array of {index, player, price, room}


func _init() -> void:
	inventory.resize(INVENTORY_SIZE)
	bank.resize(BANK_SIZE)
	equipment.resize(EQUIPMENT_SIZE)
	for i in range(SHORTCUT_COUNT):
		shortcuts.append({"type": 0, "id": -1})


func store(t: int) -> Array:
	match t:
		Store.BANK: return bank
		Store.EQUIPMENT: return equipment
	return inventory


func get_room(t: int, slot: int):
	var s := store(t)
	if slot < 0 or slot >= s.size():
		return null
	return s[slot]


static func make_room(slot: int, kind: int, number: int, dur: int, dur_max: int, xp: int) -> Dictionary:
	return {"slot": slot, "kind": kind, "number": number, "dur": dur, "durMax": dur_max, "exp": xp}


## Reads `count` six-field rooms from d (consumed) into store t.
func read_rooms(t: int, d: Array, count: int, clear_first := false) -> void:
	var s := store(t)
	if clear_first:
		for i in range(s.size()):
			s[i] = null
	for _i in range(count):
		var r := make_room(Types.to_int(d.pop_front()), Types.to_int(d.pop_front()),
			Types.to_int(d.pop_front()), Types.to_int(d.pop_front()),
			Types.to_int(d.pop_front()), Types.to_int(d.pop_front()))
		if r.slot >= 0 and r.slot < s.size():
			s[r.slot] = r
	_emit_store(t)


## WC_ITEMSLOT: [type, count, (slot, kind [, number, dur, durMax, exp])...]
## items: WC_ITEMSLOT's, `count` of them (shared/js/packets.js).
func apply_item_slot(t: int, count: int, items: Array) -> void:
	var d := items.duplicate()
	var s := store(t)
	for _i in range(count):
		var slot := Types.to_int(d.pop_front())
		var kind := Types.to_int(d.pop_front())
		if kind == -1:
			if slot >= 0 and slot < s.size():
				s[slot] = null
			continue
		var r := make_room(slot, kind, Types.to_int(d.pop_front()), Types.to_int(d.pop_front()),
			Types.to_int(d.pop_front()), Types.to_int(d.pop_front()))
		if slot >= 0 and slot < s.size():
			s[slot] = r
	_emit_store(t)


func _emit_store(t: int) -> void:
	match t:
		Store.INVENTORY:
			inventory_changed.emit()
			shortcuts_changed.emit()
		Store.BANK: bank_changed.emit()
		Store.EQUIPMENT: equipment_changed.emit()


# ------------------------------------------------------------ inventory

func weapon():
	return equipment[WEAPON_SLOT]


func weapon_kind() -> int:
	var w = weapon()
	return int(w.kind) if w != null else 0


func weapon_type():
	var k := weapon_kind()
	return ItemTypes.type_of(k) if k > 0 else null


func has_harvest_weapon(t = null) -> bool:
	if t == "any":
		return true
	var k := weapon_kind()
	if k == 0:
		return false
	if t != null and str(t) != "":
		return ItemTypes.type_of(k) == str(t)
	return ItemTypes.is_harvest_weapon(k)


func is_inventory_full() -> bool:
	for r in inventory:
		if r == null:
			return false
	return true


func is_bank_full() -> bool:
	for r in bank:
		if r == null:
			return false
	return true


func item_total_count(kind: int) -> int:
	var total := 0
	for r in inventory:
		if r != null and int(r.kind) == kind:
			total += int(r.number)
	return total


func has_items(kind: int, count: int) -> bool:
	return item_total_count(kind) >= count


func find_item(kind: int):
	for r in inventory:
		if r != null and int(r.kind) == kind:
			return r
	return null


func dec_inventory(slot: int) -> void:
	var r = inventory[slot]
	if r == null:
		return
	r.number = int(r.number) - 1
	if r.number <= 0:
		inventory[slot] = null
	inventory_changed.emit()
	shortcuts_changed.emit()


func set_gold(inv: int, bnk: int, gem_count: int) -> void:
	gold = [inv, bnk]
	gems = gem_count
	gold_changed.emit()


# --------------------------------------------------------------- quests

func set_quest(arr: Array) -> Quest:
	var qid := Types.to_int(arr[0])
	var q: Quest = quests.get(qid)
	if q == null:
		q = Quest.from_array(arr)
		quests[qid] = q
	else:
		q.update(arr)
	quests_changed.emit()
	return q


## WC_DAILY_TASKS: [secondsUntilReset, [[kind, target, progress, xp, gold], ...]].
## Returns the tasks that just reached their target (same day's list), for the
## completion alert.
func set_daily(p: Dictionary) -> Array:
	var tasks: Array = []
	if p.tasks is Array:
		for r in p.tasks:
			if r is Array and r.size() >= 5:
				tasks.append({
					"kind": str(r[0]),
					"target": Types.to_int(r[1]),
					"progress": Types.to_int(r[2]),
					"xp": Types.to_int(r[3]),
					"gold": Types.to_int(r[4]),
				})
	var done: Array = []
	var same_day := daily_loaded and daily_tasks.size() == tasks.size()
	if same_day:
		for i in range(tasks.size()):
			if daily_tasks[i].kind != tasks[i].kind or daily_tasks[i].target != tasks[i].target:
				same_day = false
				break
	if same_day:
		for i in range(tasks.size()):
			if tasks[i].progress >= tasks[i].target and daily_tasks[i].progress < daily_tasks[i].target:
				done.append(tasks[i])
	daily_tasks = tasks
	daily_loaded = true
	daily_reset_at = Time.get_ticks_msec() + p.secondsLeft * 1000
	daily_changed.emit()
	return done


## Every one of today's tasks has reached its target.
func daily_all_done() -> bool:
	if daily_tasks.is_empty():
		return false
	for t in daily_tasks:
		if t.progress < t.target:
			return false
	return true


## "Kill 30 monsters" (lang.json DAILY_TASK_<KIND>).
static func daily_task_text(t: Dictionary) -> String:
	var key := "DAILY_TASK_" + str(t.kind).to_upper()
	var text := GameData.tr_lang(key, [t.target])
	return text if text != key else "%s %d" % [t.kind, t.target]


func set_achievement(arr: Array) -> bool:
	var a := Quest.achievement_from(arr)
	var found := false
	for i in range(achievements.size()):
		if achievements[i].index == a.index:
			achievements[i] = a
			found = true
	if not found:
		achievements.append(a)
	achievements_changed.emit()
	var done: bool = a.count >= a.objectCount and a.objectCount > 0
	if done:
		achievement_completed.emit(a)
	return done


# --------------------------------------------------------------- skills

static func skill_exp_table() -> Array:
	Types._ensure_tables()
	var out: Array = [0]
	for i in range(1, 50):
		out.append(int(int(floor(i * 280 * pow(1.8, i / 4.0))) / 1.5))
	return out


## Skills cap at this level. Keep in sync with Types.skillMaxLevel in
## shared/js/gametypes.js.
const SKILL_MAX_LEVEL := 10


## Types.getSkillLevel(exp)
static func skill_level(xp: int) -> int:
	if xp == 0:
		return 1
	var t := skill_exp_table()
	for i in range(1, SKILL_MAX_LEVEL):
		if xp < t[i]:
			return i
	return SKILL_MAX_LEVEL


## Types.getSkillProgress(exp): how far a skill is, "54/216 XP", or "Max level".
static func skill_progress(xp: int) -> String:
	var level := skill_level(xp)
	return "%d/%d XP" % [xp, skill_exp_table()[level]] if level < SKILL_MAX_LEVEL else "Max level"


func set_skill_exp(index: int, xp: int) -> void:
	while skill_exps.size() <= index:
		skill_exps.append(0)
	skill_exps[index] = xp
	skills_changed.emit()


func skill_level_of(index: int) -> int:
	if index < 0 or index >= skill_exps.size():
		return 0
	return skill_level(int(skill_exps[index]))


# ------------------------------------------------------------ shortcuts

func set_shortcut(slot: int, type: int, id: int) -> void:
	if slot < 0 or slot >= SHORTCUT_COUNT:
		return
	shortcuts[slot] = {"type": type, "id": id}
	shortcuts_changed.emit()


# ---------------------------------------------------------- appearances

## WC_APPEARANCE
func apply_appearances(p: Dictionary) -> void:
	var b64: String = p.looks.strip_edges()
	while b64.length() % 4 != 0:      # server omits '=' padding
		b64 += "="
	var packed := Marshalls.base64_to_raw(b64) if b64 != "" else PackedByteArray()
	var n := GameData.appearances.size()
	appearances.resize(n)
	for i in range(n):
		var b := (i >> 3)
		appearances[i] = ((packed[b] >> (i & 7)) & 1) if b < packed.size() else 0
	appearance_prices = []
	for i in range(n):
		appearance_prices.append(p.prices[i] if i < p.prices.size() else 0)
	appearances_changed.emit()


func has_appearance(i: int) -> bool:
	return i == 0 or (i >= 0 and i < appearances.size() and appearances[i] == 1)


# --------------------------------------------------------------- social

func set_party(names: Array) -> void:
	party = names
	party_changed.emit()


## members: name, online, name, online, ...; the leader first. id 0: in no guild.
func set_guild(id: int, guild_title: String, members: Array) -> void:
	guild_id = id
	guild_name = guild_title if guild_id > 0 else ""
	guild = []
	if guild_id > 0:
		for i in range(0, members.size() - 1, 2):
			guild.append({"name": str(members[i]), "online": Types.to_int(members[i + 1]) == 1})
		guild_invite_at = 0
	guild_changed.emit()


func invite_to_guild(guild_title: String, inviter: String) -> void:
	guild_invite_at = Time.get_ticks_msec()
	guild_invite.emit(guild_title, inviter)


func has_guild() -> bool:
	return guild_id > 0


func is_guild_leader(n: String) -> bool:
	return not guild.is_empty() and guild[0].name == n


func is_guild_member(n: String) -> bool:
	for m in guild:
		if m.name == n:
			return true
	return false


func has_guild_invite() -> bool:
	return guild_invite_at > 0 and Time.get_ticks_msec() - guild_invite_at < 60000


func is_party_leader(n: String) -> bool:
	return not party.is_empty() and party[0] == n


func is_party_member(n: String) -> bool:
	return party.has(n)


# -------------------------------------------------------------- auction

## WC_AUCTIONOPEN
func apply_auction(p: Dictionary) -> void:
	var d: Array = p.listings
	var list: Array = []
	for _i in range(p.count):
		if d.size() < 9:
			break
		var e := {"index": Types.to_int(d.pop_front()), "player": str(d.pop_front()),
			"price": Types.to_int(d.pop_front())}
		e["room"] = make_room(Types.to_int(d.pop_front()), Types.to_int(d.pop_front()),
			Types.to_int(d.pop_front()), Types.to_int(d.pop_front()),
			Types.to_int(d.pop_front()), Types.to_int(d.pop_front()))
		list.append(e)
	list.sort_custom(func(a, b):
		if a.room.kind != b.room.kind:
			return a.room.kind < b.room.kind
		return a.price < b.price)
	auctions[p.tab] = list
	auction_changed.emit(p.tab)
