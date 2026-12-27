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

class_name Overlay
extends Control
## Screen-space overlay drawn on top of the world: entity names, health bars,
## floating combat text and speech bubbles. Equivalent of the
## renderer's HUD container (renderer/rendererdraw{names,bars,hud}.js), drawn
## at screen resolution so text stays crisp at the 3x game zoom.

var KOMIKA: FontFile = UiStyle.world_text_font()   # own copy, see UiStyle
const TS := Constants.G_TILESIZE
const NAME_SIZE := 10       # entity name size at the Normal zoom (x Font size setting)
const NAME_MIN_SIZE := 8    # never smaller than this when zoomed far out
# Guide arrows at the screen edge pointing at off-screen NPCs.
const GUIDE_NEAR_TILES := INF  # plain NPC arrows only for NPCs this close (tiles; INF = any distance on the map)
const GUIDE_MAX_NEAR := 4     # at most this many plain NPC arrows at once (nearest first)
const GUIDE_MARGIN := 40.0    # arrow distance from the screen edge (x UI scale)
# Arrow size by the NPC's distance from the player: full size (x GUIDE_SCALE_CLOSE)
# at GUIDE_CLOSE_TILES or closer, shrinking to x GUIDE_SCALE_FAR at GUIDE_FAR_TILES+.
const GUIDE_CLOSE_TILES := 12.0
const GUIDE_FAR_TILES := 80.0
const GUIDE_SCALE_CLOSE := 1.3
const GUIDE_SCALE_FAR := 0.5
const GUIDE_STORY_CLOSE_TILES := 27.0   # the main story's arrow is as big as for an NPC this close, however far it is
const GUIDE_COLOR := Color(0, 1, 1, 0.85)      # NPC with quests for the player
const GUIDE_QUEST_COLOR := Color("#ffd23f")   # quest done: go back to this NPC
const GUIDE_STORY_COLOR := Color("#4dff6a")   # the main story leads to this NPC (or the way to it)
const GUIDE_MOB_COLOR := Color(1, 1, 1, 0.9)   # mob to kill for an active quest (kill / collect items)

# Mobs of one kind near a group's lead mob share one arrow (at the group's
# middle, labelled "Name xN"); at most GUIDE_MOB_MAX_GROUPS arrows per kind,
# nearest first. "Near" grows with the lead's distance from the player: far
# away mobs group loosely, close ones tightly. Group radius (tiles) =
# distance (tiles) x GUIDE_MOB_GROUP_RATIO, kept between GUIDE_MOB_GROUP_MIN_TILES
# and GUIDE_MOB_GROUP_MAX_TILES (guide_group_radius()).
const GUIDE_MOB_GROUP_RATIO := 0.25
const GUIDE_MOB_GROUP_MIN_TILES := 2.0
const GUIDE_MOB_GROUP_MAX_TILES := 20.0
const GUIDE_MOB_MAX_GROUPS := 3
# Mob arrows stick to the groups they point at (no flipping as mobs wander):
# another group only takes an arrow's place when it's at least
# GUIDE_MOB_SWITCH_RATIO and GUIDE_MOB_SWITCH_TILES closer.
const GUIDE_MOB_SWITCH_RATIO := 0.25
const GUIDE_MOB_SWITCH_TILES := 3.0
# How fast a mob arrow's target point eases toward its group's centre (per
# second; higher = snappier). Smoothed in world space, so the arrow tracks the
# camera exactly and only the target's own jumps (server position snaps, mobs
# joining / leaving the group) glide. Frame-rate independent.
const GUIDE_MOB_FOLLOW_RATE := 5.0
# When a group's lead changes (lead died, walked on screen, group re-formed),
# the new arrow carries on from the old one (glides instead of snapping) if
# it's the same group: they share a mob, or are within this many tiles. An
# arrow switching to a different group never glides over (that would sweep it
# across the screen): the old one fades out and the new one fades in.
const GUIDE_MOB_INHERIT_TILES := 4.0
# A mob stays in the group it was in last frame until it's this many times
# the group radius from the group's lead (new mobs join within the radius), so
# mobs wandering around the group's edge - or the player walking toward or
# away from it - don't keep splitting / merging the arrows.
const GUIDE_MOB_KEEP_RATIO := 1.5
# A mob only switches between "on screen" (marker) and "off screen" (arrow)
# once it's this far (x UI scale) past the screen edge, so one walking along
# the edge doesn't flicker between the two.
const GUIDE_MOB_EDGE_PX := 24.0
# Mob arrows fade in / out over this long (ms) instead of popping in / out.
const GUIDE_MOB_FADE_MS := 250.0

