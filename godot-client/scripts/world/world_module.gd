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

class_name WorldModule
extends Node
## One part of what the World does. The JS client splits Game and
## ClientCallbacks over files whose functions are all added to one prototype
## (game/*.js, clientcallback/*.js); here each part is a node under World, freed
## together with it, so its timers and callbacks stop when the player leaves.
## 
## State that several parts share is World's. The most used of it can be read here
## without "world."; to change it, write world.<name>.

var world: World

var client: GameClient:
	get: return world.client
var hud:                        # Hud, or null
	get: return world.hud
var audio:                      # AudioManager
	get: return world.audio
var player: Player:
	get: return world.player
var entities: Dictionary:       # id -> Entity
	get: return world.entities
var current_map: MapData:
	get: return world.current_map
var data: PlayerData:
	get: return world.data
var actions: ItemActions:
	get: return world.actions


func attach(w: World) -> void:
	world = w
	name = (get_script() as Script).get_global_name()
	w.add_child(self)
