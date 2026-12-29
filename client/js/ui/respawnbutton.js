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

import { REVIVE_DELAY_MS } from '../constants.js';

const LABEL = 'RESPAWN';

// The death window's Respawn button: counts down, "RESPAWN (3)", until the
// server lets the player revive.
export default class RespawnButton {
    constructor(jqButton) {
        this.jqButton = jqButton;
        this.readyAt = 0;
        this.timer = null;
    }

    // `diedAt`: when the player died (performance.now()).
    start(diedAt) {
        this.readyAt = diedAt + REVIVE_DELAY_MS;
        clearInterval(this.timer);
        this.timer = setInterval(() => this.update(), 100);
        this.update();
    }

    isReady() {
        return performance.now() >= this.readyAt;
    }

    update() {
        const ready = this.isReady();
        if (ready) clearInterval(this.timer);
        const seconds = Math.ceil((this.readyAt - performance.now()) / 1000);
        this.jqButton
            .toggleClass('disabled', !ready)
            .text(ready ? LABEL : LABEL + ' (' + seconds + ')');
    }
}
