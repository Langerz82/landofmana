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
## and app/*.js validation of the JS client. Here are the first page, the login box
## and the connection; the other windows are its parts (login/*.gd).

signal enter_world(info: Dictionary)

var guest_play := GuestPlay.new()
var crazy := CrazyLogin.new()
var register := RegisterBox.new()
var invites := InviteBox.new()
var account := AccountBoxes.new()
var characters := CharacterBox.new()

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

var uc: UserClient
var user_edit: LineEdit
var _pass: LineEdit
var _remember: CheckBox
var _login_btn: Button
var _register_btn: Button
## The login box has two views, like the web client's welcome window: the
## buttons (PLAY NOW, LOGIN, REGISTER) and, after LOGIN, the login form with
## BACK. set_login_mode() switches them.
var _choice_box: VBoxContainer
var _form_box: VBoxContainer
var _login_open_btn: Button
var guest_btn: Button
var _connect_btn: Button
var _server_row: HBoxContainer
var status: Label
var _update_btn: Button     # shown when the server runs a newer client version
## Login box (the welcome screen on a new device): the buttons PLAY NOW (guest),
## LOGIN and REGISTER, and the login form LOGIN opens (set_login_mode).
var login_box: VBoxContainer
## Continue box, shown first on a device that remembers a login or has a guest
## account (see show_start): a greeting, Continue, and a link to the login box.
var start_box: VBoxContainer
var _start_text: Label
var _continue_btn: Button
var _start_other: Button
## "login" / "guest" while the continue box is up, "" otherwise.
var continue_mode := ""
## Ask for a remember-me token once logged in ("Remember me" ticked).
var want_token := false
var ready_for_login := false
var _panel: PanelContainer


func _init() -> void:
	for part: LoginPart in [guest_play, crazy, register, invites, account, characters]:
		part.attach(self)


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
	start_box = VBoxContainer.new()
	start_box.add_theme_constant_override("separation", 10)
	v.add_child(start_box)
	login_box = VBoxContainer.new()
	login_box.add_theme_constant_override("separation", 6)
	login_box.visible = false
	v.add_child(login_box)
	register.box = VBoxContainer.new()
	register.box.add_theme_constant_override("separation", 6)
	register.box.visible = false
	v.add_child(register.box)
	account.forgot_box = VBoxContainer.new()
	account.forgot_box.add_theme_constant_override("separation", 6)
	account.forgot_box.visible = false
	v.add_child(account.forgot_box)
	account.settings_box = VBoxContainer.new()
	account.settings_box.add_theme_constant_override("separation", 6)
	account.settings_box.visible = false
	v.add_child(account.settings_box)
	account.delete_box = VBoxContainer.new()
	account.delete_box.add_theme_constant_override("separation", 6)
	account.delete_box.visible = false
	v.add_child(account.delete_box)
	invites.box = VBoxContainer.new()
	invites.box.add_theme_constant_override("separation", 6)
	invites.box.visible = false
	v.add_child(invites.box)
	characters.box = VBoxContainer.new()
	characters.box.add_theme_constant_override("separation", 6)
	characters.box.visible = false
	v.add_child(characters.box)
	status = Label.new()
	status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	status.custom_minimum_size = Vector2(400, 0)
	status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	status.add_theme_color_override("font_color", Color(1, 0.85, 0.4))
	v.add_child(status)
	_update_btn = Button.new()
	_update_btn.text = "Update"
	_update_btn.visible = false
	_update_btn.pressed.connect(func():
		if not Config.open_update_page():
			status.text = "Could not open the update page.")
	v.add_child(_update_btn)
	_build_login()
	_build_start()
	register.build()
	account.build_forgot()
	account.build_settings()
	account.build_delete()
	invites.build()
	characters.build()
	invites.read_code_from_url()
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
	CrazySDK.auth_changed.connect(crazy.on_auth_changed)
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


