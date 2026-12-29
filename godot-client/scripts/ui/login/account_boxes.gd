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

class_name AccountBoxes
extends LoginPart
## The account's own windows: settings (e-mail, new password), delete account, and the
## forgotten password.

## Forgot-password window: opened by "Forgot password?" on the login box (see
## show_forgot / _try_forgot). Username + e-mail; the user server e-mails a
## temporary password if they match an account.
var forgot_box: VBoxContainer
## Account settings window, once logged in: opened by "Settings" on the
## character list. E-mail and new password (saved together by Save -- see
## update_save_btn / _try_save_settings), and Delete account.
var settings_box: VBoxContainer
var _st_email: LineEdit
var _st_pass: LineEdit
var _st_pass2: LineEdit
var save_btn: Button
## Answers still expected for the last Save (one per changed item), the
## messages from those that arrived, and the e-mail that Save sent.
var _st_pending := 0
var _st_msgs: Array[String] = []
var sent_email := ""
## Delete-account window, from the settings window: current password + type YES.
var delete_box: VBoxContainer
var delete_pass: LineEdit
var delete_confirm: LineEdit
var delete_btn: Button
var forgot_user: LineEdit
var _fp_email: LineEdit
var forgot_btn: Button


func build_forgot() -> void:
	var title := Label.new()
	title.text = "Forgot password"
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.add_theme_font_size_override("font_size", 20)
	forgot_box.add_child(title)
	forgot_user = screen.field(forgot_box, "Username")
	Types.filter_name_input(forgot_user)
	forgot_user.max_length = 16
	_fp_email = screen.field(forgot_box, "E-mail")
	_fp_email.max_length = 254
	_fp_email.virtual_keyboard_type = LineEdit.KEYBOARD_TYPE_EMAIL_ADDRESS
	for e: LineEdit in [forgot_user, _fp_email]:
		e.text_submitted.connect(func(_t): _try_forgot())
	var buttons := HBoxContainer.new()
	buttons.alignment = BoxContainer.ALIGNMENT_CENTER
	buttons.add_theme_constant_override("separation", 12)
	var back := Button.new()
	back.text = "Back"
	back.custom_minimum_size = Vector2(140, 34)
	back.pressed.connect(screen.show_login)
	buttons.add_child(back)
	forgot_btn = Button.new()
	forgot_btn.text = "Send"
	forgot_btn.custom_minimum_size = Vector2(140, 34)
	forgot_btn.pressed.connect(_try_forgot)
	buttons.add_child(forgot_btn)
	forgot_box.add_child(buttons)


func build_settings() -> void:
	screen.add_title(settings_box, "Account settings")
	_st_email = screen.field(settings_box, "E-mail")
	_st_email.max_length = 254
	_st_email.placeholder_text = "none"
	_st_email.virtual_keyboard_type = LineEdit.KEYBOARD_TYPE_EMAIL_ADDRESS
	_st_pass = screen.field(settings_box, "New password", true, 150.0)
	_st_pass.max_length = 32
	_st_pass.placeholder_text = "unchanged"
	_st_pass2 = screen.field(settings_box, "Confirm password", true, 150.0)
	_st_pass2.max_length = 32
	_st_pass2.placeholder_text = "unchanged"
	# Save is only enabled once there's a valid change (update_save_btn).
	for e: LineEdit in [_st_email, _st_pass, _st_pass2]:
		e.text_submitted.connect(func(_t): _try_save_settings())
		e.text_changed.connect(func(_t): update_save_btn(screen.ready_for_login, true))
	save_btn = screen.make_button("Save", _try_save_settings)
	save_btn.custom_minimum_size = Vector2(140, 34)
	save_btn.size_flags_horizontal = Control.SIZE_SHRINK_END
	settings_box.add_child(save_btn)
	settings_box.add_child(HSeparator.new())
	screen.button_row(settings_box, [screen.make_button("Delete account", _show_delete)])
	settings_box.add_child(HSeparator.new())
	screen.button_row(settings_box, [screen.make_button("Back", screen.characters.show_box)])


func build_delete() -> void:
	screen.add_title(delete_box, "Delete account")
	var warn := Label.new()
	warn.text = "This permanently deletes your account and all its characters."
	warn.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	warn.custom_minimum_size = Vector2(400, 0)
	warn.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	delete_box.add_child(warn)
	delete_pass = screen.field(delete_box, "Password", true, 120.0)
	delete_pass.max_length = 32
	delete_confirm = screen.field(delete_box, "Type YES", false, 120.0)
	delete_confirm.max_length = 3
	delete_confirm.text_submitted.connect(func(_t): _try_delete())
	delete_btn = screen.make_button("Delete", _try_delete)
	screen.button_row(delete_box, [screen.make_button("Back", show_settings), delete_btn])


## Opens the forgot-password window in place of the login box, carrying over
## the username typed there.
func show_forgot() -> void:
	forgot_user.text = screen.user_edit.text.strip_edges()
	screen.login_box.visible = false
	forgot_box.visible = true
	screen.status.text = "Enter your username and the e-mail saved on your account."


