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

class_name SocialCallbacks
extends WorldModule
## Chat, notices, parties and guilds. Port of
## client/js/clientcallback/clientcallbackssocial.js.


func on_chat(d: Array) -> void:
	var id := Types.to_int(d[0])
	var msg := str(d[2]) if d.size() > 2 else ""
	if msg.begins_with("/") and hud:
		# ChatHandler.processRecievers()
		if msg.begins_with("/rn "):
			hud.add_chat("", msg.substr(4), Color(1, 1, 0))
			return
		if msg.begins_with("/1 "):
			hud.add_chat("", msg.substr(3), Color.WHITE)
			return
		if msg.begins_with("// "):
			hud.add_chat("", msg.substr(3), Color("#00BFFF"))
			return
		if msg.begins_with("///"):
			hud.add_chat("", msg.substr(3).strip_edges(), Color("#FFA500"))
			return
	var e = entities.get(id)
	if e != null:
		if world.queries.is_visible_entity(e) and not CrazySDK.disable_chat:
			world.texts.bubble(e, msg)
		if hud:
			hud.add_chat(e.ename, msg, Color(1, 1, 0))
	elif hud:
		# not in view (e.g. on another map): the server sends the name
		hud.add_chat(str(d[3]) if d.size() > 3 else str(d[1]), msg, Color(0.65, 1, 0.98))
	if audio and not CrazySDK.disable_chat:
		audio.play_sound("chat")


func on_notify(pkt: Array) -> void:
	# The server telling us whether admin mode is on (gameserver player.js sendAdminMode()): not a
	# chat message.
	if pkt.size() > 0 and str(pkt[0]) == "ADMIN_MODE":
		# kept on the world, not the player, so it holds whenever the player is created
		world.admin_mode = pkt.size() > 2 and Types.to_int(pkt[2]) == 1
		if hud:
			hud.set_keep_chat(world.admin_mode)
		return
	if pkt.size() > 0 and str(pkt[0]) == "NPC_NO_QUESTS":
		# gameserver PlayerQuests.sendNpcQuestState(): [group, "", npcQuestId...]
		world.npc_no_quests.clear()
		for i in range(2, pkt.size()):
			world.npc_no_quests[Types.to_int(pkt[i])] = true
		return
	if pkt.size() > 0 and str(pkt[0]) == "QUEST_REWARDS_PENDING":
		# At login: NPCs holding a quest reward we haven't collected yet
		# (gameserver PlayerQuests.sendPendingRewards()) -- go back to them.
		for i in range(2, pkt.size()):
			world.quest_return[Types.to_int(pkt[i])] = true
		return
	var d := pkt.duplicate()
	var group := str(d.pop_front())
	var text := str(d.pop_front())
	# Tutorial tips from the server (gameserver tutorial.js): a lang key.
	if group == "TUTORIAL":
		world.tutorial.show_tip(text, str(d[0]) if d.size() > 0 else "")
		return
	var msg := GameData.tr_lang(text)
	if not d.is_empty():
		msg = Types.format(msg, d)
	if group.begins_with("GLOBAL"):
		if hud:
			hud.announce(text, 10000)
		return
	if group.begins_with("NOTICE"):
		if hud:
			hud.announce(msg, 10000)
		return
	if hud:
		if (group.begins_with("SHOP") or group.begins_with("INVENTORY")) and hud.shop_window_open():
			hud.notify(msg)
		hud.add_notification(msg)


func on_guild(d: Array) -> void:
	if d.size() >= 3 and Types.to_int(d[0]) == 3:
		if hud:
			hud.add_chat("[Guild] " + str(d[1]), str(d[2]), Color(0.47, 1, 0.55))
		if audio and not CrazySDK.disable_chat:
			audio.play_sound("chat")
		return
	data.apply_guild(d)


func _party_names(d: Array) -> Array:
	# WC_PARTY type 2 carries the inviter's entity id - turn it into a name.
	if d.size() > 1 and Types.to_int(d[0]) == 2:
		var e = entities.get(Types.to_int(d[1]))
		return [2, e.ename if e != null else str(d[2] if d.size() > 2 else d[1])]
	return d


func on_party(d: Array) -> void:
	data.apply_party(_party_names(d))
