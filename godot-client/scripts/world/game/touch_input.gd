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

class_name TouchInput
extends WorldModule
## Fingers on the map: pinch to zoom, long press for the player menu, and taps
## while another finger holds the joystick. The first finger's taps arrive as
## mouse clicks (PlayerInput).

## A touch that moves less than TAP_SLOP dp and lifts within
## TAP_MS is a tap (second-finger taps, long-press cancelling).
const TAP_SLOP := 10.0
const TAP_MS := 350
const PINCH_SAVE_STEP := 0.05
const LONG_PRESS_MS := 500

## Pinch zoom: two fingers on the map. The camera follows live; the zoom is
## applied (map redraw, server view size) and saved when the pinch ends.
var _map_touches := {}        # touch index -> position, for touches on the map
var _pinching := false
var _pinch_dist0 := 0.0
var _pinch_zoom0 := 1.0
var _pinch_leftover := false  # pinch over, a finger still down: ignore it
## A long press on another player opens the player menu (the right click of
## phones).
var _lp_index := -1
var _lp_pos := Vector2.ZERO
var _lp_token := 0
## Taps with a second finger (only the first finger becomes a mouse
## click), e.g. on a mob while the other thumb holds the joystick.
## touch index -> [start position, start ms]
var _finger_taps := {}


## Two-finger pinch on the map changes the zoom.
## Returns true when the event was used.
func pinch_input(e: InputEvent) -> bool:
	if e is InputEventScreenTouch:
		if e.pressed:
			if e.index == 0:
				# Finger 0 means no other finger was down: drop anything stale
				# (a release lost to an app switch, say).
				_map_touches.clear()
				_pinching = false
				_pinch_leftover = false
			_map_touches[e.index] = e.position
			if _map_touches.size() == 2 and not _pinching and world.camera != null:
				var pts: Array = _map_touches.values()
				_pinching = true
				_pinch_dist0 = maxf(1.0, (pts[0] as Vector2).distance_to(pts[1]))
				_pinch_zoom0 = World.BASE_SCALE / world.game_scale
				return true
			return _pinching or _pinch_leftover
		var was_tracked := _map_touches.has(e.index)
		_map_touches.erase(e.index)
		if _pinching and _map_touches.size() < 2:
			_pinching = false
			_pinch_leftover = not _map_touches.is_empty()
			var z := clampf(snappedf(World.BASE_SCALE / world.game_scale, PINCH_SAVE_STEP), World.ZOOM_MIN, World.ZOOM_MAX)
			Config.set_setting("ui", "gamezoom", z)
			world.view.set_zoom(z)
			return true
		if _pinch_leftover:
			_pinch_leftover = not _map_touches.is_empty()
			return was_tracked
		return false
	if e is InputEventScreenDrag:
		if _map_touches.has(e.index):
			_map_touches[e.index] = e.position
		if _pinching and _map_touches.size() >= 2:
			var pts: Array = _map_touches.values()
			var d := maxf(1.0, (pts[0] as Vector2).distance_to(pts[1]))
			# Fingers apart = closer (a lower zoom value).
			world.view.preview_zoom(clampf(_pinch_zoom0 * _pinch_dist0 / d, World.ZOOM_MIN, World.ZOOM_MAX))
			return true
		return _pinching or (_pinch_leftover and _map_touches.has(e.index))
	return false


func _touch_slop() -> float:
	return TAP_SLOP * UiStyle.device_pixel_ratio()


## Watches map touches for a long press (does not use the event).
func track_long_press(e: InputEvent) -> void:
	if e is InputEventScreenTouch:
		if e.pressed:
			_lp_index = e.index
			_lp_pos = e.position
			_lp_token += 1
			var token := _lp_token
			get_tree().create_timer(LONG_PRESS_MS / 1000.0).timeout.connect(func(): _fire_long_press(token))
		elif e.index == _lp_index:
			_lp_index = -1
	elif e is InputEventScreenDrag and e.index == _lp_index and e.position.distance_to(_lp_pos) > _touch_slop():
		_lp_index = -1


func _fire_long_press(token: int) -> void:
	if token != _lp_token or _lp_index < 0 or _pinching or player == null or not world.started or world.map_status < 2:
		return
	var wp := world.screen_to_world(_lp_pos)
	var e = world.queries.pick_entity_for_tap(int(wp.x), int(wp.y))
	if e is Player and e != player and hud:
		_finger_taps.erase(_lp_index)
		hud.show_player_menu(e, _lp_pos)
	_lp_index = -1


## Taps with a finger other than the first (no mouse click is made for
## those): a quick touch that hardly moves clicks the map like a tap.
func finger_tap_input(e: InputEvent) -> bool:
	if e is InputEventScreenTouch:
		if e.index == 0:
			return false   # the first finger arrives as a mouse click
		if e.pressed:
			_finger_taps[e.index] = [e.position, Time.get_ticks_msec()]
			return true
		if not _finger_taps.has(e.index):
			return false
		var t: Array = _finger_taps[e.index]
		_finger_taps.erase(e.index)
		if Time.get_ticks_msec() - int(t[1]) <= TAP_MS and player != null and world.started and world.map_status >= 2:
			var wp := world.screen_to_world(e.position)
			world.interaction.click(int(wp.x), int(wp.y))
		return true
	if e is InputEventScreenDrag and _finger_taps.has(e.index):
		var t: Array = _finger_taps[e.index]
		if e.position.distance_to(t[0]) > _touch_slop():
			_finger_taps.erase(e.index)
		return true
	return false