var _guide_mob_groups: Dictionary = {}   # mob kind -> {lead id: [member ids]} of the groups shown
var _guide_mob_pos: Dictionary = {}      # "kind:lead id" -> {kind, pos (smoothed world centre), t (msec), a (alpha 0..1), ids, label}
var _guide_mob_on_screen: Dictionary = {}   # ids of quest mobs drawn on screen (marker) last frame

## Overall size of the guide arrows and their name text (1 = normal).
var guide_pointer_scale := 1.25

var world = null


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR   # smooth text at sub-pixel positions (skill effect icons are 3x art drawn smaller, fine filtered)


func _to_screen(p: Vector2) -> Vector2:
	return world.get_canvas_transform() * p


func _draw() -> void:
	if world == null or world.player == null or world.map_status < 2:
		return
	var scale_f: float = world.game_scale
	var view := get_viewport_rect().grow(64)
	var p = world.player
	# (The target marker is drawn under the sprites by World's TargetMarker.)
	if _bars.size() > 0 and Engine.get_process_frames() % 120 == 0:
		for id in _bars.keys():
			if not world.entities.has(id):
				_bars.erase(id)
	for e in world.entities.values():
		if e.hidden_by_area or e.is_dead:
			continue
		var sp := _to_screen(Vector2(e.x, e.y))
		if not view.has_point(sp):
			continue
		if e.is_dying:
			continue   # no name or health bar during the death animation
		_draw_name(e, sp, scale_f)
		if e != p and e is Character:
			_draw_health(e, sp, scale_f)
		if e is Character and not e.skill_effects.is_empty():
			_draw_effect_icons(e, sp, scale_f)
	if p.start_harvest_time > 0:
		var r := clampf((Time.get_ticks_msec() - p.start_harvest_time) / float(maxi(p.harvest_duration, 1000)), 0, 1)
		_draw_bar(_to_screen(Vector2(p.x, p.y - TS - (TS >> 1))), r, Color(0, 1, 0), scale_f)
	for info in world.infos:
		var ip := _to_screen(Vector2(info.x, info.y - TS))
		var col: Color = info.color
		col.a = clampf(info.opacity, 0, 1)
		var fs := UiStyle.fs(info.size * 3 * UiStyle.ui_scale)
		_text_centered(str(info.text), ip, fs, col, Color(0, 0, 0, col.a), roundi(4 * UiStyle.ui_scale))
	_draw_guides(scale_f)
	for b in world.bubbles.values():
		if is_instance_valid(b.entity):
			_draw_bubble(b, scale_f)


