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

class_name LoginScreen
extends Control
## Login / registration / forgot password / character selection / account
## settings (e-mail, new password, delete account). Replaces the HTML user,
## create-account, forgot-password, player, settings and delete-account windows
## and app/*.js validation of the JS client.

signal enter_world(info: Dictionary)

const KOMIKA := preload("res://assets/fonts/KOMIKAH.ttf")
const LOGO := preload("res://assets/img/common/landofmana.png")
## Narrowest the login / character panel is laid out at (before scaling).
const PANEL_WIDTH := 450.0
## Desktop: widest the panel appears on screen, in screen pixels -- the UI
## scale does not change it; on narrower screens it spans the full width.
## Mobile: the panel is laid out PANEL_MAX_WIDTH wide and scaled so it fills
## the full screen width.
const PANEL_MAX_WIDTH := 450.0
## Space kept free above + below the panel (screen pixels).
const PANEL_V_MARGIN := 16.0

const INFO_KEYS := {
	"timeout": "TIMEOUT_CONNECT",
	"invalidlogin": "LOGIN_INVALID",
	"userexists": "USERNAME_TAKEN",
	"playerexists": "PLAYERNAME_TAKEN",
	"invalidusername": "USERNAME_INVALID_CHARS",
	"invalidemail": "EMAIL_INVALID",
	"passwordfail": "PASSWORD_CHANGE_FAILED",
	"passwordreset": "PASSWORD_RESET_SENT",
	"resetwait": "PASSWORD_RESET_WAIT",
	"mailunavailable": "MAIL_UNAVAILABLE",
	"emailfail": "EMAIL_UPDATE_FAILED",
	"removed_user_ok": "USER_REMOVED",
	"removed_user_fail": "USER_REMOVE_FAILED",
	"invalidname": "PLAYERNAME_ALPHANUMERIC",
	"loggedin": "USER_ALREADY_LOGGEDIN",
	"ban": "USER_BANNED",
	"full": "SERVERS_FULL",
	"noserver": "NOSERVER",
	"passwordChanged": "PASSWORD_CHANGED",
	"guestlimit": "GUEST_LIMIT",
	"accountlimit": "ACCOUNT_LIMIT",
	"upgradefail": "GUEST_UPGRADE_FAILED",
	"servererror": "SERVER_ERROR",
}

## Play as guest: guest accounts are "guest" + 8 lowercase letters / digits
## (the user server checks the same shape) with a random password, both kept
## in the settings file's [guest] section -- all that gets the player back into
## the account until it's saved with "Save account".
const GUEST_NAME_CHARS := "abcdefghijklmnopqrstuvwxyz0123456789"
const GUEST_PW_CHARS := "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"

var uc: UserClient
var _user: LineEdit
var _pass: LineEdit
var _remember: CheckBox
var _login_btn: Button
var _register_btn: Button
## The login box has two views, like the web client's welcome window: the
## buttons (PLAY NOW, LOGIN, REGISTER) and, after LOGIN, the login form with
## BACK. _set_login_mode() switches them.
var _choice_box: VBoxContainer
var _form_box: VBoxContainer
var _login_open_btn: Button
var _guest_btn: Button
var _guest_pending := false   # a guest create / login request is waiting for its answer
var _guest_creating := false  # ... and it's creating a new guest account
## The create-account window is open as "Save account" for the logged-in guest
## account (_show_upgrade).
var _upgrading := false
var _reg_title: Label
var _account_btn: Button      # "Settings" (hidden for a guest account)
var _invite_btn: Button       # "Invite friends" (hidden for a guest account)
var _save_btn: Button         # "Save account" on the character list (guest accounts)
var _connect_btn: Button
var _server_row: HBoxContainer
## CrazyGames guest-only mode (Config.account_login_allowed() false): the guest
## account starts by itself once the user server is ready, and the last played
## character is entered by itself once per page load, so new players are in the
## game with no or one click (CrazyGames gameplay requirements).
static var _auto_played := false
## CrazyGames sign-in (guest-only mode): the signed-in CrazyGames user ({} for a
## guest), what's being waited for ("login": CU_LOGIN_CRAZYGAMES's answer,
## "link": link the device's guest account once logged in to it), and the
## "Log in with CrazyGames" button on the character list.
var _cg_user: Dictionary = {}
var _cg_phase := ""
var _cg_switch := false   # "Log in with CrazyGames" pressed: on "cglinkfail" switch to that user's account
var _cg_btn: Button
## The first character, made by itself in guest-only mode (named after the
## CrazyGames username, so friends recognise each other): tries so far.
var _auto_creating := false
var _auto_name_tries := 0
var _status: Label
var _update_btn: Button     # shown when the server runs a newer client version
## Login box (the welcome screen on a new device): the buttons PLAY NOW (guest),
## LOGIN and REGISTER, and the login form LOGIN opens (_set_login_mode).
var _login_box: VBoxContainer
## Continue box, shown first on a device that remembers a login or has a guest
## account (see _show_start): a greeting, Continue, and a link to the login box.
var _start_box: VBoxContainer
var _start_text: Label
var _continue_btn: Button
var _start_other: Button
## "login" / "guest" while the continue box is up, "" otherwise.
var _continue_mode := ""
## Ask for a remember-me token once logged in ("Remember me" ticked).
var _want_token := false
## Create-account window: opened by "Create account" on the login box, in its
## place (see _show_register / _try_register).
var _register_box: VBoxContainer
var _reg_user: LineEdit
var _reg_pass: LineEdit
var _reg_pass2: LineEdit
var _reg_email: LineEdit
## Optional invite code -- from an invite link (web build: ?invite=) or typed;
## kept in the settings file's [login] invite_code until it's used (_invite_code).
var _reg_invite: LineEdit
## "Have an invite code?" -- shown in the invite code row's place until pressed
## (_update_reg_invite_row).
var _reg_invite_link: Button
## The character list's World row, hidden when there's only one world.
var _world_row: HBoxContainer
## "I agree to the Terms of Service and Privacy Policy" on the create-account
## box: must be ticked to create (or save) an account. See _try_register.
var _reg_agree: CheckBox
var _reg_create_btn: Button
## Invite window, once logged in to a non-guest account: opened by "Invite
## friends" on the character list. Friend's e-mail (optional) and Send, then the
## invite link to copy (see _show_invite / _try_send_invite / _invite_answered).
var _invite_box: VBoxContainer
var _inv_text: Label
var _inv_email: LineEdit
var _inv_send_btn: Button
var _inv_link_row: HBoxContainer
var _inv_link: LineEdit
var _inv_more: Label
var _invite_pending := false
## Forgot-password window: opened by "Forgot password?" on the login box (see
## _show_forgot / _try_forgot). Username + e-mail; the user server e-mails a
## temporary password if they match an account.
var _forgot_box: VBoxContainer
## Account settings window, once logged in: opened by "Settings" on the
## character list. E-mail and new password (saved together by Save -- see
## _update_settings_save_btn / _try_save_settings), and Delete account.
var _settings_box: VBoxContainer
var _st_email: LineEdit
var _st_pass: LineEdit
var _st_pass2: LineEdit
var _st_save_btn: Button
## Answers still expected for the last Save (one per changed item), the
## messages from those that arrived, and the e-mail that Save sent.
var _st_pending := 0
var _st_msgs: Array[String] = []
var _st_sent_email := ""
## Delete-account window, from the settings window: current password + type YES.
var _delete_box: VBoxContainer
var _del_pass: LineEdit
var _del_confirm: LineEdit
var _del_btn: Button
var _fp_user: LineEdit
var _fp_email: LineEdit
var _fp_btn: Button
var _player_box: VBoxContainer
var _world_select: OptionButton
var _player_list: ItemList
var _new_name: LineEdit
var _play_btn: Button
var _create_btn: Button
## Lower-cased character names the server answered "playerexists" for (names
## are unique regardless of case). Create stays disabled while the name field
## holds one of them -- see _update_create_btn.
var _taken_names := {}
var _create_pending := false   # a create-character request is waiting for its answer
var _pending_name := ""        # the name sent with it
var _ready_for_login := false
var _panel: PanelContainer


