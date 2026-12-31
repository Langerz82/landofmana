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


## The timed skill effects now on an entity (none = none left).
func on_skill_effects(p: Dictionary) -> void:
	var e = entities.get(p.id)
	if e == null or not (e is Character) or not is_instance_valid(e):
		return
	var now := Time.get_ticks_msec()
	var old := {}
	for se in e.skill_effects:
		old[se.skill] = se
	var list: Array = []
	for i in range(0, p.effects.size() - 1, 2):
		var idx: int = p.effects[i]
		var ms: int = p.effects[i + 1]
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


## A skill was cast; play its particle burst on each target (the first is the
## main one).
func on_skill_cast(p: Dictionary) -> void:
	var idx: int = p.skill
	# Our own cast went through: its cooldown starts now (a rejected cast
	# never gets here, so it starts none).
	if player != null and p.source == player.id:
		actions.skill_confirmed(idx)
	for i in range(p.targets.size()):
		var e = entities.get(p.targets[i])
		if e != null and is_instance_valid(e) and world.queries.is_visible_entity(e, 2):
			SkillFx.burst(world, e, idx, i == 0)


func on_skill_xp(p: Dictionary) -> void:
	var skills: Array = p.skills
	for i in range(0, skills.size() - 1, 2):
		var idx: int = skills[i]
		var before := data.skill_level_of(idx)
		data.set_skill_exp(idx, skills[i + 1])
		var after := data.skill_level_of(idx)
		if after > before:
			world.texts.level_info("%s Level %d" % [str(GameData.get_skill(idx).get("name", "Skill")), after])
			world.texts.level_alarm("%s skill level %d" % [str(GameData.get_skill(idx).get("name", "Skill")), after], ItemTypes.skill_icon(idx))


func on_skill_load(p: Dictionary) -> void:
	data.set_skill_exp(p.skill, p.exp)
