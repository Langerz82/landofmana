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

class_name UiStyle
## Shared look of the in-game windows (replaces the CSS of the JS client).
## Menu/button colours are user settings (settingshandler.js menucolor/buttoncolor).

const KOMIKA := preload("res://assets/fonts/KOMIKAH.ttf")
const ITEM_BG := preload("res://assets/img/3/misc/itembackground.png")
const MENU_ICONS := preload("res://assets/img/common/menuicons.png")

const DEFAULT_PANEL_BORDER := "#38A7DF"
const DEFAULT_PANEL_BG := "#0F0D1AEB"   # RGBA; the alpha is the windows' opacity

static var menu_color := Color("#38A7DF")
static var button_color := Color("#F7B132")
static var panel_border := Color(DEFAULT_PANEL_BORDER)   # Settings -> Panel border
static var panel_bg := Color(DEFAULT_PANEL_BG)           # Settings -> Panel background
const DEFAULT_FONT_SCALE := 1.25   # font size scale used until the player picks one
const MOBILE_FONT_SCALE := 1.25    # font size scale on phones / tablets until the player picks one
static var font_scale := DEFAULT_FONT_SCALE   # Settings -> Font size: 1 = normal, >1 bigger, <1 smaller
const FONT_SCALE_MIN := 0.5
const FONT_SCALE_MAX := 2.0
## UI scale used until the player picks one (and after a screen orientation
## change): the screen's shorter side divided by this many pixels, so the HUD
## takes about the same share of any screen (default_ui_scale()).
const UI_SCALE_REF_SIDE := 600.0
const DEFAULT_UI_SCALE := 1.0   # only until the screen size is known
## Phones / tablets: UI scale until the player picks one (mobile_ui_scale()).
const MOBILE_UI_SCALE := 1.4
## ...but never so big that the screen's shorter side is less than this many
## HUD units (the vertical shortcut bar and the windows must still fit).
const MOBILE_MIN_HUD_SIDE := 420.0
## Bumped when the mobile default changes: saved scales from older versions
## are replaced by the new default once.
const MOBILE_SCALE_VERSION := 3
const TABLET_MIN_DP := 600.0      # shortest screen side (in dp / CSS px) from which a mobile device counts as a tablet
static var ui_scale := DEFAULT_UI_SCALE   # Settings -> UI scale: size of the whole HUD (panels, windows, icons)
const UI_SCALE_MIN := 0.5
const UI_SCALE_MAX := 3.0
## Width of every scroll bar in the game (height for horizontal ones), wide
## enough to grab with a finger on a phone. Applied to every ScrollBar as it
## enters the tree (install_font_scaling()).
const SCROLLBAR_WIDTH := 16
const _SCROLLBAR_STYLES := ["scroll", "scroll_focus", "grabber", "grabber_highlight", "grabber_pressed"]
static var _scrollbar_style_cache := {}
## Below this on-screen size (x normal) HUD text stops shrinking with the UI
## scale: at UI scale 0.5 the panels are half size but the text is 0.8x.
const MIN_UI_TEXT_SCALE := 0.8
const BASE_FONT_SIZE := 16        # Godot's default size for controls without an override
const FONT_SIZE_KEYS := ["font_size", "normal_font_size", "bold_font_size",
	"italics_font_size", "bold_italics_font_size", "mono_font_size"]
static var _font_hooked := false
const FONT_KEYS := ["font", "normal_font", "bold_font", "italics_font", "bold_italics_font", "mono_font"]
static var _hud_root: Control = null        # the scaled HUD root (Settings -> UI scale)
static var _hud_fonts := {}                  # original FontFile -> HUD copy


static func load_settings() -> void:
	menu_color = Color(str(Config.get_setting("ui", "menucolor", "#38A7DF")))
	button_color = Color(str(Config.get_setting("ui", "buttoncolor", "#F7B132")))
	panel_border = Color(str(Config.get_setting("ui", "panelborder", DEFAULT_PANEL_BORDER)))
	panel_bg = Color(str(Config.get_setting("ui", "panelbg", DEFAULT_PANEL_BG)))
	font_scale = clampf(float(Config.get_setting("ui", "fontscale", default_font_scale())), FONT_SCALE_MIN, FONT_SCALE_MAX)
	if is_mobile() and int(Config.get_setting("ui", "uiscalever", 1)) < MOBILE_SCALE_VERSION:
		Config.set_setting("ui", "uiscale", default_ui_scale())
		Config.set_setting("ui", "uiscalever", MOBILE_SCALE_VERSION)
	ui_scale = clampf(float(Config.get_setting("ui", "uiscale", default_ui_scale())), UI_SCALE_MIN, UI_SCALE_MAX)


