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

class_name SkillFx
extends RefCounted
## Skill visuals: the particle burst played on a skill's targets when it's
## cast (WC_SKILL_CAST), and -- while a timed effect is on an entity
## (WC_SKILLEFFECTS) -- a sprite tint and a looping particle "aura".
##
## A skill's look is picked from what its effects do (shared/data/skills2.json
## "effects"), not from its name, so new skills get a sensible look with no
## code change. To restyle one kind, edit STYLES below; to give a skill a
## different kind, edit classify().

const TS := Constants.G_TILESIZE
## Particles start from about the middle of the body, not the feet.
const BODY := Vector2(0, -TS * 0.35)

## color: particle colour. tint: sprite colour while the effect is on
## (WHITE = none; several effects multiply). burst / aura: particle presets
## in _make() (aura "" = none).
const STYLES := {
	"stun":      {"color": Color(1.0, 0.9, 0.3),   "tint": Color(0.8, 0.8, 0.75),  "burst": "flash",   "aura": "stars"},
	"frost":     {"color": Color(0.65, 0.9, 1.0),  "tint": Color(0.65, 0.85, 1.0), "burst": "nova",    "aura": "drift"},
	"poison":    {"color": Color(0.45, 1.0, 0.3),  "tint": Color(0.75, 1.0, 0.65), "burst": "splash",  "aura": "rise"},
	"weaken":    {"color": Color(0.75, 0.4, 1.0),  "tint": Color(0.9, 0.78, 1.0),  "burst": "sink",    "aura": "fall"},
	"sunder":    {"color": Color(1.0, 0.6, 0.2),   "tint": Color(1.0, 0.9, 0.8),   "burst": "shatter", "aura": "fall"},
	"heal":      {"color": Color(0.45, 1.0, 0.55), "tint": Color.WHITE,            "burst": "rise",    "aura": "rise"},
	"vampire":   {"color": Color(0.9, 0.15, 0.25), "tint": Color(1.0, 0.85, 0.85), "burst": "implode", "aura": "rise"},
	"rage":      {"color": Color(1.0, 0.35, 0.15), "tint": Color(1.0, 0.82, 0.78), "burst": "flash",   "aura": "rise"},
	"shield":    {"color": Color(0.55, 0.8, 1.0),  "tint": Color.WHITE,            "burst": "ring",    "aura": "orbit"},
	"warcry":    {"color": Color(1.0, 0.85, 0.3),  "tint": Color.WHITE,            "burst": "ring",    "aura": "rise"},
	"explosion": {"color": Color(1.0, 0.55, 0.15), "tint": Color.WHITE,            "burst": "explode", "aura": ""},
	"strike":    {"color": Color(1.0, 0.95, 0.6),  "tint": Color.WHITE,            "burst": "spark",   "aura": ""},
	"generic":   {"color": Color(1.0, 1.0, 1.0),   "tint": Color.WHITE,            "burst": "flash",   "aura": ""},
}

## Per-skill tweaks on top of its kind's style, keyed by skill name (lower
## case), so skills of the same kind still look different. Any key of a
## STYLES entry can be overridden.
const SKILL_STYLES := {
	"thunderclap":   {"color": Color(0.7, 0.85, 1.0), "burst": "spark"},
	"bandaid":       {"color": Color(0.85, 1.0, 0.7)},
	"deadly attack": {"color": Color(1.0, 0.25, 0.2)},
	"reckless fury": {"color": Color(1.0, 0.15, 0.4)},
}

static var _dot: Texture2D
static var _add_mat: CanvasItemMaterial
static var _shrink: Curve


## Kind of look for a skill (a STYLES key), from its effects:
## [who ("self" / "target"), phase, stat, base, per level].
static func classify(s: Dictionary) -> String:
	var st := {}   # "who:stat" -> base value of its first non-"end" effect
	for e in s.get("effects", []):
		if not (e is Array) or e.size() < 4 or str(e[1]) == "end":
			continue
		var key := "%s:%s" % [e[0], e[2]]
		if not st.has(key):
			st[key] = float(e[3])
	if st.has("target:freeze"):
		return "stun"
	if st.has("target:slow"):
		return "frost"
	if float(st.get("target:hp", 0.0)) < 0:
		return "poison"
	if float(st.get("target:attack", 0.0)) < 0:
		return "weaken"
	if float(st.get("target:defense", 0.0)) < 0:
		return "sunder"
	if st.has("self:lifesteal"):
		return "vampire"
	if float(st.get("self:hp", 0.0)) > 0:
		return "heal"
	if st.has("self:damage"):
		return "explosion" if int(s.get("aoe", 0)) > 0 else "strike"
	var atk := float(st.get("self:attack", 0.0))
	var dfn := float(st.get("self:defense", 0.0))
	if atk > 0 and dfn > 0:
		return "warcry"
	if atk > 0:
		return "rage"
	if dfn > 0:
		return "shield"
	return "generic"


