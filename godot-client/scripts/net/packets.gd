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

class_name Packets
## Reads the game server's messages by field, from the list of what is in each
## (PacketFields). Port of unpack() in shared/js/packets.js, where the list and
## how it is written are explained; tests/shared_rules_test.gd checks that both
## read the same.

class Field:
	var name: String
	var mark := ""          # "$" text, "*" as it is, "#" which of several messages; else a number
	var rest := false
	var optional := false

	func _init(word: String) -> void:
		rest = word.begins_with("...")
		optional = word.ends_with("?")
		name = word.trim_prefix("...").trim_suffix("?")
		if name.right(1) in ["$", "*", "#"]:
			mark = name.right(1)
			name = name.left(-1)

	func read(v):
		match mark:
			"*": return v
			"$": return str(v) if v != null else ""
		return Types.to_int(v)


static var _parsed: Dictionary = {}   # message -> [Field, ...]
static var _names: Dictionary = {}    # type -> message, of those in the list


static func _fields_of(message: String) -> Array:
	if not _parsed.has(message):
		_parsed[message] = Array(PacketFields.FIELDS[message].split(" ")).map(func(word): return Field.new(word))
	return _parsed[message]


## What the server sent after the message's type, by field. An optional field that is
## missing is null. A message that isn't in the list stays the array it was.
static func read(type: int, d: Array):
	if _names.is_empty():
		for listed in PacketFields.FIELDS:
			if not ":" in listed:
				_names[Types.Messages[listed]] = listed
	if not _names.has(type):
		return d
	var message: String = _names[type]
	var fields := _fields_of(message)
	for i in range(mini(fields.size(), d.size())):
		if fields[i].mark == "#":
			var kind := "%s:%d" % [message, Types.to_int(d[i])]
			if PacketFields.FIELDS.has(kind):
				fields = _fields_of(kind)
			break
	var values := {}
	for i in range(fields.size()):
		var f: Field = fields[i]
		var v = d[i] if i < d.size() else null
		if f.rest:
			values[f.name] = d.slice(i).map(f.read)
		else:
			values[f.name] = null if f.optional and v == null else f.read(v)
	return values
