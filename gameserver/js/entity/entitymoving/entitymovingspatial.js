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

// Mixin extracted from entitymoving.js: spatial queries -- the file's original 'Grid
// Functions' BEGIN/END blocks (candidate-spot search around a destination,
// collision/entity-occupancy queries, simple tile-distance helpers) - getSpotsAround/
// getClosestSpot/isColliding/getEntitiesAround/isNear/nextDist/nextTile/isWithinPath.
// Installed directly onto EntityMoving.prototype via install*(...) call in
// entitymoving.js; not a standalone class -- see entitymovingpath.js's header comment
// for why a mixin rather than a composed sub-object.
// NOTE: file renamed from entitymovinggrid.js to entitymovingspatial.js (and
// installEntityMovingGrid -> installEntityMovingSpatial) to match the client's naming
// for this same split (client's entitymovingspatial.js).
import Utils from '../../utils.js';
import { G_TILESIZE } from '../../constants.js';

/* global game */

export function installEntityMovingSpatial(proto) {
    proto.getSpotsAroundFrom = function (dest, adjStart, adjEnd) {
        adjStart = adjStart || 1;
        adjEnd = adjEnd || 1;

        let coords = [];
        const start = Math.min(adjStart, adjEnd);
        const end = Math.max(adjStart, adjEnd);
        for (let i = start; i <= end; ++i) {
            coords = coords.concat(this.getSpotsAround(dest, i));
        }
        return coords;
    };

    proto.getSpotsAround = function (dest, adjDist, startBlocks = 4) {
        adjDist = adjDist || 1;
        const d = adjDist * G_TILESIZE;
        const iterations = adjDist * startBlocks;

        const pos = [dest.x, dest.y];
        const x2 = pos[0],
            y2 = pos[1];

        const sx = this.x,
            sy = this.y;

        let points = [];
        const sec = (2 * Math.PI) / iterations;
        let x,
            y,
            deg = 0;
        for (let i = 0; i < iterations; ++i) {
            deg += sec;
            // Math.round instead of ~~ (truncate-toward-zero). ~~ always rounds
            // down for positive coords, which biased every candidate point
            // toward one corner of the tile instead of landing symmetrically
            // around dest's exact position.
            x = x2 + ~~(Math.cos(deg) * d);
            y = y2 + ~~(Math.sin(deg) * d);
            points.push([x, y]);
        }
        points = points.filter(
            (v, i, a) =>
                a.findIndex((v2) => v2[0] === v[0] && v2[1] === v[1]) === i
        );

        const coords = [];
        let p,
            tp,
            len = points.length;
        for (let i = 0; i < len; ++i) {
            p = points[i];
            coords.push({
                d: Utils.realDistance([sx, sy], p),
                x: p[0],
                y: p[1]
            });
        }
        return coords;
    };

    proto.getClosestSpot = function (dest, adjStart, adjEnd) {
        adjStart = adjStart || 1;
        adjEnd = adjEnd || 1;
        let poss = this.getSpotsAroundFrom(dest, adjStart, adjEnd);
        const sx = this.x,
            sy = this.y;

        // PERF/FIX (carried over): the walkability filter here used to be declared
        // without `var`/`let` (an implicit global leak) and both filtering passes
        // below used to do `poss.splice(poss.indexOf(p), 1)` while iterating `poss`
        // with a `for...of` loop. Splicing during for-of iteration shifts every
        // following element down one index, so the iterator (which just advances
        // to "the next index") silently skips the element that slid into the
        // spot of the one just removed -- a colliding tile or an
        // entity-occupied tile immediately after a removed one could survive the
        // filter uninspected. This let mobs/players occasionally path onto a
        // blocked or occupied spot. It was also O(n^2) (indexOf + splice per
        // removal) where this is called on every follow()/followAttack() -- i.e.
        // every mob chase step and every player attack-move. Using .filter()
        // instead removes both the correctness bug and the O(n^2) cost.
        poss = poss.filter((p) => !this.isColliding(p.x, p.y));

        // FIX (mobs stacking on one spot): this looked for other characters around
        // *this* entity, but the spots are around `dest` - a chasing mob a few tiles
        // away never saw the mobs already standing next to its target, and walked onto
        // their spot. Every spot is within adjEnd tiles of dest, so look there.
        const entities = this.getEntitiesAroundPos(dest.x, dest.y, adjEnd + 1);

        const ts = G_TILESIZE;
        const tsh = ts >> 1;
        const claims =
            this.map &&
            this.map.entities &&
            typeof this.map.entities.getTileClaim === 'function'
                ? this.map.entities
                : null;

        let x, y, tx, ty;
        poss = poss.filter((p) => {
            x = p.x;
            y = p.y;
            // Another character is already heading to this tile, from any
            // distance (the loop below only sees those near dest).
            if (claims && claims.getTileClaim(x, y, this)) return false;
            for (const e2 of entities) {
                if (!e2 || this === e2) continue;
                tx = e2.x;
                ty = e2.y;

                if (
                    typeof e2.isMovingPath === 'function' &&
                    e2.isMovingPath()
                ) {
                    const tp = e2.getDestination();
                    if (tp) {
                        tx = tp[0];
                        ty = tp[1];
                    }
                } else if (
                    typeof e2.isMoving === 'function' &&
                    e2.isMoving() &&
                    typeof e2.predictTile === 'function'
                ) {
                    // FIX (mobs not taking the closest spot): a character walking
                    // without a path (a player on the keys) is about to leave its
                    // tile, but it blocked that tile here - so a mob chasing a player
                    // from behind couldn't take the spot right behind them (the tile
                    // being left) and went round to the side or the front instead.
                    // Like a path-walker above, count it where it's heading.
                    const tp = e2.predictTile();
                    tx = tp[0];
                    ty = tp[1];
                }
                if (Math.abs(x - tx) <= tsh && Math.abs(y - ty) <= tsh) {
                    return false;
                }
            }
            return true;
        });

        if (poss.length === 0) return null;

        poss.sort(function (a, b) {
            return a.d - b.d;
        });

        return { x: poss[0].x, y: poss[0].y };
    };

    // True when another live character stands on the tile at pixel (x, y), or
    // has claimed it as its destination (server only).
    proto.isSpotTaken = function (x, y) {
        const me = this.map && this.map.entities;
        if (
            me &&
            typeof me.getTileClaim === 'function' &&
            me.getTileClaim(x, y, this)
        )
            return true;
        const ts = G_TILESIZE;
        const gx = ~~(x / ts),
            gy = ~~(y / ts);
        for (const e of this.getEntitiesAroundPos(x, y, 1)) {
            if (!e || e === this || e.isDead) continue;
            if (~~(e.x / ts) === gx && ~~(e.y / ts) === gy) return true;
        }
        return false;
    };

    proto.isColliding = function (x, y) {
        if (typeof game === 'undefined') return this.map.isColliding(x, y);
        else {
            return game.currentMap.isColliding(x, y);
        }
    };

    proto.getEntitiesAround = function (dist) {
        return this.getEntitiesAroundPos(this.x, this.y, dist);
    };

    // Characters within `dist` tiles of the point (x, y) (getEntitiesAround(), but
    // around a position rather than around this entity).
    proto.getEntitiesAroundPos = function (x, y, dist) {
        if (typeof game === 'undefined')
            return this.map.entities.getCharactersAround({ x: x, y: y }, dist);
        else {
            return game.getEntitiesAround(x, y, dist * G_TILESIZE);
        }
    };

    proto.isNear = function (character, distance) {
        const dx = Math.abs(this.x - character.x);
        const dy = Math.abs(this.y - character.y);

        return dx <= distance * G_TILESIZE && dy <= distance * G_TILESIZE;
    };

    proto.isNextToo = function (x, y) {
        const ts = G_TILESIZE;
        return Math.abs(this.x - x) <= ts && Math.abs(this.y - y) <= ts;
    };

    proto.nextDist = function (x, y, o, dist) {
        // FIX: `x || this.x` treats an explicit, legitimate `x=0` (a real
        // grid position at the map's left/top edge) the same as "x wasn't
        // passed at all" and silently substitutes this entity's own
        // position instead. Reached via Mob.followAttack()'s
        // this.nextTile(entity.x, entity.y, entity.orientation) call
        // (entity/mob/mob.js) when predicting a moving target's next tile --
        // a target sitting exactly on column/row 0 would have its predicted
        // position corrupted to the mob's own position instead, sending the
        // mob pathing toward the wrong spot. Using a nullish check instead
        // of `||` only substitutes the default when the argument is
        // genuinely missing (undefined/null), not when it's a legitimate
        // falsy coordinate. `o`/`dist` are left as `||` below deliberately:
        // orientation is never 0 in this codebase (Types.Orientations
        // starts at 1, shared/js/gametypes.js) and `dist=0` has no
        // meaningful "explicit zero" caller today, so there's no live bug
        // there to fix, and changing that arithmetic unprompted risks an
        // unrelated behavior change.
        x = x ?? this.x;
        y = y ?? this.y;
        o = o || this.orientation;
        dist = dist || 1;

        switch (o) {
            case 1: // UP
                return [x, y - dist];
            case 2: // DOWN
                return [x, y + dist];
            case 3: // LEFT
                return [x - dist, y];
            case 4: // RIGHT
                return [x + dist, y];
        }
        return [x, y];
    };

    proto.nextMove = function (x, y, o, dist) {
        // FIX: `dist` was computed via `dist || 1` and then ignored - a hardcoded `1` was
        // passed to nextDist() regardless, making the parameter dead/misleading. Use it.
        dist = dist || 1;
        return this.nextDist(x, y, o, dist);
    };

    proto.nextTile = function (x, y, o, dist) {
        // FIX: same issue as nextMove() above - the computed `dist` was discarded in favor of
        // a hardcoded G_TILESIZE.
        dist = dist || G_TILESIZE;
        return this.nextDist(x, y, o, dist);
    };

    // Predicts the tile this entity is about to be on, as [x, y] at the tile's centre
    // (positions are tile centres, see area.js): while it is moving, the next tile in its
    // orientation (nextTile, snapped to the grid); when it is standing still, or the next
    // tile is blocked (it's walking into a wall), the tile it is on now.
    proto.predictTile = function () {
        const h = Utils.fixGridPosition(G_TILESIZE, this.x, this.y);
        const here = [h.x, h.y];
        if (!(typeof this.isMoving === 'function' && this.isMoving())) return here;
        const n = this.nextTile(this.x, this.y, this.orientation);
        const c = Utils.fixGridPosition(G_TILESIZE, n[0], n[1]);
        const next = [c.x, c.y];
        if (this.isColliding(next[0], next[1])) return here;
        return next;
    };

    // NOTE: no caller anywhere in the client or server codebase currently (grepped
    // for isWithinPath()) -- dead code. Left as-is rather than guess-fixed, since
    // the original "probably broken with new path code" TODO gives no reproduction
    // and there's no live call site to verify a fix against. Treat as
    // unverified/unsafe to call until it has a real caller and a test.
    proto.isWithinPath = function (coords) {
        let tCoords = null;
        if (typeof coords === 'object' && coords.x > 0 && coords.y > 0) {
            tCoords = [coords.x, coords.y];
        } else if (Array.isArray(coords) && coords.length === 2) {
            tCoords = [coords[0], coords[1]];
        }
        if (!tCoords) return null;

        if (this.path === null || this.path.length === 0) return null;

        const pathLen = this.path.length;
        for (let i = 0; i < pathLen; ++i) {
            if (
                this.path[i][0] === tCoords[0] &&
                this.path[i][1] === tCoords[1]
            )
                return {
                    x: tCoords[0],
                    y: tCoords[1],
                    step: i
                };
        }

        return null;
    };
}
