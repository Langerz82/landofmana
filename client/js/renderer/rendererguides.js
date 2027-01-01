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

// Guide arrows and markers: where the NPCs and mobs are that the player's quests and the main
// story lead to. Added to Renderer.prototype by renderer.js.
/* global PIXI */
import { game } from '../context.js';
import Types from '../../shared/js/gametypes.js';
import Container from './container.js';
import GuideMobs from './guidemobs.js';
import { StoryMode } from '../quest/story.js';

// Guide arrows at the screen edge pointing at off-screen NPCs.
const GUIDE_NEAR_TILES = Infinity; // plain NPC arrows only for NPCs this close (tiles; Infinity = any distance on the map)
const GUIDE_MAX_NEAR = 4; // at most this many plain NPC arrows (nearest first)
const GUIDE_MARGIN = 40; // arrow distance from the screen edge (renderer px)
// Arrow size by the NPC's distance from the player: full size (x GUIDE_SCALE_CLOSE)
// at GUIDE_CLOSE_TILES or closer, shrinking to x GUIDE_SCALE_FAR at GUIDE_FAR_TILES+.
const GUIDE_CLOSE_TILES = 12;
const GUIDE_FAR_TILES = 80;
const GUIDE_SCALE_CLOSE = 1.3;
const GUIDE_SCALE_FAR = 0.5;
const GUIDE_STORY_SCALE_MIN = 1.1; // the main story's arrow is never smaller than this

// Arrow size multiplier for an NPC `dist` world pixels from the player:
// bigger the closer it is.
function guideScale(dist, tilesize) {
    const t = Math.min(
        Math.max(
            (dist / tilesize - GUIDE_CLOSE_TILES) /
                (GUIDE_FAR_TILES - GUIDE_CLOSE_TILES),
            0
        ),
        1
    );
    return GUIDE_SCALE_CLOSE + (GUIDE_SCALE_FAR - GUIDE_SCALE_CLOSE) * t;
}
const GUIDE_COLOR = 0x00ffff; // NPC with quests for the player
const GUIDE_QUEST_COLOR = 0xffd23f; // quest done: go back to this NPC
const GUIDE_STORY_COLOR = 0x4dff6a; // the main story leads to this NPC (or the way to it)
const GUIDE_MOB_COLOR = 0xffffff; // mob to kill for an active quest (kill / collect items)
// Overall size of the guide arrows and their name text (1 = normal; default 1.25). Change it
// at runtime with game.renderer.guidePointerScale.
const GUIDE_POINTER_SCALE = 1.25;
// A mob only switches between "on screen" (marker) and "off screen" (arrow)
// once it's this far (renderer px) past the screen edge, so one walking along
// the edge doesn't flicker between the two.
const GUIDE_MOB_EDGE_PX = 24;
// npcQuestIds of the NPCs whose quest the player has accepted and not finished.
function guideActiveQuestNpcs() {
    const ids = {};
    const quests = (game.player && game.player.quests) || {};
    for (const q of Object.values(quests)) {
        if (q && q.status !== Types.QuestStatus.COMPLETE) ids[q.npcQuestId] = true;
    }
    return ids;
}

// Mob kinds the player has to kill for an unfinished quest: the target of a
// kill-mob-kind quest, or the mob dropping a collect-items quest's items.
function guideMobKinds() {
    const kinds = {};
    const quests = (game.player && game.player.quests) || {};
    for (const q of Object.values(quests)) {
        if (!q || q.status === Types.QuestStatus.COMPLETE || !q.object) continue;
        if (q.type === Types.QuestType.KILLMOBKIND) {
            if (q.object.count > 0 && q.count < q.object.count)
                kinds[q.object.kind] = true;
        } else if (q.type === Types.QuestType.GETITEMKIND) {
            if (q.object2 && q.object2.count > 0 && q.count < q.object2.count)
                kinds[q.object.kind] = true;
        }
    }
    return kinds;
}

