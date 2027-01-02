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


func on_damage(p: Dictionary) -> void:
	var s = entities.get(p.source)
	var t = entities.get(p.target)
	# The attacker may be unknown here: a poison goes on after the player who cast it
	# has died, left or walked out of sight. It counts all the same.
	if t == null:
		return
	var hp_mod: int = p.change
	var is_attack: bool = p.isAttack == 1   # by weapon (not a DoT tick / trap)
	# Another player's bow attack: draw its arrow (ours was drawn when we attacked).
	if s != player and s is Player and is_attack \
			and s.shoots_arrows() and (world.queries.is_visible_entity(s, 2) or world.queries.is_visible_entity(t, 2)):
		SkillFx.shoot_arrow(world, s, t)
	change_bar(t, "hp", p.hp, p.hpMax, hp_mod, p.crit)
	_show_bars(t)
	# An attack that took no health missed.
	if hp_mod == 0 and is_attack:
		world.texts.add_info("miss", t.x, t.y - 15, "health")
	# Another character attacked: it turns to its target and swings / draws,
	# also for a miss, but not for a DoT tick.
	if is_attack and s != player and s is Character and is_instance_valid(s):
		# The server's orientation is the attacker's own facing; if it doesn't
		# face the target (stale, or an older client), turn it to.
		s.set_orientation(p.orientation)
		if not s.is_facing_entity(t):
			s.look_at_entity(t)
		s.hit(s.orientation)


func on_change_points(p: Dictionary) -> void:
	var e = entities.get(p.id)
	if e == null or not (e is Character):
		return
	for i in range(Types.BARS.size()):
		change_bar(e, Types.BARS[i], p.bars[i * 3], p.bars[i * 3 + 1], p.bars[i * 3 + 2])
	_show_bars(e)


func change_bar(e: Character, bar: String, value: int, bar_max: int, change: int, crit := 0) -> void:
	e.stats[bar + "Max"] = bar_max
	e.stats[bar] = clampi(value, 0, bar_max)
	if bar != "hp":
		return
	# damage info (clientcallbackscombat.js showDamageInfo). Nothing for no change
	# in health: only the maximum changed (a level-up sends several).
	# A miss is on_damage()'s to show.
	if change < 0:
		world.texts.add_info(str(-change), e.x, e.y - 15, "crit" if crit > 0 else "inflicted", 1500 if crit > 0 else 1000)
		if world.queries.is_visible_entity(e) and audio:
			audio.play_sound("hurt")
	elif change > 0:
		world.texts.add_info(str(change), e.x, e.y - 15, "healed")
	if e.stats.hp == 0 and not e.is_dying and not e.is_dead:
		e.die()


## Draws the bars of a character that has them on the screen.
func _show_bars(e: Character) -> void:
	if hud == null:
		return
	if e == player:
		hud.update_bars(player)
	elif player.target == e:
		hud.set_target(e)
