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

// Extracted from effecthandler.js: SkillEffect, the per-cast instance of an
// EffectType's owning skill (one created per cast, see
// SkillEffectHandler.cast() in skilleffecthandler.js). Behavior unchanged.
import SkillData from '../data/skilldata.js';
import { G_DEBUG } from '../core/constants.js';
import Scheduler from '../core/scheduler.js';
import Messages from '../net/message.js';

// Tell everyone who can see `entity` which timed skill effects are on it now
// (WC_SKILLEFFECTS), so clients can show icons / tints / auras for them.
const notifyEffects = function (entity) {
    const entities = entity && entity.map && entity.map.entities;
    if (!entities || !entities.sendNeighbours) return;
    entities.sendNeighbours(entity, new Messages.SkillEffects(entity));
};

export class SkillEffect {
    constructor(handler, skillId, skillLevel) {
        this.handler = handler;
        this.source = handler.entity;
        this.skillId = Number(skillId);
        this.data = SkillData.Skills[skillId];
        if (G_DEBUG) console.info('SkillEffect - skillId:' + skillId);
        this.targetType = this.data.targetType;
        this.activeTimer = 0;
        this.level = Number(skillLevel);
        this.duration =
            (this.data.durationPL
                ? this.data.durationPL * this.level
                : this.data.duration) || 0;
        this.duration = Number(this.duration) * 1000;
        this.countTotal = Number(this.data.countTotal) || 0;
        this.count = 0;
        this.effectTypes = this.data.effectTypes;
        this.intervalToken = null;
        this.targets = [];
        // What this cast applied to each entity it's active on:
        // entity -> {stat: value}. Stat readers sum these over the entity's
        // activeEffects (entity/character/effectstats.js), so there's no
        // shared mod total that multiple casts could leave out of sync.
        this.applied = new Map();
    }

    appliedValue(entity, stat) {
        const values = this.applied.get(entity);
        return (values && values[stat]) || 0;
    }

    setApplied(entity, stat, value) {
        let values = this.applied.get(entity);
        if (!values) {
            values = {};
            this.applied.set(entity, values);
        }
        if (value) values[stat] = value;
        else delete values[stat];
    }

    // The entities this cast acts on: its targets for target effects, the
    // caster for self effects.
    affectedEntities() {
        const out = [];
        for (const effect of this.effectTypes) {
            const list = effect.isTarget ? this.targets : [this.source];
            for (const e of list) if (e && !out.includes(e)) out.push(e);
        }
        return out;
    }

    isActiveOn(entity) {
        return !!entity.activeEffects && entity.activeEffects.includes(this);
    }

    // Start acting on `entity`. The same skill doesn't stack: an earlier
    // cast of it still active on the entity (from anyone) is ended there
    // first, so a recast refreshes the effect instead of doubling it.
    attach(entity) {
        if (!entity.activeEffects) return;
        for (const other of entity.activeEffects.slice()) {
            if (other !== this && other.skillId === this.skillId)
                other.endFor(entity, true); // apply() announces the new list
        }
        if (!entity.activeEffects.includes(this))
            entity.activeEffects.push(this);
    }

    // End this cast on `entity` only (it died / left, or the same skill was
    // recast on it); the cast carries on for its other targets.
    endFor(entity, silent) {
        if (!this.isActiveOn(entity)) return;
        for (const effect of this.effectTypes) {
            if (effect.phase !== 'end') continue;
            const affects = effect.isTarget
                ? this.targets.includes(entity)
                : this.source === entity;
            if (affects) effect.apply(this, entity, 'end', {});
        }
        entity.activeEffects.splice(entity.activeEffects.indexOf(this), 1);
        this.applied.delete(entity);
        this.targets = this.targets.filter((t) => t !== entity);
        if (!silent && this.duration > 0) notifyEffects(entity);
        if (!this.affectedEntities().some((e) => this.isActiveOn(e)))
            this._finish();
    }

    _finish() {
        this.count = 0;
        this.activeTimer = 0;
        this.stopIntervalTicking();
        this.handler.removeSkillEffect(this);
    }

    getTargets(target, x, y) {
        switch (this.targetType) {
            case 'self':
                return [this.source];
            case 'enemy':
                return [target];
            case 'ally':
                return [target];
            case 'ally_aoe': {
                const arr = target.map.entities.getPlayerAround(
                    target,
                    this.data.aoe
                );
                arr.unshift(this.source);
                return arr;
            }
            case 'enemy_aoe': {
                const arr = target.map.entities.getMobsAround(
                    target,
                    this.data.aoe
                );
                arr.unshift(target);
                return arr;
            }
        }
        return [];
    }

