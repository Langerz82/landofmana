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

class_name GuestPlay
extends LoginPart
## Play as guest: an account made by itself, kept on this device, until it is saved as
## a real one ("Save account").

## Play as guest: guest accounts are "guest" + 8 lowercase letters / digits
## (the user server checks the same shape) with a random password, both kept
## in the settings file's [guest] section -- all that gets the player back into
## the account until it's saved with "Save account".
const GUEST_NAME_CHARS := "abcdefghijklmnopqrstuvwxyz0123456789"
const GUEST_PW_CHARS := "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
var pending := false   # a guest create / login request is waiting for its answer
var creating := false  # ... and it's creating a new guest account
## The create-account window is open as "Save account" for the logged-in guest
## account (show_upgrade).
var upgrading := false
## Guest-play messages from lang.json, with the English text as a fallback for a
## device whose cached shared data predates these keys.
const GUEST_MSG_FALLBACK := {
	"GUEST_NOTICE": "Playing as a guest. Save account to keep your characters.",
	"GUEST_UPGRADE_INFO": "Choose a username and password to keep your characters.",
	"GUEST_UPGRADED": "Account saved! Log in as {0} from now on.",
	"GUEST_NAME_RESERVED": "Names like guest1234abcd are kept for guest accounts. Please choose another.",
	"GUEST_NOT_FOUND": "Your guest account could not be found. Press Play now to start a new one.",
}

## CrazyGames Data module key for the guest account ({name, pw} as JSON).
const CRAZY_GUEST_KEY := "lom_guest"


func message(key: String, args = null) -> String:
	var msg := GameData.tr_lang(key, args)
	if msg == key:
		msg = Types.format(GUEST_MSG_FALLBACK.get(key, key), args) if args != null else GUEST_MSG_FALLBACK.get(key, key)
	return msg


## On CrazyGames the guest account is also kept in the SDK's Data module, which
## follows the player's CrazyGames login across devices; it wins over the copy in
## the settings file, and a guest made before the SDK was ready is copied there.
func saved_creds() -> Dictionary:
	var n := str(Config.get_setting("guest", "username", ""))
	var pw := str(Config.get_setting("guest", "password", ""))
	if CrazySDK.active:
		var saved = JSON.parse_string(CrazySDK.data_get(CRAZY_GUEST_KEY))
		if saved is Dictionary and str(saved.get("name", "")) != "" and str(saved.get("pw", "")) != "":
			return {"name": str(saved.name), "pw": str(saved.pw)}
		if n != "" and pw != "":
			CrazySDK.data_set(CRAZY_GUEST_KEY, JSON.stringify({"name": n, "pw": pw}))
	return {"name": n, "pw": pw} if n != "" and pw != "" else {}


## Saves (creds = {name, pw}) or forgets ({}) this device's guest account.
func set_creds(creds: Dictionary) -> void:
	Config.set_setting("guest", "username", creds.get("name", ""))
	Config.set_setting("guest", "password", creds.get("pw", ""))
	CrazySDK.data_set(CRAZY_GUEST_KEY, JSON.stringify({"name": creds.name, "pw": creds.pw}) if creds.has("name") else "")
	update_button()


func update_button() -> void:
	if not Config.account_login_allowed():
		screen.guest_btn.text = "Play"
		return
	screen.guest_btn.text = "Play now" if saved_creds().is_empty() else "Continue guest"


static func random_chars(chars: String, count: int) -> String:
	var crypto := Crypto.new()
	var bytes := crypto.generate_random_bytes(count)
	var out := ""
	for i in range(count):
		out += chars[bytes[i] % chars.length()]
	return out


## Play as guest / Continue as guest: logs in to this device's guest account,
## or makes up a new one -- saved on the device before it's sent, so it isn't
## lost if the app closes -- and creates it. Either way the user server
## answers with the player list, like a login.
func play() -> void:
	if not screen.ready_for_login or pending:
		return
	var creds := saved_creds()
	creating = creds.is_empty()
	if creating:
		creds = {
			"name": "guest" + random_chars(GUEST_NAME_CHARS, 8),
			"pw": random_chars(GUEST_PW_CHARS, 24),
		}
		set_creds(creds)
	pending = true
	screen.set_login_enabled(false)
	screen.status.text = "Starting..."
	if creating:
		screen.uc.send_create_guest(creds.name, creds.pw)
	else:
		screen.uc.send_login_user(creds.name, creds.pw)


## Character list -> "Save account" (guest accounts): the create-account
## window, relabelled, to choose a username and password for the account.
func show_upgrade() -> void:
	upgrading = true
	screen.register.heading.text = "Save account"
	screen.register.create_btn.text = "Save"
	screen.register.user_edit.text = ""
	screen.register.pass_edit.text = ""
	screen.register.pass2_edit.text = ""
	screen.register.email_edit.text = ""
	screen.register.invite_edit.text = screen.invites.code()
	screen.register.agree.button_pressed = false
	screen.register.update_invite_row()
	screen.characters.box.visible = false
	screen.register.box.visible = true
	screen.status.text = message("GUEST_UPGRADE_INFO")


## Back to the character list from "Save account" (saved or not).
func end_upgrade() -> void:
	upgrading = false
	screen.register.heading.text = "Create account"
	screen.register.create_btn.text = "Create"
	screen.register.pass_edit.text = ""
	screen.register.pass2_edit.text = ""
	screen.register.box.visible = false
	screen.characters.box.visible = true
	update_account_buttons()
	screen.status.text = message("GUEST_NOTICE") if screen.uc and screen.uc.is_guest else ""


## A guest account gets "Save account" instead of "Settings" and "Invite friends".
func update_account_buttons() -> void:
	var guest: bool = screen.uc != null and screen.uc.is_guest
	var accounts := Config.account_login_allowed()
	screen.characters.account_btn.visible = not guest and accounts
	# Save account first (user server "inviteguest"). Not on CrazyGames: invite
	# links there go through the SDK (game.inviteLink), not landofmana.com.
	screen.characters.invite_btn.visible = not guest and not CrazySDK.is_build()
	screen.characters.save_btn.visible = guest and accounts
	screen.crazy.button.visible = not accounts and CrazySDK.user_account_available and screen.crazy.cg_user.is_empty()
