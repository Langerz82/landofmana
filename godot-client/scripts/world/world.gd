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
## The in-game world: what every part of it shares, the entities, and the loop
## that runs the original fixed 16ms logic tick. Port of client/js/game/game.js.
## What it does is in its parts, listed below: game/ (client/js/game/*.js and
## updater/*.js) and callbacks/ (clientcallback/*.js).

signal disconnected(message: String)

const BASE_SCALE := 3.0
## Settings -> Zoom value called "Normal" (the default). Entity names are
## drawn at their normal size at this zoom and in proportion at the others.
const DEFAULT_ZOOM := 0.8          # "Normal" (also the reference size for names over the world)
const MOBILE_ZOOM := 0.6           # zoom on phones until the player picks one
const TABLET_ZOOM := 0.6           # zoom on tablets (incl. iPad Safari) until the player picks one
const ZOOM_MIN := 0.3              # Settings -> Zoom field range (closest)
const ZOOM_MAX := 1.2              # (furthest)
const ZOOM_STEP := 0.1             # Settings -> Zoom field increment
const PLAYER_KIND := 1

# The parts (game/, callbacks/).
var updater := Updater.new()
var movement := GameMovement.new()
var teleport := GameTeleport.new()
var doors := GameDoors.new()
var queries := EntityQueries.new()
var player_callbacks := PlayerCallbacks.new()
var targeting := InteractionTarget.new()
var combat := InteractionCombat.new()
var interaction := InteractionInput.new()
var dialogue := GameDialogue.new()
var texts := FloatingTexts.new()
var tutorial := Tutorial.new()
var view := WorldView.new()
var player_input := PlayerInput.new()
var touch_input := TouchInput.new()
var npc_guide := NpcGuide.new()
var commands := ChatCommands.new()
var callbacks := ClientCallbacks.new()

# What they share.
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
## when the NPC hands it over (QUESTS_REWARD speech, QuestCallbacks.on_speech()).
## Drawn as guide arrows by the Overlay.
var quest_return: Dictionary = {}
## NPCs (by npc_quest_id) on this map with no more quests for the player
## (server WC_NOTIFY "NPC_NO_QUESTS"): no plain guide arrows to them.
var npc_no_quests: Dictionary = {}
## Where the player stands with the main story (server WC_STORY), or null.
var story: Story = null
var player: Player
var admin_mode := false         # set by the server's ADMIN_MODE notify (SocialCallbacks.on_notify)
var map_list := MapList.new()
var current_map: MapData = null
var prev_map: MapData = null
var map_index := 0
var map_status := 0             # below 2: a teleport is under way (GameTeleport, MapCallbacks)
var pathfinder: Pathfinder
var started := false
var current_time := 0
var camera_area = null

var bubbles: Dictionary = {}    # entity id -> {entity, text, until}
var infos: Array = []           # floating combat texts

var data := PlayerData.new()     # inventory, bank, quests, skills... (PlayerData)
var actions: ItemActions         # item / shortcut / skill actions
var game_scale := BASE_SCALE     # 3x zoom, divided by the "zoom" setting

var _acc := 0.0
var _zone_timer := 0
var _obsolete_timer := 0


func _init() -> void:
	for part: WorldModule in [updater, movement, teleport, doors, queries, player_callbacks,
			targeting, combat, interaction, dialogue, texts, tutorial, view,
			player_input, touch_input, npc_guide, commands, callbacks]:
		part.attach(self)


func _ready() -> void:
	Game.world = self
	map_list.load_list()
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
	client.handlers.merge(GameMessages.for_world(self))
	client.disconnected.connect(_on_disconnected)
	client.server_error.connect(show_error)
	get_viewport().size_changed.connect(view.send_screen_config)


func start(info: Dictionary) -> void:
	player = Player.new()
	player.is_local = true
	player.ename = str(info.get("playername", ""))
	Quest.player_name = player.ename   # %player_name% in quest dialogue
	player.type = Types.EntityType.PLAYER
	player.kind = PLAYER_KIND
	player.world = self
	player_callbacks.install()
	if hud:
		hud.add_notification("Connecting to the game server...")
	client.connect_to_server(str(info.url), str(info.playername), str(info.hash))
	client.connected.connect(view.send_screen_config, CONNECT_ONE_SHOT)


