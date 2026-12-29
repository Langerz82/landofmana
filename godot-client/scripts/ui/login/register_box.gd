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

class_name RegisterBox
extends LoginPart
## The create-account window; for a guest it is "Save account" (GuestPlay.show_upgrade()).

var heading: Label
## Create-account window: opened by "Create account" on the login box, in its
## place (see show_box / submit).
var box: VBoxContainer
var user_edit: LineEdit
var pass_edit: LineEdit
var pass2_edit: LineEdit
var email_edit: LineEdit
## Optional invite code -- from an invite link (web build: ?invite=) or typed;
## kept in the settings file's [login] invite_code until it's used (screen.invites.code).
var invite_edit: LineEdit
## "Have an invite code?" -- shown in the invite code row's place until pressed
## (update_invite_row).
var _reg_invite_link: Button
## "I agree to the Terms of Service and Privacy Policy" on the create-account
## box: must be ticked to create (or save) an account. See submit.
var agree: CheckBox
var create_btn: Button

## Set by the agreement label's link clicks so the same click doesn't also tick
## the box (see build).
var _agree_link_clicked := false

## The agreement checkbox's text font (the web client's "GraphicPixel").
const AGREE_FONT := preload("res://assets/fonts/graphicpixel-webfont.ttf")

## Shown when Create / Save is pressed without ticking the agreement box (same
## text as the JS client's validateRegisterForm).
const TERMS_REQUIRED_MSG := "Please tick the box to agree to the Terms and Privacy Policy."


func build() -> void:
	var title := Label.new()
	title.text = "Create account"
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.add_theme_font_size_override("font_size", 20)
	box.add_child(title)
	heading = title
	user_edit = screen.field(box, "Username")
	Types.filter_name_input(user_edit)
	user_edit.max_length = 16
	pass_edit = screen.field(box, "Password", true)
	pass_edit.max_length = 32
	pass2_edit = screen.field(box, "Confirm", true)
	pass2_edit.max_length = 32
	email_edit = screen.field(box, "E-mail")
	email_edit.max_length = 254
	email_edit.placeholder_text = "optional - for password reset"
	email_edit.virtual_keyboard_type = LineEdit.KEYBOARD_TYPE_EMAIL_ADDRESS
	invite_edit = screen.field(box, "Invite code")
	invite_edit.max_length = 20
	invite_edit.placeholder_text = "optional"
	_reg_invite_link = Button.new()
	_reg_invite_link.text = "Have an invite code?"
	_reg_invite_link.flat = true
	_reg_invite_link.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_reg_invite_link.pressed.connect(func(): update_invite_row(true))
	box.add_child(_reg_invite_link)
	for e: LineEdit in [user_edit, pass_edit, pass2_edit, email_edit, invite_edit]:
		e.text_submitted.connect(func(_t): submit())
	var buttons := HBoxContainer.new()
	buttons.alignment = BoxContainer.ALIGNMENT_CENTER
	buttons.add_theme_constant_override("separation", 12)
	var back := Button.new()
	back.text = "Back"
	back.custom_minimum_size = Vector2(140, 34)
	back.pressed.connect(screen.show_login)
	buttons.add_child(back)
	create_btn = Button.new()
	create_btn.text = "Create"
	create_btn.custom_minimum_size = Vector2(140, 34)
	create_btn.pressed.connect(submit)
	buttons.add_child(create_btn)
	# Agreement checkbox (the web client's #register_agree), above the buttons:
	# the links open the Terms of Service / Privacy Policy pages (Config).
	var agree_row := HBoxContainer.new()
	agree_row.alignment = BoxContainer.ALIGNMENT_CENTER
	agree_row.add_theme_constant_override("separation", 4)
	agree_row.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	agree = CheckBox.new()
	agree.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	agree.tooltip_text = "Agree to the Terms of Service and Privacy Policy"
	# The default unticked box is barely visible on the dark panel: a clear outline.
	agree.add_theme_icon_override("unchecked", _box_icon(false))
	agree.add_theme_icon_override("checked", _box_icon(true))
	agree.toggled.connect(func(_on): update_create_btn())
	agree_row.add_child(agree)
	var agree_label := Config.legal_label("I agree to the [url=terms][color=#ffe08a][u]Terms of Service[/u][/color][/url] and [url=privacy][color=#ffe08a][u]Privacy Policy[/u][/color][/url], and confirm I am 13 or older.", 280.0)
	agree_label.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	# GraphicPixel, like the web client's agreement line (#register_legal).
	agree_label.add_theme_font_override("normal_font", AGREE_FONT)
	agree_label.add_theme_font_size_override("normal_font_size", 14)
	# Clicking the text (not a link) ticks the box too, like a checkbox's own label.
	agree_label.gui_input.connect(func(ev: InputEvent):
		if ev is InputEventMouseButton and not ev.pressed and ev.button_index == MOUSE_BUTTON_LEFT:
			# On release, deferred: a link click's meta_clicked is handled first and
			# stops the same click ticking the box.
			_toggle_agree_unless_link.call_deferred(agree_label))
	agree_label.meta_clicked.connect(func(_m): _agree_link_clicked = true)
	agree_row.add_child(agree_label)
	box.add_child(agree_row)
	box.add_child(buttons)
	update_create_btn()


