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

class_name World
extends Node2D
## The in-game world. Port of client/js/game/game.js together with its mixins
## (game/*.js), the ClientCallbacks (clientcallback/*.js) and the Updater
## (updater/*.js). Runs the original fixed 16ms logic tick.

signal disconnected(message: String)

const TS := Constants.G_TILESIZE
const BASE_SCALE := 3.0
## Settings -> Zoom value called "Normal" (the default). Entity names are
## drawn at their normal size at this zoom and in proportion at the others.
const DEFAULT_ZOOM := 0.8          # "Normal" (also the reference size for names over the world)
const MOBILE_ZOOM := 0.6           # zoom on phones until the player picks one
const TABLET_ZOOM := 0.6           # zoom on tablets (incl. iPad Safari) until the player picks one
const ZOOM_MIN := 0.3              # Settings -> Zoom field range (closest)
const ZOOM_MAX := 1.2              # (furthest)
const ZOOM_STEP := 0.1             # Settings -> Zoom field increment
## The maps, from res://assets/maps/maplist.json (shared/maps/maplist.json, copied by the sync-assets
## scripts; written by tools/maps/generator/split.py): map_list.maps[index] is each map file's name ("map3", or
## "map2/map2_0_0" for a part of a split map), map_list.warps the map "/warp map2" goes to.
const MAP_INDEX_STRIDE := 100   # map index = map number x 100 + sub-index (see flatten_map_list)
var map_list := {"maps": {}, "warps": [], "areas": {}}   # areas: split map part -> [worldX, worldY, w, h]
const WARP_PORTAL := -2         # portal id of the admin-only "/warp" command (the server checks)
var _refused_door_pos = null    # a door the server refused is not retried until the player steps off it
# Arrival-door guard: a door the player was teleported onto stays inactive while they keep the orientation
# the teleport gave them (turning re-arms it, stepping off it clears the guard). See _check_teleport().
var _teleport_orientation = -1  # set at status 1 of a door teleport, used at status 2
var _arrival_door = null
var _arrival_orientation = -1
const MOVE_ACTIONS := {"move_up": Types.Orientation.UP, "move_down": Types.Orientation.DOWN,
	"move_left": Types.Orientation.LEFT, "move_right": Types.Orientation.RIGHT}
const PLAYER_KIND := 1

var client: GameClient
var hud = null                  # Hud
var overlay = null              # Overlay
var camera: Camera2D
var map_renderer: MapRenderer
var entity_layer: Node2D
var fx_layer: Node2D            # skill particle bursts (SkillFx), over the entities
var target_marker: TargetMarker
var audio = null                # AudioManager

var entities: Dictionary = {}   # id -> Entity
var npcs: Dictionary = {}       # id -> Npc
## Quest NPCs (by npc_quest_id) the player has to go back to: one of their
## quests with a reward completed and the reward not collected yet. Cleared
## when the NPC hands it over (QUESTS_REWARD speech, _on_speech()). Drawn as
## guide arrows by the Overlay.
var quest_return: Dictionary = {}
## NPCs (by npc_quest_id) on this map with no more quests for the player
## (server WC_NOTIFY "NPC_NO_QUESTS"): no plain guide arrows to them.
var npc_no_quests: Dictionary = {}
var player: Player
var current_map: MapData = null
var prev_map: MapData = null
var map_cache: Dictionary = {}
var map_index := 0
var map_status := 0
var pathfinder: Pathfinder
var started := false
var current_time := 0
var camera_area = null

var bubbles: Dictionary = {}    # entity id -> {entity, text, until}
var infos: Array = []           # floating combat texts
var announcements: Array = []

var quests: Dictionary = {}
var data := PlayerData.new()     # inventory, bank, quests, skills... (PlayerData)
var actions: ItemActions         # item / shortcut / skill actions
var game_scale := BASE_SCALE     # 3x zoom, divided by the "zoom" setting
var _hover = null
## Last pointer position (screen), from every mouse-motion event -- also the
## ones the GUI takes -- so the hover can be re-checked while the mouse
## stands still (_refresh_hover). x < 0: no mouse seen yet.
var _pointer_pos := Vector2(-1, -1)
var _hover_next := 0
const HOVER_REFRESH_MS := 50
var _joy_dir := 0
## Touch: a touch that moves less than TAP_SLOP dp and lifts within
## TAP_MS is a tap (second-finger taps, long-press cancelling).
const TAP_SLOP := 10.0
const TAP_MS := 350
## Pinch zoom: two fingers on the map. The camera follows live; the zoom is
## applied (map redraw, server view size) and saved when the pinch ends.
const PINCH_SAVE_STEP := 0.05
var _map_touches := {}        # touch index -> position, for touches on the map
var _pinching := false
var _pinch_dist0 := 0.0
var _pinch_zoom0 := 1.0
var _pinch_leftover := false  # pinch over, a finger still down: ignore it
## Touch on the map: a long press on another player opens the player menu
## (the right click of phones).
const LONG_PRESS_MS := 500
var _lp_index := -1
var _lp_pos := Vector2.ZERO
var _lp_token := 0
## Touch: taps with a second finger (only the first finger becomes a mouse
## click), e.g. on a mob while the other thumb holds the joystick.
## touch index -> [start position, start ms]
var _finger_taps := {}
## Touch: a tap that misses every sprite still picks the nearest mob / NPC /
## item / node within this many dp (fingers are wider than a mouse pointer).
const TAP_RADIUS_DP := 24.0
var auto_potion := 0             # /autopotion <percent>
var _acc := 0.0
var _zone_timer := 0
var _obsolete_timer := 0
var _loading_thread: Thread = null
## Load maps on the main thread. Forced on builds without thread support
## (the default Web export), where Thread.start() never runs the loader.
var sync_map_loading := not can_use_threads()
var _map_load_token := 0
var _pending_map_request = null
var _dialogue_delay = null
var _info_id := 0
var _login_info: Dictionary = {}
var _keys_down: Dictionary = {}
# when each direction action last went down (also while a teleport is loading), so the most recent held one
# resumes moving the player once the teleport has finished
var _key_down_at: Dictionary = {}
# The arrival door (_arrival_door) stays inactive, whichever way the player faces, while the movement keys held
# through the teleport stay down; letting go of all of them (or stepping off the door) re-arms it.
var _arrival_until_release := false
var _reveal_token := 0   # cancels a pending reveal when a new teleport starts


func _ready() -> void:
	Game.world = self
	_load_map_list()
	ClientData.shared_data_changed.connect(_on_shared_data_changed)
	map_renderer = MapRenderer.new()
	map_renderer.name = "MapRenderer"
	add_child(map_renderer)
	target_marker = TargetMarker.new()
	target_marker.world = self
	add_child(target_marker)
	entity_layer = Node2D.new()
	entity_layer.name = "Entities"
	entity_layer.y_sort_enabled = true
	add_child(entity_layer)
	fx_layer = Node2D.new()
	fx_layer.name = "SkillFx"
	fx_layer.z_index = 1   # over the entities, under the map's overhead layer
	add_child(fx_layer)
	camera = Camera2D.new()
	camera.name = "Camera"
	actions = ItemActions.new(self, data)
	game_scale = BASE_SCALE / float(Config.get_setting("ui", "gamezoom", default_zoom()))
	camera.zoom = Vector2(game_scale, game_scale)
	add_child(camera)
	camera.make_current()
	audio = preload("res://scripts/world/audio_manager.gd").new()
	audio.name = "Audio"
	add_child(audio)
	client = GameClient.new()
	client.name = "GameClient"
	add_child(client)
	Game.game_client = client
	_register_handlers()
	client.disconnected.connect(_on_disconnected)
	client.server_error.connect(func(msg): _show_error(msg))
	get_viewport().size_changed.connect(_send_screen_config)


func start(info: Dictionary) -> void:
	_login_info = info
	player = Player.new()
	player.is_local = true
	player.ename = str(info.get("playername", ""))
	Quest.player_name = player.ename   # %player_name% in quest dialogue
	player.type = Types.EntityType.PLAYER
	player.kind = PLAYER_KIND
	player.world = self
	_add_local_player_callbacks()
	if hud:
		hud.add_notification("Connecting to the game server...")
	client.connect_to_server(str(info.url), str(info.playername), str(info.hash))
	client.connected.connect(_send_screen_config, CONNECT_ONE_SHOT)


func _exit_tree() -> void:
	if _loading_thread and _loading_thread.is_started():
		_loading_thread.wait_to_finish()
	if Game.world == self:
		Game.world = null


# ======================================================================
# Main loop
# ======================================================================

func _process(delta: float) -> void:
	_acc += delta * 1000.0
	var steps := 0
	while _acc >= Constants.G_UPDATE_INTERVAL and steps < 8:
		_acc -= Constants.G_UPDATE_INTERVAL
		_game_tick()
		steps += 1
	if steps >= 8:
		_acc = 0.0
	_render()


func _game_tick() -> void:
	current_time = Time.get_ticks_msec()
	if not started or map_status < 2 or player == null:
		return
	_update_characters()
	_update_transitions()
	_update_animations()
	_update_infos()
	_periodic()
	_check_auto_potion()


func _render() -> void:
	if player == null:
		return
	for e in entities.values():
		e.sync_view()
	_update_camera()
	_refresh_hover()
	target_marker.queue_redraw()
	if overlay:
		overlay.queue_redraw()
	if hud:
		hud.update_debug(self)


func _update_camera() -> void:
	if current_map == null or not current_map.loaded:
		return
	var area = current_map.get_camera_area(player.x, player.y, camera_area)
	if area != camera_area:
		camera_area = area
		map_renderer.set_area(area.rect if area != null else null)
	var bounds := Rect2i(0, 0, current_map.pixel_width(), current_map.pixel_height())
	if camera_area != null:
		bounds = camera_area.rect
	var view := get_viewport_rect().size / game_scale
	var target := Vector2(player.x, player.y)
	# Center small areas, clamp large ones (map/mapcamera.js scroll bounds)
	if bounds.size.x <= view.x:
		target.x = bounds.position.x + bounds.size.x / 2.0
	else:
		target.x = clampf(target.x, bounds.position.x + view.x / 2.0, bounds.end.x - view.x / 2.0)
	if bounds.size.y <= view.y:
		target.y = bounds.position.y + bounds.size.y / 2.0
	else:
		target.y = clampf(target.y, bounds.position.y + view.y / 2.0, bounds.end.y - view.y / 2.0)
	camera.position = target.round()
	map_renderer.update_view(camera.position, view)
	for e in entities.values():
		e.hidden_by_area = camera_area != null and not (camera_area.rect as Rect2i).has_point(Vector2i(e.x, e.y))


func _periodic() -> void:
	# zone check (game/gamecallbacks.js onPlayerLoad interval)
	if current_time - _zone_timer > player.move_speed * 4:
		_zone_timer = current_time
		if map_status >= 2 and not player.is_moving() and player.can_observe():
			client.send_who_request()
	# removeObsoleteEntities every 30s
	if current_time - _obsolete_timer > 30000:
		_obsolete_timer = current_time
		_remove_obsolete_entities()


# ----------------------------------------------------------- updater.js

func _update_characters() -> void:
	for e in entities.values():
		if not (e is EntityMoving):
			continue
		if e is Player:
			if e == player:
				_update_player_path_movement(e)
				_update_player_key_movement(e)
			else:
				_update_character_key_movement(e)
				_update_character_path_movement(e)
		elif e is Character:
			_update_character_path_movement(e)


func _update_transitions() -> void:
	for e in entities.values():
		if not (e is EntityMoving):
			continue
		if e.freeze or e.is_dead or e.is_dying:
			continue
		if e.movement.in_progress:
			e.movement.step()


func _update_animations() -> void:
	for e in entities.values():
		if not e.get("is_stunned"):
			e.update_animation(current_time)


func _start_transition(c: EntityMoving, fx: Callable, fy: Callable, stop_fn: Callable) -> void:
	var d: float = c.move_delay
	match c.orientation:
		Types.Orientation.LEFT: c.movement.start(fx, stop_fn, -1, d)
		Types.Orientation.RIGHT: c.movement.start(fx, stop_fn, 1, d)
		Types.Orientation.UP: c.movement.start(fy, stop_fn, -1, d)
		Types.Orientation.DOWN: c.movement.start(fy, stop_fn, 1, d)


func _update_character_path_movement(c) -> void:
	if c.freeze or c.is_stunned or c.is_dying or c.is_dead:
		return
	if not c.movement.in_progress and c.is_moving_path():
		_start_transition(c, _char_path_x, _char_path_y, Callable())


func _update_character_key_movement(c) -> void:
	if c.freeze or c.is_moving_path() or c.is_dying or c.is_dead:
		return
	if not c.movement.in_progress and c.key_move and c.orientation > 0:
		_start_transition(c, _char_key_x, _char_key_y, Callable())


func _update_player_path_movement(c) -> void:
	if c.is_dying or c.is_dead or c.freeze or c.is_stunned or c.key_move or not c.is_moving_path():
		return
	# Constant G_MOVE_DELAY wait after the path packet was sent (request_path_cb).
	if Time.get_ticks_msec() < c.move_start_at:
		return
	if not c.movement.in_progress:
		var o: int = c.orientation
		c.update_movement()
		var saved: int = c.orientation
		c.orientation = o
		_start_transition(c, _player_path_x, _player_path_y, Callable())
		c.orientation = saved


func _update_player_key_movement(c) -> void:
	if c.is_dying or c.is_dead or c.freeze or c.is_stunned or c.is_moving_path():
		return
	# Constant G_MOVE_DELAY wait after the start packet was sent (Player.start_key_movement()).
	if Time.get_ticks_msec() < c.move_start_at:
		return
	if not c.movement.in_progress and c.key_move and c.orientation > 0:
		_start_transition(c, _player_key_x, _player_key_y, Callable())


func _check_stop_danger(c) -> bool:
	var o: int = c.orientation
	if c.ex == -1 and c.ey == -1:
		return false
	var res: bool = c.x == c.ex and c.y == c.ey
	if o == Types.Orientation.LEFT and c.x < c.ex: return true
	if o == Types.Orientation.RIGHT and c.x > c.ex: return true
	if o == Types.Orientation.UP and c.y < c.ey: return true
	if o == Types.Orientation.DOWN and c.y > c.ey: return true
	if res:
		c.set_pos(c.ex, c.ey)
	return res


func _char_path(c, nx: int, ny: int) -> bool:
	if c.has_changed_its_path():
		return true
	if current_map != null and current_map.is_colliding(nx, ny):
		return true
	c.set_pos(nx, ny)
	return c.next_step()


func _char_path_x(c, m: int) -> bool:
	return _char_path(c, c.x + m, c.y)


func _char_path_y(c, m: int) -> bool:
	return _char_path(c, c.x, c.y + m)


func _char_key(c, nx: int, ny: int) -> bool:
	if _check_stop_danger(c):
		c.force_stop()
		return true
	if move_character(c, nx, ny):
		c.set_pos(nx, ny)
	else:
		c.force_stop()
	return false


func _char_key_x(c, m: int) -> bool:
	return _char_key(c, c.x + m, c.y)


func _char_key_y(c, m: int) -> bool:
	return _char_key(c, c.x, c.y + m)


func _player_key(c, nx: int, ny: int) -> bool:
	var res := move_character(c, nx, ny)
	if res:
		c.set_pos(nx, ny)
	else:
		c.key_move = true
		c.force_stop()
	# a door on the way fires as the player reaches its tile; also when the move was refused, since
	# move_character() snaps the player onto the tile centre when a key release or a turn ends the step there
	_check_teleport_on_step()
	return not res


func _player_key_x(c, m: int) -> bool:
	return _player_key(c, c.x + m, c.y)


