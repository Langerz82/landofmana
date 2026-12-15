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

class_name UserClient
extends Node
## Port of client/js/userclient/*.js - talks to the user (login) server.
## Flow: connect -> UC_VERSION(hash challenge) + UC_WORLDS -> login/register
## -> UC_PLAYER_SUM -> login/create player -> UC_WORLD_READY(game server info).

signal status(text: String)
signal error(text: String)

## Shown for UC_ERROR "servererror": lang.json's SERVER_ERROR, or this if a
## build's lang.json doesn't have it yet.
const SERVER_ERROR_TEXT := "A server error occurred. Please try again."
signal update_required                       # the server runs a newer client version
signal ready_for_login
signal worlds_received(worlds: Array)        # [{index, name, count, max}]
signal players_received(players: Array)      # [{index, name, exp, level, colors, sprites}]
signal world_ready(info: Dictionary)         # {username, playername, hash, url}
signal info(code: String)                    # UC_ERROR codes shown inline
signal notice(lines: Array)                  # UC_NOTICE: one-time account notices after login

var sio: SocketIOClient
var intentional_disconnect := false
## Why the user server is about to close the connection, when the last message
## said so ("servererror" can be followed by a close): shown instead of the
## bare transport reason. Cleared by every new message.
var _close_reason := ""
var version_checked := false
var players: Array = []
## The logged-in account's saved e-mail ("" if none), from UC_USER_INFO -- shown
## in the login screen's account settings window.
var email := ""
## True when the logged-in account is a guest one (PLAY AS GUEST), from
## UC_USER_INFO -- the character list offers "Save account" for it.
var is_guest := false
## The account's new username after "Save account" succeeded ("guestupgraded").
var upgraded_username := ""
## Gems for each friend who joins from an invite (UC_USER_INFO), for the
## invite window's text.
var invite_reward_gems := 1000
## The last "invitesent" answer: {code, link, left, mailed}; or the minutes to
## wait after "invitelimit" ({minutes}).
var invite_result := {}
## The remember-me token from the last "logintoken" answer.
var login_token := ""
## The account a CrazyGames login opened ("cgaccount" [username]).
var cg_account := ""
var worlds: Array = []
## The last login's typed name and password, kept only to answer 'legacyname'
## (an account renamed by the server's name cleanup -- see _on_error).
var _last_login := ["", ""]


func _ready() -> void:
	sio = SocketIOClient.new()
	sio.name = "UserSocket"
	add_child(sio)
	sio.connected.connect(_on_connected)
	sio.disconnected.connect(_on_disconnected)
	sio.connect_error.connect(_on_connect_error)
	sio.message_received.connect(_on_message)


## The "servererror" message: lang.json's SERVER_ERROR, else SERVER_ERROR_TEXT.
func server_error_text() -> String:
	var msg := GameData.tr_lang("SERVER_ERROR")
	return SERVER_ERROR_TEXT if msg == "SERVER_ERROR" else msg


func connect_to_server() -> void:
	var url := Config.user_server_url()
	status.emit("Connecting to %s ..." % url)
	sio.connect_to(url)


func close() -> void:
	intentional_disconnect = true
	sio.disconnect_from_server()


func send(packet: Array) -> void:
	if Config.log_packets:
		print("[user] send ", JSON.stringify(packet))
	sio.send_message(PacketCodec.encode(packet))


# ---------------------------------------------------------------- sending

## legacy_names: the account's old name(s), after the server answered
## 'legacyname' -- the password is also sent hashed with each of them.
func send_login_user(username: String, password: String, legacy_names: Array = []) -> void:
	Game.username = username.to_lower()
	_last_login = [username, password]
	var packet := [Types.UserMessages.CU_LOGIN_USER, Game.username,
		CryptoJSCompat.make_login_hash(Game.username, password, Game.hash_challenge)]
	if not legacy_names.is_empty():
		var hashes: Array = []
		for n in legacy_names:
			hashes.append(CryptoJSCompat.make_login_hash(str(n), password, Game.hash_challenge))
		packet.append(hashes)
	send(packet)


## email: optional ("" = none); the user server stores it in the u:<username> key.
## invite_code: optional ("" = none) -- the friend who sent it gets gems
## (userserver/js/invites.js).
func send_create_user(username: String, password: String, email := "", invite_code := "") -> void:
	Game.username = username.to_lower()
	send([Types.UserMessages.CU_CREATE_USER, Game.username,
		CryptoJSCompat.make_login_hash(Game.username, password, Game.hash_challenge),
		email.strip_edges(), invite_code])


## Play as guest: the made-up guest username ("guest" + 8 lowercase letters /
## digits) and its random password, which the login screen keeps on this
## device. Answered with the player list like a login.
func send_create_guest(username: String, password: String) -> void:
	Game.username = username.to_lower()
	send([Types.UserMessages.CU_CREATE_GUEST, Game.username,
		CryptoJSCompat.make_login_hash(Game.username, password, Game.hash_challenge)])


