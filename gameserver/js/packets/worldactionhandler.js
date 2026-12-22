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
import { Types } from '../core/common.js';
import Block from '../entity/block.js';
import Node from '../entity/node.js';
import Utils from '../core/utils.js';
import { G_TILESIZE, G_DEBUG } from '../core/constants.js';
import { logChat } from '../core/chatlog.js';
import AdminCommands from './admincommands.js';
import { censor } from '../../shared/server/profanity.js';

// Split out of packethandler.js -- the remaining world-interaction packets
// that don't fit combat/movement/skills/items: chat, quest accept/reject,
// NPC dialogue, placeable blocks, and harvesting nodes. Same
// constructor(packetHandler) convention as the other split-out handlers.
class WorldActionHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.player = this.ph.player;
        this.world = this.ph.world;
        this.adminCommands = new AdminCommands(packetHandler);
    }

    handleChat(message) {
        if (!this.player.chatCooldown.isOver()) {
            this.ph.send([Types.Messages.WC_NOTIFY, 'CHAT', 'CHATFLOOD']);
            return;
        }

        // ADMIN: admin commands (/spawn, /despawn, ...) are parsed from the
        // raw text -- cleanText() below strips characters that would mangle names
        // like "O'Brien" -- and never reach world chat. Non-admins get a
        // "no permission" reply instead of having them broadcast.
        // AdminCommands validates every argument itself.
        if (this.adminCommands.handle(message[0])) return;

        let msg = Utils.cleanText(message[0]);

        if (
            this.player.chatBanEndTime &&
            Date.now() < this.player.chatBanEndTime
        ) {
            this.ph.send([Types.Messages.WC_NOTIFY, 'CHAT', 'CHATMUTED']);
            return;
        }

        if (msg) {
            msg = msg.substr(0, 256); //Will have to change the max length
            console.info('Chat: ' + this.player.name + ': ' + msg);

            const spaceIdx = msg.indexOf(' ');
            const cmdName = spaceIdx === -1 ? msg : msg.substring(0, spaceIdx);
            switch (cmdName) {
                case '/w':
                case '/whisper':
                    this.handleWhisper(msg);
                    break;
                default: {
                    // Bad words masked for everyone else (chat.log keeps the
                    // original, for moderation) -- shared/server/profanity.js.
                    const shown = censor(msg);
                    this.world.sendWorld(
                        new Messages.Chat(this.player, 'world', shown)
                    );
                    // Separate chat.log (date/time, username, player, IP) --
                    // see chatlog.js.
                    logChat(this.player, 'world', msg);
                    break;
                }
            }
        }
    }

    // "/w <name> <message>" -- private message to a single online player.
    // Previously this branch just sent back a CHATMUTED notify no matter
    // what, i.e. /w was wired up to look like a command but never actually
    // did anything. `msg` is the whole raw chat string as handleChat()
    // received it (e.g. "/w Bob hello there") -- all parsing (stripping the
    // "/w", pulling the target name, and whatever's left as the message
    // body) happens here rather than in handleChat(). Resolves the target
    // the same way partyhandler.js's getPlayer() does (World.getPlayerByName(),
    // which lowercases internally), then sends the chat message only to the
    // two participants via sendToPlayer/sendPlayer -- NOT world.sendWorld(),
    // so nobody else on the map receives the packet. The sender gets their
    // own copy echoed back the same way a world-chat broadcast already
    // includes the sender (sendBroadcast() with no ignoredPlayer).
    handleWhisper(msg) {
        // Strip the "/w" command word itself.
        const cmdEnd = msg.indexOf(' ');
        const rest = cmdEnd === -1 ? '' : msg.substring(cmdEnd + 1).trim();

        // Split what's left into the target name (first word) and the
        // message body (everything after it).
        const spaceIdx = rest.indexOf(' ');
        const targetName = spaceIdx === -1 ? rest : rest.substring(0, spaceIdx);
        const rawBody = spaceIdx === -1 ? '' : rest.substring(spaceIdx + 1).trim();
        const body = censor(rawBody);

        if (!targetName || !body) {
            this.ph.send([Types.Messages.WC_NOTIFY, 'CHAT', 'WHISPER_USAGE']);
            return;
        }

        const target = this.world.getPlayerByName(targetName);
        if (!target) {
            this.ph.send([
                Types.Messages.WC_NOTIFY,
                'CHAT',
                'NO_PLAYER_EXIST',
                targetName
            ]);
            return;
        }

        // Also guards against sending the echoed copy twice below (target
        // === this.player would hit both sendToPlayer and sendPlayer).
        if (target === this.player) {
            this.ph.send([Types.Messages.WC_NOTIFY, 'CHAT', 'WHISPER_SELF']);
            return;
        }

        // NOTE: the client's chat display (client/js/clientcallback/
        // clientcallbackssocial.js's onChatMessage) doesn't currently look at
        // the `group` field at all -- it just renders "<sender>: <text>" the
        // same for every group. Tagging the body text itself is what makes a
        // whisper actually read as private instead of looking identical to
        // world chat; the two copies get different tags since one reads from
        // the sender's side and one from the target's.
        this.player.sendToPlayer(
            target,
            new Messages.Chat(this.player, 'whisper', '(whisper) ' + body)
        );
        this.player.sendPlayer(
            new Messages.Chat(
                this.player,
                'whisper',
                '(whisper to ' + target.name + ') ' + body
            )
        );
        logChat(this.player, 'whisper to=' + target.name, rawBody);
    }

    handleQuest(msg) {
        if (G_DEBUG) console.info('handleQuest');
        // msg[1] (quest id) is unused: WC_SPEECH no longer tells the client
        // which quest is on offer, so clients send 0 and the server uses the
        // offer it has pending for this NPC.
        const npcId = parseInt(msg[0]);
        const status = parseInt(msg[2]);

        const p = this.player;
        const npc = p.map.entities.getEntityById(npcId);
        if (!npc || !p.isInScreen([npc.x, npc.y])) {
            if (G_DEBUG) console.info('player not close enough to NPC!');
            return;
        }

        // The server activates an offered quest itself at the end of the
        // offer dialogue (EntityQuests.offerQuest()). The client sends this
        // when it finishes an NPC's dialogue -- which can be early, if the
        // player skipped through -- and it activates the offer pending for
        // this NPC right away. Ignored if nothing is pending (e.g. the end of
        // a reward / no-more-quests dialogue), so it can never accept an
        // arbitrary quest.
        if (status !== 1) return;
        const questId = p.quests.getPendingOfferQuestId(npcId);
        if (questId === null) return;
        p.quests.clearPendingOffer();
        npc.entityQuests.acceptQuest(p, questId);
    }

    handleTalkToNPC(message) {
        // 30
        if (G_DEBUG) console.info('handleTalkToNPC');
        const npcId = parseInt(message[1]);

        const p = this.player;
        const npc = p.map.entities.getEntityById(npcId);
        if (!npc || !p.isNextTooEntity(npc)) {
            if (G_DEBUG) console.info('player not close enough to NPC!');
            return;
        }

        npc.talk(p);
    }

    handleBlock(msg) {
        let type = parseInt(msg[0]),
            id = parseInt(msg[1]),
            x = parseInt(msg[2]),
            y = parseInt(msg[3]);

        const p = this.player;

        const block = p.map.entities.getEntityById(id);
        if (!block || !(block instanceof Block)) return;
        if (!p.isNextTooEntity(block)) return;

        if (type === 0) // pickup
        {
            // One carrier, one block at a time.
            if (block.holder && block.holder !== p) return;
            if (p.holdingBlock && p.holdingBlock !== block) return;
            block.holder = p;
            p.holdingBlock = block;
        } else if (type === 1) //place
        {
            if (p.holdingBlock !== block) return;

            x = Utils.roundTo(x, G_TILESIZE);
            y = Utils.roundTo(y, G_TILESIZE);

            if (
                Math.abs(x - p.x) > G_TILESIZE * 2 ||
                Math.abs(y - p.y) > G_TILESIZE * 2
            )
                return;
            if (p.map.isColliding(x, y)) return;

            block.setPosition(x, y);
            block.update(this.player);
            p.holdingBlock = null;
            block.holder = null;
        } else {
            return;
        }
        const sendMsg = new Messages.BlockModify(block, p.id, type);
        p.map.entities.sendNeighbours(p, sendMsg, p);
    }

    // Mirrors the identical fix already in place for attacks (combathandler.js's
    // attackQueue/processAttack()): while the player is still moving, queue the raw packet
    // instead of validating it against a position that's about to change anyway; playercallback.js's
    // stopPathing() (fired once the player's *server-side* path simulation actually
    // completes/stops - clean arrival or interrupted redirect alike) calls processHarvest()
    // right alongside the existing attack queue drain, which re-runs the exact same
    // validation these handlers always ran, just against the player's by-then-settled
    // position. A genuinely invalid attempt (too far, node gone, wrong tool) still gets
    // rejected correctly at that point - this only removes the race, not the check.
    handleHarvest(msg) {
        const p = this.player;
        if (p.freeze) return; // stunned

        if (p.isMoving() || p.isMovingPath()) {
            p.harvestQueue = { kind: 'tile', msg };
            return;
        }

        const x = parseInt(msg[0], 10),
            y = parseInt(msg[1], 10);

        if (!p.isNextTooTile(x, y)) {
            if (G_DEBUG) console.info('player is not nextTooTile.');
            return;
        }

        // The tile's centre: a click sends the exact point clicked, and one on
        // the far side of the tile was refused as out of reach.
        const tile = Utils.fixGridPosition(G_TILESIZE, x, y);
        p.harvest.onHarvest(tile.x, tile.y);
    }

    handleUseNode(msg) {
        const p = this.player;
        if (p.freeze) return; // stunned

        if (p.isMoving() || p.isMovingPath()) {
            p.harvestQueue = { kind: 'entity', msg };
            return;
        }

        const id = parseInt(msg[0]);
        const entity = p.map.entities.getEntityById(id);
        if (entity && entity instanceof Node)
            p.harvest.onHarvestEntity(entity);
    }

    // Companion to processAttack() (combathandler.js) - drains whichever harvest packet
    // (tile or node) got queued by handleHarvest()/handleUseNode() while the player was
    // still moving, by just calling that same handler again with the msg it was given the
    // first time. The player has stopped by then, so that second call reaches the real
    // check/action instead of re-queuing itself.
    processHarvest() {
        const p = this.player;

        if (!p.harvestQueue) return;

        const { kind, msg } = p.harvestQueue;
        p.harvestQueue = null;
        if (p.isDead) return;

        if (kind === 'tile') this.handleHarvest(msg);
        else this.handleUseNode(msg);
    }
}

export default WorldActionHandler;
