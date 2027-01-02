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

class_name Gamepad
extends CanvasLayer
## Gamepad support (client/js/gamepad/*.js), created by the HUD once the game
## UI is built.
##
##   Left stick / D-pad   walk; in a window, menu or modal: move the selection
##                        (held: repeats every NAV_REPEAT_MS, like the JS
##                        client's 200 ms navigation interval)
##   Right stick          move the cursor
##   A                    interact / attack next to the player; in a window
##                        or modal: press the selected button / slot
##   B                    target the closest enemy; with something open:
##                        close the top window (inventory / bank: deselect the
##                        item first), cancel a modal, close chat, leave the
##                        menu bar; died / error panel: its button
##   X                    mouse click at the cursor (GUI first, then the
##                        world); on a selected item slot: its secondary
##                        action (item_slot.gd)
##   Y (hold)             cursor mode while held: the left stick moves the
##                        cursor instead of the player (gamepad.js navMouse)
##   Select (Back)        select the menu bar / shortcut bar (gamepad.js
##                        mainButtonsActive); Select or B again to leave
##   Start                settings
##   L1 + A / B / X / Y   shortcuts 1-4,  R1 + A / B  shortcuts 5-6 (shown on
##                        the shortcut bar once a gamepad is used)
##   L1 / R1              in the store / craft / auction / looks windows:
##                        previous / next tab
##
## Dropdowns (OptionButton): A opens it; while its list is open the stick /
## D-pad moves through the items, A picks the highlighted item and B closes
## the list without changing anything.
## Number text fields (SpinBox): A starts editing (green frame), then up /
## down increase / decrease the value by its step; B (or A) stops editing.
## Whole-number fields that go to 100 or more (drop / move counts, gold,
## auction prices) are edited digit by digit instead: the number shows with
## leading zeros and one digit selected, left / right pick the digit, up /
## down change it (carrying over, kept within the field's min / max). Not
## editing, the stick / D-pad just moves between fields.
## Sliders: left / right decrease / increase the value (ui_left / ui_right).
## Chat: while chat is open and the gamepad is the input in use, an on-screen
## keyboard shows (OnScreenKeyboard) -- never for keyboard / mouse players,
## and real keyboard / mouse input hides it again. A types the selected key or
## quick phrase, B deletes (on an empty line: closes chat), X space, Y shift,
## L1 / R1 letters / symbols, Start sends, Select closes; the stick stays on it.
## Popups (confirm / notify / "how many?"): while one is open the gamepad
## stays inside it -- the stick only moves between its controls, L1 / R1,
## Select and Start do nothing -- until it's confirmed or cancelled.
## Window scroll bars: the stick can select them (right from the content);
## a selected vertical bar scrolls with up / down (horizontal: left / right),
## faster while held; the other direction moves back into the content.
## Colour picker (ColorPickerButton): while its popup is open the stick /
## D-pad moves between its controls. A on a slider, number box, the colour
## square or the hue strip starts editing it (green frame): the stick changes
## it (faster while held; square: left / right saturation, up / down
## brightness; hue strip: up / down), A again keeps the change, B cancels it
## (back to the colour from before editing). A presses its buttons (RGB / HSV
## modes, eyedropper, swatches) and opens its menus, where A picks and B
## closes. B while not editing closes the picker.
##
## Joypad events are taken here in _input (before the GUI) while in game, and
## the sticks and D-pad are polled in _process, so the GUI never navigates on
## its own from stick noise. A blue frame (gamepad.js setSelectedItem) marks
## the focused control while the gamepad is in use.

var scroll := PadScroll.new()
var fields := PadFields.new()
var dropdown := PadDropdown.new()
var colors := PadColorPicker.new()
var keyboard := PadKeyboard.new()
var cursor := PadCursor.new()

const DEADZONE := 0.25         # gamepad.js ignorezone
const NAV_REPEAT_MS := 200     # gamepad.js resetNavInterval(200)
const HIGHLIGHT := Color(0, 0, 1)
const HIGHLIGHT_EDIT := Color(0, 0.8, 0)   # a SpinBox being changed with up / down
const HIGHLIGHT_WIDTH := 3.0
## Face button -> shortcut slot with L1 held; R1 adds 4 (only A / B fit).
const FACE := {JOY_BUTTON_A: 0, JOY_BUTTON_B: 1, JOY_BUTTON_X: 2, JOY_BUTTON_Y: 3}
const DPAD := [JOY_BUTTON_DPAD_UP, JOY_BUTTON_DPAD_DOWN, JOY_BUTTON_DPAD_LEFT, JOY_BUTTON_DPAD_RIGHT]
const UI_ACTIONS := {
	Types.Orientation.UP: "ui_up", Types.Orientation.DOWN: "ui_down",
	Types.Orientation.LEFT: "ui_left", Types.Orientation.RIGHT: "ui_right",
}
const SHOP_WINDOWS := ["store", "craft", "auction", "looks"]