func field(parent: Control, label: String, secret := false, label_width := 90.0) -> LineEdit:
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
	login_box.add_child(_choice_box)
	guest_btn = Button.new()
	guest_btn.custom_minimum_size = Vector2(280, 56)
	guest_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	guest_btn.add_theme_font_size_override("font_size", 22)
	_style_play_button(guest_btn)
	guest_btn.pressed.connect(guest_play.play)
	_choice_box.add_child(guest_btn)
	var hint := Label.new()
	hint.text = "No sign-up needed"
	hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hint.modulate = Color(1, 1, 1, 0.8)
	_choice_box.add_child(hint)
	_login_open_btn = Button.new()
	_login_open_btn.text = "Login"
	_login_open_btn.custom_minimum_size = Vector2(240, 44)
	_login_open_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_login_open_btn.pressed.connect(func(): set_login_mode(true))
	_choice_box.add_child(_login_open_btn)
	_register_btn = Button.new()
	_register_btn.text = "Register"
	_register_btn.custom_minimum_size = Vector2(240, 44)
	_register_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_register_btn.pressed.connect(register.show_box)
	_choice_box.add_child(_register_btn)

	# The form view (after LOGIN): username, password, Remember me, Log in,
	# Forgot password?, Back.
	_form_box = VBoxContainer.new()
	_form_box.add_theme_constant_override("separation", 6)
	_form_box.visible = false
	login_box.add_child(_form_box)
	user_edit = field(_form_box, "Username")
	Types.filter_name_input(user_edit)
	user_edit.placeholder_text = "Username"
	_pass = field(_form_box, "Password", true)
	_pass.placeholder_text = "Password"
	user_edit.text = str(Config.get_setting("login", "username", ""))
	user_edit.text_submitted.connect(func(_t): _try_login())
	_pass.text_submitted.connect(func(_t): _try_login())
	_remember = CheckBox.new()
	_remember.text = "Remember me"
	# Unticked unless the player chose "Remember me" before (a token is saved).
	_remember.button_pressed = saved_token() != ""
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
	forgot.pressed.connect(account.show_forgot)
	_form_box.add_child(forgot)
	var back := Button.new()
	back.text = "Back"
	back.custom_minimum_size = Vector2(140, 36)
	back.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	back.pressed.connect(func(): set_login_mode(false))
	_form_box.add_child(back)

	# The Reconnect row last, under the buttons / form (PLAY NOW comes first).
	login_box.add_child(server_row)

	guest_play.update_button()
	set_login_enabled(false)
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
func set_login_mode(form: bool) -> void:
	if form and not Config.account_login_allowed():
		form = false
	_choice_box.visible = not form
	_form_box.visible = form
	if not is_inside_tree() or not login_box.visible:
		return
	if form:
		(_pass if user_edit.text.strip_edges() != "" else user_edit).grab_focus()
	else:
		_focus_play()


## Focuses the welcome window's main button -- Play now, or Continue for a
## returning player -- so Enter / gamepad A plays straight away. The buttons are
## disabled until the user server answers, so this runs again at that point.
func _focus_play() -> void:
	if start_box.visible:
		if not _continue_btn.disabled:
			_continue_btn.grab_focus()
	elif login_box.visible and _choice_box.visible and not guest_btn.disabled:
		guest_btn.grab_focus()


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
## ("guest": Continue plays it). Its link opens the login box. See show_start.
func _build_start() -> void:
	var title := Label.new()
	title.text = "Welcome"
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.add_theme_font_size_override("font_size", 20)
	start_box.add_child(title)
	_start_text = Label.new()
	_start_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_start_text.custom_minimum_size = Vector2(400, 0)
	_start_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	start_box.add_child(_start_text)
	_continue_btn = Button.new()
	_continue_btn.text = "Continue"
	_continue_btn.custom_minimum_size = Vector2(240, 44)
	_continue_btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_continue_btn.pressed.connect(_try_continue)
	start_box.add_child(_continue_btn)
	_start_other = Button.new()
	_start_other.flat = true
	_start_other.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_start_other.pressed.connect(_leave_continue)
	start_box.add_child(_start_other)
	set_login_enabled(ready_for_login)