func _ready() -> void:
	_add_gamepad_accept()
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var bg := ColorRect.new()
	bg.color = Color(0.06, 0.05, 0.1)
	bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(bg)
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(center)
	var panel := PanelContainer.new()
	panel.add_theme_stylebox_override("panel", Hud.panel_style(0.9))
	panel.custom_minimum_size = Vector2(PANEL_WIDTH, 0)
	center.add_child(panel)
	_panel = panel
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 8)
	panel.add_child(v)
	var logo := TextureRect.new()
	logo.texture = LOGO
	logo.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	logo.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	logo.custom_minimum_size = Vector2(400, 140)
	v.add_child(logo)
	_start_box = VBoxContainer.new()
	_start_box.add_theme_constant_override("separation", 10)
	v.add_child(_start_box)
	_login_box = VBoxContainer.new()
	_login_box.add_theme_constant_override("separation", 6)
	_login_box.visible = false
	v.add_child(_login_box)
	_register_box = VBoxContainer.new()
	_register_box.add_theme_constant_override("separation", 6)
	_register_box.visible = false
	v.add_child(_register_box)
	_forgot_box = VBoxContainer.new()
	_forgot_box.add_theme_constant_override("separation", 6)
	_forgot_box.visible = false
	v.add_child(_forgot_box)
	_settings_box = VBoxContainer.new()
	_settings_box.add_theme_constant_override("separation", 6)
	_settings_box.visible = false
	v.add_child(_settings_box)
	_delete_box = VBoxContainer.new()
	_delete_box.add_theme_constant_override("separation", 6)
	_delete_box.visible = false
	v.add_child(_delete_box)
	_invite_box = VBoxContainer.new()
	_invite_box.add_theme_constant_override("separation", 6)
	_invite_box.visible = false
	v.add_child(_invite_box)
	_player_box = VBoxContainer.new()
	_player_box.add_theme_constant_override("separation", 6)
	_player_box.visible = false
	v.add_child(_player_box)
	_status = Label.new()
	_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_status.custom_minimum_size = Vector2(400, 0)
	_status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_status.add_theme_color_override("font_color", Color(1, 0.85, 0.4))
	v.add_child(_status)
	_update_btn = Button.new()
	_update_btn.text = "Update"
	_update_btn.visible = false
	_update_btn.pressed.connect(func():
		if not Config.open_update_page():
			_status.text = "Could not open the update page.")
	v.add_child(_update_btn)
	_build_login()
	_build_start()
	_build_register()
	_build_forgot()
	_build_settings()
	_build_delete()
	_build_invite()
	_build_players()
	_read_invite_from_url()
	var version := Label.new()
	version.text = "Godot client %s  -  protocol v%d" % [ProjectSettings.get_setting("application/config/version", "0"), Config.get_version()]
	version.add_theme_font_size_override("font_size", 10)
	version.add_theme_color_override("font_color", Color(1, 1, 1, 0.4))
	version.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	v.add_child(version)
	# Footer (the web client's #intro_footer): copyright and the legal links.
	var footer := Config.legal_label("(c) 2026 [url=github][color=#ffe08a][u]Langerz82[/u][/color][/url]  |  [url=source][color=#ffe08a][u]Open source (GPLv3)[/u][/color][/url]  |  [url=terms][color=#ffe08a][u]Terms of Service[/u][/color][/url]  |  [url=privacy][color=#ffe08a][u]Privacy Policy[/u][/color][/url]", 400.0)
	footer.add_theme_font_size_override("normal_font_size", 12)
	v.add_child(footer)
	# Settings -> UI scale applies here too (same crisp-font setup as the HUD).
	UiStyle.set_hud_root(self)
	apply_ui_scale()
	get_viewport().size_changed.connect(apply_ui_scale)
	panel.minimum_size_changed.connect(apply_ui_scale, CONNECT_DEFERRED)
	CrazySDK.auth_changed.connect(_on_cg_auth_changed)
	connect_user_server()


## Desktop: the login / character panel spans the full screen width, up to
## PANEL_MAX_WIDTH screen pixels whatever the UI scale (centred). The screen
## is laid out at screen size / scale and drawn scaled (like the HUD); the scale is the biggest at
## which the panel's natural size (PANEL_WIDTH wide, or its content if wider)
## fits that width and, with PANEL_V_MARGIN, the screen height. When the
## height is what limits it (landscape phones) the panel is laid out wider so
## it still reaches that width.
##
## Mobile: as wide as the screen's width or height, whichever is smaller
## (the full width in portrait) -- the panel is laid out PANEL_MAX_WIDTH wide
## and scaled by that size / PANEL_MAX_WIDTH (or, if that would make it taller
## than the screen, scaled to fit the height and laid out wider so it still
## reaches that width).
func apply_ui_scale() -> void:
	var vp := get_viewport().get_visible_rect().size
	var s := UiStyle.ui_scale
	var mobile := UiStyle.is_mobile()
	var target_w := minf(vp.x, vp.y) if mobile else minf(vp.x, PANEL_MAX_WIDTH)
	if _panel:
		var need := _natural_panel_size(PANEL_MAX_WIDTH if mobile else PANEL_WIDTH)
		s = minf(target_w / need.x, maxf(vp.y - PANEL_V_MARGIN, 1.0) / need.y)
		s = clampf(s, UiStyle.UI_SCALE_MIN, UiStyle.UI_SCALE_MAX)
	set_anchors_and_offsets_preset(Control.PRESET_TOP_LEFT)
	position = Vector2.ZERO
	scale = Vector2(s, s)
	size = vp / s
	if _panel:
		_panel.custom_minimum_size.x = target_w / s


## The panel's size without the full-width stretch: its content plus the
## panel margins, at least min_width across.
func _natural_panel_size(min_width: float) -> Vector2:
	var inner := (_panel.get_child(0) as Control).get_combined_minimum_size()
	var sb := _panel.get_theme_stylebox("panel")
	var n := inner + (sb.get_minimum_size() if sb else Vector2.ZERO)
	n.x = maxf(n.x, min_width)
	return n


func _field(parent: Control, label: String, secret := false, label_width := 90.0) -> LineEdit:
	var h := HBoxContainer.new()
	var l := Label.new()
	l.text = label
	l.custom_minimum_size = Vector2(label_width, 0)
	h.add_child(l)
	var e := LineEdit.new()
	e.secret = secret
	if secret:
		e.secret_character = "*"
	e.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	h.add_child(e)
	parent.add_child(h)
	return e


func _build_login() -> void:
	# No server fields: the server's address comes from the config build files
	# (config_build.json / config_build_live.json, see Config). Only a
	# Reconnect button, shown after a connection error (_on_error).
	var server_row := HBoxContainer.new()
	server_row.alignment = BoxContainer.ALIGNMENT_CENTER
	server_row.visible = false
	_connect_btn = Button.new()
	_connect_btn.text = "Reconnect"
	_connect_btn.pressed.connect(connect_user_server)
	server_row.add_child(_connect_btn)
	_server_row = server_row
	# The buttons view: PLAY NOW (guest play, no sign-up), LOGIN, REGISTER.
	_choice_box = VBoxContainer.new()
	_choice_box.add_theme_constant_override("separation", 10)
	_login_box.add_child(_choice_box)
	_guest_btn = Button.new()
	_guest_btn.custom_minimum_size = Vector2(280, 56)
	_guest_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_guest_btn.add_theme_font_size_override("font_size", 22)
	_style_play_button(_guest_btn)
	_guest_btn.pressed.connect(_try_guest)
	_choice_box.add_child(_guest_btn)
	var hint := Label.new()
	hint.text = "No sign-up needed"
	hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hint.modulate = Color(1, 1, 1, 0.8)
	_choice_box.add_child(hint)
	_login_open_btn = Button.new()
	_login_open_btn.text = "Login"
	_login_open_btn.custom_minimum_size = Vector2(240, 44)
	_login_open_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_login_open_btn.pressed.connect(func(): _set_login_mode(true))
	_choice_box.add_child(_login_open_btn)
	_register_btn = Button.new()
	_register_btn.text = "Register"
	_register_btn.custom_minimum_size = Vector2(240, 44)
	_register_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_register_btn.pressed.connect(_show_register)
	_choice_box.add_child(_register_btn)

	# The form view (after LOGIN): username, password, Remember me, Log in,
	# Forgot password?, Back.
	_form_box = VBoxContainer.new()
	_form_box.add_theme_constant_override("separation", 6)
	_form_box.visible = false
	_login_box.add_child(_form_box)
	_user = _field(_form_box, "Username")
	Types.filter_name_input(_user)
	_user.placeholder_text = "Username"
	_pass = _field(_form_box, "Password", true)
	_pass.placeholder_text = "Password"
	_user.text = str(Config.get_setting("login", "username", ""))
	_user.text_submitted.connect(func(_t): _try_login())
	_pass.text_submitted.connect(func(_t): _try_login())
	_remember = CheckBox.new()
	_remember.text = "Remember me"
	# Unticked unless the player chose "Remember me" before (a token is saved).
	_remember.button_pressed = _saved_token() != ""
	_remember.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_form_box.add_child(_remember)
	_login_btn = Button.new()
	_login_btn.text = "Log in"
	_login_btn.custom_minimum_size = Vector2(240, 40)
	_login_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_login_btn.pressed.connect(func(): _try_login())
	_form_box.add_child(_login_btn)
	var forgot := Button.new()
	forgot.text = "Forgot password?"
	forgot.flat = true
	forgot.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	forgot.pressed.connect(_show_forgot)
	_form_box.add_child(forgot)
	var back := Button.new()
	back.text = "Back"
	back.custom_minimum_size = Vector2(140, 36)
	back.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	back.pressed.connect(func(): _set_login_mode(false))
	_form_box.add_child(back)

	# The Reconnect row last, under the buttons / form (PLAY NOW comes first).
	_login_box.add_child(server_row)

	_update_guest_btn()
	_set_login_enabled(false)
	if not Config.account_login_allowed():
		# Guest only: no own username / password login (CrazyGames account rules)
		# -- PLAY NOW alone.
		_login_open_btn.visible = false
		_register_btn.visible = false