func _player_key_y(c, m: int) -> bool:
	return _player_key(c, c.x, c.y + m)


func _player_path_x(c, m: int) -> bool:
	if _path_blocked(c, c.x + m, c.y):
		return true
	c.set_pos(c.x + m, c.y)
	var res: bool = c.next_step()
	_check_teleport_on_step()          # a door on the path fires as the player reaches its tile
	return res


func _player_path_y(c, m: int) -> bool:
	if _path_blocked(c, c.x, c.y + m):
		return true
	c.set_pos(c.x, c.y + m)
	var res: bool = c.next_step()
	_check_teleport_on_step()
	return res


## Something stepped into the local player's path: stop just before it (the
## server is told with the usual "path aborted" move).
func _path_blocked(c, nx: int, ny: int) -> bool:
	if c == player and is_overlapping(c, nx, ny):
		c.force_stop()
		return true
	return false


# ======================================================================
# Movement helpers (game/gamemovement.js)
# ======================================================================

func move_character(c, nx: int, ny: int, skip_overlap := false, skip_grid_check := false) -> bool:
	var o: int = c.orientation
	if o == Types.Orientation.NONE:
		return false
	if current_map.is_colliding(nx, ny):
		return false
	if not skip_overlap and is_overlapping(c, nx, ny):
		return false
	if not skip_grid_check:
		var mid := TS >> 1
		var mx := posmod(nx, TS)
		var my := posmod(ny, TS)
		var check := (my == mid) if (o == 1 or o == 2) else (mx == mid)
		var skm = c.get("stop_key_move")
		var stopping: bool = skm != null and ((skm is bool and skm) or (skm is int and skm != 0))
		if stopping and check:
			c.set_pos(nx, ny)
			return false
	return true


func is_overlapping(e, nx: int, ny: int) -> bool:
	for e2 in entities.values():
		if e2 == e or not (e2 is Entity) or not blocks_movement(e2, e):
			continue
		if not e2.is_within_dist(e.x, e.y, TS - 1) and e2.is_within_dist(nx, ny, TS - 1):
			return true
	return false


## Whether `other` is solid for `mover`. The local player cannot walk into
## anything on screen: mobs, NPCs, other players, items on the ground, harvest
## nodes, chests, blocks and traps (standing on one already, you can still
## walk off it - see is_overlapping). Everyone else keeps the JS client's rule
## (players and items never block), so the client never fights the server
## over where other people are.
func blocks_movement(other, mover) -> bool:
	if other.is_dead or other.is_dying or other.hidden_by_area:
		return false
	# ADMIN: an admin walks (and paths) through every entity; map collisions still apply
	if mover == player and admin_mode:
		return false
	if mover == player:
		return true
	return not (other is Player or other is ItemEntity)


## Tiles taken by entities that block `mover` (for the path finder).
func blocked_tiles(mover) -> Dictionary:
	var out := {}
	if current_map == null:
		return out
	var w: int = current_map.width
	for e2 in entities.values():
		if e2 == mover or not (e2 is Entity) or not blocks_movement(e2, mover):
			continue
		out[floori(e2.y / float(TS)) * w + floori(e2.x / float(TS))] = true
	return out


func find_path(c, px: int, py: int) -> Array:
	if current_map == null or pathfinder == null or map_status < 2:
		return []
	# The local player's paths go around everything on screen.
	pathfinder.blocked = blocked_tiles(c) if c == player else {}
	var path := pathfinder.find_path(c.x, c.y, px, py)
	pathfinder.blocked = {}
	return path


## Freeze the player for a teleport (map_status is already below 2): stop them where they are, which also
## sends the server their final position, and drop any queued key movement. Also used when the server
## starts a map change itself (status 1).
func _freeze_for_teleport() -> void:
	var p := player
	if p == null:
		return
	p.freeze = true
	p.move_orientation = 0
	if p.is_moving_path() or p.movement.in_progress or p.key_move:
		p.force_stop()
	p.key_move = false
	p.stop_key_move = false
	p.freeze = true


## True while a teleport is under way: the player is frozen and the destination isn't loaded yet.
func is_teleporting() -> bool:
	return player != null and player.freeze and map_status < 2


func click_move_to(px: int, py: int) -> void:
	if is_teleporting():
		return
	px = (floori(px / float(TS)) + 0.5) * TS
	py = (floori(py / float(TS)) + 0.5) * TS
	if current_map.is_colliding_point(px, py):
		var spots: Array = player.get_spots_around(px, py, 1)
		spots.sort_custom(func(a, b): return a.d < b.d)
		for n in spots:
			if not current_map.is_colliding_point(n.x, n.y):
				player.go(n.x, n.y)
				return
	else:
		player.go(px, py)


# ======================================================================
# Map loading / teleport (gamemovement.js teleportMaps + clientcallbacksmap.js)
# ======================================================================

func teleport_maps(index: int, tx: int = -1, ty: int = -1, portal_id: int = -1) -> void:
	# A map index the map list doesn't have (flatten_map_list) has no map to load.
	if not map_list.maps.is_empty() and str(map_list.maps.get(index, "")) == "":
		return
	# Matte black from here until the new map is loaded and the server has
	# placed us on it (_on_teleport_map status 2 -> _reveal_map).
	_reveal_token += 1
	if hud:
		hud.set_blackout(true)
	# The player is frozen (player.freeze) from here until the teleport is complete: the destination map has
	# loaded and the player stands on it. map_status stays below 2 until then (_on_teleport_map sets it to 2
	# only once the player is placed, or when the server refuses the teleport), and while it is below 2 a stop
	# can't clear the freeze (Player.stop()). Key input and click-to-move are ignored meanwhile.
	map_status = 0
	_freeze_for_teleport()
	if current_map != null:
		prev_map = current_map
		if index == current_map.map_index:
			map_status = 0
			client.send_teleport_map(index, 0, tx, ty, portal_id)
			return
	map_status = 0
	if hud:
		hud.set_loading(true, "Loading %s..." % map_list.maps[index])
	_pending_map_request = [index, tx, ty, portal_id]
	_map_load_token += 1
	if map_cache.has(index):
		_on_map_loaded(map_cache[index])
		return
	# the game server's version of this map, asked for now if its pushed zip
	# couldn't be used (ClientData); otherwise this build's own file
	var token := _map_load_token
	await ClientData.ensure_map(map_list.maps[index])
	if token != _map_load_token:
		return   # a newer teleport replaced this one
	if not sync_map_loading:
		_loading_thread = Thread.new()
		if _loading_thread.start(_thread_load_map.bind(index)) == OK:
			return
		_loading_thread = null
	_sync_load_map(index, _map_load_token)


## True when this build can run a Thread (desktop, or a Web export with
## "Thread Support" turned on and served cross-origin isolated).
static func can_use_threads() -> bool:
	if OS.has_feature("nothreads"):
		return false
	return OS.has_feature("threads") or not OS.has_feature("web")


func _sync_load_map(index: int, token: int) -> void:
	# Let the black screen / "Loading..." text draw before the parse blocks.
	await get_tree().process_frame
	await get_tree().process_frame
	if token != _map_load_token:
		return   # a newer teleport replaced this one
	var m := MapData.load_map(index, map_list.maps[index])
	if token != _map_load_token:
		return
	map_cache[m.map_index] = m
	_on_map_loaded(m)


func _thread_load_map(index: int) -> void:
	var m := MapData.load_map(index, map_list.maps[index])
	call_deferred("_on_map_thread_done", m)


func _on_map_thread_done(m: MapData) -> void:
	if _loading_thread:
		_loading_thread.wait_to_finish()
		_loading_thread = null
	map_cache[m.map_index] = m
	_on_map_loaded(m)


func _on_map_loaded(m: MapData) -> void:
	current_map = m
	camera_area = null
	map_renderer.set_map(m)
	map_renderer.set_area(null)
	pathfinder = Pathfinder.new(m)
	var r = _pending_map_request
	_pending_map_request = null
	if hud:
		hud.set_loading(false)
	if r != null:
		client.send_teleport_map(r[0], 0, r[1], r[2], r[3])


func _on_teleport_map(d: Array) -> void:
	var map_id := Types.to_int(d[0])
	var status := Types.to_int(d[1])
	var tx := Types.to_int(d[2])
	var ty := Types.to_int(d[3])
	var portal_id := Types.to_int(d[4]) if d.size() > 4 else -1
	# status 2 (placed on the new map) only counts once the player stands on it (below): until then the
	# player stays frozen (_freeze_for_teleport(), Player.stop())
	if status != 2:
		map_status = status
	var p := player
	if status == -1:
		# The server refused the transition and keeps us on map `map_id` (the map we were on):
		# go back to it if another map was already loaded.
		if prev_map != null and prev_map.map_index == map_id and current_map != prev_map:
			current_map = prev_map
			camera_area = null
			map_renderer.set_map(prev_map)
			map_renderer.set_area(null)
			pathfinder = Pathfinder.new(prev_map)
		_pending_map_request = null
		map_index = map_id
		map_status = 2
		p.force_stop()
		p.clear_target()
		p.freeze = false
		p.suppress_teleport_check = false
		_refused_door_pos = Vector2(p.x, p.y)
		if hud:
			hud.set_loading(false)
			hud.set_blackout(false)
		return
	if status == 1:
		# Also covers map changes the server starts (e.g. revive at a spawn).
		_reveal_token += 1
		if hud:
			hud.set_blackout(true)
		_freeze_for_teleport()     # also covers map changes the server starts itself (e.g. a respawn)
		p.force_stop()
		map_index = map_id
		p.map_index = map_id
		p.clear_target()
		_init_player(false)
		p.freeze = true
		_teleport_orientation = -1
		if prev_map != null and portal_id >= 0 and portal_id < prev_map.doors.size():
			p.orientation = prev_map.doors[portal_id].orientation
			p.suppress_teleport_check = true
			_teleport_orientation = p.orientation
		_clear_entities()
		client.send_teleport_map(map_id, 1, tx, ty, -1)
	elif status == 2:
		p.set_pos_spawn(tx, ty)
		_add_entity(p)
		map_status = 2
		p.force_stop()
		p.freeze = false
		p.suppress_teleport_check = false
		# also after a warp or respawn that lands on a door, with the orientation the player arrived with
		_arrival_door = current_map.get_door(p.x, p.y) if current_map != null else null
		_arrival_orientation = _teleport_orientation if _teleport_orientation >= 0 else p.orientation
		_teleport_orientation = -1
		_keys_down.clear()
		# Movement keys held through the teleport (or pressed while it was loading, when key input is ignored)
		# keep moving the player straight away -- the most recently pressed one. While they stay held the arrival
		# door stays inactive (see _arrival_until_release), so the key that walked the player in can't send them
		# straight back.
		var _held := ""
		for a in MOVE_ACTIONS:
			if InputMap.has_action(a) and Input.is_action_pressed(a):
				_keys_down[a] = true
				if _held == "" or int(_key_down_at.get(a, 0)) > int(_key_down_at.get(_held, 0)):
					_held = a
		_arrival_until_release = _arrival_door != null and _held != ""
		if _held != "":
			p.key_input(MOVE_ACTIONS[_held], true)
		else:
			# No movement key held now that the teleport has finished (e.g. it was let go while the next section
			# was loading): make sure the player stands still -- no walk left over from before the teleport and
			# no queued move retry starting one.
			if p._move_retry:
				p._move_retry.cancel()
				p._move_retry = null
			p.key_move = false
			p.stop_key_move = false
			p.move_orientation = 0
			p.force_stop()
		started = true
		if audio:
			audio.play_map_music(map_index)
		if hud:
			hud.set_loading(false)
		_reveal_map()


## Lift the black screen once the camera is on the player and the map
## around it has been drawn (two frames after the teleport finished).
func _reveal_map() -> void:
	_reveal_token += 1
	var token := _reveal_token
	await get_tree().process_frame
	await get_tree().process_frame
	if token == _reveal_token and map_status >= 2 and hud:
		hud.set_blackout(false)
		if player and not player.is_dead:
			CrazySDK.gameplay_start()
		_legal_notice_once()


## Set on entering the world (_on_player_load) for a brand-new character (0 exp,
## like the welcome tutorial tips) -- a new account's first login -- that hasn't
## had the notice on this device yet (user://settings.cfg [legal_notice]
## <name> = true), so logging in again before earning exp doesn't repeat it.
var _legal_notice_pending := false

## Once the map is revealed after entering the world: a notice that playing
## means agreeing to the Terms of Service and Privacy Policy (also CrazyGames'
## user-consent requirement: the servers keep chat and connection logs), with
## both links in the chat log, and a password-safety tip. Not a blocking pop-up.
func _legal_notice_once() -> void:
	if hud == null or not _legal_notice_pending:
		return
	_legal_notice_pending = false
	var info := Color(0.7, 0.85, 1.0)
	# Texts from shared/data/lang.json (LEGAL_*). On screen (also when CrazyGames
	# hides chat) and in the chat log with the links.
	hud.announce(_legal_text("LEGAL_NOTICE_SHORT", "By playing you agree to our Terms of Service and Privacy Policy (Menu >> Settings)"), 8000)
	hud.add_chat("", _legal_text("LEGAL_NOTICE", "By playing you agree to our Terms of Service and Privacy Policy."), info)
	hud.add_chat("", _legal_text("LEGAL_TERMS", "Terms of Service: {0}", [Config.get_terms_url()]), info)
	hud.add_chat("", _legal_text("LEGAL_PRIVACY", "Privacy Policy: {0}", [Config.get_privacy_url()]), info)
	var safety := _legal_text("LEGAL_SAFETY", "")
	if safety != "":
		hud.add_chat("", safety, info)


## A lang.json text, or `fallback` when the cached shared data is older than
## that key (GameData.tr_lang then gives back the key itself).
func _legal_text(key: String, fallback: String, args = null) -> String:
	var text := GameData.tr_lang(key)
	if text == key:
		text = fallback
	return Types.format(text, args) if args != null else text


func _init_player(died: bool) -> void:
	player.respawn(died)
	if hud:
		hud.set_target(null)


func _clear_entities() -> void:
	for e in entities.values():
		if e != player:
			e.queue_free()
	entities.clear()
	npcs.clear()
	bubbles.clear()
	if fx_layer:
		for c in fx_layer.get_children():
			c.queue_free()
	if player and player is Character:
		player.clear_skill_effects()
	if player:
		entities[player.id] = player


func _add_entity(e: Entity) -> void:
	e.world = self
	entities[e.id] = e
	if e.get_parent() == null:
		entity_layer.add_child(e)


func remove_entity(e) -> void:
	if e == null:
		return
	npcs.erase(e.id)
	if player and player.target == e:
		player.force_stop()
		player.clear_target()
		player.target_index = 0
		if hud:
			hud.set_target(null)
	bubbles.erase(e.id)
	if entities.get(e.id) == e:
		entities.erase(e.id)
	if e != player and is_instance_valid(e):
		e.queue_free()


func get_entity(id: int):
	return entities.get(id)


func get_entity_at(px: int, py: int):
	if current_map == null:
		return null
	var own = null
	for e in entities.values():
		if e == null or e.hidden_by_area:
			continue
		if e.is_over_position(px, py):
			# Prefer what lies under the local player (e.g. an item dropped
			# at its feet) over the player itself.
			if e == player:
				own = e
				continue
			return e
	if own != null:
		return own
	# Characters are drawn about a tile taller than their tile: let a click on
	# the head / upper body pick them too (the JS client only took the tile).
	for e in entities.values():
		if e == null or e == player or e.hidden_by_area or not (e is Character):
			continue
		if absi(px - e.x) <= (TS >> 1) and py < e.y - (TS >> 1) and py >= e.y - TS - (TS >> 1):
			return e
	return null


