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

class_name SkillCallbacks
extends WorldModule
## Skill casts, their effects on characters, and skill levels. Port of
## client/js/clientcallback/clientcallbacksskills.js.


## [entityId, skillId, remainingMs, skillId, remainingMs, ...]: the timed
## skill effects now on an entity (empty list = none left).
func on_skill_effects(d: Array) -> void:
	if d.is_empty():
		return
	var e = entities.get(Types.to_int(d[0]))
	if e == null or not (e is Character) or not is_instance_valid(e):
		return
	var now := Time.get_ticks_msec()
	var old := {}
	for se in e.skill_effects:
		old[se.skill] = se
	var list: Array = []
	var i := 1
	while i + 1 < d.size():
		var idx := Types.to_int(d[i])
		var ms := Types.to_int(d[i + 1])
		i += 2
		if GameData.get_skill(idx).is_empty():
			continue
		var until := now + ms if ms > 0 else 0
		var total := ms
		# Same cast still running (another effect on the entity changed):
		# keep its full length so the icon's countdown doesn't restart.
		var prev = old.get(idx)
		if prev != null and until > 0 and absi(int(prev.until) - until) < 500:
			total = int(prev.total)
			until = int(prev.until)
		list.append({"skill": idx, "kind": SkillFx.kind_of(idx), "debuff": SkillFx.is_debuff(idx),
			"until": until, "total": total})
	e.set_skill_effects(list)


## [sourceId, skillId, targetId, ...]: a skill was cast; play its particle
## burst on each target (the first is the main one).
func on_skill_cast(d: Array) -> void:
	if d.size() < 2:
		return
	var idx := Types.to_int(d[1])
	# Our own cast went through: its cooldown starts now (a rejected cast
	# never gets here, so it starts none).
	if player != null and Types.to_int(d[0]) == player.id:
		actions.skill_confirmed(idx)
	for i in range(2, d.size()):
		var e = entities.get(Types.to_int(d[i]))
		if e != null and is_instance_valid(e) and world.queries.is_visible_entity(e, 2):
			SkillFx.burst(world, e, idx, i == 2)


func on_skill_xp(d: Array) -> void:
	var n := Types.to_int(d[0])
	for i in range(n):
		if d.size() > 2 + i * 2:
			var idx := Types.to_int(d[1 + i * 2])
			var before := data.skill_level_of(idx)
			data.set_skill_exp(idx, Types.to_int(d[2 + i * 2]))
			var after := data.skill_level_of(idx)
			if after > before:
				world.texts.level_info("%s Level %d" % [str(GameData.get_skill(idx).get("name", "Skill")), after])
				world.texts.level_alarm("%s skill level %d" % [str(GameData.get_skill(idx).get("name", "Skill")), after], ItemTypes.skill_icon(idx))


func on_skill_load(d: Array) -> void:
	data.set_skill_exp(Types.to_int(d[0]), Types.to_int(d[1]))
