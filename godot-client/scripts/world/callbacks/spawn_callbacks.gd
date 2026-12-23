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

## Where a spawn packet carries its optional sprite override: right after each
## type's own fields (gameserver Messages.Spawn; the JS client's
## SPRITE_OVERRIDE_INDEX). Missing or empty means "draw the kind's own sprite".
const SPRITE_OVERRIDE_INDEX := {
	Types.EntityType.MOB: 12,
	Types.EntityType.NODE: 10,
	Types.EntityType.NPCSTATIC: 9,
	Types.EntityType.NPCMOVE: 9,
	Types.EntityType.TRAP: 9,
	Types.EntityType.BLOCK: 8,
}


func on_spawn(pkt: Array) -> void:
	var id := Types.to_int(pkt[0])
	var type := Types.to_int(pkt[1])
	var kind := Types.to_int(pkt[2])
	var ename := str(pkt[3]) if pkt[3] != null else ""
	var midx := Types.to_int(pkt[4])
	var px := Types.to_int(pkt[5])
	var py := Types.to_int(pkt[6])
	if current_map == null or not current_map.loaded or current_map.map_index != midx or id == player.id:
		return
	if entities.has(id):
		world.remove_entity(entities[id])
	if type == Types.EntityType.ITEM or type == Types.EntityType.ITEMLOOT:
		var item := ItemEntity.new()
		item.id = id
		item.type = type
		item.kind = kind
		item.map_index = midx
		item.orientation = Types.to_int(pkt[7]) if pkt.size() > 7 else 0
		item.count = Types.to_int(pkt[8]) if pkt.size() > 8 else 1
		item.set_pos(px, py)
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
	e.kind = kind
	e.map_index = midx
	e.ename = ename
	e.world = world
	_spawn_entity(pkt, e)


## The server's sprite override if it sent one that exists, otherwise the
## sprite the entity's kind names in the shared data.
func _spawn_sprite(pkt: Array, e):
	var i: int = SPRITE_OVERRIDE_INDEX.get(e.type, -1)
	var sprite_override: String = str(pkt[i]) if i >= 0 and pkt.size() > i else ""
	if sprite_override != "":
		var def = GameData.get_sprite(sprite_override)
		if def != null:
			return def
		push_warning("Unknown sprite override \"%s\" for entity %d, using its kind's sprite" % [sprite_override, e.id])
	return GameData.get_sprite(e.get_sprite_name())


func _spawn_entity(pkt: Array, e) -> void:
	e.set_pos(Types.to_int(pkt[5]), Types.to_int(pkt[6]))
	var o := Types.to_int(pkt[7]) if pkt.size() > 7 else 2
	e.level = Types.to_int(pkt[8]) if pkt.size() > 8 else 0
	if e is Mob:
		e.setup_kind(e.kind, e.level)
		# The mob's real aggro (its area's "aggro" can override its kind's
		# isAggressive); older servers don't send it, so keep the kind's.
		if pkt.size() > 11:
			e.is_aggressive = Types.to_int(pkt[11]) == 1
	if pkt.size() > 10 and e is Character:
		e.set_hp_max(Types.to_int(pkt[10]))
		e.set_hp(Types.to_int(pkt[9]))
	world.add_entity(e)
	if e is Player:
		e.set_sprite_by_index(0, Types.to_int(pkt[12]) if pkt.size() > 12 else 0)
		e.set_sprite_by_index(1, Types.to_int(pkt[13]) if pkt.size() > 13 else 0)
	elif e is Mob:
		e.set_sprite(_spawn_sprite(pkt, e))
	elif e is Npc:
		e.set_sprite(_spawn_sprite(pkt, e))
		e.npc_quest_id = Types.to_int(pkt[8]) if pkt.size() > 8 else 0
		if e.ename == "" and e.type == Types.EntityType.NPCSTATIC:
			e.ename = e.title()
		world.npcs[e.id] = e
	elif e is StaticEntity:
		match e.type:
			Types.EntityType.NODE:
				e.set_sprite(_spawn_sprite(pkt, e))
				e.weapon_type = str(pkt[9]) if pkt.size() > 9 else ""
				e.idle_speed = 150 + randi_range(0, 150)
				e.animate("idle_down", e.idle_speed)
			Types.EntityType.BLOCK:
				e.set_sprite(_spawn_sprite(pkt, e))
				var parts: PackedStringArray = str(e.ename).split("-")
				e.animate(parts[1] if parts.size() > 1 else "idle", e.idle_speed)
			Types.EntityType.TRAP:
				e.set_sprite(_spawn_sprite(pkt, e))
				e.animate("on", e.idle_speed)
	if e is EntityMoving:
		e.set_orientation(o)
		e.idle(o)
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
		player.disengage()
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


func on_despawn(d: Array) -> void:
	if d.size() > 1 and world.map_index != Types.to_int(d[1]):
		return
	var e = entities.get(Types.to_int(d[0]))
	if e == null or e == player:
		return
	if e is Character:
		if not e.is_dying and not e.is_dead:
			e.die()
	else:
		world.remove_entity(e)
	e.clean()
