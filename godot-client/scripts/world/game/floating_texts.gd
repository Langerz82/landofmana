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

class_name FloatingTexts
extends WorldModule
## Speech bubbles, and the numbers that float up from entities (World.bubbles and
## World.infos; the Overlay draws them). Port of client/js/renderer/bubble.js,
## infomanager.js and hoveringinfo.js.

const TS := Constants.G_TILESIZE


func bubble(e, text: String) -> void:
	if e == null or text == "":
		return
	world.bubbles[e.id] = {"entity": e, "text": text, "until": Time.get_ticks_msec() + 5000}


func add_info(text: String, px: int, py: int, kind: String, duration: int = 1000) -> void:
	var style := {
		# Level ups rise and fade like exp, in green.
		"levelUp": [Color(0.38, 1, 0.38), 8, 50, 0],
		"minorLevelUp": [Color(0.3, 1, 0.3), 6, 50, 0],
		"inflicted": [Color(1, 0.25, 0.25), 4, 25, 1],
		"received": [Color(1, 0.25, 0.25), 4, 25, 1],
		"healed": [Color(0.38, 1, 0.38), 4, 25, 1],
		"health": [Color(1, 1, 1), 4, 25, 1],
		"crit": [Color(1, 1, 0), 4, 25, 1],
		"experience": [Color(0, 1, 1), 5, 50, 0],
	}
	var st: Array = style.get(kind, style["health"])
	world.infos.append({
		"text": text, "x": float(px), "y": float(py),
		"color": st[0], "size": st[1], "speed": st[2], "effect": st[3],
		"angle": deg_to_rad(randi_range(20, 160)), "opacity": 1.0,
		"start": Time.get_ticks_msec(), "last": 0, "duration": duration,
	})


func update() -> void:
	var t := Time.get_ticks_msec()
	var keep: Array = []
	for info in world.infos:
		if t - info.last > info.speed:
			var dt: int = (t - info.last) if info.last != 0 else 0
			info.last = t
			if info.effect == 0:
				info.y -= 1
			else:
				var sp: float = info.speed / 100.0
				info.y -= sp * sin(info.angle)
				info.x -= sp * cos(info.angle)
			info.opacity -= float(dt) / info.duration
		if t - info.start <= info.duration:
			keep.append(info)
	world.infos = keep
	for id in world.bubbles.keys():
		var b: Dictionary = world.bubbles[id]
		if t > b.until or not is_instance_valid(b.entity):
			world.bubbles.erase(id)


## Green level-up text that rises above the player and fades out (like exp).
## Starts half a tile higher so it doesn't sit on top of the "+N exp" text.
func level_info(text: String, kind := "minorLevelUp", ms := 3500) -> void:
	if player:
		add_info(text, player.x, player.y - (TS >> 1), kind, ms)


## Level-up alert in the alarm box (like quests/achievements) with the
## menu bar's player icon. `icon` overrides it (skill level ups show the
## skill's icon).
func level_alarm(body: String, icon: Texture2D = null) -> void:
	if hud:
		hud.alarm("Level Up!\n" + body, 0, "levelup", icon)