func get_entities_near(px: int, py: int, dist: int) -> Array:
	var out: Array = []
	for e in entities.values():
		if absi(e.x - px) <= dist and absi(e.y - py) <= dist:
			out.append(e)
	return out


func visible_rect(extra_tiles: int = 0) -> Rect2:
	var view := get_viewport_rect().size / game_scale
	var r := Rect2(camera.position - view / 2.0, view)
	return r.grow(extra_tiles * TS)


func is_visible_entity(e, extra_tiles: int = 0) -> bool:
	return visible_rect(extra_tiles).has_point(Vector2(e.x, e.y))


func entities_in_screen(origin) -> Array:
	var out: Array = []
	var r := visible_rect()
	for e in entities.values():
		if e == origin or e.hidden_by_area:
			continue
		if r.has_point(Vector2(e.x, e.y)):
			out.append(e)
	return out


func _remove_obsolete_entities() -> void:
	var ids: Array = []
	for e in entities.values():
		if e == player:
			continue
		if not is_visible_entity(e, 64):
			ids.append(e.id)
	ids = ids.slice(0, 32)
	for id in ids:
		remove_entity(entities.get(id))
	if not ids.is_empty():
		client.send_who(ids)


func _send_screen_config() -> void:
	if client == null:
		return
	var size := get_viewport_rect().size
	var tsgs := TS * game_scale
	var gw := int(ceil(size.x / tsgs))
	var gh := int(ceil(size.y / tsgs))
	gw += gw % 2
	gh += gh % 2
	client.send_config([["screenWidth", gw + 2], ["screenHeight", gh + 2]])


# ======================================================================
# Local player callbacks (game/gamecallbacks.js addPlayerCallbacks)
# ======================================================================

func _add_local_player_callbacks() -> void:
	var p := player
	p.key_move_cb = func(sent_move: int):
		# Moving away closes any shop/bank window (hud.close_shop_windows).
		if sent_move != 0 and hud:
			hud.close_shop_windows()
		if sent_move == 0 and not p.freeze:
			_check_teleport()
		p.send_move(sent_move)
	p.movestop_cb = func():
		if p.key_move:
			return
		# Turned to face another enemy next to the player while fighting one
		# next to it: switch to that one instead of turning back.
		# Facing an NPC / node instead: keep facing it and stop attacking, so
		# the interact key talks to it / harvests it.
		var faced = _faced_switch_target()
		if faced != null:
			if _is_attackable(faced):
				p.set_target(faced)
				_schedule_attack_retry(0)
			else:
				p.cancel_attack_delay()
			return
		if p.has_target() and p.can_reach_target():
			p.look_at_entity(p.target)
	p.abort_pathing_cb = func(_path, _x, _y):
		client.send_move_entity(p, 2)
	p.stop_pathing_cb = func(_x, _y):
		if p.is_dead:
			return
		_check_teleport()
		if p.has_target():
			p.look_at_entity(p.target)
			make_player_interact_next_to()
		if p.has_target() and p.target is Npc:
			make_npc_talk(p.target)
		elif p.has_target() and p.target is StaticEntity and p.target.kind == Types.NODE_CHEST_KIND:
			make_player_harvest_entity(p.target)
	p.request_path_cb = func(px: int, py: int):
		var path := find_path(p, px, py)
		if path.size() > 1:
			if hud:
				hud.close_shop_windows()
			p.set_orientation(Types.orientation_between(p.x, p.y, int(path[1][0]), int(path[1][1])))
			client.send_move_path(p, path)
			# Path packet sent; start walking it G_MOVE_DELAY later, about when
			# the server receives it (see _update_player_path_movement()).
			p.move_start_at = Time.get_ticks_msec() + Constants.G_MOVE_DELAY
			return path
		return null
	p.death_cb = func():
		p.force_stop()
		var death = GameData.get_sprite("death")
		if death:
			p.set_sprite(death)
		p.current_anim = null
		p.set_animation("death", 150, 1, func():
			p.is_dead = true
			Game.after(1000, func():
				p.dead()
				if hud:
					hud.show_died()))
		if audio:
			audio.fade_out_music()
			audio.play_sound("death")
	p.settarget_cb = func(c, _b):
		if hud:
			hud.set_target(c)
	p.removetarget_cb = func(_id):
		if hud:
			hud.set_target(null)


## Would the door the player stands on fire now? (the same rules _check_teleport() applies)
func _door_would_fire(p, door) -> bool:
	if _refused_door_pos != null and _refused_door_pos == Vector2(p.x, p.y):
		return false
	if _arrival_door != null and is_same(door, _arrival_door) \
			and (_arrival_until_release or p.orientation == _arrival_orientation):
		return false
	if door.minLevel > 0 and p.level < door.minLevel:
		return false
	if door.get("hasMaxLevel", false) and p.level > door.maxLevel:
		return false
	if door.get("rel", false) and p.orientation != door.orientation:
		return false
	return true


## Doors used to be checked only when the player stopped (key released, or the end of a click-to-move
## path), so a long walk could cross a door without using it. This runs every time the local player
## reaches the centre of a tile while moving. On a click-to-move path, a door that would fire ends the
## path on its tile first (which tells the server where the player stopped, so its "at the door" check
## holds, and the path doesn't carry on after the teleport).
func _check_teleport_on_step() -> void:
	var p := player
	if p == null or p.freeze or p.suppress_teleport_check or p.is_dead or current_map == null:
		return
	var half := TS >> 1
	if p.x % TS != half or p.y % TS != half:
		return
	var door = current_map.get_door(p.x, p.y)
	if door != null and p.is_moving_path() and _door_would_fire(p, door):
		p.stop_path()       # at the path's last tile, its stop callback runs _check_teleport() itself
	_check_teleport()


func _check_teleport() -> void:
	var p := player
	if p.suppress_teleport_check or current_map == null:
		return
	if _refused_door_pos != null:
		if _refused_door_pos == Vector2(p.x, p.y):
			return
		_refused_door_pos = null
	# A door fires only when the player stands exactly on its tile (the tile centre), not while they are
	# part-way onto it or off it. get_door() alone matched as soon as the player's centre point was inside
	# the door's 16x16 box, so a move cut short half-way between two tiles (walking into a mob, an attack
	# starting, a click path being interrupted) could fire the door up to 7px before the player reached it.
	# Key and path movement always end a step on a tile centre, so a door the player really walks onto
	# still fires there (_check_teleport_on_step() too).
	var half := TS >> 1
	if posmod(p.x, TS) != half or posmod(p.y, TS) != half:
		return
	var dest = current_map.get_door(p.x, p.y)
	if _arrival_door != null:
		if is_same(dest, _arrival_door) and (_arrival_until_release or p.orientation == _arrival_orientation):
			return
		if not is_same(dest, _arrival_door):
			_arrival_door = null
	if dest == null:
		return
	# An edge door between split map sections only takes the player across when they face the way it leads
	# (up on a north edge, down on a south edge); walking along the edge row doesn't cross.
	if dest.get("rel", false) and p.orientation != dest.orientation:
		return
	# The door's minimum and/or maximum level (both ends allowed), checked the same way as the
	# server. Texts from lang.json: TELEPORT_LEVEL_{MIN,MAX,REQUIRED}_BUBBLE over the player, and in
	# the chat log TELEPORT_LEVEL_{MIN,MAX,REQUIRED} -- the same message the server sends when it
	# refuses a door. REQUIRED (the full range) when the door has both limits.
	var too_low: bool = dest.minLevel > 0 and p.level < dest.minLevel
	var too_high: bool = dest.get("hasMaxLevel", false) and p.level > dest.maxLevel
	if too_low or too_high:
		var key := "TELEPORT_LEVEL_MAX"
		var args: Array = [dest.maxLevel]
		if dest.minLevel > 0 and dest.get("hasMaxLevel", false):
			key = "TELEPORT_LEVEL_REQUIRED"
			args = [dest.minLevel, dest.maxLevel]
		elif too_low:
			key = "TELEPORT_LEVEL_MIN"
			args = [dest.minLevel]
		# Treat it like a door the server refused: not checked again until the player steps off
		# it. The door check runs several times while standing on a door, and each run used to
		# show the bubble and add the chat line again.
		_refused_door_pos = Vector2(p.x, p.y)
		bubble(p, GameData.tr_lang(key + "_BUBBLE", args))
		if hud:
			hud.add_game_notification("Notification", GameData.tr_lang(key, args))
		return
	p.set_orientation(dest.orientation)
	p.freeze = true
	p.suppress_teleport_check = true
	p.stop_key_move = false
	teleport_maps(dest.tmap, dest.tx, dest.ty, dest.id)


func respawn_player() -> void:
	player.revive()
	_init_player(true)
	started = true
	client.send_player_revive()
	CrazySDK.gameplay_start()
	if hud:
		hud.update_bars(player)


# ======================================================================
# Interaction (game/gameinteraction*.js)
# ======================================================================

func make_player_attack(e) -> bool:
	var p := player
	var res := p.make_attack(e)
	match res:
		"attack_ok":
			# An armed hit-based skill executes with this attack (see
			# ItemActions.execute_skill / skill_fired).
			# The skill packet (CW_SKILL) goes to the server before the attack
			# packet, so the skill is applied first and the attack itself
			# carries no skill (-1).
			# The skill rides on the attack packet: a separate CW_SKILL sent
			# right after walking in was range-checked before the server had
			# the player's final position/facing and was dropped. The server
			# applies it once the attack passes its checks, before its damage.
			var skill := p.attack_skill
			p.attack_skill = -1
			client.send_attack(p, p.target, skill)
			# Bow: an arrow flies to the target now (others see theirs from the
			# server's damage message, _on_damage()).
			if p.shoots_arrows():
				SkillFx.shoot_arrow(self, p, p.target)
			if skill >= 0:
				actions.skill_fired(skill)
			if audio:
				audio.play_sound("hit%d" % randi_range(1, 2))
			p.attack_cooldown.duration = 1000
			p.attack_cooldown.last_time = current_time
			_schedule_attack_retry(Constants.ATTACK_MAX)
			return true
		"attack_outoftime":
			_schedule_attack_retry(p.attack_cooldown.duration - (current_time - p.attack_cooldown.last_time))
			return false
		"attack_toofar", "attack_aborted":
			if p.has_target():
				_schedule_attack_retry(Constants.ATTACK_MAX)
			return false
	return false


func _schedule_attack_retry(delay: int) -> void:
	var p := player
	p.cancel_attack_delay()
	p.attack_delay = Game.after(maxi(0, delay) + 16, func():
		if p.is_dead or p.is_dying:
			return
		# Turned from the target to another entity next to the player: attack
		# it when it's an enemy; an NPC / node ends the attack loop (no
		# talking to it or harvesting it until the player interacts).
		var faced = _faced_switch_target()
		if faced != null:
			if _is_attackable(faced):
				p.set_target(faced)
				make_player_attack(faced)
			return
		var pos := p.next_tile()
		var ahead = get_entity_at(pos.x, pos.y)
		if ahead != null and _is_attackable(ahead) and _try_interact_faced_entity():
			return
		if p.has_target():
			make_player_attack(p.target))


func make_player_interact_next_to() -> void:
	var p := player
	if p.is_dying or p.is_dead:
		return
	if _try_show_dialogue():
		return
	# Fighting an entity next to the player but turned to face another one
	# next to it (an enemy, an NPC, ...), or the target is far away and the
	# player is facing an entity next to it: interact with the faced one.
	if _faced_switch_target() != null:
		p.cancel_attack_delay()
		_try_interact_faced_entity()
		return
	# An entity the player already targeted (clicked, target key, gamepad B)
	# wins: interact with it -- walking to it when it's out of reach --
	# instead of retargeting the faced / adjacent / closest entity below.
	if _try_interact_existing_target():
		return
	if _try_interact_faced_entity():
		return
	if _try_interact_adjacent_entity():
		return
	if _try_interact_harvest_tiles():
		return
	_try_interact_closest_entity()


func _try_interact_faced_entity() -> bool:
	var p := player
	var pos := p.next_tile()
	var e = get_entity_at(pos.x, pos.y)
	if e == null or e == p or e.is_dying or e.is_dead:
		return false
	if not (p.is_adjacent_entity(e) and p.is_facing_entity(e)):
		return false
	p.set_target(e)
	p.look_at_entity(e)
	return _process_target()


## The entity (enemy, NPC, node, ...) next to the player that it is facing,
## when it is a different entity from the current target and that target is
## either:
##  - also next to the player -- i.e. the player turned from the adjacent
##    entity it was fighting to another one, or
##  - far away (not next to the player and out of reach) -- the faced entity
##    right in front of the player wins over a distant target.
## A ranged target still within attack range is kept. null otherwise (no
## target, a reachable ranged target, or still facing the target).
func _faced_switch_target():
	var p := player
	if p == null or not p.has_target() or not is_instance_valid(p.target):
		return null
	if not p.is_next_too_entity(p.target) and p.can_reach_target():
		return null
	var pos := p.next_tile()
	var e = get_entity_at(pos.x, pos.y)
	if e == null or e == p or e == p.target or e.is_dying or e.is_dead:
		return null
	if not (p.is_adjacent_entity(e) and p.is_facing_entity(e)):
		return null
	return e


func _is_attackable(e) -> bool:
	return e is Mob or (e is Player and e != player)


func _process_target() -> bool:
	var p := player
	if p.has_target() and (p.target.is_dying or p.target.is_dead):
		p.clear_target()
		return false
	var pos := p.next_tile()
	process_input(pos.x, pos.y, false)
	return true


func _try_show_dialogue() -> bool:
	var e = player.dialogue_entity
	if e != null and is_instance_valid(e) and player.is_next_too_entity(e) and player.is_facing_entity(e):
		show_dialogue()
		return true
	return false


func _try_interact_adjacent_entity() -> bool:
	var p := player
	var cands: Array = entities_in_screen(p).filter(func(e): return not e.is_dying and not e.is_dead and p.is_in_reach(e.x, e.y))
	if cands.is_empty():
		return false
	cands.sort_custom(func(a, b): return Types.real_distance(p.x, p.y, a.x, a.y) < Types.real_distance(p.x, p.y, b.x, b.y))
	p.set_target(cands[0])
	p.look_at_entity(cands[0])
	return _process_target()


## Interact with the current target, near or far (out of reach,
## process_input -> player_interact walks to it / attacks from range). A
## target that left the screen or died is dropped and false returned, so
## make_player_interact_next_to falls back to the faced / adjacent / closest
## entity.
func _try_interact_existing_target() -> bool:
	var p := player
	if not p.has_target():
		return false
	if not is_visible_entity(p.target):
		p.clear_target()
		return false
	# An NPC target the player isn't next to and facing: don't walk to it --
	# target the next closest entity instead.
	if p.target is Npc and not (p.is_next_too_entity(p.target) and p.is_facing_entity(p.target)):
		return _retarget_from_npc()
	if p.can_reach_target() and not p.is_moving():
		p.look_at_entity(p.target)
	return _process_target()


## Swap an NPC target for the closest non-NPC entity (same order as the target
## key, player_target_closest_entity, but NPCs are always left out --
## otherwise, with several NPCs on screen, it could just pick another NPC
## that's out of reach too). The new target is interacted with only when it's
## already in reach; one further away is just targeted. No other entity:
## target cleared and false returned, so make_player_interact_next_to carries
## on with its other fallbacks.
func _retarget_from_npc() -> bool:
	var p := player
	p.clear_target()
	p.target_index = 0
	if not player_target_closest_entity(0, true):
		return false
	if not p.can_reach_target():
		return true
	p.look_at_entity(p.target)
	return _process_target()


func _try_interact_closest_entity() -> bool:
	var p := player
	var prev = p.target
	p.target_index = 0
	player_target_closest_entity(0)
	if prev != p.target and not p.can_reach_target():
		return false
	return _process_target()


