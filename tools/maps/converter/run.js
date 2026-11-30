#!/usr/bin/env node
// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
// Portions derived from BrowserQuest (Little Workshop) and BrowserQuest-Asky, MPL-2.0.
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, version 3 of the License.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program. See the LICENSE file in the project root,
// or <https://www.gnu.org/licenses/>.

const util = require('util'),
    Log = require('log'),
    path = require("path"),
    fs = require("fs"),
    //file = require("../../shared/js/file"),
    processMap = require('./_processmap'),
    log = new Log(Log.DEBUG);

const { XMLParser } = require("fast-xml-parser");
const options = {
	ignoreAttributes: false,
	attributeNamePrefix: '@_',
	parseAttributeValue: true,
};

var parser = new XMLParser(options);

var source = process.argv[2],
    mode = process.argv[3] || "direct",
    chunkWidth = parseInt(process.argv[4]) || 0;
    chunkHeight = parseInt(process.argv[5]) || 0;
    destination = process.argv[6];

if(!source || (mode!="direct" && mode!="client" && mode!="server" && mode!="areas")) {
    console.info("Usage : ./exportmap.js tiled_json_file [mode]");
    console.info("Optional parameters : mode & destination. Values:");
    console.info("    - \"direct\" (default) → updates current server and map files (WARNING: SHOULD ONLY BE CALLED FROM BrowserQuest/tools/maps !!!);");
    console.info("    - \"client destination_file\" → will generate destination_file.js and destination_file.json for client side map;");
    console.info("    - \"server destination_file.json\" → will generate destination_file.json for server side map;");
    console.info("    - \"both destination_directory\" → will generate world_client.js, world_client.json and world_server.json in directory.");
    console.info("    - \"areas\" → only the map's mob/entity areas, into gameserver/data/maps/<map>/entityarea.json");
    console.info("      (a WHOLE map, e.g. ../data/map1.json: a split map's parts share that file, in full-map coordinates).");
    process.exit(0);
}

function main() {
    getTiledJSONmap(source, callback_function);
}

function callback_function(json, jsontsx) {
	var filename = path.basename(source, path.extname(source));
	// A map in a subfolder of tools/maps/data (a sectional map's parts, e.g. data/map2/map2_0_0.json)
	// goes into that folder on both sides: shared/maps/map2/map2_0_0.json and
	// gameserver/maps/map2/map2_0_0.json. Any other map: shared/maps/<name>/<name>.json and
	// gameserver/maps/<name>.json, as before.
	var parent = path.basename(path.dirname(path.resolve(source)));
	var group = parent !== "data" ? parent : "";
	var client_dir = "../../../shared/maps/" + (group || filename);
	// The Godot client keeps a copy of every client map in the same layout
	// (godot-client/assets/maps/map2/map2_0_0.json, .../map2/map2.json), the
	// same copy godot-client/sync-assets-*.sh makes. Client maps are written
	// there too, so the Godot client doesn't need a separate sync for maps.
	godotMapDir = GODOT_MAPS + "/" + (group || filename);
	var server_dir = "../../../gameserver/maps" + (group ? "/" + group : "");
	// the map's name in maps/maplist.json: "map2/map2_0_0" for a part in a folder, else "map2"
	mapListName = group ? group + "/" + filename : filename;

	switch(mode){
		case "client":
			fs.mkdirSync(client_dir, { recursive: true });
			processClient(json, jsontsx, client_dir+"/"+filename);
			break;
		case "areas":
			writeWholeMapAreas(json, group || filename);
			break;
		case "server":
			fs.mkdirSync(server_dir, { recursive: true });
			processServer(json, jsontsx, server_dir+"/"+filename+".json");
			break;
		case "direct":
			fs.mkdirSync(client_dir, { recursive: true });
			fs.mkdirSync(server_dir, { recursive: true });
			processClient(json, jsontsx, client_dir+"/"+filename);
			processServer(json, jsontsx, server_dir+"/"+filename+".json");
			break;
		default:
			console.info("Unrecognized mode, how on earth did you manage that ?");
	}
}


var map = {};
var mapListName = "";
var GODOT_MAPS = "../../../godot-client/assets/maps";
var godotMapDir = "";

// Writes a copy of a client map file (or the client map list) into the Godot
// client's assets. Skipped if this checkout has no godot-client/assets.
function writeGodotCopy(destDir, name, data) {
	if (!fs.existsSync(path.dirname(GODOT_MAPS))) return;
	fs.mkdirSync(destDir, { recursive: true });
	var dest = destDir + "/" + name;
	fs.writeFile(dest, data, function(err) {
		if (err) console.error("Godot copy failed: " + dest + " " + JSON.stringify(err));
		else console.info("Godot copy: " + dest);
	});
}

