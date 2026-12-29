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

extends "res://tests/npc_dialogue_test.gd"
## The main story (gameserver quests/storyline.js): handing in the last quest of a
## chapter's last NPC leads straight on to its sign-off, pays for the chapter, and
## points the green arrow -- and the quest log -- at the next one, on another
## part of the map.
## Run: godot res://tests/story_test.tscn [-- --shots=DIR]

const HALIUS := 71
const LAST_QUEST := "1010000007102"   # five feather quills, from Halius


func _init() -> void:
	user = "storytest1"
	# Everybody else in the first chapter is done, and the quills are in the bag.
	var line = JSON.parse_string(FileAccess.get_file_as_string("res://assets/data/shared/storyline.json"))
	var done := {}
	for id in JSON.parse_string(FileAccess.get_file_as_string("res://assets/data/shared/quests.json")):
		for e in line.chapters[0].npcs:
			var at: PackedStringArray = str(e.npc).split(":")
			if str(id).begins_with("1%04d%06d" % [int(at[0]), int(at[1])]) and str(id) != LAST_QUEST and str(id) != "1010000023705":
				done[str(id)] = {"npcid": 1, "reward": 1}
	reset = {
		"map": {"mapIndex": 100, "x": 4216, "y": 14280, "orientation": 1},   # under Halius, facing him
		"completeQuests": done, "exps": {"base": 0}, "gold_0": 0,
		"newquests": [{"id": int(LAST_QUEST), "type": 2, "npcQuestId": 100000071, "count": 5, "status": 1, "data1": 0, "data2": 0,
			"object": {"type": 2, "kind": 5, "count": 0, "chance": 0, "minLevel": 1, "maxLevel": 1},
			"object2": {"type": 4, "kind": 43, "count": 5, "chance": 15, "minLevel": 0, "maxLevel": 99}}],
		"inventory": [{"slot": 0, "kind": 1043, "count": 5, "durability": 0, "durabilityMax": 0, "experience": 0}],
	}


func halius():
	for n in world.npcs.values():
		if n.npc_quest_id == 100000000 + HALIUS:
			return n
	return null


func run() -> void:
	check("enter world", await until(func(): return world.started and world.map_status >= 2, 15000))
	var p: Player = world.player
	await until(func(): return halius() != null and world.story != null, 5000)
	var npc = halius()
	check("the story is with Halius", world.story != null and world.story.npc_quest_id == npc.npc_quest_id and world.story.done == 16)
	check("he waits for the quills", world.npc_guide_state(npc) == "return")
	hud.remove_alarms("tutorial")
	await wait(1000)
	await shot("story_before")

	await mouse_click(world_to_screen(npc.x, npc.y))
	check("dialogue starts", await until(func(): return p.dialogue_entity == npc, 8000))
	var said: Array = []
	while p.dialogue_entity == npc and said.size() < 12:
		said.append(hud.dialogue._dialogue_text.text)
		await press_space()
		await wait(300)
	var sign_off: Array = GameData.lang["NO_MORE_QUESTS"]["100"][str(HALIUS)]
	check("thanks, then who to see next", said.size() > sign_off.size() and str(sign_off[1][1]) in said, str(said))

	var s: Story = world.story
	check("on to the next chapter", s.chapter == 2 and s.mode == Story.Mode.FIND and s.npc_name == "Rosen", s.title() + ": " + s.description())
	check("at a level worth having first", s.level > 1 and str(s.level) in s.description() and str(s.level) in s.arrow_label())
	check("by the way out towards her", s.exits.size() == 1 and world.current_map.get_door(int(s.exits[0].x), int(s.exits[0].y)) != null, str(s.exits))
	check("the chapter is paid for", await until(func(): return world.data.gold[0] == 500, 3000), str(world.data.gold))
	await shot("story_after")
	hud.open_window("quests")
	await wait(500)
	await shot("story_log")
	_report()