static func kind_of(skill_index: int) -> String:
	var s := GameData.get_skill(skill_index)
	return "generic" if s.is_empty() else classify(s)


static func style(kind: String) -> Dictionary:
	return STYLES.get(kind, STYLES["generic"])


## Style for one skill: its kind's style plus any SKILL_STYLES tweaks.
static func skill_style(skill_index: int) -> Dictionary:
	var s := GameData.get_skill(skill_index)
	if s.is_empty():
		return style("generic")
	var st := style(classify(s)).duplicate()
	st.merge(SKILL_STYLES.get(str(s.get("name", "")).to_lower(), {}), true)
	return st


## True for skills cast on enemies (their icons get a red frame).
static func is_debuff(skill_index: int) -> bool:
	return str(GameData.get_skill(skill_index).get("targetType", "")).begins_with("enemy")


## One-shot particle burst on `e` for skill `skill_index`. `primary`: the
## cast's main target (an area skill's expanding ring plays there only; the
## others it caught get a small flash).
static func burst(world, e, skill_index: int, primary: bool = true) -> void:
	if world == null or world.fx_layer == null or not is_instance_valid(e) or e.is_dead or e.hidden_by_area:
		return
	var s := GameData.get_skill(skill_index)
	if s.is_empty():
		return
	var st := skill_style(skill_index)
	var preset := str(st.burst)
	var aoe := int(s.get("aoe", 0))
	if aoe > 0:
		if not primary:
			preset = "flash"
		elif preset != "explode":
			preset = "nova"
	var p := _make(preset, st.color, aoe)
	p.one_shot = true
	p.position = Vector2(e.x, e.y) + e.draw_offset + BODY
	world.fx_layer.add_child(p)
	p.emitting = true
	p.finished.connect(p.queue_free)


## Looping particles shown on an entity while skill `skill_index`'s effect is
## on it, or null for kinds without one. The caller adds it as a child of the entity.
static func make_aura(skill_index: int) -> CPUParticles2D:
	var st := skill_style(skill_index)
	if str(st.aura) == "":
		return null
	var p := _make(str(st.aura), st.color, 0)
	p.one_shot = false
	p.explosiveness = 0.0
	p.z_index = 1   # over the entity's own sprite layers
	return p


