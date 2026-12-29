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

class_name ChatCommands
extends WorldModule
## What the player types in the chat box: "/" commands and plain chat. Port of
## client/js/chathandler/chathandlercommands.js.


func say(text: String) -> void:
	text = text.strip_edges()
	if text == "":
		return
	# Admin "/select" with no entity id: select the entity the player has targeted, by sending its id
	# (the server checks the player is an admin and that it's a selectable NPC -- gameserver
	# packets/admincommands.js).
	if text.to_lower() == "/select" and player != null and player.target != null:
		text = "/select %d" % player.target.id
	# a typed /select replaces whatever a click selected (_admin_select_entity())
	if text.to_lower() == "/select" or text.to_lower().begins_with("/select "):
		world.interaction.admin_selected = null
	if _chat_command(text):
		return
	client.send_chat(text.left(256))


## ChatHandler.processSenders(): client side chat commands.
func _chat_command(message: String) -> bool:
	var parts := message.split(" ", false, 5)
	var arg := parts[1] if parts.size() > 1 else ""
	match parts[0]:
		"/warp":
			world.teleport.warp_to(arg, parts[2] if parts.size() > 2 else "", parts[3] if parts.size() > 3 else "")
			return true
		"/party", "/invite":
			_party_command(1, "/invite", arg)
			return true
		"/leader":
			_party_command(3, "/leader", arg)
			return true
		"/leave":
			client.send([Types.Messages.CW_PARTY, 4, null, 0])
			return true
		"/kick":
			_party_command(2, "/kick", arg)
			return true
		"/autopotion":
			actions.auto_potion = int(arg)
			hud.add_notification("Auto potion at %d%% health." % actions.auto_potion if actions.auto_potion > 0 else "Auto potion off.")
			return true
		"/debug":
			# /debug on|off shows or hides the FPS / coordinate readout (no argument toggles it).
			var a := arg.to_lower()
			if a == "on" or a == "off" or a == "":
				hud.set_debug(a == "on" or (a == "" and not hud.is_debug_on()))
				hud.add_notification("Debug info %s." % ("on" if hud.is_debug_on() else "off"))
			else:
				hud.add_notification("Usage: /debug on|off")
			return true
		"/id":
			var e = world.player_input.hover
			if e:
				hud.add_notification("entity name: %s, id: %d, kind: %d, x: %d, y: %d" % [e.ename, e.id, e.kind, e.x, e.y])
			return true
	var lower := message.to_lower()
	if lower == "/guild" or lower.begins_with("/guild ") or message.begins_with("/g ") or lower.begins_with("guild:"):
		_guild_command(message)
		return true
	# Anything else goes to the server as typed: "/w <player> <message>", "// <text>"
	# and "/// <text>" (gameserver worldactionhandler.js puts the sender's name in
	# those), and commands neither side knows, which the server answers.
	return false


func _party_command(action: int, command: String, player_name: String) -> void:
	if player_name == "":
		hud.add_notification("Usage: %s <player>" % command)
	else:
		client.send([Types.Messages.CW_PARTY, action, player_name, 0])


func send_guild(action: int, text = null, num = null) -> void:
	client.send([Types.Messages.CW_GUILD, action, text, num])


## /guild create|invite|accept|decline|kick|leader|leave, /g and guild: chat
## (gameserver guildhandler.js checks every rule and answers).
func _guild_command(message: String) -> void:
	if message.to_lower().begins_with("guild:") or message.begins_with("/g "):
		var text := message.substr(6 if message.to_lower().begins_with("guild:") else 3).strip_edges()
		if text == "":
			return
		if data.has_guild():
			send_guild(7, text.left(256))
		else:
			hud.add_notification("You are not in a guild.")
		return
	var rest := message.substr(6).strip_edges()
	var sp := rest.find(" ")
	var sub := (rest if sp < 0 else rest.substr(0, sp)).to_lower()
	var arg := "" if sp < 0 else rest.substr(sp + 1).strip_edges()
	var first := arg.split(" ", false)[0] if arg != "" else ""
	match sub:
		"create":
			if arg != "":
				send_guild(1, arg)
			else:
				hud.add_notification("Usage: /guild create <name>")
		"invite", "kick", "leader":
			if first == "":
				hud.add_notification("Usage: /guild %s <player>" % sub)
			else:
				send_guild({"invite": 2, "kick": 5, "leader": 6}[sub], first)
		"leave":
			send_guild(4)
		"accept", "decline":
			var answer := "no" if sub == "decline" else arg.to_lower()
			if answer != "yes" and answer != "no":
				hud.add_notification("Usage: /guild accept yes|no")
			elif not data.has_guild_invite():
				hud.add_notification("You have no guild invite, or it has expired.")
			else:
				data.guild_invite_at = 0
				send_guild(3, null, 1 if answer == "yes" else 0)
		_:
			hud.add_notification(GameData.tr_lang("GUILD_USAGE"))
