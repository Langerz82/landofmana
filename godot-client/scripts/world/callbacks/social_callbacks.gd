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


func on_chat(p: Dictionary) -> void:
	var msg: String = p.text
	if msg.begins_with("/") and hud:
		# ChatHandler.processRecievers(). The server puts the sender's name in these
		# two. Any other "/" line is shown like normal chat, with the name of who sent it.
		if msg.begins_with("// "):
			hud.add_chat("", msg.substr(3), Color("#00BFFF"))
			return
		if msg.begins_with("///"):
			hud.add_chat("", msg.substr(3).strip_edges(), Color("#FFA500"))
			return
	var e = entities.get(p.id)
	if e != null:
		if world.queries.is_visible_entity(e) and not CrazySDK.disable_chat:
			world.texts.bubble(e, msg)
		if hud:
			hud.add_chat(e.ename, msg, Color(1, 1, 0))
	elif hud:
		# not in view (e.g. on another map): the server sends the name
		hud.add_chat(p.name, msg, Color(0.65, 1, 0.98))
	if audio and not CrazySDK.disable_chat:
		audio.play_sound("chat")


func on_notify(p: Dictionary) -> void:
	var group: String = p.group
	var text: String = p.text
	var vars: Array = p.vars
	# The server telling us whether admin mode is on (gameserver player.js sendAdminMode()): not a
	# chat message.
	if group == "ADMIN_MODE":
		# kept on the world, not the player, so it holds whenever the player is created
		world.admin_mode = not vars.is_empty() and Types.to_int(vars[0]) == 1
		if hud:
			hud.set_keep_chat(world.admin_mode)
		return
	if group == "NPC_NO_QUESTS":
		# gameserver PlayerQuests.sendNpcQuestState()
		world.npc_no_quests.clear()
		for id in vars:
			world.npc_no_quests[Types.to_int(id)] = true
		return
	if group == "QUEST_REWARDS_PENDING":
		# At login: NPCs holding a quest reward we haven't collected yet
		# (gameserver PlayerQuests.sendPendingRewards()) -- go back to them.
		for id in vars:
			world.quest_return[Types.to_int(id)] = true
		return
	# Tutorial tips from the server (gameserver tutorial.js): a lang key.
	if group == "TUTORIAL":
		world.tutorial.show_tip(text, str(vars[0]) if not vars.is_empty() else "")
		return
	var msg := GameData.tr_lang(text)
	if not vars.is_empty():
		msg = Types.format(msg, vars)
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


func on_guild(p: Dictionary) -> void:
	if p.kind == 3:
		if hud:
			hud.add_chat("[Guild] " + p.sender, p.text, Color(0.47, 1, 0.55))
		if audio and not CrazySDK.disable_chat:
			audio.play_sound("chat")
	elif p.kind == 1:
		data.set_guild(p.id, p.name, p.members)
	elif p.kind == 2:
		data.invite_to_guild(p.name, p.inviter)


func on_party(p: Dictionary) -> void:
	if p.kind == 1:
		data.set_party(p.members)
	elif p.kind == 2:
		var e = entities.get(p.id)
		data.party_invite.emit(e.ename if e != null else p.name)