export function installRendererGuides(proto) {
    // Guide arrows: at the screen edge, pointing at nearby off-screen NPCs
    // (white, the nearest GUIDE_MAX_NEAR within GUIDE_NEAR_TILES) and at any
    // NPC the player has to return to for a completed quest (gold, pulsing,
    // at any distance on the map). A quest NPC that's on screen gets a
    // bobbing gold marker over its name instead. NPCs with quests for the
    // player get cyan arrows; the nearest off-screen mob of each kind needed
    // for an unfinished kill / collect-items quest gets a white one. One
    // Graphics redrawn each frame, plus a cached name label per NPC / mob. The
    // NPC the main story leads to gets a green arrow at any distance; when it's
    // on another map, the arrow points at the way there.
    proto.drawGuideArrows = function () {
        if (!game.player) return;

        const view = this.guideView();
        const npcs = this.markGuideNpcs(view);
        const wayToStory = this.markStoryExit(view);
        if (wayToStory !== undefined) npcs.story = wayToStory;

        // What gets an arrow this frame, by id: 'mob', or true for the rest.
        const shown = {};
        this.drawGuideMobs(view, shown);
        this.drawGuideNpcs(view, npcs, shown);
        this.hideOldGuideLabels(shown);
    };

    // What the functions below need to know of this frame.
    proto.guideView = function () {
        let gfx = this.pxSprite['guide_gfx'];
        if (!gfx) {
            gfx = new PIXI.Graphics();
            gfx.zIndex = 998;
            Container.HUD.addChild(gfx);
            this.pxSprite['guide_gfx'] = gfx;
        }
        gfx.clear();

        const s = this.gameScale;
        const c = this.camera;
        const p = game.player;
        const W = this.renderer.screen.width / Container.HUD.scale.x;
        const H = this.renderer.screen.height / Container.HUD.scale.y;
        const area = game.currentMap && game.currentMap.currentCameraArea;
        return {
            gfx, W, H,
            now: Date.now(),
            // (in a house, only the room the player is in counts)
            inArea: (e) => !area || area.contains(e),
            distance: (e) => Math.hypot(e.x - p.x, e.y - p.y),
            toScreen: (e) => [(e.x - c.x) * s, (e.y - c.y) * s],
            // at least `margin` px from the edge
            onScreen: (x, y, margin = 0) => x >= margin && x <= W - margin && y >= margin && y <= H - margin
        };
    };

    // Draws the markers of the NPCs on screen. Returns those that get an arrow instead:
    // { quest: to hand in a quest, plain: with new quests, story: the main story's or null },
    // each { npc, x, y (on screen), dist }.
    proto.markGuideNpcs = function (view) {
        const returns = game.getQuestReturnIds();
        const active = guideActiveQuestNpcs();
        const { story } = game;
        const arrows = { quest: [], plain: [], story: null };
        for (const id in game.npc) {
            const npc = game.npc[id];
            if (!npc || npc.isDead || !view.inArea(npc)) continue;
            const isQuest = !!returns[npc.npcQuestId];
            const isStory = !!story && story.leadsTo(npc.npcQuestId);
            // Nothing for us there: no more quests, or theirs is already under way.
            const nothing = (game.npcNoQuests && game.npcNoQuests[npc.npcQuestId]) || active[npc.npcQuestId];
            if (!isQuest && nothing) continue;

            const [x, y] = view.toScreen(npc);
            if (view.onScreen(x, y)) {
                // A bobbing marker over its name (gold: quest to hand in; cyan: new quest for us).
                const color = isQuest ? GUIDE_QUEST_COLOR : isStory ? GUIDE_STORY_COLOR : GUIDE_COLOR;
                this.drawGuideMarker(view.gfx, npc, x, y, color, view.now);
                continue;
            }
            const arrow = { npc, x, y, dist: view.distance(npc) };
            if (isQuest) arrows.quest.push(arrow);
            else if (isStory) arrows.story = arrow;
            else if (arrow.dist <= GUIDE_NEAR_TILES * this.tilesize) arrows.plain.push(arrow);
        }
        arrows.plain.sort((a, b) => a.dist - b.dist);
        return arrows;
    };

    // The story's NPC is on another map: the nearest way there -- inside a house, the one in
    // this room. Returns its arrow, or null if there is no way in sight of this room. Undefined:
    // the story doesn't lead to another map, or the way is on screen and has a marker.
    proto.markStoryExit = function (view) {
        const { story } = game;
        if (!story || story.exits.length === 0) return undefined;
        if (story.mode !== StoryMode.FIND && story.mode !== StoryMode.RETURN) return undefined;

        let best = null;
        for (const [x, y] of story.exits) {
            if (!view.inArea({ x, y })) continue;
            const dist = view.distance({ x, y });
            if (!best || dist < best.dist) {
                const [sx, sy] = view.toScreen({ x, y });
                best = { x: sx, y: sy, dist };
            }
        }
        if (!best || !view.onScreen(best.x, best.y)) return best;
        this.drawGuideMarker(view.gfx, {}, best.x, best.y, GUIDE_STORY_COLOR, view.now);
        return undefined;
    };

    // The mobs to kill: markers on those on screen, and an arrow to each group of the others
    // (guidemobs.js).
    proto.drawGuideMobs = function (view, shown) {
        const mobs = this.guideMobs || (this.guideMobs = new GuideMobs(this.tilesize));
        const before = this.guideMobsOnScreen || new Set();
        const onScreen = (this.guideMobsOnScreen = new Set());
        const kinds = guideMobKinds();
        const groups = [];
        for (const kind in kinds) {
            const away = [];
            for (const e of this.guideMobsOfKind(Number(kind))) {
                if (!view.inArea(e)) continue;
                const [x, y] = view.toScreen(e);
                // Was on screen: has to get well off it to get an arrow; and the reverse.
                if (view.onScreen(x, y, before.has(e.id) ? -GUIDE_MOB_EDGE_PX : GUIDE_MOB_EDGE_PX)) {
                    onScreen.add(e.id);
                    this.drawGuideMarker(view.gfx, e, x, y, GUIDE_MOB_COLOR, view.now);
                } else away.push(e);
            }
            groups.push(...mobs.group(kind, away, game.player));
        }
        mobs.keepOnly(kinds);

        for (const arrow of mobs.follow(groups, view.now)) {
            const [x, y] = view.toScreen(arrow);
            this.drawEdgeArrow(
                view.gfx, { id: arrow.leadId }, x, y, view.W, view.H,
                GUIDE_MOB_COLOR, 0.9 * arrow.a, false, view.now,
                guideScale(view.distance(arrow), this.tilesize), arrow.text
            );
            shown[arrow.leadId] = 'mob';
        }
    };

    // The arrows from markGuideNpcs().
    proto.drawGuideNpcs = function ({ gfx, W, H, now }, { quest, plain, story }, shown) {
        const scale = (arrow) => guideScale(arrow.dist, this.tilesize);
        for (const arrow of plain.slice(0, GUIDE_MAX_NEAR)) {
            this.drawEdgeArrow(gfx, arrow.npc, arrow.x, arrow.y, W, H, GUIDE_COLOR, 0.85, false, now, scale(arrow));
            shown[arrow.npc.id] = true;
        }
        for (const arrow of quest) {
            this.drawEdgeArrow(gfx, arrow.npc, arrow.x, arrow.y, W, H, GUIDE_QUEST_COLOR, 1, true, now, scale(arrow));
            shown[arrow.npc.id] = true;
        }
        if (story) {
            // Never as small as the other far-off arrows: it's usually a long way.
            this.drawEdgeArrow(
                gfx, { id: 'story' }, story.x, story.y, W, H,
                GUIDE_STORY_COLOR, 1, false, now, Math.max(scale(story), GUIDE_STORY_SCALE_MIN),
                game.story.arrowLabel()
            );
            shown['story'] = true;
        }
    };

    // Hides the labels of NPCs that no longer get an arrow; mob labels are
    // destroyed (mobs respawn with new ids, so they'd pile up otherwise).
    proto.hideOldGuideLabels = function (shown) {
        for (const id in this.guideShown || {}) {
            if (shown[id]) continue;
            const key = 'guide_lbl_' + id;
            const lbl = this.pxSprite[key];
            if (!lbl) continue;
            if (this.guideShown[id] === 'mob') {
                lbl.destroy();
                delete this.pxSprite[key];
            } else lbl.visible = false;
        }
        this.guideShown = shown;
    };

    // Small bobbing arrow over the name of an on-screen NPC / mob the guide
    // arrows would otherwise point at.
    proto.drawGuideMarker = function (gfx, e, sx, sy, color, now) {
        const s = this.gameScale;
        const ts = this.tilesize;
        let y = sy - ts * s - 30;
        if (e.type === Types.EntityTypes.NPCMOVE) y -= (ts / 2) * s;
        y += Math.sin(now / 180) * 4;
        gfx.lineStyle(2, 0x000000, 1);
        gfx.beginFill(color, 1);
        gfx.drawPolygon([sx, y, sx - 9, y - 12, sx + 9, y - 12]);
        gfx.endFill();
    };

    // Live mobs of `kind` the client knows about.
    proto.guideMobsOfKind = function (kind) {
        const out = [];
        for (const e of game.entities.values()) {
            if (e && e.type === Types.EntityTypes.MOB && e.kind === kind && !e.isDead && !e.isDying)
                out.push(e);
        }
        return out;
    };

    // Arrow on the screen edge, on the line from the screen centre to the
    // off-screen point (tx, ty), pointing at it, with the NPC's name just
    // inside it. `scale` (guideScale()) makes it bigger the closer the NPC is.
    // (Mob arrows get an already-smoothed target; see guidemobs.js.)
    // `labelText` overrides the label (default: the entity's name).
    proto.drawEdgeArrow = function (gfx, npc, tx, ty, W, H, color, alpha, pulse, now, scale, labelText) {
        const cx = W / 2,
            cy = H / 2;
        const dx = tx - cx,
            dy = ty - cy;
        const len = Math.hypot(dx, dy);
        if (len < 1) return;
        const hw = Math.max(W / 2 - GUIDE_MARGIN, 1);
        const hh = Math.max(H / 2 - GUIDE_MARGIN, 1);
        const t = Math.min(
            hw / Math.max(Math.abs(dx), 0.001),
            hh / Math.max(Math.abs(dy), 0.001)
        );
        const px = cx + dx * t,
            py = cy + dy * t;
        const nx = dx / len,
            ny = dy / len;
        const sx = -ny,
            sy = nx;
        const ps = this.guidePointerScale != null ? this.guidePointerScale : GUIDE_POINTER_SCALE;
        let size = (pulse ? 20 : 15) * (scale || 1) * ps;
        if (pulse) size *= 1 + 0.15 * Math.sin(now / 150);

        gfx.lineStyle(3 * ps, 0x000000, alpha);
        gfx.beginFill(color, alpha);
        gfx.drawPolygon([
            px + nx * size, py + ny * size,
            px - nx * size * 0.7 + sx * size * 0.85, py - ny * size * 0.7 + sy * size * 0.85,
            px - nx * size * 0.3, py - ny * size * 0.3,
            px - nx * size * 0.7 - sx * size * 0.85, py - ny * size * 0.7 - sy * size * 0.85
        ]);
        gfx.endFill();

        const key = 'guide_lbl_' + npc.id;
        let lbl = this.pxSprite[key];
        if (!lbl) {
            let text = labelText != null ? labelText : npc.name || '';
            if (!text && npc.title) text = String(npc.title).charAt(0).toUpperCase() + String(npc.title).slice(1);
            lbl = new PIXI.Text(text, new PIXI.TextStyle({
                fontFamily: 'KomikaHand',
                fill: color,
                fontSize: 4 * this.scale,
                align: 'center',
                strokeThickness: 4
            }));
            lbl.anchor.set(0.5, 0.5);
            lbl.zIndex = 998;
            Container.HUD.addChild(lbl);
            this.pxSprite[key] = lbl;
        }
        const fs = 4 * this.scale * ps;
        if (labelText != null && lbl.text !== labelText) lbl.text = labelText;
        lbl.style.fill = color;
        lbl.style.fontSize = fs;
        lbl.style.strokeThickness = 4 * ps;
        lbl.alpha = alpha;
        lbl.visible = true;
        const lw = lbl.width / 2 + 4,
            lh = lbl.height / 2 + 4;
        lbl.x = Math.min(Math.max(px - nx * (size + fs), lw), W - lw);
        lbl.y = Math.min(Math.max(py - ny * (size + fs), lh), H - lh);
    };
}
