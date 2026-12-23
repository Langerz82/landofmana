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

class_name GameDialogue
extends WorldModule
## The conversation with an NPC, one line at a time. Port of
## client/js/game/gamedialogue.js.

var _delay = null               # Game.Delay until the next line


func show_dialogue() -> void:
	var p := player
	var e = p.dialogue_entity
	if _delay:
		_delay.cancel()
	# hasFinished()
	if hud:
		hud.hide_dialogue()
	if e != null and is_instance_valid(e):
		var prev_i: int = e.dialogue_index - 1
		if prev_i >= 0 and audio:
			audio.play_sound("npc-end")
		world.bubbles.erase(e.id)
		world.bubbles.erase(p.id)
		if e.dialogue_index >= e.dialogue.size():
			# Quest offers are activated by the gameserver when the dialogue
			# ends; reporting the end of server speech only matters if the
			# player skipped ahead of the server's timer. No quest id -- the
			# server accepts the offer pending for this NPC, or ignores it.
			if e.get("report_speech_end"):
				client.send_quest(e.id, 0, 1)
				e.report_speech_end = false
			# questhandler.handleQuest(entity.quest): "Quest Found/Completed".
			if e.get("quest") != null and hud:
				world.callbacks.quest.quest_alarm(e.quest)
				e.quest = null
			e.dialogue_index = 0
			p.dialogue_entity = null
			return
	else:
		p.dialogue_entity = null
		return
	# createMessage()
	var line = e.dialogue[e.dialogue_index]
	var speaker = e if int(line[0]) == 0 else p
	var text := str(line[1])
	world.texts.bubble(speaker, text)
	world.tutorial.on_talk_to(e)   # talking to the beginner NPC ends the welcome tips
	if audio:
		audio.play_sound("npc")
	if hud:
		var who: String = ("[NPC] " + speaker.ename) if speaker == e else p.ename
		hud.add_chat(who, text, Color(1, 1, 0))
		hud.show_dialogue(speaker.ename, text, speaker)
	e.dialogue_index += 1
	# Per-line delay: the server's, when it sent one, else the default.
	var delay_ms: int = e.dialogue_delay if e.get("dialogue_delay") else Types.DIALOGUE_DELAY_DEFAULT
	_delay = Game.after(delay_ms, show_dialogue)
