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

// Mixin extracted from chathandler.js: the chat-command dispatchers (processSenders/
// processRecievers, the big "/command" switch/pattern-match blocks) plus the small
// handleXxx() helpers only ever called from within processSenders. Applied onto
// ChatHandler.prototype via installChatHandlerCommands(...) call in chathandler.js; not a
// standalone class.

import { game } from '../context.js';
import lang from '../data/langdata.js';
import log from '../log.js';

export function installChatHandlerCommands(proto) {
    proto.handleAddSpawn = function (data) {
        log.info('sendAddSpawn');
        const m = game.getMouseGridPosition();
        if (data.length === 2)
            game.client.sendAddSpawn(parseInt(data[1]), m.x, m.y);
    };

    proto.handleSaveSpawns = function (data) {
        game.client.sendSaveSpawns();
    };

    proto.handleIdEntity = function (data) {
        const m = game.getMouseGridPosition();
        const entity = game.getEntityAt(m.x, m.y);
        if (entity) {
            // addToChatLog() shows plain text (no escaping needed)
            this.addToChatLog(
                'entity name: ' +
                    entity.name +
                    ', id: ' +
                    entity.id +
                    ', kind: ' +
                    entity.kind +
                    ', pos: (' +
                    m.x +
                    ',' +
                    m.y +
                    ')'
            );
        }
    };

    proto.handleWarp = function (data) {
        // FIX: was `this.teleportTo(p.warpX, p.warpY)` - teleportTo doesn't
        // exist anywhere, and p.warpX/p.warpY are never assigned anywhere
        // either (verified across gameserver/shared/client), so this command
        // was entirely dead - the guard was always false, and even if it
        // weren't, the call itself would throw. The warp button (mainui.js's
        // app.toggleWarp) already does the real thing this command is meant
        // to trigger: `game.teleportMaps(0)` sends the player to map 0's
        // default spawn (x/y default to -1 inside teleportMaps, resolved
        // server-side). Reuse that same, already-working path instead of
        // inventing new warp-coordinate plumbing.
        if (!(game && game.ready)) return;
        // "/warp [map]" -- admins only (the server checks; others get "You do not have permission to
        // use that command."). The map is a name from maps/maplist.json with or without its folder
        // ("map2_0_0" or "map2/map2_0_0"), a map index, or a split map such as "map2" (its warp point);
        // no map means map 0. WARP_PORTAL (-2) marks the request as the warp command.
        //
        // "/warp <map> <gx> <gy>" lands on that tile: for a map named exactly (or by index), gx/gy are
        // that map's own tiles ("/warp map2_0_0 100 100"); for a split map named as a whole ("/warp map2
        // 300 300") they are full-map tiles, and the part holding that tile is picked from maplist.json's
        // areas. The server refuses a tile outside the map or one that is solid.
        const WARP_PORTAL = -2;
        const want = data && data[0] ? String(data[0]).trim() : '';
        if (!want) {
            game.teleportMaps(0, -1, -1, WARP_PORTAL);
            return;
        }
        let gx = -1,
            gy = -1;
        if (data[1] !== undefined || data[2] !== undefined) {
            if (!/^[0-9]+$/.test(data[1] || '') || !/^[0-9]+$/.test(data[2] || '')) {
                this.addNotification('Usage: /warp map [gx gy], e.g. /warp map2 300 300 or /warp map2_0_0 100 100');
                return;
            }
            gx = parseInt(data[1], 10);
            gy = parseInt(data[2], 10);
        }
        const names = game.mapList.maps; // { map index: file name } (game.js flattenMapList)
        const ids = Object.keys(names)
            .map(Number)
            .sort(function (a, b) {
                return a - b;
            });
        const indexOf = function (name) {
            const id = ids.find(function (i) {
                return names[i] === name;
            });
            return id === undefined ? -1 : id;
        };
        const areas = game.mapList.areas || {};
        const base = function (n) {
            return n.substring(n.lastIndexOf('/') + 1);
        };
        // a map named exactly (or by index): coordinates are its own
        let index = -1;
        if (/^[0-9]+$/.test(want)) index = parseInt(want, 10);
        else {
            const id = ids.find(function (i) {
                return names[i] === want || base(names[i]) === want;
            });
            if (id !== undefined) index = id;
        }
        if (index < 0) {
            // a split map named as a whole: its warp point, or the part holding the full-map tile gx, gy
            const parts = ids
                .map(function (i) {
                    return names[i];
                })
                .filter(function (n) {
                    return n.indexOf(want + '/') === 0 || base(n).indexOf(want + '_') === 0;
                });
            if (gx >= 0 && parts.length) {
                const part = parts.find(function (n) {
                    const a = areas[n];
                    return a && gx >= a[0] && gy >= a[1] && gx < a[0] + a[2] && gy < a[1] + a[3];
                });
                if (!part) {
                    this.addNotification('No part of ' + want + ' holds tile ' + gx + ',' + gy);
                    return;
                }
                index = indexOf(part);
                gx -= areas[part][0];
                gy -= areas[part][1];
            } else {
                const warp = game.mapList.warps.find(function (n) {
                    return n.indexOf(want + '/') === 0 || base(n).indexOf(want + '_') === 0;
                });
                if (warp) index = indexOf(warp);
            }
        }
        if (index < 0 || !names[index]) {
            this.addNotification('Unknown map: ' + want);
            return;
        }
        // gx, gy (tiles of the target map) ride in the teleport request's x/y; -1 means its start area
        game.teleportMaps(index, gx, gy, WARP_PORTAL);
    };

    proto.handlePartyInvite = function (data) {
        game.client.sendPartyInvite(data[0], 0);
    };

    proto.handlePartyLeader = function (data) {
        game.client.sendPartyLeader(data[0]);
    };

    proto.handlePartyLeave = function (data) {
        game.client.sendPartyLeave();
    };

    proto.handlePartyKick = function (data) {
        game.client.sendPartyKick(data[0]);
    };

    // /debug on|off shows or hides the FPS / coordinate readout (no argument
    // toggles it). Client-side only, and it lasts until the page reloads.
    proto.handleDebug = function (data) {
        const arg = (data[0] || '').toLowerCase();
        const r = game.renderer;
        let on;
        if (arg === 'on') on = true;
        else if (arg === 'off') on = false;
        else if (arg === '') on = !r.isDebugInfoVisible;
        else {
            this.addNotification('Usage: /debug on|off');
            return;
        }
        r.isDebugInfoVisible = on;
        this.addNotification('Debug info ' + (on ? 'on' : 'off') + '.');
    };

    proto.handleAutoPotion = function (data) {
        game.useAutoPotion = parseInt(data[0]);
    };

    proto.handleGuildCommand = function (message) {
        const sh = game.socialHandler;
        if (/^guild:/i.test(message)) {
            const text = message.substring(6).trim();
            if (!text) return;
            if (sh.hasGuild()) game.client.talkToGuild(text);
            else this.addNotification('You are not in a guild.');
            return;
        }
        const rest = message.replace(/^\/guild\s*/i, '');
        const sp = rest.indexOf(' ');
        const sub = (sp < 0 ? rest : rest.substring(0, sp)).toLowerCase();
        const arg = sp < 0 ? '' : rest.substring(sp + 1).trim();
        switch (sub) {
            case 'create':
                if (arg) game.client.sendNewGuild(arg);
                else this.addNotification('Usage: /guild create <name>');
                return;
            case 'invite':
                if (arg) game.client.sendGuildInvite(arg.split(' ')[0]);
                else this.addNotification('Usage: /guild invite <player>');
                return;
            case 'kick':
                if (arg) game.client.sendGuildKick(arg.split(' ')[0]);
                else this.addNotification('Usage: /guild kick <player>');
                return;
            case 'leader':
                if (arg) game.client.sendGuildLeader(arg.split(' ')[0]);
                else this.addNotification('Usage: /guild leader <player>');
                return;
            case 'leave':
                game.client.sendLeaveGuild();
                return;
            case 'accept':
            case 'decline': {
                const answer = sub === 'decline' ? 'no' : arg.toLowerCase();
                if (answer !== 'yes' && answer !== 'no') {
                    this.addNotification('Usage: /guild accept yes|no');
                    return;
                }
                const inv = sh.pendingGuildInvite();
                if (!inv) {
                    this.addNotification(
                        'You have no guild invite, or it has expired.'
                    );
                    return;
                }
                game.client.sendGuildInviteReply(inv.guildId, answer === 'yes');
                sh.guildInvite = null;
                sh.jqSocialConfirm.hide();
                return;
            }
            default:
                this.addNotification(
                    lang.data['GUILD_USAGE'] ||
                        'Guild: /guild create|invite|accept|kick|leader|leave, /g <message>'
                );
        }
    };

    proto.processSenders = function (entityId, message) {
        const data = message.split(' ', 5);
        if (!data) data[0] = message;

        switch (data.shift()) {
            case '/as':
                this.handleAddSpawn(data);
                return true;
            case '/savespawns':
                this.handleSaveSpawns(data);
                return true;
            case '/id':
                this.handleIdEntity(data);
                return true;
            case '/warp':
                this.handleWarp(data);
                return true;
            case '/party':
            case '/invite':
                this.handlePartyInvite(data);
                return true;
            case '/leader':
                this.handlePartyLeader(data);
                return true;
            case '/leave':
                this.handlePartyLeave(data);
                return true;
            case '/kick':
                this.handlePartyKick(data);
                return true;
            case '/autopotion':
                this.handleAutoPotion(data);
                return true;
            case '/debug':
                this.handleDebug(data);
                return true;
        }
        // Guilds (gameserver/js/packets/guildhandler.js):
        //   /guild create <name>      found a guild (names may have spaces)
        //   /guild invite <player>    leader only
        //   /guild accept yes|no      answer an invite (also /guild decline)
        //   /guild kick <player>      leader only
        //   /guild leader <player>    leader only: hand over leadership
        //   /guild leave
        //   /g <message>, guild: <message>   guild chat
        // The server checks every rule and answers with a notification.
        if (/^\/guild(\s|$)/i.test(message) || /^guild:/i.test(message)) {
            this.handleGuildCommand(message);
            return true;
        }
        const pattern = message.substring(0, 3),
            self = this,
            commandPatterns = {
                '/g ': function (message) {
                    if (game.socialHandler.hasGuild()) {
                        game.client.talkToGuild(message);
                    } else {
                        self.addNotification('You are not in a guild.');
                    }
                    return true;
                },
                '/w ': function (message) {
                    let name = game.player.name,
                        rights = game.player.rights;

                    //'hacking' this will cause no issues
                    //as they grant no advantages
                    switch (rights) {
                        case 2:
                            name = '[Admin]' + name;
                            break;

                        case 1:
                            name = '[Moderator]' + name;
                            break;
                        //no default needed.
                    }

                    game.client.sendChat('/s ' + name + ': ' + message);
                    return true;
                },
                '// ': function (message) {
                    game.client.sendChat(
                        '// ' + game.player.name + ': ' + message
                    );
                    return true;
                },
                // FIX: removed dead commented-out /re, /to, /te command handlers (unreachable, unused)
                '///': function (message) {
                    game.client.sendChat(
                        '/// ' + game.player.name + ': ' + message
                    );
                    return true;
                }
            };
        if (pattern in commandPatterns) {
            if (typeof commandPatterns[pattern] === 'function') {
                return commandPatterns[pattern](message.substring(3));
            }
        }
        return false;
    };

    proto.processRecievers = function (entityId, message) {
        if (message.indexOf('/') !== 0) return false;

        //var regexp = /^\/guild\ (invite|create|accept)\s+([^\s]*)|(guild:)\s*(.*)$|^\/guild\ (leave)$/i;
        //var args = message.match(regexp);
        //if (args) return false;

        const data = message.split(' ', 5);
        if (!data) data[0] = message;

        switch (data[0]) {
            case '/rn':
                this.addRatingNotification(message.substr(4));
                return true;
        }

        const pattern = message.substring(0, 3),
            self = this,
            commandPatterns = {
                // World chat
                '/1 ': function (entityId, message) {
                    // plain text: addToChatLog() never parses HTML
                    self.addToChatLog(message);
                    return true;
                },
                '// ': function (entityId, message) {
                    // plain text: addToChatLog() never parses HTML
                    self.addToChatLog(message, '#00BFFF');
                    return true;
                },
                '///': function (entityId, message) {
                    let i = 0;
                    const splitMsg = message.split(' ');
                    let msg = '';
                    for (i = 0; i < splitMsg.length; i++) {
                        if (i !== 3) {
                            msg += splitMsg[i] + ' ';
                        }
                    }
                    // plain text: addToChatLog() never parses HTML
                    self.addToChatLog(msg, '#FFA500');
                    return true;
                }
            };
        if (pattern in commandPatterns) {
            if (typeof commandPatterns[pattern] === 'function') {
                return commandPatterns[pattern](entityId, message.substring(3));
            }
        }
        return false;
    };
}
