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

class_name ServerConnection
extends Node
## One connection to a server: opening it, reading and sending messages, handing
## each one to its handler, and saying why when it goes wrong. UserClient
## (login, characters) and GameClient (the world) extend it. The other end is
## shared/server/ws/wsbase.js. Port of client/js/net/connection.js and
## version.js.
##
## A subclass fills `handlers` and overrides _on_connected() and _on_failed().

var sio: SocketIOClient
## Message type -> Callable(data); data is the message without its type, as _read()
## returns it.
var handlers: Dictionary = {}
## Why the server is about to close this connection, when it said so: shown
## instead of the vaguer reason the socket gives.
var disconnect_reason := ""
## Set when the server says the player was inactive for too long.
var timed_out := false
## Set by close(): losing the connection is then no error.
var closing := false
var log_name := "server"        # in the --log-packets lines


func _ready() -> void:
	sio = SocketIOClient.new()
	sio.name = "Socket"
	add_child(sio)
	sio.connected.connect(_on_connected)
	sio.disconnected.connect(_on_disconnected)
	sio.connect_error.connect(_on_connect_error)
	sio.message_received.connect(_receive)


## Handle one more message type: for a window or test that asks for its own
## (the rest are in game_messages.gd and UserClient).
func on(type: int, callable: Callable) -> void:
	handlers[type] = callable


func open(url: String) -> void:
	sio.connect_to(url)


## Leaves on purpose, so no error is shown.
func close() -> void:
	closing = true
	sio.disconnect_from_server()


func send(message: Array) -> void:
	if not sio.is_connected_to_server():
		return
	if Config.log_packets:
		print("[%s] send " % log_name, JSON.stringify(message))
	sio.send_message(PacketCodec.encode(message))


func _receive(text: String) -> void:
	if closing:
		return
	if Config.log_packets:
		print("[%s] recv " % log_name, text.left(300))
	for message in PacketCodec.decode(text):
		_dispatch(message)


func _dispatch(message: Array) -> void:
	if message.is_empty():
		return
	var type := Types.to_int(message.pop_front())
	var handler: Callable = handlers.get(type, Callable())
	if handler.is_valid():
		handler.call(_read(type, message))
	else:
		push_warning("Unknown message type %d from the %s server" % [type, log_name])


## What a handler gets of a message, from what came after its type.
func _read(_type: int, data: Array):
	return data


## BI_SYNCTIME, from either server.
func _on_sync_time(data: Array) -> void:
	Game.set_world_time(Types.to_int(data[0]), Types.to_int(data[1]))


## "" if this client is the version a server wants (UC_VERSION, WC_VERSION),
## else what to tell the player.
func version_problem(server_version) -> String:
	var version := Types.to_int(server_version)
	if version == Config.get_version():
		return ""
	return "Please download the new version of Land Of Mana.\n(client %d, server %d)" % [Config.get_version(), version]


# ---------------------------------------------------------- when it goes wrong

func _on_connect_error(reason: String) -> void:
	if not closing:
		_on_failed(_connect_error_text(reason))


func _on_disconnected(reason: String) -> void:
	if closing:
		return
	# The socket's own reason ("transport close", ...) is only shown when
	# nothing better is known.
	var message := ""
	if disconnect_reason != "":
		message = disconnect_reason
	elif timed_out:
		message = GameData.tr_lang("DISCONNECT_TIMEOUT")
	elif reason != "":
		message = GameData.tr_lang("DISCONNECT_SERVER_REASON", [reason])
	else:
		message = GameData.tr_lang("DISCONNECT_LOST")
	disconnect_reason = ""
	_on_failed(message)


func _connect_error_text(reason: String) -> String:
	return "%s\n(%s)" % [GameData.tr_lang("CONNECT_ERROR"), reason]


func _on_connected() -> void:
	pass


## The connection couldn't be made or was lost; `message` is for the player.
func _on_failed(_message: String) -> void:
	pass