## Save account, once logged in to a guest account: the chosen username, the
## new password hashed for that username, and the optional e-mail. Answered
## "guestupgraded" (upgraded_username is then set), or "userexists",
## "invalidusername", "invalidemail", "upgradefail".
func send_upgrade_guest(username: String, password: String, new_email := "", invite_code := "") -> void:
	var uname := username.to_lower()
	send([Types.UserMessages.CU_UPGRADE_GUEST, uname,
		CryptoJSCompat.make_login_hash(uname, password, Game.hash_challenge),
		new_email.strip_edges(), invite_code])


## Continue on the start screen: log in with the remember-me token saved on
## this device instead of the password. Answered like a login, or
## "invalidtoken" (expired, or the password was changed).
func send_login_token(username: String, token: String) -> void:
	Game.username = username.to_lower()
	send([Types.UserMessages.CU_LOGIN_TOKEN, Game.username, token])


## CrazyGames build: log in to the account linked to the CrazyGames user whose
## token this is. create: make (and link) a new account when there's none,
## else the answer is "cgnotlinked". Answered "cgaccount" [username] and then
## like a login, or "cginvalid" (userserver/js/user/crazygames.js).
func send_login_crazygames(token: String, create: bool) -> void:
	send([Types.UserMessages.CU_LOGIN_CRAZYGAMES, token, 1 if create else 0])


## Once logged in: link this account to the CrazyGames user whose token this is.
## Answered "cglinked", "cglinkfail" (either is linked already) or "cginvalid".
func send_link_crazygames(token: String) -> void:
	send([Types.UserMessages.CU_LINK_CRAZYGAMES, token])


## Once logged in with "Remember me" ticked: asks for a remember-me token.
## Answered "logintoken" (login_token is then set).
func send_make_login_token() -> void:
	send([Types.UserMessages.CU_MAKE_LOGIN_TOKEN])


## Invite window, once logged in to a non-guest account: the friend's e-mail
## ("" = just make a link). Answered "invitesent" (invite_result is then
## {code, link, left, mailed}), "invitelimit" ({minutes}), "inviteguest",
## "inviteself", "invalidemail" or "invitefail".
func send_invite(friend_email: String) -> void:
	send([Types.UserMessages.CU_SEND_INVITE, friend_email.strip_edges()])


## Change-password window, once logged in: the new password hashed like a
## login's, for the logged-in account (Game.username). The user server answers
## "passwordChanged" or "passwordfail".
func send_change_password(new_password: String) -> void:
	send([Types.UserMessages.CU_CHANGE_PASSWORD,
		CryptoJSCompat.make_login_hash(Game.username, new_password, Game.hash_challenge)])


## Forgot-password window, before logging in. The user server e-mails a
## temporary password if the username and e-mail match an account, and always
## answers "passwordreset" (or "invalidemail", "resetwait", "mailunavailable").
func send_forgot_password(username: String, email: String) -> void:
	send([Types.UserMessages.CU_FORGOT_PASSWORD, username.to_lower(), email.strip_edges()])


## Account settings window, once logged in: the account's e-mail ("" removes it).
## Answered "emailupdated", "invalidemail" or "emailfail".
func send_update_email(new_email: String) -> void:
	send([Types.UserMessages.CU_UPDATE_EMAIL, new_email.strip_edges()])


## Account settings window -> Delete account, once logged in. The user server
## checks the password, answers "removed_user_ok" or "removed_user_fail", and
## closes the connection either way.
func send_remove_user(password: String) -> void:
	send([Types.UserMessages.CU_REMOVE_USER, Game.username,
		CryptoJSCompat.make_login_hash(Game.username, password, Game.hash_challenge)])


func send_login_player(world_index: int, player_index: int) -> void:
	send([Types.UserMessages.CU_LOGIN_PLAYER, world_index, player_index])


func send_create_player(world_index: int, player_name: String) -> void:
	send([Types.UserMessages.CU_CREATE_PLAYER, world_index, player_name])


# ---------------------------------------------------------------- receiving

func _on_connected() -> void:
	status.emit("Connected. Handshaking...")
	send([Types.UserMessages.CU_CONNECT_USER])


func _on_connect_error(reason: String) -> void:
	error.emit(GameData.tr_lang("CONNECT_ERROR") + "\n(" + reason + ")")


func _on_disconnected(reason: String) -> void:
	if intentional_disconnect:
		return
	if _close_reason != "":
		reason = _close_reason
	error.emit(Types.format(GameData.tr_lang("DISCONNECT_SERVER_REASON"), [reason]))


func _on_message(data: String) -> void:
	if Config.log_packets:
		print("[user] recv ", data.left(300))
	_close_reason = ""
	for action in PacketCodec.decode(data):
		_receive_action(action)