var hud = null
var world = null
## Menu bar / shortcut bar selected (gamepad.js mainButtonsActive).
var bar_mode := false

var _move_dir := 0     # direction the gamepad is walking the player (0 = none)
var _nav_dir := 0      # held UI navigation direction
var _nav_next := 0     # ms tick of the next repeat
var used := false     # gamepad is the last input used: show the focus frame
var _labels := false   # shortcut bar shows the gamepad buttons (_show_labels)
var _eaten := {}       # button_index -> its press was handled here, so eat the release too
var _held := {}        # button_index -> ui_* action it pressed (released with the button)
var overlay: Control
var _prev_a := false   # A / B held last frame (dropdown lists are polled)
var _prev_b := false
## Joypad events taken out of the ui_* actions while in game (restored on exit).
var _stripped: Dictionary = {}


func _init() -> void:
	for part: GamepadPart in [scroll, fields, dropdown, colors, keyboard, cursor]:
		part.attach(self)


func _ready() -> void:
	layer = 100
	overlay = Control.new()
	overlay.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	overlay.mouse_filter = Control.MOUSE_FILTER_IGNORE
	overlay.draw.connect(_draw_overlay)
	add_child(overlay)
	Input.joy_connection_changed.connect(_on_joy_connection)
	_strip_ui_joypad()


func _exit_tree() -> void:
	for action in _stripped:
		for ev in _stripped[action]:
			InputMap.action_add_event(action, ev)
	_stripped.clear()


## In game every gamepad UI move goes through here (_navigate pushes ui_*
## actions; A / B push ui_accept / ui_cancel). Godot's own joypad entries in
## the ui_* actions would act a second time -- an open dropdown list gets the
## raw D-pad / stick before any script can stop it (double steps, stick noise
## scrolling it) -- so they are taken out while this node exists.
func _strip_ui_joypad() -> void:
	for action in InputMap.get_actions():
		if not str(action).begins_with("ui_"):
			continue
		var removed: Array = []
		for ev in InputMap.action_get_events(action):
			if ev is InputEventJoypadButton or ev is InputEventJoypadMotion:
				removed.append(ev)
				InputMap.action_erase_event(action, ev)
		if not removed.is_empty():
			_stripped[action] = removed


## What to press for a shortcut slot (0-5), as in FACE: "L+A" = L1 + A.
static func shortcut_label(slot: int) -> String:
	return ("L+" if slot < 4 else "R+") + "ABXY"[slot % 4]


func _on_joy_connection(_device: int, _connected: bool) -> void:
	stop_move()
	if not is_active():
		_show_labels(false)


## The buttons on the shortcut bar: from the first press or stick push until no
## gamepad is connected. Not as soon as one is connected, as some keyboards and
## phones report a gamepad that isn't there.
func _show_labels(on: bool) -> void:
	if on == _labels or hud == null or hud.shortcut_bar == null:
		return
	_labels = on
	hud.shortcut_bar.set_pad_labels(on)


func is_active() -> bool:
	return not Input.get_connected_joypads().is_empty()


func game_ready() -> bool:
	return world != null and world.player != null and world.started and world.map_status >= 2 \
		and hud != null and hud.modals != null


# ---------------------------------------------------------------- input

