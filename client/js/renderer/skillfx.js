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

// Skill visuals, the web client's twin of godot-client/scripts/world/skill_fx.gd
// (same kinds, colours and particle presets -- keep the two in step):
//  - a one-shot particle burst on a skill's targets when it's cast
//    (WC_SKILL_CAST; the caster itself for self skills),
//  - while a timed effect is on a character (WC_SKILLEFFECTS): a sprite tint,
//    looping "aura" particles, and an icon row above its health bar with a
//    countdown. Stun effects also stop the character (isStunned).
// A skill's look comes from what its effects do (shared/data/skills2.json),
// so new skills get one with no code change. Particles are a soft dot drawn
// in code -- no image files.

/* global PIXI */
import Skill from '../data/skilldata.js';
import { game } from '../context.js';
import Container from './container.js';

const TS = 16; // G_TILESIZE
const BODY_Y = -TS * 0.35; // particles start mid-body, not at the feet
// The particles have a stage layer of their own, between the entities (2)
// and the high tiles (FOREGROUND, 3), so tree tops / roofs still cover them.
const FX_STAGE_Z = 2.5;
const FX_Z = 1e15;

const rgb = (r, g, b) => [r, g, b];
const WHITE = rgb(1, 1, 1);

// color: particles. tint: sprite colour while active (several multiply).
// burst / aura: presets in PRESETS below (aura '' = none).
const STYLES = {
    stun: { color: rgb(1.0, 0.9, 0.3), tint: rgb(0.8, 0.8, 0.75), burst: 'flash', aura: 'stars' },
    frost: { color: rgb(0.65, 0.9, 1.0), tint: rgb(0.65, 0.85, 1.0), burst: 'nova', aura: 'drift' },
    poison: { color: rgb(0.45, 1.0, 0.3), tint: rgb(0.75, 1.0, 0.65), burst: 'splash', aura: 'rise' },
    weaken: { color: rgb(0.75, 0.4, 1.0), tint: rgb(0.9, 0.78, 1.0), burst: 'sink', aura: 'fall' },
    sunder: { color: rgb(1.0, 0.6, 0.2), tint: rgb(1.0, 0.9, 0.8), burst: 'shatter', aura: 'fall' },
    heal: { color: rgb(0.45, 1.0, 0.55), tint: WHITE, burst: 'rise', aura: 'rise' },
    vampire: { color: rgb(0.9, 0.15, 0.25), tint: rgb(1.0, 0.85, 0.85), burst: 'implode', aura: 'rise' },
    rage: { color: rgb(1.0, 0.35, 0.15), tint: rgb(1.0, 0.82, 0.78), burst: 'flash', aura: 'rise' },
    shield: { color: rgb(0.55, 0.8, 1.0), tint: WHITE, burst: 'ring', aura: 'orbit' },
    warcry: { color: rgb(1.0, 0.85, 0.3), tint: WHITE, burst: 'ring', aura: 'rise' },
    explosion: { color: rgb(1.0, 0.55, 0.15), tint: WHITE, burst: 'explode', aura: '' },
    strike: { color: rgb(1.0, 0.95, 0.6), tint: WHITE, burst: 'spark', aura: '' },
    generic: { color: rgb(1.0, 1.0, 1.0), tint: WHITE, burst: 'flash', aura: '' }
};

// Per-skill tweaks (by lower-case name) so skills of one kind still differ.
const SKILL_STYLES = {
    thunderclap: { color: rgb(0.7, 0.85, 1.0), burst: 'spark' },
    bandaid: { color: rgb(0.85, 1.0, 0.7) },
    'deadly attack': { color: rgb(1.0, 0.25, 0.2) },
    'reckless fury': { color: rgb(1.0, 0.15, 0.4) }
};

// Particle presets, same numbers as skill_fx.gd's _make() (Godot
// CPUParticles2D semantics): amount, lifetime (s), velocity range (px/s),
// scale range (x the 16px dot), spread (+/- degrees around dir), gravity,
// damping, radial accel, orbit (turns/s), emission shape, local (follows the
// entity), offset (from the body point).
const P = (o) =>
    Object.assign(
        {
            amount: 24, lifetime: 0.5, vMin: 0, vMax: 0, sMin: 0.25, sMax: 0.4,
            spread: 180, dir: [0, -1], gravity: [0, 0], damp: [0, 0],
            radial: [0, 0], orbit: 0, shape: 'point', radius: 0, extents: [0, 0],
            local: false, offset: [0, 0], explosiveness: 0.9
        },
        o
    );
