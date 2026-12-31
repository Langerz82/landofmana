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

class_name SpawnCallbacks
extends WorldModule
## Entities appearing, dying and leaving. Port of
## client/js/clientcallback/clientcallbacksspawn.js, onSpawn() in
## client/js/gameclient/gameclient.js and client/js/entity/entityfactory.js.


func on_spawn(p: Dictionary) -> void:
	var id: int = p.id
	var type: int = p.type
	var midx: int = p.map
	if current_map == null or not current_map.loaded or current_map.map_index != midx or id == player.id:
		return
	if entities.has(id):
		world.remove_entity(entities[id])
	if type == Types.EntityType.ITEM or type == Types.EntityType.ITEMLOOT:
		var item := ItemEntity.new()
		item.id = id
		item.type = type
		item.kind = p.kind
		item.map_index = midx
		item.orientation = p.orientation
		item.count = p.count
		item.set_pos(p.x, p.y)
		world.add_entity(item)
		item.setup_item()
		return
	var e: Entity = null
	match type:
		Types.EntityType.PLAYER:
			e = Player.new()
		Types.EntityType.MOB:
			e = Mob.new()
		Types.EntityType.NPCSTATIC, Types.EntityType.NPCMOVE:
			e = Npc.new()
		Types.EntityType.NODE, Types.EntityType.BLOCK, Types.EntityType.TRAP:
			e = StaticEntity.new()
		_:
			return
	e.id = id
	e.type = type
	e.kind = p.kind
	e.map_index = midx
	e.ename = p.name
	e.world = world
	_spawn_entity(p, e)


## The server's sprite override if it sent one that exists, otherwise the
## sprite the entity's kind names in the shared data.
func _spawn_sprite(p: Dictionary, e):
	var sprite_override = p.get("sprite")
	if sprite_override:
		var def = GameData.get_sprite(sprite_override)
		if def != null:
			return def
		push_warning("Unknown sprite override \"%s\" for entity %d, using its kind's sprite" % [sprite_override, e.id])
	return GameData.get_sprite(e.get_sprite_name())


## `p`: WC_SPAWN's fields (shared/js/packets.js); which there are depends on the type.
func _spawn_entity(p: Dictionary, e) -> void:
	e.set_pos(p.x, p.y)
	e.level = p.get("level", 0)
	if e is Mob:
		e.setup_kind(e.kind, e.level)
		# Its area's "aggro" can override its kind's isAggressive.
		e.is_aggressive = p.aggressive == 1
	if p.has("hpMax"):
		e.set_hp_max(p.hpMax)
		e.set_hp(p.hp)
	world.add_entity(e)
	if e is Player:
		e.set_sprite_by_index(0, p.sprite0)
		e.set_sprite_by_index(1, p.sprite1)
	elif e is Mob:
		e.set_sprite(_spawn_sprite(p, e))
	elif e is Npc:
		e.set_sprite(_spawn_sprite(p, e))
		e.npc_quest_id = p.npcQuestId
		if e.ename == "" and e.type == Types.EntityType.NPCSTATIC:
			e.ename = e.title()
		world.npcs[e.id] = e
	elif e is StaticEntity:
		match e.type:
			Types.EntityType.NODE:
				e.set_sprite(_spawn_sprite(p, e))
				e.weapon_type = p.weaponType
				e.idle_speed = 150 + randi_range(0, 150)
				e.animate("idle_down", e.idle_speed)
			Types.EntityType.BLOCK:
				e.set_sprite(_spawn_sprite(p, e))
				var parts: PackedStringArray = str(e.ename).split("-")
				e.animate(parts[1] if parts.size() > 1 else "idle", e.idle_speed)
			Types.EntityType.TRAP:
				e.set_sprite(_spawn_sprite(p, e))
				e.animate("on", e.idle_speed)
	if e is EntityMoving:
		e.set_orientation(p.orientation)
		e.idle(p.orientation)
	if e is Character:
		var c: Character = e
		c.request_path_cb = func(px: int, py: int):
			var p2 := world.movement.find_path(c, px, py)
			return p2 if p2.size() > 1 else null
		c.death_cb = func(): _on_entity_death(c)


func _on_entity_death(c) -> void:
	if c == player:
		return
	if player.target == c:
		player.remove_target()
		player.cancel_attack_delay()
		player.target_index = 0
	c.is_dying = true
	c.force_stop()
	c.freeze = true
	var death = GameData.get_sprite("death")
	if death:
		c.set_sprite(death)
		c.current_anim = null
		c.set_animation("death", 150, 1, func():
			c.is_dead = true
			world.remove_entity(c))
	else:
		world.remove_entity(c)
	if world.queries.is_visible_entity(c) and audio:
		audio.play_sound("kill%d" % randi_range(1, 2))


func on_despawn(p: Dictionary) -> void:
	if world.map_index != p.map:
		return
	var e = entities.get(p.id)
	if e == null or e == player:
		return
	if e is Character:
		if not e.is_dying and not e.is_dead:
			e.die()
	else:
		world.remove_entity(e)