// A part of a split map (tools/maps/generator/split.py) carries worldX/worldY: where its top-left tile sits
// in the full map. Its area in the full map, [worldX, worldY, width, height], goes into that side's
// maps/maplist.json ("areas", by map name), so "/warp map2 300 300" can find the part holding a full-map
// tile. Worked out here from the converted map, so it always matches the files.
function updateMapListArea(mapsDir, map) {
	if (map.worldX === undefined && map.worldY === undefined) return;
	var listPath = mapsDir + "/maplist.json";
	if (!fs.existsSync(listPath)) {
		console.info("No " + listPath + ": area of " + mapListName + " not recorded.");
		return;
	}
	var list = JSON.parse(fs.readFileSync(listPath, "utf8"));
	list.areas = list.areas || {};
	list.areas[mapListName] = [map.worldX || 0, map.worldY || 0, map.width, map.height];
	fs.writeFileSync(listPath, JSON.stringify(list, null, 1));
	console.info("Area of " + mapListName + " in " + listPath + ": " + JSON.stringify(list.areas[mapListName]));
	// the client's list is the Godot client's list too
	if (mapsDir === "../../../shared/maps")
		writeGodotCopy(GODOT_MAPS, "maplist.json", fs.readFileSync(listPath));
}

function processClient(json, tsx, dest){
  var map = processMap(json, tsx, {mode:"client", cull: process.env.MAP_CULL !== "0"});
  updateMapListArea("../../../shared/maps", map);

  var tile = [];
  var collision = [];
  var offset = 0;

	if ((chunkWidth == 0 && chunkHeight == 0)) {
		createMapFile(map, dest);
		delete map.chunkWidth;
		delete map.chunkHeight;
		map.indexes = 1;
	}
	else {
	  for (var i=0; i < map.height; ++i)
	  {
		  offset = i * map.width;
		  tile[i] = map.data.slice(offset, offset+map.width);
		  collision[i] = map.collision.slice(offset, offset+map.width);
	  }

	  chunkBlockWidth = Math.ceil(map.width / chunkWidth);
	  chunkBlockHeight = Math.ceil(map.height / chunkHeight);
	  chunkTotal = chunkWidth * chunkHeight;
	  var mapDataLength = map.height * map.width;

	  var subMap;
	//  console.info(JSON.stringify(collision));
	  for (var a=0; a < chunkBlockHeight; ++a)
	  {
			for (var b=0; b < chunkBlockWidth; ++b)
			{
			  var subMap = {};
			  subMap.data = [];
			  subMap.collision = [];
			  subMap.height = chunkHeight; //((a+1)*chunkHeight > (map.height)) ? map.height % chunkHeight : chunkHeight;
			  subMap.width = chunkWidth; //((b+1)*chunkWidth > (map.width)) ? map.width % chunkWidth : chunkWidth;
			  subMap.oh = ((a+1)*chunkHeight > (map.height)) ? map.height % chunkHeight : chunkHeight;
			  subMap.ow = ((b+1)*chunkWidth > (map.width)) ? map.width % chunkWidth : chunkWidth;

			  var index = (a*chunkBlockHeight+b);
			  subMap.index = index;

			  var x = b*subMap.width;
			  var y = a*subMap.height;


			  for (var i=0; i < subMap.oh; ++i)
			  {
				var section = offset + (i*map.width);
				var dline = tile[y+i].slice(x, x+subMap.ow);
				subMap.data = subMap.data.concat(dline);
				var cline = collision[y+i].slice(x, x+subMap.ow);
				subMap.collision = subMap.collision.concat(cline);
				var padlen = subMap.width - subMap.ow;
				for (var j=0; j < padlen; ++j)
				{
					subMap.data.push(0);
					subMap.collision.push(1);
				}
			  }
			  var padlen = subMap.height - subMap.oh;
			  for (var i=0; i < padlen; ++i)
			  {
				for (var j=0; j < subMap.width; ++j)
				{
					subMap.data.push(0);
					subMap.collision.push(1);
				}
			  }

			  delete subMap.ow;
			  delete subMap.oh;

			  var subTotal = subMap.width * subMap.height;
			  for (var i=0; i < subTotal; ++i)
			  {
				  if (!subMap.data[i])
				  {
					  subMap.data[i] = 0;
					  subMap.collision[i] = 1;
				  }
				  if (subMap.data[i] == 0 && subMap.collision[i] == 0)
					  subMap.collision[i] = 1;
			  }

			  if (subTotal != subMap.data.length)
			  {
				  console.error("totals not correct for index: "+subMap.index+" "+
					  subTotal+"!="+subMap.data.length);
			  }
			  var subDest = dest+"_"+subMap.index;
			  createMapFile(subMap, subDest);
			}
	   }
		map.indexes = subMap.index+1;
		map.chunkWidth = chunkWidth;
		map.chunkHeight = chunkHeight;
	}
/*
    // No longer using gameobject files.
   delete map.data;
   delete map.collision;
   delete map.plateau;
   delete map.animated;

   if (map.width < chunkWidth)
   	   map.width = chunkWidth;
   if (map.height < chunkHeight)
   	   map.height = chunkHeight;

   var dest = dest+"_GO";
   createMapFile(map, dest);
*/
}

