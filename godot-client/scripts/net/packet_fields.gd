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

class_name PacketFields
## What is in each message the game server sends: a copy of the list in
## shared/js/packets.js, which explains it. Don't change it here:
## client/test/app/sharedrules.test.js writes it. Packets reads messages with it.

const FIELDS := {
	"WC_ERROR": "text$",
	"WC_PLAYERINFO": "base attack defense sword bow hammer axe logging mining",
	"WC_STAT": "stat$ value change",
	"WC_STATINFO": "attack defense health luck free ...bars",
	"WC_LEVELUP": "type$ level exp",
	"WC_ITEMLEVELUP": "slot level exp",
	"WC_TELEPORT_MAP": "map status x y portal",
	"WC_SPAWN": "id type# kind name$ map x y orientation",
	"WC_SPAWN:1": "id type# kind name$ map x y orientation level hp hpMax aggressive sprite0 sprite1",
	"WC_SPAWN:2": "id type# kind name$ map x y orientation level hp hpMax aggressive sprite$?",
	"WC_SPAWN:3": "id type# kind name$ map x y orientation count",
	"WC_SPAWN:4": "id type# kind name$ map x y orientation count",
	"WC_SPAWN:5": "id type# kind name$ map x y orientation npcQuestId sprite$?",
	"WC_SPAWN:6": "id type# kind name$ map x y orientation npcQuestId sprite$?",
	"WC_SPAWN:8": "id type# kind name$ map x y orientation sprite$?",
	"WC_SPAWN:10": "id type# kind name$ map x y orientation level weaponType$ sprite$?",
	"WC_DESPAWN": "id map x y",
	"WC_MOVE": "time map id orientation state speed x y",
	"WC_MOVEPATH": "time map id orientation interrupted speed ...path*",
	"WC_SET_SPRITE": "id sprite0 sprite1",
	"WC_BLOCK_MODIFY": "id action block",
	"WC_DAMAGE": "source target orientation change hp hpMax crit isAttack ...effects",
	"WC_CHANGEPOINTS": "id ...bars",
	"WC_SKILLLOAD": "skill exp",
	"WC_SKILL_XP": "count ...skills",
	"WC_SKILL_CAST": "source skill ...targets",
	"WC_SKILLEFFECTS": "id ...effects",
	"WC_ITEMSLOT": "store count ...items",
	"WC_GOLD": "gold bankGold gems",
	"WC_AUCTIONOPEN": "tab count ...listings*",
	"WC_APPEARANCE": "looks$ ...prices",
	"WC_HARVEST": "id action x y duration?",
	"WC_SPEECH": "id path* vars* delay?",
	"WC_DAILY_TASKS": "secondsLeft tasks*",
	"WC_STORY": "kind#",
	"WC_STORY:1": "kind# mode chapter chapters chapterId$ done total npcQuestId npcKey$ npcName$ level exits* town",
	"WC_STORY:2": "kind# chapter chapterId$ gold",
	"WC_CHAT": "id group$ text$ name$",
	"WC_NOTIFY": "group$ text$ ...vars*",
	"WC_PARTY": "kind#",
	"WC_PARTY:1": "kind# ...members$",
	"WC_PARTY:2": "kind# id name$",
	"WC_GUILD": "kind#",
	"WC_GUILD:1": "kind# id name$ ...members*",
	"WC_GUILD:2": "kind# id name$ inviter$",
	"WC_GUILD:3": "kind# sender$ text$",
	"WC_LEADERBOARD": "categories*",
}
