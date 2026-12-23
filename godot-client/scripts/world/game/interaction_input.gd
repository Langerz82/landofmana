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

class_name InteractionInput
extends WorldModule
## A click on the map: on an entity, a harvest tile or the ground. Port of
## client/js/game/gameinteractioninput.js.

const TS := Constants.G_TILESIZE

var admin_selected = null       # the entity selected with "/select" (admins)


## Admin mode (World.admin_mode): clicking an entity just targets it -- no
## walking to it, talking, attacking or harvesting -- and selects it on the
## server by sending "/select <entity id>" (gameserver packets/
## admincommands.js; e.g. for /addquest). Item drops are left alone, so admins
## can still pick things up. "/select" is only sent when the clicked entity
## isn't the one already selected. Returns true when the click was handled.
## The server still checks the player is an admin.
func _admin_select_entity(e) -> bool:
	if player == null or not world.admin_mode or e == null or e == player or e is ItemEntity:
		return false
	player.set_target(e)
	if is_same(e, admin_selected):
		return true
	admin_selected = e
	client.send_chat("/select %d" % e.id)
	return true


## game.click(): mouse click on world position (pixels).
func click(px: int, py: int) -> void:
	var p := player
	if p == null or world.map_status < 2 or not world.started:
		return
	if p.dialogue_entity != null and world.targeting.try_show_dialogue():
		return
	if p.movement.in_progress:
		return
	var e = world.queries.pick_entity_for_tap(px, py)
	if e == p:
		e = null
	if e != null:
		if _admin_select_entity(e):
			return
		p.set_target(e)
		if p is EntityMoving:
			p.look_at_entity(e)
		process_input(px, py, false)
		return
	p.clear_target()
	if hud:
		hud.set_target(null)
	process_input(px, py, true)


func process_input(px: int, py: int, click_move: bool) -> void:
	var p := player
	if not world.started or p == null or p.is_dead:
		return
	px = clampi(px, 0, (current_map.width - 1) * TS)
	py = clampi(py, 0, (current_map.height - 1) * TS)
	var e = p.target if p.has_target() else world.queries.get_entity_at(px, py)
	if e != null and not e.is_dying:
		player_interact(e)
		return
	var htype := current_map.harvest_tile_type(px >> 4, py >> 4)
	if current_map.is_colliding(px, py) and htype != "" and world.combat.can_harvest_with(htype) \
			and p.is_next_too_tile(px, py):
		world.combat.make_player_harvest(px, py)
		return
	if click_move:
		world.movement.click_move_to(px, py)


func player_interact(e) -> void:
	var p := player
	if e == null:
		return
	if not p.has_target() and not e.is_dying:
		p.set_target(e)
	if p.is_next_too_entity(e) and not p.movement.in_progress:
		p.look_at_entity(e)
	if e is StaticEntity and e.type == Types.EntityType.BLOCK:
		if p.is_next_too_entity(e) and p.is_facing_entity(e):
			if p.holding_block == e:
				world.targeting.place_block(e)
			else:
				world.targeting.pickup_block(e)
		else:
			p.follow(e)
		return
	if e is ItemEntity:
		world.targeting.make_player_go_to_item(e)
	elif e is Npc:
		world.targeting.make_npc_talk(e)
	elif e is Mob or (e is Player and e != p):
		world.combat.make_player_attack(e)
	elif e is StaticEntity and e.type == Types.EntityType.NODE:
		world.combat.make_player_harvest_entity(e)
