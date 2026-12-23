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

class_name GameDoors
extends WorldModule
## The doors on the map: when the one the player stands on takes them through.
## Port of checkTeleport() and checkTeleportOnStep() in
## client/js/game/gamecallbacks.js.

const TS := Constants.G_TILESIZE

var refused_pos = null          # a door the server refused is not retried until the player steps off it
# Arrival-door guard: a door the player was teleported onto stays inactive while they keep the orientation
# the teleport gave them (turning re-arms it, stepping off it clears the guard). See check_teleport().
var teleport_orientation := -1  # set at status 1 of a door teleport, used at status 2
var arrival_door = null
var arrival_orientation := -1
# The arrival door stays inactive, whichever way the player faces, while the movement keys held through the
# teleport stay down; letting go of all of them (or stepping off the door) re-arms it.
var arrival_until_release := false


## Would the door the player stands on fire now? (the same rules check_teleport() applies)
func _would_fire(p, door) -> bool:
	if refused_pos != null and refused_pos == Vector2(p.x, p.y):
		return false
	if arrival_door != null and is_same(door, arrival_door) \
			and (arrival_until_release or p.orientation == arrival_orientation):
		return false
	if door.minLevel > 0 and p.level < door.minLevel:
		return false
	if door.get("hasMaxLevel", false) and p.level > door.maxLevel:
		return false
	if door.get("rel", false) and p.orientation != door.orientation:
		return false
	return true


## Doors used to be checked only when the player stopped (key released, or the end of a click-to-move
## path), so a long walk could cross a door without using it. This runs every time the local player
## reaches the centre of a tile while moving. On a click-to-move path, a door that would fire ends the
## path on its tile first (which tells the server where the player stopped, so its "at the door" check
## holds, and the path doesn't carry on after the teleport).
func check_teleport_on_step() -> void:
	var p := player
	if p == null or p.freeze or p.suppress_teleport_check or p.is_dead or current_map == null:
		return
	var half := TS >> 1
	if p.x % TS != half or p.y % TS != half:
		return
	var door = current_map.get_door(p.x, p.y)
	if door != null and p.is_moving_path() and _would_fire(p, door):
		p.stop_path()       # at the path's last tile, its stop callback runs check_teleport() itself
	check_teleport()


func check_teleport() -> void:
	var p := player
	if p.suppress_teleport_check or p.is_stunned or current_map == null:
		return
	if refused_pos != null:
		if refused_pos == Vector2(p.x, p.y):
			return
		refused_pos = null
	# A door fires only when the player stands exactly on its tile (the tile centre), not while they are
	# part-way onto it or off it. get_door() alone matched as soon as the player's centre point was inside
	# the door's 16x16 box, so a move cut short half-way between two tiles (walking into a mob, an attack
	# starting, a click path being interrupted) could fire the door up to 7px before the player reached it.
	# Key and path movement always end a step on a tile centre, so a door the player really walks onto
	# still fires there (check_teleport_on_step() too).
	var half := TS >> 1
	if posmod(p.x, TS) != half or posmod(p.y, TS) != half:
		return
	var dest = current_map.get_door(p.x, p.y)
	if arrival_door != null:
		if is_same(dest, arrival_door) and (arrival_until_release or p.orientation == arrival_orientation):
			return
		if not is_same(dest, arrival_door):
			arrival_door = null
	if dest == null:
		return
	# An edge door between split map sections only takes the player across when they face the way it leads
	# (up on a north edge, down on a south edge); walking along the edge row doesn't cross.
	if dest.get("rel", false) and p.orientation != dest.orientation:
		return
	# The door's minimum and/or maximum level (both ends allowed), checked the same way as the
	# server. Texts from lang.json: TELEPORT_LEVEL_{MIN,MAX,REQUIRED}_BUBBLE over the player, and in
	# the chat log TELEPORT_LEVEL_{MIN,MAX,REQUIRED} -- the same message the server sends when it
	# refuses a door. REQUIRED (the full range) when the door has both limits.
	var too_low: bool = dest.minLevel > 0 and p.level < dest.minLevel
	var too_high: bool = dest.get("hasMaxLevel", false) and p.level > dest.maxLevel
	if too_low or too_high:
		var key := "TELEPORT_LEVEL_MAX"
		var args: Array = [dest.maxLevel]
		if dest.minLevel > 0 and dest.get("hasMaxLevel", false):
			key = "TELEPORT_LEVEL_REQUIRED"
			args = [dest.minLevel, dest.maxLevel]
		elif too_low:
			key = "TELEPORT_LEVEL_MIN"
			args = [dest.minLevel]
		# Treat it like a door the server refused: not checked again until the player steps off
		# it. The door check runs several times while standing on a door, and each run used to
		# show the bubble and add the chat line again.
		refused_pos = Vector2(p.x, p.y)
		world.texts.bubble(p, GameData.tr_lang(key + "_BUBBLE", args))
		if hud:
			hud.add_game_notification("Notification", GameData.tr_lang(key, args))
		return
	p.set_orientation(dest.orientation)
	p.freeze = true
	p.suppress_teleport_check = true
	p.stop_key_move = false
	world.teleport.teleport_maps(dest.tmap, dest.tx, dest.ty, dest.id)