function createMapFile(mapData, dest)
{
  var jsonMap = JSON.stringify(mapData);
  // map in a .json file for ajax loading
  console.info(dest+".json");
  fs.writeFile(dest+".json", jsonMap, function(err, file) {
    if(err){
      console.error(JSON.stringify(err));
    }
    else{
      //console.info("Finished processing map file: "+ dest + ".json was saved.");
    }
  });
  if (godotMapDir) writeGodotCopy(godotMapDir, path.basename(dest) + ".json", jsonMap);

  // map in a .js file for web worker loading
  jsonMap = "var mapData = "+jsonMap;
  console.info(dest+".json");
  /*fs.writeFile(dest+".js", jsonMap, function(err, file) {
    if(err){
      console.error(JSON.stringify(err));
    }
    else{
      console.info("Finished processing map file: "+ dest + ".js was saved.");
    }
  });*/
}

// A map's mob areas and entity areas go into their own file,
// gameserver/data/maps/<map>/entityarea.json ({"mobAreas": [...], "entityAreas": [...]}, next
// to the map's entity.json), instead of the server map file; the game server reads them from
// there (gameserver/js/map/map.js). A map without any areas gets no file, and one left over
// from an earlier conversion is emptied.
//
// A SPLIT map's parts (tools/maps/generator/split.py) all share ONE file, data/maps/map1/
// entityarea.json, in full-map coordinates -- each part takes what lies inside it when the game
// server loads it (gameserver/js/map/mapgroup.js) -- so converting a part leaves it alone (the
// map tools, e.g. map1gen/levels1.py, keep it up to date). To (re)write it from the Tiled map,
// convert the WHOLE map in "areas" mode: node run.js ../data/map1.json areas.
function writeAreaFile(serverMap) {
	if (mapListName.indexOf("/") >= 0) {
		delete serverMap.mobAreas;
		delete serverMap.entityAreas;
		console.info("Areas of " + mapListName + ": not written -- a split map's parts share gameserver/data/maps/" +
			mapListName.split("/")[0] + "/entityarea.json (node run.js <whole map>.json areas)");
		return;
	}
	saveAreaFile(mapListName, serverMap.mobAreas || [], serverMap.entityAreas || []);
	delete serverMap.mobAreas;
	delete serverMap.entityAreas;
}

// The same area (same id, place and size) in an older entityarea.json, if any.
function oldArea(list, a) {
	return (list || []).filter(function (o) {
		return o.id === a.id && o.x === a.x && o.y === a.y && o.w === a.w && o.h === a.h;
	})[0];
}

// The caption an older entityarea.json gave the same area, if any.
function oldCaption(list, a) {
	var o = oldArea(list, a);
	return o && o.caption;
}

// Fields the map tools (e.g. map1gen/levels1.py's dead-end bosses) or a person write into entityarea.json
// that the Tiled map doesn't hold. Kept from the older file for the same area when the Tiled map doesn't set
// them, so converting the map again doesn't drop them (e.g. a boss area's "spawnDelay").
var KEEP_FIELDS = ["spawnDelay"];
function withKeptFields(list, a) {
	var o = oldArea(list, a);
	if (!o) return a;
	KEEP_FIELDS.forEach(function (k) {
		if (a[k] === undefined && o[k] !== undefined) a[k] = o[k];
	});
	return a;
}

// The area with "caption" right after its id.
function withCaption(a, caption) {
	var out = { id: a.id, caption: a.caption || caption };
	for (var k in a) if (k !== "id" && k !== "caption") out[k] = a[k];
	return out;
}

