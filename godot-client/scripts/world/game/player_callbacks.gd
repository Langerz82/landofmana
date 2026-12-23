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

class_name PlayerCallbacks
extends WorldModule
## The local player entering the world, and the callbacks that tie them to it.
## Port of client/js/game/gamecallbacks.js.


## What the World does when the local player moves, stops, dies, ...
func install() -> void:
	var p := player
	p.key_move_cb = func(sent_move: int):
		# Moving away closes any shop/bank window (hud.close_shop_windows).
		if sent_move != 0 and hud:
			hud.close_shop_windows()
		if sent_move == 0 and not p.freeze:
			world.doors.check_teleport()
		p.send_move(sent_move)
	p.movestop_cb = func():
		if p.key_move:
			return
		# Turned to face another enemy next to the player while fighting one
		# next to it: switch to that one instead of turning back.
		# Facing an NPC / node instead: keep facing it and stop attacking, so
		# the interact key talks to it / harvests it.
		var faced = world.targeting.faced_switch_target()
		if faced != null:
			if world.combat.is_attackable(faced):
				p.set_target(faced)
				world.combat.schedule_attack_retry(0)
			else:
				p.cancel_attack_delay()
			return
		if p.has_target() and p.can_reach_target():
			p.look_at_entity(p.target)
	p.abort_pathing_cb = func(_path, _x, _y):
		if not p.is_stunned:   # the server has stopped us already
			client.send_move_entity(p, 2)
	p.stop_pathing_cb = func(_x, _y):
		if p.is_dead:
			return
		world.doors.check_teleport()
		if p.has_target():
			p.look_at_entity(p.target)
			world.targeting.make_player_interact_next_to()
		if p.has_target() and p.target is Npc:
			world.targeting.make_npc_talk(p.target)
		elif p.has_target() and p.target is StaticEntity and p.target.kind == Types.NODE_CHEST_KIND:
			world.combat.make_player_harvest_entity(p.target)
	p.request_path_cb = func(px: int, py: int):
		var path := world.movement.find_path(p, px, py)
		if path.size() > 1:
			if hud:
				hud.close_shop_windows()
			p.set_orientation(Types.orientation_between(p.x, p.y, int(path[1][0]), int(path[1][1])))
			client.send_move_path(p, path)
			# Path packet sent; start walking it G_MOVE_DELAY later, about when
			# the server receives it (see Updater._update_player_path_movement()).
			p.move_start_at = Time.get_ticks_msec() + Constants.G_MOVE_DELAY
			return path
		return null
	p.death_cb = func():
		p.force_stop()
		var death = GameData.get_sprite("death")
		if death:
			p.set_sprite(death)
		p.current_anim = null
		p.set_animation("death", 150, 1, func():
			p.is_dead = true
			Game.after(1000, func():
				p.dead()
				if hud:
					hud.show_died()))
		if audio:
			audio.fade_out_music()
			audio.play_sound("death")
	p.settarget_cb = func(c, _b):
		if hud:
			hud.set_target(c)
	p.removetarget_cb = func(_id):
		if hud:
			hud.set_target(null)


func respawn_player() -> void:
	player.revive()
	world.init_player(true)
	world.started = true
	client.send_player_revive()
	CrazySDK.gameplay_start()
	if hud:
		hud.update_bars(player)


func on_player_load() -> void:
	if hud:
		hud.on_player_loaded(player)
		hud.update_bars(player)
	# Enter the world on the map WC_PLAYER named: the one they left the game on, or the server's
	# start map (gameserver config.json "start_map").
	world.teleport.teleport_maps(player.map_index)
	player.idle(player.orientation)
	# New players get a few chat tips pointing them at Guide Aria, whose quests teach the rest (the
	# server sends those tips as WC_NOTIFY group "TUTORIAL" -- gameserver tutorial.js).
	# Only for a brand-new character (no exp yet, checked now, before the tips'
	# delay), so they don't come back on every login. Each tip shows in the
	# alarm box too (show_tip), one at a time.
	var exps = player.stats.get("exp", {})
	var brand_new: bool = exps is Dictionary and Types.to_int(exps.get("base", 0)) == 0
	# The legal notice: shown once the map is revealed (legal_notice_once).
	var notice_key := player.ename.to_lower()
	world.tutorial.legal_notice_pending = brand_new and not bool(Config.get_setting("legal_notice", notice_key, false))
	if world.tutorial.legal_notice_pending:
		Config.set_setting("legal_notice", notice_key, true)
	if brand_new and hud:
		var tut_keys := ["TUTORIAL_WELCOME", "TUTORIAL_1", "TUTORIAL_TALK"]
		world.tutorial.cancel_tips()
		for i in range(tut_keys.size()):
			var key: String = tut_keys[i]
			# Kept so talking to the beginner NPC can cancel the ones not shown yet
			# (on_talk_to).
			world.tutorial.show_tip_after(3000 + 6000 * i, key)
