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

class_name Story
extends RefCounted
## Where the player stands with the main story, as the gameserver sends it
## (WC_STORY, gameserver/js/quests/storyline.js): the chapter, and the NPC to see
## next. The texts are lang.json's STORY_* ones, by chapter id and NPC key. Port of
## client/js/quest/story.js.

enum Mode {
	FIND = 0,      # go and see the NPC
	HELP = 1,      # one of its quests is under way
	RETURN = 2,    # its quests are done: go back to hear what it has to say
	ALL_DONE = 3,  # no story left
}

var mode := Mode.FIND
var chapter := 0
var chapters := 0
var chapter_id := ""
var done := 0
var total := 0
var npc_quest_id := 0
var npc_key := ""
var npc_name := ""
var level := 0                      # the level to reach first, 0 if ready
var exits: Array[Vector2] = []      # where to leave this map for the one the NPC is on (pixels)
var town := false                   # only MENU >> TOWN leads there


## d: [mode, chapter, chapters, chapterId, npcsDone, npcs, npcQuestId, npcKey,
## npcName, level, [[x, y], ...], town]
static func from_array(d: Array) -> Story:
	var s := Story.new()
	s.mode = clampi(Types.to_int(d[0]), Mode.FIND, Mode.ALL_DONE) as Mode
	s.chapter = Types.to_int(d[1])
	s.chapters = Types.to_int(d[2])
	s.chapter_id = str(d[3])
	s.done = Types.to_int(d[4])
	s.total = Types.to_int(d[5])
	s.npc_quest_id = Types.to_int(d[6])
	s.npc_key = str(d[7])
	s.npc_name = str(d[8])
	s.level = Types.to_int(d[9])
	if d.size() > 10 and d[10] is Array:
		for e in d[10]:
			s.exits.append(Vector2(Types.to_int(e[0]), Types.to_int(e[1])))
	s.town = d.size() > 11 and Types.to_int(d[11]) == 1
	return s


## Whether to point the player at the NPC with the story's own arrow.
func leads_to(qid: int) -> bool:
	return mode == Mode.FIND and npc_quest_id == qid


## "Belara (Lv 13)" while the player is still below that level.
func arrow_label() -> String:
	return GameData.tr_lang("STORY_LEVEL_LABEL", [npc_name, level]) if level > 0 else npc_name


## "Chapter 1: Missing Things".
static func chapter_title(number: int, id: String) -> String:
	var titles = GameData.lang.get("STORY_CHAPTERS")
	return GameData.tr_lang("STORY_CHAPTER", [number, str(titles.get(id, "")) if titles is Dictionary else ""])


func title() -> String:
	return GameData.tr_lang("STORY_TITLE") if mode == Mode.ALL_DONE else chapter_title(chapter, chapter_id)


## "3 of 17".
func progress() -> String:
	return GameData.tr_lang("STORY_PROGRESS", [done, total]) if total > 0 else ""


## What to do next, in a sentence or two.
func description() -> String:
	if mode == Mode.ALL_DONE:
		return GameData.tr_lang("STORY_ALL_DONE")
	if mode == Mode.HELP:
		return GameData.tr_lang("STORY_HELP", [npc_name])
	var steps = GameData.lang.get("STORY_STEPS")
	var step := str(steps.get(npc_key, npc_name)) if steps is Dictionary else npc_name
	var text := GameData.tr_lang("STORY_FIND", [step])
	if mode == Mode.RETURN:
		text = GameData.tr_lang("STORY_RETURN", [npc_name])
	elif level > 0:
		text = GameData.tr_lang("STORY_LEVEL", [level, step])
	return text + " " + GameData.tr_lang("STORY_TOWN") if town else text