// "areas" mode: the mob and entity areas of a whole Tiled map (positions are full-map positions),
// into gameserver/data/maps/<name>/entityarea.json, without converting its tiles.
function writeWholeMapAreas(json, name) {
	var a = processMap.areas(json);
	saveAreaFile(name, a.mobAreas, a.entityAreas);
}

function saveAreaFile(name, mobAreas, entityAreas) {
	var dir = "../../../gameserver/data/maps/" + name;
	var file = dir + "/entityarea.json";
	// Areas admins placed in game with /addarea (gameserver packets/admincommands.js) are
	// marked "admin": true -- keep them, after the Tiled map's own areas, renumbered after them.
	var old = null;
	if (fs.existsSync(file)) {
		try {
			old = JSON.parse(fs.readFileSync(file, "utf8"));
			var keep = function (list, into) {
				(list || []).forEach(function (a) {
					if (!a.admin) return;
					into.push(Object.assign({}, a, { id: into.length + 1 }));   // ids 1, 2, 3, ...
				});
			};
			keep(old.mobAreas, mobAreas);
			keep(old.entityAreas, entityAreas);
		} catch (e) {
			console.error("Could not read " + file + " to keep its admin areas: " + e.message);
		}
	}
	// Every area gets a "caption" (unused by the game server): a short note on what it is, for whoever
	// reads the file. One the file already had for the same area (same id and place) is kept, so
	// hand-written captions survive converting the map again; otherwise a default one is given
	// (tools/maps/generator/common/mapdata.py gives the map tools' areas finer ones).
	mobAreas = mobAreas.map(function (a) {
		a = withKeptFields(old && old.mobAreas, a);
		return withCaption(a, oldCaption(old && old.mobAreas, a) || (a.boss > 1 ? "mob_boss" : "mob_mainarea"));
	});
	entityAreas = entityAreas.map(function (a) {
		a = withKeptFields(old && old.entityAreas, a);
		return withCaption(a, oldCaption(old && old.entityAreas, a) ||
			(a.type === 10 ? ({ 2: "node_ore", 99: "chest" }[a.kind] || "node_kind" + a.kind) : "entity_area"));
	});
	mobAreas.sort(function (a, b) { return a.id - b.id; });
	entityAreas.sort(function (a, b) { return a.id - b.id; });
	if (!mobAreas.length && !entityAreas.length && !fs.existsSync(file)) return;
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(file, JSON.stringify({ mobAreas: mobAreas, entityAreas: entityAreas }, null, 1) + "\n");
	console.info("Areas of " + name + ": " + mobAreas.length + " mob areas, " +
		entityAreas.length + " entity areas -> " + file);
}

function processServer(json, tsx, dest){
	var serverMap = processMap(json, tsx, {mode:"server"});
	updateMapListArea("../../../gameserver/maps", serverMap);
	writeAreaFile(serverMap);
	var jsonMap = JSON.stringify(serverMap); // Save the processed map object as JSON

	var subTotal = jsonMap.width * jsonMap.height;
	for (var i=0; i < subTotal; ++i)
	{
	  if (!jsonMap.data[i])
	  {
		  jsonMap.data[i] = 0;
		  jsonMap.collision[i] = 1;
	  }
	  if (jsonMap.data[i] == 0 && jsonMap.collision[i] == 0)
		  jsonMap.collision[i] = 1;
	}

	//console.info(dest);
	fs.writeFile(dest, jsonMap, function(err, file) {
		if(err){
			console.error(JSON.stringify(err));
		}
		else{
			console.info("Finished processing map file: "+ dest + " was saved.");
		}
	});
}

function getTiledJSONmap(filename, callback) {
    var self = this;

	console.info(filename);

	var tsx = "../data/tilesheet.tsx";
	console.info(tsx);
	var exists = fs.readFileSync(filename);
	if (!exists) {
		console.error(filename + " doesn't exist.");
		return;
	}
	var tsxExists = fs.readFileSync(tsx);

	if (!tsxExists) {
		console.error(tsx + " doesn't exist.");
		return;
	}

	//console.info("blah");
	fs.readFile(filename, function(err, file1) {
		if (err) {
			console.error(err);
			return;
		}

		fs.readFile(tsx, function(err, file2) {
			if (err) {
				console.error(err);
				return;
			}

			var tsxdata = file2.toString();
			//console.log(file2.toString());

			var jsonObj = parser.parse(tsxdata, options);
			//console.log(JSON.stringify(jsonObj));

			callback(JSON.parse(file1.toString()), jsonObj);
		});
	});
}

main();
