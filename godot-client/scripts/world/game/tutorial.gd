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

class_name Tutorial
extends WorldModule
## What a new player is told: the legal notice, the welcome tips that send them
## to the beginner NPC, and the server's tutorial tips. Port of showTutorialTip()
## in client/js/game/gameui.js.

## The beginner NPC (gameserver/data/maps/map1/entity.json), whom the welcome
## tips point new players to. Same in the web client (gameui.js).
const GUIDE_NAME := "Guide Aria"

## Set on entering the world (PlayerCallbacks.on_player_load) for a brand-new character (0 exp,
## like the welcome tutorial tips) -- a new account's first login -- that hasn't
## had the notice on this device yet (user://settings.cfg [legal_notice]
## <name> = true), so logging in again before earning exp doesn't repeat it.
var legal_notice_pending := false
## The welcome tips waiting to show (Game.after delays).
var _tip_delays: Array = []


## Once the map is revealed after entering the world: a notice that playing
## means agreeing to the Terms of Service and Privacy Policy (also CrazyGames'
## user-consent requirement: the servers keep chat and connection logs), with
## both links in the chat log, and a password-safety tip. Not a blocking pop-up.
func legal_notice_once() -> void:
	if hud == null or not legal_notice_pending:
		return
	legal_notice_pending = false
	var info := Color(0.7, 0.85, 1.0)
	# Texts from shared/data/lang.json (LEGAL_*). On screen (also when CrazyGames
	# hides chat) and in the chat log with the links.
	hud.announce(_legal_text("LEGAL_NOTICE_SHORT", "By playing you agree to our Terms of Service and Privacy Policy (Menu >> Settings)"), 8000)
	hud.add_chat("", _legal_text("LEGAL_NOTICE", "By playing you agree to our Terms of Service and Privacy Policy."), info)
	hud.add_chat("", _legal_text("LEGAL_TERMS", "Terms of Service: {0}", [Config.get_terms_url()]), info)
	hud.add_chat("", _legal_text("LEGAL_PRIVACY", "Privacy Policy: {0}", [Config.get_privacy_url()]), info)
	var safety := _legal_text("LEGAL_SAFETY", "")
	if safety != "":
		hud.add_chat("", safety, info)


## A lang.json text, or `fallback` when the cached shared data is older than
## that key (GameData.tr_lang then gives back the key itself).
func _legal_text(key: String, fallback: String, args = null) -> String:
	var text := GameData.tr_lang(key)
	if text == key:
		text = fallback
	return Types.format(text, args) if args != null else text


## Shows a welcome tip in `ms`, unless cancel_tips() comes first.
func show_tip_after(ms: int, key: String) -> void:
	_tip_delays.append(Game.after(ms, func(): show_tip(key, true)))


func cancel_tips() -> void:
	for d in _tip_delays:
		if d:
			d.cancel()
	_tip_delays.clear()


## A conversation with `entity` started (show_dialogue): if it's the beginner
## NPC, the welcome is done -- take away the welcome alert (showing or waiting)
## and the welcome tips not shown yet, which tell the player to go and find her.
func on_talk_to(entity) -> void:
	if entity == null or str(entity.ename) != GUIDE_NAME:
		return
	if hud:
		hud.remove_alarms("welcome")
	cancel_tips()


## One tutorial tip (a lang.json key): shown in the alarm box, like an achievement, so it can't be
## missed, and as a yellow "[TUTORIAL]: ..." chat line, to read again later. Same in the web client
## (gameui.js showTutorialTip). Phones and tablets get the "<key>_TOUCH" version when there is one
## (Quest.lang_variant).
## `welcome`: one of the welcome tips for a character with 0 exp (see the tips on entering the
## world), which point to Guide Aria -- tagged "welcome", so talking to her takes away the ones
## still waiting (on_talk_to). The first one is titled "Welcome!". The server's tips (quest
## steps, gameserver tutorial.js) are tagged "tutorial".
func show_tip(key: String, welcome := false) -> void:
	if hud and is_instance_valid(hud):
		var lang_key := key
		if Quest.is_touch_ui() and GameData.lang.has(key + "_TOUCH"):
			lang_key += "_TOUCH"
		var text := GameData.tr_lang(lang_key)
		hud.add_game_notification("[" + GameData.tr_lang("TUTORIAL") + "]", text)
		var title_key := "TUTORIAL_WELCOME_TITLE" if key == "TUTORIAL_WELCOME" else "TUTORIAL_TIP_TITLE"
		var title := GameData.tr_lang(title_key)
		if title == title_key:   # cached shared data older than this key
			title = "Welcome!" if key == "TUTORIAL_WELCOME" else "Tutorial"
		hud.alarm(title + "\n" + text, _alarm_ms(text), "quest", null, "welcome" if welcome else "tutorial")


## How long a tutorial tip stays in the alarm box: long enough to read it (about 15 characters a
## second), 5 to 12 seconds.
func _alarm_ms(text: String) -> int:
	return clampi(2000 + text.length() * 65, 5000, 12000)
