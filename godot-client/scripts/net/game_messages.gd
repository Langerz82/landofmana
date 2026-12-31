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

class_name GameMessages
## Every message the game server sends about the world, and what handles it. To
## add one: its type in core/types.gd (shared/js/gametypes.js), a line here, and
## the function it calls. Each gets what is in the message, by field
## (Packets; a few get an array, see shared/js/packets.js). The messages
## about the connection itself are GameClient's own; WC_LEADERBOARD is handled
## by the rankings window. Port of client/js/gameclient/gamemessages.js.

static func for_world(world: World) -> Dictionary:
	var M := Types.Messages
	var c := world.callbacks
	return {
		# the player
		M.WC_PLAYER: c.player_state.on_player,
		M.WC_PLAYERINFO: c.player_state.on_player_info,
		M.WC_STAT: c.player_state.on_stat,
		M.WC_STATINFO: c.player_state.on_stat_info,
		M.WC_LEVELUP: c.player_state.on_level_up,
		M.WC_ITEMLEVELUP: c.player_state.on_item_level_up,

		# maps and entities
		M.WC_TELEPORT_MAP: c.map.on_teleport_map,
		M.WC_SPAWN: c.spawn.on_spawn,
		M.WC_DESPAWN: c.spawn.on_despawn,
		M.WC_MOVE: c.movement.on_entity_move,
		M.WC_MOVEPATH: c.movement.on_entity_move_path,
		M.WC_SET_SPRITE: c.updates.on_set_sprite,
		M.WC_BLOCK_MODIFY: c.updates.on_block_modify,

		# combat and skills
		M.WC_DAMAGE: c.combat.on_damage,
		M.WC_CHANGEPOINTS: c.combat.on_change_points,
		M.WC_SKILLLOAD: c.skills.on_skill_load,
		M.WC_SKILL_XP: c.skills.on_skill_xp,
		M.WC_SKILL_CAST: c.skills.on_skill_cast,
		M.WC_SKILLEFFECTS: c.skills.on_skill_effects,

		# items and shops
		M.WC_ITEMSLOT: c.inventory.on_item_slot,
		M.WC_GOLD: c.inventory.on_gold,
		M.WC_AUCTIONOPEN: world.data.apply_auction,
		M.WC_APPEARANCE: world.data.apply_appearances,
		M.WC_HARVEST: c.inventory.on_harvest,

		# quests
		M.WC_QUEST: c.quest.on_quest,
		M.WC_ACHIEVEMENT: c.quest.on_achievement,
		M.WC_DAILY_TASKS: c.quest.on_daily_tasks,
		M.WC_STORY: c.quest.on_story,
		M.WC_SPEECH: c.quest.on_speech,

		# other players
		M.WC_CHAT: c.social.on_chat,
		M.WC_NOTIFY: c.social.on_notify,
		M.WC_PARTY: c.social.on_party,
		M.WC_GUILD: c.social.on_guild,
	}
