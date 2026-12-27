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
## Game.after(): runs what it's given after the delay, unless it was cancelled or
## the object it belongs to is gone.
## Run: godot --headless res://tests/delay_test.tscn

var ran: Array = []


class Part:
	extends Node
	var label := ""
	var ran: Array

	func after_lambda() -> void:
		Game.after(100, func(): _run())

	func after_method() -> Variant:
		return Game.after(100, _run)

	func _run() -> void:
		ran.append(label)


func part(label: String) -> Part:
	var p := Part.new()
	p.label = label
	p.ran = ran   # the same array
	add_child(p)
	return p


func _ready() -> void:
	part("lambda").after_lambda()
	part("method").after_method()
	part("cancelled").after_method().cancel()
	for i in 50:
		var gone := part("freed")
		gone.after_lambda()
		gone.after_method()
		gone.free()
	# Something else in the freed objects' memory.
	for i in 200:
		part("other")
	await get_tree().create_timer(0.5).timeout
	ran.sort()
	var ok := ran == ["lambda", "method"]
	print("PASS" if ok else "FAIL", " delays ran: ", ran)
	get_tree().quit(0 if ok else 1)
