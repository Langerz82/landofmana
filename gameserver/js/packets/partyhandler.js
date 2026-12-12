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

import Messages from '../message.js';
import Player from '../entity/player/player.js';

class PartyHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.world = this.ph.world;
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
            // FIX: `party.leader` is a name string (see playergroup.js
            // setLeader), so `(!party || party.leader)` only ever tested
            // "party.leader is a non-empty string" -- true for every
            // existing party regardless of who's inviting, letting any
            // member send invites instead of just the leader. Compare
            // identity by name instead, matching the pattern used by
            // handleKick/handleLeader below.
            if (
                (!party || party.leader === this.player.name) &&
                player2 instanceof Player
            ) {
                this.player.sendToPlayer(
                    player2,
                    new Messages.PartyInvite(this.player.id)
                );
                this.player.sendPlayer(
                    new Messages.Notify('CHAT', 'PARTY_PLAYER_INVITE_SENT', [
                        player2.name
                    ])
                );
                // FIX: nothing anywhere recorded that this invite was ever
                // sent -- see the FIX comment on the `status === 1` branch
                // below for what that let happen. Stamp the single
                // outstanding invite on the invitee (mirrors the existing
                // single-slot "pending action" pattern already used by
                // charactercombat.js's waitToAttack()/unconfirmedTarget); a
                // second invite from anyone simply overwrites it, same as a
                // real invite would supersede an earlier one.
                player2.pendingPartyInvite = this.player.name;
            }
        } else if (status === 1) {
            // FIX: this whole branch used to run unconditionally off the raw
            // client packet -- there was no check anywhere that `player2`
            // (the name the accepting client claims invited them) had
            // actually sent `this.player` an invite at all. `Messages.PartyInvite`
            // (sent above, in the `status === 0` branch) is a one-way,
            // fire-and-forget client notification with no corresponding
            // server-side state, so any player could send a raw CW_PARTY
            // packet with status=1 naming any other online player and force
            // themselves into that player's party (or pull that player into
            // their own, per the addName() call below) with zero consent --
            // a griefing vector letting any player forcibly rearrange other
            // players' parties. Require (and consume) a matching pending
            // invite recorded by the status === 0 branch above before
            // honoring an accept.
            if (this.player.pendingPartyInvite !== player2.name) {
                return;
            }
            this.player.pendingPartyInvite = null;

            // FIX: PlayerGroup.players stores name strings (see
            // playergroup.js containsName/addName/removeName -- all keyed by
            // `playerName`), but this passed whole Player objects. Since a
            // Player object never strict-equals a stored name string,
            // containsName() always returned false: removeName() silently
            // no-op'd (never removed the departing party) and addName()
            // pushed a Player object into an array meant to hold names
            // (corrupting sendMembersName()'s player-list packets) while
            // still failing its own containsName() check, so player2.party
            // was never actually set. Pass .name instead.
            // FIX: this used to pull the INVITER (player2) out of their own
            // party and then add them to the accepter's party or start a new
            // one -- so a leader inviting someone broke up their own party
            // (and never disbanded what was left of it). Accepting means
            // joining the inviter's party, or starting a new one led by the
            // inviter if they don't have one yet.
            const inviterParty = player2.party;
            if (inviterParty && inviterParty === party) return; // already together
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
            } else if (this.world && this.world.party) {
                this.world.party.addParty(player2, this.player);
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
            // FIX: consume the pending invite here too (see the FIX comment
            // on the status === 1 branch above) -- not for a security
            // reason (rejecting someone else's non-existent invite is
            // harmless), just so a rejected invite can't be "resurrected"
            // by a later, unrelated status=1 packet naming the same
            // original inviter after this player meant to turn it down.
            if (this.player.pendingPartyInvite === player2.name) {
                this.player.pendingPartyInvite = null;
            }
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
        const name = msg[0];
        const player2 = this.getPlayer(name);
        if (!player2) {
            return;
        }
        if (this.player === player2) return;

        const party = this.player.party;

        if (!party) {
            this.player.sendPlayer(
                new Messages.Notify('CHAT', 'PARTY_CANNOT_KICK')
            );
            return;
        }

        // FIX: `party.leader` is a name string (playergroup.js), but this
        // compared it to a Player object with `===` -- always false, so the
        // real party leader could never kick anyone (always fell through to
        // "PARTY_CANNOT_KICK" below). Compare by name instead.
        if (this.player.name === party.leader) {
            // FIX: this never checked that player2 was actually IN the
            // party before "kicking" them -- party.removeName() already
            // safely no-ops for a non-member (see playergroup.js), so
            // nothing broke structurally, but the PARTY_PLAYER_KICKED
            // notify just below fired unconditionally regardless. A leader
            // naming any online player (not just an actual party member)
            // sent that player a bogus "you were kicked" chat notification
            // despite never having been in the party at all. Bail out
            // (with the same PARTY_CANNOT_KICK the caller sees for other
            // invalid-kick cases) before touching the party or notifying
            // anyone.
            if (!party.containsName(player2.name)) {
                this.player.sendPlayer(
                    new Messages.Notify('CHAT', 'PARTY_CANNOT_KICK')
                );
                return;
            }

            // FIX: removeName() expects a name string, not a Player object
            // (see playergroup.js) -- passing player2 meant a kicked player
            // was never actually removed from party.players.
            party.removeName(player2.name);
            if (player2 instanceof Player)
                this.player.sendToPlayer(
                    player2,
                    new Messages.Notify('CHAT', 'PARTY_PLAYER_KICKED')
                );
            // FIX: called the nonexistent this.handlePartyAbandoned(); the
            // only defined method is handleAbandoned(party) (see its correct
            // use in handleLeave below). Threw every time a party leader
            // kicked a member.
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

        // FIX: same Player-object-vs-name-string comparison bug as
        // handleKick above -- always false, so leadership could never
        // actually be transferred by the real leader. Also `party.leader`
        // is already the name string itself (playergroup.js), not a Player
        // object, so `.name` below was always undefined; use it directly.
        if (this.player.name === party.leader) {
            // FIX: no membership check -- the leader could hand leadership to
            // any online player outside the party.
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
        // FIX: `leader` used to be `party.leader` itself -- a name string
        // (playergroup.js), not a Player object -- but was then passed
        // straight into sendToPlayer() (which indexes player.id, so a
        // string silently no-ops there) and compared with `this.player !==
        // leader` (Player-vs-string, always true, so "you left" fired
        // unconditionally regardless of whether this.player actually was
        // the leader). Keep the name for identity comparisons and resolve
        // the actual Player object separately for sendToPlayer.
        const leaderName = party ? party.leader : null;

        if (leaderName === null) return;

        if (!party) {
            this.player.sendPlayer(new Messages.Notify('CHAT', 'PARTY_NOT_IN'));
            return;
        }

        // FIX: removeName() expects a name string, not a Player object (see
        // playergroup.js) -- passing this.player meant a player leaving the
        // party was never actually removed from party.players.
        party.removeName(this.player.name);
        this.handleAbandoned(party);

        const leaderPlayer = this.world.getPlayerByName(leaderName);
        if (leaderPlayer)
            this.player.sendToPlayer(
                leaderPlayer,
                new Messages.Notify('CHAT', 'PARTY_PLAYER_LEFT', [
                    this.player.name
                ])
            );

        if (this.player.name !== leaderName)
            this.player.sendPlayer(
                new Messages.Notify('CHAT', 'PARTY_YOU_LEFT', [leaderName])
            );
    }

    handleAbandoned(party) {
        if (party.players.length !== 1) return;

        this.player.sendPlayer(new Messages.Notify('CHAT', 'PARTY_ALL_LEFT'));
        this.player.sendPlayer(new Messages.Party([]));

        // FIX: `party.players[0]` is a name string (playergroup.js), never
        // a Player object -- `instanceof Player` was always false, so the
        // last remaining party member was never notified their party had
        // disbanded. Resolve the name to the actual online Player first.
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
        // FIX: the last member was told the party ended but kept it as
        // player.party -- a one-person party that still gave the 15% party
        // exp bonus (getExpBonus counts the player themself) for the rest of
        // the session. Take them out of it too.
        party.removeName(remainingName);
        if (this.world && this.world.party) this.world.party.removeParty(party);
        else {
            console.warn('no world or no world party.');
        }
    }
}

export default PartyHandler;
