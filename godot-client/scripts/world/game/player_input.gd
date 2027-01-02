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

class_name PlayerInput
extends WorldModule
## Keyboard, mouse and joystick on the map, and what the mouse is over. Fingers
## go through TouchInput. Port of client/js/main/maininput.js and
## client/js/game/gamecursor.js.

const MOVE_ACTIONS := {"move_up": Types.Orientation.UP, "move_down": Types.Orientation.DOWN,
	"move_left": Types.Orientation.LEFT, "move_right": Types.Orientation.RIGHT}
const HOVER_REFRESH_MS := 50

var hover = null                # the entity under the mouse
## Last pointer position (screen), from every mouse-motion event -- also the
## ones the GUI takes -- so the hover can be re-checked while the mouse
## stands still (refresh_hover). x < 0: no mouse seen yet.
var _pointer_pos := Vector2(-1, -1)
var _hover_next := 0
var _joy_dir := 0
var _keys_down: Dictionary = {}
# when each direction action last went down (also while a teleport is loading), so the most recent held one
# resumes moving the player once the teleport has finished
var _key_down_at: Dictionary = {}


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and not event.is_echo():
		for a in MOVE_ACTIONS:
			if event.is_action(a) and event.is_pressed():
				_key_down_at[a] = Time.get_ticks_msec()
	if event is InputEventScreenTouch or event is InputEventScreenDrag:
		world.touch_input.track_long_press(event)
	if (event is InputEventScreenTouch or event is InputEventScreenDrag) and world.touch_input.pinch_input(event):
		get_viewport().set_input_as_handled()
		return
	if (event is InputEventScreenTouch or event is InputEventScreenDrag) and world.touch_input.finger_tap_input(event):
		get_viewport().set_input_as_handled()
		return
	if player == null or not world.started or world.map_status < 2:
		return
	if event is InputEventMouseMotion:
		_update_hover(event.position)
		return
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_RIGHT:
		var rp := world.screen_to_world(event.position)
		var e = world.queries.get_entity_at(int(rp.x), int(rp.y))
		if e is Player and e != player and hud:
			hud.show_player_menu(e)
			get_viewport().set_input_as_handled()
		return
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		var wp := world.screen_to_world(event.position)
		world.interaction.click(int(wp.x), int(wp.y))
		get_viewport().set_input_as_handled()
		return
	if not (event is InputEventKey):
		return
	if event.is_echo():
		return
	for action in MOVE_ACTIONS:
		if event.is_action(action):
			var down: bool = event.is_pressed()
			if down and not _keys_down.get(action, false):
				_keys_down[action] = true
				player.key_input(MOVE_ACTIONS[action], true)
			elif not down and _keys_down.get(action, false):
				_keys_down[action] = false
				_let_go(action)
				if not _keys_down.values().has(true):
					world.doors.arrival_until_release = false
			get_viewport().set_input_as_handled()
			return
	if not event.is_pressed():
		return
	if event.is_action("interact"):
		world.targeting.make_player_interact_next_to()
	elif event.is_action("target_next"):
		world.targeting.player_target_closest_entity(1)
	elif event.is_action("target_prev"):
		world.targeting.player_target_closest_entity(-1)
	elif event.is_action("toggle_music") and audio:
		audio.toggle_music(world.map_index)
	elif event.is_action("toggle_debug") and hud:
		hud.toggle_debug()
	else:
		return
	get_viewport().set_input_as_handled()


## The direction of the movement key that is down now, NONE without one. Of
## several, the most recently pressed. Read from the keyboard, so it includes
## keys pressed while a map was loading, when key input is ignored.
func held_direction() -> int:
	_keys_down.clear()
	for a in MOVE_ACTIONS:
		if InputMap.has_action(a) and Input.is_action_pressed(a):
			_keys_down[a] = true
	return MOVE_ACTIONS.get(_last_held(), Types.Orientation.NONE)


## The movement action pressed last of those held, or "".
func _last_held() -> String:
	var held := ""
	for a in MOVE_ACTIONS:
		if _keys_down.get(a, false) and (held == "" or _went_down(a) > _went_down(held)):
			held = a
	return held


func _went_down(action: String) -> int:
	return _key_down_at.get(action, 0)


## Stops the player, unless another movement key is held: rolling from one to the next, both are down for a
## moment, and the player walks the way of the one pressed last.
func _let_go(action: String) -> void:
	var other := _last_held()
	if other != "" and _went_down(other) > _went_down(action):
		return   # going its way already
	player.key_input(MOVE_ACTIONS[action], false)
	if other != "":
		player.key_input(MOVE_ACTIONS[other], true)


func release_keys() -> void:
	for action in _keys_down.keys():
		if _keys_down[action]:
			_keys_down[action] = false
	world.doors.arrival_until_release = false
	if player:
		player.key_input(player.orientation, false)


## Another window has the keyboard now (Alt+Tab): Godot doesn't say when the keys
## held are let go, and the player would walk on by itself.
func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_FOCUS_OUT and _keys_down.values().has(true):
		release_keys()


## On-screen joystick direction (0 = released).
func joystick_direction(o: int) -> void:
	if player == null or not world.started:
		return
	if _joy_dir != 0 and _joy_dir != o:
		player.key_input(_joy_dir, false)
	_joy_dir = o
	if o != 0:
		player.key_input(o, true)


func _input(event: InputEvent) -> void:
	if event is InputEventMouseMotion:
		_pointer_pos = event.position   # not consumed: the GUI / world still get it


## The hover also changes without the mouse moving: the map scrolls, an
## entity walks under / away from the pointer, dies or leaves. Re-checked
## every HOVER_REFRESH_MS at the last pointer position, so the cursor and
## the target preview follow; over the UI the cursor goes back to the
## default. Not on phones / tablets (no mouse cursor; the last touch point
## would keep picking entities as the map scrolls).
func refresh_hover() -> void:
	if not world.started or world.map_status < 2 or player == null or _pointer_pos.x < 0:
		return
	if UiStyle.is_mobile():
		return
	var now := Time.get_ticks_msec()
	if now < _hover_next:
		return
	_hover_next = now + HOVER_REFRESH_MS
	_update_hover(_pointer_pos, hud != null and hud.is_pointer_over_ui())


## Mouse hover: cursor shape and target preview (game/gamecursor.js).
## `over_ui`: the pointer is on a HUD panel / window, so nothing in the world
## is under it.
func _update_hover(screen_pos: Vector2, over_ui := false) -> void:
	var e = null
	if not over_ui:
		var wp := world.screen_to_world(screen_pos)
		e = world.queries.get_entity_at(int(wp.x), int(wp.y))
		if e == player:
			e = null
	if hover != null and not is_instance_valid(hover):
		hover = null   # removed from the world
	# The shape can change on the same entity too (PvP target set / cleared).
	Cursors.set_shape(_hover_shape(e))
	if e == hover:
		return
	hover = e
	if hud and not player.has_target():
		hud.set_target(e)


func _hover_shape(e) -> String:
	if e is Mob or (e is Player and player.pvp_target == e):
		return "sword"
	if e is Npc:
		return "talk"
	if e is ItemEntity or (e is StaticEntity and e.type == Types.EntityType.NODE):
		return "loot"
	return "hand"