## exclude_npcs: leave NPCs out on every map (_retarget_from_npc).
func player_target_closest_entity(inc: int, exclude_npcs := false) -> bool:
	var p := player
	var exclude := [Types.EntityType.NODE, Types.EntityType.PLAYER]
	if exclude_npcs or (current_map and current_map.map_index != 0):
		exclude += [Types.EntityType.NPCMOVE, Types.EntityType.NPCSTATIC]
	var list: Array = entities_in_screen(p).filter(func(e): return not (e.type in exclude or e.is_dying or e.is_dead or e is ItemEntity))
	if list.is_empty():
		p.target_index = 0
		return false
	# Order: the entity next to the player that it is facing first, then any
	# other entity next to the player, then the rest; nearest first in each.
	list.sort_custom(func(a, b):
		var ra := _target_rank(a)
		var rb := _target_rank(b)
		if ra != rb:
			return ra < rb
		return Types.real_distance(p.x, p.y, a.x, a.y) < Types.real_distance(p.x, p.y, b.x, b.y))
	# No target (or it left the list): take the first in that order. Next /
	# previous (inc != 0) steps from the current target's place in the list,
	# which is re-sorted on every press, so it never lands on the same entity.
	var cur := list.find(p.target) if p.has_target() else -1
	var index := 0
	if inc != 0 and cur != -1:
		index = posmod(cur + inc, list.size())
	p.target_index = index
	p.set_target(list[index])
	return true


## Targeting priority (player_target_closest_entity): 0 = next to the player
## and faced, 1 = next to the player, 2 = anything else on screen.
func _target_rank(e) -> int:
	var p := player
	if not p.is_next_too_entity(e):
		return 2
	return 0 if p.is_facing_entity(e) else 1


## game.click(): mouse click on world position (pixels).
## Admin mode (the server tells us -- see _on_notify "ADMIN_MODE"): clicking an entity just targets
## it -- no walking to it, talking, attacking or harvesting -- and selects it on the server by sending
## "/select <entity id>" (gameserver packets/admincommands.js; e.g. for /addquest). Item drops are left
## alone, so admins can still pick things up. "/select" is only sent when the clicked entity isn't the
## one already selected. Returns true when the click was handled. The server still checks the player
## is an admin.
var _admin_selected = null
var admin_mode := false   # set by the server's ADMIN_MODE notify (_on_notify)


func _admin_select_entity(e) -> bool:
	if player == null or not admin_mode or e == null or e == player or e is ItemEntity:
		return false
	player.set_target(e)
	if is_same(e, _admin_selected):
		return true
	_admin_selected = e
	client.send_chat("/select %d" % e.id)
	return true


func click(px: int, py: int) -> void:
	var p := player
	if p == null or map_status < 2 or not started:
		return
	if p.dialogue_entity != null and _try_show_dialogue():
		return
	if p.movement.in_progress:
		return
	var e = _pick_entity_for_tap(px, py)
	if e == p:
		e = null
	if e != null:
		if _admin_select_entity(e):
			return
		p.set_target(e)
		if p is EntityMoving:
			p.look_at_entity(e)
		process_input(px, py, false)
		return
	p.clear_target()
	if hud:
		hud.set_target(null)
	process_input(px, py, true)


func process_input(px: int, py: int, click_move: bool) -> void:
	var p := player
	if not started or p == null or p.is_dead:
		return
	px = clampi(px, 0, (current_map.width - 1) * TS)
	py = clampi(py, 0, (current_map.height - 1) * TS)
	var e = p.target if p.has_target() else get_entity_at(px, py)
	if e != null and not e.is_dying:
		player_interact(e)
		return
	var htype := current_map.harvest_tile_type(px >> 4, py >> 4)
	if current_map.is_colliding(px, py) and htype != "" and can_harvest_with(htype) \
			and p.is_next_too_tile(px, py):
		make_player_harvest(px, py)
		return
	if click_move:
		click_move_to(px, py)


func player_interact(e) -> void:
	var p := player
	if e == null:
		return
	if not p.has_target() and not e.is_dying:
		p.set_target(e)
	if p.is_next_too_entity(e) and not p.movement.in_progress:
		p.look_at_entity(e)
	if e is StaticEntity and e.type == Types.EntityType.BLOCK:
		if p.is_next_too_entity(e) and p.is_facing_entity(e):
			if p.holding_block == e:
				place_block(e)
			else:
				pickup_block(e)
		else:
			p.follow(e)
		return
	if e is ItemEntity:
		_make_player_go_to_item(e)
	elif e is Npc:
		make_npc_talk(e)
	elif e is Mob or (e is Player and e != p):
		make_player_attack(e)
	elif e is StaticEntity and e.type == Types.EntityType.NODE:
		make_player_harvest_entity(e)


func _make_player_go_to_item(item) -> void:
	if not player.is_next_too_entity(item):
		player.follow(item)
	else:
		client.send_loot_move(item)


func make_npc_talk(npc) -> void:
	var p := player
	if npc == null:
		return
	if not p.is_next_too_entity(npc):
		p.follow(npc)
		return
	# The server checks the distance with its own (slightly delayed) copy of
	# our position, so give it one round trip to catch up after walking.
	var talk := func():
		if is_instance_valid(npc):
			client.send_talk_to_npc(npc.type, npc.id)
	if npc.type == Types.EntityType.NPCMOVE:
		Game.after(Constants.G_ROUNDTRIP, talk)
		p.remove_target()
		return
	var t: String = npc.title()
	if t in ["Craft", "Beginner shop", "Bank", "Enchant", "Repair", "Auction", "Looks"] and hud and hud.windows.size() > 0:
		match t:
			"Craft": hud.open_window("craft")
			"Beginner shop": hud.window("store").open_levels(1, 100)
			"Bank": hud.open_window("bank")
			"Enchant": hud.window("inventory").open_mode(ItemActions.Mode.ENCHANT)
			"Repair": hud.window("inventory").open_mode(ItemActions.Mode.REPAIR)
			"Auction": hud.open_window("auction")
			"Looks": hud.open_window("looks")
	else:
		bubbles.erase(npc.id)
		Game.after(Constants.G_ROUNDTRIP, talk)
	p.remove_target()


func make_player_harvest_entity(e) -> void:
	var p := player
	if not p.is_next_too_entity(e):
		p.follow(e)
		return
	if not ensure_harvest_weapon(str(e.weapon_type) if str(e.weapon_type) != "" else "any"):
		hud.add_notification(GameData.tr_lang("HARVEST_WRONG_TYPE", [e.weapon_type]))
		return
	p.look_at_entity(e)
	p.harvest_on(str(e.weapon_type))
	if e.kind == Types.NODE_CHEST_KIND and audio:
		audio.play_sound("chest")
	client.send_harvest_entity(e)


# ======================================================================
# Dialogue (game/gamedialogue.js)
# ======================================================================

func show_dialogue() -> void:
	var p := player
	var e = p.dialogue_entity
	if _dialogue_delay:
		_dialogue_delay.cancel()
	# hasFinished()
	if hud:
		hud.hide_dialogue()
	if e != null and is_instance_valid(e):
		var prev_i: int = e.dialogue_index - 1
		if prev_i >= 0 and audio:
			audio.play_sound("npc-end")
		bubbles.erase(e.id)
		bubbles.erase(p.id)
		if e.dialogue_index >= e.dialogue.size():
			# Quest offers are activated by the gameserver when the dialogue
			# ends; reporting the end of server speech only matters if the
			# player skipped ahead of the server's timer. No quest id -- the
			# server accepts the offer pending for this NPC, or ignores it.
			if e.get("report_speech_end"):
				client.send_quest(e.id, 0, 1)
				e.report_speech_end = false
			# questhandler.handleQuest(entity.quest): "Quest Found/Completed".
			if e.get("quest") != null and hud:
				_quest_alarm(e.quest)
				e.quest = null
			e.dialogue_index = 0
			p.dialogue_entity = null
			return
	else:
		p.dialogue_entity = null
		return
	# createMessage()
	var line = e.dialogue[e.dialogue_index]
	var speaker = e if int(line[0]) == 0 else p
	var text := str(line[1])
	bubble(speaker, text)
	_on_talk_to(e)   # talking to the beginner NPC ends the welcome tips
	if audio:
		audio.play_sound("npc")
	if hud:
		var who: String = ("[NPC] " + speaker.ename) if speaker == e else p.ename
		hud.add_chat(who, text, Color(1, 1, 0))
		hud.show_dialogue(speaker.ename, text, speaker)
	e.dialogue_index += 1
	# Per-line delay: the server's, when it sent one, else the default.
	var delay_ms: int = e.dialogue_delay if e.get("dialogue_delay") else Types.DIALOGUE_DELAY_DEFAULT
	_dialogue_delay = Game.after(delay_ms, show_dialogue)


# ======================================================================
# Bubbles & floating info (bubble.js / infomanager.js)
# ======================================================================

func bubble(e, text: String) -> void:
	if e == null or text == "":
		return
	bubbles[e.id] = {"entity": e, "text": text, "until": Time.get_ticks_msec() + 5000}


func add_info(text: String, px: int, py: int, kind: String, duration: int = 1000) -> void:
	var style := {
		# Level ups rise and fade like exp, in green.
		"levelUp": [Color(0.38, 1, 0.38), 8, 50, 0],
		"minorLevelUp": [Color(0.3, 1, 0.3), 6, 50, 0],
		"inflicted": [Color(1, 0.25, 0.25), 4, 25, 1],
		"received": [Color(1, 0.25, 0.25), 4, 25, 1],
		"healed": [Color(0.38, 1, 0.38), 4, 25, 1],
		"health": [Color(1, 1, 1), 4, 25, 1],
		"crit": [Color(1, 1, 0), 4, 25, 1],
		"experience": [Color(0, 1, 1), 5, 50, 0],
	}
	var st: Array = style.get(kind, style["health"])
	_info_id += 1
	infos.append({
		"id": _info_id, "text": text, "x": float(px), "y": float(py),
		"color": st[0], "size": st[1], "speed": st[2], "effect": st[3],
		"angle": deg_to_rad(randi_range(20, 160)), "opacity": 1.0,
		"start": Time.get_ticks_msec(), "last": 0, "duration": duration,
	})


func _update_infos() -> void:
	var t := Time.get_ticks_msec()
	var keep: Array = []
	for info in infos:
		if t - info.last > info.speed:
			var dt: int = (t - info.last) if info.last != 0 else 0
			info.last = t
			if info.effect == 0:
				info.y -= 1
			else:
				var sp: float = info.speed / 100.0
				info.y -= sp * sin(info.angle)
				info.x -= sp * cos(info.angle)
			info.opacity -= float(dt) / info.duration
		if t - info.start <= info.duration:
			keep.append(info)
	infos = keep
	for id in bubbles.keys():
		var b: Dictionary = bubbles[id]
		if t > b.until or not is_instance_valid(b.entity):
			bubbles.erase(id)


# ======================================================================
# Network handlers (clientcallback/*.js)
# ======================================================================

func _register_handlers() -> void:
	var M := Types.Messages
	client.on(M.WC_VERSION, _on_version)
	client.on(M.WC_PLAYER, _on_player)
	client.on(M.WC_TELEPORT_MAP, _on_teleport_map)
	client.on(M.WC_SPAWN, _on_spawn)
	client.on(M.WC_DESPAWN, _on_despawn)
	client.on(M.WC_MOVE, _on_entity_move)
	client.on(M.WC_MOVEPATH, _on_entity_move_path)
	client.on(M.WC_DAMAGE, _on_damage)
	client.on(M.WC_CHANGEPOINTS, _on_change_points)
	client.on(M.WC_STAT, _on_stat)
	client.on(M.WC_STATINFO, _on_stat_info)
	client.on(M.WC_LEVELUP, _on_level_up)
	client.on(M.WC_ITEMLEVELUP, _on_item_level_up)
	client.on(M.WC_CHAT, _on_chat)
	client.on(M.WC_NOTIFY, _on_notify)
	client.on(M.WC_SPEECH, _on_speech)
	client.on(M.WC_QUEST, _on_quest)
	client.on(M.WC_DAILY_TASKS, _on_daily_tasks)
	client.on(M.WC_GOLD, _on_gold)
	client.on(M.WC_ITEMSLOT, _on_item_slot)
	client.on(M.WC_SET_SPRITE, _on_set_sprite)
	client.on(M.WC_ACHIEVEMENT, func(d):
		data.set_achievement(d)
		audio.play_sound("achievement"))
	client.on(M.WC_APPEARANCE, func(d): data.apply_appearances(d))
	client.on(M.WC_AUCTIONOPEN, func(d): data.apply_auction(d))
	client.on(M.WC_PARTY, func(d): data.apply_party(_party_names(d)))
	client.on(M.WC_GUILD, _on_guild)
	client.on(M.WC_SKILLLOAD, func(d): data.set_skill_exp(Types.to_int(d[0]), Types.to_int(d[1])))
	client.on(M.WC_SKILL_XP, _on_skill_xp)
	client.on(M.WC_PLAYERINFO, _on_player_info)
	client.on(M.WC_HARVEST, _on_harvest)
	client.on(M.WC_BLOCK_MODIFY, _on_block_modify)
	client.on(M.WC_SKILLEFFECTS, _on_skill_effects)
	client.on(M.WC_SKILL_CAST, _on_skill_cast)
	for ignored in [M.WC_SET_ANIMATION]:
		client.on(ignored, func(_d): pass)


func _on_disconnected(message: String) -> void:
	started = false
	CrazySDK.gameplay_stop()
	_show_error(message)
	disconnected.emit(message)


func _show_error(message: String) -> void:
	if hud:
		hud.show_error(message)


func _on_version(d: Array) -> void:
	var v := Types.to_int(d[0])
	if v != Config.get_version():
		_show_error("Please download the new version of Land Of Mana.\n(client %d, server %d)" % [Config.get_version(), v])


func _on_player(pkt: Array) -> void:
	var d := pkt.duplicate()
	d.pop_front()
	d.pop_front()
	var p := player
	p.id = Types.to_int(d.pop_front())
	p.ename = str(d.pop_front())
	p.map_index = Types.to_int(d.pop_front())
	p.orientation = Types.Orientation.DOWN
	var px := Types.to_int(d.pop_front())
	var py := Types.to_int(d.pop_front())
	p.set_pos_spawn(px, py)
	p.set_hp_max(Types.to_int(d.pop_front()))
	p.set_ep_max(Types.to_int(d.pop_front()))
	var xp := {}
	for k in ["base", "attack", "defense", "move", "sword", "bow", "hammer", "axe", "logging", "mining"]:
		xp[k] = Types.to_int(d.pop_front())
	p.stats["exp"] = xp
	p.level = Types.get_level(xp.base)
	p.colors = [Types.to_int(d.pop_front()), Types.to_int(d.pop_front())]
	p.gold = [Types.to_int(d.pop_front()), Types.to_int(d.pop_front())]
	p.gems = Types.to_int(d.pop_front())
	data.set_gold(p.gold[0], p.gold[1], p.gems)
	p.set_move_rate(500)
	for k in ["attack", "defense", "health", "energy", "luck", "free"]:
		p.stats[k] = Types.to_int(d.pop_front())
	# equipment
	var count := Types.to_int(d.pop_front())
	data.read_rooms(PlayerData.Store.EQUIPMENT, d, count, true)
	_update_weapon()
	var aid := Types.to_int(d.pop_front())
	var wid := Types.to_int(d.pop_front())
	p.set_sprite_by_index(0, aid)
	p.set_sprite_by_index(1, wid)
	# inventory + bank
	count = Types.to_int(d.pop_front())
	data.read_rooms(PlayerData.Store.INVENTORY, d, count, true)
	p.set_range()
	count = Types.to_int(d.pop_front())
	data.read_rooms(PlayerData.Store.BANK, d, count, true)
	# quests (14 fields each: 13 quest fields + the server-resolved quest
	# text as URI-encoded JSON, decoded in Quest.set_text())
	count = Types.to_int(d.pop_front())
	data.quests.clear()
	quest_return.clear()
	for i in range(count):
		var q: Array = []
		for j in range(14):
			q.append(d.pop_front())
		data.set_quest(q)
	# achievements (7 fields each)
	count = Types.to_int(d.pop_front())
	data.achievements.clear()
	for i in range(count):
		var a: Array = []
		for j in range(7):
			a.append(d.pop_front())
		data.achievements.append(Quest.achievement_from(a))
	data.achievements_changed.emit()
	# skills (one exp per skill)
	count = Types.to_int(d.pop_front())
	data.skill_exps.clear()
	for i in range(count):
		data.skill_exps.append(Types.to_int(d.pop_front()))
	data.skills_changed.emit()
	# shortcuts (slot, type, id)
	count = Types.to_int(d.pop_front())
	for i in range(count):
		var slot := Types.to_int(d.pop_front())
		var t := Types.to_int(d.pop_front())
		var id := Types.to_int(d.pop_front())
		data.set_shortcut(slot, t, id)
	_on_player_load()


