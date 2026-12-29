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

import Utils from '../utils.js';

export default class HoveringInfo {
    constructor(id, value, x, y, duration, type) {
        this.id = id;
        this.value = value;
        this.duration = duration;
        this.x = x;
        this.y = y;
        this.opacity = 1.0;
        this.lastTime = 0;
        this.speed = damageInfoData[type].speed;
        this.interval = damageInfoData[type].interval || 0;
        this.fillColor = damageInfoData[type].fill;
        this.strokeColor = damageInfoData[type].stroke;
        this.fontSize = damageInfoData[type].fontSize;
        this.angle = (Utils.randomRangeInt(20, 160) / 180) * Math.PI;
        this.infoData = damageInfoData[type];
        this.effect = damageInfoData[type].effect || 0;
    }

    isTimeToAnimate(time) {
        return time - this.lastTime > this.speed;
    }

    isTimeToShow(time) {
        return time - this.showTime > this.interval;
    }

    isTimeToDestroy(time) {
        return time - this.showTime > this.interval + this.duration;
    }

    update(time) {
        if (this.isTimeToAnimate(time)) {
            // The real time since the last tick, which the ~16ms game loop makes longer than
            // `speed`. 0 on the first tick, when lastTime isn't a time yet.
            const delta = this.lastTime ? time - this.lastTime : 0;
            this.lastTime = time;
            this.tick(time, delta);
        }
    }

    tick(time, delta) {
        if (this.effect === 0) {
            this.y -= 1;
        } else if (this.effect === 1) {
            var speed = this.speed / 100;
            this.y -= speed * Math.sin(this.angle);
            this.x -= speed * Math.cos(this.angle);
        }

        // By the time that really passed, so the text is gone exactly when `duration` is over.
        this.opacity -= delta / this.duration;

        if (this.isTimeToDestroy(time)) {
            this.destroy();
        }
    }

    onDestroy(callback) {
        this.destroy_callback = callback;
    }

    destroy() {
        if (this.destroy_callback) {
            this.destroy_callback(this.id);
        }
    }
}

// DEFINE(this stays module-scope; HoveringInfo constructor references it at call time, after module init completes, so hoisting order is safe)
const damageInfoData = {
    levelUp: {
        fill: 0x00ffff,
        stroke: 0x000000,
        fontSize: 10,
        speed: 100,
        effect: 0
    },
    minorLevelUp: {
        fill: 0x00ffff,
        stroke: 0x000000,
        fontSize: 8,
        speed: 100,
        effect: 0
    },
    received: {
        fill: 0xff4040,
        stroke: 0x000000,
        fontSize: 6,
        speed: 25,
        effect: 1
    },
    inflicted: {
        fill: 0xff4040,
        stroke: 0x000000,
        fontSize: 6,
        speed: 25,
        effect: 1
    },
    healed: {
        fill: 0x60ff60,
        stroke: 0x000000,
        fontSize: 6,
        speed: 25,
        effect: 1
    },
    health: {
        fill: 0xffffff,
        stroke: 0x000000,
        fontSize: 6,
        speed: 25,
        effect: 1
    },
    crit: {
        fill: 0xffff00,
        stroke: 0x000000,
        fontSize: 6,
        speed: 25,
        effect: 1
    },
    experience: {
        fill: 0x00ffff,
        stroke: 0x000000,
        fontSize: 6,
        speed: 50,
        effect: 0
    }
};
