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
import Utils from '../../shared/server/serverutils.js';
import { G_TILESIZE, G_DEBUG } from '../core/constants.js';
import { logChat } from '../core/chatlog.js';
import AdminCommands from './admincommands.js';
import Tutorial from '../quests/tutorial.js';
import { censor } from '../../shared/server/profanity.js';

// What players do with the world around them: chat, quests, talking to NPCs,
// blocks, and harvesting.
class WorldActionHandler {
    constructor(packetHandler) {
        this.ph = packetHandler;
        this.player = this.ph.player;
        this.world = this.ph.world;
        this.adminCommands = new AdminCommands(packetHandler);
    }

    handleChat(message) {
        if (!this.player.chatCooldown.tryUse()) {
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

            const spaceIdx = msg.indexOf(' ');
            const cmdName = spaceIdx === -1 ? msg : msg.substring(0, spaceIdx);
            switch (cmdName) {
                case '/s':
                    // SECURITY: clients up to v148.1 send "/w Bob hi" as
                    // "/s <own name>: Bob hi". It's private: never let it
                    // reach world chat.
                    this.handleWhisper(msg.replace(/^\/s\s+\S+:\s*/, '/w '));
                    break;
                case '/w':
                case '/whisper':
                    this.handleWhisper(msg);
                    break;
                default: {
                    // Bad words masked for everyone else (chat.log keeps the
                    // original, for moderation) -- shared/server/profanity.js.
                    let shown = censor(msg);
                    if (msg.startsWith('/')) {
                        const line = this.colourChat(msg);
                        if (!line) {
                            this.ph.send([
                                Types.Messages.WC_NOTIFY,
                                'CHAT',
                                'Unknown command: {0}',
                                cmdName.substring(0, 32)
                            ]);
                            break;
                        }
                        if (!line.text) break; // nothing said
                        shown = line.slashes + ' ' + this.player.name + ': ' + censor(line.text);
                    }
                    // (only world chat: whispers are in chat.log alone)
                    console.info('Chat: ' + this.player.name + ': ' + msg);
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

    // "// <text>" (blue) and "/// <text>" (orange): world chat in another colour.
    // The clients show these lines as they are, so the sender's name is put in
    // here, never taken from the client. Clients up to v151.1 send their own
    // name along ("// <own name>: <text>"): it's dropped. null: `msg` is
    // neither -- a mistyped command, or one made up to look like the server's
    // own text. It must not reach world chat.
    colourChat(msg) {
        const m = /^(\/{2,3})(?!\/)\s*(.*)$/.exec(msg);
        if (!m) return null;
        const own = this.player.name + ':';
        const text = m[2].startsWith(own) ? m[2].substring(own.length).trim() : m[2];
        return { slashes: m[1], text };
    }

    // "/w <name> <message>" -- private message to a single online player. `msg`
    // is the whole raw chat string as handleChat() received it (e.g. "/w Bob
    // hello there"). It goes to the two of them only; the sender gets a copy,
    // as with world chat.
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

        // The client shows "<sender>: <text>" for every group (client/js/
        // clientcallback/clientcallbackssocial.js onChatMessage), so the text
        // itself has to say that it is a whisper.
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
        // msg[1] (quest id) is unused: the server uses the offer it has pending
        // for this NPC.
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
        // Something more the NPC has to say after what the player just read.
        if (p.quests.runPendingSpeech(npcId)) return;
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

        if (typeof npc.talk !== 'function') return; // a monster, an item...

        Tutorial.talkedTo(p, npc);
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
            p.holdingBlock = null;
            block.holder = null;
        } else {
            return;
        }
        const sendMsg = new Messages.BlockModify(block, p.id, type);
        p.map.entities.sendNeighbours(p, sendMsg, p);
    }

    // While the player is still walking the packet is kept (as an attack is, in
    // combathandler.js) rather than checked against a position that is about to
    // change. processHarvest() runs it once they have stopped: at the end of a
    // path (playercallback.js stopPathing()), or when they stop walking with the
    // keys (movementhandler.js handleMoveEntity(), and updater.js at a wall).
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

        // The tile's centre: a click sends the exact point clicked, which may
        // be on the far side of the tile and look out of reach.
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

    // Runs the harvest packet kept while the player was walking, if any. They have
    // to have stopped by now, or it is just kept again.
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
