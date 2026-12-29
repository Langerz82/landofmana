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

// A stretch of time, `duration` ms from startTime (now, if not given). For a
// cooldown or anything else done at most once in that time, use tryUse(). To
// only look, use isOver().
export default class Timer {
    constructor(duration, startTime) {
        this.restart(startTime);

        this.duration = duration;
    }

    restart(startTime) {
        this.lastTime = startTime || Date.now();
    }

    isOver(time) {
        return (time || Date.now()) - this.lastTime > this.duration;
    }

    // Whether it's over, and if so starts it again.
    tryUse(time) {
        time = time || Date.now();
        if (!this.isOver(time)) return false;
        this.lastTime = time;
        return true;
    }

    getRatio(time) {
        return Math.min((time - this.lastTime) / this.duration, 1.0);
    }
}