    apply(target, targetX, targetY) {
        if (this.duration > 0) {
            this.activeTimer = 0;
            this.startIntervalTicking();
        }

        if (this.countTotal > 0) this.count = 0;

        this.targets = this.getTargets(target, targetX, targetY).filter(
            (t) => !!t
        );
        this.startedAt = Date.now();
        for (const e of this.affectedEntities()) this.attach(e);
        this.applyEffects('start', {});

        // Particle burst on the targets (the caster for self skills), then
        // the new effect lists of everything this cast now acts on.
        const hit = this.targetType === 'self' ? [this.source] : this.targets;
        const entities = this.source.map && this.source.map.entities;
        if (entities && entities.sendNeighbours)
            entities.sendNeighbours(
                this.source,
                new Messages.SkillCast(this.source, this.skillId, hit)
            );
        if (this.duration > 0)
            for (const e of this.affectedEntities())
                if (this.isActiveOn(e)) notifyEffects(e);
    }

    startIntervalTicking() {
        if (this.tickMs === undefined)
            this.tickMs = this.effectTypes.some((e) => e.phase === 'interval')
                ? 2000
                : Infinity;
        const delay = Math.max(
            0,
            Math.min(this.tickMs, this.duration - this.activeTimer)
        );
        this.nextTickDelay = delay;
        this.intervalToken = Scheduler.schedule(
            () => this._tickInterval(),
            delay
        );
    }

    stopIntervalTicking() {
        Scheduler.cancel(this.intervalToken);
        this.intervalToken = null;
    }

    // Invoked ~2000ms after the last startIntervalTicking()/_tickInterval()
    // call, for as long as this effect keeps rescheduling itself. Identical
    // body/cadence to the old per-instance setInterval callback -- the only
    // difference is _tickInterval() now has to explicitly reschedule the
    // next tick itself (startIntervalTicking() again) instead of an interval
    // firing forever on its own; ending (the `if` branch) simply stops
    // rescheduling.
    _tickInterval() {
        const elapsed = this.nextTickDelay;
        this.activeTimer += elapsed;
        if (this.tickMs === 2000 && elapsed >= 2000)
            this.applyEffects('interval', {});
        // An interval tick can end the cast (e.g. its last target died ->
        // endFor() -> _finish()); don't tick or end it a second time.
        if (!this.handler.skillEffects.includes(this)) return;
        if (this.activeTimer >= this.duration) {
            this.applyEffects('end', {});
        } else {
            this.startIntervalTicking();
        }
    }

    // Only acts on entities this cast is active on (attach()ed in apply()
    // and not ended there since), so a target it was ended on by endFor()
    // doesn't get its later interval / end phases.
    applyEffect(effect, target, phase, object) {
        if (!this.isActiveOn(target)) return;
        effect.apply(this, target, phase, object);
    }

    applyEffects(phase, object) {
        for (const effect of this.effectTypes) {
            if (effect.phase === phase) {
                if (effect.isTarget) {
                    for (const target of this.targets) {
                        this.applyEffect(effect, target, phase, object);
                    }
                } else {
                    this.applyEffect(effect, this.source, phase, object);
                }
            }
        }

        if (phase === 'end') {
            const ended = [];
            for (const e of this.affectedEntities()) {
                const index = e.activeEffects ? e.activeEffects.indexOf(this) : -1;
                if (index >= 0) {
                    e.activeEffects.splice(index, 1);
                    ended.push(e);
                }
            }
            if (this.duration > 0) for (const e of ended) notifyEffects(e);
            this.applied.clear();
            this._finish();
        }
    }

    // Ends this effect on each of its targets via applyEffects('end'), which
    // removes only this SkillEffect from each target's activeEffects.
    endEffects() {
        this.applyEffects('end', {});
    }

    onInterval(phase, object) {
        // Timed skills (duration > 0, e.g. Vampyrism) still react to the hit
        // phases (beforehit/onhit/afterhit) while they're active, but they end
        // on their timer, so they skip the countTotal per-hit logic below.
        if (this.duration != 0) {
            this.applyEffects(phase, object);
            return;
        }

        this.applyEffects(phase, object);

        if (
            phase === 'afterhit' &&
            this.countTotal > 0 &&
            this.count === this.countTotal
        ) {
            this.applyEffects('end', {});
            this.count = 0;
            return;
        }

        if (phase === 'onhit' && this.countTotal > 0) {
            this.count++;
        }
    }
}
