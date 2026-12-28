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

class_name GemShopWindow
extends GameWindow
## STORE button (storehandler.js + #shopDialog): buy gems through the web
## page of the official site. Opens the system browser.

## Only the pack's name is sent: the userserver decides the prices and gems
## (shared/server/gempacks.js). Change them there too, and in the web client's debug.html.
const SKUS := [["2,000 GEMS - $10.00 USD", "GEMS10"], ["6,500 GEMS - $30.00 USD", "GEMS30"],
	["13,500 GEMS - $50.00 USD", "GEMS50"]]

var _user: LineEdit
var _sku: OptionButton
var _gems: Label


func _init() -> void:
	super._init("SHOP", Vector2(420, 0))


func build() -> void:
	var t := UiStyle.label("Please select your username or gift to another username and enter it below.", 13)
	t.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	t.custom_minimum_size = Vector2(380, 0)
	content.add_child(t)
	_user = LineEdit.new()
	_user.max_length = 16
	Types.filter_name_input(_user)
	content.add_child(_user)
	_sku = OptionButton.new()
	for s in SKUS:
		_sku.add_item(s[0])
	content.add_child(_sku)
	content.add_child(UiStyle.button("Checkout", _checkout))
	var n := UiStyle.label("The gems are added as soon as PayPal confirms the payment. Log out and back in to get them.", 12, Color(1, 1, 1, 0.7))
	n.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	n.custom_minimum_size = Vector2(380, 0)
	content.add_child(n)
	_gems = UiStyle.label("", 14, Color(0.6, 1, 1))
	content.add_child(_gems)


func refresh() -> void:
	_user.text = Game.username
	if world and world.data:
		_gems.text = "Gems: %d" % world.data.gems


func _checkout() -> void:
	var base := str(Config.build.get("shopurl", "https://www.landofmana.com/play/paypal.html"))
	var url := "%s?shopUsername=%s&shopSKU=%s" % [base, _user.text.strip_edges().uri_encode(), SKUS[_sku.selected][1]]
	OS.shell_open(url)
