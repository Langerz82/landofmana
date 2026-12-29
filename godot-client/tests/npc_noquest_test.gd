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
## Talk to Guide Aria after her quests are complete: first the reward lines
## (QUESTS_REWARD), and straight after them her last lines (NO_MORE_QUESTS),
## which she says again the next time.
## Run: godot res://tests/npc_noquest_test.tscn

const GUIDE_QUESTS := "10100000237"   # how her quests' ids start (gameserver questid.js)


func _init() -> void:
	user = "npcdlg2"
	# All her quests are done, only one reward is still to collect, and the player is
	# past level 49, up to which she repeats the last one.
	var done := {}
	for id in JSON.parse_string(FileAccess.get_file_as_string("res://assets/data/shared/quests.json")):
		if str(id).begins_with(GUIDE_QUESTS):
			done[str(id)] = {"npcid": 1000237, "reward": 1}
	done[GUIDE_QUESTS + "04"].erase("reward")
	reset = {"map": {}, "newquests": [], "completeQuests": done, "exps": {"base": 99999999}, "inventory": []}


func run() -> void:
	check("enter world", await until(func(): return world.started and world.map_status >= 2, 15000))
	var p: Player = world.player
	await until(func(): return guide_aria() != null, 5000)
	var npc = guide_aria()
	await wait(800)
	for round_i in range(2):
		await wait(5500)
		var lines: Array = []
		var seen := {}
		await mouse_click(world_to_screen(npc.x, npc.y))
		var started := await until(func(): return p.dialogue_entity == npc, 8000)
		check("talk round %d starts dialogue" % round_i, started)
		await shot("noquest_%d" % round_i)
		var guard := 0
		while guard < 40 and (p.dialogue_entity == npc or await until(func(): return p.dialogue_entity == npc, 1500)):
			guard += 1
			var t: String = hud.dialogue._dialogue_text.text
			if hud.dialogue.box.visible and not seen.has(t):
				seen[t] = true
				lines.append(hud.dialogue._dialogue_name.text + ": " + t)
			await press_space()
			await wait(300)
		print("  round %d lines: %s" % [round_i, lines])
		var last_words: String = str(GameData.lang["NO_MORE_QUESTS"]["100"]["237"][1][1])
		var said: bool = lines.any(func(l): return last_words in l)
		if round_i == 0:
			var reward: String = str(GameData.lang["QUESTS_REWARD"][1][1]).split("{")[0]
			check("reward first", lines.size() > 1 and reward in lines[1], str(lines))
		check("no-more-quests message", said, str(lines))
	_report()
