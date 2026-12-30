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

// The doors in a map's data, in order: a door's place in the list is its id in
// the teleport messages. `mapIndex` is the map they are on.
import MapArea from './maparea.js';

export function readDoors(mapData, mapIndex) {
    return Object.values(mapData.doors || {}).map((door, id) => {
        door.width = door.width ? door.width : 1;
        door.height = door.height ? door.height : 1;

        const area = new MapArea(door.x, door.y, door.width, door.height);
        area.id = id;
        area.minLevel = door.tminLevel || 0;
        area.maxLevel = door.tmaxLevel || 200;
        // Whether the map set a limit (vs the defaults above), so the
        // "wrong level" message only mentions the limits a door has.
        area.hasMinLevel = door.tminLevel > 0;
        area.hasMaxLevel = door.tmaxLevel > 0;
        // A door without a target map leads to this map.
        area.tmap = door.tmap >= 0 ? door.tmap : mapIndex;
        // a destination of 0 is a real coordinate (map sections start at 0)
        area.tx = door.tx >= 0 ? door.tx : -1;
        area.ty = door.ty >= 0 ? door.ty : -1;
        area.orientation = door.to || 2;
        // edge door between map sections (see tools/maps/generator/map2gen/split4.py): the
        // destination keeps the player's position along the door -- tx/ty is where the door's
        // first tile leads, and every other tile of the door leads the same offset further on.
        area.rel = !!door.rel;
        return area;
    });
}
