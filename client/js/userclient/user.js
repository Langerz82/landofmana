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

// sha1.js is imported for its global, jsSHA. CryptoJS is a global from a classic <script>
// (javascripts/crypto/crypto-js.min.js).
import '../lib/sha1.js';
import Player from '../entity/player/player.js';
import { installLocalPlayerOverrides } from '../entity/player/playerlocalmovement.js';
import { app, game } from '../context.js';
import log from '../log.js';

/* global CryptoJS */

export function PlayerSummary(index, db_player) {
    this.index = index;
    this.name = db_player.name;
    this.exp = db_player.exp || 0;
    this.colors = db_player.colors || [0, 0];
    this.sprites = db_player.sprites || [0, 0];
    return this;
}

PlayerSummary.prototype.toArray = function () {
    return [
        this.index,
        this.name,
        this.exp,
        this.colors[0],
        this.colors[1],
        this.sprites[0],
        this.sprites[1]
    ];
};

PlayerSummary.prototype.toString = function () {
    return this.toArray().join(',');
};

export default class User {
    constructor(userclient, username, password) {
        this.client = userclient;
        this.username = username.toLowerCase();
        this.password = password;

        this.playerSum = [];

        const hashObj = new jsSHA(
            this.username + this.password,
            'ASCII'
        ).getHash('SHA-1', 'HEX');
        this.regHash = hashObj;
        const hash = CryptoJS.AES.encrypt(
            JSON.stringify(hashObj),
            app.hashChallenge
        ).toString();
        log.info('User init: hash=' + hash);
        log.info('User init: hashChallenge=' + app.hashChallenge);
        this.hash = this.hash || btoa(hash);
    }

    // The password hashed with another (old) username, wrapped like `hash`
    // -- for an account renamed by the server's name cleanup, whose stored
    // password was hashed with its old name (userclientcallbacks.js
    // 'legacyname'). null if the password isn't known here (a saved login).
    legacyHash(oldName) {
        if (!this.password) return null;
        const sha = new jsSHA(
            String(oldName).toLowerCase() + this.password,
            'ASCII'
        ).getHash('SHA-1', 'HEX');
        return btoa(
            CryptoJS.AES.encrypt(JSON.stringify(sha), app.hashChallenge).toString()
        );
    }

    setPlayerSummary(data) {
        const count = parseInt(data.shift());
        for (let i = 0; i < count; ++i) {
            const j = 7 * i;

            const ps = new PlayerSummary(parseInt(data[j]), {
                name: data[j + 1],
                exp: parseInt(data[j + 2]),
                colors: [data[j + 3], data[j + 4]],
                sprites: [data[j + 5], data[j + 6]]
            });
            this.playerSum.push(ps);
        }
    }

    createPlayer(ps) {
        this.playerSum[ps.index] = ps;
        const player = new Player(0, 1, 0, 0, ps.name);
        player.user = this;
        player.keyMove = false;

        player.items.setItems(game.equipmentHandler, game.inventory);

        installLocalPlayerOverrides(player);

        game.addPlayerCallbacks(player);

        return player;
    }
}
