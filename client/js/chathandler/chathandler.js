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

// The /commands are in chathandlercommands.js, which adds its methods to ChatHandler.prototype
// below.
import { installChatHandlerCommands } from './chathandlercommands.js';

export default class ChatHandler {
    constructor(game) {
        //this.game = game;
        // kept for game.adminMode: an admin's chat log keeps every line
        this.game = game;
        //this.client = game.client;
        //this.kkhandler = kkhandler;
        this.jqChatLog = $('#chatLog');
        //handle global announcements server sided so
        //they're always synced.
        this.bumpOffDelay = 30000;
    }
    processSendMessage(message) {
        return this.processSenders(null, message);
    }
    processReceiveMessage(entityId, message) {
        return this.processRecievers(entityId, message);
    }

    bumpOffLog(delay) {
        delay = delay || this.bumpOffDelay;
        const self = this;
        this.jqChatLog.scrollTop(999999);
        setTimeout(function () {
            // ADMIN: an admin's chat log keeps its old lines (it scrolls instead, see setAdminLog).
            if (self.game && self.game.adminMode) return;
            self.jqChatLog.find('p:first').remove();
        }, delay);
    }

    // ADMIN: admin mode on -> the chat log keeps every line and can be
    // scrolled with the mouse wheel (css #chatLog.adminlog); off -> back to
    // lines dropping off after bumpOffDelay.
    setAdminLog(on) {
        this.jqChatLog.toggleClass('adminlog', !!on);
        this.jqChatLog.scrollTop(999999);
    }

    // One line in the chat log. `text` is always plain text (player names
    // and chat are player-controlled): the line is built with .text(), so
    // nothing in it is ever parsed as HTML. Callers must NOT pre-escape.
    addLine(text, color) {
        $('<p>')
            .css('color', color || 'white')
            .text(String(text === null || typeof text === 'undefined' ? '' : text))
            .appendTo(this.jqChatLog);
        this.bumpOffLog();
    }

    addToChatLog(text, color) {
        this.addLine(text, color);
    }

    // game.js's showNotification(): a lang string formatted with server data.
    addNotification(message) {
        this.addLine(message, 'rgba(128, 255, 128, 1)');
    }

    addNormalChat(entity, message) {
        if (!entity) return;
        this.addLine(entity.name + ': ' + message, 'rgba(255, 255, 0, 1)');
    }

    addGameNotification(notificationType, message) {
        this.addLine(notificationType + ': ' + message, 'rgba(255, 255, 0, 1)');
    }
}

installChatHandlerCommands(ChatHandler.prototype);