func _read_item_room(d: Array) -> Dictionary:
	return {
		"slot": Types.to_int(d.pop_front()), "kind": Types.to_int(d.pop_front()),
		"number": Types.to_int(d.pop_front()), "dur": Types.to_int(d.pop_front()),
		"durMax": Types.to_int(d.pop_front()), "exp": Types.to_int(d.pop_front()),
	}


func _update_weapon() -> void:
	player.weapon_kind = data.weapon_kind()
	player.set_range()


func _on_player_load() -> void:
	if hud:
		hud.on_player_loaded(player)
		hud.update_bars(player)
	# Enter the world on the map WC_PLAYER named: the one they left the game on, or the server's
	# start map (gameserver config.json "start_map").
	teleport_maps(player.map_index)
	player.idle(player.orientation)
	# New players get a few chat tips pointing them at Guide Aria, whose quests teach the rest (the
	# server sends those tips as WC_NOTIFY group "TUTORIAL" -- gameserver tutorial.js).
	# Only for a brand-new character (no exp yet, checked now, before the tips'
	# delay), so they don't come back on every login. Each tip shows in the
	# alarm box too (_show_tutorial_tip), one at a time.
	var exps = player.stats.get("exp", {})
	var brand_new: bool = exps is Dictionary and Types.to_int(exps.get("base", 0)) == 0
	# The legal notice: shown once the map is revealed (_legal_notice_once).
	var notice_key := player.ename.to_lower()
	_legal_notice_pending = brand_new and not bool(Config.get_setting("legal_notice", notice_key, false))
	if _legal_notice_pending:
		Config.set_setting("legal_notice", notice_key, true)
	if brand_new and hud:
		var tut_keys := ["TUTORIAL_WELCOME", "TUTORIAL_1", "TUTORIAL_TALK"]
		_cancel_tutorial_tips()
		for i in range(tut_keys.size()):
			var key: String = tut_keys[i]
			# Kept so talking to the beginner NPC can cancel the ones not shown yet
			# (_on_talk_to).
			_tutorial_tip_delays.append(Game.after(3000 + 6000 * i, func():
				_show_tutorial_tip(key, true)))


# ------------------------------------------------------------ spawning

func _on_spawn(pkt: Array) -> void:
	var id := Types.to_int(pkt[0])
	var type := Types.to_int(pkt[1])
	var kind := Types.to_int(pkt[2])
	var ename := str(pkt[3]) if pkt[3] != null else ""
	var midx := Types.to_int(pkt[4])
	var px := Types.to_int(pkt[5])
	var py := Types.to_int(pkt[6])
	if current_map == null or not current_map.loaded or current_map.map_index != midx or id == player.id:
		return
	if entities.has(id):
		remove_entity(entities[id])
	if type == Types.EntityType.ITEM or type == Types.EntityType.ITEMLOOT:
		var item := ItemEntity.new()
		item.id = id
		item.type = type
		item.kind = kind
		item.map_index = midx
		item.orientation = Types.to_int(pkt[7]) if pkt.size() > 7 else 0
		item.count = Types.to_int(pkt[8]) if pkt.size() > 8 else 1
		item.set_pos(px, py)
		_add_entity(item)
		item.setup_item()
		return
	var e: Entity = null
	match type:
		Types.EntityType.PLAYER:
			e = Player.new()
		Types.EntityType.MOB:
			e = Mob.new()
		Types.EntityType.NPCSTATIC, Types.EntityType.NPCMOVE:
			e = Npc.new()
		Types.EntityType.NODE, Types.EntityType.BLOCK, Types.EntityType.TRAP:
			e = StaticEntity.new()
		_:
			return
	e.id = id
	e.type = type
	e.kind = kind
	e.map_index = midx
	e.ename = ename
	e.world = self
	_spawn_entity(pkt, e)


## Where a spawn packet carries its optional sprite override: right after each
## type's own fields (gameserver Messages.Spawn; the JS client's
## SPRITE_OVERRIDE_INDEX). Missing or empty means "draw the kind's own sprite".
const SPRITE_OVERRIDE_INDEX := {
	Types.EntityType.MOB: 12,
	Types.EntityType.NODE: 10,
	Types.EntityType.NPCSTATIC: 9,
	Types.EntityType.NPCMOVE: 9,
	Types.EntityType.TRAP: 9,
	Types.EntityType.BLOCK: 8,
}


## The server's sprite override if it sent one that exists, otherwise the
## sprite the entity's kind names in the shared data.
func _spawn_sprite(pkt: Array, e):
	var i: int = SPRITE_OVERRIDE_INDEX.get(e.type, -1)
	var sprite_override: String = str(pkt[i]) if i >= 0 and pkt.size() > i else ""
	if sprite_override != "":
		var def = GameData.get_sprite(sprite_override)
		if def != null:
			return def
		push_warning("Unknown sprite override \"%s\" for entity %d, using its kind's sprite" % [sprite_override, e.id])
	return GameData.get_sprite(e.get_sprite_name())


func _spawn_entity(pkt: Array, e) -> void:
	e.set_pos(Types.to_int(pkt[5]), Types.to_int(pkt[6]))
	var o := Types.to_int(pkt[7]) if pkt.size() > 7 else 2
	e.level = Types.to_int(pkt[8]) if pkt.size() > 8 else 0
	if e is Mob:
		e.setup_kind(e.kind, e.level)
		# The mob's real aggro (its area's "aggro" can override its kind's
		# isAggressive); older servers don't send it, so keep the kind's.
		if pkt.size() > 11:
			e.is_aggressive = Types.to_int(pkt[11]) == 1
	if pkt.size() > 10 and e is Character:
		e.set_hp_max(Types.to_int(pkt[10]))
		e.set_hp(Types.to_int(pkt[9]))
	_add_entity(e)
	if e is Player:
		e.set_sprite_by_index(0, Types.to_int(pkt[12]) if pkt.size() > 12 else 0)
		e.set_sprite_by_index(1, Types.to_int(pkt[13]) if pkt.size() > 13 else 0)
	elif e is Mob:
		e.set_sprite(_spawn_sprite(pkt, e))
	elif e is Npc:
		e.set_sprite(_spawn_sprite(pkt, e))
		e.npc_quest_id = Types.to_int(pkt[8]) if pkt.size() > 8 else 0
		if e.ename == "" and e.type == Types.EntityType.NPCSTATIC:
			e.ename = e.title()
		npcs[e.id] = e
	elif e is StaticEntity:
		match e.type:
			Types.EntityType.NODE:
				e.set_sprite(_spawn_sprite(pkt, e))
				e.weapon_type = str(pkt[9]) if pkt.size() > 9 else ""
				e.idle_speed = 150 + randi_range(0, 150)
				e.animate("idle_down", e.idle_speed)
			Types.EntityType.BLOCK:
				e.set_sprite(_spawn_sprite(pkt, e))
				var parts: PackedStringArray = str(e.ename).split("-")
				e.animate(parts[1] if parts.size() > 1 else "idle", e.idle_speed)
			Types.EntityType.TRAP:
				e.set_sprite(_spawn_sprite(pkt, e))
				e.animate("on", e.idle_speed)
	if e is EntityMoving:
		e.set_orientation(o)
		e.idle(o)
	if e is Character:
		var c: Character = e
		c.request_path_cb = func(px: int, py: int):
			var p2 := find_path(c, px, py)
			return p2 if p2.size() > 1 else null
		c.death_cb = func(): _on_entity_death(c)


func _on_entity_death(c) -> void:
	if c == player:
		return
	if player.target == c:
		player.disengage()
		player.cancel_attack_delay()
		player.target_index = 0
	c.is_dying = true
	c.force_stop()
	c.freeze = true
	var death = GameData.get_sprite("death")
	if death:
		c.set_sprite(death)
		c.current_anim = null
		c.set_animation("death", 150, 1, func():
			c.is_dead = true
			remove_entity(c))
	else:
		remove_entity(c)
	if is_visible_entity(c) and audio:
		audio.play_sound("kill%d" % randi_range(1, 2))


func _on_despawn(d: Array) -> void:
	if d.size() > 1 and map_index != Types.to_int(d[1]):
		return
	var e = entities.get(Types.to_int(d[0]))
	if e == null or e == player:
		return
	if e is Character:
		if not e.is_dying and not e.is_dead:
			e.die()
	else:
		remove_entity(e)
	e.clean()


# ------------------------------------------------------------- movement

func _on_entity_move(d: Array) -> void:
	var time := Types.to_int(d[0])
	var m := Types.to_int(d[1])
	var id := Types.to_int(d[2])
	var o := Types.to_int(d[3])
	var state := Types.to_int(d[4])
	var speed := Types.to_int(d[5])
	var px := Types.to_int(d[6])
	var py := Types.to_int(d[7])
	if map_status < 2 or map_index != m or m != player.map_index:
		return
	var e = entities.get(id)
	if e == null or e.is_dying or e.is_dead or not (e is EntityMoving):
		return
	if e == player:
		if not (player.x == px and player.y == py):
			player.reset_position(px, py)
			player.set_freeze(Constants.G_ROUNDTRIP)
			client.send_sync_time(Game.unix_ms())
		return
	e.set_move_rate(speed)
	e.server_move(time, o, state, px, py)


func _on_entity_move_path(pkt: Array) -> void:
	var d := pkt.duplicate()
	var time := Types.to_int(d.pop_front())
	var m := Types.to_int(d.pop_front())
	var id := Types.to_int(d.pop_front())
	d.pop_front() # orientation
	d.pop_front() # interrupted
	var speed := Types.to_int(d.pop_front())
	var path: Array = []
	for n in d:
		if n is Array and n.size() >= 2:
			path.append([Types.to_int(n[0]), Types.to_int(n[1])])
	if map_status < 2 or map_index != m or m != player.map_index or path.is_empty():
		return
	var e = entities.get(id)
	if e == null or e == player or e.is_dying or e.is_dead or not (e is EntityMoving):
		return
	var lock := Constants.G_LATENCY - (Game.world_time() - time) + Constants.G_UPDATE_INTERVAL
	lock = clampi(lock, 0, Constants.G_LATENCY)
	e.force_stop()
	e.set_pos(path[0][0], path[0][1])
	var fn := func():
		if not is_instance_valid(e) or e.is_dying or e.is_dead:
			return
		if path.size() < 2:
			return
		if speed > 0:
			e.set_move_rate(speed)
		e.move_along(path)
	if lock == 0:
		fn.call()
	else:
		Game.after(lock, fn)


# --------------------------------------------------------------- combat

## [entityId, skillId, remainingMs, skillId, remainingMs, ...]: the timed
## skill effects now on an entity (empty list = none left).
func _on_skill_effects(d: Array) -> void:
	if d.is_empty():
		return
	var e = entities.get(Types.to_int(d[0]))
	if e == null or not (e is Character) or not is_instance_valid(e):
		return
	var now := Time.get_ticks_msec()
	var old := {}
	for se in e.skill_effects:
		old[se.skill] = se
	var list: Array = []
	var i := 1
	while i + 1 < d.size():
		var idx := Types.to_int(d[i])
		var ms := Types.to_int(d[i + 1])
		i += 2
		if GameData.get_skill(idx).is_empty():
			continue
		var until := now + ms if ms > 0 else 0
		var total := ms
		# Same cast still running (another effect on the entity changed):
		# keep its full length so the icon's countdown doesn't restart.
		var prev = old.get(idx)
		if prev != null and until > 0 and absi(int(prev.until) - until) < 500:
			total = int(prev.total)
			until = int(prev.until)
		list.append({"skill": idx, "kind": SkillFx.kind_of(idx), "debuff": SkillFx.is_debuff(idx),
			"until": until, "total": total})
	e.set_skill_effects(list)


## [sourceId, skillId, targetId, ...]: a skill was cast; play its particle
## burst on each target (the first is the main one).
func _on_skill_cast(d: Array) -> void:
	if d.size() < 2:
		return
	var idx := Types.to_int(d[1])
	# Our own cast went through: its cooldown starts now (a rejected cast
	# never gets here, so it starts none).
	if player != null and Types.to_int(d[0]) == player.id:
		actions.skill_confirmed(idx)
	for i in range(2, d.size()):
		var e = entities.get(Types.to_int(d[i]))
		if e != null and is_instance_valid(e) and is_visible_entity(e, 2):
			SkillFx.burst(self, e, idx, i == 2)


func _on_damage(d: Array) -> void:
	var s = entities.get(Types.to_int(d[0]))
	var t = entities.get(Types.to_int(d[1]))
	if s == null or t == null:
		return
	var o := Types.to_int(d[2])
	var hp_mod := Types.to_int(d[3])
	# d[10] = 1: a weapon attack (not a DoT tick / trap). Another player's
	# bow attack: draw its arrow (ours was drawn when we attacked).
	if s != player and s is Player and d.size() > 10 and Types.to_int(d[10]) == 1 \
			and s.shoots_arrows() and (is_visible_entity(s, 2) or is_visible_entity(t, 2)):
		SkillFx.shoot_arrow(self, s, t)
	_on_change_points([t.id, d[4], d[5], hp_mod, d[7], d[8], d[6], Types.to_int(d[9]) if d.size() > 9 else 0])
	# Another character attacked: it turns to its target and swings / draws.
	# d[10] says whether this was an attack; it used to be guessed from
	# hp_mod < 0, so misses showed no swing (a bow user stood still while its
	# arrow flew) and DoT ticks made the caster swing every 2 seconds. Older
	# servers don't send d[10]: keep the old guess for them.
	var is_attack := Types.to_int(d[10]) == 1 if d.size() > 10 else hp_mod < 0
	if is_attack and s != player and s is Character and is_instance_valid(s):
		# The server's orientation is the attacker's own facing; if it doesn't
		# face the target (stale, or an older client), turn it to.
		s.set_orientation(o)
		if not s.is_facing_entity(t):
			s.look_at_entity(t)
		s.hit(s.orientation)


