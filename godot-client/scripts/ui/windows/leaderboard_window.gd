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

class_name LeaderboardWindow
extends GameWindow
## Rankings (leaderboardhandler.js). Asks the game server with CW_REQUEST 4;
## WC_LEADERBOARD answers with, per category, the top 100 [name, value] rows
## and this player's own rank and value
## ([[key, [[name, value], ...], myRank, myValue], ...]; see
## gameserver/js/world/leaderboard.js).

const MODES := [["Player level", "xp"], ["PvP kills", "pk"], ["PvP K/D", "pkd"], ["PvP deaths", "pd"]]
const PER_PAGE := 10

var _mode: OptionButton
var _page: SpinBox
var _table: Label
var _data: Dictionary = {}   # key -> {top, rank, value}
## The categories in the list: MODES, then one per achievement ("ach<index>",
## gameserver shared/js/leaderboardrank.js, ranked by its running total), added
## the first time the server sends them and named from lang.json
## ACHIEVEMENTS_<index>_RANKING.
var _modes: Array = MODES.duplicate(true)
var _loaded := false


func _init() -> void:
	super._init("RANKINGS", Vector2(380, 0))


static func available() -> bool:
	return true


func build() -> void:
	_mode = OptionButton.new()
	for m in _modes:
		_mode.add_item(m[0])
	_mode.item_selected.connect(func(_i):
		_page.value = 0
		_render())
	content.add_child(_mode)
	_page = SpinBox.new()
	_page.min_value = 0
	_page.prefix = "Page"
	_page.value_changed.connect(func(_v): _render())
	content.add_child(_page)
	_table = UiStyle.label("", 14)
	content.add_child(_table)


func refresh() -> void:
	if world and world.client:
		world.client.on(Types.Messages.WC_LEADERBOARD, _on_leaderboard)
		world.client.send([Types.Messages.CW_REQUEST, 4])
	_render()


func _on_leaderboard(p: Dictionary) -> void:
	if not (p.categories is Array):
		return
	_data = {}
	for c in p.categories:
		if c is Array and c.size() >= 4 and c[1] is Array:
			_data[str(c[0])] = {"top": c[1], "rank": Types.to_int(c[2]), "value": c[3]}
	_add_achievement_modes()
	_loaded = true
	_page.value = 0
	_render()


func _add_achievement_modes() -> void:
	var nums: Array = []
	for key in _data.keys():
		var k := str(key)
		if k.begins_with("ach") and k.substr(3).is_valid_int():
			nums.append(int(k.substr(3)))
	nums.sort()
	for n in nums:
		var key := "ach%d" % n
		var known := false
		for m in _modes:
			if m[1] == key:
				known = true
				break
		if known:
			continue
		var title := GameData.tr_lang("ACHIEVEMENTS_%d_RANKING" % n)
		if title == "ACHIEVEMENTS_%d_RANKING" % n:
			title = "Achievement %d" % n
		_modes.append([title, key])
		_mode.add_item(title)


func _render() -> void:
	if not _loaded:
		_table.text = "Loading..."
		return
	var cat: Dictionary = _data.get(_modes[maxi(_mode.selected, 0)][1], {})
	var top: Array = cat.get("top", [])
	if top.is_empty():
		_table.text = "No rankings yet."
		return
	var rank := int(cat.get("rank", 0))
	var pages := maxi(1, int(ceil(top.size() / float(PER_PAGE))))
	_page.max_value = pages
	var p := int(_page.value)
	if p <= 0:
		p = (rank - 1) / PER_PAGE + 1 if rank > 0 and rank <= top.size() else 1
	p = clampi(p, 1, pages)
	var lines: Array = []
	for i in range((p - 1) * PER_PAGE, mini(top.size(), p * PER_PAGE)):
		var row: Array = top[i]
		var mark := ">" if i + 1 == rank else " "
		lines.append("%s%d.  %s   %s" % [mark, i + 1, str(row[0]), Types.to_str(row[1])])
	if rank > top.size():
		lines.append("")
		lines.append("Your rank: #%d (%s)" % [rank, Types.to_str(cat.get("value", 0))])
	_table.text = "\n".join(lines)