## PLAY NOW stands out: green, like the web client's (menu.css #user_guest).
func _style_play_button(b: Button) -> void:
	var green := Color("#3cb043")
	for state in ["normal", "hover", "pressed", "focus", "disabled"]:
		var sb := StyleBoxFlat.new()
		sb.bg_color = green
		if state == "hover":
			sb.bg_color = green.lightened(0.12)
		elif state == "pressed":
			sb.bg_color = green.darkened(0.15)
		elif state == "disabled":
			sb.bg_color = Color(green, 0.5)
		elif state == "focus":
			sb.draw_center = false
			sb.border_color = Color(1, 1, 1, 0.9)
		sb.set_border_width_all(2)
		if state != "focus":
			sb.border_color = Color(0.2, 0.2, 0.2)
		sb.set_corner_radius_all(12)
		b.add_theme_stylebox_override(state, sb)
	b.add_theme_color_override("font_color", Color.WHITE)
	b.add_theme_color_override("font_hover_color", Color.WHITE)
	b.add_theme_color_override("font_pressed_color", Color.WHITE)


## The login box's two views: the buttons (false) or the login form (true).
func _set_login_mode(form: bool) -> void:
	if form and not Config.account_login_allowed():
		form = false
	_choice_box.visible = not form
	_form_box.visible = form
	if not is_inside_tree() or not _login_box.visible:
		return
	if form:
		(_pass if _user.text.strip_edges() != "" else _user).grab_focus()
	else:
		_focus_play()


## Focuses the welcome window's main button -- Play now, or Continue for a
## returning player -- so Enter / gamepad A plays straight away. The buttons are
## disabled until the user server answers, so this runs again at that point.
func _focus_play() -> void:
	if _start_box.visible:
		if not _continue_btn.disabled:
			_continue_btn.grab_focus()
	elif _login_box.visible and _choice_box.visible and not _guest_btn.disabled:
		_guest_btn.grab_focus()


## Godot's ui_accept (press the focused button) is only Enter and Space: add the
## gamepad's A. In game, Gamepad takes it out again and handles A itself.
func _add_gamepad_accept() -> void:
	var a := InputEventJoypadButton.new()
	a.device = -1   # any gamepad
	a.button_index = JOY_BUTTON_A
	if not InputMap.action_has_event("ui_accept", a):
		InputMap.action_add_event("ui_accept", a)


## The continue box: shown first on a device that remembers a login ("login":
## Continue logs in with its remember-me token) or has a guest account
## ("guest": Continue plays it). Its link opens the login box. See _show_start.
func _build_start() -> void:
	var title := Label.new()
	title.text = "Welcome"
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.add_theme_font_size_override("font_size", 20)
	_start_box.add_child(title)
	_start_text = Label.new()
	_start_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_start_text.custom_minimum_size = Vector2(400, 0)
	_start_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_start_box.add_child(_start_text)
	_continue_btn = Button.new()
	_continue_btn.text = "Continue"
	_continue_btn.custom_minimum_size = Vector2(240, 44)
	_continue_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_continue_btn.pressed.connect(_try_continue)
	_start_box.add_child(_continue_btn)
	_start_other = Button.new()
	_start_other.flat = true
	_start_other.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_start_other.pressed.connect(_leave_continue)
	_start_box.add_child(_start_other)
	_set_login_enabled(_ready_for_login)


func _build_register() -> void:
	var title := Label.new()
	title.text = "Create account"
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.add_theme_font_size_override("font_size", 20)
	_register_box.add_child(title)
	_reg_title = title
	_reg_user = _field(_register_box, "Username")
	Types.filter_name_input(_reg_user)
	_reg_user.max_length = 16
	_reg_pass = _field(_register_box, "Password", true)
	_reg_pass.max_length = 32
	_reg_pass2 = _field(_register_box, "Confirm", true)
	_reg_pass2.max_length = 32
	_reg_email = _field(_register_box, "E-mail")
	_reg_email.max_length = 254
	_reg_email.placeholder_text = "optional - for password reset"
	_reg_email.virtual_keyboard_type = LineEdit.KEYBOARD_TYPE_EMAIL_ADDRESS
	_reg_invite = _field(_register_box, "Invite code")
	_reg_invite.max_length = 20
	_reg_invite.placeholder_text = "optional"
	_reg_invite_link = Button.new()
	_reg_invite_link.text = "Have an invite code?"
	_reg_invite_link.flat = true
	_reg_invite_link.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_reg_invite_link.pressed.connect(func(): _update_reg_invite_row(true))
	_register_box.add_child(_reg_invite_link)
	for e: LineEdit in [_reg_user, _reg_pass, _reg_pass2, _reg_email, _reg_invite]:
		e.text_submitted.connect(func(_t): _try_register())
	var buttons := HBoxContainer.new()
	buttons.alignment = BoxContainer.ALIGNMENT_CENTER
	buttons.add_theme_constant_override("separation", 12)
	var back := Button.new()
	back.text = "Back"
	back.custom_minimum_size = Vector2(140, 34)
	back.pressed.connect(_show_login)
	buttons.add_child(back)
	_reg_create_btn = Button.new()
	_reg_create_btn.text = "Create"
	_reg_create_btn.custom_minimum_size = Vector2(140, 34)
	_reg_create_btn.pressed.connect(_try_register)
	buttons.add_child(_reg_create_btn)
	# Agreement checkbox (the web client's #register_agree), above the buttons:
	# the links open the Terms of Service / Privacy Policy pages (Config).
	var agree_row := HBoxContainer.new()
	agree_row.alignment = BoxContainer.ALIGNMENT_CENTER
	agree_row.add_theme_constant_override("separation", 4)
	agree_row.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_reg_agree = CheckBox.new()
	_reg_agree.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	_reg_agree.tooltip_text = "Agree to the Terms of Service and Privacy Policy"
	# The default unticked box is barely visible on the dark panel: a clear outline.
	_reg_agree.add_theme_icon_override("unchecked", _box_icon(false))
	_reg_agree.add_theme_icon_override("checked", _box_icon(true))
	_reg_agree.toggled.connect(func(_on): _update_reg_create_btn())
	agree_row.add_child(_reg_agree)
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
	_register_box.add_child(agree_row)
	_register_box.add_child(buttons)
	_update_reg_create_btn()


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


## Set by the agreement label's link clicks so the same click doesn't also tick
## the box (see _build_register).
var _agree_link_clicked := false


func _toggle_agree_unless_link(_label: RichTextLabel) -> void:
	if _agree_link_clicked:
		_agree_link_clicked = false
		return
	_reg_agree.button_pressed = not _reg_agree.button_pressed


func _build_forgot() -> void:
	var title := Label.new()
	title.text = "Forgot password"
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.add_theme_font_size_override("font_size", 20)
	_forgot_box.add_child(title)
	_fp_user = _field(_forgot_box, "Username")
	Types.filter_name_input(_fp_user)
	_fp_user.max_length = 16
	_fp_email = _field(_forgot_box, "E-mail")
	_fp_email.max_length = 254
	_fp_email.virtual_keyboard_type = LineEdit.KEYBOARD_TYPE_EMAIL_ADDRESS
	for e: LineEdit in [_fp_user, _fp_email]:
		e.text_submitted.connect(func(_t): _try_forgot())
	var buttons := HBoxContainer.new()
	buttons.alignment = BoxContainer.ALIGNMENT_CENTER
	buttons.add_theme_constant_override("separation", 12)
	var back := Button.new()
	back.text = "Back"
	back.custom_minimum_size = Vector2(140, 34)
	back.pressed.connect(_show_login)
	buttons.add_child(back)
	_fp_btn = Button.new()
	_fp_btn.text = "Send"
	_fp_btn.custom_minimum_size = Vector2(140, 34)
	_fp_btn.pressed.connect(_try_forgot)
	buttons.add_child(_fp_btn)
	_forgot_box.add_child(buttons)


