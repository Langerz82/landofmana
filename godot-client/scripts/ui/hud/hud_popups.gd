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

class_name HudPopups
extends HudPart
## The menu on another player, action sheets, and party / guild invites.

var _player_menu: PopupMenu
var _sheet: Control = null   # open action sheet (its full-screen tap catcher)
const SHEET_WIDTH := 260.0
const SHEET_BUTTON_HEIGHT := 40.0
var _menu_player = null


func build(root: Control) -> void:
	_player_menu = PopupMenu.new()
	_player_menu.id_pressed.connect(_on_player_menu)
	root.add_child(_player_menu)


func on_party_invite(inviter: String) -> void:
	hud.modals.ask_yes_no("%s invited you to a party. Join?" % inviter, func(ok: bool):
		hud.world.client.send([Types.Messages.CW_PARTY, 1, inviter, 1 if ok else 2]))


func on_guild_invite(guild_name: String, inviter: String) -> void:
	hud.chat.add_notification("%s invited you to the guild %s. Type /guild accept yes or /guild accept no." % [inviter, guild_name])
	hud.modals.ask_yes_no("%s invited you to the guild %s. Join?" % [inviter, guild_name], _answer_guild_invite, 30000)


## Unanswered prompts say no after 30s; /guild accept may have answered already.
func _answer_guild_invite(ok: bool) -> void:
	if hud.world.data.has_guild_invite():
		hud.world.data.guild_invite_at = 0
		hud.world.send_guild(3, null, 1 if ok else 0)


## Right click (or, on touch screens, a long press) on another player.
## `at`: screen position to open at (the mouse position when not given).
## Touch screens get a big-buttoned action sheet instead of the popup menu.
func show_player_menu(p, at := Vector2(-1, -1)) -> void:
	_menu_player = p
	var data: PlayerData = hud.world.data
	var me: String = hud.world.player.ename
	var items: Array = []   # [label, id]
	if (data.is_party_leader(me) and not data.is_party_member(p.ename)) or data.party.is_empty():
		items.append(["Invite to party", 1])
	if data.is_party_leader(me) and data.is_party_member(p.ename):
		items.append(["Make party leader", 2])
		items.append(["Kick from party", 3])
	if data.has_guild() and data.is_guild_leader(me) and not data.is_guild_member(p.ename):
		items.append(["Invite to guild", 5])
	if p.level >= 20 and hud.world.player.level >= 20 and hud.world.map_index != 0:
		items.append(["Stop attacking" if hud.world.player.pvp_target == p else "Attack (PvP)", 4])
	if at.x < 0:
		at = get_viewport().get_mouse_position()
	if UiStyle.is_mobile():
		var actions: Array = []
		for it in items:
			var id: int = it[1]
			actions.append([it[0], func(): _on_player_menu(id)])
		var msg := "Whisper: type /w %s and your message in chat." % p.ename
		show_action_sheet(p.ename, msg if actions.is_empty() else "", actions, at)
		return
	_player_menu.clear()
	_player_menu.add_separator(p.ename)
	for it in items:
		_player_menu.add_item(it[0], it[1])
	_player_menu.reset_size()
	_player_menu.position = Vector2i(at)
	_player_menu.popup()


## A small panel for touch screens: a title, an optional text and big buttons
## ([label, Callable] in `actions`), next to screen position `at`. A tap on a
## button runs it and closes the panel; a tap anywhere else just closes it.
## Used for long presses (item / skill / shortcut details, the player menu).
func show_action_sheet(title: String, text: String, actions: Array, at: Vector2) -> void:
	close_action_sheet()
	if hud.ui_root == null:
		return
	var catcher := Control.new()
	catcher.name = "ActionSheet"
	catcher.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	catcher.mouse_filter = Control.MOUSE_FILTER_STOP
	catcher.gui_input.connect(func(e: InputEvent):
		if (e is InputEventMouseButton and e.pressed) or (e is InputEventScreenTouch and e.pressed):
			close_action_sheet())
	var panel := PanelContainer.new()
	panel.add_theme_stylebox_override("panel", UiStyle.panel())
	panel.mouse_filter = Control.MOUSE_FILTER_STOP
	catcher.add_child(panel)
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 6)
	panel.add_child(box)
	var t := UiStyle.label(title, 16, Color.WHITE, Hud.KOMIKA)
	t.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	t.custom_minimum_size = Vector2(SHEET_WIDTH, 0)
	box.add_child(t)
	if text != "":
		var l := UiStyle.label(text, 13, Color(0.85, 0.85, 1))
		l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		l.custom_minimum_size = Vector2(SHEET_WIDTH, 0)
		box.add_child(l)
	for a in actions:
		var cb: Callable = a[1]
		var b := UiStyle.button(str(a[0]), func():
			close_action_sheet()
			cb.call())
		b.custom_minimum_size = Vector2(SHEET_WIDTH, SHEET_BUTTON_HEIGHT)
		b.focus_mode = Control.FOCUS_NONE
		box.add_child(b)
	hud.ui_root.add_child(catcher)   # on top of everything in the HUD
	_sheet = catcher
	# Next to the finger, kept on screen once the panel knows its size.
	var p: Vector2 = hud.ui_root.get_global_transform_with_canvas().affine_inverse() * at
	_place_action_sheet.call_deferred(panel, p)


func _place_action_sheet(panel: Control, p: Vector2) -> void:
	if not is_instance_valid(panel):
		return
	panel.reset_size()
	var sz := panel.size
	var vp := hud.ui_size()
	var pos := p + Vector2(12, -sz.y / 2.0)
	if pos.x + sz.x > vp.x:
		pos.x = p.x - sz.x - 12   # left of the finger near the right edge
	panel.position = Vector2(clampf(pos.x, 4, maxf(4, vp.x - sz.x - 4)), clampf(pos.y, 4, maxf(4, vp.y - sz.y - 4))).round()


func close_action_sheet() -> void:
	if _sheet and is_instance_valid(_sheet):
		_sheet.queue_free()
	_sheet = null


func is_action_sheet_open() -> bool:
	return _sheet != null and is_instance_valid(_sheet)


func _on_player_menu(id: int) -> void:
	var p = _menu_player
	if p == null or not is_instance_valid(p):
		return
	var social: SocialWindow = hud.windows.get("party")
	match id:
		1: social.invite(p.ename)
		2: social.make_leader(p.ename)
		3: social.kick(p.ename)
		5: hud.world.send_guild(2, p.ename)
		4:
			if hud.world.player.pvp_target == p:
				hud.world.player.pvp_target = null
			else:
				hud.world.player.pvp_target = p
				hud.world.make_player_attack(p)