## Guide arrows: at the screen edge, pointing at nearby off-screen NPCs
## (white, the nearest GUIDE_MAX_NEAR within GUIDE_NEAR_TILES) and at any NPC
## the player has to return to for a completed quest (gold, pulsing, at any
## distance on the map). A quest NPC that's on screen gets a bobbing gold
## marker over its name instead. NPCs with quests for the player get cyan
## arrows; the nearest off-screen mob of each kind needed for an unfinished
## kill / collect-items quest gets a white one. The NPC the main story leads to
## gets a green arrow at any distance; when it's on another map, the arrow points
## at the way there.
func _draw_guides(s: float) -> void:
	var p = world.player
	var screen := get_viewport_rect()
	var returns: Dictionary = world.quest_return_ids()
	var near_px := float(GUIDE_NEAR_TILES * TS)
	var active := _guide_active_quest_npcs()
	var plain: Array = []
	var quest: Array = []
	var story: Story = world.story
	var story_arrow: Array = []   # [screen point, distance]
	for n in world.npcs.values():
		if not is_instance_valid(n) or n.hidden_by_area or n.is_dead:
			continue
		var is_quest: bool = returns.has(n.npc_quest_id)
		var is_story: bool = story != null and story.leads_to(n.npc_quest_id)
		var sp := _to_screen(Vector2(n.x, n.y))
		if screen.has_point(sp):
			# On screen: bobbing marker over its name instead of an arrow
			# (gold: quest to hand in; cyan: new quest for us).
			if is_quest:
				_draw_quest_marker(n, sp, s, GUIDE_QUEST_COLOR)
			elif not world.npc_no_quests.has(n.npc_quest_id) and not active.has(n.npc_quest_id):
				_draw_quest_marker(n, sp, s, GUIDE_STORY_COLOR if is_story else Color(GUIDE_COLOR, 1.0))
			continue
		var dist := Vector2(n.x - p.x, n.y - p.y).length()
		if is_quest:
			quest.append([n, sp, dist])
			continue
		if world.npc_no_quests.has(n.npc_quest_id):
			continue   # nothing more for us there (no more quests): no arrow
		if active.has(n.npc_quest_id):
			continue   # their quest is already under way: no arrow until it's done
		if is_story:
			story_arrow = [sp, dist]
		elif dist <= near_px:
			plain.append([dist, n, sp])
	plain.sort_custom(func(a, b): return a[0] < b[0])
	for i in range(mini(plain.size(), GUIDE_MAX_NEAR)):
		_draw_edge_arrow(plain[i][2], str(plain[i][1].ename), GUIDE_COLOR, false, plain[i][0])
	for q in quest:
		_draw_edge_arrow(q[1], str(q[0].ename), GUIDE_QUEST_COLOR, true, q[2])
	# The story's NPC is on another map: the nearest way there -- inside a house,
	# the one in this room.
	if story != null and (story.mode == Story.Mode.FIND or story.mode == Story.Mode.RETURN):
		var best := INF
		for e in story.exits:
			if world.camera_area != null and not (world.camera_area.rect as Rect2i).has_point(Vector2i(e)):
				continue
			var dist := (e - Vector2(p.x, p.y)).length()
			if dist < best:
				best = dist
				story_arrow = [_to_screen(e), dist]
		if best < INF and screen.has_point(story_arrow[0]):
			_draw_marker(story_arrow[0], s, false, GUIDE_STORY_COLOR)
			story_arrow = []
	if not story_arrow.is_empty():
		# Never as small as the other far-off arrows: it's usually a long way.
		_draw_edge_arrow(story_arrow[0], story.arrow_label(), GUIDE_STORY_COLOR, false, minf(story_arrow[1], GUIDE_STORY_CLOSE_TILES * TS))
	# Off-screen mobs of each quest-target kind, in groups: mobs within
	# guide_group_radius() of a group's lead share one arrow. Groups shown
	# last frame are formed first around the same lead and keep their members
	# out to GUIDE_MOB_KEEP_RATIO x that, so they keep their identity, and keep their
	# arrow unless another group is clearly closer (GUIDE_MOB_SWITCH_*).
	var kinds := _guide_mob_kinds()
	var cands: Dictionary = {}   # kind -> [[mob, dist], ...]
	var edge := GUIDE_MOB_EDGE_PX * UiStyle.ui_scale
	var screen_in := screen.grow(-edge)    # was off screen: has to get this far in for a marker
	var screen_out := screen.grow(edge)    # was on screen: has to get this far out for an arrow
	var now_on: Dictionary = {}
	for e in world.entities.values():
		if kinds.is_empty():
			break
		if not is_instance_valid(e) or not (e is Mob) or e.hidden_by_area or e.is_dead or e.is_dying:
			continue
		var k := int(e.kind)
		if not kinds.has(k):
			continue
		var sp := _to_screen(Vector2(e.x, e.y))
		if (screen_out if _guide_mob_on_screen.has(e.id) else screen_in).has_point(sp):
			now_on[e.id] = true
			_draw_quest_marker(e, sp, s, Color(GUIDE_MOB_COLOR, 1.0))   # on screen: white marker over it
			continue
		if not cands.has(k):
			cands[k] = []
		cands[k].append([e, Vector2(e.x - p.x, e.y - p.y).length()])
	_guide_mob_on_screen = now_on
	var groups: Array = []   # [kind, lead, member count, world centre, dist, member ids]
	for k in cands:
		var prev: Dictionary = _guide_mob_groups.get(k, {})
		var list: Array = cands[k]
		list.sort_custom(func(a, b):
			var pa: bool = prev.has(a[0].id)
			var pb: bool = prev.has(b[0].id)
			if pa != pb:
				return pa
			return a[1] < b[1])
		var used: Dictionary = {}
		var leads: Array = []          # lead mobs, in list order
		var members: Dictionary = {}   # lead id -> [mob, ...]
		# 1) Last frame's groups: same lead, keep their old members.
		for c_lead in list:
			var lead = c_lead[0]
			if not prev.has(lead.id):
				break   # previous leads sort first
			used[lead.id] = true
			leads.append(lead)
			members[lead.id] = [lead]
		for lead in leads:
			var was: Array = prev[lead.id]
			var keep_px := guide_group_radius(Vector2(lead.x - p.x, lead.y - p.y).length()) * GUIDE_MOB_KEEP_RATIO
			for c in list:
				var e = c[0]
				if not used.has(e.id) and was.has(e.id) and Vector2(e.x - lead.x, e.y - lead.y).length() <= keep_px:
					used[e.id] = true
					members[lead.id].append(e)
		# 2) Everything else joins / forms groups as usual.
		for c_lead in list:
			var lead = c_lead[0]
			if not members.has(lead.id):
				if used.has(lead.id):
					continue
				used[lead.id] = true
				leads.append(lead)
				members[lead.id] = [lead]
			var group_px := guide_group_radius(Vector2(lead.x - p.x, lead.y - p.y).length())
			for c in list:
				var e = c[0]
				if not used.has(e.id) and Vector2(e.x - lead.x, e.y - lead.y).length() <= group_px:
					used[e.id] = true
					members[lead.id].append(e)
		var kind_groups: Array = []   # [rank, kind, lead, count, centre, dist, member ids]
		for lead in leads:
			var sum := Vector2.ZERO
			var ids: Array = []
			for e in members[lead.id]:
				sum += Vector2(e.x, e.y)
				ids.append(e.id)
			var centre := sum / ids.size()
			var dist := Vector2(centre.x - p.x, centre.y - p.y).length()
			# A group already shown ranks as if this much closer.
			var rank := dist - maxf(dist * GUIDE_MOB_SWITCH_RATIO, GUIDE_MOB_SWITCH_TILES * TS) if prev.has(lead.id) else dist
			kind_groups.append([rank, k, lead, ids.size(), centre, dist, ids])
		kind_groups.sort_custom(func(a, b): return a[0] < b[0])
		var next: Dictionary = {}
		for i in range(mini(kind_groups.size(), GUIDE_MOB_MAX_GROUPS)):
			var g: Array = kind_groups[i]
			next[g[2].id] = g[6]
			groups.append(g.slice(1, 7))
		_guide_mob_groups[k] = next
	# Forget the groups of kinds no longer needed.
	for k in _guide_mob_groups.keys():
		if not cands.has(k):
			_guide_mob_groups.erase(k)
	# One smoothed arrow state per group, keyed by kind + lead (world-space
	# target, so it tracks the camera exactly; alpha for fading). A new group
	# (new lead) takes over the state of the same group under its old lead;
	# states nobody takes over fade out where they were.
	var live: Dictionary = {}
	for g in groups:
		live["%d:%d" % [g[0], g[1].id]] = g
	var orphans: Array = []
	for key in _guide_mob_pos.keys():
		if not live.has(key):
			orphans.append(key)
	var inherit_px := GUIDE_MOB_INHERIT_TILES * TS
	var now := Time.get_ticks_msec()
	for key in live:
		if _guide_mob_pos.has(key):
			continue
		var g: Array = live[key]
		var best := -1
		var best_d := INF
		for i in range(orphans.size()):
			var o: Dictionary = _guide_mob_pos[orphans[i]]
			if int(o.kind) != int(g[0]):
				continue
			var d: float = (o.pos as Vector2).distance_to(g[3])
			var same := d <= inherit_px
			if not same:
				for id in g[5]:
					if (o.ids as Array).has(id):
						same = true
						break
			if same and d < best_d:
				best_d = d
				best = i
		if best >= 0:
			_guide_mob_pos[key] = _guide_mob_pos[orphans[best]]
			_guide_mob_pos.erase(orphans[best])
			orphans.remove_at(best)
		else:
			_guide_mob_pos[key] = {"kind": g[0], "pos": g[3], "t": now, "a": 0.0, "ids": [], "label": ""}
	for key in _guide_mob_pos.keys():
		var st: Dictionary = _guide_mob_pos[key]
		var dt := clampf((now - int(st.t)) / 1000.0, 0.0, 0.25)
		st.t = now
		if live.has(key):
			var g: Array = live[key]
			st.pos = (st.pos as Vector2).lerp(g[3], 1.0 - exp(-GUIDE_MOB_FOLLOW_RATE * dt))
			st.a = minf(1.0, float(st.a) + dt * 1000.0 / GUIDE_MOB_FADE_MS)
			st.ids = g[5]
			var label := _mob_name(int(g[0]))
			if g[2] > 1:
				label += " x%d" % g[2]
			st.label = label
		else:
			st.a = float(st.a) - dt * 1000.0 / GUIDE_MOB_FADE_MS
			if st.a <= 0.0:
				_guide_mob_pos.erase(key)
				continue
		var col := GUIDE_MOB_COLOR
		col.a *= float(st.a)
		var wc: Vector2 = st.pos
		_draw_edge_arrow(_to_screen(wc), str(st.label), col, false, Vector2(wc.x - p.x, wc.y - p.y).length())

