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
extends Node
## The login screen against a running user server: a refused login, a forgotten
## password, playing as a guest, saving that as a real account, its settings, inviting
## a friend, a character, and deleting the account. What it remembers on this device
## is put back afterwards.
## Run: godot --headless res://tests/login_test.tscn

const KEPT := [["guest", "username"], ["guest", "password"], ["login", "username"], ["login", "token"], ["login", "invite_code"]]

var l: LoginScreen
var ok := true
var was: Array = []


func _ready() -> void:
	for k in KEPT:
		was.append(str(Config.get_setting(k[0], k[1], "")))
		Config.set_setting(k[0], k[1], "")
	get_tree().create_timer(60).timeout.connect(func(): check("in time", false))
	l = LoginScreen.new()
	add_child(l)
	await run()
	for i in KEPT.size():
		Config.set_setting(KEPT[i][0], KEPT[i][1], was[i])
	get_tree().quit(0 if ok else 1)


func run() -> void:
	var account := "t%d" % (int(Time.get_unix_time_from_system()) % 100000000)
	check("connects", await until(func(): return l.ready_for_login))
	check("opens on the first page", l.login_box.visible and not l.characters.box.visible)

	l.set_login_mode(true)
	l.user_edit.text = account
	l._pass.text = "nothing123"
	l._try_login()
	check("a wrong login is refused", await says("LOGIN_INVALID"))

	l.account.show_forgot()
	check("forgotten password opens", l.account.forgot_box.visible and not l.login_box.visible)
	l.account.forgot_user.text = account
	l.account._fp_email.text = "someone@example.com"
	l.account._try_forgot()
	check("and is answered", await until(func(): return not l.status.text in ["", "Sending..."]), l.status.text)
	l.show_login()

	l.guest_play.play()
	check("a guest gets the character list", await until(func(): return l.characters.box.visible))
	check("and can save the account", l.characters.save_btn.visible and not l.characters.account_btn.visible)
	l.guest_play.show_upgrade()
	check("which opens the create-account window", l.register.box.visible and l.register.heading.text == "Save account", l.register.heading.text)
	l.register.submit()
	check("empty, it isn't sent", l.register.box.visible and l.status.text != "", l.status.text)
	l.register.user_edit.text = account
	l.register.pass_edit.text = "pw12345"
	l.register.pass2_edit.text = "pw12345"
	l.register.agree.button_pressed = true
	l.register.submit()
	check("the account is saved", await until(func(): return l.characters.box.visible and account in l.status.text), l.status.text.replace(account, "NAME"))
	check("and is no guest's any more", l.characters.account_btn.visible and not l.characters.save_btn.visible)
	check("nor remembered as one", str(Config.get_setting("guest", "username", "")) == "")

	l.account.show_settings()
	check("settings open", l.account.settings_box.visible)
	l.account._st_email.text = "someone@example.com"
	l.account._st_pass.text = "pw54321"
	l.account._st_pass2.text = "pw54321"
	l.account.update_save_btn()
	l.account._try_save_settings()
	check("saving sends both", l.account._st_pending == 2)
	check("the e-mail and password are saved", await until(func(): return l.account._st_pending == 0), l.status.text)

	l.account.settings_box.visible = false
	l.invites.show_box()
	l.invites.submit()
	check("an invite gets a link", await until(func(): return l.invites._inv_link_row.visible), str("invite=" in l.invites._inv_link.text))
	l.invites.box.visible = false
	l.characters.show_box()

	# back at the login screen
	l.queue_free()
	l = LoginScreen.new()
	add_child(l)
	await until(func(): return l.ready_for_login)
	l.show_login()
	l.set_login_mode(true)
	l.user_edit.text = account
	l._pass.text = "pw54321"
	l._try_login()
	check("the new password works", await until(func(): return l.characters.box.visible))
	l.account.show_settings()
	l.account._show_delete()
	check("delete account opens", l.account.delete_box.visible and not l.login_box.visible)
	l.account.delete_pass.text = "pw54321"
	l.account.delete_confirm.text = "YES"
	l.account._try_delete()
	check("the account is deleted", await says("USER_REMOVED"), l.status.text)

	# a guest's first character
	l.queue_free()
	l = LoginScreen.new()
	add_child(l)
	await until(func(): return l.ready_for_login)
	l.guest_play.play()
	check("a new guest gets the character list", await until(func(): return l.characters.box.visible))
	var entered := [""]
	l.enter_world.connect(func(info): entered[0] = str(info.playername))
	l.characters.new_name.text = "T" + in_letters(account.substr(1))
	l.characters.update_create_btn()
	check("a character can be made", not l.characters.create_btn.disabled)
	l.characters.create()
	check("and enters the world", await until(func(): return entered[0] != ""), str(entered[0] == l.characters.new_name.text))


## A number as letters that never make a word. In a name the server reads digits as
## letters (7 as t, 1 as i...) and refuses bad words: "T98721687" is one to it
## (shared/server/profanity.js).
func in_letters(digits: String) -> String:
	var out := ""
	for d in digits:
		out += "bdghjlmnqz"[int(d)]
	return out


func says(key: String) -> bool:
	return await until(func(): return l.status.text.begins_with(GameData.tr_lang(key)))


func until(cond: Callable, ms := 8000) -> bool:
	var end := Time.get_ticks_msec() + ms
	while not cond.call() and Time.get_ticks_msec() < end:
		await get_tree().process_frame
	return cond.call()


func check(what: String, good: bool, detail := "") -> void:
	ok = ok and good
	print("PASS " if good else "FAIL ", what, "" if detail == "" else "  " + detail)
	if what == "in time":
		get_tree().quit(1)