func _title(parent: Control, text: String) -> void:
	var title := Label.new()
	title.text = text
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.add_theme_font_size_override("font_size", 20)
	parent.add_child(title)


func _button_row(parent: Control, buttons: Array) -> void:
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 12)
	for b: Button in buttons:
		b.custom_minimum_size = Vector2(140, 34)
		row.add_child(b)
	parent.add_child(row)


func _make_button(text: String, on_pressed: Callable) -> Button:
	var b := Button.new()
	b.text = text
	b.pressed.connect(on_pressed)
	return b


func _build_settings() -> void:
	_title(_settings_box, "Account settings")
	_st_email = _field(_settings_box, "E-mail")
	_st_email.max_length = 254
	_st_email.placeholder_text = "none"
	_st_email.virtual_keyboard_type = LineEdit.KEYBOARD_TYPE_EMAIL_ADDRESS
	_st_pass = _field(_settings_box, "New password", true, 150.0)
	_st_pass.max_length = 32
	_st_pass.placeholder_text = "unchanged"
	_st_pass2 = _field(_settings_box, "Confirm password", true, 150.0)
	_st_pass2.max_length = 32
	_st_pass2.placeholder_text = "unchanged"
	# Save is only enabled once there's a valid change (_update_settings_save_btn).
	for e: LineEdit in [_st_email, _st_pass, _st_pass2]:
		e.text_submitted.connect(func(_t): _try_save_settings())
		e.text_changed.connect(func(_t): _update_settings_save_btn(_ready_for_login, true))
	_st_save_btn = _make_button("Save", _try_save_settings)
	_st_save_btn.custom_minimum_size = Vector2(140, 34)
	_st_save_btn.size_flags_horizontal = Control.SIZE_SHRINK_END
	_settings_box.add_child(_st_save_btn)
	_settings_box.add_child(HSeparator.new())
	_button_row(_settings_box, [_make_button("Delete account", _show_delete)])
	_settings_box.add_child(HSeparator.new())
	_button_row(_settings_box, [_make_button("Back", _show_players)])


func _build_delete() -> void:
	_title(_delete_box, "Delete account")
	var warn := Label.new()
	warn.text = "This permanently deletes your account and all its characters."
	warn.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	warn.custom_minimum_size = Vector2(400, 0)
	warn.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_delete_box.add_child(warn)
	_del_pass = _field(_delete_box, "Password", true, 120.0)
	_del_pass.max_length = 32
	_del_confirm = _field(_delete_box, "Type YES", false, 120.0)
	_del_confirm.max_length = 3
	_del_confirm.text_submitted.connect(func(_t): _try_delete())
	_del_btn = _make_button("Delete", _try_delete)
	_button_row(_delete_box, [_make_button("Back", _show_settings), _del_btn])


func _build_invite() -> void:
	_title(_invite_box, "Invite friends")
	_inv_text = Label.new()
	_inv_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_inv_text.custom_minimum_size = Vector2(400, 0)
	_inv_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_invite_box.add_child(_inv_text)
	_inv_email = _field(_invite_box, "Friend's e-mail", false, 130.0)
	_inv_email.max_length = 254
	_inv_email.placeholder_text = "optional"
	_inv_email.virtual_keyboard_type = LineEdit.KEYBOARD_TYPE_EMAIL_ADDRESS
	_inv_email.text_submitted.connect(func(_t): _try_send_invite())
	_inv_send_btn = _make_button("Send", _try_send_invite)
	_inv_send_btn.custom_minimum_size = Vector2(140, 34)
	_inv_send_btn.size_flags_horizontal = Control.SIZE_SHRINK_END
	_invite_box.add_child(_inv_send_btn)
	# The invite link, once made: read-only, selected on click, plus Copy.
	_inv_link_row = HBoxContainer.new()
	_inv_link_row.add_theme_constant_override("separation", 6)
	_inv_link_row.visible = false
	_inv_link = LineEdit.new()
	_inv_link.editable = false
	_inv_link.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_inv_link.focus_entered.connect(func(): _inv_link.select_all())
	_inv_link_row.add_child(_inv_link)
	var copy := _make_button("Copy", func():
		DisplayServer.clipboard_set(_inv_link.text)
		_inv_more.text = GameData.tr_lang("INVITE_COPIED"))
	copy.custom_minimum_size = Vector2(80, 34)
	_inv_link_row.add_child(copy)
	_invite_box.add_child(_inv_link_row)
	_inv_more = Label.new()
	_inv_more.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_inv_more.custom_minimum_size = Vector2(400, 0)
	_inv_more.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_invite_box.add_child(_inv_more)
	_invite_box.add_child(HSeparator.new())
	_button_row(_invite_box, [_make_button("Back", _show_players)])


func _build_players() -> void:
	var wl := HBoxContainer.new()
	_world_row = wl
	var l := Label.new()
	l.text = "World"
	l.custom_minimum_size = Vector2(90, 0)
	wl.add_child(l)
	_world_select = OptionButton.new()
	_world_select.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	wl.add_child(_world_select)
	_player_box.add_child(wl)
	var pl := Label.new()
	pl.text = "Characters"
	_player_box.add_child(pl)
	_player_list = ItemList.new()
	_player_list.custom_minimum_size = Vector2(400, 120)
	_player_list.item_activated.connect(func(_i): _play())
	_player_box.add_child(_player_list)
	_play_btn = Button.new()
	_play_btn.text = "Play"
	_play_btn.custom_minimum_size = Vector2(160, 34)
	_play_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_play_btn.pressed.connect(_play)
	_player_box.add_child(_play_btn)
	_player_box.add_child(HSeparator.new())
	_new_name = _field(_player_box, "New character")
	Types.filter_name_input(_new_name)
	_new_name.max_length = 16
	_new_name.text_submitted.connect(func(_t): _create())
	_new_name.text_changed.connect(func(_t): _update_create_btn())
	_create_btn = Button.new()
	_create_btn.text = "Create character"
	_create_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_create_btn.pressed.connect(_create)
	_player_box.add_child(_create_btn)
	_update_create_btn()
	_player_box.add_child(HSeparator.new())
	_save_btn = Button.new()
	_save_btn.text = "Save account"
	_save_btn.custom_minimum_size = Vector2(200, 34)
	_save_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_save_btn.visible = false
	_save_btn.pressed.connect(_show_upgrade)
	_player_box.add_child(_save_btn)
	# CrazyGames guests: optional, never the main button (CrazyGames account rules).
	_cg_btn = Button.new()
	_cg_btn.text = "Log in with CrazyGames"
	_cg_btn.flat = true
	_cg_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_cg_btn.visible = false
	_cg_btn.pressed.connect(_cg_log_in)
	_player_box.add_child(_cg_btn)
	# Account buttons, side by side (non-guest accounts; guests get Save account).
	var account_row := HBoxContainer.new()
	account_row.alignment = BoxContainer.ALIGNMENT_CENTER
	account_row.add_theme_constant_override("separation", 12)
	var settings := Button.new()
	settings.text = "Settings"
	settings.custom_minimum_size = Vector2(140, 34)
	settings.pressed.connect(_show_settings)
	account_row.add_child(settings)
	_account_btn = settings
	var invite := Button.new()
	invite.text = "Invite friends"
	invite.custom_minimum_size = Vector2(140, 34)
	invite.pressed.connect(_show_invite)
	account_row.add_child(invite)
	_invite_btn = invite
	_player_box.add_child(account_row)


# ------------------------------------------------------------- user server