const PRESETS = {
    // bursts (one shot)
    flash: P({ amount: 24, lifetime: 0.5, vMin: 25, vMax: 45, sMin: 0.25, sMax: 0.45, damp: [40, 60] }),
    spark: P({ amount: 16, lifetime: 0.35, vMin: 50, vMax: 80, sMin: 0.15, sMax: 0.3, damp: [120, 160] }),
    explode: P({ amount: 48, lifetime: 0.7, vMin: 60, vMax: 110, sMin: 0.35, sMax: 0.6, damp: [60, 90], gravity: [0, -15], explosiveness: 1, scalesWithAoe: true }),
    nova: P({ amount: 40, lifetime: 0.8, vMin: 50, vMax: 80, sMin: 0.3, sMax: 0.5, damp: [50, 70], explosiveness: 1, scalesWithAoe: true }),
    splash: P({ amount: 28, lifetime: 0.7, vMin: 30, vMax: 60, sMin: 0.25, sMax: 0.4, spread: 60, gravity: [0, 90] }),
    sink: P({ amount: 24, lifetime: 0.9, vMin: 10, vMax: 20, sMin: 0.25, sMax: 0.4, shape: 'rect', extents: [8, 2], offset: [0, -TS * 0.5], dir: [0, 1], spread: 20, gravity: [0, 20] }),
    shatter: P({ amount: 24, lifetime: 0.6, vMin: 40, vMax: 70, sMin: 0.2, sMax: 0.35, gravity: [0, 120] }),
    rise: P({ amount: 24, lifetime: 0.9, vMin: 15, vMax: 30, sMin: 0.25, sMax: 0.4, shape: 'rect', extents: [7, 4], spread: 15, gravity: [0, -20] }),
    implode: P({ amount: 28, lifetime: 0.5, sMin: 0.25, sMax: 0.4, shape: 'circle', radius: 18, radial: [-140, -100] }),
    ring: P({ amount: 32, lifetime: 0.6, vMin: 40, vMax: 50, sMin: 0.25, sMax: 0.35, shape: 'circle', radius: 4, damp: [30, 40], explosiveness: 1 }),
    // auras (looping)
    stars: P({ amount: 5, lifetime: 1.2, sMin: 0.2, sMax: 0.3, shape: 'circle', radius: 6, orbit: 0.7, local: true, offset: [0, -TS - 2 - BODY_Y] }),
    orbit: P({ amount: 8, lifetime: 1.4, sMin: 0.15, sMax: 0.25, shape: 'circle', radius: 9, orbit: 0.5, local: true }),
    drift: P({ amount: 6, lifetime: 1.2, vMin: 0, vMax: 4, sMin: 0.15, sMax: 0.25, shape: 'rect', extents: [8, 8], gravity: [0, 8] }),
    fall: P({ amount: 5, lifetime: 1.0, vMin: 5, vMax: 10, sMin: 0.15, sMax: 0.25, shape: 'rect', extents: [6, 2], offset: [0, -TS * 0.5], dir: [0, 1], spread: 20, gravity: [0, 10] }),
    auraRise: P({ amount: 6, lifetime: 1.0, vMin: 8, vMax: 14, sMin: 0.15, sMax: 0.25, shape: 'rect', extents: [6, 4], spread: 15, gravity: [0, -6] })
};

// Arrows (bow attacks): flight speed (world px/s), limits on one flight, colours.
const ARROW_SPEED = 420;
const ARROW_MIN_S = 0.08;
const ARROW_MAX_S = 0.45;
const ARROW_SHAFT = 0x9e7342;
const ARROW_HEAD = 0xd9dde6;
const ARROW_FLETCH = 0xf2f2f2;
const ARROW_HIT = rgb(1.0, 0.9, 0.6);

const hex = (c) =>
    (Math.round(c[0] * 255) << 16) |
    (Math.round(c[1] * 255) << 8) |
    Math.round(c[2] * 255);