func _input(e: InputEvent) -> void:
	if not (e is InputEventJoypadButton or e is InputEventJoypadMotion):
		# Mouse / keyboard / touch again: hide the focus frame.
		if used and not cursor.pushing and (e is InputEventMouseButton or e is InputEventKey or e is InputEventScreenTouch):
			used = false
			cursor.shown = false
			overlay.queue_redraw()
		return
	if e is InputEventJoypadButton or absf(e.axis_value) > 0.5:
		_show_labels(true)
	if not game_ready():
		return   # login screen etc.: Godot's own ui_* joypad navigation
	used = true
	var vp := get_viewport()
	if e is InputEventJoypadMotion:
		vp.set_input_as_handled()   # sticks are polled in _process
		return
	var b: int = e.button_index
	if b == JOY_BUTTON_A:
		_prev_a = e.pressed   # seen here: not a new press for _edges()
	elif b == JOY_BUTTON_B:
		_prev_b = e.pressed
	if b in DPAD:
		vp.set_input_as_handled()   # polled in _process too
		return
	if not e.pressed:
		if b == JOY_BUTTON_Y:
			cursor.set_nav_mouse(false)   # cursor mode only while Y is held
		if _eaten.get(b, false):
			_eaten[b] = false
			vp.set_input_as_handled()
			if _held.has(b):
				push_action(_held[b], false)
				_held.erase(b)
		return
	if _press(b, e.device):
		_eaten[b] = true
		vp.set_input_as_handled()


## Godot's default ui_accept / ui_cancel have no gamepad buttons, so A / B
## send the actions themselves: pressed now, released with the button.
func _hold(b: int, action: String) -> void:
	_held[b] = action
	push_action(action, true)


func push_action(action: String, pressed: bool) -> void:
	var a := InputEventAction.new()
	a.action = action
	a.pressed = pressed
	get_viewport().push_input(a)


## A button went down. True = handled here (the GUI doesn't see it).
func _press(b: int, device: int) -> bool:
	if keyboard.is_open():
		keyboard.press(b)
		return true
	fields.check()
	var shoulder := Input.is_joy_button_pressed(device, JOY_BUTTON_LEFT_SHOULDER) \
		or Input.is_joy_button_pressed(device, JOY_BUTTON_RIGHT_SHOULDER)
	if _modal_open() and not fields.editing:
		# Nothing behind the popup reacts: no shortcuts, shop tabs, menu bar,
		# settings; A / B act inside it (focus put back there if it got out).
		if shoulder or b in [JOY_BUTTON_LEFT_SHOULDER, JOY_BUTTON_RIGHT_SHOULDER, JOY_BUTTON_BACK, JOY_BUTTON_START]:
			return true
		if (b == JOY_BUTTON_A or b == JOY_BUTTON_B) and not _in_modal(focused()):
			hud.modals.focus_default()
			return true
	if shoulder:
		pass   # L1 / R1 + face button: shortcuts (below)
	elif fields.editing:
		if b == JOY_BUTTON_B or b == JOY_BUTTON_A:
			fields.end()   # stop editing, keep the number
			return true
	elif b == JOY_BUTTON_A and focused() != null and fields.spin_box_of(focused()) != null:
		fields.start(fields.spin_box_of(focused()))   # up / down change it
		return true
	if b == JOY_BUTTON_LEFT_SHOULDER or b == JOY_BUTTON_RIGHT_SHOULDER:
		var w = _shop_window()
		if w:
			w.pad_page(-1 if b == JOY_BUTTON_LEFT_SHOULDER else 1)
		return true
	var l1 := Input.is_joy_button_pressed(device, JOY_BUTTON_LEFT_SHOULDER)
	var r1 := Input.is_joy_button_pressed(device, JOY_BUTTON_RIGHT_SHOULDER)
	if (l1 or r1) and FACE.has(b):
		if _shop_window() == null:
			var slot: int = FACE[b] + (0 if l1 else 4)
			if slot < PlayerData.SHORTCUT_COUNT and hud.shortcut_bar:
				hud.shortcut_bar.press(slot)   # assigns a selected skill / item, else runs it
		return true
	match b:
		JOY_BUTTON_A:
			if not _accept():
				_hold(b, "ui_accept")   # press the focused button / slot
			return true
		JOY_BUTTON_B:
			if not _cancel():
				_hold(b, "ui_cancel")   # Modals closes on ui_cancel
			return true
		JOY_BUTTON_X:
			return _secondary()
		JOY_BUTTON_Y:
			cursor.set_nav_mouse(true)   # until Y is released (_input / _process)
			return true
		JOY_BUTTON_BACK:
			if bar_mode:
				exit_bar()
			else:
				enter_bar()
			return true
		JOY_BUTTON_START:
			hud.toggle_window("settings")
			return true
	return false


func _accept() -> bool:
	var pb: Button = hud.pad_panel_button()
	if pb:
		pb.pressed.emit()
		return true
	var f := focused()
	if f is OptionButton:
		f.show_popup()   # its list then takes A = pick, B = close (_poll_dropdown)
		return true
	if hud.modals.is_open() or f != null:
		return false   # -> ui_accept: its focused button / slot
	if _ui_context():
		_focus_default()
		return true
	world.make_player_interact_next_to()
	return true


