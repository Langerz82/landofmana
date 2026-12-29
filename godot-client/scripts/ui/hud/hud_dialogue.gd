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

class_name HudDialogue
extends HudPart
## What an NPC says: the speaker's portrait, name and line (#npcDialog).

var box: PanelContainer
var _dialogue_text: Label
var _dialogue_name: Label
var _dialogue_pic: TextureRect

## The dialogue portrait (NPCs and the player): the upper half of the entity in
## its first idle frame facing down, zoomed to fill the frame.
## Where the character is in its frame is found from its pixels (frames have
## empty space around the character, different for players and NPCs): exactly
## the character's upper half (its whole width, top half of its height). Same
## crop as the web client (js/app/hud/speakerportrait.js).
static var _bust_cache := {}
## How much of the character, from the top, the portrait shows: down to the
## waist (the sprites have big heads, so half the height ends at the chin).
## Same in speakerportrait.js.
const PORTRAIT_UPPER_BODY := 0.8


func build(root: Control) -> void:
	# #npcDialog: speaker portrait + text, centred above the shortcut bar. Same
	# layout as the alarm box (hud.alarms.build): the portrait in a gold frame, the
	# speaker's name as a gold title, the line under it.
	# It ignores the mouse like the HTML one, so clicks reach the world
	# (a click next to the NPC shows the next line).
	box = PanelContainer.new()
	box.add_theme_stylebox_override("panel", Hud.panel_style(0.85))
	box.anchor_left = 0.5
	box.anchor_right = 0.5
	box.anchor_top = 1.0
	box.anchor_bottom = 1.0
	box.grow_horizontal = Control.GROW_DIRECTION_BOTH
	box.grow_vertical = Control.GROW_DIRECTION_BEGIN
	box.offset_left = -270
	box.offset_right = 270
	box.offset_bottom = -92
	box.offset_top = -92
	box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	box.visible = false
	root.add_child(box)
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 12)
	h.mouse_filter = Control.MOUSE_FILTER_IGNORE
	box.add_child(h)
	var frame := PanelContainer.new()
	var fsb := StyleBoxFlat.new()
	fsb.bg_color = Color(0, 0, 0, 0.35)
	fsb.border_color = Color(1, 0.85, 0.3)
	fsb.set_border_width_all(2)
	frame.add_theme_stylebox_override("panel", fsb)
	frame.custom_minimum_size = Vector2(72, 72)
	frame.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	frame.mouse_filter = Control.MOUSE_FILTER_IGNORE
	h.add_child(frame)
	_dialogue_pic = TextureRect.new()
	_dialogue_pic.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_dialogue_pic.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	_dialogue_pic.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	_dialogue_pic.custom_minimum_size = Vector2(68, 68)
	_dialogue_pic.mouse_filter = Control.MOUSE_FILTER_IGNORE
	frame.add_child(_dialogue_pic)
	var v := VBoxContainer.new()
	v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	h.add_child(v)
	_dialogue_name = hud.make_label("", 16, Hud.KOMIKA, Color(1, 0.85, 0.3))
	v.add_child(_dialogue_name)
	_dialogue_text = hud.make_label("", 16)
	_dialogue_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_dialogue_text.custom_minimum_size = Vector2(420, 0)
	v.add_child(_dialogue_text)
	var hint := hud.make_label("Space / click to continue", 11)
	hint.modulate = Color(1, 1, 1, 0.55)
	hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	v.add_child(hint)


## game.createMessage(): show one dialogue line with the speaker's portrait
## (speakerportrait.js). `entity` may be null.
func show_dialogue(speaker: String, text: String, entity = null) -> void:
	_dialogue_name.text = speaker
	_dialogue_text.text = text
	_dialogue_pic.texture = portrait(entity)
	_dialogue_pic.get_parent().visible = _dialogue_pic.texture != null
	var bottom := hud.bottom_clearance()
	box.offset_bottom = -bottom
	box.offset_top = -bottom
	box.visible = true


static func portrait(entity) -> Texture2D:
	if entity == null or not is_instance_valid(entity) or entity.sprites.is_empty():
		return null
	var def = entity.sprites[0]
	if def == null or def.texture == null:
		return null
	var a: Dictionary = def.animations.get("idle_down", {})
	if a.is_empty():
		for k in def.animations:
			a = def.animations[k]
			break
	var s := GameData.SPRITE_SCALE
	var frame := Rect2i(
		int(a.get("col", 0)) * def.width * s,
		int(a.get("row", 0)) * def.height * s,
		def.width * s, def.height * s)
	var key := str(def.texture.get_rid().get_id()) + ":" + str(frame)
	if not _bust_cache.has(key):
		_bust_cache[key] = _bust_region(def.texture, frame)
	var at := AtlasTexture.new()
	at.atlas = def.texture
	at.region = _bust_cache[key]
	return at


## The upper half of the character in `frame` of `tex` (see portrait()).
static func _bust_region(tex: Texture2D, frame: Rect2i) -> Rect2:
	var used := Rect2i(Vector2i.ZERO, frame.size)   # the character, inside the frame
	var img := tex.get_image()
	if img != null:
		if img.is_compressed():
			img.decompress()
		# Pixels more than faintly visible (alpha > 16, as the web client), so a
		# soft shadow doesn't count as the character.
		var part := img.get_region(frame)
		var x1 := part.get_width()
		var y1 := part.get_height()
		var x2 := -1
		var y2 := -1
		for y in range(part.get_height()):
			for x in range(part.get_width()):
				if part.get_pixel(x, y).a8 > 16:
					x1 = mini(x1, x)
					x2 = maxi(x2, x)
					y1 = mini(y1, y)
					y2 = maxi(y2, y)
		if x2 >= x1 and y2 >= y1:
			used = Rect2i(x1, y1, x2 - x1 + 1, y2 - y1 + 1)
	# The character's upper body: its whole width, from the top of its head down
	# to the waist (PORTRAIT_UPPER_BODY of its height). The TextureRect (keep aspect, centred)
	# zooms it to fill the frame.
	return Rect2(
		frame.position.x + used.position.x,
		frame.position.y + used.position.y,
		maxi(1, used.size.x),
		maxi(1, roundi(used.size.y * PORTRAIT_UPPER_BODY)))


func hide_dialogue() -> void:
	box.visible = false