func connect_user_server() -> void:
	if uc:
		uc.close()
		uc.queue_free()
	_ready_for_login = false
	# A new connection is not logged in to anything yet.
	_guest_pending = false
	if _upgrading:
		_upgrading = false
		_reg_title.text = "Create account"
		_reg_create_btn.text = "Create"
	_set_login_enabled(false)
	_start_box.visible = false
	_login_box.visible = false
	_register_box.visible = false
	_forgot_box.visible = false
	_settings_box.visible = false
	_delete_box.visible = false
	_invite_box.visible = false
	_invite_pending = false
	_player_box.visible = false
	_server_row.visible = false   # back after an error, as a Reconnect button
	_show_start()
	uc = UserClient.new()
	uc.name = "UserClient"
	add_child(uc)
	Game.user_client = uc
	uc.status.connect(func(t): _status.text = t)
	uc.error.connect(_on_error)
	_update_btn.visible = false
	uc.update_required.connect(func(): _update_btn.visible = Config.get_update_page() != "")
	uc.info.connect(_on_info)
	uc.notice.connect(_show_notice)
	uc.ready_for_login.connect(func():
		_ready_for_login = true
		_set_login_enabled(true)
		CrazySDK.loading_stop()
		if not Config.account_login_allowed():
			_auto_start.call_deferred()
		# Only a button is focused, never a text box (no on-screen keyboard
		# popping up).
		_focus_play()
		_status.text = "Connected to %s:%d" % [Config.get_host(), Config.get_port()])
	uc.worlds_received.connect(_on_worlds)
	uc.players_received.connect(_on_players)
	uc.world_ready.connect(func(info):
		_status.text = "Entering the world..."
		enter_world.emit(info))
	uc.connect_to_server()


## Last _set_login_enabled value: Create also needs the agreement box ticked.
var _login_enabled := false


## Create / Save stays disabled until the Terms of Service / Privacy Policy box
## is ticked (and while a request is in flight / not connected).
func _update_reg_create_btn() -> void:
	if _reg_create_btn == null or _reg_agree == null:  # not built yet
		return
	_reg_create_btn.disabled = not _login_enabled or not _reg_agree.button_pressed


func _set_login_enabled(on: bool) -> void:
	_login_btn.disabled = not on
	if _login_open_btn:
		_login_open_btn.disabled = not on
	if _register_btn:
		_register_btn.disabled = not on
	if _guest_btn:
		_guest_btn.disabled = not on
	if _continue_btn:  # null while _build_login runs (the continue box is built after it)
		_continue_btn.disabled = not on
	_login_enabled = on
	_update_reg_create_btn()
	if _fp_btn:
		_fp_btn.disabled = not on
	if _st_save_btn:
		_update_settings_save_btn(on)
	if _del_btn:
		_del_btn.disabled = not on
	if _inv_send_btn:
		_inv_send_btn.disabled = not on or _invite_pending


func _try_login() -> void:
	if not _ready_for_login:
		return
	var name_t := _user.text.strip_edges()
	var pw := _pass.text
	if name_t.length() < 2 or name_t.length() > 16:
		_status.text = "Username must be 2-16 characters."
		return
	if pw.length() < 1:
		_status.text = "Please enter a password."
		return
	_apply_remember(name_t)
	_set_login_enabled(false)
	_status.text = "Logging in..."
	uc.send_login_user(name_t, pw)


# ------------------------------------------------------------- guest play

## Guest-play messages from lang.json, with the English text as a fallback for a
## device whose cached shared data predates these keys.
const GUEST_MSG_FALLBACK := {
	"GUEST_NOTICE": "Playing as a guest. Save account to keep your characters.",
	"GUEST_UPGRADE_INFO": "Choose a username and password to keep your characters.",
	"GUEST_UPGRADED": "Account saved! Log in as {0} from now on.",
	"GUEST_NAME_RESERVED": "Names like guest1234abcd are kept for guest accounts. Please choose another.",
	"GUEST_NOT_FOUND": "Your guest account could not be found. Press Play now to start a new one.",
}


func _guest_msg(key: String, args = null) -> String:
	var msg := GameData.tr_lang(key, args)
	if msg == key:
		msg = Types.format(GUEST_MSG_FALLBACK.get(key, key), args) if args != null else GUEST_MSG_FALLBACK.get(key, key)
	return msg


## CrazyGames Data module key for the guest account ({name, pw} as JSON).
const CRAZY_GUEST_KEY := "lom_guest"


## On CrazyGames the guest account is also kept in the SDK's Data module, which
## follows the player's CrazyGames login across devices; it wins over the copy in
## the settings file, and a guest made before the SDK was ready is copied there.
func _guest_creds() -> Dictionary:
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
func _set_guest_creds(creds: Dictionary) -> void:
	Config.set_setting("guest", "username", creds.get("name", ""))
	Config.set_setting("guest", "password", creds.get("pw", ""))
	CrazySDK.data_set(CRAZY_GUEST_KEY, JSON.stringify({"name": creds.name, "pw": creds.pw}) if creds.has("name") else "")
	_update_guest_btn()


func _update_guest_btn() -> void:
	if not Config.account_login_allowed():
		_guest_btn.text = "Play"
		return
	_guest_btn.text = "Play now" if _guest_creds().is_empty() else "Continue guest"


static func _random_chars(chars: String, count: int) -> String:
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
func _try_guest() -> void:
	if not _ready_for_login or _guest_pending:
		return
	var creds := _guest_creds()
	_guest_creating = creds.is_empty()
	if _guest_creating:
		creds = {
			"name": "guest" + _random_chars(GUEST_NAME_CHARS, 8),
			"pw": _random_chars(GUEST_PW_CHARS, 24),
		}
		_set_guest_creds(creds)
	_guest_pending = true
	_set_login_enabled(false)
	_status.text = "Starting..."
	if _guest_creating:
		uc.send_create_guest(creds.name, creds.pw)
	else:
		uc.send_login_user(creds.name, creds.pw)


## Character list -> "Save account" (guest accounts): the create-account
## window, relabelled, to choose a username and password for the account.
func _show_upgrade() -> void:
	_upgrading = true
	_reg_title.text = "Save account"
	_reg_create_btn.text = "Save"
	_reg_user.text = ""
	_reg_pass.text = ""
	_reg_pass2.text = ""
	_reg_email.text = ""
	_reg_invite.text = _invite_code()
	_reg_agree.button_pressed = false
	_update_reg_invite_row()
	_player_box.visible = false
	_register_box.visible = true
	_status.text = _guest_msg("GUEST_UPGRADE_INFO")


## Back to the character list from "Save account" (saved or not).
func _end_upgrade() -> void:
	_upgrading = false
	_reg_title.text = "Create account"
	_reg_create_btn.text = "Create"
	_reg_pass.text = ""
	_reg_pass2.text = ""
	_register_box.visible = false
	_player_box.visible = true
	_update_account_btn()
	_status.text = _guest_msg("GUEST_NOTICE") if uc and uc.is_guest else ""


## A guest account gets "Save account" instead of "Settings" and "Invite friends".
func _update_account_btn() -> void:
	var guest: bool = uc != null and uc.is_guest
	var accounts := Config.account_login_allowed()
	_account_btn.visible = not guest and accounts
	# Save account first (user server "inviteguest"). Not on CrazyGames: invite
	# links there go through the SDK (game.inviteLink), not landofmana.com.
	_invite_btn.visible = not guest and not CrazySDK.is_build()
	_save_btn.visible = guest and accounts
	_cg_btn.visible = not accounts and CrazySDK.user_account_available and _cg_user.is_empty()


## Opens the create-account window in place of the login box, carrying over
## the username typed there.
func _show_register() -> void:
	_reg_user.text = _user.text.strip_edges()
	_reg_pass.text = ""
	_reg_pass2.text = ""
	_reg_invite.text = _invite_code()
	_reg_agree.button_pressed = false
	_update_reg_invite_row()
	_start_box.visible = false
	_login_box.visible = false
	_register_box.visible = true
	_status.text = "Choose a username and password.\n" + _msg("REGISTER_EMAIL_HINT",
		"E-mail is optional. It is only used to reset your password.")


## Create-account box: the invite code row only when there's a code (from an
## invite link, or opened with "Have an invite code?"); otherwise just that link.
func _update_reg_invite_row(open := false) -> void:
	var row_visible := open or _reg_invite.text.strip_edges() != ""
	(_reg_invite.get_parent() as Control).visible = row_visible
	_reg_invite_link.visible = not row_visible
	if open:
		_reg_invite.grab_focus()


## Text from lang.json, with English as a fallback for a device whose cached
## shared data predates the key.
func _msg(key: String, fallback: String, args = null) -> String:
	var msg := GameData.tr_lang(key, args)
	if msg == key:
		return Types.format(fallback, args) if args != null else fallback
	return msg


func _saved_token() -> String:
	return str(Config.get_setting("login", "token", ""))


