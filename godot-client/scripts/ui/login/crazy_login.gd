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

class_name CrazyLogin
extends LoginPart
## CrazyGames: signing in with the player's CrazyGames account, and starting the game by
## itself (guest-only mode, Config.account_login_allowed() false).

## CrazyGames guest-only mode (Config.account_login_allowed() false): the guest
## account starts by itself once the user server is ready, and the last played
## character is entered by itself once per page load, so new players are in the
## game with no or one click (CrazyGames gameplay requirements).
static var auto_played := false
## CrazyGames sign-in (guest-only mode): the signed-in CrazyGames user ({} for a
## guest), what's being waited for ("login": CU_LOGIN_CRAZYGAMES's answer,
## "link": link the device's guest account once logged in to it), and the
## "Log in with CrazyGames" button on the character list.
var cg_user: Dictionary = {}
var phase := ""
var _switch := false   # "Log in with CrazyGames" pressed: on "cglinkfail" switch to that user's account
var button: Button
## The first character, made by itself in guest-only mode (named after the
## CrazyGames username, so friends recognise each other): tries so far.
var auto_creating := false
var _auto_name_tries := 0


## Once the user server is ready: a player signed in to CrazyGames logs in to
## their linked account (new players: their guest account on this device gets
## linked, or a new account is made); everyone else plays the device's guest.
func auto_start() -> void:
	if not CrazySDK.active:
		screen.guest_play.play()
		return
	screen.set_login_enabled(false)
	screen.status.text = "Starting..."
	CrazySDK.get_user(func(user: Dictionary):
		cg_user = user
		if user.is_empty() or not screen.ready_for_login:
			screen.guest_play.play()
			return
		CrazySDK.get_user_token(func(token: String):
			if token == "" or not screen.ready_for_login:
				screen.guest_play.play()
				return
			phase = "login"
			screen.uc.send_login_crazygames(token, screen.guest_play.saved_creds().is_empty())))


## CrazyGames answers; true when handled here.
func on_info(code: String) -> bool:
	if code == "cgaccount":
		return true   # (UserClient set Game.username) the player list follows
	if phase == "login":
		phase = ""
		if code == "cgnotlinked":
			# New to this game on CrazyGames, with a guest account on this
			# device: play that and link it, so its characters are kept.
			phase = "link"
			screen.guest_play.play()
			return true
		if code == "cginvalid":
			screen.guest_play.play()   # CrazyGames sign-in didn't work out: play as a guest
			return true
	match code:
		"cglinked":
			_switch = false
			screen.guest_play.update_account_buttons()
			screen.status.text = "Your game is saved to your CrazyGames account."
			return true
		"cglinkfail":
			if _switch:
				# That CrazyGames user already plays here: switch to their account.
				_switch = false
				screen.connect_user_server()
			return true
		"cginvalid", "cgnotlinked":
			_switch = false
			return true
	return false


## Link the account logged in now to the signed-in CrazyGames user.
func link() -> void:
	CrazySDK.get_user_token(func(token: String):
		if token != "" and screen.uc:
			screen.uc.send_link_crazygames(token))


## "Log in with CrazyGames" on the character list (guests).
func log_in() -> void:
	CrazySDK.show_auth_prompt(func(user: Dictionary):
		if user.is_empty():
			return
		cg_user = user
		button.visible = false
		_switch = true
		link())


## Signed in / out on the CrazyGames site while at the login screen: start over
## with that account. (The prompt above reports the same user first: ignored.)
func on_auth_changed(user: Dictionary) -> void:
	if Config.account_login_allowed() or _switch:
		return
	if str(user.get("username", "")) == str(cg_user.get("username", "")):
		return
	cg_user = user
	screen.connect_user_server()


## A brand-new player's first character, so they're in the game straight away:
## named after their CrazyGames username (letters and digits), else "Hero" and
## four digits; a taken or refused name gets digits added (retry_create).
func create_character() -> void:
	var base := ""
	for ch in str(cg_user.get("username", "")):
		if (ch >= "a" and ch <= "z") or (ch >= "A" and ch <= "Z") or (ch >= "0" and ch <= "9"):
			base += ch
	base = base.substr(0, 16)
	if base.length() < 2:
		base = "Hero%d" % randi_range(1000, 9999)
	auto_creating = true
	_auto_name_tries = 1
	screen.characters.new_name.text = base
	screen.characters.update_create_btn()
	screen.characters.create()


func retry_create() -> bool:
	_auto_name_tries += 1
	if _auto_name_tries > 4:
		auto_creating = false
		return false
	var base := screen.characters.new_name.text.substr(0, 12)
	if base.length() < 2 or _auto_name_tries > 2:
		base = "Hero"
	screen.characters.new_name.text = "%s%d" % [base, randi_range(1000, 9999)]
	screen.characters.update_create_btn()
	screen.characters.create()
	return true