func add_title(parent: Control, text: String) -> void:
	var title := Label.new()
	title.text = text
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.add_theme_font_size_override("font_size", 20)
	parent.add_child(title)


func button_row(parent: Control, buttons: Array) -> void:
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 12)
	for b: Button in buttons:
		b.custom_minimum_size = Vector2(140, 34)
		row.add_child(b)
	parent.add_child(row)


func make_button(text: String, on_pressed: Callable) -> Button:
	var b := Button.new()
	b.text = text
	b.pressed.connect(on_pressed)
	return b


# ------------------------------------------------------------- user server

func connect_user_server() -> void:
	if uc:
		uc.close()
		uc.queue_free()
	ready_for_login = false
	# A new connection is not logged in to anything yet.
	guest_play.pending = false
	if guest_play.upgrading:
		guest_play.upgrading = false
		register.heading.text = "Create account"
		register.create_btn.text = "Create"
	set_login_enabled(false)
	start_box.visible = false
	login_box.visible = false
	register.box.visible = false
	account.forgot_box.visible = false
	account.settings_box.visible = false
	account.delete_box.visible = false
	invites.box.visible = false
	invites.pending = false
	characters.box.visible = false
	_server_row.visible = false   # back after an error, as a Reconnect button
	show_start()
	uc = UserClient.new()
	uc.name = "UserClient"
	add_child(uc)
	Game.user_client = uc
	uc.status.connect(func(t): status.text = t)
	uc.error.connect(_on_error)
	_update_btn.visible = false
	uc.update_required.connect(func(): _update_btn.visible = Config.get_update_page() != "")
	uc.info.connect(on_info)
	uc.notice.connect(_show_notice)
	uc.ready_for_login.connect(func():
		ready_for_login = true
		set_login_enabled(true)
		CrazySDK.loading_stop()
		if not Config.account_login_allowed():
			crazy.auto_start.call_deferred()
		# Only a button is focused, never a text box (no on-screen keyboard
		# popping up).
		_focus_play()
		status.text = "Connected to %s:%d" % [Config.get_host(), Config.get_port()])
	uc.worlds_received.connect(characters.on_worlds)
	uc.players_received.connect(characters.on_players)
	uc.world_ready.connect(func(info):
		status.text = "Entering the world..."
		enter_world.emit(info))
	uc.connect_to_server()


## Last set_login_enabled value: Create also needs the agreement box ticked.
var login_enabled := false


func set_login_enabled(on: bool) -> void:
	_login_btn.disabled = not on
	if _login_open_btn:
		_login_open_btn.disabled = not on
	if _register_btn:
		_register_btn.disabled = not on
	if guest_btn:
		guest_btn.disabled = not on
	if _continue_btn:  # null while _build_login runs (the continue box is built after it)
		_continue_btn.disabled = not on
	login_enabled = on
	register.update_create_btn()
	if account.forgot_btn:
		account.forgot_btn.disabled = not on
	if account.save_btn:
		account.update_save_btn(on)
	if account.delete_btn:
		account.delete_btn.disabled = not on
	if invites.send_btn:
		invites.send_btn.disabled = not on or invites.pending


func _try_login() -> void:
	if not ready_for_login:
		return
	var name_t := user_edit.text.strip_edges()
	var pw := _pass.text
	if name_t.length() < 2 or name_t.length() > 16:
		status.text = "Username must be 2-16 characters."
		return
	if pw.length() < 1:
		status.text = "Please enter a password."
		return
	_apply_remember(name_t)
	set_login_enabled(false)
	status.text = "Logging in..."
	uc.send_login_user(name_t, pw)


# ------------------------------------------------------------- guest play

## Text from lang.json, with English as a fallback for a device whose cached
## shared data predates the key.
func text_for(key: String, fallback: String, args = null) -> String:
	var msg := GameData.tr_lang(key, args)
	if msg == key:
		return Types.format(fallback, args) if args != null else fallback
	return msg


func saved_token() -> String:
	return str(Config.get_setting("login", "token", ""))


