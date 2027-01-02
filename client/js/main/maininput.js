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

// Keyboard, touch and mouse input: the game canvas, the movement keys (keyboard()), the shortcut
// keys and Enter/Escape (fnKeyAction), and the keys of the dialogs and text fields. Called once
// from main.js's initGame().
import Detect from '../detect.js';
import { game, app } from '../context.js';
import Types from '../../shared/js/gametypes.js';

export function installMainInput() {
    $(document).bind('mousedown', function (event) {
        if (event.button === 2) {
            return false;
        }
    });
    $(document).bind('mouseup', function (event) {
        if (event.button === 2 && game.ready) {
            return false;
        }
    });

    const jqGame = $('#game');

    jqGame.on('touchstart', function (e) {
        game.playerClick = false;

        const touch = e.touches[0];
        const rect = this.getBoundingClientRect();

        const scaleX = this.width / rect.width;
        const scaleY = this.height / rect.height;

        const x = (touch.clientX - rect.left) * scaleX;
        const y = (touch.clientY - rect.top) * scaleY;

        game.setMouse(x, y);

        if (game.started) {
            game.movecursor();
        }
        game.click();
        e.preventDefault();
    });

    jqGame.on('click', function (e) {
        game.click();
        e.preventDefault();
    });

    jqGame.mousemove(function (e) {
        const x = e.offsetX;
        const y = e.offsetY;
        game.setMouse(x, y);
        if (game.started) {
            game.updateCursor();
        }
    });

    const jqChatbox = $('#chatbox');
    const jqDropDialog = $('#dropDialog');
    const jqChatInput = $('#chatinput');
    const jqDropAccept = $('#dropAccept');
    const jqDropCancel = $('#dropCancel');
    const jqAuctionSellDialog = $('#auctionSellDialog');
    const jqDialogModalNotify = $('#dialogModalNotify');
    const jqDialogModalConfirm = $('#dialogModalConfirm');
    const jqDialogModalNotifyButton1 = $('#dialogModalNotifyButton1');
    const jqDialogModalConfirmButton1 = $('#dialogModalConfirmButton1');
    const jqDialogModalConfirmButton2 = $('#dialogModalConfirmButton2');
    const jqErrorWindow = $('#errorwindow');
    const jqAuctionSellAccept = $('#auctionSellAccept');
    const jqAuctionSellCancel = $('#auctionSellCancel');
    const jqDropCount = $('#dropCount');
    const jqDiedWindow = $('#diedwindow');
    const jqRespawn = $('#respawn');

    const jqShortcut = [];
    for (let i = 0; i < 8; ++i) jqShortcut[i] = $('#shortcut' + i);

    const fnCondition = function () {
        return (
            game.player &&
            game.started &&
            game.mapStatus >= 2 &&
            !jqChatbox.hasClass('active') &&
            !jqDropDialog.is(':visible') &&
            !jqAuctionSellDialog.is(':visible') &&
            !jqDialogModalNotify.is(':visible') &&
            !jqDialogModalConfirm.is(':visible')
        );
    };

    // A teleport is loading (the game would have the keyboard otherwise).
    const fnLoading = function () {
        return !!(game.player && game.started && game.mapStatus < 2 && !jqChatbox.hasClass('active'));
    };

    const keyboard = function (value) {
        const key = {
            value: value,
            isDown: false,
            isUp: true,
            // when the key last went down (app.resumeHeldKeys() picks the most recent held one)
            downAt: 0,
            press: undefined,
            release: undefined
        };

        key.letGo = function () {
            if (key.isDown && key.release) {
                key.release();
            }
            key.isDown = false;
            key.isUp = true;
            if (key.onUp) key.onUp();
        };

        //The `downHandler`
        key.downHandler = function (event) {
            if (!fnCondition()) {
                // Pressed while a teleport is loading: the player can't move yet, but remember the key is
                // down so app.resumeHeldKeys() moves the player with it once the teleport has finished.
                if (fnLoading()) {
                    for (let k of key.value) {
                        if (event.which === k) {
                            if (key.isUp) key.downAt = Date.now();
                            key.isDown = true;
                            key.isUp = false;
                        }
                    }
                }
                return;
            }

            for (let k of key.value) {
                if (event.which === k) {
                    if (key.isUp) key.downAt = Date.now();
                    if (key.isUp && key.press) {
                        key.press();
                    }
                    key.isDown = true;
                    key.isUp = false;
                    event.preventDefault();
                    event.stopPropagation();
                }
            }
        };

        // The `upHandler`
        // A release always counts, even while fnCondition() is false (a teleport loading):
        // otherwise the key would stay "down" here, and app.resumeHeldKeys() would start the player
        // walking with nothing to stop them. player.move(o, false) is safe at any time. It's only
        // consumed when the game has the keyboard.
        key.upHandler = function (event) {
            const mine = fnCondition();

            for (let k of key.value) {
                if (event.which === k) {
                    key.letGo();
                    if (mine) {
                        event.preventDefault();
                        event.stopPropagation();
                    }
                }
            }
        };

        //Attach event listeners
        const downListener = key.downHandler.bind(key);
        const upListener = key.upHandler.bind(key);

        window.addEventListener('keydown', downListener, false);
        window.addEventListener('keyup', upListener, false);

        // Detach event listeners
        key.unsubscribe = () => {
            window.removeEventListener('keydown', downListener);
            window.removeEventListener('keyup', upListener);
        };

        return key;
    };

    const { LEFT, RIGHT, UP, DOWN } = Types.Orientations;
    const moveKey = function (orientation, value) {
        const key = keyboard(value);
        key.orientation = orientation;
        key.press = () => game.player.move(orientation, true);
        key.release = () => letGoOf(key);
        return key;
    };
    const moveKeys = [
        moveKey(RIGHT, [Types.Keys.RIGHT, Types.Keys.D, Types.Keys.KEYPAD_6]),
        moveKey(LEFT, [Types.Keys.LEFT, Types.Keys.A, Types.Keys.KEYPAD_4]),
        moveKey(UP, [Types.Keys.UP, Types.Keys.W, Types.Keys.KEYPAD_8]),
        moveKey(DOWN, [Types.Keys.DOWN, Types.Keys.S, Types.Keys.KEYPAD_2])
    ];

    // The movement key pressed last of those held, leaving out `except`; or null.
    const lastHeldKey = function (except) {
        let last = null;
        for (let k of moveKeys) {
            if (k !== except && k.isDown && (!last || k.downAt > last.downAt)) last = k;
        }
        return last;
    };

    // Stops the player, unless another movement key is held: rolling from one to the next,
    // both are down for a moment, and the player walks the way of the one pressed last.
    const letGoOf = function (key) {
        const other = lastHeldKey(key);
        if (other && other.downAt > key.downAt) return; // going its way already
        game.player.move(key.orientation, false);
        if (other && fnCondition()) other.press();
    };

    // Once a teleport has finished: a movement key held through it (or pressed while it was loading -- the
    // player can't move then, see player.move()) moves the player now, without having to be pressed again.
    // The most recently pressed one wins. Returns whether any movement key is held.
    app.resumeHeldKeys = function () {
        const last = lastHeldKey();
        if (last) last.press();
        return !!last;
    };

    app.anyMoveKeyDown = function () {
        return moveKeys.some((k) => k.isDown);
    };

    // Letting go of every movement key re-arms the door the player was teleported onto (see the arrival-door
    // guard in clientcallbacksmap.js / checkTeleport in gamecallbacks.js).
    const onMoveKeyUp = function () {
        const p = game.player;
        if (p && p.arrivalDoorGuard && !app.anyMoveKeyDown()) p.arrivalDoorGuard.untilRelease = false;
    };
    for (let k of moveKeys) k.onUp = onMoveKeyUp;

    // Another window or tab has the keyboard now (Alt+Tab): the browser won't say when the
    // keys held are let go, and the player would walk on by itself.
    window.addEventListener('blur', () => {
        const last = lastHeldKey();
        if (!last) return;
        for (let k of moveKeys) {
            if (k === last) continue;
            k.isDown = false;
            k.isUp = true;
        }
        last.letGo();
    });

    const fnKeyAction = function (e) {
        const key = e.which;

        if (key === Types.Keys.ENTER) {
            // Enter
            if (jqDialogModalNotify.is(':visible')) {
                jqDialogModalNotifyButton1.trigger('click');
                return false;
            } else if (jqDialogModalConfirm.is(':visible')) {
                jqDialogModalConfirmButton1.trigger('click');
                return false;
            } else if (game.started) {
                app.chatBox.toggle();
                return false; // prevent form submit.
            }
        }

        if (key === Types.Keys.ESCAPE) {
            if (jqDialogModalNotify.is(':visible')) {
                jqDialogModalNotifyButton1.trigger('click');
                return false;
            } else if (jqDialogModalConfirm.is(':visible')) {
                jqDialogModalConfirmButton2.trigger('click');
                return false;
            }
        }

        if (fnCondition()) {
            switch (key) {
                case Types.Keys.T:
                    game.playerTargetClosestEntity(1);
                    return false;
                case Types.Keys.Y:
                    game.playerTargetClosestEntity(-1);
                    return false;
                case Types.Keys.SPACE:
                    game.makePlayerInteractNextTo();
                    return false;
                case Types.Keys.KEY_1:
                    jqShortcut[0].trigger('click');
                    return false;
                case Types.Keys.KEY_2:
                    jqShortcut[1].trigger('click');
                    return false;
                case Types.Keys.KEY_3:
                    jqShortcut[2].trigger('click');
                    return false;
                case Types.Keys.KEY_4:
                    jqShortcut[3].trigger('click');
                    return false;
                case Types.Keys.KEY_5:
                    jqShortcut[4].trigger('click');
                    return false;
                case Types.Keys.KEY_6:
                    jqShortcut[5].trigger('click');
                    return false;
                case Types.Keys.KEY_7:
                    jqShortcut[6].trigger('click');
                    return false;
                case Types.Keys.KEY_8:
                    jqShortcut[7].trigger('click');
                    return false;
                default:
                    break;
            }
        }
    };

    $(document).keydown(function (e) {
        if (e.repeat) {
            return true;
        }
        return fnKeyAction(e);
    });

    jqErrorWindow.keydown(function (e) {
        if (e.which === 13) {
            location.reload();
            return false;
        }
    });

    jqAuctionSellDialog.keydown(function (e) {
        const key = e.which;
        if (key === Types.Keys.ENTER) {
            jqAuctionSellAccept.trigger('click');
            return false;
        } else if (key === Types.Keys.ESCAPE) {
            jqAuctionSellCancel.trigger('click');
            return false;
        }
    });

    jqDropCount.keydown(function (e) {
        const key = e.which;
        if (key === Types.Keys.ENTER) {
            jqDropAccept.trigger('click');
            return false;
        } else if (key === Types.Keys.ESCAPE) {
            jqDropCancel.trigger('click');
            return false;
        }
    });

    jqDiedWindow.keydown(function (e) {
        if (e.which === Types.Keys.ENTER) {
            jqRespawn.trigger('click');
            return false;
        }
    });

    jqChatInput.keydown(function (e) {
        if (e.repeat) {
            return;
        }
        const key = e.which;

        if (key === 13) {
            if (jqChatInput.val() !== '') {
                if (game.player) {
                    game.say(jqChatInput.val());
                }
                jqChatInput.val('');
                app.chatBox.show(false);
                return false;
            } else {
                app.chatBox.show(false);
                return false;
            }
        }

        if (key === 27) {
            app.chatBox.show(false);
            return false;
        }
    });

    jqChatInput.focus(function (e) {
        const placeholder = $(this).attr('placeholder');

        if (!Detect.isFirefoxAndroid()) {
            $(this).val(placeholder);
        }

        if ($(this).val() === placeholder) {
            this.setSelectionRange(0, 0);
        }
    });
}