static func _make(preset: String, color: Color, aoe: int) -> CPUParticles2D:
	var p := CPUParticles2D.new()
	p.name = "SkillFx_" + preset
	p.emitting = false
	p.texture = _dot_texture()
	p.material = _additive()
	p.color_ramp = _fade(color)
	p.scale_amount_curve = _shrink_curve()
	p.local_coords = false
	p.explosiveness = 0.9
	p.direction = Vector2(0, -1)
	p.spread = 180.0
	p.gravity = Vector2.ZERO
	p.position = BODY
	var reach := 1.0 + 0.35 * maxi(aoe - 1, 0)   # bigger rings for wider areas
	match preset:
		# ---- bursts (one shot)
		"flash":
			_setup(p, 24, 0.5, 25, 45, 0.25, 0.45)
			p.damping_min = 40.0
			p.damping_max = 60.0
		"spark":
			_setup(p, 16, 0.35, 50, 80, 0.15, 0.3)
			p.damping_min = 120.0
			p.damping_max = 160.0
		"explode":
			_setup(p, 48, 0.7, 60 * reach, 110 * reach, 0.35, 0.6)
			p.damping_min = 60.0
			p.damping_max = 90.0
			p.gravity = Vector2(0, -15)
			p.explosiveness = 1.0
		"nova":
			_setup(p, 40, 0.8, 50 * reach, 80 * reach, 0.3, 0.5)
			p.damping_min = 50.0
			p.damping_max = 70.0
			p.explosiveness = 1.0
		"splash":
			_setup(p, 28, 0.7, 30, 60, 0.25, 0.4)
			p.spread = 60.0
			p.gravity = Vector2(0, 90)
		"sink":
			_setup(p, 24, 0.9, 10, 20, 0.25, 0.4)
			p.emission_shape = CPUParticles2D.EMISSION_SHAPE_RECTANGLE
			p.emission_rect_extents = Vector2(8, 2)
			p.position = BODY + Vector2(0, -TS * 0.5)
			p.direction = Vector2(0, 1)
			p.spread = 20.0
			p.gravity = Vector2(0, 20)
		"shatter":
			_setup(p, 24, 0.6, 40, 70, 0.2, 0.35)
			p.gravity = Vector2(0, 120)
		"rise":
			_setup(p, 24, 0.9, 15, 30, 0.25, 0.4)
			p.emission_shape = CPUParticles2D.EMISSION_SHAPE_RECTANGLE
			p.emission_rect_extents = Vector2(7, 4)
			p.spread = 15.0
			p.gravity = Vector2(0, -20)
		"implode":
			_setup(p, 28, 0.5, 0, 0, 0.25, 0.4)
			p.emission_shape = CPUParticles2D.EMISSION_SHAPE_SPHERE_SURFACE
			p.emission_sphere_radius = 18.0
			p.radial_accel_min = -140.0
			p.radial_accel_max = -100.0
		"ring":
			_setup(p, 32, 0.6, 40, 50, 0.25, 0.35)
			p.emission_shape = CPUParticles2D.EMISSION_SHAPE_SPHERE_SURFACE
			p.emission_sphere_radius = 4.0
			p.damping_min = 30.0
			p.damping_max = 40.0
			p.explosiveness = 1.0
		# ---- auras (looping; local_coords keeps them on a moving entity)
		"stars":
			_setup(p, 5, 1.2, 0, 0, 0.2, 0.3)
			p.emission_shape = CPUParticles2D.EMISSION_SHAPE_SPHERE_SURFACE
			p.emission_sphere_radius = 6.0
			p.orbit_velocity_min = 0.7
			p.orbit_velocity_max = 0.7
			p.local_coords = true
			p.position = Vector2(0, -TS - 2)
		"orbit":
			_setup(p, 8, 1.4, 0, 0, 0.15, 0.25)
			p.emission_shape = CPUParticles2D.EMISSION_SHAPE_SPHERE_SURFACE
			p.emission_sphere_radius = 9.0
			p.orbit_velocity_min = 0.5
			p.orbit_velocity_max = 0.5
			p.local_coords = true
		"drift":
			_setup(p, 6, 1.2, 0, 4, 0.15, 0.25)
			p.emission_shape = CPUParticles2D.EMISSION_SHAPE_RECTANGLE
			p.emission_rect_extents = Vector2(8, 8)
			p.gravity = Vector2(0, 8)
		"fall":
			_setup(p, 5, 1.0, 5, 10, 0.15, 0.25)
			p.emission_shape = CPUParticles2D.EMISSION_SHAPE_RECTANGLE
			p.emission_rect_extents = Vector2(6, 2)
			p.position = BODY + Vector2(0, -TS * 0.5)
			p.direction = Vector2(0, 1)
			p.spread = 20.0
			p.gravity = Vector2(0, 10)
		_:   # "rise" aura and anything else: slow motes floating up
			_setup(p, 6, 1.0, 8, 14, 0.15, 0.25)
			p.emission_shape = CPUParticles2D.EMISSION_SHAPE_RECTANGLE
			p.emission_rect_extents = Vector2(6, 4)
			p.spread = 15.0
			p.gravity = Vector2(0, -6)
	return p


static func _setup(p: CPUParticles2D, amount: int, lifetime: float, v_min: float, v_max: float, s_min: float, s_max: float) -> void:
	p.amount = amount
	p.lifetime = lifetime
	p.initial_velocity_min = v_min
	p.initial_velocity_max = v_max
	p.scale_amount_min = s_min
	p.scale_amount_max = s_max


## Soft round dot (white; coloured by the colour ramp).
static func _dot_texture() -> Texture2D:
	if _dot == null:
		var g := Gradient.new()
		g.set_color(0, Color(1, 1, 1, 1))
		g.add_point(0.35, Color(1, 1, 1, 0.9))
		g.set_color(g.get_point_count() - 1, Color(1, 1, 1, 0))
		var t := GradientTexture2D.new()
		t.gradient = g
		t.width = 16
		t.height = 16
		t.fill = GradientTexture2D.FILL_RADIAL
		t.fill_from = Vector2(0.5, 0.5)
		t.fill_to = Vector2(0.5, 0.0)
		_dot = t
	return _dot


