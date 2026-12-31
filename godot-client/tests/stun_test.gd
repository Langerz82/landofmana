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

extends "res://tests/npc_dialogue_test.gd"
## Stunned (Daze, Thunderclap): the player stays put, sends no moves, attacks
## or skills, and walks on when it wears off if the key is still held. Other
## players stop where the server says; monsters wait on their path.
## Run: godot --headless res://tests/stun_test.tscn

const TS := Constants.G_TILESIZE
const MOVES := [Types.Orientation.RIGHT, Types.Orientation.LEFT, Types.Orientation.DOWN, Types.Orientation.UP]

var recorder: Recorder


## Stands in for World.client: keeps what is sent, and sends it on.
class Recorder:
	extends GameClient
	var real: GameClient
	var sent: Array = []

	func send(message: Array) -> void:
		sent.append(message)
		real.send(message)

	func count(types: Array) -> int:
		return sent.filter(func(m): return int(m[0]) in types).size()


func stun_skill() -> int:
	for i in range(GameData.skills.size()):
		if SkillFx.kind_of(i) == "stun":
			return i
	return -1


## What the server sends when `e` is stunned for `ms` (0: it wore off).
func set_stun(e: Character, ms: int) -> void:
	world.callbacks.skills.on_skill_effects({"id": e.id, "effects": [stun_skill(), ms] if ms > 0 else []})


## A direction with `tiles` free tiles, 0 if there's none now.
func free_direction(p: Player, tiles: int) -> int:
	for o in MOVES:
		if range(1, tiles + 1).all(func(i): return is_free(p, p.get_tile_position_next_to(o, i))):
			return o
	return 0


func is_free(p: Player, t: Vector2i) -> bool:
	if world.current_map.is_colliding(t.x, t.y) or world.current_map.get_door(t.x, t.y) != null:
		return false
	return world.entities.values().all(func(e): return e == p or not e.is_within_dist(t.x, t.y, TS))


## A stand-in entity on the tile next to the player, away from `dir`.
func stand_in(e: Character, id: int, at: Vector2i) -> Character:
	e.id = id
	e.set_pos(at.x, at.y)
	world.add_entity(e)
	return e


func run() -> void:
	check("enter world", await until(func(): return world.started and world.map_status >= 2, 15000))
	check("there is a stun skill", stun_skill() >= 0)
	var p: Player = world.player
	await wait(800)
	check("found open ground", await until(func(): return free_direction(p, 7) != 0, 20000), "at %d,%d" % [p.x, p.y])
	var dir := free_direction(p, 7)
	if dir == 0:
		_report()
		return
	recorder = Recorder.new()
	recorder.real = world.client
	world.client = recorder
	var M := Types.Messages
	var start := Vector2i(p.x, p.y)

	# ---------------------------------------------- walking when it hits
	p.key_input(dir, true)
	check("walks", await until(func(): return Vector2i(p.x, p.y) != start, 1500))
	recorder.sent.clear()
	set_stun(p, 700)
	var at := Vector2i(p.x, p.y)
	check("stunned", p.is_stunned)
	await wait(400)
	check("stays put", Vector2i(p.x, p.y) == at, "%s -> %d,%d" % [at, p.x, p.y])
	check("sends no moves", recorder.count([M.CW_MOVE, M.CW_MOVEPATH]) == 0, str(recorder.sent))
	check("key still held: walks on when it wears off",
		await until(func(): return not p.is_stunned and p.key_move and recorder.count([M.CW_MOVE]) > 0, 1500), str(recorder.sent))
	p.key_input(dir, false)
	await until(func(): return not p.is_moving(), 1000)
	await wait(400)

	# ---------------------------------------------- what can't be done meanwhile
	recorder.sent.clear()
	set_stun(p, 5000)
	p.key_input(dir, true)
	check("a key press is only remembered", p.move_orientation == dir and not p.key_move)
	p.key_input(dir, false)
	check("and forgotten when released", p.move_orientation == 0)
	var t := p.get_tile_position_next_to(dir, 2)
	p.move_to(t.x, t.y)
	check("no click-to-move", not p.is_moving_path())
	var other: Player = stand_in(Player.new(), 987654, p.get_tile_position_next_to(dir, 1))
	other.type = Types.EntityType.PLAYER
	p.set_orientation(dir)
	check("no attack", not world.combat.make_player_attack(other))
	world.data.set_skill_exp(stun_skill(), 100000)
	check("no skill", not world.actions.execute_skill(stun_skill()) and world.actions.skill_pending_until.is_empty())
	check("nothing sent", recorder.count([M.CW_MOVE, M.CW_MOVEPATH, M.CW_ATTACK, M.CW_SKILL]) == 0, str(recorder.sent))
	p.clear_target()
	set_stun(p, 0)
	await wait(300)
	check("no key held: stands still when it wears off", not p.key_move and not p.is_moving())

	# ---------------------------------------------- another player
	world.remove_entity(other)
	await wait(100)
	other = stand_in(Player.new(), 987655, p.get_tile_position_next_to(dir, 2))
	other.type = Types.EntityType.PLAYER
	other.server_move(Game.world_time(), dir, 1, other.x, other.y)
	check("other player walks", await until(func(): return other.is_moving(), 1500))
	var stop_at := Vector2i(other.x, other.y)
	other.ex = stop_at.x
	other.ey = stop_at.y
	other.set_pos(other.x + 3, other.y)
	set_stun(other, 5000)
	check("other player stops where the server said", not other.is_moving() and Vector2i(other.x, other.y) == stop_at)
	world.remove_entity(other)

	# ---------------------------------------------- a monster on its path
	await wait(100)
	var mob: Mob = stand_in(Mob.new(), 987656, p.get_tile_position_next_to(dir, 2))
	mob.type = Types.EntityType.MOB
	mob.set_move_rate(500)
	var goal := p.get_tile_position_next_to(dir, 6)
	mob.move_along([[mob.x, mob.y], [goal.x, goal.y]])
	await until(func(): return mob.is_moving(), 1000)
	await wait(200)
	set_stun(mob, 5000)
	at = Vector2i(mob.x, mob.y)
	await wait(600)
	check("monster waits", Vector2i(mob.x, mob.y) == at and mob.is_moving_path())
	set_stun(mob, 0)
	await get_tree().process_frame
	await get_tree().process_frame
	var jump := maxi(absi(mob.x - at.x), absi(mob.y - at.y))
	check("and doesn't catch up on the time it lost", jump < 8, "%d px" % jump)
	check("then finishes its path", await until(func(): return Vector2i(mob.x, mob.y) == goal, 4000), "%d,%d goal %s" % [mob.x, mob.y, goal])
	world.remove_entity(mob)

	# ---------------------------------------------- dying while stunned
	set_stun(p, 5000)
	p.key_input(dir, true)
	recorder.sent.clear()
	p.die()
	check("dying ends it without a last walk", not p.is_stunned and not p.key_move and recorder.count([M.CW_MOVE]) == 0, str(recorder.sent))
	world.client = recorder.real
	recorder.free()
	_report()