const rand = (a, b) => a + Math.random() * (b - a);

// Kind of look for a skill (a STYLES key), from its effects.
export function classify(skill) {
    const st = {};
    for (const e of (skill && skill.effectTypes) || []) {
        if (e.phase === 'end') continue;
        const key = (e.isTarget ? 'target:' : 'self:') + e.stat;
        if (!(key in st)) st[key] = Number(e.modValue) || 0;
    }
    if ('target:freeze' in st) return 'stun';
    if ('target:slow' in st) return 'frost';
    if ((st['target:hp'] || 0) < 0) return 'poison';
    if ((st['target:attack'] || 0) < 0) return 'weaken';
    if ((st['target:defense'] || 0) < 0) return 'sunder';
    if ('self:lifesteal' in st) return 'vampire';
    if ((st['self:hp'] || 0) > 0) return 'heal';
    if ('self:damage' in st) return skill.aoe > 0 ? 'explosion' : 'strike';
    const atk = st['self:attack'] || 0,
        dfn = st['self:defense'] || 0;
    if (atk > 0 && dfn > 0) return 'warcry';
    if (atk > 0) return 'rage';
    if (dfn > 0) return 'shield';
    return 'generic';
}

export function skillStyle(skillId) {
    const s = Skill.Data[skillId];
    if (!s) return STYLES.generic;
    return Object.assign(
        {},
        STYLES[classify(s)] || STYLES.generic,
        SKILL_STYLES[String(s.name || '').toLowerCase()] || {}
    );
}

// One particle emitter (a burst or an aura) in world coordinates.
class Emitter {
    constructor(fx, preset, color, x, y, oneShot, entity, aoe) {
        this.fx = fx;
        this.p = preset;
        this.tint = hex(color);
        this.ox = x + preset.offset[0];
        this.oy = y + BODY_Y + preset.offset[1];
        this.oneShot = oneShot;
        this.entity = entity; // followed when set
        this.reach = preset.scalesWithAoe ? 1 + 0.35 * Math.max((aoe || 0) - 1, 0) : 1;
        this.time = 0;
        this.emitted = 0;
        this.emitting = true;
        this.parts = [];
    }

    _spawn() {
        const p = this.p;
        let lx = 0,
            ly = 0;
        if (p.shape === 'rect') {
            lx = rand(-p.extents[0], p.extents[0]);
            ly = rand(-p.extents[1], p.extents[1]);
        } else if (p.shape === 'circle') {
            const a = Math.random() * Math.PI * 2;
            lx = Math.cos(a) * p.radius;
            ly = Math.sin(a) * p.radius;
        }
        const base = Math.atan2(p.dir[1], p.dir[0]);
        const ang = base + ((rand(-p.spread, p.spread) * Math.PI) / 180);
        const v = rand(p.vMin, p.vMax) * this.reach;
        const sprite = this.fx.takeSprite();
        sprite.tint = this.tint;
        const part = {
            sprite,
            // local: relative to the emitter; else world position
            x: p.local ? lx : this.ox + lx,
            y: p.local ? ly : this.oy + ly,
            vx: Math.cos(ang) * v,
            vy: Math.sin(ang) * v,
            age: 0,
            scale: rand(p.sMin, p.sMax),
            damp: rand(p.damp[0], p.damp[1]),
            radial: rand(p.radial[0], p.radial[1])
        };
        this.parts.push(part);
    }