func _try_forgot() -> void:
	if not screen.ready_for_login:
		return
	var name_t := forgot_user.text.strip_edges()
	var email := _fp_email.text.strip_edges()
	if name_t.length() < 2 or name_t.length() > 16:
		screen.status.text = GameData.tr_lang("USERNAME_LENGTH")
		return
	if not Types.valid_name(name_t):
		screen.status.text = GameData.tr_lang("USERNAME_ALPHANUMERIC")
		return
	if not RegisterBox.valid_email(email):
		screen.status.text = GameData.tr_lang("EMAIL_REQUIRED")
		return
	screen.set_login_enabled(false)
	screen.status.text = "Sending..."
	screen.uc.send_forgot_password(name_t, email)


## Opens the account settings window (logged in) -- from the character list,
## or back from the delete-account window.
func show_settings() -> void:
	clear_password_fields()
	delete_pass.text = ""
	delete_confirm.text = ""
	if screen.characters.box.visible:
		_st_email.text = screen.uc.email if screen.uc else ""
		_st_pending = 0
		_st_msgs.clear()
	update_save_btn()
	screen.characters.box.visible = false
	delete_box.visible = false
	settings_box.visible = true
	screen.status.text = "Account: %s" % Game.username


## Opens the delete-account window from the settings window.
func _show_delete() -> void:
	delete_pass.text = ""
	delete_confirm.text = ""
	settings_box.visible = false
	delete_box.visible = true
	screen.status.text = "Enter your password and type YES to delete your account."


## Settings window: Save is enabled when connected, no earlier Save is still
## waiting for its answers, and there's something valid to save -- the e-mail
## differs from the saved one (uc.email) and/or a new password has been typed
## in both fields that's valid and matches (_settings_password_problem). A
## half-entered or invalid new password keeps it disabled even if the e-mail
## changed. `edited` (a field was just changed): clears the last Save's
## messages and, once the confirm field has been typed in, shows why the new
## password can't be saved yet.
func update_save_btn(on := screen.ready_for_login, edited := false) -> void:
	var saved := screen.uc.email if screen.uc else ""
	var email_changed := _st_email.text.strip_edges() != saved
	var pw_entered := _st_pass.text != "" or _st_pass2.text != ""
	var problem := _settings_password_problem(_st_pass.text, _st_pass2.text) if pw_entered else ""
	save_btn.disabled = not on or _st_pending > 0 \
		or not (email_changed or pw_entered) or problem != ""
	if edited:
		_st_msgs.clear()
		screen.status.text = GameData.tr_lang(problem) if problem != "" and _st_pass2.text != "" \
			else "Account: %s" % Game.username


## Same rules as the JS client's newPasswordProblem (app/screens/settingsscreen.js):
## "" if the new password can be saved, else the lang key saying why not.
func _settings_password_problem(pw: String, pw2: String) -> String:
	if pw.length() < 6 or pw.length() > 32:
		return "PASSWORD_LENGTH"
	if pw != pw2:
		return "PASSWORD_MISMATCH"
	return ""


## Settings window Save: sends whatever changed -- the e-mail ("" removes it)
## and/or the new password (for the logged-in account). Each gets its own
## answer (screen.on_info -> settings_answered); Save stays disabled until they've
## all arrived.
func _try_save_settings() -> void:
	if not screen.ready_for_login or save_btn.disabled:
		return
	var new_email := _st_email.text.strip_edges()
	var email_changed := new_email != (screen.uc.email if screen.uc else "")
	var new_pw := _st_pass.text
	if email_changed and new_email != "" and not RegisterBox.valid_email(new_email):
		screen.status.text = GameData.tr_lang("EMAIL_INVALID")
		return
	_st_msgs.clear()
	_st_pending = (1 if email_changed else 0) + (1 if new_pw != "" else 0)
	screen.set_login_enabled(false)
	screen.status.text = "Saving..."
	if email_changed:
		sent_email = new_email
		screen.uc.send_update_email(new_email)
	if new_pw != "":
		screen.uc.send_change_password(new_pw)


## One answer to the settings window's Save: adds its message to the ones shown
## and returns them all (for screen.on_info to show).
func settings_answered(msg: String) -> String:
	_st_pending = maxi(0, _st_pending - 1)
	_st_msgs.append(msg)
	update_save_btn()
	return "\n".join(_st_msgs)


func _try_delete() -> void:
	if not screen.ready_for_login:
		return
	if delete_pass.text.is_empty():
		screen.status.text = GameData.tr_lang("PASSWORD_LENGTH")
		return
	if delete_confirm.text.strip_edges() != "YES":
		screen.status.text = GameData.tr_lang("USER_REMOVE_CONFIRM")
		return
	screen.set_login_enabled(false)
	screen.status.text = "Deleting account..."
	screen.uc.send_remove_user(delete_pass.text)


func clear_password_fields() -> void:
	_st_pass.text = ""
	_st_pass2.text = ""