## 16x16 checkbox icon for the agreement box: a light outline, filled with a
## tick (gold, like the links) when checked.
static func _box_icon(checked: bool) -> ImageTexture:
	var img := Image.create(16, 16, false, Image.FORMAT_RGBA8)
	img.fill(Color(0, 0, 0, 0))
	var edge := Color(0.85, 0.85, 0.9)
	img.fill_rect(Rect2i(1, 1, 14, 14), edge)
	img.fill_rect(Rect2i(3, 3, 10, 10), Color(0.08, 0.08, 0.12))
	if checked:
		var tick := Color("#ffe08a")
		for i in 3:  # short stroke down-right, then long stroke up-right
			img.fill_rect(Rect2i(4 + i, 7 + i, 2, 2), tick)
		for i in 5:
			img.fill_rect(Rect2i(6 + i, 8 - i, 2, 2), tick)
	return ImageTexture.create_from_image(img)


func _toggle_agree_unless_link(_label: RichTextLabel) -> void:
	if _agree_link_clicked:
		_agree_link_clicked = false
		return
	agree.button_pressed = not agree.button_pressed


## Create / Save stays disabled until the Terms of Service / Privacy Policy box
## is ticked (and while a request is in flight / not connected).
func update_create_btn() -> void:
	if create_btn == null or agree == null:  # not built yet
		return
	create_btn.disabled = not screen.login_enabled or not agree.button_pressed


## Opens the create-account window in place of the login box, carrying over
## the username typed there.
func show_box() -> void:
	user_edit.text = screen.user_edit.text.strip_edges()
	pass_edit.text = ""
	pass2_edit.text = ""
	invite_edit.text = screen.invites.code()
	agree.button_pressed = false
	update_invite_row()
	screen.start_box.visible = false
	screen.login_box.visible = false
	box.visible = true
	screen.status.text = "Choose a username and password.\n" + screen.text_for("REGISTER_EMAIL_HINT",
		"E-mail is optional. It is only used to reset your password.")


## Create-account box: the invite code row only when there's a code (from an
## invite link, or opened with "Have an invite code?"); otherwise just that link.
func update_invite_row(open := false) -> void:
	var row_visible := open or invite_edit.text.strip_edges() != ""
	(invite_edit.get_parent() as Control).visible = row_visible
	_reg_invite_link.visible = not row_visible
	if open:
		invite_edit.grab_focus()


## Same rules as the JS client's create-account window (app/screens/registerscreen.js);
## the e-mail check matches shared/js/utils.js Utils.checkInputEmail, which the
## user server applies again.
func submit() -> void:
	if not screen.ready_for_login:
		return
	var name_t := user_edit.text.strip_edges()
	var pw := pass_edit.text
	var email := email_edit.text.strip_edges()
	var invite := InviteBox.clean_code(invite_edit.text)
	if name_t.length() < 2 or name_t.length() > 16:
		screen.status.text = GameData.tr_lang("USERNAME_LENGTH")
		return
	if not Types.valid_name(name_t):
		screen.status.text = GameData.tr_lang("USERNAME_ALPHANUMERIC")
		return
	if pw.length() < 6 or pw.length() > 32:
		screen.status.text = GameData.tr_lang("PASSWORD_LENGTH")
		return
	if pw != pass2_edit.text:
		screen.status.text = GameData.tr_lang("PASSWORD_MISMATCH")
		return
	if email != "" and not valid_email(email):
		screen.status.text = GameData.tr_lang("EMAIL_INVALID")
		return
	if not agree.button_pressed:
		screen.status.text = TERMS_REQUIRED_MSG
		return
	if screen.guest_play.upgrading:
		if RegEx.create_from_string("^guest[a-z0-9]{8}$").search(name_t.to_lower()) != null:
			screen.status.text = screen.guest_play.message("GUEST_NAME_RESERVED")
			return
		screen.set_login_enabled(false)
		screen.status.text = "Saving account..."
		screen.uc.send_upgrade_guest(name_t, pw, email, invite)
		return
	# A new account never gets a remember-me token -- this box has no "Remember
	# me"; the player can tick it on their next login.
	screen.want_token = false
	screen.set_login_enabled(false)
	screen.status.text = "Creating account..."
	screen.uc.send_create_user(name_t, pw, email, invite)


static func valid_email(email: String) -> bool:
	if email.length() < 6 or email.length() > 254:
		return false
	var re := RegEx.create_from_string(
		"^[A-Za-z0-9._%+\\-]+@[A-Za-z0-9\\-]+(\\.[A-Za-z0-9\\-]+)*\\.[A-Za-z]{2,}$")
	return re.search(email) != null
