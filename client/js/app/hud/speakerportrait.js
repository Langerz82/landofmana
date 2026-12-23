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

// The speaker's portrait in the dialogue box (NPCs and the player): the upper
// body of the character in its first idle frame facing down, zoomed to fill the
// gold frame. Frames have empty space around the character, different for
// players and NPCs, so where it is comes from the frame's pixels. Same crop as
// the Godot client (hud.gd portrait()).
const BOX = 68; // the gold frame's size, in px
const SHEET_SCALE = 2; // the sprite sheets' (img/2/...)

// How much of the character, from the top, the portrait shows: down to the
// waist (the sprites have big heads, so half the height ends at the chin).
// Same in hud.gd.
const UPPER_BODY = 0.8;

// Where the character is in one frame ({ x, y, w, h }, in the frame), or null if
// the frame is empty or its pixels can't be read (e.g. a cross-origin image).
function findCharacter(img, frame) {
    let pixels;
    try {
        const canvas = document.createElement('canvas');
        canvas.width = frame.w;
        canvas.height = frame.h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, frame.x, frame.y, frame.w, frame.h, 0, 0, frame.w, frame.h);
        pixels = ctx.getImageData(0, 0, frame.w, frame.h).data;
    } catch (e) {
        return null;
    }
    let x1 = frame.w,
        y1 = frame.h,
        x2 = -1,
        y2 = -1;
    for (let y = 0; y < frame.h; ++y) {
        for (let x = 0; x < frame.w; ++x) {
            if (pixels[(y * frame.w + x) * 4 + 3] <= 16) continue; // see-through
            if (x < x1) x1 = x;
            if (x > x2) x2 = x;
            if (y < y1) y1 = y;
            if (y > y2) y2 = y;
        }
    }
    return x2 < 0 ? null : { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1 };
}

// The part of the sheet the portrait shows: the character's whole width, from
// the top of its head to the waist.
function upperBody(img, frame) {
    const used = (img && findCharacter(img, frame)) || { x: 0, y: 0, w: frame.w, h: frame.h };
    return {
        x: frame.x + used.x,
        y: frame.y + used.y,
        w: Math.max(1, used.w),
        h: Math.max(1, Math.round(used.h * UPPER_BODY))
    };
}

export default class SpeakerPortrait {
    constructor() {
        this.jqPicture = $('#npcDialoguePic');
        this.parts = new Map(); // a frame's key -> the part of the sheet to show
        this.key = ''; // the frame being shown
    }

    show(entity) {
        const sprite = entity.getSprite();
        if (!sprite || !sprite.animations) return; // not loaded yet
        const anim = sprite.animations['idle_down'] || Object.values(sprite.animations)[0];
        if (!anim) return;

        // One frame, in sheet pixels. Player sprites have no "col", only "row".
        const w = (anim.width || sprite.width) * SHEET_SCALE;
        const h = (anim.height || sprite.height) * SHEET_SCALE;
        const frame = { x: (anim.col || 0) * w, y: (anim.row || 0) * h, w, h };
        const url = sprite.filepath;

        const key = [url, frame.x, frame.y].join('|');
        this.key = key;
        if (this.parts.has(key)) {
            this.draw(url, this.parts.get(key));
            return;
        }

        // The first time: once the sheet's pixels have been looked at.
        this.jqPicture.css('visibility', 'hidden');
        const loaded = (img) => {
            const part = upperBody(img, frame);
            this.parts.set(key, part);
            if (this.key === key) this.draw(url, part); // no other speaker since
        };
        const img = new Image();
        img.onload = () => loaded(img);
        img.onerror = () => loaded(null);
        img.src = url;
    }

    // Zoomed so its longer side fills the frame, centred.
    draw(url, part) {
        const zoom = BOX / Math.max(part.w, part.h);
        this.jqPicture.css({
            width: part.w + 'px',
            height: part.h + 'px',
            left: Math.round((BOX - part.w * zoom) / 2) + 'px',
            top: Math.round((BOX - part.h * zoom) / 2) + 'px',
            transform: 'scale(' + zoom + ')',
            'background-image': 'url("' + url + '")',
            'background-position': -part.x + 'px ' + -part.y + 'px',
            visibility: 'visible'
        });
    }
}
