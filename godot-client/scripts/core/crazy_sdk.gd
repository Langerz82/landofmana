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
## CrazyGames HTML5 SDK v3 (https://docs.crazygames.com/sdk/html5-v3/intro),
## for the "CrazyGames" web export preset (custom feature "crazygames"; its
## Head Include loads https://sdk.crazygames.com/crazygames-sdk-v3.js).
##
## Everywhere else (desktop, Android, the plain Web preset, or a page without
## the SDK) `active` stays false and every call here does nothing, so the game
## code can call it unconditionally.
##
## What the game reports / respects (CrazyGames requirements):
## - loading_start() / loading_stop(): boot -> login screen ready.
## - gameplay_start() / gameplay_stop(): in the world / dead, disconnected,
##   back at the character list, during an ad.
## - settings: muteAudio (mutes the Master bus, above the in-game sound
##   toggles) and disableChat (Hud / World hide chat), live via settings_changed.
## - request_ad(): mutes audio and stops gameplay while the ad plays.
## - device_type from systemInfo (UiStyle.is_mobile uses it instead of
##   guessing from the browser).
## - data_get() / data_set(): the SDK's Data module (localStorage for guests,
##   synced to the CrazyGames account when the player is logged in).
##
## All SDK calls go through a small JS helper (JS_HELPER) that catches
## exceptions: the SDK throws in some cases (e.g. the Data module when "Progress
## Save" wasn't selected at submission) and an exception crossing the JS bridge
## must not take the game down.

signal sdk_ready
signal settings_changed
## The player signed in to / out of CrazyGames: user is {username, ...} or {}.
signal auth_changed(user: Dictionary)

const JS_HELPER := """
window.__lomCrazy = (function () {
	function sdk() { return window.CrazyGames && window.CrazyGames.SDK; }
	function msg(e) { return String((e && (e.code || e.message)) || e); }
	function settings() {
		try {
			var s = sdk().game.settings || {};
			return JSON.stringify({ muteAudio: !!s.muteAudio, disableChat: !!s.disableChat });
		} catch (e) { return '{}'; }
	}
	return {
		present: function () { return !!sdk(); },
		init: function (ok, err) {
			try { sdk().init().then(function () { ok(String(sdk().environment || '')); }, function (e) { err(msg(e)); }); }
			catch (e) { err(msg(e)); }
		},
		game: function (name) {
			try { sdk().game[name](); return true; }
			catch (e) { console.warn('CrazyGames game.' + name + ':', e); return false; }
		},
		settings: settings,
		listenSettings: function (cb) {
			try { sdk().game.addSettingsChangeListener(function () { cb(settings()); }); } catch (e) {}
		},
		device: function () {
			try { var i = sdk().user.systemInfo; return String((i && i.device && i.device.type) || ''); }
			catch (e) { return ''; }
		},
		ad: function (type, started, finished, error) {
			try {
				sdk().ad.requestAd(type, {
					adStarted: function () { started(); },
					adFinished: function () { finished(); },
					adError: function (e) { error(msg(e)); }
				});
			} catch (e) { error(msg(e)); }
		},
		getItem: function (k) { try { var v = sdk().data.getItem(k); return v == null ? '' : String(v); } catch (e) { return ''; } },
		setItem: function (k, v) { try { sdk().data.setItem(k, v); return true; } catch (e) { return false; } },
		removeItem: function (k) { try { sdk().data.removeItem(k); return true; } catch (e) { return false; } },
		accountAvailable: function () {
			try { return !!sdk().user.isUserAccountAvailable; } catch (e) { return false; }
		},
		getUser: function (ok) {
			try { sdk().user.getUser().then(function (u) { ok(u ? JSON.stringify(u) : ''); }, function () { ok(''); }); }
			catch (e) { ok(''); }
		},
		showAuthPrompt: function (ok) {
			try { sdk().user.showAuthPrompt().then(function (u) { ok(u ? JSON.stringify(u) : ''); }, function () { ok(''); }); }
			catch (e) { ok(''); }
		},
		listenAuth: function (cb) {
			try { sdk().user.addAuthListener(function (u) { cb(u ? JSON.stringify(u) : ''); }); } catch (e) {}
		},
		userToken: function (ok, err) {
			try { sdk().user.getUserToken().then(function (t) { ok(String(t || '')); }, function (e) { err(msg(e)); }); }
			catch (e) { err(msg(e)); }
		}
	};
})();
"""