## npc_quest_ids of the NPCs whose quest the player has accepted and not finished.
func _guide_active_quest_npcs() -> Dictionary:
	var ids := {}
	if world.data == null:
		return ids
	for q in world.data.quests.values():
		if q.status != Quest.Status.COMPLETE:
			ids[q.npc_quest_id] = true
	return ids


## Mob kinds the player has to kill for an unfinished quest: the target of a
## kill-mob-kind quest, or the mob dropping a collect-items quest's items.
func _guide_mob_kinds() -> Dictionary:
	var kinds := {}
	if world.data == null:
		return kinds
	for q in world.data.quests.values():
		if q.status == Quest.Status.COMPLETE or q.object == null:
			continue
		if q.type == Quest.QuestType.KILLMOBKIND:
			if int(q.object.count) > 0 and q.count < int(q.object.count):
				kinds[int(q.object.kind)] = true
		elif q.type == Quest.QuestType.GETITEMKIND:
			if q.object2 != null and int(q.object2.count) > 0 and q.count < int(q.object2.count):
				kinds[int(q.object.kind)] = true
	return kinds


func _mob_name(kind: int) -> String:
	var mob := GameData.get_mob(kind)
	if mob.is_empty():
		return ""
	var n := str(mob.get("name", mob.get("key", "")))
	return n.substr(0, 1).to_upper() + n.substr(1)


