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

extends Node
## ServerConnection, GameClient and UserClient without a server: reading
## messages, and what the player is told when a connection ends.
## Run: godot --headless res://tests/connection_test.tscn

var fails := 0


func check(what: String, ok: bool, detail := "") -> void:
	print("PASS " if ok else "FAIL ", what, "  " + detail if detail != "" else "")
	if not ok:
		fails += 1


## A UserClient whose messages and errors are kept in `log`.
func user_client(log: Array) -> UserClient:
	var uc := UserClient.new()
	add_child(uc)
	uc.error.connect(func(t): log.append(["error", t]))
	uc.info.connect(func(c): log.append(["info", c]))
	return uc


## A server on this computer that takes the WebSocket and then says `greeting`
## (nothing if empty): what the client makes of it, `late` ms later.
func answer_to(greeting: Array, late: int) -> Array:
	var tcp := TCPServer.new()
	tcp.listen(0, "127.0.0.1")
	var log: Array = []
	var sio := SocketIOClient.new()
	add_child(sio)
	sio.connected.connect(func(): log.append("connected"))
	sio.disconnected.connect(func(r): log.append("disconnected: " + r))
	sio.connect_error.connect(func(r): log.append("error: " + r))
	sio.connect_to("http://127.0.0.1:%d" % tcp.get_local_port())
	var peer := WebSocketPeer.new()
	var accepted := false
	var greeted := false
	for frame in range(120):
		await get_tree().process_frame
		if not accepted and tcp.is_connection_available():
			peer.accept_stream(tcp.take_connection())
			accepted = true
		if accepted:
			peer.poll()
		if not greeted and peer.get_ready_state() == WebSocketPeer.STATE_OPEN:
			greeted = true
			for text in greeting:
				peer.send_text(text)
		if frame == 60:
			sio._started_at -= late
	sio.queue_free()
	return log


## The next answer to a request for a file must not be the timeout of an earlier
## request for it.
func ask_twice() -> Array:
	var asked: Array = []
	var answers: Array = []
	var server := RefCounted.new()
	server.set_script(preload("res://tests/connection_test_server.gd"))
	server.sent = asked
	var before = ClientData._client
	ClientData._client = server
	var ask := func(): answers.append(await ClientData._request_file("maps/test.json"))
	Engine.time_scale = 50.0   # the timeout is a minute
	ask.call()
	ClientData.on_message([1, "", "maps/test.json", "one"])
	await get_tree().create_timer(40.0).timeout
	ask.call()
	await get_tree().create_timer(30.0).timeout   # past the first one's timeout
	ClientData.on_message([1, "", "maps/test.json", "two"])
	ask.call()
	await get_tree().create_timer(70.0).timeout   # and this one isn't answered
	Engine.time_scale = 1.0
	ClientData._client = before
	return [asked.size(), answers.map(func(a): return a.text if a.ok else "failed")]


## What the player is told when the server closes the connection after `messages`.
func closed_after(messages: Array) -> String:
	var log: Array = []
	var uc := user_client(log)
	for m in messages:
		uc._receive("1" + JSON.stringify(m))
	uc._on_disconnected("transport close")
	uc.queue_free()
	return str(log[-1][1]) if not log.is_empty() and log[-1][0] == "error" else ""