## Font size scale used until the player picks one.
static func default_font_scale() -> float:
	return MOBILE_FONT_SCALE if is_mobile() else DEFAULT_FONT_SCALE


## UI scale used until the player picks one, and set again when the screen
## orientation changes (hud.gd): the smaller of the screen width and height
## divided by UI_SCALE_REF_SIDE, rounded down to a multiple of 0.05, within
## UI_SCALE_MIN..MAX. At 650: 1024 x 768 -> 1.15, 1920 x 1080 or a
## 1080 x 2400 phone -> 1.65. On phones / tablets: mobile_ui_scale().
static func default_ui_scale() -> float:
	if is_mobile():
		return mobile_ui_scale()
	var vp := screen_size()
	var side := minf(vp.x, vp.y)
	if side <= 0.0:
		return DEFAULT_UI_SCALE
	# The small epsilon keeps exact steps (e.g. 1300 / 650 = 2.0) from flooring
	# to the step below through float error.
	var s := floorf(side / UI_SCALE_REF_SIDE / 0.05 + 0.0001) * 0.05
	return clampf(snappedf(s, 0.01), UI_SCALE_MIN, UI_SCALE_MAX)


## Phones / tablets: MOBILE_UI_SCALE, capped so the shorter screen side
## keeps at least MOBILE_MIN_HUD_SIDE HUD units; rounded down to 0.05.
static func mobile_ui_scale() -> float:
	var s := MOBILE_UI_SCALE
	var vp := screen_size()
	var side := minf(vp.x, vp.y)
	if side > 0.0:
		s = minf(s, side / MOBILE_MIN_HUD_SIDE)
	s = floorf(s / 0.05 + 0.0001) * 0.05
	return clampf(snappedf(s, 0.01), UI_SCALE_MIN, UI_SCALE_MAX)


## The part of the viewport (size `vp`, in pixels) clear of camera cutouts,
## rounded corners and the gesture bar, on Android / iOS. The whole viewport
## elsewhere, or when the OS reports nothing useful.
static func safe_area_rect(vp: Vector2) -> Rect2:
	var full := Rect2(Vector2.ZERO, vp)
	if not OS.has_feature("mobile"):
		return full
	var sa := Rect2(DisplayServer.get_display_safe_area())
	var wpos := Vector2(DisplayServer.window_get_position())
	var wsize := Vector2(DisplayServer.window_get_size())
	if sa.size.x <= 0.0 or sa.size.y <= 0.0 or wsize.x <= 0.0 or wsize.y <= 0.0:
		return full
	var k := vp / wsize   # window pixels -> viewport pixels
	var tl := (sa.position - wpos).max(Vector2.ZERO) * k
	var br := ((wpos + wsize) - sa.end).max(Vector2.ZERO) * k
	var r := Rect2(tl, vp - tl - br)
	# Ignore nonsense (a safe area that leaves less than half the screen).
	if r.size.x < vp.x * 0.5 or r.size.y < vp.y * 0.5:
		return full
	return r


## Size of the game's screen (the main window / browser canvas) in pixels.
static func screen_size() -> Vector2:
	var ml := Engine.get_main_loop()
	if ml is SceneTree and (ml as SceneTree).root:
		return (ml as SceneTree).root.get_visible_rect().size
	return Vector2(DisplayServer.window_get_size())


## Device pixel ratio: physical pixels per logical (CSS / dp / pt) pixel.
## Browser: window.devicePixelRatio. macOS / iOS / Wayland: the screen scale.
## Android: dpi / 160. Windows: dpi / 96. Otherwise 1.
static func device_pixel_ratio() -> float:
	var r := 1.0
	if OS.has_feature("web"):
		r = float(JavaScriptBridge.eval("window.devicePixelRatio || 1", true))
	else:
		r = DisplayServer.screen_get_scale()
		if r <= 1.0:
			var dpi := DisplayServer.screen_get_dpi()
			if dpi > 0 and OS.has_feature("android"):
				r = dpi / 160.0
			elif dpi > 0 and OS.has_feature("windows"):
				r = dpi / 96.0
	if is_nan(r) or r <= 0.0:
		return 1.0
	return r


