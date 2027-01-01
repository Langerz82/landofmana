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

// Which mobs share a guide arrow (rendererguides.js), and where each arrow points, from one
// frame to the next: the groups keep their arrows while their mobs wander, and the arrows glide.

// Mobs of one kind near a group's lead mob share one arrow (at the group's
// middle, labelled "Name xN"); at most GUIDE_MOB_MAX_GROUPS arrows per kind,
// nearest first. "Near" grows with the lead's distance from the player: far
// away mobs group loosely, close ones tightly. Group radius (tiles) =
// distance (tiles) x GUIDE_MOB_GROUP_RATIO, kept between GUIDE_MOB_GROUP_MIN_TILES
// and GUIDE_MOB_GROUP_MAX_TILES.
const GUIDE_MOB_GROUP_RATIO = 0.25;
const GUIDE_MOB_GROUP_MIN_TILES = 2;
const GUIDE_MOB_GROUP_MAX_TILES = 20;

// Group radius (world px) for a lead mob `dist` world px from the player.
function guideGroupRadius(dist, tilesize) {
    const tiles = Math.min(
        Math.max((dist / tilesize) * GUIDE_MOB_GROUP_RATIO, GUIDE_MOB_GROUP_MIN_TILES),
        GUIDE_MOB_GROUP_MAX_TILES
    );
    return tiles * tilesize;
}
const GUIDE_MOB_MAX_GROUPS = 3;
// Mob arrows stick to the groups they point at (no flipping as mobs wander):
// another group only takes an arrow's place when it's at least
// GUIDE_MOB_SWITCH_RATIO and GUIDE_MOB_SWITCH_TILES closer.
const GUIDE_MOB_SWITCH_RATIO = 0.25;
const GUIDE_MOB_SWITCH_TILES = 3;
// How fast a mob arrow's target point eases toward its group's centre (per
// second; higher = snappier). Smoothed in world space, so the arrow tracks the
// camera exactly and only the target's own jumps (server position snaps,
// mobs joining / leaving the group) glide. Frame-rate independent.
const GUIDE_MOB_FOLLOW_RATE = 5;
// When a group's lead changes (lead died, walked on screen, group re-formed),
// the new arrow carries on from the old one (glides instead of snapping) if
// it's the same group: they share a mob, or are within this many tiles. An
// arrow switching to a different group never glides over (that would sweep it
// across the screen): the old one fades out and the new one fades in.
const GUIDE_MOB_INHERIT_TILES = 4;
// A mob stays in the group it was in last frame until it's this many times
// the group radius from the group's lead (new mobs join within the radius), so
// mobs wandering around the group's edge - or the player walking toward or
// away from it - don't keep splitting / merging the arrows.
const GUIDE_MOB_KEEP_RATIO = 1.5;
// Mob arrows fade in / out over this long (ms) instead of popping in / out.
const GUIDE_MOB_FADE_MS = 250;

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// The middle of a group's mobs.
function centre(members) {
    let x = 0,
        y = 0;
    for (const e of members) {
        x += e.x;
        y += e.y;
    }
    return { x: x / members.length, y: y / members.length };
}

function label({ lead, members }) {
    const title = String(lead.title || '');
    return title.charAt(0).toUpperCase() + title.slice(1) + (members.length > 1 ? ' x' + members.length : '');
}

export default class GuideMobs {
    constructor(tilesize) {
        this.tilesize = tilesize;
        // Last frame's groups, by mob kind: {lead's id: [ids of its mobs]}.
        this.groups = {};
        // One smoothed arrow per group, by kind + lead: {kind, x, y (in the world), t (when it
        // was last moved), a (alpha, for fading), ids, leadId, text}.
        this.arrows = {};
    }

