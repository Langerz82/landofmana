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

class_name MapList
extends RefCounted
## The maps, from res://assets/maps/maplist.json (shared/maps/maplist.json, copied by the sync-assets
## scripts; written by tools/maps/generator/split.py), or the copy the game server pushed (ClientData).

const MAP_INDEX_STRIDE := 100   # map index = map number x 100 + sub-index (see flatten)

var maps: Dictionary = {}       # map index -> file name ("map3", or "map2/map2_0_0" for a part of a split map)
var warps: Array = []           # the map "/warp map2" goes to, for each split map
var areas: Dictionary = {}      # split map part -> [worldX, worldY, w, h]


func load_list() -> void:
	var path := ClientData.maplist_path()   # the game server's pushed copy, else res://assets/maps/maplist.json
	var d = JSON.parse_string(FileAccess.get_file_as_string(path)) if FileAccess.file_exists(path) else null
	if not (d is Dictionary):
		push_error("MapList: cannot read %s" % path)
		return
	if d.get("maps") is Array or d.get("maps") is Dictionary: maps = flatten(d.maps)
	if d.get("warps") is Array: warps = d.warps
	if d.get("areas") is Dictionary: areas = d.areas


## The map index of a map-list file name ("map1/map1_3_1" -> 107), or -1.
func index_of(file_name) -> int:
	for i in maps:
		if maps[i] == file_name:
			return i
	return -1


## maplist.json's "maps" -> {map index: file name}. The list groups each map's files under its name
## ({"map1": ["map1/map1_0_0", ...]}); a file's index is the map's number x 100 + its sub-index
## (map1/map1_3_1 -> 107, map3 -> 300), as on the game server (gameserver map/mapmanager.js). The
## older flat list (["map0", "map1", ...], index = position) still reads.
static func flatten(list) -> Dictionary:
	var out := {}
	if list is Array:
		for i in list.size():
			if str(list[i]) != "":
				out[i] = str(list[i])
	elif list is Dictionary:
		for group in list:
			var num := str(group).trim_prefix("map")
			if not (str(group).begins_with("map") and num.is_valid_int()) or not (list[group] is Array):
				push_error("MapList: group %s is not \"map<number>\": [files]" % group)
				continue
			var files: Array = list[group]
			for sub in mini(files.size(), MAP_INDEX_STRIDE):
				if str(files[sub]) != "":
					out[num.to_int() * MAP_INDEX_STRIDE + sub] = str(files[sub])
	return out
