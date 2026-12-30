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

class_name PlayerCombat
extends RefCounted
## A player's damage, defense and crit ratings, for the stats window. Port of
## shared/js/entity/player/playercombat.js, which the server fights with (checked
## against it: tests/shared_rules_test.gd). Crit values are ratings, not
## percentages: the real chance per hit is (25 + crit - targetCritDef) / 200.

const CHEST := 1

var player                  # Player: its level and stats
var equipment: Array        # item rooms by slot (PlayerData.equipment)


func _init(p, worn: Array) -> void:
	player = p
	equipment = worn


func _stat(stat: String) -> int:
	return int(player.stats.get(stat, 0))


func _xp(skill: String) -> int:
	return int(player.stats.get("exp", {}).get(skill, 0))


static func _modifier(room: Dictionary) -> int:
	return int(ItemTypes.data(int(room.kind)).get("modifier", 0))


## Worn gear counts 50% (broken) to 100% (new).
static func _durability(room: Dictionary) -> float:
	return (float(room.dur) / maxf(1, float(room.durMax))) * 0.5 + 0.5


## What an item adds to a crit rating.
static func _crit_of(room: Dictionary) -> float:
	return _modifier(room) / 10.0 + int(room.number) / 2.0


static func _rating(chance: float) -> int:
	return int(clampf(chance, 0, 500))


## The server rolls a number within 10%: [min, max].
static func _spread(base: float) -> Array:
	return [int(base * 0.9), int(base * 1.1)]


func base_crit() -> int:
	var chance: float = player.level + _stat("luck") / 4.0 + _stat("attack") / 6.0
	var weapon = equipment[PlayerData.WEAPON_SLOT]
	if weapon != null:
		chance += _crit_of(weapon)
	return _rating(chance)


func base_crit_def() -> int:
	var gear := 0.0
	for slot in range(PlayerData.WEAPON_SLOT):
		if equipment[slot] != null:
			gear += _crit_of(equipment[slot])
	return _rating(player.level + _stat("luck") / 4.0 + _stat("defense") / 6.0 + gear / 2.0)


func base_damage() -> Array:
	var weapon = equipment[PlayerData.WEAPON_SLOT]
	var weapon_dmg := 0.0
	var weapon_level := 0
	if weapon != null:
		weapon_dmg = (_modifier(weapon) * 2 + int(weapon.number) * 3) * _durability(weapon)
		weapon_level = Types.get_weapon_level(_xp(ItemTypes.type_of(int(weapon.kind))))
	var stat_dmg := _stat("attack") * 3 + _stat("luck")
	var power := 1 + (Types.get_attack_level(_xp("attack")) + weapon_level) / 200.0
	return _spread((10 + maxi(1, player.level) * 6 + weapon_dmg + stat_dmg) * power)


func base_damage_def() -> Array:
	var armor_def := 0.0
	for slot in range(PlayerData.WEAPON_SLOT):
		var room = equipment[slot]
		if room != null:
			var multi := 2 if slot == CHEST else 1
			armor_def += (_modifier(room) + int(room.number)) * multi * _durability(room)
	var stat_def := _stat("defense") * 2 + _stat("luck") / 2.0
	var power := 1 + Types.get_defense_level(_xp("defense")) / 200.0
	return _spread((maxi(1, player.level) * 2 + armor_def + stat_def) * power)