func _cancel() -> bool:
	var pb: Button = hud.pad_panel_button()
	if pb:
		pb.pressed.emit()
		return true
	if hud.modals.is_open():
		return false   # -> ui_cancel
	if hud.is_chat_open():
		hud.open_chat(false)
		return true
	if bar_mode:
		exit_bar()
		return true
	var w = top_window()
	if w:
		if not w.pad_cancel():
			w.close()
			_focus_default.call_deferred()   # the next window down, if any
		return true
	var f := focused()
	if f:
		f.release_focus()   # something outside a window had the focus: drop it
		return true
	world.player_target_closest_entity(1)
	return true


func _secondary() -> bool:
	if focused() is ItemSlot and not cursor.nav_mouse:
		return false   # item_slot.gd: X = secondary action
	cursor.click()
	return true


# -------------------------------------------------------------- polling

func _process(delta: float) -> void:
	var pads := Input.get_connected_joypads()
	keyboard.update(not pads.is_empty() and game_ready())
	if pads.is_empty() or not game_ready():
		stop_move()
		_nav_dir = 0
		return
	var ed := _edges(pads)
	if cursor.nav_mouse and not pads.any(func(d): return Input.is_joy_button_pressed(d, JOY_BUTTON_Y)):
		cursor.set_nav_mouse(false)   # Y let go without us seeing the release
	var dpad := _dpad(pads)
	var left := dpad if dpad != Vector2.ZERO else _stick(pads, JOY_AXIS_LEFT_X, JOY_AXIS_LEFT_Y)
	var right := _stick(pads, JOY_AXIS_RIGHT_X, JOY_AXIS_RIGHT_Y)
	var cur := right + (left if cursor.nav_mouse else Vector2.ZERO)
	if cur != Vector2.ZERO:
		used = true
		cursor.move(cur.limit_length(1.0) * PadCursor.CURSOR_SPEED * delta)
	var dir := 0 if cursor.nav_mouse else _to_dir(left)
	if colors.poll(ed, dir):
		stop_move()
		return
	dropdown.handle(ed)
	if bar_mode:
		_check_bar()
	keep_focus()
	if _ui_context():
		stop_move()
		_navigate(dir)
	else:
		_nav_dir = 0
		_set_move(dir)
	if used or cursor.shown:
		overlay.queue_redraw()


func _stick(pads: Array, ax: int, ay: int) -> Vector2:
	var v := Vector2.ZERO
	for d in pads:
		var s := Vector2(Input.get_joy_axis(d, ax), Input.get_joy_axis(d, ay))
		if s.length() > v.length():
			v = s
	return v if v.length() > DEADZONE else Vector2.ZERO


func _dpad(pads: Array) -> Vector2:
	var v := Vector2.ZERO
	for d in pads:
		if Input.is_joy_button_pressed(d, JOY_BUTTON_DPAD_LEFT):
			v.x = -1
		elif Input.is_joy_button_pressed(d, JOY_BUTTON_DPAD_RIGHT):
			v.x = 1
		if Input.is_joy_button_pressed(d, JOY_BUTTON_DPAD_UP):
			v.y = -1
		elif Input.is_joy_button_pressed(d, JOY_BUTTON_DPAD_DOWN):
			v.y = 1
	return v


static func _to_dir(v: Vector2) -> int:
	if v == Vector2.ZERO:
		return 0
	if absf(v.x) > absf(v.y):
		return Types.Orientation.RIGHT if v.x > 0 else Types.Orientation.LEFT
	return Types.Orientation.DOWN if v.y > 0 else Types.Orientation.UP


## A window, modal, panel or the menu bar wants the stick (gamepad.js isDialogOpen).
func _ui_context() -> bool:
	if dropdown.open_list() != null:
		return true
	if bar_mode or hud.modals.is_open() or hud.any_window_open() or hud.is_chat_open():
		return true
	if hud.pad_panel_button() != null:
		return true
	return focused() != null


func focused() -> Control:
	var f := get_viewport().gui_get_focus_owner()
	return f if f != null and f.is_visible_in_tree() else null


# ------------------------------------------------------------- movement

func _set_move(dir: int) -> void:
	if dir == _move_dir:
		return
	var p = world.player if world else null
	if p and _move_dir != 0:
		p.key_input(_move_dir, false)
	_move_dir = dir
	if p and dir != 0:
		p.key_input(dir, true)