func _on_change_points(d: Array) -> void:
	var id := Types.to_int(d[0])
	var hp := Types.to_int(d[1])
	var hp_max := Types.to_int(d[2])
	var hp_mod := Types.to_int(d[3])
	var ep := Types.to_int(d[4])
	var ep_max := Types.to_int(d[5])
	var crit := Types.to_int(d[7]) if d.size() > 7 else 0
	if id <= 0:
		return
	var e = entities.get(id)
	if e == null or not (e is Character):
		return
	# damage info (clientcallbackscombat.js showDamageInfo)
	if hp_mod == 0:
		add_info("miss", e.x, e.y - 15, "health")
	elif hp_mod < 0:
		add_info(str(-hp_mod), e.x, e.y - 15, "crit" if crit > 0 else "inflicted", 1500 if crit > 0 else 1000)
		if is_visible_entity(e) and audio:
			audio.play_sound("hurt")
	else:
		add_info(str(hp_mod), e.x, e.y - 15, "healed")
	e.stats.hpMax = hp_max
	e.stats.epMax = ep_max
	e.stats.ep = clampi(ep, 0, ep_max)
	e.stats.hp = clampi(hp, 0, hp_max)
	if e.stats.hp == 0 and not e.is_dying and not e.is_dead:
		e.die()
	if e == player:
		if hud:
			hud.update_bars(player)
	elif hud and player.target == e:
		hud.set_target(e)


func _on_stat(d: Array) -> void:
	var stat_type := str(d[0])
	var value := Types.to_int(d[1])
	var change := Types.to_int(d[2])
	var parts := stat_type.split(".")
	if parts.size() == 2:
		if not player.stats.has(parts[0]) or not (player.stats[parts[0]] is Dictionary):
			player.stats[parts[0]] = {}
		player.stats[parts[0]][parts[1]] = value
	else:
		player.stats[stat_type] = value
	if stat_type == "exp.base":
		player.level = Types.get_level(value)
		if change > 0:
			add_info("+%d exp" % change, player.x, player.y, "experience", 3000)
		if hud:
			hud.update_bars(player)


func _on_stat_info(d: Array) -> void:
	var keys := ["attack", "defense", "health", "energy", "luck", "free", "hp", "hpMax", "ep", "epMax"]
	for i in range(mini(keys.size(), d.size())):
		player.stats[keys[i]] = Types.to_int(d[i])
	data.stats_changed.emit()
	if hud:
		hud.update_bars(player)


func _on_level_up(d: Array) -> void:
	var t := str(d[0])
	var lvl := Types.to_int(d[1])
	if t == "base":
		# lang.json LEVELUP_STRONGER, same as the web client.
		var msg := GameData.tr_lang("LEVELUP_STRONGER")
		if msg == "LEVELUP_STRONGER":   # cached shared data older than this key
			msg = "You reached level {0} and have grown stronger!"
		_level_alarm(Types.format(msg, [lvl]))
		# Always shown: WC_STAT exp.base usually sets player.level first.
		_level_info("Level %d" % lvl, "levelUp", 5000)
		if player.level != lvl:
			player.level = lvl
			if hud:
				hud.update_bars(player)
	else:
		_level_info("%s Level %d" % [t.capitalize(), lvl], "minorLevelUp", 3500)
		_level_alarm("%s level %d" % [t.capitalize(), lvl])
		if player.stats.exp is Dictionary and d.size() > 2:
			player.stats.exp[t] = Types.to_int(d[2])


func _on_item_level_up(d: Array) -> void:
	var t := Types.to_int(d[0])
	var lvl := Types.to_int(d[1])
	# d[0] is the equipment slot the item sits in.
	var r = data.equipment[t] if t >= 0 and t < data.equipment.size() else null
	var item_name := ItemTypes.name_of(int(r.kind)) if r != null else ("Weapon" if t == PlayerData.WEAPON_SLOT else "Armor")
	_level_info("%s +%d" % [item_name, lvl], "minorLevelUp", 3500)
	_level_alarm("%s is now +%d" % [item_name, lvl])


## Level-up alert in the alarm box (like quests/achievements) with the
## menu bar's player icon. `icon` overrides it (skill level ups show the
## skill's icon).
## Green level-up text that rises above the player and fades out (like exp).
## Starts half a tile higher so it doesn't sit on top of the "+N exp" text.
func _level_info(text: String, kind := "minorLevelUp", ms := 3500) -> void:
	if player:
		add_info(text, player.x, player.y - (TS >> 1), kind, ms)


func _level_alarm(body: String, icon: Texture2D = null) -> void:
	if hud:
		hud.alarm("Level Up!\n" + body, 0, "levelup", icon)


# ----------------------------------------------------------- social etc

func _on_chat(d: Array) -> void:
	var id := Types.to_int(d[0])
	var msg := str(d[2]) if d.size() > 2 else ""
	if msg.begins_with("/") and hud:
		# ChatHandler.processRecievers()
		if msg.begins_with("/rn "):
			hud.add_chat("", msg.substr(4), Color(1, 1, 0))
			return
		if msg.begins_with("/1 "):
			hud.add_chat("", msg.substr(3), Color.WHITE)
			return
		if msg.begins_with("// "):
			hud.add_chat("", msg.substr(3), Color("#00BFFF"))
			return
		if msg.begins_with("///"):
			hud.add_chat("", msg.substr(3).strip_edges(), Color("#FFA500"))
			return
	var e = entities.get(id)
	if e != null:
		if is_visible_entity(e) and not CrazySDK.disable_chat:
			bubble(e, msg)
		if hud:
			hud.add_chat(e.ename, msg, Color(1, 1, 0))
	elif hud:
		# not in view (e.g. on another map): the server sends the name
		hud.add_chat(str(d[3]) if d.size() > 3 else str(d[1]), msg, Color(0.65, 1, 0.98))
	if audio and not CrazySDK.disable_chat:
		audio.play_sound("chat")


## The beginner NPC (gameserver/data/maps/map1/entity.json), whom the welcome
## tips point new players to. Same in the web client (gameui.js).
const TUTORIAL_GUIDE_NAME := "Guide Aria"
## The welcome tips waiting to show (Game.after delays).
var _tutorial_tip_delays: Array = []


func _cancel_tutorial_tips() -> void:
	for d in _tutorial_tip_delays:
		if d:
			d.cancel()
	_tutorial_tip_delays.clear()


## A conversation with `entity` started (show_dialogue): if it's the beginner
## NPC, the welcome is done -- take away the welcome alert (showing or waiting)
## and the welcome tips not shown yet, which tell the player to go and find her.
func _on_talk_to(entity) -> void:
	if entity == null or str(entity.ename) != TUTORIAL_GUIDE_NAME:
		return
	if hud:
		hud.remove_alarms("welcome")
	_cancel_tutorial_tips()


## One tutorial tip (a lang.json key): shown in the alarm box, like an achievement, so it can't be
## missed, and as a yellow "[TUTORIAL]: ..." chat line, to read again later. Same in the web client
## (gameui.js showTutorialTip). Phones and tablets get the "<key>_TOUCH" version when there is one
## (Quest.lang_variant).
## `welcome`: one of the welcome tips for a character with 0 exp (see the tips on entering the
## world), which point to Guide Aria -- tagged "welcome", so talking to her takes away the ones
## still waiting (_on_talk_to). The first one is titled "Welcome!". The server's tips (quest
## steps, gameserver tutorial.js) are tagged "tutorial".
func _show_tutorial_tip(key: String, welcome := false) -> void:
	if hud and is_instance_valid(hud):
		var lang_key := key
		if Quest.is_touch_ui() and GameData.lang.has(key + "_TOUCH"):
			lang_key += "_TOUCH"
		var text := GameData.tr_lang(lang_key)
		hud.add_game_notification("[" + GameData.tr_lang("TUTORIAL") + "]", text)
		var title_key := "TUTORIAL_WELCOME_TITLE" if key == "TUTORIAL_WELCOME" else "TUTORIAL_TIP_TITLE"
		var title := GameData.tr_lang(title_key)
		if title == title_key:   # cached shared data older than this key
			title = "Welcome!" if key == "TUTORIAL_WELCOME" else "Tutorial"
		hud.alarm(title + "\n" + text, _tutorial_alarm_ms(text), "quest", null, "welcome" if welcome else "tutorial")


## How long a tutorial tip stays in the alarm box: long enough to read it (about 15 characters a
## second), 5 to 12 seconds.
func _tutorial_alarm_ms(text: String) -> int:
	return clampi(2000 + text.length() * 65, 5000, 12000)


func _on_notify(pkt: Array) -> void:
	# The server telling us whether admin mode is on (gameserver player.js sendAdminMode()): not a
	# chat message.
	if pkt.size() > 0 and str(pkt[0]) == "ADMIN_MODE":
		# kept on the world, not the player, so it holds whenever the player is created
		admin_mode = pkt.size() > 2 and Types.to_int(pkt[2]) == 1
		if hud:
			hud.set_keep_chat(admin_mode)
		return
	if pkt.size() > 0 and str(pkt[0]) == "NPC_NO_QUESTS":
		# gameserver PlayerQuests.sendNpcQuestState(): [group, "", npcQuestId...]
		npc_no_quests.clear()
		for i in range(2, pkt.size()):
			npc_no_quests[Types.to_int(pkt[i])] = true
		return
	if pkt.size() > 0 and str(pkt[0]) == "QUEST_REWARDS_PENDING":
		# At login: NPCs holding a quest reward we haven't collected yet
		# (gameserver PlayerQuests.sendPendingRewards()) -- go back to them.
		for i in range(2, pkt.size()):
			quest_return[Types.to_int(pkt[i])] = true
		return
	var d := pkt.duplicate()
	var group := str(d.pop_front())
	var text := str(d.pop_front())
	# Tutorial tips from the server (gameserver tutorial.js): a lang key.
	if group == "TUTORIAL":
		_show_tutorial_tip(text)
		return
	var msg := GameData.tr_lang(text)
	if not d.is_empty():
		msg = Types.format(msg, d)
	if group.begins_with("GLOBAL"):
		if hud:
			hud.announce(text, 10000)
		return
	if group.begins_with("NOTICE"):
		if hud:
			hud.announce(msg, 10000)
		return
	if hud:
		if (group.begins_with("SHOP") or group.begins_with("INVENTORY")) and hud.shop_window_open():
			hud.notify(msg)
		hud.add_notification(msg)


## WC_SPEECH (NPC speech / quest dialogue).
## [npcId, langPath, vars(, delay)] -- the gameserver picks the lang
## entry (gameserver/js/quests/questtext.js) and sends its path; the client retrieves
## the lang value and fills in the variables. `vars` are the server's
## positional {0},{1}... values (NPC names etc.). Quest variables (%name%,
## %count%...) come from the player's active quest belonging to this NPC, if
## any -- e.g. the server sends just the in-progress text when the player
## re-talks to the quest's NPC. A quest offer is activated
## server-side when it ends; show_dialogue() reports the end (CW_QUEST) so a
## player who skipped through doesn't wait -- ignored if nothing is pending.
## delay is only sent when it differs from Types.DIALOGUE_DELAY_DEFAULT.
func _on_speech(pkt: Array) -> void:
	var npc = entities.get(Types.to_int(pkt[0]) if pkt.size() > 0 else -1)
	if npc == null or not (npc is Npc):
		return
	var path = pkt[1] if pkt.size() > 1 else []
	var vars = pkt[2] if pkt.size() > 2 else []
	# The NPC handing over a quest reward (gameserver EntityQuests.giveReward()):
	# collected, no more going back to it. (Not sent when the inventory is full
	# -- the reward stays pending.)
	if path is Array and path.size() > 0 and str(path[0]) == "QUESTS_REWARD":
		quest_return.erase(npc.npc_quest_id)
	# The quest this speech is about: an authored quest's text path names it
	# (["QUESTS", "<quest id>", stage]), so use that one -- it stays right even
	# if this NPC's npc_quest_id no longer matches the player's copy of the
	# quest (NPC ids change with a map's spawn order), or the NPC has more than
	# one quest in progress. Generated quests use shared text paths, so they're
	# still found by NPC.
	var quest = null
	if path is Array and path.size() > 1 and str(path[0]) == "QUESTS":
		var qid := Types.to_int(path[1])
		if data.quests.has(qid) and data.quests[qid].status != Quest.Status.COMPLETE:
			quest = data.quests[qid]
	if quest == null:
		for q in data.quests.values():
			if q.npc_quest_id == npc.npc_quest_id and q.status != Quest.Status.COMPLETE:
				quest = q
				break
	if quest != null:
		var qv := Quest.get_quest_vars(quest.type, quest.object, quest.object2, quest.count)
		if vars is Array:
			for i in range(vars.size()):
				qv[str(i)] = vars[i]
		elif vars is Dictionary:
			qv.merge(vars, true)
		vars = qv
	var message := Quest.lang_lines(path, vars)
	if message.is_empty():
		return
	npc.dialogue = message
	npc.dialogue_index = 0
	npc.dialogue_delay = Types.to_int(pkt[3]) if pkt.size() > 3 else 0
	npc.report_speech_end = true
	player.dialogue_entity = npc
	show_dialogue()


func _quest_alarm(q) -> void:
	if q == null or hud == null:
		return
	if q.status == 0:
		hud.alarm("Quest Found\n%s" % q.summary, 0, "quest")
	elif q.status == 2:
		hud.alarm("Quest Completed\n%s" % q.summary, 0, "quest")


## clientcallbacksquest.js onQuest + questSpeech
## WC_DAILY_TASKS (gameserver world/dailytasks.js): the Quests window's Daily
## tab, and the alert for a task that just completed.
func _on_daily_tasks(d: Array) -> void:
	var just_done: Array = data.set_daily(d)
	if hud == null:
		return
	for t in just_done:
		var title := GameData.tr_lang("DAILY_TASK_COMPLETE")
		var reward := GameData.tr_lang("DAILY_TASK_REWARD", [t.xp, t.gold])
		hud.alarm(title + "\n" + PlayerData.daily_task_text(t) + " - " + reward, 0, "quest")
	# The last of the day's tasks just completed: one more alert, after that
	# task's own (the alarm box shows them in turn).
	if just_done.size() > 0 and data.daily_all_done():
		var left := maxi(0, int(round((data.daily_reset_at - Time.get_ticks_msec()) / 60000.0)))
		var when := "%dh %dm" % [left / 60, left % 60] if left >= 60 else "%dm" % left
		hud.alarm(GameData.tr_lang("DAILY_TASKS_ALL_DONE") + "\n" + GameData.tr_lang("DAILY_TASKS_ALL_DONE_TEXT", [when]), 0, "quest")


func _on_quest(d: Array) -> void:
	var q: Quest = data.set_quest(d)
	var npc = null
	for n in npcs.values():
		if n.npc_quest_id == q.npc_quest_id:
			npc = n
	# Completed with a reward to collect: guide the player back to the quest's
	# NPC until the reward is actually handed over (its QUESTS_REWARD speech,
	# see _on_speech()) -- a full inventory keeps it. This includes item
	# hand-ins, whose reward comes on the next talk. Nothing to collect, no
	# trip back.
	if q.status == Quest.Status.COMPLETE and q.has_reward:
		quest_return[q.npc_quest_id] = true
	if npc != null:
		bubbles.erase(npc.id)
	if npc != null and player.can_interact(npc) and not q.desc.is_empty():
		npc.dialogue = q.desc.duplicate(true)
		npc.dialogue_index = 0
		npc.dialogue_delay = q.delay
		npc.report_speech_end = false
		npc.quest = q
		player.dialogue_entity = npc
		show_dialogue()
	elif hud:
		var states := ["Quest started", "Quest updated", "Quest complete"]
		hud.add_notification("%s: %s (%s)" % [states[clampi(q.status, 0, 2)], q.summary, q.progress_text()])
		_quest_alarm(q)


func _on_gold(d: Array) -> void:
	var before := int(player.gold[0]) + int(player.gold[1])
	player.gold = [Types.to_int(d[0]), Types.to_int(d[1])]
	# Gold gained (not just moved between inventory and bank).
	if int(player.gold[0]) + int(player.gold[1]) > before and audio:
		audio.play_sound("gold")
	player.gems = Types.to_int(d[2]) if d.size() > 2 else player.gems
	data.set_gold(player.gold[0], player.gold[1], player.gems)
	if hud:
		hud.update_bars(player)


