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

import Messages from '../net/message.js';
import Utils from '../core/utils.js';
import { Types } from '../core/common.js';
import { logChat } from '../core/chatlog.js';
import { censor } from '../../shared/server/profanity.js';

// CW_GUILD: [action, text|null, number|null] -- see the comment on CW_GUILD
// in shared/js/gametypes.js. Same constructor(packetHandler) convention as
// partyhandler.js; the rules themselves live in world/guildmanager.js.
class GuildHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.player = this.ph.player;
        this.world = this.ph.world;
    }

    get guilds() {
        return this.world.guilds;
    }

    handleGuild(msg) {
        const action = msg[0];
        const text = typeof msg[1] === 'string' ? msg[1] : '';
        const num = msg[2];
        const g = this.guilds;
        if (!g) return;
        switch (action) {
            case 1:
                g.create(this.player, text);
                break;
            case 2:
                g.invite(this.player, text);
                break;
            case 3:
                g.reply(this.player, num === 1);
                break;
            case 4:
                g.leave(this.player);
                break;
            case 5:
                g.kick(this.player, text);
                break;
            case 6:
                g.setLeader(this.player, text);
                break;
            case 7:
                this.handleChat(text);
                break;
        }
    }

    // Same flood/mute rules as world chat (worldactionhandler.js handleChat).
    handleChat(text) {
        const p = this.player;
        if (!p.chatCooldown.isOver()) {
            this.ph.send([Types.Messages.WC_NOTIFY, 'CHAT', 'CHATFLOOD']);
            return;
        }
        if (p.chatBanEndTime && Date.now() < p.chatBanEndTime) {
            this.ph.send([Types.Messages.WC_NOTIFY, 'CHAT', 'CHATMUTED']);
            return;
        }
        const msg = Utils.cleanText(text).substr(0, 256);
        if (!msg) return;
        this.guilds.chat(p, censor(msg));
        logChat(p, 'guild', msg);
    }
}

export default GuildHandler;