## Shortcut bar style used until the player picks one (UI Settings -> Shortcuts).
static func default_shortcut_style() -> String:
	return "vertical-desc" if is_mobile() else "horizontal-asc"


## The shortcut bar style in use: the setting (UI Settings -> Shortcuts), or
## default_shortcut_style() until the player picks one (vertical-desc on
## phones / tablets).
static func shortcut_style() -> String:
	return str(Config.get_setting("ui", "shortcutstyle", default_shortcut_style()))


static func is_mobile() -> bool:
	# CrazyGames: the SDK's systemInfo decides (their requirements: don't guess
	# mobile controls from the browser / touch support).
	var dt := _crazy_device_type()
	if dt != "":
		return dt == "mobile" or dt == "tablet"
	return OS.has_feature("mobile") or OS.has_feature("web_android") or OS.has_feature("web_ios")


## CrazySDK.device_type ("desktop", "tablet", "mobile"), "" when unknown.
static func _crazy_device_type() -> String:
	var tree := Engine.get_main_loop() as SceneTree
	var sdk = tree.root.get_node_or_null("CrazySDK") if tree else null
	return str(sdk.device_type) if sdk else ""


## Tablet: a mobile device whose shortest screen side is at least
## TABLET_MIN_DP (Android's "sw600dp" rule). In a browser the screen size in
## CSS px is used; an iPad's Safari reports itself as a Mac, so a "Mac" with
## a multi-touch screen counts too.
static func is_tablet() -> bool:
	var dt := _crazy_device_type()
	if dt != "":
		return dt == "tablet"
	if OS.has_feature("web"):
		if not (is_mobile() or OS.has_feature("web_macos")):
			return false
		var touches = JavaScriptBridge.eval("navigator.maxTouchPoints || 0", true)
		if OS.has_feature("web_macos") and int(touches) < 2:
			return false
		var css_min = JavaScriptBridge.eval("Math.min(screen.width, screen.height)", true)
		return float(css_min) >= TABLET_MIN_DP
	if not is_mobile():
		return false
	var px := DisplayServer.screen_get_size()
	var dpi := DisplayServer.screen_get_dpi()
	if dpi <= 0:
		return false
	var min_dp := minf(px.x, px.y) * 160.0 / float(dpi)
	return min_dp >= TABLET_MIN_DP


# ----------------------------------------------------------- crisp text in the scaled HUD
# The HUD is drawn scaled (Settings -> UI scale). Glyphs rasterized at their
# nominal size and then stretched get uneven, blocky strokes, so the HUD uses
# its own copies of the fonts with `oversampling` = UI scale: glyphs are
# rasterized at the size they finally appear on screen and stay sharp. Text
# outside the HUD (login screen, names over the world, tooltips) keeps the
# original fonts at 1:1.

## Register the scaled HUD root: its theme gets the HUD copy of the default font.
static func set_hud_root(root: Control) -> void:
	_hud_root = root
	var th := Theme.new()
	var pt := ThemeDB.get_project_theme()
	var dt := ThemeDB.get_default_theme()
	var base: Font = ThemeDB.fallback_font   # gui/theme/custom_font ends up here or in a theme
	if pt != null and pt.has_default_font():
		base = pt.default_font
	elif dt != null and dt.has_default_font():
		base = dt.default_font
	th.default_font = hud_font(base)
	root.theme = th
	_set_hud_theme_size()
	_swap_tree(root)
	_scale_tree(root)


## The HUD copy of `f` (created once), rasterized at the current UI scale.
static func hud_font(f: Font) -> Font:
	if not (f is FontFile) or _hud_fonts.values().has(f):
		return f
	if not _hud_fonts.has(f):
		var d := fresh_copy(f)
		d.oversampling = _oversampling()
		_hud_fonts[f] = d
	return _hud_fonts[f]


