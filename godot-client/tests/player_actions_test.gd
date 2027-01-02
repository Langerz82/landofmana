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
## The movement keys and the on-screen joystick, with the real movement code and clock,
## asking how many to drop, and the music's volume.
## Needs no server.
## Run: godot --headless res://tests/player_actions_test.tscn

const START := 328   # the middle of a tile


class FakeClient extends GameClient:
	var sent: Array = []

	func send(message: Array) -> void:
		sent.append(message)


class FakeHud:
	var answer: Callable

	func ask_count(_title: String, _value: int, _most: int, then: Callable) -> void:
		answer = then


var ok := true
var world: World
var p: Player


func _ready() -> void:
	setup()
	key(KEY_A, true)
	key(KEY_A, false)
	await wait(40)
	key(KEY_D, true)
	await wait(600)
	check("a key held right after another was tapped walks", p.x > START)
	key(KEY_D, false)
	await wait(250)
	check("  and stops on a tile", on_tile() and not p.is_moving())

	setup()
	key(KEY_A, true)
	key(KEY_A, false)
	await wait(40)
	key(KEY_D, true)
	await wait(40)
	key(KEY_D, false)
	await wait(400)
	check("one let go of again before its turn came does not", p.x == START and p.y == START)

	setup()
	key(KEY_D, true)
	await wait(130)   # (it sets off after 100 ms)
	key(KEY_W, true)
	key(KEY_D, false)
	await wait(900)
	check("a turn soon after setting off is taken, on a tile", p.y < START and p.x % 16 == 8)
	var y := p.y
	await wait(300)
	check("  and letting go of the first key doesn't stop it", p.y < y)
	key(KEY_W, false)
	await wait(250)
	check("  but letting go of the second does", on_tile() and not p.is_moving())

	setup()
	key(KEY_D, true)
	await wait(300)
	key(KEY_W, true)
	key(KEY_W, false)
	var x := p.x
	await wait(500)
	check("another key tapped on the way: it walks on", p.x > x + 16 and p.y == START)
	key(KEY_W, true)
	await wait(200)
	world.player_input.release_keys()
	await wait(400)
	check("letting go of all stops it", on_tile() and not p.is_moving())

	await joystick()
	setup()
	how_many()
	await music_volume()
	clean_up()
	get_tree().quit(0 if ok else 1)


## Nothing says that a finger is up once the player is in another app, or the joystick has gone.
func joystick() -> void:
	setup()
	var stick := TouchJoystick.new()
	stick.direction_changed.connect(world.player_input.joystick_direction)
	add_child(stick)
	var push := func() -> void:
		var e := InputEventScreenTouch.new()
		e.pressed = true
		e.position = Vector2(stick.size.x, stick.size.y / 2)
		stick._gui_input(e)
	for lost in [stick.propagate_notification.bind(NOTIFICATION_APPLICATION_FOCUS_OUT),
			stick.propagate_notification.bind(NOTIFICATION_APPLICATION_PAUSED), stick.hide]:
		stick.show()
		await wait(200)
		var x := p.x
		push.call()
		await wait(300)
		check("the joystick walks", p.x > x)
		lost.call()
		await wait(250)
		check("  and is let go of with %s" % lost.get_method(), on_tile() and not p.is_moving())
	stick.free()


## Set while one loop of the music fades into the next, it isn't kept for the one after.
func music_volume() -> void:
	var audio: Node = load("res://scripts/world/audio_manager.gd").new()
	add_child(audio)
	var was: float = audio.music_volume
	var wav := AudioStreamWAV.new()
	wav.data.resize(44100 * 2)
	wav.loop_mode = AudioStreamWAV.LOOP_FORWARD
	wav.loop_end = 44100
	audio.music_on = true
	audio._start_track(wav)
	audio._start_next_loop()
	await wait(100)
	audio.set_music_volume(0.5)
	check("the music is set to the volume picked", is_equal_approx(audio._music.volume_db, audio.music_db()))
	await wait(300)
	check("  and stays at it", is_equal_approx(audio._music.volume_db, audio.music_db()) and not audio._music_old.playing)
	audio.set_music_volume(was)
	audio.free()


func how_many() -> void:
	var kinds: Array = []
	for k in range(1, 1000):
		if ItemTypes.is_stacked_item(k):
			kinds.append(k)
	var inventory := PlayerData.Store.INVENTORY
	var put := func(kind: int, number: int) -> void:
		world.data.inventory[1] = PlayerData.make_room(1, kind, number, 0, 0, 0)
	put.call(kinds[0], 10)
	world.actions.drop_item(inventory, 1)
	var drop: Callable = world.hud.answer
	world.actions.move_item(inventory, 1, inventory, 5)
	var split: Callable = world.hud.answer
	# The last one was used up meanwhile, and something else was picked up.
	put.call(kinds[1], 7)
	drop.call(5)
	split.call(5)
	check("a slot that got something else while asking how many is left alone", world.client.sent.is_empty())
	put.call(kinds[0], 4)
	drop.call(6)
	split.call(6)
	check("  of fewer of the same, as many as there are", world.client.sent == [
		[Types.Messages.CW_ITEMSLOT, 2, 0, 1, 4], [Types.Messages.CW_ITEMSLOT, 1, 0, 1, 4, 0, 5]])


func _process(_delta: float) -> void:
	if world:
		world.updater.update_characters()
		world.updater.update_transitions()


func wait(ms: int) -> void:
	await get_tree().create_timer(ms / 1000.0).timeout


func key(code: Key, pressed: bool) -> void:
	var e := InputEventKey.new()
	e.keycode = code
	e.physical_keycode = code
	e.pressed = pressed
	world.player_input._unhandled_input(e)


func on_tile() -> bool:
	return p.x % 16 == 8 and p.y % 16 == 8


## An empty map with just the player.
func setup() -> void:
	clean_up()
	world = World.new()
	world.client = FakeClient.new()
	world.hud = FakeHud.new()
	world.actions = ItemActions.new(world, world.data)
	world.current_map = MapData.new()
	world.current_map.width = 64
	world.current_map.height = 64
	world.current_map.collision.resize(64 * 64)
	world.current_map.collision.fill(0)
	world.started = true
	world.map_status = 2
	# Only this part is in the tree: it needs the viewport.
	world.remove_child(world.player_input)
	add_child(world.player_input)
	p = Player.new()
	p.id = 1
	p.is_local = true
	p.world = world
	p.key_move_cb = p.send_move
	p.set_pos(START, START)
	world.entities[1] = p
	world.player = p


func clean_up() -> void:
	if world == null:
		return
	p.cancel_move_retry()
	world.player_input.free()
	p.free()
	world.client.free()
	world.free()
	world = null


func check(what: String, good: bool) -> void:
	ok = ok and good
	print("PASS " if good else "FAIL ", what, "" if good else ": at %d, %d" % [p.x, p.y])
