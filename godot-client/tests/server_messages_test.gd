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
## What the player sees and hears of the server's messages, and what the chat box
## sends. The messages and what must come of them are in shared/test/
## servermessages.json, which the web client is checked with too (see
## gameserver/test/net/servermessages.test.js). Needs no server.
## Run: godot --headless res://tests/server_messages_test.tscn

const SITUATIONS := "res://../shared/test/servermessages.json"


class FakeClient extends GameClient:
	var sent: Array = []

	func send(message: Array) -> void:
		sent.append(message)


class FakeQueries extends EntityQueries:
	func is_visible_entity(_e, _extra := 0) -> bool:
		return false


class FakePlayer extends Player:
	var deaths := 0

	func die() -> void:
		is_dying = true
		deaths += 1


class FakeHud:
	var lines: Array = []

	func add_chat(who: String, text: String, _color := Color.WHITE) -> void:
		lines.append(who + ": " + text if who != "" else text)

	func add_notification(text: String) -> void:
		lines.append(text)

	func update_bars(_p) -> void:
		pass


class FakeAudio:
	var played: Array = []

	func play_sound(sound: String) -> void:
		played.append(sound)


var ok := true


func _ready() -> void:
	for s in JSON.parse_string(FileAccess.get_file_as_string(ProjectSettings.globalize_path(SITUATIONS))):
		var world := make_world(s.bob)
		var bob: FakePlayer = world.entities[2]
		var completed := [0]
		world.data.achievement_completed.connect(func(_a): completed[0] += 1)
		var handlers := GameMessages.for_world(world)
		for m in s.messages:
			handlers[int(m[0])].call(m.slice(1))
		var st := bob.stats
		check("Bob " + s.name, {
			"bob": [st.hp, st.hpMax, st.ep, st.epMax], "died": bob.deaths,
			"texts": world.infos.map(func(i): return i.text), "chat": world.hud.lines, "completed": completed[0]
		}, s.expect)
		check("  its sounds", world.audio.played.filter(func(n): return n != "chat"), ["achievement"] if s.expect.completed > 0 else [])
		free_world(world)

	var world := make_world({"hp": 300, "hpMax": 300, "ep": 300, "epMax": 300, "dead": false})
	for text in ["/invite", "/kick Bob", "// hello", "<>", "/typo"]:
		world.commands.say(text)
	check("chat is sent as typed, and a command not without a name", world.client.sent, [
		[Types.Messages.CW_PARTY, 2, "Bob", 0], [Types.Messages.CW_CHAT, "// hello"], [Types.Messages.CW_CHAT, "/typo"]])
	check("how to use /invite", world.hud.lines, ["Usage: /invite <player>"])
	free_world(world)
	get_tree().quit(0 if ok else 1)


## A world with the player (1) and Bob (2), who has `points`.
func make_world(points: Dictionary) -> World:
	var world := World.new()
	world.client = FakeClient.new()
	world.hud = FakeHud.new()
	world.audio = FakeAudio.new()
	world.queries.free()
	world.queries = FakeQueries.new()
	world.queries.world = world
	world.add_child(world.queries)
	for id in [1, 2]:
		var p := FakePlayer.new()
		p.id = id
		p.ename = "Viewer" if id == 1 else "Bob"
		p.stats = {"hp": points.hp, "hpMax": points.hpMax, "ep": points.ep, "epMax": points.epMax, "exp": {}}
		p.is_dead = points.dead
		world.entities[id] = p
	world.player = world.entities[1]
	return world


func free_world(world: World) -> void:
	for p in world.entities.values():
		p.free()
	world.client.free()
	world.free()


func check(what: String, got, want) -> void:
	# (the file's numbers are read as floats)
	var plain := func(v) -> String: return JSON.stringify(JSON.parse_string(JSON.stringify(v)))
	var same: bool = plain.call(got) == plain.call(want)
	ok = ok and same
	print("PASS " if same else "FAIL ", what, "" if same else ": %s, not %s" % [got, want])