    // Advance dt seconds; false once finished (nothing left to draw).
    update(dt) {
        const p = this.p;
        if (this.entity) {
            this.ox = this.entity.x + p.offset[0];
            this.oy = this.entity.y + BODY_Y + p.offset[1];
        }
        this.time += dt;
        if (this.emitting) {
            let due;
            if (this.oneShot) {
                // explosiveness 1: all at once; less spreads them over the
                // first (1 - explosiveness) of the lifetime.
                const window = p.lifetime * (1 - p.explosiveness);
                due = window <= 0 ? p.amount : Math.min(p.amount, Math.floor((this.time / window) * p.amount) + 1);
            } else {
                due = Math.floor((this.time / p.lifetime) * p.amount) + 1;
            }
            while (this.emitted < due) {
                this._spawn();
                this.emitted++;
            }
            if (this.oneShot && this.emitted >= p.amount) this.emitting = false;
        }
        const keep = [];
        for (const q of this.parts) {
            q.age += dt;
            if (q.age >= p.lifetime) {
                this.fx.giveSprite(q.sprite);
                continue;
            }
            // position relative to the emitter, for radial accel / orbit
            const rx = p.local ? q.x : q.x - this.ox;
            const ry = p.local ? q.y : q.y - this.oy;
            const dist = Math.hypot(rx, ry) || 1;
            if (q.radial) {
                q.vx += (rx / dist) * q.radial * dt;
                q.vy += (ry / dist) * q.radial * dt;
            }
            q.vx += p.gravity[0] * dt;
            q.vy += p.gravity[1] * dt;
            if (q.damp) {
                const sp = Math.hypot(q.vx, q.vy);
                if (sp > 0) {
                    const ns = Math.max(0, sp - q.damp * dt);
                    q.vx *= ns / sp;
                    q.vy *= ns / sp;
                }
            }
            q.x += q.vx * dt;
            q.y += q.vy * dt;
            if (p.orbit) {
                const a = p.orbit * Math.PI * 2 * dt,
                    c = Math.cos(a),
                    s = Math.sin(a);
                const ox = p.local ? 0 : this.ox,
                    oy = p.local ? 0 : this.oy;
                const dx = q.x - ox,
                    dy = q.y - oy;
                q.x = ox + dx * c - dy * s;
                q.y = oy + dx * s + dy * c;
            }
            const t = q.age / p.lifetime;
            const spr = q.sprite;
            spr.x = p.local ? this.ox + q.x : q.x;
            spr.y = p.local ? this.oy + q.y : q.y;
            spr.scale.set(q.scale * (1 - 0.7 * t)); // shrink to 30%
            spr.alpha = 1 - t; // fade out
            spr.visible = this.visible !== false;
            keep.push(q);
        }
        this.parts = keep;
        return this.emitting || this.parts.length > 0;
    }

    stop() {
        this.emitting = false;
    }

    destroy() {
        for (const q of this.parts) this.fx.giveSprite(q.sprite);
        this.parts = [];
    }
}

export default class SkillFx {
    constructor(renderer) {
        this.renderer = renderer;
        // stage layer: same scale / position as Container.ENTITIES (synced
        // each frame); `layer` inside it carries the camera offset.
        this.stageLayer = new PIXI.Container();
        this.stageLayer.zIndex = FX_STAGE_Z;
        this.stageLayer.interactive = false;
        this.stageLayer.interactiveChildren = false;
        Container.STAGE.addChild(this.stageLayer);
        Container.STAGE.sortableChildren = true;
        this.layer = new PIXI.Container();
        this.stageLayer.addChild(this.layer);
        this.icons = new PIXI.Container();
        this.icons.zIndex = FX_Z;
        Container.HUD.addChild(this.icons);
        this.emitters = [];
        this.arrows = [];
        this.effects = new Map(); // entity id -> {entity, list, auras: Map(skillId -> Emitter), tint}
        this.rows = new Map(); // entity id -> PIXI.Container of icons
        this.pool = [];
        this.last = 0;
        this._dot = null;
        this._iconBase = null;
        this._iconTex = {};
    }

    // ---------------------------------------------------------- textures

    dotTexture() {
        if (!this._dot) {
            const c = document.createElement('canvas');
            c.width = c.height = 16;
            const g = c.getContext('2d');
            const grad = g.createRadialGradient(8, 8, 0, 8, 8, 8);
            grad.addColorStop(0, 'rgba(255,255,255,1)');
            grad.addColorStop(0.35, 'rgba(255,255,255,0.9)');
            grad.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = grad;
            g.fillRect(0, 0, 16, 16);
            this._dot = PIXI.Texture.from(c);
        }
        return this._dot;
    }

