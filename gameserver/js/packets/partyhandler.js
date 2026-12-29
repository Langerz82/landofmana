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
import Player from '../entity/player/player.js';

// How long an invite can be answered, as a guild's (world/guildmanager.js). The
// clients stop showing it before that.
export const PARTY_INVITE_MS = 60000;

class PartyHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.world = this.ph.world;
        this.party = this.world.party;
        this.player = this.ph.player;
    }

    getPlayer(name) {
        if (!name) return null;
        const normalized = name.toLowerCase().trim();
        const player = this.world.getPlayerByName(normalized);
        if (!player) {
            this.player.sendPlayer(
                new Messages.Notify('CHAT', 'NO_PLAYER_EXIST', [name])
            );
            return null;
        }
        return player;
    }

    handleParty(msg) {
        const partyType = msg.shift();
        switch (partyType) {
            case 1:
                this.handleInvite(msg);
                break;
            case 2:
                this.handleKick(msg);
                break;
            case 3:
                this.handleLeader(msg);
                break;
            case 4:
                this.handleLeave(msg);
                break;
        }
    }

    // Whether the player has an invite from `inviter` that is still good. It is
    // used up by this.
    takeInviteFrom(inviter) {
        const invite = this.player.pendingPartyInvite;
        if (!invite || invite.name !== inviter.name) return false;
        this.player.pendingPartyInvite = null;
        return Date.now() <= invite.expires;
    }

    handleInvite(msg) {
        const name = msg[0];
        const player2 = this.getPlayer(name);
        if (!player2) {
            return;
        }

        const status = msg[1];

        const party = this.player.party;

        if (this.player === player2) return;

        if (status === 0) {
            if (party && party.players.length >= 5) {
                this.player.sendPlayer(
                    new Messages.Notify('CHAT', 'PARTY_MAX_PLAYERS')
                );
                return;
            }
            if (
                (!party || party.leader === this.player.name) &&
                player2 instanceof Player
            ) {
                if (!this.ph.canInvite()) return;
                this.player.sendToPlayer(
                    player2,
                    new Messages.PartyInvite(this.player)
                );
                this.player.sendPlayer(
                    new Messages.Notify('CHAT', 'PARTY_PLAYER_INVITE_SENT', [
                        player2.name
                    ])
                );
                // One at a time: a newer one replaces it.
                player2.pendingPartyInvite = {
                    name: this.player.name,
                    expires: Date.now() + PARTY_INVITE_MS
                };
            }
        } else if (status === 1) {
            if (!this.takeInviteFrom(player2)) return;

            const inviterParty = player2.party;
            if (inviterParty && inviterParty === party) return; // already together
            // Only a party's leader can invite. The inviter may have joined
            // someone else's party since.
            if (inviterParty && inviterParty.leader !== player2.name) {
                this.player.sendPlayer(
                    new Messages.Notify('CHAT', 'PARTY_IS_LEADER', [inviterParty.leader])
                );
                return;
            }
            if (inviterParty && inviterParty.players.length >= 5) {
                this.player.sendPlayer(
                    new Messages.Notify('CHAT', 'PARTY_MAX_PLAYERS')
                );
                return;
            }
            if (party) {
                party.removeName(this.player.name);
                this.handleAbandoned(party);
            }
            if (inviterParty) {
                inviterParty.addName(this.player.name);
            } else if (this.world && this.party) {
                this.party.addParty(player2, this.player);
            } else {
                console.warn('no world or no world party.');
            }

            if (player2) {
                this.player.sendToPlayer(
                    player2,
                    new Messages.Notify('CHAT', 'PARTY_PLAYER_JOINED', [
                        this.player.name
                    ])
                );
                this.player.sendPlayer(
                    new Messages.Notify('CHAT', 'PARTY_PLAYER_ADDED', [
                        player2.name
                    ])
                );
            }
        } else if (status === 2) {
            // Only an answer to an invite: anyone could be sent rejections.
            if (!this.takeInviteFrom(player2)) return;
            this.player.sendPlayer(
                new Messages.Notify('CHAT', 'PARTY_YOU_REJECTED_INVITE', [
                    player2.name
                ])
            );
            this.player.sendToPlayer(
                player2,
                new Messages.Notify('CHAT', 'PARTY_THEY_REJECTED_INVITE', [
                    this.player.name
                ])
            );
        }
    }

    handleKick(msg) {
        const party = this.player.party;

        if (!party) {
            this.player.sendPlayer(
                new Messages.Notify('CHAT', 'PARTY_CANNOT_KICK')
            );
            return;
        }

        // By the party's own list: a member who is no longer in the game can be
        // kicked too.
        const wanted = String(msg[0]).toLowerCase().trim();
        const name = party.players.find((member) => member.toLowerCase() === wanted);
        const player2 = name ? this.world.getPlayerByName(name) : this.getPlayer(msg[0]);
        if (!name && !player2) return; // (told that there is no such player)
        if (this.player === player2) return;

        if (this.player.name === party.leader) {
            if (!name) {
                this.player.sendPlayer(
                    new Messages.Notify('CHAT', 'PARTY_CANNOT_KICK')
                );
                return;
            }

            party.removeName(name);
            if (player2 instanceof Player)
                this.player.sendToPlayer(
                    player2,
                    new Messages.Notify('CHAT', 'PARTY_PLAYER_KICKED')
                );
            this.handleAbandoned(party);
        } else {
            this.player.sendPlayer(
                new Messages.Notify('CHAT', 'PARTY_CANNOT_KICK')
            );
        }
    }

    handleLeader(msg) {
        const name = msg[0];
        const player2 = this.getPlayer(name);
        if (!player2) {
            return;
        }

        if (this.player === player2) return;

        const party = this.player.party;
        if (!party) {
            this.player.sendPlayer(
                new Messages.Notify('CHAT', 'PARTY_NOT_LEADER')
            );
            return;
        }

        if (this.player.name === party.leader) {
            if (!party.containsName(player2.name)) return;
            party.setLeader(player2.name);

            this.player.sendToPlayer(
                player2,
                new Messages.Notify('CHAT', 'PARTY_YOU_LEADER')
            );
            this.player.sendPlayer(
                new Messages.Notify('CHAT', 'PARTY_PLAYER_LEADER', [
                    party.leader
                ])
            );
        } else {
            this.player.sendPlayer(
                new Messages.Notify('CHAT', 'PARTY_IS_LEADER', [party.leader])
            );
        }
        party.sendMembersName();
    }

    handleLeave(msg) {
        const party = this.player.party;

        if (!party) {
            this.player.sendPlayer(new Messages.Notify('CHAT', 'PARTY_NOT_IN'));
            return;
        }
        const leaderName = party.leader;

        party.removeName(this.player.name);
        party.sendPlayers(
            new Messages.Notify('CHAT', 'PARTY_PLAYER_LEFT', [this.player.name])
        );
        this.handleAbandoned(party);
        this.player.sendPlayer(
            new Messages.Notify('CHAT', 'PARTY_YOU_LEFT', [leaderName])
        );
    }

    handleAbandoned(party) {
        if (party.players.length !== 1) return;

        this.player.sendPlayer(new Messages.Notify('CHAT', 'PARTY_ALL_LEFT'));
        this.player.sendPlayer(new Messages.Party([]));

        const remainingName = party.players[0];
        if (this.player.name !== remainingName) {
            const remainingPlayer = this.world.getPlayerByName(remainingName);
            if (remainingPlayer) {
                this.player.sendToPlayer(
                    remainingPlayer,
                    new Messages.Notify('CHAT', 'PARTY_ALL_LEFT')
                );
                this.player.sendToPlayer(
                    remainingPlayer,
                    new Messages.Party([])
                );
            }
        }
        party.removeName(remainingName);
        if (this.world && this.party) this.party.removeParty(party);
        else {
            console.warn('no world or no world party.');
        }
    }
}

export default PartyHandler;