func _on_item_slot(d: Array) -> void:
	data.apply_item_slot(d)
	if Types.to_int(d[0]) == PlayerData.Store.EQUIPMENT:
		_update_weapon()


func _on_set_sprite(d: Array) -> void:
	var e = entities.get(Types.to_int(d[0]))
	if e == null:
		return
	if e is Player:
		e.set_sprite_by_index(0, Types.to_int(d[1]))
		e.set_sprite_by_index(1, Types.to_int(d[2]))
	else:
		var def = GameData.get_sprite(GameData.get_appearance_sprite(Types.to_int(d[1])))
		if def:
			e.set_sprite(def)


# ======================================================================
# Input
# ======================================================================

func say(text: String) -> void:
	text = text.strip_edges()
	if text == "":
		return
	# Admin "/select" with no entity id: select the entity the player has targeted, by sending its id
	# (the server checks the player is an admin and that it's a selectable NPC -- gameserver
	# packets/admincommands.js).
	if text.to_lower() == "/select" and player != null and player.target != null:
		text = "/select %d" % player.target.id
	# a typed /select replaces whatever a click selected (_admin_select_entity())
	if text.to_lower() == "/select" or text.to_lower().begins_with("/select "):
		_admin_selected = null
	if _chat_command(text):
		return
	client.send_chat(text.left(256))


## ChatHandler.processSenders(): client side chat commands.
func _chat_command(message: String) -> bool:
	var parts := message.split(" ", false, 5)
	var arg := parts[1] if parts.size() > 1 else ""
	match parts[0]:
		"/warp":
			warp_to(arg, parts[2] if parts.size() > 2 else "", parts[3] if parts.size() > 3 else "")
			return true
		"/party", "/invite":
			client.send([Types.Messages.CW_PARTY, 1, arg, 0])
			return true
		"/leader":
			client.send([Types.Messages.CW_PARTY, 3, arg, 0])
			return true
		"/leave":
			client.send([Types.Messages.CW_PARTY, 4, null, 0])
			return true
		"/kick":
			client.send([Types.Messages.CW_PARTY, 2, arg, 0])
			return true
		"/autopotion":
			auto_potion = int(arg)
			hud.add_notification("Auto potion at %d%% health." % auto_potion if auto_potion > 0 else "Auto potion off.")
			return true
		"/debug":
			# /debug on|off shows or hides the FPS / coordinate readout (no argument toggles it).
			var a := arg.to_lower()
			if a == "on" or a == "off" or a == "":
				hud.set_debug(a == "on" or (a == "" and not hud.is_debug_on()))
				hud.add_notification("Debug info %s." % ("on" if hud.is_debug_on() else "off"))
			else:
				hud.add_notification("Usage: /debug on|off")
			return true
		"/id":
			var e = _hover
			if e:
				hud.add_notification("entity name: %s, id: %d, kind: %d, x: %d, y: %d" % [e.ename, e.id, e.kind, e.x, e.y])
			return true
	var lower := message.to_lower()
	if lower == "/guild" or lower.begins_with("/guild ") or message.begins_with("/g ") or lower.begins_with("guild:"):
		_guild_command(message)
		return true
	var pattern := message.substr(0, 3)
	match pattern:
		"/w ":
			var n := player.ename
			client.send_chat("/s " + n + ": " + message.substr(3))
			return true
		"// ":
			client.send_chat("// " + player.ename + ": " + message.substr(3))
			return true
		"///":
			client.send_chat("/// " + player.ename + ": " + message.substr(3))
			return true
	return false


func screen_to_world(screen: Vector2) -> Vector2:
	return get_canvas_transform().affine_inverse() * screen


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and not event.is_echo():
		for a in MOVE_ACTIONS:
			if event.is_action(a) and event.is_pressed():
				_key_down_at[a] = Time.get_ticks_msec()
	if event is InputEventScreenTouch or event is InputEventScreenDrag:
		_track_long_press(event)
	if (event is InputEventScreenTouch or event is InputEventScreenDrag) and _pinch_input(event):
		get_viewport().set_input_as_handled()
		return
	if (event is InputEventScreenTouch or event is InputEventScreenDrag) and _finger_tap_input(event):
		get_viewport().set_input_as_handled()
		return
	if player == null or not started or map_status < 2:
		return
	if event is InputEventMouseMotion:
		_update_hover(event.position)
		return
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_RIGHT:
		var rp := screen_to_world(event.position)
		var e = get_entity_at(int(rp.x), int(rp.y))
		if e is Player and e != player and hud:
			hud.show_player_menu(e)
			get_viewport().set_input_as_handled()
		return
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		var wp := screen_to_world(event.position)
		click(int(wp.x), int(wp.y))
		get_viewport().set_input_as_handled()
		return
	if not (event is InputEventKey):
		return
	if event.is_echo():
		return
	var dirs := {
		"move_up": Types.Orientation.UP, "move_down": Types.Orientation.DOWN,
		"move_left": Types.Orientation.LEFT, "move_right": Types.Orientation.RIGHT,
	}
	for action in dirs:
		if event.is_action(action):
			var down: bool = event.is_pressed()
			if down and not _keys_down.get(action, false):
				_keys_down[action] = true
				player.key_input(dirs[action], true)
			elif not down and _keys_down.get(action, false):
				_keys_down[action] = false
				player.key_input(dirs[action], false)
				if not _keys_down.values().has(true):
					_arrival_until_release = false
			get_viewport().set_input_as_handled()
			return
	if not event.is_pressed():
		return
	if event.is_action("interact"):
		make_player_interact_next_to()
	elif event.is_action("target_next"):
		player_target_closest_entity(1)
	elif event.is_action("target_prev"):
		player_target_closest_entity(-1)
	elif event.is_action("toggle_music") and audio:
		audio.toggle_music(map_index)
	elif event.is_action("toggle_debug") and hud:
		hud.toggle_debug()
	else:
		return
	get_viewport().set_input_as_handled()


func release_keys() -> void:
	for action in _keys_down.keys():
		if _keys_down[action]:
			_keys_down[action] = false
	if player:
		player.key_input(player.orientation, false)



# ======================================================================
# Harvesting, blocks, misc packets (rest of the JS client)
# ======================================================================

## game.makePlayerHarvest(): use an axe/hammer on a tree / rock tile. The
## right tool is equipped from the inventory first when needed.
func make_player_harvest(px: int, py: int) -> void:
	var p := player
	var t := current_map.harvest_tile_type(px >> 4, py >> 4)
	if t == "":
		if data.has_harvest_weapon():
			hud.add_notification(GameData.tr_lang("HARVEST_WRONG_TYPE", [data.weapon_type()]))
		else:
			hud.add_notification(GameData.tr_lang("HARVEST_NO_WEAPON"))
		return
	if not ensure_harvest_weapon(t):
		if data.has_harvest_weapon():
			hud.add_notification(GameData.tr_lang("HARVEST_WRONG_TYPE", [t]))
		else:
			hud.add_notification(GameData.tr_lang("HARVEST_NO_WEAPON"))
		return
	p.look_at_tile(px, py)
	p.harvest_on(t)
	client.send_harvest(px, py)


# ------------------------------------------------- harvest weapon auto-swap
# Harvesting a node / tile that needs a weapon type the player isn't holding
# equips one of that type from the inventory; when the harvest ends (done or
# aborted) the weapon it replaced is equipped again. Equipping is a swap on
# the server, so the old weapon lands in the tool's inventory slot.

## {prev_kind, tool_kind, slot} while a swap is waiting to be undone.
var _harvest_swap: Dictionary = {}


## Inventory slot of the best weapon of type `t` ("axe", "hammer") the
## player can equip, -1 if none. Weapons above the player's level are skipped
## (the server refuses to equip them); then unbroken beats broken (durability
## 0), then highest weapon level (modifier), enchant, durability.
func harvest_weapon_slot(t: String) -> int:
	var best := -1
	var best_rank: Array = []
	for i in range(data.inventory.size()):
		var r = data.inventory[i]
		if r == null:
			continue
		var k := int(r.kind)
		if not ItemTypes.is_weapon(k) or ItemTypes.type_of(k) != t:
			continue
		var wlevel := int(ItemTypes.data(k).get("modifier", 0))
		if wlevel > int(player.level):
			continue
		var rank := [1 if int(r.dur) > 0 else 0, wlevel, int(r.number), int(r.dur)]
		if best < 0 or _rank_greater(rank, best_rank):
			best = i
			best_rank = rank
	return best


func _rank_greater(a: Array, b: Array) -> bool:
	for i in range(a.size()):
		if a[i] != b[i]:
			return a[i] > b[i]
	return false


## Holding a weapon of type `t`, or carrying one to swap to.
func can_harvest_with(t: String) -> bool:
	return data.has_harvest_weapon(t) or harvest_weapon_slot(t) >= 0


## Make sure a weapon of type `t` is (being) equipped. False when the player
## has none.
func ensure_harvest_weapon(t: String) -> bool:
	if t == "any" or data.has_harvest_weapon(t):
		return true
	var slot := harvest_weapon_slot(t)
	if slot < 0:
		return false
	var kind := int(data.inventory[slot].kind)
	if _harvest_swap.is_empty():
		_harvest_swap = {"prev_kind": data.weapon_kind(), "tool_kind": kind, "slot": slot}
	else:
		# Already swapped for an earlier harvest that hasn't been undone:
		# keep the original weapon to go back to.
		_harvest_swap.tool_kind = kind
		_harvest_swap.slot = slot
	actions.use_item(PlayerData.Store.INVENTORY, slot)
	return true


## The harvest ended: re-equip the weapon ensure_harvest_weapon() replaced.
## Nothing when there was no swap, no weapon before it, or the player has
## changed weapon since.
func restore_harvest_weapon() -> void:
	if _harvest_swap.is_empty():
		return
	var s := _harvest_swap
	_harvest_swap = {}
	var prev := int(s.prev_kind)
	if prev <= 0 or data.weapon_kind() != int(s.tool_kind):
		return
	var slot := int(s.slot)
	var r = data.inventory[slot] if slot >= 0 and slot < data.inventory.size() else null
	if r == null or int(r.kind) != prev:
		slot = -1
		for i in range(data.inventory.size()):
			var ri = data.inventory[i]
			if ri != null and int(ri.kind) == prev:
				slot = i
				break
	if slot >= 0:
		actions.use_item(PlayerData.Store.INVENTORY, slot)


func _try_interact_harvest_tiles() -> bool:
	var p := player
	if p.has_target():
		return false
	# A harvest tile the player holds -- or carries -- the right weapon for.
	var ok := func(x: int, y: int) -> bool:
		var t := current_map.harvest_tile_type(x >> 4, y >> 4)
		return t != "" and can_harvest_with(t)
	var pos := p.next_tile()
	if ok.call(pos.x, pos.y):
		make_player_harvest(pos.x, pos.y)
		return true
	for spot in p.get_spots_around(p.x, p.y, 1):
		if spot.x == pos.x and spot.y == pos.y:
			continue
		if ok.call(int(spot.x), int(spot.y)):
			make_player_harvest(spot.x, spot.y)
			return true
	return false


## WC_HARVEST: [entityId, action (1 start, 2 stop), gx, gy, duration?]
func _on_harvest(d: Array) -> void:
	var e = entities.get(Types.to_int(d[0]))
	if e == null or not (e is Player):
		return
	var action := Types.to_int(d[1])
	if action == 1:
		if e.fsm != "HARVEST":
			e.look_at_tile(Types.to_int(d[2]), Types.to_int(d[3]))
			e.harvest_on("")
		if e == player and d.size() > 4:
			player.harvest_duration = Types.to_int(d[4])
	elif action == 2:
		e.force_stop()


## Block.pickup() / Block.place()
func pickup_block(b) -> void:
	player.holding_block = b
	client.send([Types.Messages.CW_BLOCK_MODIFY, 0, b.id, b.x, b.y])


func place_block(b) -> void:
	var pos := player.next_tile()
	var x := int(round(pos.x / float(TS)) * TS)
	var y := int(round(pos.y / float(TS)) * TS)
	if current_map.is_colliding(x, y):
		return
	b.set_pos(x, y)
	player.holding_block = null
	client.send([Types.Messages.CW_BLOCK_MODIFY, 1, b.id, b.x, b.y])


## WC_BLOCK_MODIFY: [entityId, type (0 pickup, 1 place), blockId]
func _on_block_modify(d: Array) -> void:
	var e = entities.get(Types.to_int(d[0]))
	var b = entities.get(Types.to_int(d[2]))
	if e == null or b == null or not (e is Player):
		return
	if Types.to_int(d[1]) == 0:
		e.holding_block = b
	else:
		e.holding_block = null


func _on_guild(d: Array) -> void:
	if d.size() >= 3 and Types.to_int(d[0]) == 3:
		if hud:
			hud.add_chat("[Guild] " + str(d[1]), str(d[2]), Color(0.47, 1, 0.55))
		if audio and not CrazySDK.disable_chat:
			audio.play_sound("chat")
		return
	data.apply_guild(d)


func send_guild(action: int, text = null, num = null) -> void:
	client.send([Types.Messages.CW_GUILD, action, text, num])


## /guild create|invite|accept|decline|kick|leader|leave, /g and guild: chat
## (gameserver guildhandler.js checks every rule and answers).
func _guild_command(message: String) -> void:
	if message.to_lower().begins_with("guild:") or message.begins_with("/g "):
		var text := message.substr(6 if message.to_lower().begins_with("guild:") else 3).strip_edges()
		if text == "":
			return
		if data.has_guild():
			send_guild(7, text.left(256))
		else:
			hud.add_notification("You are not in a guild.")
		return
	var rest := message.substr(6).strip_edges()
	var sp := rest.find(" ")
	var sub := (rest if sp < 0 else rest.substr(0, sp)).to_lower()
	var arg := "" if sp < 0 else rest.substr(sp + 1).strip_edges()
	var first := arg.split(" ", false)[0] if arg != "" else ""
	match sub:
		"create":
			if arg != "":
				send_guild(1, arg)
			else:
				hud.add_notification("Usage: /guild create <name>")
		"invite", "kick", "leader":
			if first == "":
				hud.add_notification("Usage: /guild %s <player>" % sub)
			else:
				send_guild({"invite": 2, "kick": 5, "leader": 6}[sub], first)
		"leave":
			send_guild(4)
		"accept", "decline":
			var answer := "no" if sub == "decline" else arg.to_lower()
			if answer != "yes" and answer != "no":
				hud.add_notification("Usage: /guild accept yes|no")
			elif not data.has_guild_invite():
				hud.add_notification("You have no guild invite, or it has expired.")
			else:
				data.guild_invite_at = 0
				send_guild(3, null, 1 if answer == "yes" else 0)
		_:
			hud.add_notification(GameData.tr_lang("GUILD_USAGE"))


func _party_names(d: Array) -> Array:
	# WC_PARTY type 2 carries the inviter's entity id - turn it into a name.
	if d.size() > 1 and Types.to_int(d[0]) == 2:
		var e = entities.get(Types.to_int(d[1]))
		return [2, e.ename if e != null else str(d[2] if d.size() > 2 else d[1])]
	return d


func _on_skill_xp(d: Array) -> void:
	var n := Types.to_int(d[0])
	for i in range(n):
		if d.size() > 2 + i * 2:
			var idx := Types.to_int(d[1 + i * 2])
			var before := data.skill_level_of(idx)
			data.set_skill_exp(idx, Types.to_int(d[2 + i * 2]))
			var after := data.skill_level_of(idx)
			if after > before:
				_level_info("%s Level %d" % [str(GameData.get_skill(idx).get("name", "Skill")), after])
				_level_alarm("%s skill level %d" % [str(GameData.get_skill(idx).get("name", "Skill")), after], ItemTypes.skill_icon(idx))


