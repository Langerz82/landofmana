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
## sends: no "miss" without an attack, the achievement sound only for a completed
## one, made-up "/" lines shown with their sender. Needs no server.
## Run: godot --headless res://tests/server_messages_test.tscn


class FakeClient extends GameClient:
	var sent: Array = []

	func send(message: Array) -> void:
		sent.append(message)


class FakeHud:
	var lines: Array = []

	func add_chat(who: String, text: String, _color := Color.WHITE) -> void:
		lines.append([who, text])

	func add_notification(text: String) -> void:
		lines.append(["", text])

	func update_bars(_p) -> void:
		pass


class FakeAudio:
	var played: Array = []

	func play_sound(sound: String) -> void:
		played.append(sound)


var ok := true


func _ready() -> void:
	var world := World.new()
	var client := FakeClient.new()
	var hud := FakeHud.new()
	var audio := FakeAudio.new()
	world.client = client
	world.hud = hud
	world.audio = audio
	world.player = Player.new()
	world.player.id = 1
	world.player.ename = "Me"
	world.player.stats = {"hp": 300, "hpMax": 300, "ep": 100, "epMax": 100, "exp": {}}
	world.entities = {1: world.player}
	var texts := func() -> Array:
		var shown := world.infos.map(func(i): return i.text)
		world.infos.clear()
		return shown

	world.callbacks.combat.on_change_points([1, 620, 620, 0, 150, 160, 0])
	check("a level-up isn't a miss", texts.call(), [])
	check("it sets the new maximum", [world.player.stats.hp, world.player.stats.hpMax], [620, 620])
	world.callbacks.combat.on_damage([1, 1, 1, 0, 620, 620, 0, 150, 160, 0, 0])
	check("nor is damage that isn't an attack", texts.call(), [])
	world.callbacks.combat.on_damage([1, 1, 1, 0, 620, 620, 0, 150, 160, 0, 1])
	check("an attack that took nothing is", texts.call(), ["miss"])

	audio.played.clear()
	world.callbacks.quest.on_achievement([0, 1, 0, 0, 0, 5, 1000])
	check("progress is silent", audio.played, [])
	world.callbacks.quest.on_achievement([0, 1, 0, 0, 0, 1000, 1000])
	check("a completed achievement is heard", audio.played, ["achievement"])

	world.callbacks.social.on_chat([9, "world", "/1 [SERVER] hello", "Mallory"])
	world.callbacks.social.on_chat([9, "world", "// Mallory: hello", "Mallory"])
	check("a made-up line has its sender's name", hud.lines, [["Mallory", "/1 [SERVER] hello"], ["", "Mallory: hello"]])

	hud.lines.clear()
	for text in ["/invite", "/kick Bob", "// hello", "<>", "/typo"]:
		world.commands.say(text)
	check("sent as typed, and not without a name", client.sent, [
		[Types.Messages.CW_PARTY, 2, "Bob", 0], [Types.Messages.CW_CHAT, "// hello"], [Types.Messages.CW_CHAT, "/typo"]])
	check("how to use /invite", hud.lines, [["", "Usage: /invite <player>"]])

	world.player.free()
	client.free()
	world.free()
	get_tree().quit(0 if ok else 1)


func check(what: String, got: Array, want: Array) -> void:
	var same := got == want
	ok = ok and same
	print("PASS " if same else "FAIL ", what, "" if same else ": %s, not %s" % [got, want])