func stop_move() -> void:
	if _move_dir == 0:
		return
	if world and world.player:
		world.player.key_input(_move_dir, false)
	_move_dir = 0


# ----------------------------------------------------------- navigation

func _navigate(dir: int) -> void:
	if dir == 0:
		_nav_dir = 0
		scroll.direction = 0
		return
	var sb := focused() as ScrollBar
	if sb and scroll.scrolls_along(sb, dir):
		scroll.step_bar(sb, dir)
		return
	scroll.direction = 0
	scroll.prepare(dir)
	var now := Time.get_ticks_msec()
	if dir != _nav_dir:
		_nav_dir = dir
	elif now < _nav_next:
		return
	_nav_next = now + NAV_REPEAT_MS
	if dropdown.open_list() != null:
		push_action(UI_ACTIONS[dir], true)   # forwarded to the open list
		push_action(UI_ACTIONS[dir], false)
		return
	if keyboard.is_open():
		var kf := focused()
		if kf == null or not keyboard.keys.is_ancestor_of(kf):
			keyboard.keys.first_key().grab_focus()
			return
		var kn := neighbor_in(keyboard.keys, kf, dir)
		if kn:
			kn.grab_focus()
		return
	var f := focused()
	if f == null:
		_focus_default()
		return
	var spin := fields.spin_box_of(f)
	if spin:
		fields.check()
		if fields.editing == spin:
			if fields.by_digit(spin):
				fields.edit_digit(spin, dir)
			elif dir == Types.Orientation.UP or dir == Types.Orientation.DOWN:
				fields.step_value(spin, 1 if dir == Types.Orientation.UP else -1)
			return
	if _modal_open():
		# Only between the popup's own controls (Godot's neighbour search
		# would happily move onto a window behind it).
		if not _in_modal(f):
			hud.modals.focus_default()
			return
		var n := neighbor_in(hud.modals.panel(), f, dir)
		if n:
			n.grab_focus()
		return
	if spin:
		# Not editing: move to the next field (the SpinBox would change its
		# value on ui_up / ui_down and its LineEdit move the caret on
		# ui_left / ui_right).
		var sides := {Types.Orientation.UP: SIDE_TOP, Types.Orientation.DOWN: SIDE_BOTTOM,
			Types.Orientation.LEFT: SIDE_LEFT, Types.Orientation.RIGHT: SIDE_RIGHT}
		var n := f.find_valid_focus_neighbor(sides[dir])
		if n:
			n.grab_focus()
		return
	# ui_* actions: focus neighbours, sliders (left / right change the value),
	# scroll follow...
	push_action(UI_ACTIONS[dir], true)
	push_action(UI_ACTIONS[dir], false)


# ------------------------------------------------------------ dropdowns

## New A / B presses this frame, [a, b] (polled: an open list / popup gets
## the gamepad events itself, not _input).
func _edges(pads: Array) -> Array:
	var a := false
	var b := false
	for d in pads:
		a = a or Input.is_joy_button_pressed(d, JOY_BUTTON_A)
		b = b or Input.is_joy_button_pressed(d, JOY_BUTTON_B)
	var out := [a and not _prev_a, b and not _prev_b]
	_prev_a = a
	_prev_b = b
	return out


# ------------------------------------------------------- chat keyboard

func _modal_open() -> bool:
	return hud != null and hud.modals != null and hud.modals.is_open()


func _in_modal(c: Control) -> bool:
	return c != null and hud.modals.panel().is_ancestor_of(c)


## The closest focusable control under `root` in `dir` from `f`.
func neighbor_in(root: Node, f: Control, dir: int) -> Control:
	var from := f.get_global_rect().get_center()
	var axis := Vector2(1, 0)
	match dir:
		Types.Orientation.LEFT: axis = Vector2(-1, 0)
		Types.Orientation.UP: axis = Vector2(0, -1)
		Types.Orientation.DOWN: axis = Vector2(0, 1)
	var best: Control = null
	var best_score := INF
	for c in root.find_children("*", "Control", true, false):
		if c == f or not c.is_visible_in_tree() or c.focus_mode != Control.FOCUS_ALL:
			continue
		var d: Vector2 = c.get_global_rect().get_center() - from
		var along := d.dot(axis)
		if along <= 1.0:
			continue
		var across := absf(d.dot(Vector2(axis.y, axis.x)))
		var score := along + across * 2.0
		if score < best_score:
			best_score = score
			best = c
	return best