## WC_PLAYERINFO (stat dialog): exp values.
func _on_player_info(d: Array) -> void:
	var keys := ["base", "attack", "defense", "sword", "bow", "hammer", "axe", "logging", "mining"]
	if not (player.stats.get("exp") is Dictionary):
		player.stats["exp"] = {}
	for i in range(mini(keys.size(), d.size())):
		player.stats.exp[keys[i]] = Types.to_int(d[i])
	data.player_info_changed.emit()


## TOWN button (app.toggleWarp): open to everyone.
func warp_to_town() -> void:
	if started and map_status >= 2:
		teleport_maps(0)


## "/warp [map] [gx gy]" -- admins only (the server checks; others get "You do not have permission to use
## that command."). The map is a name from maplist.json with or without its folder ("map2_0_0" or
## "map2/map2_0_0"), a map index, or a split map such as "map2" (its warp point); no map means map 0.
## With gx gy it lands on that tile: a map named exactly (or by index) takes its own tiles ("/warp map2_0_0
## 100 100"); a split map named as a whole takes full-map tiles ("/warp map2 300 300"), and the part holding
## the tile is picked from maplist.json's areas. The server refuses a tile outside the map or a solid one.
func warp_to(want: String, sx: String = "", sy: String = "") -> void:
	want = want.strip_edges()
	if not (started and map_status >= 2):
		return
	var gx := -1
	var gy := -1
	if sx != "" or sy != "":
		if not (sx.is_valid_int() and sy.is_valid_int() and sx.to_int() >= 0 and sy.to_int() >= 0):
			if hud:
				hud.add_game_notification("Notification", "Usage: /warp map [gx gy], e.g. /warp map2 300 300 or /warp map2_0_0 100 100")
			return
		gx = sx.to_int()
		gy = sy.to_int()
	var names: Dictionary = map_list.maps   # map index -> file name
	var ids: Array = names.keys()
	ids.sort()
	var areas: Dictionary = map_list.get("areas", {})
	var index: int = 0 if want == "" else (want.to_int() if want.is_valid_int() else -1)
	if index < 0:
		for i in ids:
			if names[i] == want or str(names[i]).get_file() == want:
				index = i
				break
	if index < 0:
		var parts: Array = []
		for i in ids:
			var n = names[i]
			if str(n).begins_with(want + "/") or str(n).get_file().begins_with(want + "_"):
				parts.append(n)
		if gx >= 0 and not parts.is_empty():
			var found = null
			for n in parts:
				var a = areas.get(n)
				if a is Array and a.size() >= 4 and gx >= int(a[0]) and gy >= int(a[1]) \
						and gx < int(a[0]) + int(a[2]) and gy < int(a[1]) + int(a[3]):
					found = n
					break
			if found == null:
				if hud:
					hud.add_game_notification("Notification", "No part of %s holds tile %d,%d" % [want, gx, gy])
				return
			index = _map_index_of(found)
			gx -= int(areas[found][0])
			gy -= int(areas[found][1])
		else:
			for n in map_list.warps:
				if str(n).begins_with(want + "/") or str(n).get_file().begins_with(want + "_"):
					index = _map_index_of(n)
					break
	if index < 0 or not names.has(index):
		if hud:
			hud.add_game_notification("Notification", "Unknown map: %s" % want)
		return
	# gx, gy (tiles of the target map) ride in the teleport request's x/y; -1 means its start area
	teleport_maps(index, gx, gy, WARP_PORTAL)


## The game server pushed other shared data (ClientData): the map list may have
## changed, and maps loaded so far may be stale.
func _on_shared_data_changed() -> void:
	_load_map_list()
	map_cache.clear()


## The map index of a map-list file name ("map1/map1_3_1" -> 107), or -1.
func _map_index_of(file_name) -> int:
	for i in map_list.maps:
		if map_list.maps[i] == file_name:
			return i
	return -1


## maplist.json's "maps" -> {map index: file name}. The list groups each map's files under its name
## ({"map1": ["map1/map1_0_0", ...]}); a file's index is the map's number x 100 + its sub-index
## (map1/map1_3_1 -> 107, map3 -> 300), as on the game server (gameserver map/mapmanager.js). The
## older flat list (["map0", "map1", ...], index = position) still reads.
static func flatten_map_list(maps) -> Dictionary:
	var out := {}
	if maps is Array:
		for i in maps.size():
			if str(maps[i]) != "":
				out[i] = str(maps[i])
	elif maps is Dictionary:
		for group in maps:
			var num := str(group).trim_prefix("map")
			if not (str(group).begins_with("map") and num.is_valid_int()) or not (maps[group] is Array):
				push_error("World: map list group %s is not \"map<number>\": [files]" % group)
				continue
			var files: Array = maps[group]
			for sub in mini(files.size(), MAP_INDEX_STRIDE):
				if str(files[sub]) != "":
					out[num.to_int() * MAP_INDEX_STRIDE + sub] = str(files[sub])
	return out


func _load_map_list() -> void:
	var path := ClientData.maplist_path()   # the game server's pushed copy, else res://assets/maps/maplist.json
	var d = JSON.parse_string(FileAccess.get_file_as_string(path)) if FileAccess.file_exists(path) else null
	if not (d is Dictionary):
		push_error("World: cannot read %s" % path)
		return
	if d.get("maps") is Array or d.get("maps") is Dictionary: map_list.maps = flatten_map_list(d.maps)
	if d.get("warps") is Array: map_list.warps = d.warps
	if d.get("areas") is Dictionary: map_list.areas = d.areas


## Zoom used until the player picks one (Settings -> Zoom): TABLET_ZOOM on
## tablets, MOBILE_ZOOM on phones, otherwise DEFAULT_ZOOM.
static func default_zoom() -> float:
	if UiStyle.is_tablet():
		return TABLET_ZOOM
	if UiStyle.is_mobile():
		return MOBILE_ZOOM
	return DEFAULT_ZOOM


## npc_quest_ids of the NPCs the player should return to (guide arrows):
## a quest of theirs with an uncollected reward (quest_return), or a
## collect-items quest whose items are all gathered and only need handing in.
func quest_return_ids() -> Dictionary:
	var ids := quest_return.duplicate()
	if data:
		for q in data.quests.values():
			if q.type == Quest.QuestType.GETITEMKIND and q.status != Quest.Status.COMPLETE \
					and q.object2 != null and int(q.object2.count) > 0 and q.count >= int(q.object2.count):
				ids[q.npc_quest_id] = true
	return ids


## An NPC's quest state for the guide arrows / name colour:
##   "return"    -- go back to it (quest done / items to hand in)
##   "available" -- it has a new quest for the player
##   "none"      -- its quest is in progress, or nothing more for us
## `returns` (quest_return_ids()) can be passed in when already computed.
func npc_guide_state(npc, returns = null) -> String:
	var qid: int = npc.npc_quest_id
	var r: Dictionary = returns if returns != null else quest_return_ids()
	if r.has(qid):
		return "return"
	if npc_no_quests.has(qid):
		return "none"
	if data:
		for q in data.quests.values():
			if q.npc_quest_id == qid and q.status != Quest.Status.COMPLETE:
				return "none"
	return "available"


## How big the world is drawn compared with the Normal zoom (1 = Normal,
## bigger when zoomed in, smaller when zoomed out).
func zoom_factor() -> float:
	return game_scale / (BASE_SCALE / DEFAULT_ZOOM)


func set_zoom(z: float) -> void:
	game_scale = BASE_SCALE / maxf(z, 0.1)
	camera.zoom = Vector2(game_scale, game_scale)
	map_renderer.clear_all()
	_send_screen_config()


## Two-finger pinch on the map changes the zoom.
## Returns true when the event was used.
func _pinch_input(e: InputEvent) -> bool:
	if e is InputEventScreenTouch:
		if e.pressed:
			if e.index == 0:
				# Finger 0 means no other finger was down: drop anything stale
				# (a release lost to an app switch, say).
				_map_touches.clear()
				_pinching = false
				_pinch_leftover = false
			_map_touches[e.index] = e.position
			if _map_touches.size() == 2 and not _pinching and camera != null:
				var pts: Array = _map_touches.values()
				_pinching = true
				_pinch_dist0 = maxf(1.0, (pts[0] as Vector2).distance_to(pts[1]))
				_pinch_zoom0 = BASE_SCALE / game_scale
				return true
			return _pinching or _pinch_leftover
		var was_tracked := _map_touches.has(e.index)
		_map_touches.erase(e.index)
		if _pinching and _map_touches.size() < 2:
			_pinching = false
			_pinch_leftover = not _map_touches.is_empty()
			var z := clampf(snappedf(BASE_SCALE / game_scale, PINCH_SAVE_STEP), ZOOM_MIN, ZOOM_MAX)
			Config.set_setting("ui", "gamezoom", z)
			set_zoom(z)
			return true
		if _pinch_leftover:
			_pinch_leftover = not _map_touches.is_empty()
			return was_tracked
		return false
	if e is InputEventScreenDrag:
		if _map_touches.has(e.index):
			_map_touches[e.index] = e.position
		if _pinching and _map_touches.size() >= 2:
			var pts: Array = _map_touches.values()
			var d := maxf(1.0, (pts[0] as Vector2).distance_to(pts[1]))
			# Fingers apart = closer (a lower zoom value).
			_preview_zoom(clampf(_pinch_zoom0 * _pinch_dist0 / d, ZOOM_MIN, ZOOM_MAX))
			return true
		return _pinching or (_pinch_leftover and _map_touches.has(e.index))
	return false


## Camera-only zoom while pinching (cheap enough to do every frame).
func _preview_zoom(z: float) -> void:
	game_scale = BASE_SCALE / maxf(z, 0.1)
	camera.zoom = Vector2(game_scale, game_scale)


func _touch_slop() -> float:
	return TAP_SLOP * UiStyle.device_pixel_ratio()


## Watches map touches for a long press (does not use the event).
func _track_long_press(e: InputEvent) -> void:
	if e is InputEventScreenTouch:
		if e.pressed:
			_lp_index = e.index
			_lp_pos = e.position
			_lp_token += 1
			var token := _lp_token
			get_tree().create_timer(LONG_PRESS_MS / 1000.0).timeout.connect(func(): _fire_long_press(token))
		elif e.index == _lp_index:
			_lp_index = -1
	elif e is InputEventScreenDrag and e.index == _lp_index and e.position.distance_to(_lp_pos) > _touch_slop():
		_lp_index = -1


func _fire_long_press(token: int) -> void:
	if token != _lp_token or _lp_index < 0 or _pinching or player == null or not started or map_status < 2:
		return
	var wp := screen_to_world(_lp_pos)
	var e = _pick_entity_for_tap(int(wp.x), int(wp.y))
	if e is Player and e != player and hud:
		_finger_taps.erase(_lp_index)
		hud.show_player_menu(e, _lp_pos)
	_lp_index = -1


## Taps with a finger other than the first (no mouse click is made for
## those): a quick touch that hardly moves clicks the map like a tap.
func _finger_tap_input(e: InputEvent) -> bool:
	if e is InputEventScreenTouch:
		if e.index == 0:
			return false   # the first finger arrives as a mouse click
		if e.pressed:
			_finger_taps[e.index] = [e.position, Time.get_ticks_msec()]
			return true
		if not _finger_taps.has(e.index):
			return false
		var t: Array = _finger_taps[e.index]
		_finger_taps.erase(e.index)
		if Time.get_ticks_msec() - int(t[1]) <= TAP_MS and player != null and started and map_status >= 2:
			var wp := screen_to_world(e.position)
			click(int(wp.x), int(wp.y))
		return true
	if e is InputEventScreenDrag and _finger_taps.has(e.index):
		var t: Array = _finger_taps[e.index]
		if e.position.distance_to(t[0]) > _touch_slop():
			_finger_taps.erase(e.index)
		return true
	return false


## The entity a click / tap at world pixel (px, py) means. Touch screens: if
## the tap is on no sprite, the nearest mob / NPC / player / item / node
## within TAP_RADIUS_DP (at most a tile) counts.
func _pick_entity_for_tap(px: int, py: int):
	var e = get_entity_at(px, py)
	if (e != null and e != player) or not UiStyle.is_mobile():
		return e
	var r := minf(TAP_RADIUS_DP * UiStyle.device_pixel_ratio() / maxf(game_scale, 0.01), float(TS))
	var tap := Vector2(px, py)
	var best = null
	var best_d := r
	for c in entities.values():
		if c == null or c == player or c.hidden_by_area:
			continue
		if not (c is Character or c is ItemEntity or (c is StaticEntity and c.type == Types.EntityType.NODE)):
			continue
		var d := minf(tap.distance_to(Vector2(c.x, c.y)), tap.distance_to(Vector2(c.x, c.y - (TS >> 1))))
		if d <= best_d:
			best_d = d
			best = c
	return best if best != null else e


## On-screen joystick direction (0 = released).
func joystick_direction(o: int) -> void:
	if player == null or not started:
		return
	if _joy_dir != 0 and _joy_dir != o:
		player.key_input(_joy_dir, false)
	_joy_dir = o
	if o != 0:
		player.key_input(o, true)


func _check_auto_potion() -> void:
	if auto_potion <= 0 or player == null or player.is_dead:
		return
	var hp := int(player.stats.get("hp", 0))
	var mx := maxi(1, int(player.stats.get("hpMax", 1)))
	if hp * 100 / mx >= auto_potion or actions.item_cooldown_left() > 0:
		return
	for r in data.inventory:
		if r != null and ItemTypes.is_healing_item(int(r.kind)):
			actions.use_item(0, int(r.slot))
			return


func _input(event: InputEvent) -> void:
	if event is InputEventMouseMotion:
		_pointer_pos = event.position   # not consumed: the GUI / world still get it


## The hover also changes without the mouse moving: the map scrolls, an
## entity walks under / away from the pointer, dies or leaves. Re-checked
## every HOVER_REFRESH_MS at the last pointer position, so the cursor and
## the target preview follow; over the UI the cursor goes back to the
## default. Not on phones / tablets (no mouse cursor; the last touch point
## would keep picking entities as the map scrolls).
func _refresh_hover() -> void:
	if not started or map_status < 2 or player == null or _pointer_pos.x < 0:
		return
	if UiStyle.is_mobile():
		return
	var now := Time.get_ticks_msec()
	if now < _hover_next:
		return
	_hover_next = now + HOVER_REFRESH_MS
	_update_hover(_pointer_pos, hud != null and hud.is_pointer_over_ui())


## Mouse hover: cursor shape and target preview (game/gamecursor.js).
## `over_ui`: the pointer is on a HUD panel / window, so nothing in the world
## is under it.
func _update_hover(screen_pos: Vector2, over_ui := false) -> void:
	var e = null
	if not over_ui:
		var wp := screen_to_world(screen_pos)
		e = get_entity_at(int(wp.x), int(wp.y))
		if e == player:
			e = null
	if _hover != null and not is_instance_valid(_hover):
		_hover = null   # removed from the world
	# The shape can change on the same entity too (PvP target set / cleared).
	Cursors.set_shape(_hover_shape(e))
	if e == _hover:
		return
	_hover = e
	if hud and not player.has_target():
		hud.set_target(e)


func _hover_shape(e) -> String:
	if e is Mob or (e is Player and player.pvp_target == e):
		return "sword"
	if e is Npc:
		return "talk"
	if e is ItemEntity or (e is StaticEntity and e.type == Types.EntityType.NODE):
		return "loot"
	return "hand"
