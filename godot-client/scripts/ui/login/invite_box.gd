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

class_name InviteBox
extends LoginPart
## Inviting friends by e-mail or link, and the invite code this player came with.

## Invite window, once logged in to a non-guest account: opened by "Invite
## friends" on the character list. Friend's e-mail (optional) and Send, then the
## invite link to copy (see show_box / submit / answered).
var box: VBoxContainer
var _inv_text: Label
var _inv_email: LineEdit
var send_btn: Button
var _inv_link_row: HBoxContainer
var _inv_link: LineEdit
var _inv_more: Label
var pending := false


func build() -> void:
	screen.add_title(box, "Invite friends")
	_inv_text = Label.new()
	_inv_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_inv_text.custom_minimum_size = Vector2(400, 0)
	_inv_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	box.add_child(_inv_text)
	_inv_email = screen.field(box, "Friend's e-mail", false, 130.0)
	_inv_email.max_length = 254
	_inv_email.placeholder_text = "optional"
	_inv_email.virtual_keyboard_type = LineEdit.KEYBOARD_TYPE_EMAIL_ADDRESS
	_inv_email.text_submitted.connect(func(_t): submit())
	send_btn = screen.make_button("Send", submit)
	send_btn.custom_minimum_size = Vector2(140, 34)
	send_btn.size_flags_horizontal = Control.SIZE_SHRINK_END
	box.add_child(send_btn)
	# The invite link, once made: read-only, selected on click, plus Copy.
	_inv_link_row = HBoxContainer.new()
	_inv_link_row.add_theme_constant_override("separation", 6)
	_inv_link_row.visible = false
	_inv_link = LineEdit.new()
	_inv_link.editable = false
	_inv_link.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_inv_link.focus_entered.connect(func(): _inv_link.select_all())
	_inv_link_row.add_child(_inv_link)
	var copy := screen.make_button("Copy", func():
		DisplayServer.clipboard_set(_inv_link.text)
		_inv_more.text = GameData.tr_lang("INVITE_COPIED"))
	copy.custom_minimum_size = Vector2(80, 34)
	_inv_link_row.add_child(copy)
	box.add_child(_inv_link_row)
	_inv_more = Label.new()
	_inv_more.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_inv_more.custom_minimum_size = Vector2(400, 0)
	_inv_more.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	box.add_child(_inv_more)
	box.add_child(HSeparator.new())
	screen.button_row(box, [screen.make_button("Back", screen.characters.show_box)])


## Invite code kept on this device (from an invite link, or "" if none).
func code() -> String:
	return str(Config.get_setting("login", "invite_code", ""))


## Web build opened from an invite link (?invite=CODE): keep the code so it's
## still there for Create account -- or Save account after playing as a guest.
func read_code_from_url() -> void:
	if not OS.has_feature("web"):
		return
	var raw = JavaScriptBridge.eval(
		"(new URLSearchParams(window.location.search)).get('invite') || ''", true)
	var code := clean_code(str(raw) if raw != null else "")
	if code != "":
		Config.set_setting("login", "invite_code", code)


## Letters and digits only, upper case (the user server checks the rest).
static func clean_code(raw: String) -> String:
	var out := ""
	for ch in raw.to_upper():
		if (ch >= "A" and ch <= "Z") or (ch >= "0" and ch <= "9"):
			out += ch
	return out.substr(0, 20)


## Character list -> "Invite friends" (non-guest accounts).
func show_box() -> void:
	if screen.uc == null or screen.uc.is_guest:
		return
	_inv_text.text = GameData.tr_lang("INVITE_INFO", [str(screen.uc.invite_reward_gems)])
	_inv_email.text = ""
	_inv_link.text = ""
	_inv_link_row.visible = false
	_inv_more.text = ""
	send_btn.disabled = pending or not screen.ready_for_login
	screen.characters.box.visible = false
	box.visible = true
	screen.status.text = ""


func submit() -> void:
	if not screen.ready_for_login or pending or screen.uc == null or screen.uc.is_guest:
		return
	var email := _inv_email.text.strip_edges()
	if email != "" and not RegisterBox.valid_email(email):
		screen.status.text = GameData.tr_lang("EMAIL_INVALID")
		return
	pending = true
	send_btn.disabled = true
	screen.status.text = "Sending..."
	screen.uc.send_invite(email)


## The user server's answer to Send (see UserClient.send_invite).
func answered(code: String) -> void:
	pending = false
	send_btn.disabled = not screen.ready_for_login
	screen.status.text = ""
	if code == "invitesent":
		var r: Dictionary = screen.uc.invite_result
		var key := "INVITE_SENT_LINK"
		if _inv_email.text.strip_edges() != "":
			key = "INVITE_SENT_MAIL" if r.get("mailed", false) else "INVITE_MAIL_FAILED"
		screen.status.text = GameData.tr_lang(key)
		_inv_link.text = str(r.get("link", ""))
		_inv_link_row.visible = true
		_inv_more.text = GameData.tr_lang("INVITE_CODE", [str(r.get("code", ""))]) + "\n" \
			+ GameData.tr_lang("INVITE_LEFT", [str(r.get("left", 0))])
		_inv_email.text = ""
		return
	_inv_link_row.visible = false
	_inv_more.text = ""
	match code:
		"invitelimit":
			screen.status.text = GameData.tr_lang("INVITE_LIMIT", [str(screen.uc.invite_result.get("minutes", 60))])
		"inviteself":
			screen.status.text = GameData.tr_lang("INVITE_SELF")
		"invalidemail":
			screen.status.text = GameData.tr_lang("EMAIL_INVALID")
		"inviteguest":
			screen.status.text = GameData.tr_lang("INVITE_GUEST")
		_:
			screen.status.text = GameData.tr_lang("INVITE_FAILED")
