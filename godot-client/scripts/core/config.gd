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
## Port of client/js/config.js. Loads res://assets/config/config_build.json
## (config_build_live.json in release exports). The server's host and port
## always come from that file, so changing it reaches every player; --server=
## on the command line overrides them for that session only.

const BUILD_PATH := "res://assets/config/config_build.json"
## Used instead of BUILD_PATH in release (production) exports, the CrazyGames
## one included; falls back to BUILD_PATH if it's missing. Debug builds (editor,
## debug exports) use BUILD_PATH. Its "accountlogin" / "ads" keys are only read
## in the CrazyGames build.
const LIVE_PATH := "res://assets/config/config_build_live.json"
const SETTINGS_PATH := "user://settings.cfg"

var build: Dictionary = {
	"host": "127.0.0.1",
	"port": 1340,
	"protocol": "http",
	"debug": 0,
	"version": 104,
}

var settings := ConfigFile.new()
## Host / port given with --server= for this session only; "" / 0 = the
## config build file's "host" / "port".
var session_host := ""
var session_port := 0
var log_packets := false   # print every packet (--log-packets, or "debug": 1 in config_build.json)


func _ready() -> void:
	var path := BUILD_PATH
	if not OS.is_debug_build() and FileAccess.file_exists(LIVE_PATH):
		path = LIVE_PATH
	var text := FileAccess.get_file_as_string(path)
	if text != "":
		var parsed = JSON.parse_string(text)
		if parsed is Dictionary:
			build.merge(parsed, true)
	else:
		push_warning("Config: could not read %s, using defaults" % path)
	settings.load(SETTINGS_PATH)
	# Older builds saved the host / port typed on the login screen, which then
	# overrode the config build file's on every later run -- drop them so the
	# build's server is used.
	if settings.has_section("server"):
		settings.erase_section("server")
		settings.save(SETTINGS_PATH)
	# "debug": 1 in config_build.json turns on all debug logging.
	if is_debug():
		log_packets = true
	# Command line override: --server=host:port
	for arg in OS.get_cmdline_user_args():
		if arg == "--log-packets":
			log_packets = true
		if arg.begins_with("--server="):
			var hp := arg.substr(9).split(":")
			# In-memory only (not saved): this session only.
			session_host = hp[0]
			if hp.size() > 1:
				session_port = int(hp[1])


func get_host() -> String:
	if session_host != "":
		return session_host
	return str(build.get("host", "127.0.0.1"))


func get_port() -> int:
	if session_port > 0:
		return session_port
	return int(build.get("port", 1340))


func get_protocol() -> String:
	return str(build.get("protocol", "http"))


func get_version() -> int:
	return int(build.get("version", 0))


## Where players get a new client build: config_build.json's "updatepage-android"
## on Android, else its "updatepage" ("" if there's none for this platform).
func get_update_page() -> String:
	if OS.has_feature("crazygames"):
		return ""   # no links out of the game on CrazyGames (reloading the page updates it)
	var keys := ["updatepage-android", "updatepage"] if OS.get_name() == "Android" else ["updatepage"]
	for key in keys:
		var url := str(build.get(key, "")).strip_edges()
		if url != "":
			return url
	return ""


## Opens the update page. On Android a Google Play link
## (https://play.google.com/store/apps/details?id=...) opens straight in the Play
## Store app (market://details?id=...), falling back to the link itself.
func open_update_page() -> bool:
	var url := get_update_page()
	if url == "":
		return false
	if OS.get_name() == "Android":
		var marker := "play.google.com/store/apps/details?"
		var at := url.find(marker)
		if at >= 0 and OS.shell_open("market://details?" + url.substr(at + marker.length())) == OK:
			return true
	return OS.shell_open(url) == OK


## CrazyGames: "accountlogin": false (the default there) offers guest play only --
## no own username/password login, account creation or "Save account", as their
## account rules require until CrazyGames accounts are verified on the server
## (user module getUserToken()). Everywhere else accounts are always on.
func account_login_allowed() -> bool:
	if not OS.has_feature("crazygames"):
		return true
	return bool(build.get("accountlogin", false))


## Privacy Policy page (config_build.json "privacyurl"): Settings -> Privacy Policy,
## and the notice new players get the first time they enter the world.
func get_privacy_url() -> String:
	return str(build.get("privacyurl", "https://www.landofmana.com/play/privacy.html"))


func open_privacy_policy() -> void:
	OS.shell_open(get_privacy_url())


## Terms of Service page (config_build.json "termsurl"): Settings -> Terms of
## Service, the agreement lines on the login screen and the first-entry notice.
func get_terms_url() -> String:
	return str(build.get("termsurl", "https://www.landofmana.com/play/terms.html"))


func open_terms() -> void:
	OS.shell_open(get_terms_url())


## The copyright holder's GitHub page (the login screen footer's "Langerz82").
const GITHUB_URL := "https://github.com/Langerz82"
## The game's source code (the login screen footer's "Open source (GPLv3)").
const SOURCE_URL := "https://github.com/Langerz82/landofmana"


## Opens a "terms" / "privacy" / "github" / "source" link of a legal_label (meta_clicked).
func open_legal_link(meta) -> void:
	match str(meta):
		"privacy":
			open_privacy_policy()
		"github":
			OS.shell_open(GITHUB_URL)
		"source":
			OS.shell_open(SOURCE_URL)
		_:
			open_terms()


## A small centred line of text whose [url=terms] / [url=privacy] / [url=github]
## links open the Terms of Service / Privacy Policy / GitHub page (login screen
## agreement notice and footer).
func legal_label(bbcode: String, width := 320.0) -> RichTextLabel:
	var l := RichTextLabel.new()
	l.bbcode_enabled = true
	l.fit_content = true
	l.scroll_active = false
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.custom_minimum_size = Vector2(width, 0)
	l.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	l.add_theme_font_size_override("normal_font_size", 13)
	l.modulate = Color(1, 1, 1, 0.85)
	l.text = "[center]" + bbcode + "[/center]"
	l.meta_clicked.connect(func(meta): Config.open_legal_link(meta))
	return l


func is_debug() -> bool:
	return int(build.get("debug", 0)) != 0


func get_setting(section: String, key: String, default_value = null):
	return settings.get_value(section, key, default_value)


func set_setting(section: String, key: String, value) -> void:
	settings.set_value(section, key, value)
	settings.save(SETTINGS_PATH)


func user_server_url() -> String:
	return "%s://%s:%d/" % [get_protocol(), get_host(), get_port()]
