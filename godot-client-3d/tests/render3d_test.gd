extends Node
## godot-client-3d: renders the 3D world offline (no servers): loads a map,
## places the player, a mob, an NPC and an item, and saves screenshots at a
## few camera tilts. Needs a real renderer (not --headless), e.g.
##   xvfb-run godot --rendering-driver opengl3 res://tests/render3d_test.tscn -- --shots=DIR [--map=map1/map1_0_0 --at=380,118]

var world: World
var shots := "user://render3d"


func _arg(n: String, d: String) -> String:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--" + n + "="):
			return a.substr(n.length() + 3)
	return d


func _ready() -> void:
	shots = _arg("shots", shots)
	DirAccess.make_dir_recursive_absolute(shots)
	world = World.new()
	add_child(world)
	var layer := CanvasLayer.new()
	layer.layer = 5
	add_child(layer)
	var ov := Overlay.new()
	ov.world = world
	layer.add_child(ov)
	world.overlay = ov
	var map_name := _arg("map", "map1/map1_0_0")
	var at := _arg("at", "380,118").split(",")
	var idx := -1
	for k in world.map_list.maps:
		if str(world.map_list.maps[k]) == map_name:
			idx = int(k)
	print("map index ", idx)
	var m := MapData.load_map(idx, map_name)
	world.map_index = idx
	world._on_map_loaded(m)
	var TS := Constants.G_TILESIZE
	var c := Vector2i(int(at[0]), int(at[1]))
	# nearest walkable cell
	var best := c
	for r in range(0, 12):
		var found := false
		for dy in range(-r, r + 1):
			for dx in range(-r, r + 1):
				if not m.is_colliding_cell(c.x + dx, c.y + dy):
					best = c + Vector2i(dx, dy)
					found = true
					break
			if found: break
		if found: break
	var p := Player.new()
	p.is_local = true
	p.id = 1
	p.ename = "Tester"
	p.type = Types.EntityType.PLAYER
	p.kind = 1
	p.world = world
	world.player = p
	p.set_sprite(GameData.get_sprite("clotharmor"), 0)
	p.set_sprite(GameData.get_sprite("axe"), 1)
	p.set_pos(best.x * TS + 8, best.y * TS + 8)
	world._add_entity(p)
	p.animate("idle", 500)
	var mob := Mob.new()
	mob.id = 2
	mob.type = Types.EntityType.MOB
	mob.level = 3
	mob.set_sprite(GameData.get_sprite("crab"))
	mob.set_pos(p.x + 3 * TS, p.y - 2 * TS)
	mob.stats = {"hp": 30, "hpMax": 100}
	world._add_entity(mob)
	mob.animate("idle", 500)
	var mob2 := Mob.new()
	mob2.id = 3
	mob2.type = Types.EntityType.MOB
	mob2.level = 5
	mob2.set_sprite(GameData.get_sprite("bat"))
	mob2.set_pos(p.x - 4 * TS, p.y + 1 * TS)
	world._add_entity(mob2)
	mob2.animate("idle", 500)
	var other := Player.new()
	other.id = 4
	other.ename = "Friend"
	other.type = Types.EntityType.PLAYER
	other.set_sprite(GameData.get_sprite("goldenarmor") if GameData.get_sprite("goldenarmor") else GameData.get_sprite("clotharmor"), 0)
	other.set_pos(p.x + 1 * TS, p.y + 2 * TS)
	world._add_entity(other)
	other.orientation = Types.Orientation.LEFT
	other.animate("walk", 150)
	p.target = mob
	world.map_status = 2
	world.started = true
	world.camera_area = null
	for pitch in [50.0, 30.0, 70.0]:
		world.view3d.set_pitch(pitch)
		for i in range(20):
			await get_tree().process_frame
		# 2D effects drawn through View3D.canvas_affine(): a skill burst on the crab, an arrow at the bat
		SkillFx.burst(world, mob, 1)
		SkillFx.shoot_arrow(world, p, mob2)
		for i in range(6):
			await get_tree().process_frame
		await RenderingServer.frame_post_draw
		var img := get_viewport().get_texture().get_image()
		var f := "%s/view_pitch%d.png" % [shots, int(pitch)]
		img.save_png(f)
		print("saved ", f, " cells=", world.map_renderer.used_cell_count())
	# picking: the mob's sprite on screen must pick the mob
	var sp := world.view3d.project(Vector2(mob.x, mob.y))
	print("pick mob: ", world.entity_at_screen(sp) == mob)
	var g := world.screen_to_world(world.view3d.project(Vector2(p.x, p.y), 0.0))
	print("ground roundtrip: ", g, " vs ", Vector2(p.x, p.y))
	world.view3d.set_pitch(View3D.PITCH_DEFAULT)
	get_tree().quit()