## Mob group radius (world px) for a lead mob `dist` world px from the player:
## wider the further away it is (GUIDE_MOB_GROUP_*).
static func guide_group_radius(dist: float) -> float:
	return clampf(dist / TS * GUIDE_MOB_GROUP_RATIO, GUIDE_MOB_GROUP_MIN_TILES, GUIDE_MOB_GROUP_MAX_TILES) * TS


## Arrow size multiplier for an NPC `dist` world pixels from the player:
## bigger the closer it is.
static func guide_scale(dist: float) -> float:
	var t := clampf((dist / TS - GUIDE_CLOSE_TILES) / (GUIDE_FAR_TILES - GUIDE_CLOSE_TILES), 0.0, 1.0)
	return lerpf(GUIDE_SCALE_CLOSE, GUIDE_SCALE_FAR, t)


## Arrow on the screen edge, on the line from the screen centre to `target`
## (an off-screen point), pointing at it, with `label` just inside it. The
## arrow is bigger the closer the NPC is (`dist`, world pixels; guide_scale()).
## (Mob arrows get an already-smoothed target; see GUIDE_MOB_FOLLOW_RATE.)
func _draw_edge_arrow(target: Vector2, label: String, color: Color, pulse: bool, dist: float) -> void:
	var u := UiStyle.ui_scale
	var ps := guide_pointer_scale
	var screen := get_viewport_rect()
	var c := screen.get_center()
	var dir := target - c
	if dir.length_squared() < 1.0:
		return
	var m := GUIDE_MARGIN * u
	var hw := maxf(screen.size.x / 2 - m, 1.0)
	var hh := maxf(screen.size.y / 2 - m, 1.0)
	var pos := c + dir * minf(hw / maxf(absf(dir.x), 0.001), hh / maxf(absf(dir.y), 0.001))
	var n := dir.normalized()
	var side := n.orthogonal()
	var size := (15.0 if pulse else 11.0) * u * ps * guide_scale(dist)
	if pulse:
		size *= 1.0 + 0.15 * sin(Time.get_ticks_msec() / 150.0)
	var tip := pos + n * size
	var pts := PackedVector2Array([tip, pos - n * size * 0.7 + side * size * 0.85,
		pos - n * size * 0.3, pos - n * size * 0.7 - side * size * 0.85])
	draw_colored_polygon(pts, color)
	pts.append(tip)
	draw_polyline(pts, Color(0, 0, 0, color.a), maxf(1.5, 2.0 * u * ps), true)
	if label == "":
		return
	# Name just inside the arrow, kept fully on screen.
	var fs := maxi(roundi(NAME_MIN_SIZE * minf(ps, 1.0)), roundi(UiStyle.fs(9) * u * ps))
	var w := KOMIKA.get_string_size(label, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x
	var lp := pos - n * (size + fs)
	lp.x = clampf(lp.x, w / 2 + 4 * u, screen.size.x - w / 2 - 4 * u)
	lp.y = clampf(lp.y, fs + 4 * u, screen.size.y - fs * 0.5 - 4 * u)
	_text_centered(label, lp, fs, color, Color(0, 0, 0, color.a), maxi(1, roundi(3 * u * ps)))


## Bobbing arrow over the name of an on-screen NPC / mob the guide arrows would
## otherwise point at (gold: quest to hand in; green: the main story; cyan: new
## quest; white: quest mob).
func _draw_quest_marker(e, sp: Vector2, s: float, color: Color = GUIDE_QUEST_COLOR) -> void:
	_draw_marker(sp, s, e.type == Types.EntityType.NPCMOVE, color)


func _draw_marker(sp: Vector2, s: float, tall: bool, color: Color) -> void:
	var u := UiStyle.ui_scale
	var y := sp.y - TS * s - name_size() * 1.2
	if tall:
		y -= (TS >> 1) * s
	y += sin(Time.get_ticks_msec() / 180.0) * 3.0 * u
	var w := 7.0 * u
	var h := 9.0 * u
	var pts := PackedVector2Array([Vector2(sp.x, y), Vector2(sp.x - w, y - h), Vector2(sp.x + w, y - h)])
	draw_colored_polygon(pts, color)
	pts.append(pts[0])
	draw_polyline(pts, Color.BLACK, maxf(1.5, 2.0 * u), true)


func _draw_name(e, sp: Vector2, s: float) -> void:
	var text := ""
	var color := Color.WHITE
	if e is Player:
		text = e.ename
		color = Color(1, 1, 0) if e == world.player else (Color(1, 0, 0) if e.admin else Color("#fcda5c"))
	elif e is Mob:
		text = "Level %d" % e.level
		# Red only if it would attack us on sight: aggressive, and we're at
		# most double its level (gameserver mobai.js checkAggro).
		var plvl: int = world.player.level if world.player else 0
		color = Color("#FF3333") if e.is_aggressive and e.level * 2 >= plvl else Color(1, 1, 0)
	elif e is Npc:
		text = e.ename
		# Same colour as the NPC's guide arrow: gold = go back to it (quest
		# reward / hand-in), green = the main story leads to it, cyan = new
		# quest, white = quest in progress or nothing more for us.
		match world.npc_guide_state(e):
			"return":
				color = GUIDE_QUEST_COLOR
			"story":
				color = GUIDE_STORY_COLOR
			"available":
				color = Color(GUIDE_COLOR, 1.0)
			_:
				color = Color.WHITE
	elif e is ItemEntity:
		text = e.display_name()
	if text == "":
		return
	var y_off := -TS * s
	if e is Npc and e.type == Types.EntityType.NPCMOVE:
		y_off -= (TS >> 1) * s
	_text_centered(text, sp + Vector2(0, y_off), name_size(), color, Color.BLACK, clampi(roundi(4 * world.zoom_factor() * UiStyle.ui_scale), 2, roundi(8 * maxf(1.0, UiStyle.ui_scale))))


## Entity name font size: grows / shrinks with the Zoom setting, in
## proportion to the sprites it labels (NAME_SIZE at the Normal zoom), and
## with Settings -> UI scale like all other game text.
func name_size() -> int:
	return maxi(NAME_MIN_SIZE, roundi(UiStyle.fs(NAME_SIZE) * world.zoom_factor() * UiStyle.ui_scale))


func _draw_health(e, sp: Vector2, s: float) -> void:
	var hp_max := int(e.stats.get("hpMax", 0))
	if hp_max <= 0:
		_bars.erase(e.id)
		return
	var hp := int(e.stats.get("hp", 0))
	var ratio := _smooth_ratio(e.id, clampf(float(hp) / hp_max, 0, 1))
	# Hidden at full health, but only once the slide back up has finished.
	if hp >= hp_max and ratio >= 0.999:
		return
	_draw_bar(sp + Vector2(0, -(TS + (TS >> 1)) * s), ratio, Color(1, 0, 0), s)


## Overhead bars slide to a new value over SmoothBar.duration_ms() (ease out),
## like the HUD bars. Per entity: {from, to, start}.
var _bars: Dictionary = {}


## Icons of the timed skill effects on a character, in a row above its
## health bar: red frame = debuff from an enemy, green = buff. The used-up
## part of each icon is darkened from the top (a countdown), and it blinks
## in its last second.
func _draw_effect_icons(e, sp: Vector2, s: float) -> void:
	var size := TS * 0.6 * s
	var gap := 2.0 * s
	var n: int = e.skill_effects.size()
	var row_w := n * size + (n - 1) * gap
	var y := sp.y - 2.0 * TS * s - size / 2.0
	var x := sp.x - row_w / 2.0
	var now := Time.get_ticks_msec()
	for se in e.skill_effects:
		var r := Rect2(x, y, size, size)
		x += size + gap
		var left := -1
		if int(se.until) > 0:
			left = maxi(0, int(se.until) - now)
		var a := 1.0
		if left >= 0 and left < 1000:
			a = 0.55 + 0.45 * absf(cos(now / 120.0))
		draw_rect(r, Color(0, 0, 0, 0.6 * a))
		var tex := ItemTypes.skill_icon(int(se.skill))
		if tex != null:
			draw_texture_rect(tex, r, false, Color(1, 1, 1, a))
		if left >= 0 and int(se.total) > 0:
			var used := 1.0 - clampf(float(left) / int(se.total), 0, 1)
			draw_rect(Rect2(r.position, Vector2(r.size.x, r.size.y * used)), Color(0, 0, 0, 0.55 * a))
		var frame := Color(1, 0.3, 0.3, a) if se.debuff else Color(0.4, 1, 0.4, a)
		draw_rect(r, frame, false, maxf(1.0, s * 0.6))


func _smooth_ratio(id: int, to: float) -> float:
	var now := Time.get_ticks_msec()
	var ms := SmoothBar.duration_ms()
	var b = _bars.get(id)
	if b == null or ms <= 0:
		_bars[id] = {"from": to, "to": to, "start": now}
		return to
	var cur := _eval(b, now, ms)
	if not is_equal_approx(to, b.to):
		b.from = cur
		b.to = to
		b.start = now
		cur = b.from
	return cur


static func _eval(b: Dictionary, now: int, ms: int) -> float:
	var t := clampf(float(now - int(b.start)) / ms, 0, 1)
	t = sin(t * PI / 2)   # ease out, same curve as the HUD tween
	return lerpf(float(b.from), float(b.to), t)


func _draw_bar(center: Vector2, ratio: float, color: Color, s: float) -> void:
	var w := TS * s
	var h := (TS >> 2) * s
	var r := Rect2(center - Vector2(w / 2, h / 2), Vector2(w, h))
	draw_rect(r, Color(0, 0, 0, 0.6))
	draw_rect(Rect2(r.position + Vector2(1, 1), Vector2((w - 2) * clampf(ratio, 0, 1), h - 2)), Color(color, 0.8))
	draw_rect(r, Color.BLACK, false, 2.0)


func _text_centered(text: String, pos: Vector2, size: int, color: Color, outline: Color, outline_px := 4) -> void:
	var width := KOMIKA.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, size).x
	var at := pos - Vector2(width / 2.0, -size / 3.0)
	# Real font outline. Drawing the text 16 times in a ring instead gave a
	# lumpy outline, worse while the text fades. The outline size is its full
	# width, so x2 keeps the old thickness (old ring radius = outline_px / 2).
	draw_string_outline(KOMIKA, at, text, HORIZONTAL_ALIGNMENT_LEFT, -1, size, outline_px * 2, outline)
	draw_string(KOMIKA, at, text, HORIZONTAL_ALIGNMENT_LEFT, -1, size, color)