## The first box: the continue box for a remembered login (username + remember-me
## token) or, failing that, a guest account on this device; otherwise the login box.
func _show_start() -> void:
	_reg_pass.text = ""
	_reg_pass2.text = ""
	_register_box.visible = false
	_forgot_box.visible = false
	var saved_name := str(Config.get_setting("login", "username", ""))
	if saved_name != "" and _saved_token() != "":
		_continue_mode = "login"
		_start_text.text = _msg("START_WELCOME_BACK", "Welcome back, {0}!", [saved_name])
		_start_other.text = _msg("START_NOT_YOU", "Not you?")
	elif not _guest_creds().is_empty():
		_continue_mode = "guest"
		_start_text.text = _msg("START_GUEST_BACK", "Welcome back! Your guest game is saved on this device.")
		_start_other.text = _msg("START_SIGN_IN_OTHER", "Sign in or create an account")
	else:
		_show_sign_in()
		return
	_start_other.visible = Config.account_login_allowed()
	_login_box.visible = false
	_start_box.visible = true
	_status.text = ""
	_focus_play()


## The login box: from the continue box's link, Back on the create-account and
## forgot-password boxes, or first on a new device.
func _show_sign_in() -> void:
	_continue_mode = ""
	_start_box.visible = false
	_register_box.visible = false
	_forgot_box.visible = false
	_login_box.visible = true
	_status.text = ""
	_set_login_mode(false)


## Continue: log in with the remember-me token, or play the guest account.
func _try_continue() -> void:
	if not _ready_for_login or _continue_mode == "":
		return
	if _continue_mode == "guest":
		_try_guest()
		return
	_want_token = false  # the token Continue uses stays valid
	_set_login_enabled(false)
	_status.text = "Logging in..."
	uc.send_login_token(str(Config.get_setting("login", "username", "")), _saved_token())


## "Not you?" forgets the remembered login on this device; "Sign in or create an
## account" (guest) just opens the login box, where Play guest still continues it.
func _leave_continue() -> void:
	if _continue_mode == "login":
		Config.set_setting("login", "token", "")
		Config.set_setting("login", "username", "")
		_user.text = ""
		_pass.text = ""
	_show_sign_in()


## "Remember me" on the login box (unticked unless the player ticks it): keep the
## username and ask for a remember-me token once logged in (_on_players);
## unticked forgets both.
func _apply_remember(name_t: String) -> void:
	var on := _remember.button_pressed
	Config.set_setting("login", "username", name_t if on else "")
	if not on:
		Config.set_setting("login", "token", "")
	_want_token = on


func _show_login() -> void:
	if _upgrading:
		_end_upgrade()
		return
	if _register_box.visible:
		# Opened from the login box's Create account.
		if _reg_user.text.strip_edges() != "":
			_user.text = _reg_user.text.strip_edges()
		_show_sign_in()
		return
	if _register_box.visible and _reg_user.text.strip_edges() != "":
		_user.text = _reg_user.text.strip_edges()
	if _forgot_box.visible and _fp_user.text.strip_edges() != "":
		_user.text = _fp_user.text.strip_edges()
	_reg_pass.text = ""
	_reg_pass2.text = ""
	_register_box.visible = false
	_forgot_box.visible = false
	_login_box.visible = true
	_status.text = ""
	_set_login_mode(true)   # back from Forgot password: the login form


## Opens the forgot-password window in place of the login box, carrying over
## the username typed there.
func _show_forgot() -> void:
	_fp_user.text = _user.text.strip_edges()
	_login_box.visible = false
	_forgot_box.visible = true
	_status.text = "Enter your username and the e-mail saved on your account."


func _try_forgot() -> void:
	if not _ready_for_login:
		return
	var name_t := _fp_user.text.strip_edges()
	var email := _fp_email.text.strip_edges()
	if name_t.length() < 2 or name_t.length() > 16:
		_status.text = GameData.tr_lang("USERNAME_LENGTH")
		return
	if not Types.valid_name(name_t):
		_status.text = GameData.tr_lang("USERNAME_ALPHANUMERIC")
		return
	if not _valid_email(email):
		_status.text = GameData.tr_lang("EMAIL_REQUIRED")
		return
	_set_login_enabled(false)
	_status.text = "Sending..."
	uc.send_forgot_password(name_t, email)


## Opens the account settings window (logged in) -- from the character list,
## or back from the delete-account window.
func _show_settings() -> void:
	_clear_password_fields()
	_del_pass.text = ""
	_del_confirm.text = ""
	if _player_box.visible:
		_st_email.text = uc.email if uc else ""
		_st_pending = 0
		_st_msgs.clear()
	_update_settings_save_btn()
	_player_box.visible = false
	_delete_box.visible = false
	_settings_box.visible = true
	_status.text = "Account: %s" % Game.username


## Back to the character list from the settings or invite window.
func _show_players() -> void:
	_clear_password_fields()
	_settings_box.visible = false
	_invite_box.visible = false
	_player_box.visible = true
	_status.text = ""


## Invite code kept on this device (from an invite link, or "" if none).
func _invite_code() -> String:
	return str(Config.get_setting("login", "invite_code", ""))


## Web build opened from an invite link (?invite=CODE): keep the code so it's
## still there for Create account -- or Save account after playing as a guest.
func _read_invite_from_url() -> void:
	if not OS.has_feature("web"):
		return
	var raw = JavaScriptBridge.eval(
		"(new URLSearchParams(window.location.search)).get('invite') || ''", true)
	var code := _clean_invite_code(str(raw) if raw != null else "")
	if code != "":
		Config.set_setting("login", "invite_code", code)


## Letters and digits only, upper case (the user server checks the rest).
static func _clean_invite_code(raw: String) -> String:
	var out := ""
	for ch in raw.to_upper():
		if (ch >= "A" and ch <= "Z") or (ch >= "0" and ch <= "9"):
			out += ch
	return out.substr(0, 20)


## Character list -> "Invite friends" (non-guest accounts).
func _show_invite() -> void:
	if uc == null or uc.is_guest:
		return
	_inv_text.text = GameData.tr_lang("INVITE_INFO", [str(uc.invite_reward_gems)])
	_inv_email.text = ""
	_inv_link.text = ""
	_inv_link_row.visible = false
	_inv_more.text = ""
	_inv_send_btn.disabled = _invite_pending or not _ready_for_login
	_player_box.visible = false
	_invite_box.visible = true
	_status.text = ""


func _try_send_invite() -> void:
	if not _ready_for_login or _invite_pending or uc == null or uc.is_guest:
		return
	var email := _inv_email.text.strip_edges()
	if email != "" and not _valid_email(email):
		_status.text = GameData.tr_lang("EMAIL_INVALID")
		return
	_invite_pending = true
	_inv_send_btn.disabled = true
	_status.text = "Sending..."
	uc.send_invite(email)


## The user server's answer to Send (see UserClient.send_invite).
func _invite_answered(code: String) -> void:
	_invite_pending = false
	_inv_send_btn.disabled = not _ready_for_login
	_status.text = ""
	if code == "invitesent":
		var r: Dictionary = uc.invite_result
		var key := "INVITE_SENT_LINK"
		if _inv_email.text.strip_edges() != "":
			key = "INVITE_SENT_MAIL" if r.get("mailed", false) else "INVITE_MAIL_FAILED"
		_status.text = GameData.tr_lang(key)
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
			_status.text = GameData.tr_lang("INVITE_LIMIT", [str(uc.invite_result.get("minutes", 60))])
		"inviteself":
			_status.text = GameData.tr_lang("INVITE_SELF")
		"invalidemail":
			_status.text = GameData.tr_lang("EMAIL_INVALID")
		"inviteguest":
			_status.text = GameData.tr_lang("INVITE_GUEST")
		_:
			_status.text = GameData.tr_lang("INVITE_FAILED")


## Opens the delete-account window from the settings window.
func _show_delete() -> void:
	_del_pass.text = ""
	_del_confirm.text = ""
	_settings_box.visible = false
	_delete_box.visible = true
	_status.text = "Enter your password and type YES to delete your account."


## Settings window: Save is enabled when connected, no earlier Save is still
## waiting for its answers, and there's something valid to save -- the e-mail
## differs from the saved one (uc.email) and/or a new password has been typed
## in both fields that's valid and matches (_settings_password_problem). A
## half-entered or invalid new password keeps it disabled even if the e-mail
## changed. `edited` (a field was just changed): clears the last Save's
## messages and, once the confirm field has been typed in, shows why the new
## password can't be saved yet.
func _update_settings_save_btn(on := _ready_for_login, edited := false) -> void:
	var saved := uc.email if uc else ""
	var email_changed := _st_email.text.strip_edges() != saved
	var pw_entered := _st_pass.text != "" or _st_pass2.text != ""
	var problem := _settings_password_problem(_st_pass.text, _st_pass2.text) if pw_entered else ""
	_st_save_btn.disabled = not on or _st_pending > 0 \
		or not (email_changed or pw_entered) or problem != ""
	if edited:
		_st_msgs.clear()
		_status.text = GameData.tr_lang(problem) if problem != "" and _st_pass2.text != "" \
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
## answer (_on_info -> _settings_answered); Save stays disabled until they've
## all arrived.
func _try_save_settings() -> void:
	if not _ready_for_login or _st_save_btn.disabled:
		return
	var new_email := _st_email.text.strip_edges()
	var email_changed := new_email != (uc.email if uc else "")
	var new_pw := _st_pass.text
	if email_changed and new_email != "" and not _valid_email(new_email):
		_status.text = GameData.tr_lang("EMAIL_INVALID")
		return
	_st_msgs.clear()
	_st_pending = (1 if email_changed else 0) + (1 if new_pw != "" else 0)
	_set_login_enabled(false)
	_status.text = "Saving..."
	if email_changed:
		_st_sent_email = new_email
		uc.send_update_email(new_email)
	if new_pw != "":
		uc.send_change_password(new_pw)


