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

// The game loop: one fixed STEP_MS step drives everything the world does on
// a schedule -- one-shot timers (scheduler.js), movement, mob AI, regen,
// autosave, flushing packets to the clients -- in the order the jobs were
// added, so what runs before what in a step is always the same.
//
// Each job runs every `periodMs`, rounded to whole steps. Steps are counted,
// not timed: if the process stalls (GC, a slow step), the missed steps run
// back to back on the next wake, up to MAX_CATCHUP_STEPS; beyond that they
// are skipped so the loop catches up instead of falling further behind.
//
// Precise one-off delays tied to a single event (a held move or attack
// landing on its exact millisecond, shutdown watchdogs that must fire even if
// the loop is stuck) stay plain setTimeout() calls.

export const STEP_MS = 16;
const MAX_CATCHUP_STEPS = 60; // about one second

export default class GameLoop {
    constructor() {
        this.jobs = [];
        this.stepCount = 0;
        this.skippedSteps = 0;
        this.timer = null;
    }

    // Runs fn(now) every `periodMs` (at least once per step). Jobs run in the
    // order they were added; one that throws is logged and the rest still run.
    every(periodMs, name, fn) {
        const steps = Math.max(1, Math.round(periodMs / STEP_MS));
        this.jobs.push({ name, fn, steps, countdown: steps });
    }

    start() {
        if (this.timer) return;
        this.last = Date.now();
        this.carry = 0;
        this._wake();
    }

    stop() {
        clearTimeout(this.timer);
        this.timer = null;
    }

    _wake() {
        const now = Date.now();
        this.carry += now - this.last;
        this.last = now;

        let steps = Math.floor(this.carry / STEP_MS);
        this.carry -= steps * STEP_MS;
        if (steps > MAX_CATCHUP_STEPS) {
            this.skippedSteps += steps - MAX_CATCHUP_STEPS;
            console.warn(
                'GameLoop: fell ' + steps * STEP_MS + 'ms behind -- skipping ' +
                    (steps - MAX_CATCHUP_STEPS) + ' steps.'
            );
            steps = MAX_CATCHUP_STEPS;
        }
        for (let i = 0; i < steps; i++) this._step(now);

        this.timer = setTimeout(() => this._wake(), STEP_MS - this.carry);
    }

    _step(now) {
        this.stepCount++;
        for (const job of this.jobs) {
            if (--job.countdown > 0) continue;
            job.countdown = job.steps;
            try {
                job.fn(now);
            } catch (err) {
                console.error('GameLoop: ' + job.name + ' threw: ' + ((err && err.stack) || err));
            }
        }
    }
}
