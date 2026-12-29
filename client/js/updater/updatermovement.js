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

// One movement step of a character or player, on a path or on the keys, and the four functions that
// run them each tick (updateCharacterPathMovement() and so on). Updater installs these on itself.
// The step functions use `self` (the Updater) rather than `this`: Transition keeps them as its
// updateFunction and calls them as its own method, so `this` would be the Transition.

import { game } from '../context.js';
import Types from '../../shared/js/gametypes.js';
import log from '../log.js';

export function installUpdaterMovement(self) {
    self.checkStopDanger = (c) => {
        const o = c.orientation;
        let res = false;

        if (c.ex === -1 && c.ey === -1) {
            return false;
        }
        if (c.x === c.ex && c.y === c.ey) {
            log.info('checkStopDanger - coordinates equal');
            res = true;
        }

        const x = c.x,
            y = c.y;

        if (o === Types.Orientations.LEFT && c.x < c.ex) {
            return true;
        } else if (o === Types.Orientations.RIGHT && c.x > c.ex) {
            return true;
        } else if (o === Types.Orientations.UP && c.y < c.ey) {
            return true;
        } else if (o === Types.Orientations.DOWN && c.y > c.ey) {
            return true;
        }
        if (res) {
            c.setPosition(c.ex, c.ey);
            log.info('WARN - PLAYER ' + c.id + ' not stopping.');
            log.info('x :' + x + ',y :' + y);
            log.info('ex:' + c.ex + ',ey:' + c.ey);
        }
        return res;
    };

    self.charPath = (c, x, y) => {
        if (c.hasChangedItsPath()) {
            return true;
        }
        if (
            self.game.currentMap &&
            self.game.currentMap.isColliding(x, y)
        ) {
            return true;
        }
        c.setPosition(x, y);
        return c.nextStep();
    };

    self.charPathXF = (c, m) => {
        const x = c.x + m,
            y = c.y;
        return self.charPath(c, x, y);
    };

    self.charPathYF = (c, m) => {
        const x = c.x,
            y = c.y + m;
        return self.charPath(c, x, y);
    };

    self.charKey = (c, x, y) => {
        if (self.checkStopDanger(c)) {
            c.forceStop();
            return true;
        }
        const res = self.game.moveCharacter(c, x, y);
        if (res) {
            c.setPosition(x, y);
        } else {
            c.forceStop();
        }
        return false;
    };

    self.charKeyXF = (c, m) => {
        const x = c.x + m;
        const y = c.y;
        return self.charKey(c, x, y);
    };

    self.charKeyYF = (c, m) => {
        const x = c.x;
        const y = c.y + m;
        return self.charKey(c, x, y);
    };

    self.playerKey = (c, x, y) => {
        const res = self.game.moveCharacter(c, x, y);
        if (res) {
            c.setPosition(x, y);
        } else {
            c.keyMove = true;
            c.forceStop();
        }
        // a door on the way fires as the player reaches its tile, not only when they stop. Also when the
        // move was refused: moveCharacter() snaps the player onto the tile centre when a key release or a
        // turn ends the step there, and that tile can be a door.
        if (self.game.checkTeleportOnStep) self.game.checkTeleportOnStep();
        return !res;
    };

    self.playerKeyXF = (c, m) => {
        const x = c.x + m;
        const y = c.y;
        return self.playerKey(c, x, y);
    };

    self.playerKeyYF = (c, m) => {
        const x = c.x;
        const y = c.y + m;
        return self.playerKey(c, x, y);
    };

    self.playerPath = (c, x, y) => {
        c.setPosition(x, y);
        const res = c.nextStep();
        // a door on the path fires as the player reaches its tile, not only at the end of the path
        if (self.game.checkTeleportOnStep) self.game.checkTeleportOnStep();
        return res;
    };

    self.playerPathXF = (c, m) => {
        const x = c.x + m;
        const y = c.y;
        return self.playerPath(c, x, y);
    };

    self.playerPathYF = (c, m) => {
        const x = c.x;
        const y = c.y + m;
        return self.playerPath(c, x, y);
    };

    self.stopTransition = (c) => {};

    self.updateCharacterPathMovement = function (c) {
        const self = this;

        const delay = c.moveDelay;
        const o = c.orientation;

        if (c.freeze || c.isStunned || c.isDying || c.isDead) {
            return;
        }

        const canMove = c.movement.inProgress === false && c.isMovingPath();
        if (canMove) {
            if (o === Types.Orientations.LEFT) {
                c.movement.start(self.charPathXF, self.stopTransition, -1, delay);
            } else if (o === Types.Orientations.RIGHT) {
                c.movement.start(self.charPathXF, self.stopTransition, 1, delay);
            } else if (o === Types.Orientations.UP) {
                c.movement.start(self.charPathYF, self.stopTransition, -1, delay);
            } else if (o === Types.Orientations.DOWN) {
                c.movement.start(self.charPathYF, self.stopTransition, 1, delay);
            }
        }
    };

    self.updateCharacterKeyMovement = function (c) {
        if (c.freeze || c.isStunned || c.isMovingPath() || c.isDying || c.isDead) {
            return;
        }

        const self = this;
        const delay = c.moveDelay;
        const o = c.orientation;

        const canMove = c.movement.inProgress === false && c.keyMove && o > 0;
        if (canMove) {
            if (o === Types.Orientations.LEFT) {
                c.movement.start(self.charKeyXF, null, -1, delay);
            } else if (o === Types.Orientations.RIGHT) {
                c.movement.start(self.charKeyXF, null, 1, delay);
            } else if (o === Types.Orientations.UP) {
                c.movement.start(self.charKeyYF, null, -1, delay);
            } else if (o === Types.Orientations.DOWN) {
                c.movement.start(self.charKeyYF, null, 1, delay);
            }
        }
    };

    self.updatePlayerPathMovement = function (c) {
        if (
            c.isDying ||
            c.isDead ||
            c.freeze ||
            c.isStunned ||
            c.keyMove ||
            !c.isMovingPath()
        ) {
            return;
        }

        // Constant G_MOVE_DELAY wait after the path packet was sent (set in
        // gamecallbacks.js's onRequestPath handler), so the walk starts about
        // when the server starts it.
        if (Date.now() < (c.moveStartAt || 0)) return;

        const self = this;
        const delay = c.moveDelay;
        const o = c.orientation;

        const canMove = c.movement.inProgress === false;
        if (canMove) {
            c.updateMovement();
            if (o === Types.Orientations.LEFT) {
                c.movement.start(self.playerPathXF, null, -1, delay);
            } else if (o === Types.Orientations.RIGHT) {
                c.movement.start(self.playerPathXF, null, 1, delay);
            } else if (o === Types.Orientations.UP) {
                c.movement.start(self.playerPathYF, null, -1, delay);
            } else if (o === Types.Orientations.DOWN) {
                c.movement.start(self.playerPathYF, null, 1, delay);
            }
        }
    };

    self.updatePlayerKeyMovement = function (c) {
        if (!game.player) return;

        if (
            c.isDying ||
            c.isDead ||
            c.freeze ||
            c.isStunned ||
            c.isMovingPath()
        ) {
            return;
        }

        // Constant G_MOVE_DELAY wait after the start packet was sent (set in
        // playerlocalmovement.js's startKeyMovement()), so the walk starts
        // about when the server starts it.
        if (Date.now() < (c.moveStartAt || 0)) return;

        const self = this;
        const delay = c.moveDelay;
        const o = c.orientation;

        // STRICT alignment requirement for key movement
        const canMove = !c.movement.inProgress && c.keyMove && o > 0;

        if (canMove) {
            if (o === Types.Orientations.LEFT) {
                c.movement.start(self.playerKeyXF, null, -1, delay);
            } else if (o === Types.Orientations.RIGHT) {
                c.movement.start(self.playerKeyXF, null, 1, delay);
            } else if (o === Types.Orientations.UP) {
                c.movement.start(self.playerKeyYF, null, -1, delay);
            } else if (o === Types.Orientations.DOWN) {
                c.movement.start(self.playerKeyYF, null, 1, delay);
            }
        }
    };
}
