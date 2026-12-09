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

extends GameWindow
## Guild (the menu's SOCIAL group: Party and Guild). Shows the guild's members
## and who is online; the leader can invite, kick and hand over leadership.
## Every rule is checked by the gameserver (guildhandler.js).

var data: PlayerData
var _guild_title: Label
var _guild_list: VBoxContainer
var _guild_leave: Button
var _guild_create: HBoxContainer
var _guild_create_name: LineEdit
var _guild_invite: HBoxContainer
var _guild_invite_name: LineEdit


func _init() -> void:
	super._init("GUILD", Vector2(360, 0))


func build() -> void:
	_guild_title = UiStyle.label("No guild", 16, Color(1, 1, 0.6), UiStyle.KOMIKA)
	content.add_child(_guild_title)
	_guild_list = VBoxContainer.new()
	content.add_child(_guild_list)
	_guild_leave = UiStyle.button("Leave Guild", func(): world.send_guild(4))
	content.add_child(_guild_leave)
	# no guild: found one
	_guild_create = HBoxContainer.new()
	_guild_create_name = LineEdit.new()
	_guild_create_name.placeholder_text = "Guild name"
	_guild_create_name.max_length = 16
	_guild_create_name.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_guild_create.add_child(_guild_create_name)
	_guild_create.add_child(UiStyle.button("Create (1000g)", func():
		var n := _guild_create_name.text.strip_edges()
		if n.length() >= 3:
			world.send_guild(1, n)
			_guild_create_name.text = ""))
	content.add_child(_guild_create)
	# leader: invite by name
	_guild_invite = HBoxContainer.new()
	_guild_invite_name = LineEdit.new()
	_guild_invite_name.placeholder_text = "Player name"
	_guild_invite_name.max_length = 16
	Types.filter_name_input(_guild_invite_name)
	_guild_invite_name.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_guild_invite.add_child(_guild_invite_name)
	_guild_invite.add_child(UiStyle.button("Invite", func():
		var n := _guild_invite_name.text.strip_edges()
		if n.length() >= 2:
			world.send_guild(2, n)
			_guild_invite_name.text = ""))
	content.add_child(_guild_invite)
	content.add_child(UiStyle.label("Chat: /g message, /guild invite|kick|leader name, /guild leave", 11, Color(1, 1, 1, 0.6)))


func bind(d: PlayerData) -> void:
	data = d
	d.guild_changed.connect(func():
		if visible:
			refresh())


func refresh() -> void:
	for c in _guild_list.get_children():
		c.queue_free()
	var in_guild := data.has_guild()
	_guild_leave.visible = in_guild
	_guild_create.visible = not in_guild
	if not in_guild:
		_guild_title.text = "No guild"
		_guild_invite.visible = false
		_guild_list.add_child(UiStyle.label("You are not in a guild. Found one below (1000 gold).", 14, Color(1, 1, 1, 0.7)))
		return
	var online := 0
	for m in data.guild:
		if m.online:
			online += 1
	_guild_title.text = "Guild: %s  (%d/%d online)" % [data.guild_name, online, data.guild.size()]
	var me: String = world.player.ename
	var leader := data.is_guild_leader(me)
	_guild_invite.visible = leader
	for i in range(data.guild.size()):
		var n: String = data.guild[i].name
		var h := HBoxContainer.new()
		var col := Color(1, 1, 0) if i == 0 else Color.WHITE
		if not data.guild[i].online:
			col.a = 0.5
		var l := UiStyle.label(n + ("  (leader)" if i == 0 else ""), 14, col)
		l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		h.add_child(l)
		if leader and n != me:
			h.add_child(UiStyle.button("Leader", func(): world.send_guild(6, n)))
			h.add_child(UiStyle.button("Kick", func(): world.send_guild(5, n)))
		_guild_list.add_child(h)
