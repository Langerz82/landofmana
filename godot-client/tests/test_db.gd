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

class_name TestDb
extends RefCounted
## Just enough of a redis client for the tests to put their character in a known
## state before logging in. Only ever this machine's own test database.

const HOST := "127.0.0.1"
const PORT := 6379


## Sends one command. Its answer as text ("" for nil), or null if there's no redis.
static func command(args: Array):
	var tcp := StreamPeerTCP.new()
	if tcp.connect_to_host(HOST, PORT) != OK:
		return null
	var until := Time.get_ticks_msec() + 2000
	while tcp.get_status() == StreamPeerTCP.STATUS_CONNECTING and Time.get_ticks_msec() < until:
		tcp.poll()
		OS.delay_msec(5)
	if tcp.get_status() != StreamPeerTCP.STATUS_CONNECTED:
		return null
	var out := ("*%d\r\n" % args.size()).to_utf8_buffer()
	for a in args:
		var b := str(a).to_utf8_buffer()
		out += ("$%d\r\n" % b.size()).to_utf8_buffer() + b + "\r\n".to_utf8_buffer()
	tcp.put_data(out)
	var answer := ""
	while not answer.ends_with("\r\n") and Time.get_ticks_msec() < until:
		tcp.poll()
		if tcp.get_available_bytes() > 0:
			answer += tcp.get_utf8_string(tcp.get_available_bytes())
		else:
			OS.delay_msec(5)
	tcp.disconnect_from_host()
	if answer == "" or answer.begins_with("-"):
		push_warning("redis: " + answer)
		return null
	return answer.substr(1).strip_edges()


## Whether the character has been made. null: no redis.
static func has_character(player_name: String):
	var answer = command(["EXISTS", "p:" + player_name])
	return null if answer == null else answer == "1"


## fields: what to change of the character, as userserver stores it. Text and
## numbers as they are, the rest as JSON.
static func change_character(player_name: String, fields: Dictionary) -> bool:
	var args: Array = ["HSET", "p:" + player_name]
	for k in fields:
		args.append(k)
		args.append(JSON.stringify(fields[k]) if fields[k] is Dictionary or fields[k] is Array else str(fields[k]))
	return command(args) != null
