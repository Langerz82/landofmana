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

class_name Updater
extends WorldModule
## Moves and animates everything, once per logic tick. Port of
## client/js/updater/*.js and shared/js/updatermovement.js.


func update_characters() -> void:
	for e in entities.values():
		if not (e is EntityMoving):
			continue
		if e is Player:
			if e == player:
				_update_player_path_movement(e)
				_update_player_key_movement(e)
			else:
				_update_character_key_movement(e)
				_update_character_path_movement(e)
		elif e is Character:
			_update_character_path_movement(e)


func update_transitions() -> void:
	for e in entities.values():
		if not (e is EntityMoving):
			continue
		if e.freeze or e.is_dead or e.is_dying:
			continue
		if e.movement.in_progress:
			if e.get("is_stunned"):
				e.movement.hold()
			else:
				e.movement.step()


func update_animations() -> void:
	for e in entities.values():
		if not e.get("is_stunned"):
			e.update_animation(world.current_time)


func _start_transition(c: EntityMoving, fx: Callable, fy: Callable, stop_fn: Callable) -> void:
	var d: float = c.move_delay
	match c.orientation:
		Types.Orientation.LEFT: c.movement.start(fx, stop_fn, -1, d)
		Types.Orientation.RIGHT: c.movement.start(fx, stop_fn, 1, d)
		Types.Orientation.UP: c.movement.start(fy, stop_fn, -1, d)
		Types.Orientation.DOWN: c.movement.start(fy, stop_fn, 1, d)


func _update_character_path_movement(c) -> void:
	if c.freeze or c.is_stunned or c.is_dying or c.is_dead:
		return
	if not c.movement.in_progress and c.is_moving_path():
		_start_transition(c, _char_path_x, _char_path_y, Callable())


func _update_character_key_movement(c) -> void:
	if c.freeze or c.is_stunned or c.is_moving_path() or c.is_dying or c.is_dead:
		return
	if not c.movement.in_progress and c.key_move and c.orientation > 0:
		_start_transition(c, _char_key_x, _char_key_y, Callable())


func _update_player_path_movement(c) -> void:
	if c.is_dying or c.is_dead or c.freeze or c.is_stunned or c.key_move or not c.is_moving_path():
		return
	# Constant G_MOVE_DELAY wait after the path packet was sent (request_path_cb).
	if Time.get_ticks_msec() < c.move_start_at:
		return
	if not c.movement.in_progress:
		var o: int = c.orientation
		c.update_movement()
		var saved: int = c.orientation
		c.orientation = o
		_start_transition(c, _player_path_x, _player_path_y, Callable())
		c.orientation = saved


func _update_player_key_movement(c) -> void:
	if c.is_dying or c.is_dead or c.freeze or c.is_stunned or c.is_moving_path():
		return
	# Constant G_MOVE_DELAY wait after the start packet was sent (Player.start_key_movement()).
	if Time.get_ticks_msec() < c.move_start_at:
		return
	if not c.movement.in_progress and c.key_move and c.orientation > 0:
		_start_transition(c, _player_key_x, _player_key_y, Callable())


func _check_stop_danger(c) -> bool:
	var o: int = c.orientation
	if c.ex == -1 and c.ey == -1:
		return false
	var res: bool = c.x == c.ex and c.y == c.ey
	if o == Types.Orientation.LEFT and c.x < c.ex: return true
	if o == Types.Orientation.RIGHT and c.x > c.ex: return true
	if o == Types.Orientation.UP and c.y < c.ey: return true
	if o == Types.Orientation.DOWN and c.y > c.ey: return true
	if res:
		c.set_pos(c.ex, c.ey)
	return res


func _char_path(c, nx: int, ny: int) -> bool:
	if c.has_changed_its_path():
		return true
	if current_map != null and current_map.is_colliding(nx, ny):
		return true
	c.set_pos(nx, ny)
	return c.next_step()


func _char_path_x(c, m: int) -> bool:
	return _char_path(c, c.x + m, c.y)


func _char_path_y(c, m: int) -> bool:
	return _char_path(c, c.x, c.y + m)


func _char_key(c, nx: int, ny: int) -> bool:
	if _check_stop_danger(c):
		c.force_stop()
		return true
	if world.movement.move_character(c, nx, ny):
		c.set_pos(nx, ny)
	else:
		c.force_stop()
	return false


func _char_key_x(c, m: int) -> bool:
	return _char_key(c, c.x + m, c.y)


func _char_key_y(c, m: int) -> bool:
	return _char_key(c, c.x, c.y + m)


func _player_key(c, nx: int, ny: int) -> bool:
	var res := world.movement.move_character(c, nx, ny)
	if res:
		c.set_pos(nx, ny)
	else:
		c.key_move = true
		c.force_stop()
	# a door on the way fires as the player reaches its tile; also when the move was refused, since
	# move_character() snaps the player onto the tile centre when a key release or a turn ends the step there
	world.doors.check_teleport_on_step()
	return not res


func _player_key_x(c, m: int) -> bool:
	return _player_key(c, c.x + m, c.y)


func _player_key_y(c, m: int) -> bool:
	return _player_key(c, c.x, c.y + m)


func _player_path_x(c, m: int) -> bool:
	if _path_blocked(c, c.x + m, c.y):
		return true
	c.set_pos(c.x + m, c.y)
	var res: bool = c.next_step()
	world.doors.check_teleport_on_step()          # a door on the path fires as the player reaches its tile
	return res


func _player_path_y(c, m: int) -> bool:
	if _path_blocked(c, c.x, c.y + m):
		return true
	c.set_pos(c.x, c.y + m)
	var res: bool = c.next_step()
	world.doors.check_teleport_on_step()
	return res


## Something stepped into the local player's path: stop just before it (the
## server is told with the usual "path aborted" move).
func _path_blocked(c, nx: int, ny: int) -> bool:
	if c == player and world.movement.is_overlapping(c, nx, ny):
		c.force_stop()
		return true
	return false
