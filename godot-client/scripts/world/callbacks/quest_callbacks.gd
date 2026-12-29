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

class_name QuestCallbacks
extends WorldModule
## Quests, daily tasks, achievements and what NPCs say. Port of
## client/js/clientcallback/clientcallbacksquest.js.


## WC_SPEECH (NPC speech / quest dialogue).
## [npcId, langPath, vars(, delay)] -- the gameserver picks the lang
## entry (gameserver/js/quests/questtext.js) and sends its path; the client retrieves
## the lang value and fills in the variables. `vars` are the server's
## positional {0},{1}... values (NPC names etc.). Quest variables (%name%,
## %count%...) come from the player's active quest belonging to this NPC, if
## any -- e.g. the server sends just the in-progress text when the player
## re-talks to the quest's NPC. A quest offer is activated
## server-side when it ends; show_dialogue() reports the end (CW_QUEST) so a
## player who skipped through doesn't wait -- ignored if nothing is pending.
## delay is only sent when it differs from Types.DIALOGUE_DELAY_DEFAULT.
func on_speech(pkt: Array) -> void:
	var npc = entities.get(Types.to_int(pkt[0]) if pkt.size() > 0 else -1)
	if npc == null or not (npc is Npc):
		return
	var path = pkt[1] if pkt.size() > 1 else []
	var vars = pkt[2] if pkt.size() > 2 else []
	# The NPC handing over a quest reward (gameserver EntityQuests.giveReward()):
	# collected, no more going back to it. (Not sent when the inventory is full
	# -- the reward stays pending.)
	if path is Array and path.size() > 0 and str(path[0]) == "QUESTS_REWARD":
		world.quest_return.erase(npc.npc_quest_id)
	# The quest this speech is about: an authored quest's text path names it
	# (["QUESTS", "<quest id>", stage]), so use that one -- it stays right even
	# if this NPC's npc_quest_id no longer matches the player's copy of the
	# quest (NPC ids change with a map's spawn order), or the NPC has more than
	# one quest in progress. Generated quests use shared text paths, so they're
	# still found by NPC.
	var quest = null
	if path is Array and path.size() > 1 and str(path[0]) == "QUESTS":
		var qid := Types.to_int(path[1])
		if data.quests.has(qid) and data.quests[qid].status != Quest.Status.COMPLETE:
			quest = data.quests[qid]
	if quest == null:
		for q in data.quests.values():
			if q.npc_quest_id == npc.npc_quest_id and q.status != Quest.Status.COMPLETE:
				quest = q
				break
	if quest != null:
		var qv := Quest.get_quest_vars(quest.type, quest.object, quest.object2, quest.count)
		if vars is Array:
			for i in range(vars.size()):
				qv[str(i)] = vars[i]
		elif vars is Dictionary:
			qv.merge(vars, true)
		vars = qv
	var message := Quest.lang_lines(path, vars)
	if message.is_empty():
		return
	npc.dialogue = message
	npc.dialogue_index = 0
	npc.dialogue_delay = Types.to_int(pkt[3]) if pkt.size() > 3 else 0
	npc.report_speech_end = true
	player.dialogue_entity = npc
	world.dialogue.show_dialogue()


func quest_alarm(q) -> void:
	if q == null or hud == null:
		return
	if q.status == 0:
		hud.alarm("Quest Found\n%s" % q.summary, 0, "quest")
	elif q.status == 2:
		hud.alarm("Quest Completed\n%s" % q.summary, 0, "quest")


## WC_DAILY_TASKS (gameserver world/dailytasks.js): the Quests window's Daily
## tab, and the alert for a task that just completed.
func on_daily_tasks(d: Array) -> void:
	var just_done: Array = data.set_daily(d)
	if hud == null:
		return
	for t in just_done:
		var title := GameData.tr_lang("DAILY_TASK_COMPLETE")
		var reward := GameData.tr_lang("DAILY_TASK_REWARD", [t.xp, t.gold])
		hud.alarm(title + "\n" + PlayerData.daily_task_text(t) + " - " + reward, 0, "quest")
	# The last of the day's tasks just completed: one more alert, after that
	# task's own (the alarm box shows them in turn).
	if just_done.size() > 0 and data.daily_all_done():
		var left := maxi(0, int(round((data.daily_reset_at - Time.get_ticks_msec()) / 60000.0)))
		var when := "%dh %dm" % [left / 60, left % 60] if left >= 60 else "%dm" % left
		hud.alarm(GameData.tr_lang("DAILY_TASKS_ALL_DONE") + "\n" + GameData.tr_lang("DAILY_TASKS_ALL_DONE_TEXT", [when]), 0, "quest")


## clientcallbacksquest.js onQuest + questSpeech
func on_quest(d: Array) -> void:
	var q: Quest = data.set_quest(d)
	var npc = null
	for n in world.npcs.values():
		if n.npc_quest_id == q.npc_quest_id:
			npc = n
	# Completed with a reward to collect: guide the player back to the quest's
	# NPC until the reward is actually handed over (its QUESTS_REWARD speech,
	# see on_speech()) -- a full inventory keeps it. This includes item
	# hand-ins, whose reward comes on the next talk. Nothing to collect, no
	# trip back.
	if q.status == Quest.Status.COMPLETE and q.has_reward:
		world.quest_return[q.npc_quest_id] = true
	if npc != null:
		world.bubbles.erase(npc.id)
	if npc != null and player.can_interact(npc) and not q.desc.is_empty():
		npc.dialogue = q.desc.duplicate(true)
		npc.dialogue_index = 0
		npc.dialogue_delay = q.delay
		npc.report_speech_end = false
		npc.quest = q
		player.dialogue_entity = npc
		world.dialogue.show_dialogue()
	elif hud:
		var states := ["Quest started", "Quest updated", "Quest complete"]
		hud.add_notification("%s: %s (%s)" % [states[clampi(q.status, 0, 2)], q.summary, q.progress_text()])
		quest_alarm(q)


## WC_STORY: [1, ...] where the player stands with the main story (Story),
## [2, chapter, chapterId, gold] a chapter's reward.
func on_story(d: Array) -> void:
	var type := Types.to_int(d[0])
	if type == 2:
		if hud:
			var text := GameData.tr_lang("STORY_CHAPTER_REWARD", [Story.chapter_title(Types.to_int(d[1]), str(d[2])), Types.to_int(d[3])])
			# tagged: nothing else tells of the reward, so it's shown however late
			hud.alarm(GameData.tr_lang("STORY_CHAPTER_DONE") + "\n" + text, 0, "achievement", null, "chapter")
		return
	if type != 1:
		return
	var prev: Story = world.story
	var story := Story.from_array(d.slice(1))
	world.story = story
	data.quests_changed.emit()
	# An alert for the next step, and when the player reaches the level for it.
	# Not for the first one after logging in: it's in the quest log.
	if prev == null or hud == null or story.mode != Story.Mode.FIND:
		return
	var is_next := prev.npc_quest_id != story.npc_quest_id
	var ready_now := not is_next and prev.level > 0 and story.level == 0
	if is_next or ready_now:
		hud.remove_alarms("story")
		hud.alarm(GameData.tr_lang("STORY_READY" if ready_now else "STORY_TITLE") + "\n" + story.description(), 6000, "quest", null, "story")


## WC_ACHIEVEMENT comes with every step towards one: only a completed one is heard.
func on_achievement(d: Array) -> void:
	if data.set_achievement(d):
		audio.play_sound("achievement")