## A new FontFile with the same font data and render settings as `f` but its
## own glyph cache. (Resource.duplicate() shares the cache textures of the
## sizes already drawn, so two copies drawing new glyphs into the same
## textures corrupt each other's letters.)
static func fresh_copy(f: FontFile) -> FontFile:
	var d := FontFile.new()
	d.data = f.data
	for p in ["antialiasing", "generate_mipmaps", "disable_embedded_bitmaps", "hinting",
			"subpixel_positioning", "keep_rounding_remainders", "force_autohinter",
			"modulate_color_glyphs", "allow_system_fallback", "fixed_size", "fixed_size_scale_mode",
			"multichannel_signed_distance_field", "msdf_pixel_range", "msdf_size", "oversampling",
			"font_name", "font_style", "font_weight", "font_stretch", "opentype_feature_overrides", "fallbacks"]:
		if p in f:
			d.set(p, f.get(p))
	return d


static var _world_text_font: FontFile = null

## Font for text drawn over the world (entity names, damage numbers, speech
## bubbles): its own copy of Komika, so HUD font scaling never touches it.
## Plain rasterized glyphs (rendered at each exact size, cached per size).
## Not MSDF: on real GPUs the MSDF glyphs drew stray lines (e.g. above "+"
## while the camera moved), even with the overlaps removed from the font.
static func world_text_font() -> FontFile:
	if _world_text_font == null:
		_world_text_font = fresh_copy(KOMIKA)
		_world_text_font.multichannel_signed_distance_field = false
	return _world_text_font


static func _oversampling() -> float:
	return 0.0 if is_equal_approx(ui_scale, 1.0) else ui_scale


## After the UI scale changes: re-rasterize the HUD fonts for the new size.
static func update_hud_fonts(tree: SceneTree) -> void:
	for d in _hud_fonts.values():
		d.oversampling = _oversampling()
	if _hud_root and is_instance_valid(_hud_root):
		_set_hud_theme_size()
		_scale_tree(_hud_root)   # readability floor depends on the UI scale
		_notify_theme(_hud_root)
		_redraw_tree(_hud_root)


static func _redraw_tree(n: Node) -> void:
	if n is CanvasItem:
		n.queue_redraw()
	for c in n.get_children():
		_redraw_tree(c)


static func _swap_tree(n: Node) -> void:
	if n is Control:
		_use_hud_fonts(n)
	for c in n.get_children():
		_swap_tree(c)


## Controls inside the HUD use the HUD copies of fonts set in code.
static func _use_hud_fonts(c: Control) -> void:
	if not _in_hud(c):
		return
	for key in FONT_KEYS:
		if c.has_theme_font_override(key):
			var f := c.get_theme_font(key)
			var h := hud_font(f)
			if h != f:
				c.add_theme_font_override(key, h)


# ----------------------------------------------------------- font size

## A font size scaled by the Font size setting (for text drawn in code).
static func fs(size: float) -> int:
	return maxi(6, roundi(size * font_scale))


## Scale every text in the game by the Font size setting, now and for every
## control created later. Call once with the SceneTree (main / HUD do).
static func install_font_scaling(tree: SceneTree) -> void:
	if not _font_hooked:
		_font_hooked = true
		tree.node_added.connect(func(n: Node):
			if n is ScrollBar:
				size_scroll_bar(n)
			if n is Control:
				_scale_control_fonts.call_deferred(n))
		_size_scroll_bars(tree.root)
	apply_font_scale(tree)


## Give a scroll bar the standard SCROLLBAR_WIDTH (across for a vertical
## bar, down for a horizontal one). Done through its styleboxes' content
## margins rather than custom_minimum_size: ScrollContainer, ItemList and
## RichTextLabel reserve room for the bar from its own (theme) minimum size,
## so a bar widened with custom_minimum_size would be drawn over the edge of
## the content. Sized this way, the content stops at the bar.
static func size_scroll_bar(b: ScrollBar) -> void:
	var vertical := b is VScrollBar
	var half := SCROLLBAR_WIDTH / 2.0
	for name in _SCROLLBAR_STYLES:
		var src: StyleBox = b.get_theme_stylebox(name)
		if src == null:
			continue
		var key := "%d:%s" % [src.get_instance_id(), "v" if vertical else "h"]
		var sb: StyleBox = _scrollbar_style_cache.get(key)
		if sb == null:
			sb = src.duplicate()
			if vertical:
				sb.content_margin_left = half
				sb.content_margin_right = half
			else:
				sb.content_margin_top = half
				sb.content_margin_bottom = half
			_scrollbar_style_cache[key] = sb
		b.add_theme_stylebox_override(name, sb)