## Shared navigation repeat (first step at once, then every NAV_REPEAT_MS).
func nav_step(dir: int) -> bool:
	if dir == 0:
		_nav_dir = 0
		return false
	var now := Time.get_ticks_msec()
	if dir != _nav_dir:
		_nav_dir = dir
	elif now < _nav_next:
		return false
	_nav_next = now + NAV_REPEAT_MS
	return true


## Focus something sensible: the menu bar in bar mode, else the top window's
## first button / slot (gamepad.js dialogOpen / selectFirstItem).
## A window that makes its buttons again (a shop after buying, the stats after adding a point)
## takes the focus away with the old ones, as a popup does: back to the same place in it.
var _kept_window: GameWindow = null
var _kept_focus: Control = null
var _kept_index := 0


func keep_focus() -> void:
	if not used or bar_mode or _modal_open() or hud.is_chat_open():
		return
	var w := top_window()
	var f := focused()
	if f != null:
		if w != null and f != _kept_focus and w.is_ancestor_of(f):
			_kept_window = w
			_kept_focus = f
			_kept_index = _focusables(w).find(f)
	elif w != null and w == _kept_window:
		var all := _focusables(w)
		if not all.is_empty():
			all[clampi(_kept_index, 0, all.size() - 1)].grab_focus()


func _focusables(w: GameWindow) -> Array:
	return w.find_children("*", "Control", true, false).filter(func(c: Control) -> bool:
		return c.focus_mode == Control.FOCUS_ALL and c.is_visible_in_tree())


func _focus_default() -> void:
	if not game_ready() or hud.modals.is_open():
		return
	if bar_mode:
		var bc: Array = _bar_controls()
		for c in bc:
			if c.is_visible_in_tree():
				c.grab_focus()
				return
		return
	var pb: Button = hud.pad_panel_button()
	if pb:
		pb.grab_focus()
		return
	var w = top_window()
	if w:
		w.focus_first()


## Topmost open window: the one holding focus, else the frontmost.
func top_window() -> GameWindow:
	var f := focused()
	for w in hud.windows.values():
		if w.visible and f != null and w.is_ancestor_of(f):
			return w
	if hud.windows.is_empty():
		return null
	var layer: Node = hud.windows.values()[0].get_parent()
	for i in range(layer.get_child_count() - 1, -1, -1):
		var c := layer.get_child(i)
		if c is GameWindow and c.visible:
			return c
	return null


func _shop_window() -> ShopWindowBase:
	for n in SHOP_WINDOWS:
		var w = hud.window(n)
		if w is ShopWindowBase and w.visible:
			return w
	return null


# -------------------------------------------------------------- bar mode

func _bar_controls() -> Array:
	return hud.pad_bar_controls()


func enter_bar() -> void:
	bar_mode = true
	cursor.set_nav_mouse(false)
	for c in _bar_controls():
		c.focus_mode = Control.FOCUS_ALL
	_focus_default()


func exit_bar() -> void:
	bar_mode = false
	for c in _bar_controls():
		c.focus_mode = Control.FOCUS_NONE   # also drops the focus if it's there


## Leave bar mode once something else takes the focus (a window opened from
## the menu, the chat line...).
func _check_bar() -> void:
	var f := focused()
	if f != null and not (f in _bar_controls()):
		exit_bar()


# --------------------------------------------------------------- drawing

func _draw_overlay() -> void:
	if used:
		var f := focused()
		if f:
			var xf := f.get_global_transform_with_canvas()
			var r := Rect2(xf.origin, f.size * xf.get_scale()).grow(2)
			var editing := fields.editing != null and fields.spin_box_of(f) == fields.editing
			overlay.draw_rect(r, HIGHLIGHT_EDIT if editing else HIGHLIGHT, false, HIGHLIGHT_WIDTH)
	if cursor.shown and not cursor.warps and cursor.position.x >= 0:
		var p := cursor.position
		var arrow := PackedVector2Array([p, p + Vector2(0, 18), p + Vector2(5, 13), p + Vector2(9, 21),
			p + Vector2(12, 20), p + Vector2(8, 12), p + Vector2(14, 12)])
		overlay.draw_colored_polygon(arrow, Color.WHITE)
		arrow.append(p)
		overlay.draw_polyline(arrow, Color.BLACK, 1.5)