func _receive_action(data: Array) -> void:
	var action := Types.to_int(data.pop_front())
	match action:
		Types.UserMessages.UC_VERSION:
			_on_version(data)
		Types.UserMessages.UC_WORLDS:
			_on_worlds(data)
		Types.UserMessages.UC_PLAYER_SUM:
			_on_player_summary(data)
		Types.UserMessages.UC_WORLD_READY:
			_on_world_ready(data)
		Types.UserMessages.UC_ERROR:
			_on_error(data)
		Types.UserMessages.UC_USER_INFO:
			email = str(data[0]) if data.size() > 0 and data[0] != null else ""
			is_guest = data.size() > 1 and Types.to_int(data[1]) == 1
			if data.size() > 2:
				invite_reward_gems = Types.to_int(data[2])
		Types.UserMessages.UC_NOTICE:
			notice.emit(data.map(func(l): return str(l)))
		Types.Messages.BI_SYNCTIME:
			Game.set_world_time(Types.to_int(data[0]), Types.to_int(data[1]))
		_:
			push_warning("UserClient: unknown action %d" % action)


func _on_version(data: Array) -> void:
	version_checked = true
	var server_version := Types.to_int(data[0])
	Game.hash_challenge = str(data[1])
	if server_version != Config.get_version():
		error.emit("Client version %d does not match server version %d.\nPlease update the client." % [Config.get_version(), server_version])
		update_required.emit()
		return
	status.emit("Ready.")
	ready_for_login.emit()


func _on_worlds(data: Array) -> void:
	worlds.clear()
	var i := 0
	while i + 3 < data.size():
		worlds.append({
			"index": Types.to_int(data[i]),
			"name": str(data[i + 1]),
			"count": Types.to_int(data[i + 2]),
			"max": Types.to_int(data[i + 3]),
		})
		i += 4
	worlds_received.emit(worlds)


func _on_player_summary(data: Array) -> void:
	_last_login = ["", ""]  # logged in: the password is no longer needed
	players.clear()
	var count := Types.to_int(data[0])
	for i in range(count):
		var j := 1 + i * 7
		if j + 6 >= data.size():
			break
		var xp := Types.to_int(data[j + 2])
		players.append({
			"index": Types.to_int(data[j]),
			"name": str(data[j + 1]),
			"exp": xp,
			"level": Types.get_level(xp),
			"colors": [data[j + 3], data[j + 4]],
			"sprites": [Types.to_int(data[j + 5]), Types.to_int(data[j + 6])],
		})
	players_received.emit(players)


func _on_world_ready(data: Array) -> void:
	var info_d := {
		"username": str(data[0]),
		"playername": str(data[1]),
		"hash": str(data[2]),
		"url": "%s://%s:%s/" % [str(data[3]), str(data[4]), Types.to_str(data[5])],
	}
	intentional_disconnect = true
	sio.disconnect_from_server()
	world_ready.emit(info_d)


func _on_error(data: Array) -> void:
	var code := str(data[0]) if data.size() > 0 else "unknown"
	if code == "removed_user_ok" or code == "removed_user_fail":
		intentional_disconnect = true  # the user server closes the connection next
		info.emit(code)
		return
	# The user server couldn't read or write its database for this request
	# (login, character list, loading or creating a character). It's an answer
	# like the others, not a lost connection: shown in the login screen, which
	# re-enables its buttons so the player can try again. If the server closes
	# the connection after it, the disconnect message says why.
	if code == "servererror":
		_close_reason = server_error_text()
	if code == "guestupgraded":
		upgraded_username = str(data[1]) if data.size() > 1 else ""
	if code == "invitesent" and data.size() > 4:
		invite_result = {"code": str(data[1]), "link": str(data[2]),
			"left": Types.to_int(data[3]), "mailed": Types.to_int(data[4]) == 1}
	if code == "logintoken":
		login_token = str(data[1]) if data.size() > 1 else ""
	if code == "cgaccount":
		cg_account = str(data[1]) if data.size() > 1 else ""
		Game.username = cg_account
	if code == "invitelimit":
		invite_result = {"minutes": Types.to_int(data[1]) if data.size() > 1 else 60}
	# The account was renamed by the server's name cleanup and its password was
	# hashed with the old name (data[1..]): log in again with the password also
	# hashed with those names; the server re-saves it for the new name.
	if code == "legacyname":
		if _last_login[1] != "" and data.size() > 1:
			send_login_user(_last_login[0], _last_login[1], data.slice(1, 3))
		else:
			error.emit("Your username was changed. Please type your password to log in.")
		return
	match code:
		"guestlimit", "accountlimit", "guestupgraded", "upgradefail", \
		"full", "noserver", "invalidlogin", "userexists", "playerexists", \
		"loggedin", "invalidusername", "invalidname", "ban", "passwordChanged", "timeout", \
		"invalidemail", "passwordfail", "passwordreset", "resetwait", "mailunavailable", \
		"emailupdated", "emailfail", \
		"invitesent", "invitelimit", "inviteguest", "inviteself", "invitefail", \
		"invalidtoken", "logintoken", "servererror", \
		"cgaccount", "cgnotlinked", "cginvalid", "cglinked", "cglinkfail":
			info.emit(code)
		_:
			error.emit(GameData.tr_lang(code))