## Additive blending, so overlapping particles glow.
static func _additive() -> CanvasItemMaterial:
	if _add_mat == null:
		_add_mat = CanvasItemMaterial.new()
		_add_mat.blend_mode = CanvasItemMaterial.BLEND_MODE_ADD
	return _add_mat


static func _shrink_curve() -> Curve:
	if _shrink == null:
		_shrink = Curve.new()
		_shrink.add_point(Vector2(0, 1))
		_shrink.add_point(Vector2(1, 0.3))
	return _shrink


static func _fade(color: Color) -> Gradient:
	var g := Gradient.new()
	g.set_color(0, Color(color, 1.0))
	g.set_color(1, Color(color, 0.0))
	return g


# ------------------------------------------------------------------ arrows

## Arrow flight speed (world px per second) and the limits on one flight.
const ARROW_SPEED := 420.0
const ARROW_MIN_S := 0.08
const ARROW_MAX_S := 0.45
const ARROW_SHAFT := Color(0.62, 0.45, 0.26)
const ARROW_HEAD := Color(0.85, 0.87, 0.9)
const ARROW_FLETCH := Color(0.95, 0.95, 0.95)
## Spark colour where it lands.
const ARROW_HIT := Color(1.0, 0.9, 0.6)


## An arrow flying from `from` to `to` (bow attacks), with a small spark where
## it lands. Drawn in code (no image). Follows the target if it moves.
static func shoot_arrow(world, from, to) -> void:
	if world == null or world.fx_layer == null or not is_instance_valid(from) or not is_instance_valid(to):
		return
	if from.hidden_by_area and to.hidden_by_area:
		return
	var a := ArrowShot.new()
	a.world = world
	a.target = to
	a.start = Vector2(from.x, from.y) + from.draw_offset + BODY
	a.end = Vector2(to.x, to.y) + to.draw_offset + BODY
	a.duration = clampf(a.start.distance_to(a.end) / ARROW_SPEED, ARROW_MIN_S, ARROW_MAX_S)
	a.position = a.start
	a.rotation = (a.end - a.start).angle()
	world.fx_layer.add_child(a)


class ArrowShot extends Node2D:
	var world = null
	var target = null
	var start := Vector2.ZERO
	var end := Vector2.ZERO
	var duration := 0.2
	var t := 0.0

	func _process(delta: float) -> void:
		if is_instance_valid(target) and not target.is_dead:
			end = Vector2(target.x, target.y) + target.draw_offset + SkillFx.BODY
		t += delta
		var k := clampf(t / duration, 0.0, 1.0)
		# a slight arc: up to 8% of the distance above the straight line
		var lift := sin(k * PI) * start.distance_to(end) * 0.08
		var p := start.lerp(end, k) - Vector2(0, lift)
		if p != position:
			rotation = (p - position).angle()
		position = p
		if k >= 1.0:
			var s := SkillFx._make("spark", SkillFx.ARROW_HIT, 0)
			s.one_shot = true
			s.amount = 10
			s.position = end
			get_parent().add_child(s)
			s.emitting = true
			s.finished.connect(s.queue_free)
			queue_free()

	func _draw() -> void:
		# pointing along +x: fletching at the tail, shaft, steel head
		draw_line(Vector2(-7, 0), Vector2(4, 0), SkillFx.ARROW_SHAFT, 1.0)
		draw_colored_polygon(PackedVector2Array([Vector2(7, 0), Vector2(3, -2), Vector2(3, 2)]), SkillFx.ARROW_HEAD)
		draw_line(Vector2(-7, 0), Vector2(-9, -2), SkillFx.ARROW_FLETCH, 1.0)
		draw_line(Vector2(-7, 0), Vector2(-9, 2), SkillFx.ARROW_FLETCH, 1.0)
		draw_line(Vector2(-5, 0), Vector2(-7, -2), SkillFx.ARROW_FLETCH, 1.0)
		draw_line(Vector2(-5, 0), Vector2(-7, 2), SkillFx.ARROW_FLETCH, 1.0)