    // Skill icon: 24px cells in img/3/misc/skillicons.png, stored at 3x.
    iconTexture(skillId) {
        const s = Skill.Data[skillId];
        if (!s) return null;
        if (!this._iconBase)
            this._iconBase = PIXI.BaseTexture.from('img/3/misc/skillicons.png');
        if (!this._iconBase.valid) return null;
        if (!this._iconTex[skillId]) {
            const o = s.iconOffset || [0, 0];
            this._iconTex[skillId] = new PIXI.Texture(
                this._iconBase,
                new PIXI.Rectangle(o[0] * 72, o[1] * 72, 72, 72)
            );
        }
        return this._iconTex[skillId];
    }

    takeSprite() {
        let s = this.pool.pop();
        if (!s) {
            s = new PIXI.Sprite(this.dotTexture());
            s.anchor.set(0.5);
            s.blendMode = PIXI.BLEND_MODES.ADD;
            this.layer.addChild(s);
        }
        s.visible = true;
        return s;
    }

    giveSprite(s) {
        s.visible = false;
        this.pool.push(s);
    }

    // ---------------------------------------------------------- network

    // An arrow flying from `from` to `to` (bow attacks), with a small spark
    // where it lands. Drawn in code (no image). Follows the target if it moves.
    shootArrow(from, to) {
        if (!from || !to) return;
        const g = new PIXI.Graphics();
        // pointing along +x: fletching at the tail, shaft, steel head
        g.lineStyle(1, ARROW_SHAFT, 1).moveTo(-7, 0).lineTo(4, 0);
        g.lineStyle(1, ARROW_FLETCH, 1)
            .moveTo(-7, 0).lineTo(-9, -2)
            .moveTo(-7, 0).lineTo(-9, 2)
            .moveTo(-5, 0).lineTo(-7, -2)
            .moveTo(-5, 0).lineTo(-7, 2);
        g.lineStyle(0).beginFill(ARROW_HEAD, 1).drawPolygon([7, 0, 3, -2, 3, 2]).endFill();
        const sx = from.x,
            sy = from.y + BODY_Y;
        const ex = to.x,
            ey = to.y + BODY_Y;
        const dist = Math.hypot(ex - sx, ey - sy);
        g.x = sx;
        g.y = sy;
        g.rotation = Math.atan2(ey - sy, ex - sx);
        this.layer.addChild(g);
        this.arrows.push({
            g, target: to, sx, sy, ex, ey, t: 0,
            duration: Math.min(ARROW_MAX_S, Math.max(ARROW_MIN_S, dist / ARROW_SPEED))
        });
    }

    _updateArrows(dt) {
        this.arrows = this.arrows.filter((a) => {
            const e = a.target;
            if (e && !e.isDead) {
                a.ex = e.x;
                a.ey = e.y + BODY_Y;
            }
            a.t += dt;
            const k = Math.min(1, a.t / a.duration);
            // a slight arc: up to 8% of the distance above the straight line
            const lift = Math.sin(k * Math.PI) * Math.hypot(a.ex - a.sx, a.ey - a.sy) * 0.08;
            const x = a.sx + (a.ex - a.sx) * k,
                y = a.sy + (a.ey - a.sy) * k - lift;
            if (x !== a.g.x || y !== a.g.y) a.g.rotation = Math.atan2(y - a.g.y, x - a.g.x);
            a.g.x = x;
            a.g.y = y;
            if (k < 1) return true;
            const spark = Object.assign({}, PRESETS.spark, { amount: 10 });
            // Emitter adds BODY_Y itself: pass the target's feet position
            this.emitters.push(new Emitter(this, spark, ARROW_HIT, a.ex, a.ey - BODY_Y, true, null, 0));
            this.layer.removeChild(a.g);
            a.g.destroy();
            return false;
        });
    }

    // WC_SKILL_CAST: [sourceId, skillId, targetId, ...]
    onCast(data) {
        const skillId = Number(data[1]);
        const s = Skill.Data[skillId];
        if (!s) return;
        const st = skillStyle(skillId);
        for (let i = 2; i < data.length; i++) {
            const e = game.getEntityById(Number(data[i]));
            if (!e || e.isDead || !this._onScreen(e)) continue;
            let preset = st.burst;
            if (s.aoe > 0) preset = i > 2 ? 'flash' : preset === 'explode' ? 'explode' : 'nova';
            this.emitters.push(
                new Emitter(this, PRESETS[preset] || PRESETS.flash, st.color, e.x, e.y, true, null, s.aoe)
            );
        }
    }