    // The groups of one kind that get an arrow, from its off-screen mobs: mobs within
    // guideGroupRadius() of a group's lead share one. Groups shown last frame are formed first
    // around the same lead and keep their members out to GUIDE_MOB_KEEP_RATIO x that, so they
    // keep their identity, and keep their arrow unless another group is clearly closer
    // (GUIDE_MOB_SWITCH_*).
    group(kind, mobs, player) {
        const last = this.groups[kind] || {};
        const wasLead = (e) => last[e.id] !== undefined;
        const near = mobs
            .map((e) => [e, distance(e, player)])
            .sort((a, b) => wasLead(b[0]) - wasLead(a[0]) || a[1] - b[1])
            .map(([e]) => e);

        const groups = [];
        for (const [lead, members] of this._gather(near, last, wasLead, player)) {
            const { x, y } = centre(members);
            const dist = Math.hypot(x - player.x, y - player.y);
            // A group already shown ranks as if this much closer.
            const closer = wasLead(lead)
                ? Math.max(dist * GUIDE_MOB_SWITCH_RATIO, GUIDE_MOB_SWITCH_TILES * this.tilesize)
                : 0;
            groups.push({ kind, key: kind + ':' + lead.id, lead, members, x, y, rank: dist - closer });
        }
        const chosen = groups.sort((a, b) => a.rank - b.rank).slice(0, GUIDE_MOB_MAX_GROUPS);
        this.groups[kind] = Object.fromEntries(chosen.map((g) => [g.lead.id, g.members.map((e) => e.id)]));
        return chosen;
    }

    // `mobs`, last frame's leads first, as a Map: lead -> the mobs of its group.
    _gather(mobs, last, wasLead, player) {
        const radius = (lead) => guideGroupRadius(distance(lead, player), this.tilesize);
        const used = new Set();
        const byLead = new Map();
        const start = (lead) => {
            used.add(lead);
            byLead.set(lead, [lead]);
        };
        const take = (lead, within, which = () => true) => {
            for (const e of mobs)
                if (!used.has(e) && which(e) && distance(e, lead) <= within) {
                    used.add(e);
                    byLead.get(lead).push(e);
                }
        };
        // 1) Last frame's groups: same lead, keep their old members.
        mobs.filter(wasLead).forEach(start);
        for (const lead of [...byLead.keys()])
            take(lead, radius(lead) * GUIDE_MOB_KEEP_RATIO, (e) => last[lead.id].includes(e.id));
        // 2) Everything else joins / forms groups as usual.
        for (const lead of mobs) {
            if (!byLead.has(lead)) {
                if (used.has(lead)) continue;
                start(lead);
            }
            take(lead, radius(lead));
        }
        return byLead;
    }

    // Forgets the groups of kinds no longer needed (`kinds` has those that are).
    keepOnly(kinds) {
        for (const kind in this.groups) if (!kinds[kind]) delete this.groups[kind];
    }

    // Moves the arrows on to this frame's groups. A new group (new lead) takes over the arrow
    // of the same group under its old lead; arrows nobody takes over fade out where they were.
    // Returns the arrows to draw.
    follow(groups, now) {
        const live = new Map(groups.map((g) => [g.key, g]));
        const orphans = Object.keys(this.arrows).filter((key) => !live.has(key));
        for (const g of groups) {
            if (this.arrows[g.key]) continue;
            const from = this._sameGroup(g, orphans);
            if (from) {
                this.arrows[g.key] = this.arrows[from];
                delete this.arrows[from];
                orphans.splice(orphans.indexOf(from), 1);
            } else this.arrows[g.key] = { kind: g.kind, x: g.x, y: g.y, t: now, a: 0 };
        }
        for (const key in this.arrows) {
            const arrow = this.arrows[key];
            const seconds = Math.min(Math.max((now - arrow.t) / 1000, 0), 0.25);
            const fade = (seconds * 1000) / GUIDE_MOB_FADE_MS;
            arrow.t = now;
            const g = live.get(key);
            if (!g) {
                arrow.a -= fade;
                if (arrow.a <= 0) delete this.arrows[key];
                continue;
            }
            const f = 1 - Math.exp(-GUIDE_MOB_FOLLOW_RATE * seconds);
            arrow.x += (g.x - arrow.x) * f;
            arrow.y += (g.y - arrow.y) * f;
            arrow.a = Math.min(1, arrow.a + fade);
            arrow.ids = g.members.map((e) => e.id);
            arrow.leadId = g.lead.id;
            arrow.text = label(g);
        }
        return Object.values(this.arrows);
    }

    // Of the arrows in `keys`, the nearest that pointed at the group `g` under another lead:
    // they share a mob, or are close together.
    _sameGroup(g, keys) {
        let best = null,
            bestDistance = Infinity;
        for (const key of keys) {
            const arrow = this.arrows[key];
            if (arrow.kind !== g.kind) continue;
            const d = distance(arrow, g);
            const same = d <= GUIDE_MOB_INHERIT_TILES * this.tilesize || g.members.some((e) => arrow.ids.includes(e.id));
            if (same && d < bestDistance) {
                bestDistance = d;
                best = key;
            }
        }
        return best;
    }
}