func _draw_bubble(b: Dictionary, s: float) -> void:
	var e = b.entity
	var text := str(b.text)
	var u := UiStyle.ui_scale   # Settings -> UI scale: the whole bubble grows with it
	var font_size := UiStyle.fs(12 * u)
	var max_w := 260.0 * u
	var lines := _wrap(text, max_w, font_size)
	var line_h := font_size + 4 * u
	var w := 0.0
	for l in lines:
		w = maxf(w, KOMIKA.get_string_size(l, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size).x)
	w += 20 * u
	var h := lines.size() * line_h + 12 * u
	var y_extra := (TS >> 1) * s if (e is Npc and e.type == Types.EntityType.NPCMOVE) else 0.0
	var anchor := _to_screen(Vector2(e.x, e.y)) - Vector2(0, TS * 1.6 * s + y_extra)
	var rect := Rect2(anchor - Vector2(w / 2, h), Vector2(w, h))
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(1, 1, 1, 0.9)
	sb.border_color = Color.BLACK
	sb.set_border_width_all(maxi(1, roundi(2 * u)))
	sb.set_corner_radius_all(roundi(10 * u))
	draw_style_box(sb, rect)
	var tail := PackedVector2Array([anchor + Vector2(-6, -1) * u, anchor + Vector2(6, -1) * u, anchor + Vector2(0, 8) * u])
	draw_colored_polygon(tail, Color(1, 1, 1, 0.9))
	var y := rect.position.y + 6 * u + font_size
	for l in lines:
		var lw := KOMIKA.get_string_size(l, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size).x
		draw_string(KOMIKA, Vector2(anchor.x - lw / 2, y), l, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size, Color.BLACK)
		y += line_h


func _wrap(text: String, max_w: float, size: int) -> Array:
	var out: Array = []
	var cur := ""
	for word in text.split(" "):
		var cand := word if cur == "" else cur + " " + word
		if KOMIKA.get_string_size(cand, HORIZONTAL_ALIGNMENT_LEFT, -1, size).x > max_w and cur != "":
			out.append(cur)
			cur = word
		else:
			cur = cand
	if cur != "":
		out.append(cur)
	return out
