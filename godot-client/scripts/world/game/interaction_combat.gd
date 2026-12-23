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

class_name InteractionCombat
extends WorldModule
## Attacking and harvesting with the weapon in hand. Port of
## client/js/game/gameinteractioncombat.js.

## {prev_kind, tool_kind, slot} while a weapon swap is waiting to be undone.
var _harvest_swap: Dictionary = {}


func make_player_attack(e) -> bool:
	var p := player
	if p.is_stunned:
		return false
	var res := p.make_attack(e)
	match res:
		"attack_ok":
			# An armed hit-based skill executes with this attack (see
			# ItemActions.execute_skill / skill_fired).
			# The skill packet (CW_SKILL) goes to the server before the attack
			# packet, so the skill is applied first and the attack itself
			# carries no skill (-1).
			# The skill rides on the attack packet: a separate CW_SKILL sent
			# right after walking in was range-checked before the server had
			# the player's final position/facing and was dropped. The server
			# applies it once the attack passes its checks, before its damage.
			var skill := p.attack_skill
			p.attack_skill = -1
			client.send_attack(p, p.target, skill)
			# Bow: an arrow flies to the target now (others see theirs from the
			# server's damage message, on_damage()).
			if p.shoots_arrows():
				SkillFx.shoot_arrow(world, p, p.target)
			if skill >= 0:
				actions.skill_fired(skill)
			if audio:
				audio.play_sound("hit%d" % randi_range(1, 2))
			p.attack_cooldown.duration = 1000
			p.attack_cooldown.last_time = world.current_time
			schedule_attack_retry(Constants.ATTACK_MAX)
			return true
		"attack_outoftime":
			schedule_attack_retry(p.attack_cooldown.duration - (world.current_time - p.attack_cooldown.last_time))
			return false
		"attack_toofar", "attack_aborted":
			if p.has_target():
				schedule_attack_retry(Constants.ATTACK_MAX)
			return false
	return false


func schedule_attack_retry(delay: int) -> void:
	var p := player
	p.cancel_attack_delay()
	p.attack_delay = Game.after(maxi(0, delay) + 16, func():
		if p.is_dead or p.is_dying:
			return
		# Stunned: carry on attacking once it wears off.
		if p.is_stunned:
			schedule_attack_retry(100)
			return
		# Turned from the target to another entity next to the player: attack
		# it when it's an enemy; an NPC / node ends the attack loop (no
		# talking to it or harvesting it until the player interacts).
		var faced = world.targeting.faced_switch_target()
		if faced != null:
			if is_attackable(faced):
				p.set_target(faced)
				make_player_attack(faced)
			return
		var pos := p.next_tile()
		var ahead = world.queries.get_entity_at(pos.x, pos.y)
		if ahead != null and is_attackable(ahead) and world.targeting.try_interact_faced_entity():
			return
		if p.has_target():
			make_player_attack(p.target))


func is_attackable(e) -> bool:
	return e is Mob or (e is Player and e != player)


func make_player_harvest_entity(e) -> void:
	var p := player
	if p.is_stunned:
		return
	if not p.is_next_too_entity(e):
		p.follow(e)
		return
	if not ensure_harvest_weapon(str(e.weapon_type) if str(e.weapon_type) != "" else "any"):
		hud.add_notification(GameData.tr_lang("HARVEST_WRONG_TYPE", [e.weapon_type]))
		return
	p.look_at_entity(e)
	p.harvest_on(str(e.weapon_type))
	if e.kind == Types.NODE_CHEST_KIND and audio:
		audio.play_sound("chest")
	client.send_harvest_entity(e)