    // WC_SKILLEFFECTS: [entityId, skillId, remainingMs, ...]
    onEffects(data) {
        const e = game.getEntityById(Number(data[0]));
        if (!e) return;
        const now = Date.now();
        const old = this.effects.get(e.id);
        const prev = {};
        if (old) for (const se of old.list) prev[se.skill] = se;
        const list = [];
        for (let i = 1; i + 1 < data.length; i += 2) {
            const skill = Number(data[i]),
                ms = Number(data[i + 1]);
            const s = Skill.Data[skill];
            if (!s) continue;
            let until = ms > 0 ? now + ms : 0,
                total = ms;
            // same cast still running: keep its countdown going
            const p = prev[skill];
            if (p && until > 0 && Math.abs(p.until - until) < 500) {
                until = p.until;
                total = p.total;
            }
            list.push({
                skill,
                kind: classify(s),
                debuff: String(s.targetType).startsWith('enemy'),
                until,
                total
            });
        }
        this.setEffects(e, list);
    }

    // ---------------------------------------------------------- state

    setEffects(entity, list) {
        let rec = this.effects.get(entity.id);
        if (!rec) {
            if (list.length === 0) return;
            rec = { entity, list: [], auras: new Map(), tint: 0xffffff };
            this.effects.set(entity.id, rec);
        }
        rec.entity = entity;
        rec.list = list;
        let tint = [1, 1, 1],
            stun = false;
        const active = new Set();
        for (const se of list) {
            active.add(se.skill);
            const t = skillStyle(se.skill).tint;
            tint = [tint[0] * t[0], tint[1] * t[1], tint[2] * t[2]];
            if (se.kind === 'stun') stun = true;
        }
        rec.tint = hex(tint);
        // Stunned (Daze / Thunderclap): no walking or animating until it
        // wears off, matching the server, which ignores our moves meanwhile.
        if (!!entity.isStunned !== stun) {
            entity.isStunned = stun;
            game.onStunChange(entity);
        }
        for (const [k, em] of rec.auras) {
            if (!active.has(k)) {
                em.stop(); // last particles fade out, then it's dropped
                rec.auras.delete(k);
            }
        }
        for (const k of active) {
            if (rec.auras.has(k)) continue;
            const st = skillStyle(k);
            if (!st.aura) continue;
            const preset = PRESETS[st.aura === 'rise' ? 'auraRise' : st.aura];
            if (!preset) continue;
            const em = new Emitter(this, preset, st.color, entity.x, entity.y, false, entity, 0);
            rec.auras.set(k, em);
            this.emitters.push(em);
        }
        if (list.length === 0) {
            this._tintEntity(entity, 0xffffff);
            this.effects.delete(entity.id);
            this._removeRow(entity.id);
        }
    }

    clearEntity(entity) {
        if (this.effects.has(entity.id)) this.setEffects(entity, []);
    }

    // Map change: drop everything.
    clear() {
        for (const rec of this.effects.values()) {
            rec.entity.isStunned = false;
            this._tintEntity(rec.entity, 0xffffff);
        }
        this.effects.clear();
        for (const em of this.emitters) em.destroy();
        this.emitters = [];
        for (const a of this.arrows) {
            this.layer.removeChild(a.g);
            a.g.destroy();
        }
        this.arrows = [];
        for (const id of [...this.rows.keys()]) this._removeRow(id);
    }

    _tintEntity(entity, tint) {
        for (const s of entity.pjsSprites || []) if (s) s.tint = tint;
    }

    _onScreen(entity) {
        const s = entity.pjsSprites && entity.pjsSprites[0];
        return !s || s.visible !== false;
    }

    // ---------------------------------------------------------- per frame