## The SDK initialised on a CrazyGames page (environment "crazygames"), in the
## QA Tool, or locally ("local": localhost, or ?useLocalSdk=true).
var active := false
## "crazygames", "local", "disabled" (another domain), or "" (no SDK).
var environment := ""
## systemInfo.device.type: "desktop", "tablet", "mobile", or "" (unknown).
var device_type := ""
var mute_audio := false
## CrazyGames accounts are available here (not e.g. in some app contexts).
var user_account_available := false
var disable_chat := false
var ad_playing := false

var _js = null                  # window.__lomCrazy
var _callbacks: Array = []      # JS callbacks that must stay alive
var _ad_callbacks: Array = []   # the current ad's callbacks
var _ad_done := Callable()
var _loading_wanted := false
var _loading_sent := false
var _gameplay_wanted := false
var _gameplay_sent := false


## This is the CrazyGames export (UI rules such as no fullscreen button and no
## external shop apply), whether or not the SDK has finished starting.
static func is_build() -> bool:
	return OS.has_feature("crazygames")


func _ready() -> void:
	if not OS.has_feature("web"):
		return
	JavaScriptBridge.eval(JS_HELPER, true)
	_js = JavaScriptBridge.get_interface("__lomCrazy")
	if _js == null or not bool(_js.present()):
		_js = null
		if is_build():
			push_warning("CrazySDK: crazygames-sdk-v3.js is not loaded (check the CrazyGames preset's Head Include).")
		return
	loading_start()
	_js.init(_keep(_on_init_ok), _keep(_on_init_failed))


func _keep(f: Callable) -> JavaScriptObject:
	var cb := JavaScriptBridge.create_callback(f)
	_callbacks.append(cb)
	return cb


func _on_init_ok(args: Array) -> void:
	environment = str(args[0]) if args.size() > 0 else ""
	if environment == "disabled":
		print("CrazySDK: not on a CrazyGames domain, SDK disabled.")
		return
	active = true
	device_type = str(_js.device())
	user_account_available = bool(_js.accountAvailable())
	_js.listenAuth(_keep(func(a: Array): auth_changed.emit(_user_dict(a))))
	_apply_settings(str(_js.settings()))
	_js.listenSettings(_keep(func(a: Array): _apply_settings(str(a[0]) if a.size() > 0 else "{}")))
	print("CrazySDK: ready (environment %s, device %s)" % [environment, device_type])
	_sync()
	sdk_ready.emit()


func _on_init_failed(args: Array) -> void:
	push_warning("CrazySDK: init failed: %s" % (str(args[0]) if args.size() > 0 else "?"))


func _apply_settings(json: String) -> void:
	var s = JSON.parse_string(json)
	if not s is Dictionary:
		return
	var mute := bool(s.get("muteAudio", false))
	var no_chat := bool(s.get("disableChat", false))
	var changed := mute != mute_audio or no_chat != disable_chat
	mute_audio = mute
	disable_chat = no_chat
	_apply_mute()
	if changed:
		settings_changed.emit()


## muteAudio (and a playing ad) win over the in-game sound settings.
func _apply_mute() -> void:
	var bus := AudioServer.get_bus_index("Master")
	if bus >= 0:
		AudioServer.set_bus_mute(bus, mute_audio or ad_playing)


# ------------------------------------------------------------ game events

func loading_start() -> void:
	_loading_wanted = true
	_sync()


func loading_stop() -> void:
	_loading_wanted = false
	_sync()


## The player is playing (in the world, alive). Safe to call repeatedly.
func gameplay_start() -> void:
	_loading_wanted = false
	_gameplay_wanted = true
	_sync()


## A break in play (dead, disconnected, menus outside the world). Safe to call
## repeatedly.
func gameplay_stop() -> void:
	_gameplay_wanted = false
	_sync()


## Celebration on the site (use sparingly: boss kills, big level-ups).
func happytime() -> void:
	if active:
		_js.game("happytime")


