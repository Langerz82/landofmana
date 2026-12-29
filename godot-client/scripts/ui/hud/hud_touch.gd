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

class_name HudTouch
extends HudPart
## Touch screens: the joystick and the Action / Target buttons.

var joystick: TouchJoystick
var _touch_buttons: Control   # holds the Action and Target touch buttons
const TouchButton := preload("res://scripts/ui/widgets/touch_button.gd")
## Action / Target touch buttons (Settings -> Touch buttons): sizes in HUD units.
const ACTION_BUTTON_RADIUS := 40.0
const TARGET_BUTTON_RADIUS := 26.0
const TOUCH_BUTTONS_SIZE := Vector2(122, 122)


## The joystick and the Action / Target buttons, under the windows (`wlayer`).
func build(root: Control, wlayer: Control) -> void:
	joystick = TouchJoystick.new()
	joystick.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	joystick.direction_changed.connect(func(o): hud.world.joystick_direction(o))
	root.add_child(joystick)
	_build_touch_buttons(root, wlayer)
	root.move_child(joystick, wlayer.get_index())   # under the windows too
	layout()
	set_joystick_visible(bool(Config.get_setting("ui", "joystick", UiStyle.is_mobile())))
	set_touch_buttons_visible(bool(Config.get_setting("ui", "touchbuttons", UiStyle.is_mobile())))


func set_joystick_visible(v: bool) -> void:
	if joystick:
		joystick.visible = v


func set_touch_buttons_visible(v: bool) -> void:
	if _touch_buttons:
		_touch_buttons.visible = v
	layout()   # it lines up with the Action button while that shows


## Action (attack / talk / pick up what you face: Space) and Target (next
## target: T) buttons for the right thumb, under the windows so an open
## window covers them.
func _build_touch_buttons(root: Control, wlayer: Control) -> void:
	_touch_buttons = Control.new()
	_touch_buttons.name = "TouchButtons"
	_touch_buttons.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_touch_buttons.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	var action := TouchButton.new()
	action.radius = ACTION_BUTTON_RADIUS
	action.icon = ShortcutBar.ATTACK_ICON
	action.position = TOUCH_BUTTONS_SIZE - Vector2.ONE * ACTION_BUTTON_RADIUS * 2
	action.triggered.connect(func():
		if hud.world:
			hud.world.make_player_interact_next_to())
	_touch_buttons.add_child(action)
	var target := TouchButton.new()
	target.radius = TARGET_BUTTON_RADIUS
	target.crosshair = true
	target.position = Vector2.ZERO
	target.triggered.connect(func():
		if hud.world:
			hud.world.player_target_closest_entity(1))
	_touch_buttons.add_child(target)
	root.add_child(_touch_buttons)
	root.move_child(_touch_buttons, wlayer.get_index())


## Bottom-right corner, Hud.BAR_MARGIN above the bar docked along the bottom
## edge and left of the bar docked on the right edge (HUD units).
func _layout_touch_buttons() -> void:
	if _touch_buttons == null:
		return
	var vp := hud.ui_size()
	var right := Hud.BAR_MARGIN
	var bottom := Hud.BAR_MARGIN
	for c in [hud.shortcut_bar, hud.menu.bar]:
		if c == null or not c.visible:
			continue
		var r: Rect2 = c.get_rect()
		if r.end.y >= vp.y - Hud.BAR_MARGIN - 1.0:   # along the bottom edge
			bottom = maxf(bottom, vp.y - r.position.y + Hud.BAR_MARGIN)
		elif r.end.x >= vp.x - Hud.BAR_MARGIN - 1.0:   # on the right edge
			right = maxf(right, vp.x - r.position.x + Hud.BAR_MARGIN)
	var sz := TOUCH_BUTTONS_SIZE
	_touch_buttons.offset_right = -right
	_touch_buttons.offset_left = -right - sz.x
	_touch_buttons.offset_bottom = -bottom
	_touch_buttons.offset_top = -bottom - sz.y


## Joystick in the bottom-left corner, Hud.BAR_MARGIN above the top of whichever
## bar sits along the bottom of the screen (shortcut bar or menu row, by the
## shortcut layout). With the touch buttons showing, it is centred on the
## same line as the Action button instead (never closer than Hud.BAR_MARGIN to
## the bottom edge). Measured in HUD units, so the UI scale and
## HudMenu.MENU_BUTTON_SCALE are taken into account.
func layout() -> void:
	_layout_touch_buttons()
	if joystick == null:
		return
	var vp := hud.ui_size()
	var bottom := Hud.BAR_MARGIN
	for c in [hud.shortcut_bar, hud.menu.bar]:
		if c == null or not c.visible:
			continue
		var r: Rect2 = c.get_rect()   # HUD units (children of the scaled root)
		if r.end.y >= vp.y - Hud.BAR_MARGIN - 1.0:   # docked along the bottom edge
			bottom = maxf(bottom, vp.y - r.position.y + Hud.BAR_MARGIN)
	var sz := joystick.get_combined_minimum_size()
	if sz == Vector2.ZERO:
		sz = Vector2(140, 140)
	if _touch_buttons and _touch_buttons.visible:
		# Action button centre, measured up from the bottom edge: the holder's
		# bottom (it sits in the holder's bottom-right corner) plus its radius.
		var action_center := -_touch_buttons.offset_bottom + ACTION_BUTTON_RADIUS
		bottom = maxf(Hud.BAR_MARGIN, action_center - sz.y / 2.0)
	joystick.offset_left = 20
	joystick.offset_right = 20 + sz.x
	joystick.offset_bottom = -bottom
	joystick.offset_top = -bottom - sz.y
