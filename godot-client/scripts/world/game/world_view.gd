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

class_name WorldView
extends WorldModule
## The camera: what it follows, and the zoom. Port of
## client/js/renderer/camera.js and client/js/map/mapcamera.js.

const TS := Constants.G_TILESIZE


func update_camera() -> void:
	if current_map == null or not current_map.loaded:
		return
	var area = current_map.get_camera_area(player.x, player.y, world.camera_area)
	if area != world.camera_area:
		world.camera_area = area
		world.map_renderer.set_area(area.rect if area != null else null)
	var bounds := Rect2i(0, 0, current_map.pixel_width(), current_map.pixel_height())
	if world.camera_area != null:
		bounds = world.camera_area.rect
	var view := world.get_viewport_rect().size / world.game_scale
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
	world.camera.position = target.round()
	world.map_renderer.update_view(world.camera.position, view)
	for e in entities.values():
		e.hidden_by_area = world.camera_area != null and not (world.camera_area.rect as Rect2i).has_point(Vector2i(e.x, e.y))


func send_screen_config() -> void:
	if client == null:
		return
	var size := world.get_viewport_rect().size
	var tsgs := TS * world.game_scale
	var gw := int(ceil(size.x / tsgs))
	var gh := int(ceil(size.y / tsgs))
	gw += gw % 2
	gh += gh % 2
	client.send_config([["screenWidth", gw + 2], ["screenHeight", gh + 2]])


## How big the world is drawn compared with the Normal zoom (1 = Normal,
## bigger when zoomed in, smaller when zoomed out).
func zoom_factor() -> float:
	return world.game_scale / (World.BASE_SCALE / World.DEFAULT_ZOOM)


func set_zoom(z: float) -> void:
	world.game_scale = World.BASE_SCALE / maxf(z, 0.1)
	world.camera.zoom = Vector2(world.game_scale, world.game_scale)
	world.map_renderer.clear_all()
	send_screen_config()


## Camera-only zoom while pinching (cheap enough to do every frame).
func preview_zoom(z: float) -> void:
	world.game_scale = World.BASE_SCALE / maxf(z, 0.1)
	world.camera.zoom = Vector2(world.game_scale, world.game_scale)
