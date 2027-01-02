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

class_name InteractionTarget
extends WorldModule
## Choosing a target, and what the interact key does with it: attack, talk, pick
## up, push. Port of client/js/game/gameinteractiontarget.js.

const TS := Constants.G_TILESIZE


func make_player_interact_next_to() -> void:
	var p := player
	if p.is_dying or p.is_dead:
		return
	if try_show_dialogue():
		return
	# Fighting an entity next to the player but turned to face another one
	# next to it (an enemy, an NPC, ...), or the target is far away and the
	# player is facing an entity next to it: interact with the faced one.
	if faced_switch_target() != null:
		p.cancel_attack_delay()
		try_interact_faced_entity()
		return
	# An entity the player already targeted (clicked, target key, gamepad B)
	# wins: interact with it -- walking to it when it's out of reach --
	# instead of retargeting the faced / adjacent / closest entity below.
	if _try_interact_existing_target():
		return
	if try_interact_faced_entity():
		return
	if _try_interact_adjacent_entity():
		return
	if _try_interact_harvest_tiles():
		return
	_try_interact_closest_entity()


func try_interact_faced_entity() -> bool:
	var p := player
	var pos := p.next_tile()
	var e = world.queries.get_entity_at(pos.x, pos.y)
	if e == null or e == p or e.is_dying or e.is_dead:
		return false
	if not (p.is_adjacent_entity(e) and p.is_facing_entity(e)):
		return false
	p.set_target(e)
	p.look_at_entity(e)
	return _process_target()


## The entity (enemy, NPC, node, ...) next to the player that it is facing,
## when it is a different entity from the current target and that target is
## either:
##  - also next to the player -- i.e. the player turned from the adjacent
##    entity it was fighting to another one, or
##  - far away (not next to the player and out of reach) -- the faced entity
##    right in front of the player wins over a distant target.
## A ranged target still within attack range is kept. null otherwise (no
## target, a reachable ranged target, or still facing the target).
func faced_switch_target():
	var p := player
	if p == null or not p.has_target() or not is_instance_valid(p.target):
		return null
	if not p.is_next_too_entity(p.target) and p.can_reach_target():
		return null
	var pos := p.next_tile()
	var e = world.queries.get_entity_at(pos.x, pos.y)
	if e == null or e == p or e == p.target or e.is_dying or e.is_dead:
		return null
	if not (p.is_adjacent_entity(e) and p.is_facing_entity(e)):
		return null
	return e


func _process_target() -> bool:
	var p := player
	if p.has_target() and (p.target.is_dying or p.target.is_dead):
		p.clear_target()
		return false
	var pos := p.next_tile()
	world.interaction.process_input(pos.x, pos.y, false)
	return true


func try_show_dialogue() -> bool:
	var e = player.dialogue_entity
	if e != null and is_instance_valid(e) and player.is_next_too_entity(e) and player.is_facing_entity(e):
		world.dialogue.show_dialogue()
		return true
	return false


func _try_interact_adjacent_entity() -> bool:
	var p := player
	var cands: Array = world.queries.entities_in_screen(p).filter(func(e): return not e.is_dying and not e.is_dead and p.is_in_reach(e.x, e.y))
	if cands.is_empty():
		return false
	cands.sort_custom(func(a, b): return Types.real_distance(p.x, p.y, a.x, a.y) < Types.real_distance(p.x, p.y, b.x, b.y))
	p.set_target(cands[0])
	p.look_at_entity(cands[0])
	return _process_target()


## Interact with the current target, near or far (out of reach,
## process_input -> player_interact walks to it / attacks from range). A
## target that left the screen or died is dropped and false returned, so
## make_player_interact_next_to falls back to the faced / adjacent / closest
## entity.
func _try_interact_existing_target() -> bool:
	var p := player
	if not p.has_target():
		return false
	if not world.queries.is_visible_entity(p.target):
		p.clear_target()
		return false
	# An NPC target the player isn't next to and facing: don't walk to it --
	# target the next closest entity instead.
	if p.target is Npc and not (p.is_next_too_entity(p.target) and p.is_facing_entity(p.target)):
		return _retarget_from_npc()
	if p.can_reach_target() and not p.is_moving():
		p.look_at_entity(p.target)
	return _process_target()


## Swap an NPC target for the closest non-NPC entity (same order as the target
## key, player_target_closest_entity, but NPCs are always left out --
## otherwise, with several NPCs on screen, it could just pick another NPC
## that's out of reach too). The new target is interacted with only when it's
## already in reach; one further away is just targeted. No other entity:
## target cleared and false returned, so make_player_interact_next_to carries
## on with its other fallbacks.
func _retarget_from_npc() -> bool:
	var p := player
	p.clear_target()
	p.target_index = 0
	if not player_target_closest_entity(0, true):
		return false
	if not p.can_reach_target():
		return true
	p.look_at_entity(p.target)
	return _process_target()


func _try_interact_closest_entity() -> bool:
	var p := player
	var prev = p.target
	p.target_index = 0
	player_target_closest_entity(0)
	if prev != p.target and not p.can_reach_target():
		return false
	return _process_target()


