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

class_name GameClient
extends ServerConnection
## The connection to the game (world) server: the login handshake and what the
## player sends. What the server's other messages do is in
## world/callbacks/; which function handles which one is in game_messages.gd.
## Port of client/js/gameclient/gameclient.js and gameclientsend.js.

signal connected
signal disconnected(reason: String)
signal server_error(text: String)

var _login: Array = []          # [playername, hash], from the user server (UC_WORLD_READY)


func _init() -> void:
	log_name = "game"
	handlers = {
		Types.Messages.BI_SYNCTIME: _on_sync_time,
		Types.Messages.WC_VERSION: _on_version,
		Types.Messages.WC_ERROR: _on_server_error,
		Types.Messages.WC_CLIENTDATA: ClientData.on_message,
	}


func connect_to_server(url: String, playername: String, player_hash: String) -> void:
	_login = [playername, player_hash]
	open(url)


## By field (Packets).
func _read(type: int, data: Array):
	return Packets.read(type, data)


func _on_connected() -> void:
	# our shared data version, before the login: the game server pushes its files
	# if they're another version (ClientData)
	ClientData.send_hello(self)
	send_login_player(_login[0], _login[1])
	send_sync_time(Game.unix_ms())
	connected.emit()


func _connect_error_text(reason: String) -> String:
	return "Could not connect to the game server (%s)" % reason


func _on_failed(message: String) -> void:
	disconnected.emit(message)


func _on_version(data: Array) -> void:
	var problem := version_problem(data[0])
	if problem != "":
		server_error.emit(problem)


## WC_ERROR: a lang.json key ("USER_BANNED", ...). The server closes the
## connection right after each one, so it's also kept as the reason for that.
func _on_server_error(p: Dictionary) -> void:
	disconnect_reason = GameData.tr_lang(p.text)
	server_error.emit(disconnect_reason)


# ------------------------------------------------------------------ senders
# Port of gameclient/gameclientsend.js (only what the core client needs,
# plus a few simple extras so future UI passes can reuse them).

func send_sync_time(date: int) -> void:
	send([Types.Messages.BI_SYNCTIME, date])


func send_login_player(playername: String, player_hash: String) -> void:
	send([Types.Messages.CW_LOGIN_PLAYER, playername, player_hash])


func send_move_entity(entity, action: int) -> void:
	send([Types.Messages.CW_MOVE, Game.world_time(), entity.id, action,
		entity.orientation, entity.x, entity.y])


func send_move_path(entity, path: Array) -> void:
	var simple: Array = []
	for n in path:
		simple.append([int(n[0]), int(n[1])])
	send([Types.Messages.CW_MOVEPATH, Game.world_time(), entity.id,
		Types.orientation_between(path[0][0], path[0][1], path[1][0], path[1][1]),
		1 if entity.interrupted else 0, simple])


func send_attack(player, target, skill_id: int) -> void:
	send([Types.Messages.CW_ATTACK, Game.world_time(), target.id, player.orientation, skill_id])


func send_chat(text: String) -> void:
	text = Types.strip_chat(text).strip_edges()
	if text != "":
		send([Types.Messages.CW_CHAT, text])


func send_teleport_map(map_id: int, status: int, x: int, y: int, portal_id: int) -> void:
	send([Types.Messages.CW_TELEPORT_MAP, map_id, status, x, y, portal_id])


func send_who(ids: Array) -> void:
	send([Types.Messages.CW_WHO, ids])


func send_who_request() -> void:
	send([Types.Messages.CW_REQUEST, 3])


func send_player_revive() -> void:
	send([Types.Messages.CW_REQUEST, 1])


func send_talk_to_npc(type: int, npc_id: int) -> void:
	send([Types.Messages.CW_TALKTONPC, type, npc_id])


func send_quest(entity_id: int, quest_id: int, status: int) -> void:
	send([Types.Messages.CW_QUEST, entity_id, quest_id, status])


func send_loot_move(item) -> void:
	send([Types.Messages.CW_LOOT, item.id, item.x, item.y])


func send_harvest(x: int, y: int) -> void:
	send([Types.Messages.CW_HARVEST, x, y])


func send_harvest_entity(entity) -> void:
	send([Types.Messages.CW_USE_NODE, entity.id])


func send_config(arr: Array) -> void:
	send([Types.Messages.CW_CONFIG, arr])


func send_item_slot(data: Array) -> void:
	send([Types.Messages.CW_ITEMSLOT] + data)


func send_add_stat(stat_type: int, points: int) -> void:
	send([Types.Messages.CW_STATADD, stat_type, points])
