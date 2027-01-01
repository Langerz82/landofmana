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

class_name Character
extends EntityMoving
## Port of shared/js/entity/character/*.js (hp, combat, targeting) and
## client/js/entity/character/character.js.

var atk_speed := 64
var attack_cooldown: GTimer
var attack_range := 1
var target = null
var is_stunned := false

# Timed skill effects on this character (WC_SKILLEFFECTS), drawn as icons over
# it (Overlay), a sprite tint and looping particles (SkillFx):
# [{skill, kind, debuff, until (ticks ms; 0 = until the server says), total (ms)}]
var skill_effects: Array = []
var _fx_auras: Dictionary = {}   # skill index -> CPUParticles2D
var _fx_tint := Color.WHITE

var death_cb: Callable = Callable()
var settarget_cb: Callable = Callable()
var removetarget_cb: Callable = Callable()


func _init() -> void:
	super._init()
	orientation = Types.Orientation.DOWN
	set_attack_rate(64)
	stats = empty_bars()


func is_character() -> bool:
	return true


func set_attack_rate(rate: int) -> void:
	attack_cooldown = GTimer.new(rate)


# --------------------------------------------------------------------- hp

func set_hp(v: int) -> void:
	stats.hp = v


## The stats of Types.BARS, at 0.
static func empty_bars() -> Dictionary:
	var out := {}
	for bar in Types.BARS:
		out[bar] = 0
		out[bar + "Max"] = 0
	return out


## Also fills the bar.
func set_bar_max(bar: String, v: int) -> void:
	stats[bar + "Max"] = v
	stats[bar] = v


func set_hp_max(v: int) -> void:
	set_bar_max("hp", v)


# ----------------------------------------------------------------- combat

func hit(o: int = 0) -> bool:
	set_orientation(o if o != 0 else orientation)
	fsm = "ATTACK"
	animate("atk", atk_speed, 1, func():
		fsm = "IDLE"
		idle(orientation))
	return true


func dead() -> void:
	is_dead = true
	is_dying = false
	force_stop()
	freeze = true


func die() -> void:
	force_stop()
	remove_target()
	is_dying = true
	clear_skill_effects()   # once dying, so the end of a stun doesn't start a walk
	freeze = true
	if death_cb.is_valid():
		death_cb.call()


func can_attack(_time: int = 0) -> bool:
	return not is_dead and attack_cooldown.try_use()


func force_stop() -> void:
	_force_stop()
	if not is_dying and not is_dead and not has_animation("atk"):
		idle(orientation)


func follow_attack(e) -> bool:
	var spot = get_closest_spot(e, 1, attack_range, true)
	if spot != null:
		move_to(spot.x, spot.y)
		return true
	return false


# -------------------------------------------------------------- targeting

func set_target(c) -> void:
	if c == null or c.is_dying or c.is_dead:
		remove_target()
		return
	if target != c:
		if has_target():
			remove_target()
		target = c
		if settarget_cb.is_valid():
			settarget_cb.call(c, true)


func remove_target() -> void:
	if target != null:
		if removetarget_cb.is_valid():
			removetarget_cb.call(target.id if is_instance_valid(target) else 0)
		target = null


func clear_target() -> void:
	target = null


func has_target() -> bool:
	if target != null and not is_instance_valid(target):
		target = null
	return target != null


func can_reach_target() -> bool:
	return has_target() and can_reach(target)


func can_interact(e) -> bool:
	return is_next_too_entity(e) and is_facing_entity(e)


func can_reach(e) -> bool:
	if e == null:
		return false
	if attack_range == 1:
		return is_next_too_entity(e) and is_facing_entity(e)
	if attack_range > 1:
		return is_within_dist_entity(e, attack_range * TS) and world.current_map.has_clear_shot(x, y, e.x, e.y)
	return false


# ------------------------------------------------------------ skill effects

func set_skill_effects(list: Array) -> void:
	skill_effects = list
	var active := {}
	var tint := Color.WHITE
	var stun := false
	for se in skill_effects:
		active[se.skill] = true
		tint *= SkillFx.skill_style(se.skill).tint
		stun = stun or se.kind == "stun"
	_fx_tint = tint
	# Stunned (Daze / Thunderclap): no walking until it wears off, like the
	# server, which ignores our moves meanwhile.
	if is_stunned != stun:
		is_stunned = stun
		if world != null:
			world.movement.on_stun_change(self)
	for k in _fx_auras.keys():
		if not active.has(k):
			var a = _fx_auras[k]
			_fx_auras.erase(k)
			if is_instance_valid(a):
				if is_inside_tree():
					a.emitting = false   # let the last particles fade, then go
					get_tree().create_timer(a.lifetime).timeout.connect(a.queue_free)
				else:
					a.queue_free()
	for k in active:
		if not _fx_auras.has(k):
			var a := SkillFx.make_aura(k)
			if a != null:
				add_child(a)
				a.emitting = true
				_fx_auras[k] = a


func clear_skill_effects() -> void:
	if not skill_effects.is_empty() or not _fx_auras.is_empty():
		set_skill_effects([])


func sync_view() -> void:
	super.sync_view()
	if not skill_effects.is_empty():
		# Drop effects that ran out (the server's end notice normally comes
		# at the same time; this covers a lost or late one).
		var now := Time.get_ticks_msec()
		var keep: Array = []
		for se in skill_effects:
			if se.until <= 0 or now < se.until:
				keep.append(se)
		if keep.size() != skill_effects.size():
			set_skill_effects(keep)
	for v in _views:
		if v != null:
			v.modulate = _fx_tint
	var show_fx := not (is_dead or is_dying or hidden_by_area)
	for a in _fx_auras.values():
		if is_instance_valid(a):
			a.visible = show_fx
