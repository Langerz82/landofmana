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

class_name ClientCallbacks
extends WorldModule
## What the game server's messages do, by subject (net/game_messages.gd says
## which function each one goes to). Port of
## client/js/clientcallback/clientcallbacks.js.

var map := MapCallbacks.new()
var spawn := SpawnCallbacks.new()
var movement := MovementCallbacks.new()
var combat := CombatCallbacks.new()
var player_state := PlayerStateCallbacks.new()
var quest := QuestCallbacks.new()
var inventory := InventoryCallbacks.new()
var skills := SkillCallbacks.new()
var social := SocialCallbacks.new()
var updates := UpdateCallbacks.new()


func attach(w: World) -> void:
	super(w)
	for part: WorldModule in [map, spawn, movement, combat, player_state, quest,
			inventory, skills, social, updates]:
		part.attach(w)