## The first box: the continue box for a remembered login (username + remember-me
## token) or, failing that, a guest account on this device; otherwise the login box.
func show_start() -> void:
	register.pass_edit.text = ""
	register.pass2_edit.text = ""
	register.box.visible = false
	account.forgot_box.visible = false
	var saved_name := str(Config.get_setting("login", "username", ""))
	if saved_name != "" and saved_token() != "":
		continue_mode = "login"
		_start_text.text = text_for("START_WELCOME_BACK", "Welcome back, {0}!", [saved_name])
		_start_other.text = text_for("START_NOT_YOU", "Not you?")
	elif not guest_play.saved_creds().is_empty():
		continue_mode = "guest"
		_start_text.text = text_for("START_GUEST_BACK", "Welcome back! Your guest game is saved on this device.")
		_start_other.text = text_for("START_SIGN_IN_OTHER", "Sign in or create an account")
	else:
		show_sign_in()
		return
	_start_other.visible = Config.account_login_allowed()
	login_box.visible = false
	start_box.visible = true
	status.text = ""
	_focus_play()


## The login box: from the continue box's link, Back on the create-account and
## forgot-password boxes, or first on a new device.
func show_sign_in() -> void:
	continue_mode = ""
	start_box.visible = false
	register.box.visible = false
	account.forgot_box.visible = false
	login_box.visible = true
	status.text = ""
	set_login_mode(false)


## Continue: log in with the remember-me token, or play the guest account.
func _try_continue() -> void:
	if not ready_for_login or continue_mode == "":
		return
	if continue_mode == "guest":
		guest_play.play()
		return
	want_token = false  # the token Continue uses stays valid
	set_login_enabled(false)
	status.text = "Logging in..."
	uc.send_login_token(str(Config.get_setting("login", "username", "")), saved_token())


## "Not you?" forgets the remembered login on this device; "Sign in or create an
## account" (guest) just opens the login box, where Play guest still continues it.
func _leave_continue() -> void:
	if continue_mode == "login":
		Config.set_setting("login", "token", "")
		Config.set_setting("login", "username", "")
		user_edit.text = ""
		_pass.text = ""
	show_sign_in()


## "Remember me" on the login box (unticked unless the player ticks it): keep the
## username and ask for a remember-me token once logged in (characters.on_players);
## unticked forgets both.
func _apply_remember(name_t: String) -> void:
	var on := _remember.button_pressed
	Config.set_setting("login", "username", name_t if on else "")
	if not on:
		Config.set_setting("login", "token", "")
	want_token = on


func show_login() -> void:
	if guest_play.upgrading:
		guest_play.end_upgrade()
		return
	if register.box.visible:
		# Opened from the login box's Create account.
		if register.user_edit.text.strip_edges() != "":
			user_edit.text = register.user_edit.text.strip_edges()
		show_sign_in()
		return
	if register.box.visible and register.user_edit.text.strip_edges() != "":
		user_edit.text = register.user_edit.text.strip_edges()
	if account.forgot_box.visible and account.forgot_user.text.strip_edges() != "":
		user_edit.text = account.forgot_user.text.strip_edges()
	register.pass_edit.text = ""
	register.pass2_edit.text = ""
	register.box.visible = false
	account.forgot_box.visible = false
	login_box.visible = true
	status.text = ""
	set_login_mode(true)   # back from Forgot password: the login form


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


# ------------------------------------------------- CrazyGames (guest-only mode)