## One answer to the settings window's Save: adds its message to the ones shown
## and returns them all (for _on_info to show).
func _settings_answered(msg: String) -> String:
	_st_pending = maxi(0, _st_pending - 1)
	_st_msgs.append(msg)
	_update_settings_save_btn()
	return "\n".join(_st_msgs)


func _try_delete() -> void:
	if not _ready_for_login:
		return
	if _del_pass.text.is_empty():
		_status.text = GameData.tr_lang("PASSWORD_LENGTH")
		return
	if _del_confirm.text.strip_edges() != "YES":
		_status.text = GameData.tr_lang("USER_REMOVE_CONFIRM")
		return
	_set_login_enabled(false)
	_status.text = "Deleting account..."
	uc.send_remove_user(_del_pass.text)


func _clear_password_fields() -> void:
	_st_pass.text = ""
	_st_pass2.text = ""


## The agreement checkbox's text font (the web client's "GraphicPixel").
const AGREE_FONT := preload("res://assets/fonts/graphicpixel-webfont.ttf")


## Shown when Create / Save is pressed without ticking the agreement box (same
## text as the JS client's validateRegisterForm).
const TERMS_REQUIRED_MSG := "Please tick the box to agree to the Terms and Privacy Policy."


## Same rules as the JS client's create-account window (app/screens/registerscreen.js);
## the e-mail check matches shared/js/utils.js Utils.checkInputEmail, which the
## user server applies again.
func _try_register() -> void:
	if not _ready_for_login:
		return
	var name_t := _reg_user.text.strip_edges()
	var pw := _reg_pass.text
	var email := _reg_email.text.strip_edges()
	var invite := _clean_invite_code(_reg_invite.text)
	if name_t.length() < 2 or name_t.length() > 16:
		_status.text = GameData.tr_lang("USERNAME_LENGTH")
		return
	if not Types.valid_name(name_t):
		_status.text = GameData.tr_lang("USERNAME_ALPHANUMERIC")
		return
	if pw.length() < 6 or pw.length() > 32:
		_status.text = GameData.tr_lang("PASSWORD_LENGTH")
		return
	if pw != _reg_pass2.text:
		_status.text = GameData.tr_lang("PASSWORD_MISMATCH")
		return
	if email != "" and not _valid_email(email):
		_status.text = GameData.tr_lang("EMAIL_INVALID")
		return
	if not _reg_agree.button_pressed:
		_status.text = TERMS_REQUIRED_MSG
		return
	if _upgrading:
		if RegEx.create_from_string("^guest[a-z0-9]{8}$").search(name_t.to_lower()) != null:
			_status.text = _guest_msg("GUEST_NAME_RESERVED")
			return
		_set_login_enabled(false)
		_status.text = "Saving account..."
		uc.send_upgrade_guest(name_t, pw, email, invite)
		return
	# A new account never gets a remember-me token -- this box has no "Remember
	# me"; the player can tick it on their next login.
	_want_token = false
	_set_login_enabled(false)
	_status.text = "Creating account..."
	uc.send_create_user(name_t, pw, email, invite)


static func _valid_email(email: String) -> bool:
	if email.length() < 6 or email.length() > 254:
		return false
	var re := RegEx.create_from_string(
		"^[A-Za-z0-9._%+\\-]+@[A-Za-z0-9\\-]+(\\.[A-Za-z0-9\\-]+)*\\.[A-Za-z]{2,}$")
	return re.search(email) != null


func _on_worlds(worlds: Array) -> void:
	_world_select.clear()
	_world_row.visible = worlds.size() > 1  # nothing to choose with one world
	for w in worlds:
		_world_select.add_item("%s  %d/%d" % [w.name, w.count, w.max], w.index)


func _on_players(players: Array) -> void:
	_start_box.visible = false
	_login_box.visible = false
	_register_box.visible = false
	_forgot_box.visible = false
	_settings_box.visible = false
	_delete_box.visible = false
	_invite_box.visible = false
	_player_box.visible = true
	_upgrading = false
	_update_account_btn()
	# A real account is logged in on this device: an invite code from a link was
	# sent with it (Create account) or isn't needed. Guests keep it for Save account.
	if not uc.is_guest and _invite_code() != "":
		Config.set_setting("login", "invite_code", "")
	_continue_mode = ""
	if not uc.is_guest and _want_token:
		_want_token = false
		uc.send_make_login_token()
	_player_list.clear()
	for p in players:
		_player_list.add_item("%s   Lv %d" % [p.name, p.level])
	if players.is_empty():
		_status.text = "Create your first character."
		# Phones / tablets: focusing the name field would pop up the on-screen
		# keyboard over the screen; the player taps the field when ready.
		if not UiStyle.is_mobile():
			_new_name.grab_focus()
	else:
		# The character last played on this device (saved by _play / _create),
		# else the newest.
		var last := str(Config.get_setting("last_player", Game.username, ""))
		var sel := players.size() - 1
		for i in range(players.size()):
			if str(players[i].name) == last:
				sel = i
				break
		_player_list.select(sel)
		_status.text = "Choose a character."
		_play_btn.grab_focus()
	if uc.is_guest and Config.account_login_allowed():
		_status.text += "\n" + _guest_msg("GUEST_NOTICE")
	_update_create_btn()
	if _cg_phase == "link":
		_cg_phase = ""
		_cg_link()
	if not Config.account_login_allowed() and not _auto_played:
		_auto_played = true
		if not players.is_empty():
			_play.call_deferred()
		else:
			_auto_create_character.call_deferred()


func _world_index() -> int:
	if _world_select.item_count == 0:
		return 0
	return _world_select.get_selected_id()


func _play() -> void:
	var sel := _player_list.get_selected_items()
	if sel.is_empty():
		_status.text = "Select a character first."
		return
	_play_btn.disabled = true
	_status.text = "Loading character..."
	Config.set_setting("last_player", Game.username, str(uc.players[sel[0]].name))
	uc.send_login_player(_world_index(), uc.players[sel[0]].index)


## One-time account notices after login (e.g. "your username has been
## changed"), in a dialog until OK is pressed. Plain text only.
func _show_notice(lines: Array) -> void:
	if lines.is_empty():
		return
	var d := AcceptDialog.new()
	d.title = "Notice"
	d.dialog_text = "\n\n".join(lines)
	d.dialog_autowrap = true
	d.min_size = Vector2i(420, 0)
	d.confirmed.connect(d.queue_free)
	d.canceled.connect(d.queue_free)
	add_child(d)
	d.popup_centered()


## A character name can be sent: not empty and not one the server has already
## said is taken.
func _can_create(n: String) -> bool:
	return n != "" and not _taken_names.has(n.to_lower())


## Create character is disabled while a request is waiting, or the name is
## empty or taken (until it's changed to a different one).
func _update_create_btn() -> void:
	if _create_btn == null:
		return
	_create_btn.disabled = _create_pending or not _can_create(_new_name.text.strip_edges())


# ------------------------------------------------- CrazyGames (guest-only mode)

## Once the user server is ready: a player signed in to CrazyGames logs in to
## their linked account (new players: their guest account on this device gets
## linked, or a new account is made); everyone else plays the device's guest.
func _auto_start() -> void:
	if not CrazySDK.active:
		_try_guest()
		return
	_set_login_enabled(false)
	_status.text = "Starting..."
	CrazySDK.get_user(func(user: Dictionary):
		_cg_user = user
		if user.is_empty() or not _ready_for_login:
			_try_guest()
			return
		CrazySDK.get_user_token(func(token: String):
			if token == "" or not _ready_for_login:
				_try_guest()
				return
			_cg_phase = "login"
			uc.send_login_crazygames(token, _guest_creds().is_empty())))