func _exit_tree() -> void:
	if Game.world == self:
		Game.world = null


func _on_disconnected(message: String) -> void:
	started = false
	CrazySDK.gameplay_stop()
	show_error(message)
	disconnected.emit(message)


func show_error(message: String) -> void:
	if hud:
		hud.show_error(message)


## The game server pushed other shared data (ClientData): the map list may have
## changed, and maps loaded so far may be stale.
func _on_shared_data_changed() -> void:
	map_list.load_list()
	teleport.map_cache.clear()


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
	updater.update_characters()
	updater.update_transitions()
	updater.update_animations()
	texts.update()
	_periodic()
	actions.check_auto_potion()


func _render() -> void:
	if player == null:
		return
	for e in entities.values():
		e.sync_view()
	view.update_camera()
	player_input.refresh_hover()
	target_marker.queue_redraw()
	if overlay:
		overlay.queue_redraw()
	if hud:
		hud.update_debug(self)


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


# ======================================================================
# Entities
# ======================================================================

func init_player(died: bool) -> void:
	player.respawn(died)
	if hud:
		hud.set_target(null)


func clear_entities() -> void:
	for e in entities.values():
		if e != player:
			e.queue_free()
	entities.clear()
	npcs.clear()
	if story != null:
		story.exits.clear()   # the last map's; the server sends this one's
	bubbles.clear()
	if fx_layer:
		for c in fx_layer.get_children():
			c.queue_free()
	if player and player is Character:
		player.clear_skill_effects()
	if player:
		entities[player.id] = player


func add_entity(e: Entity) -> void:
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


func _remove_obsolete_entities() -> void:
	var ids: Array = []
	for e in entities.values():
		if e == player:
			continue
		if not queries.is_visible_entity(e, 64):
			ids.append(e.id)
	ids = ids.slice(0, 32)
	for id in ids:
		remove_entity(entities.get(id))
	if not ids.is_empty():
		client.send_who(ids)


# ======================================================================
# For the UI: what it asks of the parts
# ======================================================================

func say(text: String) -> void:
	commands.say(text)


func send_guild(action: int, text = null, num = null) -> void:
	commands.send_guild(action, text, num)


func click(px: int, py: int) -> void:
	interaction.click(px, py)


func make_player_interact_next_to() -> void:
	targeting.make_player_interact_next_to()


func player_target_closest_entity(inc: int) -> bool:
	return targeting.player_target_closest_entity(inc)


func make_player_attack(e) -> bool:
	return combat.make_player_attack(e)


func respawn_player() -> void:
	player_callbacks.respawn_player()


func teleport_maps(index: int, tx: int = -1, ty: int = -1, portal_id: int = -1) -> void:
	teleport.teleport_maps(index, tx, ty, portal_id)


func warp_to_town() -> void:
	teleport.warp_to_town()


func joystick_direction(o: int) -> void:
	player_input.joystick_direction(o)


func release_keys() -> void:
	player_input.release_keys()


func set_zoom(z: float) -> void:
	view.set_zoom(z)


func zoom_factor() -> float:
	return view.zoom_factor()


func bubble(e, text: String) -> void:
	texts.bubble(e, text)


func quest_return_ids() -> Dictionary:
	return npc_guide.quest_return_ids()


func npc_guide_state(npc, returns = null) -> String:
	return npc_guide.npc_guide_state(npc, returns)


func screen_to_world(screen: Vector2) -> Vector2:
	return get_canvas_transform().affine_inverse() * screen


## Zoom used until the player picks one (Settings -> Zoom): TABLET_ZOOM on
## tablets, MOBILE_ZOOM on phones, otherwise DEFAULT_ZOOM.
static func default_zoom() -> float:
	if UiStyle.is_tablet():
		return TABLET_ZOOM
	if UiStyle.is_mobile():
		return MOBILE_ZOOM
	return DEFAULT_ZOOM