func on_info(code: String) -> void:
	set_login_enabled(ready_for_login)
	if crazy.on_info(code):
		return
	if crazy.auto_creating and code in ["playerexists", "invalidname"]:
		characters.create_pending = false
		if code == "playerexists":
			characters.taken_names[characters.pending_name.to_lower()] = true
		if crazy.retry_create():
			return
	if code == "logintoken":
		# "Remember me": Continue logs in with this next time.
		Config.set_setting("login", "token", uc.login_token)
		return
	# Continue logs in like the login box does; any answer here (rather than the
	# character list) means it didn't work -- carry on from the login box. A
	# refused remember-me token is forgotten.
	if continue_mode != "":
		if code == "invalidtoken":
			Config.set_setting("login", "token", "")
		show_sign_in()
	if code == "invalidtoken":
		set_login_mode(true)
		status.text = text_for("LOGIN_AGAIN", "Please log in again.")
		return
	if guest_play.pending:
		guest_play.pending = false
		# A new guest's made-up name was taken (astronomically unlikely): try another.
		if guest_play.creating and code == "userexists":
			guest_play.set_creds({})
			guest_play.play()
			return
		# This device's guest account no longer exists: forget it.
		if not guest_play.creating and code == "invalidlogin":
			guest_play.set_creds({})
			status.text = guest_play.message("GUEST_NOT_FOUND")
			return
	if code == "guestlimit":
		guest_play.set_creds({})  # the made-up name was never used
	if code == "guestupgraded":
		# "Save account" worked: the account now has the chosen username. The
		# guest login on this device is no longer needed.
		Game.username = uc.upgraded_username
		uc.is_guest = false
		guest_play.set_creds({})
		Config.set_setting("login", "invite_code", "")  # sent with Save account
		user_edit.text = uc.upgraded_username
		Config.set_setting("login", "username", uc.upgraded_username)
		guest_play.end_upgrade()
		status.text = guest_play.message("GUEST_UPGRADED", [uc.upgraded_username])
		return
	# Answers to the invite window's Send.
	if code in ["invitesent", "invitelimit", "inviteguest", "inviteself", "invitefail"] \
			or (code == "invalidemail" and invites.box.visible):
		invites.answered(code)
		return
	characters.play_btn.disabled = false
	if code == "playerexists" and characters.pending_name != "":
		characters.taken_names[characters.pending_name.to_lower()] = true
	characters.create_pending = false
	characters.update_create_btn()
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
	if code == "invalidemail" and account.forgot_box.visible:
		msg = GameData.tr_lang("EMAIL_REQUIRED")
	# Answers to the settings window's Save (one per changed item).
	if code == "emailupdated":
		uc.email = account.sent_email
		msg = account.settings_answered(GameData.tr_lang("EMAIL_UPDATED" if uc.email != "" else "EMAIL_REMOVED"))
	if code == "passwordChanged":
		account.clear_password_fields()
		# The server logged out every remembered device -- remember this one again.
		if saved_token() != "":
			uc.send_make_login_token()
		msg = account.settings_answered(msg)
	if code in ["emailfail", "passwordfail"] or (code == "invalidemail" and account.settings_box.visible):
		msg = account.settings_answered(msg)
	if code == "removed_user_ok" or code == "removed_user_fail":
		# The user server has closed the connection (expected -- see
		# UserClient._on_error); back to the login box to reconnect.
		ready_for_login = false
		set_login_enabled(false)
		account.delete_pass.text = ""
		account.delete_confirm.text = ""
		account.delete_box.visible = false
		account.settings_box.visible = false
		invites.box.visible = false
		characters.box.visible = false
		login_box.visible = true
		if code == "removed_user_ok":
			user_edit.text = ""
			_pass.text = ""
			Config.set_setting("login", "username", "")
			Config.set_setting("login", "token", "")
		_server_row.visible = true
		msg += "\nPress Reconnect to continue."
	if code == "passwordreset":
		# Same answer whether or not anything matched -- back to the login box
		# with the username filled in, ready for the temporary password.
		show_login()
		_pass.text = ""
	status.text = msg


func _on_error(text: String) -> void:
	ready_for_login = false
	set_login_enabled(false)
	characters.play_btn.disabled = false
	characters.create_pending = false
	characters.update_create_btn()
	login_box.visible = true
	register.box.visible = false
	account.forgot_box.visible = false
	account.settings_box.visible = false
	account.delete_box.visible = false
	invites.box.visible = false
	invites.pending = false
	characters.box.visible = false
	start_box.visible = false
	CrazySDK.loading_stop()
	_server_row.visible = true
	status.text = text + "\nPress Reconnect to try again."
