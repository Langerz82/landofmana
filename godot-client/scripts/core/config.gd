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
## Port of client/js/config.js. Loads res://assets/config/config_build.json and
## lets the player override host/port. The host always starts as
## config_build.json's "host" -- a host typed on the login screen (or given with
## --server=) is used for that session only, so changing config_build.json's
## host reaches every player. The port is saved to user://settings.cfg.

const BUILD_PATH := "res://assets/config/config_build.json"
const SETTINGS_PATH := "user://settings.cfg"
## Merged over BUILD_PATH in the CrazyGames export (custom feature "crazygames"):
## the live server, and CrazyGames-only switches ("accountlogin").
const CRAZYGAMES_PATH := "res://assets/config/config_build_crazygames.json"

var build: Dictionary = {
	"host": "127.0.0.1",
	"port": 1340,
	"protocol": "http",
	"debug": 0,
	"version": 104,
}

var settings := ConfigFile.new()
## Host typed on the login screen (set_server) or given with --server= for this
## session only; "" = config_build.json's "host".
var session_host := ""
var log_packets := false   # print every packet (--log-packets, or "debug": 1 in config_build.json)


func _ready() -> void:
	var text := FileAccess.get_file_as_string(BUILD_PATH)
	if text != "":
		var parsed = JSON.parse_string(text)
		if parsed is Dictionary:
			build.merge(parsed, true)
	else:
		push_warning("Config: could not read %s, using defaults" % BUILD_PATH)
	if OS.has_feature("crazygames"):
		var crazy = JSON.parse_string(FileAccess.get_file_as_string(CRAZYGAMES_PATH))
		if crazy is Dictionary:
			build.merge(crazy, true)
		else:
			push_warning("Config: could not read %s" % CRAZYGAMES_PATH)
	settings.load(SETTINGS_PATH)
	# Older builds saved the typed host, which then overrode config_build.json's
	# host on every later run -- drop it so the build's host is used.
	if settings.has_section_key("server", "host"):
		settings.erase_section_key("server", "host")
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
			# In-memory only (not saved) so it wins over saved settings.
			session_host = hp[0]
			if hp.size() > 1:
				settings.set_value("server", "port", int(hp[1]))


func get_host() -> String:
	if session_host != "":
		return session_host
	return str(build.get("host", "127.0.0.1"))


func get_port() -> int:
	return int(settings.get_value("server", "port", build.get("port", 1340)))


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


func is_debug() -> bool:
	return int(build.get("debug", 0)) != 0


## Login screen's Connect: the host is kept for this session only (see
## session_host); the port is saved.
func set_server(host: String, port: int) -> void:
	session_host = host
	settings.set_value("server", "port", port)
	settings.save(SETTINGS_PATH)


func get_setting(section: String, key: String, default_value = null):
	return settings.get_value(section, key, default_value)


func set_setting(section: String, key: String, value) -> void:
	settings.set_value(section, key, value)
	settings.save(SETTINGS_PATH)


func user_server_url() -> String:
	return "%s://%s:%d/" % [get_protocol(), get_host(), get_port()]