func _ready() -> void:
	var U := Types.UserMessages
	var M := Types.Messages

	# ---- reading messages
	var got: Array = []
	var c := ServerConnection.new()
	add_child(c)
	c.on(901, func(d): got.append(d))
	c._receive('1[901,"a",2]')
	check("one message", got == [["a", 2.0]], str(got))
	got.clear()
	c._receive('1[[901,1],[901,2]]')
	check("several messages in one", got == [[1.0], [2.0]], str(got))
	got.clear()
	c._receive("901,5,x")
	check("comma-separated message", got == [["5", "x"]], str(got))
	got.clear()
	var zipped := JSON.stringify([901, "z"]).to_utf8_buffer().compress(FileAccess.COMPRESSION_GZIP)
	c._receive("2" + Marshalls.raw_to_base64(zipped))
	check("gzipped message", got == [["z"]], str(got))
	got.clear()
	for bad in ["", "1", "1{", "1{}", "1[]", "1[[]]", "1[902]"]:
		c._receive(bad)
	check("broken and unknown messages are skipped", got.is_empty(), str(got))
	c.close()
	c._receive("1[901,1]")
	check("nothing is read after close()", got.is_empty(), str(got))

	# ---- why a connection ended
	var generic := GameData.tr_lang("DISCONNECT_SERVER_REASON", ["transport close"])
	check("no reason known: the socket's", closed_after([]) == generic)
	for code in UserClient.CLOSE_REASONS:
		check("closed after " + code, closed_after([[U.UC_ERROR, code]]) == GameData.tr_lang(UserClient.CLOSE_REASONS[code]))
	for code in UserClient.LOCKED_OUT_REASONS:
		check("locked out by " + code, closed_after([[U.UC_ERROR, code, 0]]) == GameData.tr_lang(UserClient.LOCKED_OUT_REASONS[code]))
		check(code + " with tries left isn't a lockout", closed_after([[U.UC_ERROR, code, 2]]) == generic)
	check("timed out", closed_after([[U.UC_ERROR, "timeout"]]) == GameData.tr_lang("DISCONNECT_TIMEOUT"))
	check("a later message clears the reason", closed_after([[U.UC_ERROR, "servererror"], [U.UC_NOTICE, "hi"]]) == generic)

	var log: Array = []
	var uc := user_client(log)
	uc._receive("1" + JSON.stringify([U.UC_ERROR, "maxplayers"]))
	check("maxplayers is an answer, not a lost connection", log == [["info", "maxplayers"]], str(log))
	log.clear()
	uc.close()
	uc._on_disconnected("io client disconnect")
	check("leaving on purpose is no error", log.is_empty(), str(log))

	# ---- the game server
	log.clear()
	var gc := GameClient.new()
	add_child(gc)
	gc.server_error.connect(func(t): log.append(["server", t]))
	gc.disconnected.connect(func(t): log.append(["disconnected", t]))
	gc._receive("1" + JSON.stringify([M.WC_VERSION, Config.get_version()]))
	check("same version: nothing said", log.is_empty(), str(log))
	gc._receive("1" + JSON.stringify([M.WC_VERSION, Config.get_version() + 1]))
	check("other version: told to update", log.size() == 1 and log[0][0] == "server", str(log))
	log.clear()
	gc._receive("1" + JSON.stringify([M.WC_ERROR, "USER_BANNED"]))
	gc._on_disconnected("transport close")
	var banned := GameData.tr_lang("USER_BANNED")
	check("WC_ERROR is the reason for the close after it", log == [["server", banned], ["disconnected", banned]], str(log))

	# ---- the handshake
	var hello := ['0{"sid":"a","pingInterval":25000}', '40{"sid":"b"}']
	log = await answer_to(hello, 20000)
	check("a server that answers", log == ["connected"], str(log))
	log = await answer_to([], 0)
	check("one that hasn't answered yet", log.is_empty(), str(log))
	log = await answer_to([], 20000)
	check("one that never answers", log == ["error: timeout"], str(log))
	log = await answer_to([hello[0]], 20000)
	check("one that stops halfway", log == ["error: timeout"], str(log))
	log = await answer_to([hello[0], '44{"message":"no"}'], 20000)
	check("one that refuses", log == ['error: {"message":"no"}'], str(log))

	# ---- files asked for (client_data.gd)
	var asked := await ask_twice()
	check("a file asked for again", asked == [3, ["one", "two", "failed"]], str(asked))

	print("connection_test: %d failures" % fails)
	get_tree().quit(1 if fails > 0 else 0)
