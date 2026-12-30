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

// What one pixel of a step does in the web client, for our own player (playerPath(), playerKey()) and
// for everyone else (charPath(), charKey()). When a step starts, and which way, is the same code as on
// the gameserver: shared/js/updatermovement.js.
import '../serverflag.js';
import UpdaterMovement from '../../shared/js/updatermovement.js';
import Types from '../../shared/js/gametypes.js';
import log from '../log.js';

export default class ClientUpdaterMovement extends UpdaterMovement {
    constructor() {
        super();
        this.charKeyXF = (c, m) => this.charKey(c, c.x + m, c.y);
        this.charKeyYF = (c, m) => this.charKey(c, c.x, c.y + m);
    }

    checkStopDanger(c) {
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
    }

    charPath(c, x, y) {
        if (c.hasChangedItsPath()) {
            return true;
        }
        if (
            this.game.currentMap &&
            this.game.currentMap.isColliding(x, y)
        ) {
            return true;
        }
        c.setPosition(x, y);
        return c.nextStep();
    }

    charKey(c, x, y) {
        if (this.checkStopDanger(c)) {
            c.forceStop();
            return true;
        }
        const res = this.game.moveCharacter(c, x, y);
        if (res) {
            c.setPosition(x, y);
        } else {
            c.forceStop();
        }
        return false;
    }

    playerKey(c, x, y) {
        const res = this.game.moveCharacter(c, x, y);
        if (res) {
            c.setPosition(x, y);
        } else {
            c.keyMove = true;
            c.forceStop();
        }
        // a door on the way fires as the player reaches its tile, not only when they stop. Also when the
        // move was refused: moveCharacter() snaps the player onto the tile centre when a key release or a
        // turn ends the step there, and that tile can be a door.
        if (this.game.checkTeleportOnStep) this.game.checkTeleportOnStep();
        return !res;
    }

    playerPath(c, x, y) {
        c.setPosition(x, y);
        const res = c.nextStep();
        // a door on the path fires as the player reaches its tile, not only at the end of the path
        if (this.game.checkTeleportOnStep) this.game.checkTeleportOnStep();
        return res;
    }

    // Another player walking on the keys. (On the gameserver every player is updated by
    // updatePlayerKeyMovement().)
    updateCharacterKeyMovement(c) {
        if (!this.canStep(c) || c.movement.inProgress || c.isMovingPath()) return;
        if (!c.keyMove) return;

        this.startStep(c, c.orientation, this.charKeyXF, this.charKeyYF);
    }
}