    // Called once per rendered frame (Renderer.renderFrame).
    update() {
        const now = Date.now();
        const dt = this.last ? Math.min((now - this.last) / 1000, 0.1) : 0;
        this.last = now;
        // Map changes clear HUD: re-attach.
        if (this.stageLayer.parent !== Container.STAGE)
            Container.STAGE.addChild(this.stageLayer);
        if (this.icons.parent !== Container.HUD) Container.HUD.addChild(this.icons);
        const ent = Container.ENTITIES;
        this.stageLayer.scale.set(ent.scale.x, ent.scale.y);
        this.stageLayer.position.set(ent.x, ent.y);
        const eo = this.renderer.getEntityOffset();
        this.layer.x = eo[0];
        this.layer.y = eo[1];

        for (const rec of [...this.effects.values()]) {
            const e = rec.entity;
            // gone, dead, or a different entity object under the same id now
            if (e.isDead || e.isDying || game.getEntityById(e.id) !== e) {
                this.setEffects(e, []);
                continue;
            }
            const keep = rec.list.filter((se) => !(se.until > 0 && now >= se.until));
            if (keep.length !== rec.list.length) {
                this.setEffects(e, keep);
                if (!this.effects.has(e.id)) continue;
            }
            this._tintEntity(e, rec.tint);
            const show = this._onScreen(e);
            for (const em of rec.auras.values()) em.visible = show;
            this._drawRow(rec, show, now);
        }

        this._updateArrows(dt);
        this.emitters = this.emitters.filter((em) => {
            if (em.update(dt)) return true;
            em.destroy();
            return false;
        });
    }

    // Icons of the timed effects on a character, in a row above its health
    // bar: red frame = debuff, green = buff; the used-up part of each icon is
    // darkened from the top, and it blinks in its last second.
    _drawRow(rec, show, now) {
        const e = rec.entity;
        let row = this.rows.get(e.id);
        if (!row) {
            // children, bottom to top: bg, icon sprites, gfx (shade + frame)
            row = new PIXI.Container();
            row.bg = new PIXI.Graphics();
            row.gfx = new PIXI.Graphics();
            row.sprites = [];
            row.addChild(row.bg);
            row.addChild(row.gfx);
            this.icons.addChild(row);
            this.rows.set(e.id, row);
        }
        row.visible = show;
        if (!show) return;
        const gs = this.renderer.gameScale;
        const eo = this.renderer.getEntityOffset();
        const size = TS * 0.6 * gs,
            gap = 2 * gs;
        const n = rec.list.length;
        const rowW = n * size + (n - 1) * gap;
        const sx = (e.x + eo[0]) * gs,
            sy = (e.y + eo[1]) * gs;
        const y = sy - 2 * TS * gs - size / 2;
        let x = sx - rowW / 2;
        const g = row.gfx;
        g.clear();
        while (row.sprites.length < n) {
            const sp = new PIXI.Sprite(PIXI.Texture.EMPTY);
            row.addChildAt(sp, row.getChildIndex(row.gfx));
            row.sprites.push(sp);
        }
        row.sprites.forEach((sp, i) => (sp.visible = i < n));
        rec.list.forEach((se, i) => {
            const left = se.until > 0 ? Math.max(0, se.until - now) : -1;
            const a = left >= 0 && left < 1000 ? 0.55 + 0.45 * Math.abs(Math.cos(now / 120)) : 1;
            const sp = row.sprites[i];
            const tex = this.iconTexture(se.skill);
            sp.texture = tex || PIXI.Texture.EMPTY;
            sp.x = x;
            sp.y = y;
            sp.width = size;
            sp.height = size;
            sp.alpha = a;
            if (left >= 0 && se.total > 0) {
                const used = 1 - Math.min(1, Math.max(0, left / se.total));
                g.beginFill(0x000000, 0.55 * a).drawRect(x, y, size, size * used).endFill();
            }
            g.lineStyle(Math.max(1, gs * 0.6), se.debuff ? 0xff4d4d : 0x66ff66, a)
                .drawRect(x, y, size, size)
                .lineStyle(0);
            x += size + gap;
        });
        row.bg.clear();
        x = sx - rowW / 2;
        for (let i = 0; i < n; i++) {
            row.bg.beginFill(0x000000, 0.6).drawRect(x, y, size, size).endFill();
            x += size + gap;
        }
    }

    _removeRow(id) {
        const row = this.rows.get(id);
        if (!row) return;
        this.icons.removeChild(row);
        row.destroy({ children: true });
        this.rows.delete(id);
    }
}
