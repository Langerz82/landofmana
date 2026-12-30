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

// Starts the next step of a character that is walking, on a path or on the keys:
// each update function runs once per tick, and starts a Transition when none is
// in progress. The base of the Updater on the gameserver (js/map/updater.js) and
// in the web client (js/updater/updater.js), which each have what one pixel of a
// step does: charPath(), playerPath() and playerKey() (c, x, y), which return true
// to end it.
import Types from './gametypes.js';
import { IS_SERVER } from './serverflag.js';

export default class UpdaterMovement {
    constructor() {
        // Arrow functions, as Transition keeps them and calls them as its own.
        this.charPathXF = (c, m) => this.charPath(c, c.x + m, c.y);
        this.charPathYF = (c, m) => this.charPath(c, c.x, c.y + m);

        this.playerPathXF = (c, m) => {
            if (IS_SERVER) this.checkWho(c, c.x + m);
            return this.playerPath(c, c.x + m, c.y);
        };
        this.playerPathYF = (c, m) => {
            if (IS_SERVER) this.checkWho(c, c.y + m);
            return this.playerPath(c, c.x, c.y + m);
        };

        this.playerKeyXF = (c, m) => {
            if (IS_SERVER) this.checkWho(c, c.x + m);
            return this.playerKey(c, c.x + m, c.y);
        };
        this.playerKeyYF = (c, m) => {
            if (IS_SERVER) this.checkWho(c, c.y + m);
            return this.playerKey(c, c.x, c.y + m);
        };
    }

    // (isDying and isStunned are only ever set in the client: the server's stunned
    // are frozen)
    canStep(c) {
        return !(c.isDying || c.isDead || c.freeze || c.isStunned);
    }

    // The client's own player waits a constant G_MOVE_DELAY after the move packet
    // was sent (moveStartAt: gamecallbacks.js's onRequestPath handler, and
    // playerlocalmovement.js's startKeyMovement()), so the walk starts about when
    // the server starts it.
    isWaitingToStart(c) {
        return !IS_SERVER && Date.now() < (c.moveStartAt || 0);
    }

    // `stepX` or `stepY`, whichever way orientation `o` goes.
    startStep(c, o, stepX, stepY) {
        const delay = c.moveDelay;
        if (o === Types.Orientations.LEFT) {
            c.movement.start(stepX, null, -1, delay);
        } else if (o === Types.Orientations.RIGHT) {
            c.movement.start(stepX, null, 1, delay);
        } else if (o === Types.Orientations.UP) {
            c.movement.start(stepY, null, -1, delay);
        } else if (o === Types.Orientations.DOWN) {
            c.movement.start(stepY, null, 1, delay);
        }
    }

    updateCharacterPathMovement(c) {
        if (!this.canStep(c) || c.movement.inProgress || !c.isMovingPath()) return;

        this.startStep(c, c.orientation, this.charPathXF, this.charPathYF);
    }

    updatePlayerPathMovement(c) {
        if (!this.canStep(c) || c.movement.inProgress || !c.isMovingPath()) return;
        if (!IS_SERVER && c.keyMove) return;
        if (this.isWaitingToStart(c)) return;

        const o = c.orientation;
        if (!IS_SERVER) c.updateMovement();
        this.startStep(c, o, this.playerPathXF, this.playerPathYF);
    }

    updatePlayerKeyMovement(c) {
        if (!this.canStep(c) || c.movement.inProgress || c.isMovingPath()) return;
        if (!c.keyMove || this.isWaitingToStart(c)) return;

        this.startStep(c, c.orientation, this.playerKeyXF, this.playerKeyYF);
    }
}