## exclude_npcs: leave NPCs out on every map (_retarget_from_npc).
func player_target_closest_entity(inc: int, exclude_npcs := false) -> bool:
	var p := player
	var exclude := [Types.EntityType.NODE, Types.EntityType.PLAYER]
	if exclude_npcs or (current_map and current_map.map_index != 0):
		exclude += [Types.EntityType.NPCMOVE, Types.EntityType.NPCSTATIC]
	var list: Array = world.queries.entities_in_screen(p).filter(func(e): return not (e.type in exclude or e.is_dying or e.is_dead or e is ItemEntity))
	if list.is_empty():
		p.target_index = 0
		return false
	# Order: the entity next to the player that it is facing first, then any
	# other entity next to the player, then the rest; nearest first in each.
	list.sort_custom(func(a, b):
		var ra := _target_rank(a)
		var rb := _target_rank(b)
		if ra != rb:
			return ra < rb
		return Types.real_distance(p.x, p.y, a.x, a.y) < Types.real_distance(p.x, p.y, b.x, b.y))
	# No target (or it left the list): take the first in that order. Next /
	# previous (inc != 0) steps from the current target's place in the list,
	# which is re-sorted on every press, so it never lands on the same entity.
	var cur := list.find(p.target) if p.has_target() else -1
	var index := 0
	if inc != 0 and cur != -1:
		index = posmod(cur + inc, list.size())
	p.target_index = index
	p.set_target(list[index])
	return true


## Targeting priority (player_target_closest_entity): 0 = next to the player
## and faced, 1 = next to the player, 2 = anything else on screen.
func _target_rank(e) -> int:
	var p := player
	if not p.is_next_too_entity(e):
		return 2
	return 0 if p.is_facing_entity(e) else 1


func make_player_go_to_item(item) -> void:
	if not player.is_next_too_entity(item):
		player.follow(item)
	else:
		client.send_loot_move(item)


func make_npc_talk(npc) -> void:
	var p := player
	if npc == null:
		return
	if not p.is_next_too_entity(npc):
		p.follow(npc)
		return
	# The server checks the distance with its own (slightly delayed) copy of
	# our position, so give it one round trip to catch up after walking.
	var talk := func():
		if is_instance_valid(npc):
			client.send_talk_to_npc(npc.type, npc.id)
	if npc.type == Types.EntityType.NPCMOVE:
		Game.after(Constants.G_ROUNDTRIP, talk)
		p.remove_target()
		return
	var t: String = npc.title()
	if t in ["Craft", "Beginner shop", "Bank", "Enchant", "Repair", "Auction", "Looks"] and hud and hud.windows.size() > 0:
		match t:
			"Craft": hud.open_window("craft")
			"Beginner shop": hud.window("store").open_levels(1, 100)
			"Bank": hud.open_window("bank")
			"Enchant": hud.window("inventory").open_mode(ItemActions.Mode.ENCHANT)
			"Repair": hud.window("inventory").open_mode(ItemActions.Mode.REPAIR)
			"Auction": hud.open_window("auction")
			"Looks": hud.open_window("looks")
		# Quests aren't theirs to give, but a player can still have one from a
		# craft NPC of before: it is handed in by talking to it.
		if world.data.quests.values().any(func(q): return q.npc_quest_id == npc.npc_quest_id and q.status != Quest.Status.COMPLETE):
			Game.after(Constants.G_ROUNDTRIP, talk)
	else:
		world.bubbles.erase(npc.id)
		Game.after(Constants.G_ROUNDTRIP, talk)
	p.remove_target()


func _try_interact_harvest_tiles() -> bool:
	var p := player
	if p.has_target():
		return false
	# A harvest tile the player holds -- or carries -- the right weapon for.
	var ok := func(x: int, y: int) -> bool:
		var t := current_map.harvest_tile_type(x >> 4, y >> 4)
		return t != "" and world.combat.can_harvest_with(t)
	var pos := p.next_tile()
	if ok.call(pos.x, pos.y):
		world.combat.make_player_harvest(pos.x, pos.y)
		return true
	for spot in p.get_spots_around(p.x, p.y, 1):
		if spot.x == pos.x and spot.y == pos.y:
			continue
		if ok.call(int(spot.x), int(spot.y)):
			world.combat.make_player_harvest(spot.x, spot.y)
			return true
	return false


## Block.pickup() / Block.place()
func pickup_block(b) -> void:
	player.holding_block = b
	client.send([Types.Messages.CW_BLOCK_MODIFY, 0, b.id, b.x, b.y])


func place_block(b) -> void:
	var pos := player.next_tile()
	var x := int((floori(pos.x / float(TS)) + 0.5) * TS)
	var y := int((floori(pos.y / float(TS)) + 0.5) * TS)
	if current_map.is_colliding(x, y):
		return
	b.set_pos(x, y)
	player.holding_block = null
	client.send([Types.Messages.CW_BLOCK_MODIFY, 1, b.id, b.x, b.y])
