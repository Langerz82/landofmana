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

class_name NpcGuide
extends WorldModule
## Which NPCs have something for the player: the guide arrows and name colours
## that the Overlay draws.


## npc_quest_ids of the NPCs the player should return to (guide arrows):
## a quest of theirs with an uncollected reward (quest_return), or a
## collect-items quest whose items are all gathered and only need handing in.
func quest_return_ids() -> Dictionary:
	var ids := world.quest_return.duplicate()
	# A story NPC that still has to say who to see next.
	if world.story != null and world.story.mode == Story.Mode.RETURN:
		ids[world.story.npc_quest_id] = true
	if data:
		for q in data.quests.values():
			if q.type == Quest.QuestType.GETITEMKIND and q.status != Quest.Status.COMPLETE \
					and q.object2 != null and int(q.object2.count) > 0 and q.count >= int(q.object2.count):
				ids[q.npc_quest_id] = true
	return ids


## An NPC's quest state for the guide arrows / name colour:
##   "return"    -- go back to it (quest done / items to hand in)
##   "story"     -- the main story leads to it
##   "available" -- it has a new quest for the player
##   "none"      -- its quest is in progress, or nothing more for us
## `returns` (quest_return_ids()) can be passed in when already computed.
func npc_guide_state(npc, returns = null) -> String:
	var qid: int = npc.npc_quest_id
	var r: Dictionary = returns if returns != null else quest_return_ids()
	if r.has(qid):
		return "return"
	if world.npc_no_quests.has(qid):
		return "none"
	if data:
		for q in data.quests.values():
			if q.npc_quest_id == qid and q.status != Quest.Status.COMPLETE:
				return "none"
	return "story" if world.story != null and world.story.leads_to(qid) else "available"