## size_scroll_bar() on every scroll bar already in the tree under `n`
## (including the internal ones of ScrollContainer / ItemList / RichTextLabel).
static func _size_scroll_bars(n: Node) -> void:
	for c in n.get_children(true):
		if c is ScrollBar:
			size_scroll_bar(c)
		_size_scroll_bars(c)


## Re-apply the current font scale to the whole game (after the setting changes).
static func apply_font_scale(tree: SceneTree) -> void:
	var root := tree.root
	# Controls without their own size (buttons, option lists, popups...) use
	# the project / default theme's default size; HUD controls sit under
	# CanvasLayers, which a theme on the root window does not reach.
	var size := fs(BASE_FONT_SIZE)
	for th in [ThemeDB.get_project_theme(), ThemeDB.get_default_theme()]:
		if th != null:
			th.default_font_size = size
	ThemeDB.fallback_font_size = size
	_set_hud_theme_size()
	_scale_tree(root)
	_notify_theme(root)


## Extra factor for HUD text so it never gets smaller than MIN_UI_TEXT_SCALE
## on screen when the UI scale goes below that.
static func hud_text_boost() -> float:
	return maxf(1.0, MIN_UI_TEXT_SCALE / ui_scale)


## Font size for text drawn in code inside the HUD (Font size + readability floor).
static func hud_fs(size: float) -> int:
	return maxi(6, roundi(size * font_scale * hud_text_boost()))


static func _in_hud(c: Node) -> bool:
	return _hud_root != null and is_instance_valid(_hud_root) and (c == _hud_root or _hud_root.is_ancestor_of(c))


static func _set_hud_theme_size() -> void:
	if _hud_root and is_instance_valid(_hud_root) and _hud_root.theme:
		_hud_root.theme.default_font_size = hud_fs(BASE_FONT_SIZE)


## Make controls drop their cached theme sizes after the shared theme changed.
static func _notify_theme(n: Node) -> void:
	if n is Control or n is Window:
		n.notification(Control.NOTIFICATION_THEME_CHANGED if n is Control else Window.NOTIFICATION_THEME_CHANGED)
		if n is Control:
			n.update_minimum_size()
	for c in n.get_children():
		_notify_theme(c)


static func _scale_tree(n: Node) -> void:
	if n is Control:
		_scale_control_fonts(n)
	for c in n.get_children():
		_scale_tree(c)
	if n is CanvasItem:
		n.queue_redraw()


## Controls with a size set in code keep that size as their "base" (meta) and
## get base * scale, so scaling never compounds.
## (c has no type: called deferred, it may be freed already, which a typed argument refuses)
static func _scale_control_fonts(c) -> void:
	if not is_instance_valid(c):
		return
	_use_hud_fonts(c)
	for key in FONT_SIZE_KEYS:
		if c.has_theme_font_size_override(key):
			var meta: String = "base_" + key
			if not c.has_meta(meta):
				c.set_meta(meta, c.get_theme_font_size(key))
			var base := int(c.get_meta(meta))
			var want := hud_fs(base) if _in_hud(c) else fs(base)
			if c.get_theme_font_size(key) != want:
				c.add_theme_font_size_override(key, want)


## Background colour for a panel drawn at `alpha` opacity by default: the
## setting's colour, with its opacity scaled the same way (a HUD panel that
## used to be 0.6 stays proportionally more see-through than a window).
static func panel_bg_for(alpha: float) -> Color:
	var c := panel_bg
	c.a = clampf(panel_bg.a * alpha / 0.92, 0.0, 1.0)
	return c


## Re-colour a panel stylebox made by panel() / Hud.panel_style() after the
## colour settings change.
static func recolor_panel(sb: StyleBox) -> void:
	if sb is StyleBoxFlat and sb.has_meta("panel_alpha"):
		sb.bg_color = panel_bg_for(float(sb.get_meta("panel_alpha")))
		sb.border_color = panel_border


