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

class_name CharacterBox
extends LoginPart
## The character list: which world, playing a character and making a new one.

var account_btn: Button      # "Settings" (hidden for a guest account)
var invite_btn: Button       # "Invite friends" (hidden for a guest account)
var save_btn: Button         # "Save account" on the character list (guest accounts)
## The character list's World row, hidden when there's only one world.
var _world_row: HBoxContainer
var box: VBoxContainer
var _world_select: OptionButton
var list: ItemList
var new_name: LineEdit
var play_btn: Button
var create_btn: Button
## Lower-cased character names the server answered "playerexists" for (names
## are unique regardless of case). Create stays disabled while the name field
## holds one of them -- see update_create_btn.
var taken_names := {}
var create_pending := false   # a create-character request is waiting for its answer
var pending_name := ""        # the name sent with it


func build() -> void:
	var wl := HBoxContainer.new()
	_world_row = wl
	var l := Label.new()
	l.text = "World"
	l.custom_minimum_size = Vector2(90, 0)
	wl.add_child(l)
	_world_select = OptionButton.new()
	_world_select.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	wl.add_child(_world_select)
	box.add_child(wl)
	var pl := Label.new()
	pl.text = "Characters"
	box.add_child(pl)
	list = ItemList.new()
	list.custom_minimum_size = Vector2(400, 120)
	list.item_activated.connect(func(_i): play())
	box.add_child(list)
	play_btn = Button.new()
	play_btn.text = "Play"
	play_btn.custom_minimum_size = Vector2(160, 34)
	play_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	play_btn.pressed.connect(play)
	box.add_child(play_btn)
	box.add_child(HSeparator.new())
	new_name = screen.field(box, "New character")
	Types.filter_name_input(new_name)
	new_name.max_length = 16
	new_name.text_submitted.connect(func(_t): create())
	new_name.text_changed.connect(func(_t): update_create_btn())
	create_btn = Button.new()
	create_btn.text = "Create character"
	create_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	create_btn.pressed.connect(create)
	box.add_child(create_btn)
	update_create_btn()
	box.add_child(HSeparator.new())
	save_btn = Button.new()
	save_btn.text = "Save account"
	save_btn.custom_minimum_size = Vector2(200, 34)
	save_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	save_btn.visible = false
	save_btn.pressed.connect(screen.guest_play.show_upgrade)
	box.add_child(save_btn)
	# CrazyGames guests: optional, never the main button (CrazyGames account rules).
	screen.crazy.button = Button.new()
	screen.crazy.button.text = "Log in with CrazyGames"
	screen.crazy.button.flat = true
	screen.crazy.button.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	screen.crazy.button.visible = false
	screen.crazy.button.pressed.connect(screen.crazy.log_in)
	box.add_child(screen.crazy.button)
	# Account buttons, side by side (non-guest accounts; guests get Save account).
	var account_row := HBoxContainer.new()
	account_row.alignment = BoxContainer.ALIGNMENT_CENTER
	account_row.add_theme_constant_override("separation", 12)
	var settings := Button.new()
	settings.text = "Settings"
	settings.custom_minimum_size = Vector2(140, 34)
	settings.pressed.connect(screen.account.show_settings)
	account_row.add_child(settings)
	account_btn = settings
	var invite := Button.new()
	invite.text = "Invite friends"
	invite.custom_minimum_size = Vector2(140, 34)
	invite.pressed.connect(screen.invites.show_box)
	account_row.add_child(invite)
	invite_btn = invite
	box.add_child(account_row)


## Back to the character list from the settings or invite window.
func show_box() -> void:
	screen.account.clear_password_fields()
	screen.account.settings_box.visible = false
	screen.invites.box.visible = false
	box.visible = true
	screen.status.text = ""


func on_worlds(worlds: Array) -> void:
	_world_select.clear()
	_world_row.visible = worlds.size() > 1  # nothing to choose with one world
	for w in worlds:
		_world_select.add_item("%s  %d/%d" % [w.name, w.count, w.max], w.index)


func on_players(players: Array) -> void:
	screen.start_box.visible = false
	screen.login_box.visible = false
	screen.register.box.visible = false
	screen.account.forgot_box.visible = false
	screen.account.settings_box.visible = false
	screen.account.delete_box.visible = false
	screen.invites.box.visible = false
	box.visible = true
	screen.guest_play.upgrading = false
	screen.guest_play.update_account_buttons()
	# A real account is logged in on this device: an invite code from a link was
	# sent with it (Create account) or isn't needed. Guests keep it for Save account.
	if not screen.uc.is_guest and screen.invites.code() != "":
		Config.set_setting("login", "invite_code", "")
	screen.continue_mode = ""
	if not screen.uc.is_guest and screen.want_token:
		screen.want_token = false
		screen.uc.send_make_login_token()
	list.clear()
	for p in players:
		list.add_item("%s   Lv %d" % [p.name, p.level])
	if players.is_empty():
		screen.status.text = "Create your first character."
		# Phones / tablets: focusing the name field would pop up the on-screen
		# keyboard over the screen; the player taps the field when ready.
		if not UiStyle.is_mobile():
			new_name.grab_focus()
	else:
		# The character last played on this device (saved by play / create),
		# else the newest.
		var last := str(Config.get_setting("last_player", Game.username, ""))
		var sel := players.size() - 1
		for i in range(players.size()):
			if str(players[i].name) == last:
				sel = i
				break
		list.select(sel)
		screen.status.text = "Choose a character."
		play_btn.grab_focus()
	if screen.uc.is_guest and Config.account_login_allowed():
		screen.status.text += "\n" + screen.guest_play.message("GUEST_NOTICE")
	update_create_btn()
	if screen.crazy.phase == "link":
		screen.crazy.phase = ""
		screen.crazy.link()
	if not Config.account_login_allowed() and not CrazyLogin.auto_played:
		CrazyLogin.auto_played = true
		if not players.is_empty():
			play.call_deferred()
		else:
			screen.crazy.create_character.call_deferred()


func world_index() -> int:
	if _world_select.item_count == 0:
		return 0
	return _world_select.get_selected_id()


func play() -> void:
	if play_btn.disabled:
		return   # (a double click on the list lands here too)
	var sel := list.get_selected_items()
	if sel.is_empty():
		screen.status.text = "Select a character first."
		return
	play_btn.disabled = true
	screen.status.text = "Loading character..."
	Config.set_setting("last_player", Game.username, str(screen.uc.players[sel[0]].name))
	screen.uc.send_login_player(world_index(), screen.uc.players[sel[0]].index)


## A character name can be sent: not empty and not one the server has already
## said is taken.
func can_create(n: String) -> bool:
	return n != "" and not taken_names.has(n.to_lower())


## Create character is disabled while a request is waiting, or the name is
## empty or taken (until it's changed to a different one).
func update_create_btn() -> void:
	if create_btn == null:
		return
	create_btn.disabled = create_pending or not can_create(new_name.text.strip_edges())


func create() -> void:
	var n := new_name.text.strip_edges()
	# Enter in the name field lands here too, whatever the button's state.
	if create_pending or not can_create(n):
		return
	if n.length() < 2 or n.length() > 16:
		screen.status.text = "Character names must be 2-16 characters."
		return
	if not Types.valid_name(n):
		screen.status.text = GameData.tr_lang("PLAYERNAME_ALPHANUMERIC")
		return
	create_pending = true
	pending_name = n
	update_create_btn()
	screen.status.text = "Creating character..."
	Config.set_setting("last_player", Game.username, n)
	screen.uc.send_create_player(world_index(), n)
