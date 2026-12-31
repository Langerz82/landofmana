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
## The alarm box: an alert taken away by an NPC dialogue comes back for the time it
## had left, not after every dialogue, and a tip isn't queued twice.
## Run: godot --headless res://tests/alarm_test.tscn

var hud: Hud
var shown: Array = []
var _was_up := false


func _process(_d: float) -> void:
	var up := hud != null and hud.is_alarm_showing()
	if up and not _was_up:
		shown.append(hud.alarms._alarm_text.text)
	_was_up = up


func wait(ms: int) -> void:
	await get_tree().create_timer(ms / 1000.0).timeout


## The alert showing has been up for `ms`: a short dialogue takes it away.
func talk_after(ms: int) -> void:
	while not hud.is_alarm_showing():
		await get_tree().process_frame
	await wait(ms)
	hud.dialogue.box.visible = true
	await wait(200)
	hud.dialogue.box.visible = false


func tip() -> void:
	hud.alarm("Tutorial\ntip", 3000, "quest", null, "tutorial")


func _ready() -> void:
	hud = Hud.new()
	add_child(hud)
	hud.alarms.build(hud.ui_root)   # normally built with the rest of the game's UI
	var ok := true

	tip()
	tip()   # still waiting: not queued twice
	await talk_after(2000)   # up for most of its 3s: done with
	await wait(4000)
	ok = check("read, so it doesn't come back", ["tip"]) and ok

	tip()
	await talk_after(500)
	await talk_after(500)
	await talk_after(1000)   # 2s of its 3s by now
	await wait(4000)
	ok = check("cut short, so it does", ["tip", "tip", "tip"]) and ok

	# Quest steps (gameserver tutorial.js): a new one's tip takes away the last one's
	# still waiting, not the one showing or a tip on its own.
	var world := World.new()
	world.hud = hud
	var tip_from_server := func(key: String, part: Array = []) -> void:
		world.callbacks.social.on_notify({"group": "TUTORIAL", "text": key, "vars": part})
	tip_from_server.call("TUTORIAL_GUIDE_GOLD", ["STEP"])
	while not hud.is_alarm_showing():
		await get_tree().process_frame
	tip_from_server.call("TUTORIAL_GUIDE_NEXT", ["MORE"])
	tip_from_server.call("TUTORIAL_STATS")
	tip_from_server.call("TUTORIAL_GUIDE_LOOT", ["STEP"])
	await wait(1)
	var waiting := hud.alarms._alarm_queue.map(func(a): return a[1])
	var want := [GameData.tr_lang("TUTORIAL_STATS"), GameData.tr_lang("TUTORIAL_GUIDE_LOOT")]
	var step_ok := waiting == want and hud.is_alarm_showing()
	print("PASS " if step_ok else "FAIL ", "a new step's tips replace the last one's: ", waiting.size(), " waiting")
	hud.remove_alarms("tutorial")
	hud.remove_alarms("tip")
	shown.clear()

	# News (no tag) goes before tips, catches up, and isn't shown once it's old.
	var from := Time.get_ticks_msec()
	hud.alarm("Tutorial\nlong tip", 4000, "quest", null, "tutorial")
	hud.alarm("Tutorial\nnext tip", 1000, "quest", null, "tutorial")
	while not hud.is_alarm_showing():
		await get_tree().process_frame
	for i in 10:
		hud.alarm("Level Up!\nlevel %d" % i, 0, "levelup")
	while hud.is_alarm_showing() or not hud.alarms._alarm_queue.is_empty():
		await get_tree().process_frame
	ok = check("news first, and only while it's news", ["long tip", "level 0", "level 1", "level 2", "next tip"]) and ok
	ok = ok and Time.get_ticks_msec() - from < 20000
	world.free()
	get_tree().quit(0 if ok and step_ok else 1)


func check(what: String, want: Array) -> bool:
	var ok := shown == want
	print("PASS " if ok else "FAIL ", what, ": ", shown)
	shown.clear()
	return ok