## game.makePlayerHarvest(): use an axe/hammer on a tree / rock tile. The
## right tool is equipped from the inventory first when needed.
func make_player_harvest(px: int, py: int) -> void:
	var p := player
	if p.is_stunned:
		return
	var t := current_map.harvest_tile_type(px >> 4, py >> 4)
	if t == "":
		if data.has_harvest_weapon():
			hud.add_notification(GameData.tr_lang("HARVEST_WRONG_TYPE", [data.weapon_type()]))
		else:
			hud.add_notification(GameData.tr_lang("HARVEST_NO_WEAPON"))
		return
	if not ensure_harvest_weapon(t):
		if data.has_harvest_weapon():
			hud.add_notification(GameData.tr_lang("HARVEST_WRONG_TYPE", [t]))
		else:
			hud.add_notification(GameData.tr_lang("HARVEST_NO_WEAPON"))
		return
	p.look_at_tile(px, py)
	p.harvest_on(t)
	client.send_harvest(px, py)


# ------------------------------------------------- harvest weapon auto-swap
# Harvesting a node / tile that needs a weapon type the player isn't holding
# equips one of that type from the inventory; when the harvest ends (done or
# aborted) the weapon it replaced is equipped again. Equipping is a swap on
# the server, so the old weapon lands in the tool's inventory slot.

## Inventory slot of the best weapon of type `t` ("axe", "hammer") the
## player can equip, -1 if none. Weapons above the player's level are skipped
## (the server refuses to equip them); then unbroken beats broken (durability
## 0), then highest weapon level (modifier), enchant, durability.
func harvest_weapon_slot(t: String) -> int:
	var best := -1
	var best_rank: Array = []
	for i in range(data.inventory.size()):
		var r = data.inventory[i]
		if r == null:
			continue
		var k := int(r.kind)
		if not ItemTypes.is_weapon(k) or ItemTypes.type_of(k) != t:
			continue
		var wlevel := int(ItemTypes.data(k).get("modifier", 0))
		if wlevel > int(player.level):
			continue
		var rank := [1 if int(r.dur) > 0 else 0, wlevel, int(r.number), int(r.dur)]
		if best < 0 or _rank_greater(rank, best_rank):
			best = i
			best_rank = rank
	return best


func _rank_greater(a: Array, b: Array) -> bool:
	for i in range(a.size()):
		if a[i] != b[i]:
			return a[i] > b[i]
	return false


## Holding a weapon of type `t`, or carrying one to swap to.
func can_harvest_with(t: String) -> bool:
	return data.has_harvest_weapon(t) or harvest_weapon_slot(t) >= 0


## Make sure a weapon of type `t` is (being) equipped. False when the player
## has none.
func ensure_harvest_weapon(t: String) -> bool:
	if t == "any" or data.has_harvest_weapon(t):
		return true
	var slot := harvest_weapon_slot(t)
	if slot < 0:
		return false
	var kind := int(data.inventory[slot].kind)
	if _harvest_swap.is_empty():
		_harvest_swap = {"prev_kind": data.weapon_kind(), "tool_kind": kind, "slot": slot}
	else:
		# Already swapped for an earlier harvest that hasn't been undone:
		# keep the original weapon to go back to.
		_harvest_swap.tool_kind = kind
		_harvest_swap.slot = slot
	actions.use_item(PlayerData.Store.INVENTORY, slot)
	return true


## The harvest ended: re-equip the weapon ensure_harvest_weapon() replaced.
## Nothing when there was no swap, no weapon before it, or the player has
## changed weapon since.
func restore_harvest_weapon() -> void:
	if _harvest_swap.is_empty():
		return
	var s := _harvest_swap
	_harvest_swap = {}
	var prev := int(s.prev_kind)
	if prev <= 0 or data.weapon_kind() != int(s.tool_kind):
		return
	var slot := int(s.slot)
	var r = data.inventory[slot] if slot >= 0 and slot < data.inventory.size() else null
	if r == null or int(r.kind) != prev:
		slot = -1
		for i in range(data.inventory.size()):
			var ri = data.inventory[i]
			if ri != null and int(ri.kind) == prev:
				slot = i
				break
	if slot >= 0:
		actions.use_item(PlayerData.Store.INVENTORY, slot)