## CrazyGames answers; true when handled here.
func _on_cg_info(code: String) -> bool:
	if code == "cgaccount":
		return true   # (UserClient set Game.username) the player list follows
	if _cg_phase == "login":
		_cg_phase = ""
		if code == "cgnotlinked":
			# New to this game on CrazyGames, with a guest account on this
			# device: play that and link it, so its characters are kept.
			_cg_phase = "link"
			_try_guest()
			return true
		if code == "cginvalid":
			_try_guest()   # CrazyGames sign-in didn't work out: play as a guest
			return true
	match code:
		"cglinked":
			_cg_switch = false
			_update_account_btn()
			_status.text = "Your game is saved to your CrazyGames account."
			return true
		"cglinkfail":
			if _cg_switch:
				# That CrazyGames user already plays here: switch to their account.
				_cg_switch = false
				connect_user_server()
			return true
		"cginvalid", "cgnotlinked":
			_cg_switch = false
			return true
	return false


## Link the account logged in now to the signed-in CrazyGames user.
func _cg_link() -> void:
	CrazySDK.get_user_token(func(token: String):
		if token != "" and uc:
			uc.send_link_crazygames(token))


## "Log in with CrazyGames" on the character list (guests).
func _cg_log_in() -> void:
	CrazySDK.show_auth_prompt(func(user: Dictionary):
		if user.is_empty():
			return
		_cg_user = user
		_cg_btn.visible = false
		_cg_switch = true
		_cg_link())


## Signed in / out on the CrazyGames site while at the login screen: start over
## with that account. (The prompt above reports the same user first: ignored.)
func _on_cg_auth_changed(user: Dictionary) -> void:
	if Config.account_login_allowed() or _cg_switch:
		return
	if str(user.get("username", "")) == str(_cg_user.get("username", "")):
		return
	_cg_user = user
	connect_user_server()


## A brand-new player's first character, so they're in the game straight away:
## named after their CrazyGames username (letters and digits), else "Hero" and
## four digits; a taken or refused name gets digits added (_retry_auto_create).
func _auto_create_character() -> void:
	var base := ""
	for ch in str(_cg_user.get("username", "")):
		if (ch >= "a" and ch <= "z") or (ch >= "A" and ch <= "Z") or (ch >= "0" and ch <= "9"):
			base += ch
	base = base.substr(0, 16)
	if base.length() < 2:
		base = "Hero%d" % randi_range(1000, 9999)
	_auto_creating = true
	_auto_name_tries = 1
	_new_name.text = base
	_update_create_btn()
	_create()


func _retry_auto_create() -> bool:
	_auto_name_tries += 1
	if _auto_name_tries > 4:
		_auto_creating = false
		return false
	var base := _new_name.text.substr(0, 12)
	if base.length() < 2 or _auto_name_tries > 2:
		base = "Hero"
	_new_name.text = "%s%d" % [base, randi_range(1000, 9999)]
	_update_create_btn()
	_create()
	return true


func _create() -> void:
	var n := _new_name.text.strip_edges()
	# Enter in the name field lands here too, whatever the button's state.
	if _create_pending or not _can_create(n):
		return
	if n.length() < 2 or n.length() > 16:
		_status.text = "Character names must be 2-16 characters."
		return
	if not Types.valid_name(n):
		_status.text = GameData.tr_lang("PLAYERNAME_ALPHANUMERIC")
		return
	_create_pending = true
	_pending_name = n
	_update_create_btn()
	_status.text = "Creating character..."
	Config.set_setting("last_player", Game.username, n)
	uc.send_create_player(_world_index(), n)


func _on_info(code: String) -> void:
	_set_login_enabled(_ready_for_login)
	if _on_cg_info(code):
		return
	if _auto_creating and code in ["playerexists", "invalidname"]:
		_create_pending = false
		if code == "playerexists":
			_taken_names[_pending_name.to_lower()] = true
		if _retry_auto_create():
			return
	if code == "logintoken":
		# "Remember me": Continue logs in with this next time.
		Config.set_setting("login", "token", uc.login_token)
		return
	# Continue logs in like the login box does; any answer here (rather than the
	# character list) means it didn't work -- carry on from the login box. A
	# refused remember-me token is forgotten.
	if _continue_mode != "":
		if code == "invalidtoken":
			Config.set_setting("login", "token", "")
		_show_sign_in()
	if code == "invalidtoken":
		_set_login_mode(true)
		_status.text = _msg("LOGIN_AGAIN", "Please log in again.")
		return
	if _guest_pending:
		_guest_pending = false
		# A new guest's made-up name was taken (astronomically unlikely): try another.
		if _guest_creating and code == "userexists":
			_set_guest_creds({})
			_try_guest()
			return
		# This device's guest account no longer exists: forget it.
		if not _guest_creating and code == "invalidlogin":
			_set_guest_creds({})
			_status.text = _guest_msg("GUEST_NOT_FOUND")
			return
	if code == "guestlimit":
		_set_guest_creds({})  # the made-up name was never used
	if code == "guestupgraded":
		# "Save account" worked: the account now has the chosen username. The
		# guest login on this device is no longer needed.
		Game.username = uc.upgraded_username
		uc.is_guest = false
		_set_guest_creds({})
		Config.set_setting("login", "invite_code", "")  # sent with Save account
		_user.text = uc.upgraded_username
		Config.set_setting("login", "username", uc.upgraded_username)
		_end_upgrade()
		_status.text = _guest_msg("GUEST_UPGRADED", [uc.upgraded_username])
		return
	# Answers to the invite window's Send.
	if code in ["invitesent", "invitelimit", "inviteguest", "inviteself", "invitefail"] \
			or (code == "invalidemail" and _invite_box.visible):
		_invite_answered(code)
		return
	_play_btn.disabled = false
	if code == "playerexists" and _pending_name != "":
		_taken_names[_pending_name.to_lower()] = true
	_create_pending = false
	_update_create_btn()
	var key: String = INFO_KEYS.get(code, "")
	var msg := GameData.tr_lang(key) if key != "" else code
	if code == "guestlimit" and msg == key:
		msg = "Too many guest accounts from this connection. Please register instead."
	if code == "accountlimit" and msg == key:
		msg = "Too many new accounts from this connection. Please try again later."
	if code == "upgradefail" and msg == key:
		msg = "Your account could not be saved. Please try again."
	if code == "servererror" and msg == key:
		msg = UserClient.SERVER_ERROR_TEXT
	if code == "maxplayers":
		msg = "This account has as many characters as it can have."
	if msg == key:
		msg = code
	if code == "invalidemail" and _forgot_box.visible:
		msg = GameData.tr_lang("EMAIL_REQUIRED")
	# Answers to the settings window's Save (one per changed item).
	if code == "emailupdated":
		uc.email = _st_sent_email
		msg = _settings_answered(GameData.tr_lang("EMAIL_UPDATED" if uc.email != "" else "EMAIL_REMOVED"))
	if code == "passwordChanged":
		_clear_password_fields()
		# The server logged out every remembered device -- remember this one again.
		if _saved_token() != "":
			uc.send_make_login_token()
		msg = _settings_answered(msg)
	if code in ["emailfail", "passwordfail"] or (code == "invalidemail" and _settings_box.visible):
		msg = _settings_answered(msg)
	if code == "removed_user_ok" or code == "removed_user_fail":
		# The user server has closed the connection (expected -- see
		# UserClient._on_error); back to the login box to reconnect.
		_ready_for_login = false
		_set_login_enabled(false)
		_del_pass.text = ""
		_del_confirm.text = ""
		_delete_box.visible = false
		_settings_box.visible = false
		_invite_box.visible = false
		_player_box.visible = false
		_login_box.visible = true
		if code == "removed_user_ok":
			_user.text = ""
			_pass.text = ""
			Config.set_setting("login", "username", "")
			Config.set_setting("login", "token", "")
		_server_row.visible = true
		msg += "\nPress Reconnect to continue."
	if code == "passwordreset":
		# Same answer whether or not anything matched -- back to the login box
		# with the username filled in, ready for the temporary password.
		_show_login()
		_pass.text = ""
	_status.text = msg


func _on_error(text: String) -> void:
	_ready_for_login = false
	_set_login_enabled(false)
	_play_btn.disabled = false
	_create_pending = false
	_update_create_btn()
	_login_box.visible = true
	_register_box.visible = false
	_forgot_box.visible = false
	_settings_box.visible = false
	_delete_box.visible = false
	_invite_box.visible = false
	_invite_pending = false
	_player_box.visible = false
	_start_box.visible = false
	CrazySDK.loading_stop()
	_server_row.visible = true
	_status.text = text + "\nPress Reconnect to try again."