## Walks a node tree and re-colours every panel made by panel() / panel_style().
static func recolor_tree(n: Node) -> void:
	if n is Control:
		for key in ["panel", "normal"]:
			if n.has_theme_stylebox_override(key):
				recolor_panel(n.get_theme_stylebox(key))
	for c in n.get_children():
		recolor_tree(c)


static func panel(alpha := 0.92) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.set_meta("panel_alpha", alpha)
	sb.bg_color = panel_bg_for(alpha)
	sb.border_color = panel_border
	sb.set_border_width_all(3)
	sb.set_corner_radius_all(8)
	sb.content_margin_left = 10
	sb.content_margin_right = 10
	sb.content_margin_top = 6
	sb.content_margin_bottom = 10
	return sb


static func title_bar() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = menu_color.darkened(0.25)
	sb.set_corner_radius_all(5)
	sb.content_margin_left = 8
	sb.content_margin_right = 4
	sb.content_margin_top = 2
	sb.content_margin_bottom = 2
	return sb


static func style_button(b: BaseButton) -> void:
	var normal := StyleBoxFlat.new()
	normal.bg_color = button_color.darkened(0.15)
	normal.set_corner_radius_all(5)
	normal.set_content_margin_all(5)
	normal.content_margin_left = 10
	normal.content_margin_right = 10
	var hover := normal.duplicate()
	hover.bg_color = button_color
	var pressed := normal.duplicate()
	pressed.bg_color = button_color.darkened(0.4)
	var focus := normal.duplicate()
	focus.draw_center = false
	focus.border_color = Color.WHITE
	focus.set_border_width_all(2)
	var disabled := normal.duplicate()
	disabled.bg_color = Color(0.3, 0.3, 0.3)
	b.add_theme_stylebox_override("normal", normal)
	b.add_theme_stylebox_override("hover", hover)
	b.add_theme_stylebox_override("pressed", pressed)
	b.add_theme_stylebox_override("focus", focus)
	b.add_theme_stylebox_override("disabled", disabled)
	b.add_theme_color_override("font_color", Color.BLACK)
	b.add_theme_color_override("font_hover_color", Color.BLACK)
	b.add_theme_color_override("font_pressed_color", Color.WHITE)


static func button(text: String, cb: Callable = Callable(), min_w := 0) -> Button:
	var b := Button.new()
	b.text = text
	style_button(b)
	if min_w > 0:
		b.custom_minimum_size.x = min_w
	if cb.is_valid():
		b.pressed.connect(cb)
	return b


static func label(text: String, size := 14, color := Color.WHITE, font: Font = null) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", color)
	l.add_theme_color_override("font_outline_color", Color.BLACK)
	l.add_theme_constant_override("outline_size", 3)
	if font:
		l.add_theme_font_override("font", font)
	return l


## A 32px icon cell from img/common/menuicons.png.
static func menu_icon(x: int, y: int) -> AtlasTexture:
	var at := AtlasTexture.new()
	at.atlas = MENU_ICONS
	at.region = Rect2(x, y, 32, 32)
	return at


## Slot background cell (56px) from img/3/misc/itembackground.png.
## Empty slot background (inventory, bank, shortcut bar...). Cell (0, 0) is
## the weapon slot (it shows a sword), so plain slots use an empty cell.
static func plain_slot_background() -> AtlasTexture:
	return slot_background(0, 0)


static func slot_background(cx: int, cy: int) -> AtlasTexture:
	var at := AtlasTexture.new()
	at.atlas = ITEM_BG
	at.region = Rect2(cx * 56, cy * 57, 56, 56)
	return at


## Sprite frame (first idle_down frame by default) as an AtlasTexture, for previews.
static func sprite_frame(sprite_id: String, anim := "idle_down", frame := 0) -> AtlasTexture:
	var def = GameData.get_sprite(sprite_id)
	if def == null or def.texture == null:
		return null
	var a: Dictionary = def.animations.get(anim, {})
	if a.is_empty():
		for k in def.animations:
			a = def.animations[k]
			break
	var s := GameData.SPRITE_SCALE
	var at := AtlasTexture.new()
	at.atlas = def.texture
	at.region = Rect2((int(a.get("col", 0)) + frame) * def.width * s, int(a.get("row", 0)) * def.height * s, def.width * s, def.height * s)
	return at