## Sends only changes, in the right order (loading ends before gameplay starts).
func _sync() -> void:
	if not active:
		return
	if _loading_sent != _loading_wanted:
		_loading_sent = _loading_wanted
		_js.game("loadingStart" if _loading_sent else "loadingStop")
	var playing := _gameplay_wanted and not ad_playing
	if _gameplay_sent != playing:
		_gameplay_sent = playing
		_js.game("gameplayStart" if playing else "gameplayStop")


# -------------------------------------------------------------------- ads

## "midgame" or "rewarded". done(shown: bool) runs when the ad is over (or
## straight away when there is no SDK / an ad is already playing). For
## "rewarded", give the reward only when shown is true. Not allowed on Basic
## Launch, and only at natural breaks (CrazyGames ad requirements).
func request_ad(kind: String, done := Callable()) -> void:
	if not active or ad_playing:
		if done.is_valid():
			done.call(false)
		return
	_ad_done = done
	_ad_callbacks = [
		JavaScriptBridge.create_callback(func(_a): _ad_started()),
		JavaScriptBridge.create_callback(func(_a): _ad_ended(true)),
		JavaScriptBridge.create_callback(func(a): _ad_ended(false, str(a[0]) if a.size() > 0 else "")),
	]
	_js.ad(kind, _ad_callbacks[0], _ad_callbacks[1], _ad_callbacks[2])


## Minimum time between two midgame ads (CrazyGames: about every 3 minutes).
const MIDGAME_INTERVAL_MS := 180000
var _last_midgame := -MIDGAME_INTERVAL_MS


## A natural break (e.g. Respawn after dying): shows a midgame ad when ads are
## on ("ads": true in config_build_crazygames.json -- leave it off on Basic
## Launch, where ads aren't allowed) and the last one was long enough ago, then
## calls then(); otherwise calls then() straight away.
func midgame_break(then: Callable) -> void:
	var now := Time.get_ticks_msec()
	if not active or not bool(Config.build.get("ads", false)) or now - _last_midgame < MIDGAME_INTERVAL_MS:
		then.call()
		return
	_last_midgame = now
	request_ad("midgame", func(_shown: bool):
		if then.is_valid():
			then.call())


func _ad_started() -> void:
	ad_playing = true
	_apply_mute()
	_sync()


func _ad_ended(shown: bool, error := "") -> void:
	if error != "":
		print("CrazySDK: no ad (%s)" % error)
	ad_playing = false
	_apply_mute()
	_sync()
	var done := _ad_done
	_ad_done = Callable()
	if done.is_valid():
		done.call(shown)


# ------------------------------------------------------------- data, user

## Data module (string values). "" when there's no SDK or the key is not set.
func data_get(key: String) -> String:
	return str(_js.getItem(key)) if active else ""


func data_set(key: String, value: String) -> bool:
	if not active:
		return false
	if value == "":
		return bool(_js.removeItem(key))
	return bool(_js.setItem(key, value))


## CrazyGames user token (JWT) for the user server to verify
## (userserver/js/user/crazygames.js). done(token: String): "" for players
## not signed in to CrazyGames, or on failure. Ask for a new one each time:
## they're short-lived.
func get_user_token(done: Callable) -> void:
	if not active:
		done.call("")
		return
	var ok := _keep(func(a: Array): _answer(done, str(a[0]) if a.size() > 0 else ""))
	var err := _keep(func(_a: Array): _answer(done, ""))
	_js.userToken(ok, err)


## The signed-in CrazyGames user: done({username, profilePictureUrl}), or
## done({}) for a guest / no SDK.
func get_user(done: Callable) -> void:
	if not active:
		done.call({})
		return
	_js.getUser(_keep(func(a: Array): _answer(done, _user_dict(a))))


## "Log in with CrazyGames" (only when the player asks -- never on its own):
## done(user) as get_user, {} if they closed it.
func show_auth_prompt(done: Callable) -> void:
	if not active or not user_account_available:
		done.call({})
		return
	_js.showAuthPrompt(_keep(func(a: Array): _answer(done, _user_dict(a))))


static func _user_dict(a: Array) -> Dictionary:
	var u = JSON.parse_string(str(a[0])) if a.size() > 0 and str(a[0]) != "" else null
	return u if u is Dictionary else {}


## Calls done(value) unless its object is gone (e.g. the login screen was
## closed while CrazyGames was answering).
static func _answer(done: Callable, value) -> void:
	if done.is_valid():
		done.call(value)
