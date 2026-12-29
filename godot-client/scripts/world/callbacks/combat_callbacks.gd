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

class_name CombatCallbacks
extends WorldModule
## Damage, healing and misses. Port of
## client/js/clientcallback/clientcallbackscombat.js.


func on_damage(d: Array) -> void:
	var s = entities.get(Types.to_int(d[0]))
	var t = entities.get(Types.to_int(d[1]))
	if s == null or t == null:
		return
	var o := Types.to_int(d[2])
	var hp_mod := Types.to_int(d[3])
	# d[10] = 1: a weapon attack (not a DoT tick / trap). Another player's
	# bow attack: draw its arrow (ours was drawn when we attacked).
	if s != player and s is Player and d.size() > 10 and Types.to_int(d[10]) == 1 \
			and s.shoots_arrows() and (world.queries.is_visible_entity(s, 2) or world.queries.is_visible_entity(t, 2)):
		SkillFx.shoot_arrow(world, s, t)
	on_change_points([t.id, d[4], d[5], hp_mod, d[7], d[8], d[6], Types.to_int(d[9]) if d.size() > 9 else 0])
	# An attack that took no health missed. (Older servers don't send d[10].)
	if hp_mod == 0 and (d.size() <= 10 or Types.to_int(d[10]) == 1):
		world.texts.add_info("miss", t.x, t.y - 15, "health")
	# Another character attacked: it turns to its target and swings / draws.
	# d[10] says whether this was an attack; it used to be guessed from
	# hp_mod < 0, so misses showed no swing (a bow user stood still while its
	# arrow flew) and DoT ticks made the caster swing every 2 seconds. Older
	# servers don't send d[10]: keep the old guess for them.
	var is_attack := Types.to_int(d[10]) == 1 if d.size() > 10 else hp_mod < 0
	if is_attack and s != player and s is Character and is_instance_valid(s):
		# The server's orientation is the attacker's own facing; if it doesn't
		# face the target (stale, or an older client), turn it to.
		s.set_orientation(o)
		if not s.is_facing_entity(t):
			s.look_at_entity(t)
		s.hit(s.orientation)


func on_change_points(d: Array) -> void:
	var id := Types.to_int(d[0])
	var hp := Types.to_int(d[1])
	var hp_max := Types.to_int(d[2])
	var hp_mod := Types.to_int(d[3])
	var ep := Types.to_int(d[4])
	var ep_max := Types.to_int(d[5])
	var crit := Types.to_int(d[7]) if d.size() > 7 else 0
	if id <= 0:
		return
	var e = entities.get(id)
	if e == null or not (e is Character):
		return
	# damage info (clientcallbackscombat.js showDamageInfo). Nothing for no change
	# in health: only energy or the maximums changed (a level-up sends several).
	# A miss is on_damage()'s to show.
	if hp_mod < 0:
		world.texts.add_info(str(-hp_mod), e.x, e.y - 15, "crit" if crit > 0 else "inflicted", 1500 if crit > 0 else 1000)
		if world.queries.is_visible_entity(e) and audio:
			audio.play_sound("hurt")
	elif hp_mod > 0:
		world.texts.add_info(str(hp_mod), e.x, e.y - 15, "healed")
	e.stats.hpMax = hp_max
	e.stats.epMax = ep_max
	e.stats.ep = clampi(ep, 0, ep_max)
	e.stats.hp = clampi(hp, 0, hp_max)
	if e.stats.hp == 0 and not e.is_dying and not e.is_dead:
		e.die()
	if e == player:
		if hud:
			hud.update_bars(player)
	elif hud and player.target == e:
		hud.set_target(e)
