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

// Mixin extracted from app.js: HUD/dialog setup and show/hide: player bars, target HUD, menu/combat bar init, chat/drop/auction dialogs, window show/hide, resize.
// Applied onto App.prototype via install*(...) call in app.js; not a standalone class.
import Mob from '../entity/mob.js';
import MobData from '../data/mobdata.js';
import PlayerAnim from '../playeranim.js';
import { game, app } from '../context.js';
import Types from '../../shared/js/gametypes.js';
import Utils from '../utils.js';
import lang from '../data/langdata.js';
import log from '../log.js';

// The upper half of the character in one sprite frame (appui.js npcDialoguePic):
// done({ x, y, w, h }) in sheet pixels. Reads the frame's pixels once per frame
// (cached) to find the character in it; if they can't be read, uses the top
// of the frame.
const dialoguePicCache = {};
// How much of the character, from the top, the portrait shows: down to the
// waist (the sprites have big heads, so half the height ends at the chin).
// Same in hud.gd.
const PORTRAIT_UPPER_BODY = 0.8;
function dialoguePicRegion(url, fx, fy, fw, fh, done) {
    const key = url + '|' + fx + '|' + fy;
    if (dialoguePicCache[key]) {
        done(dialoguePicCache[key]);
        return;
    }
    const finish = function (used) {
        // The character's upper body: its whole width, from the top of its head
        // down to the waist (PORTRAIT_UPPER_BODY of its height).
        const r = {
            x: fx + used.x,
            y: fy + used.y,
            w: Math.max(1, used.w),
            h: Math.max(1, Math.round(used.h * PORTRAIT_UPPER_BODY))
        };
        dialoguePicCache[key] = r;
        done(r);
    };
    const img = new Image();
    img.onload = function () {
        let used = { x: 0, y: 0, w: fw, h: fh };
        try {
            const c = document.createElement('canvas');
            c.width = fw;
            c.height = fh;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, fx, fy, fw, fh, 0, 0, fw, fh);
            const px = ctx.getImageData(0, 0, fw, fh).data;
            let x1 = fw, y1 = fh, x2 = -1, y2 = -1;
            for (let y = 0; y < fh; ++y) {
                for (let x = 0; x < fw; ++x) {
                    if (px[(y * fw + x) * 4 + 3] > 16) {
                        if (x < x1) x1 = x;
                        if (x > x2) x2 = x;
                        if (y < y1) y1 = y;
                        if (y > y2) y2 = y;
                    }
                }
            }
            if (x2 >= x1 && y2 >= y1) used = { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1 };
        } catch (e) {
            // pixels not readable (e.g. a cross-origin image): top of the frame
        }
        finish(used);
    };
    img.onerror = function () {
        finish({ x: 0, y: 0, w: fw, h: fh });
    };
    img.src = url;
}

export function installAppUI(proto) {
    proto.center = function () {
        window.scrollTo(0, 1);
    };

    proto.showPlayerLoad = function () {
        this.jqPlayerLoad.show();
        this.jqPlayerSelect.show();
        this.jqLblPlayerSelect.show();
        this.jqPlayerCreateForm.hide();
        this.jqPlayerWindow.removeClass('creating-more');
        this.updatePlayerCreateButton();
    };

    // The create-character form. With characters already on the account, BACK (the
    // `creating-more` class, see menu.css) returns to the character list; a new
    // account with none has no list, so no BACK.
    proto.showPlayerCreate = function () {
        this.jqPlayerLoad.hide();
        this.jqPlayerSelect.hide();
        this.jqLblPlayerSelect.hide();
        this.jqPlayerCreateForm.show();
        const hasPlayers = !!(this.user && this.user.playerSum.length > 0);
        this.jqPlayerWindow.toggleClass('creating-more', hasPlayers);
        this.updatePlayerCreateButton();
    };

    // True when the create-character form's name can be sent: not empty and not a
    // name the server has already said is taken (app.js takenPlayerNames).
    proto.canCreatePlayer = function () {
        const name = (this.jqPlayerNameInput.val() || '').trim();
        return name !== '' && !this.takenPlayerNames.has(name.toLowerCase());
    };

    // CREATE is disabled (menu.css #player_create.disabled) while the create-character
    // form is open and its name is empty or taken. With the form closed CREATE just
    // opens it, so it stays enabled.
    proto.updatePlayerCreateButton = function () {
        if (!this.jqPlayerCreate) return;
        // Its own display state, not :visible - the whole player window may still be
        // hidden when this runs.
        const formOpen = this.jqPlayerCreateForm.css('display') !== 'none';
        this.jqPlayerCreate.toggleClass(
            'disabled',
            formOpen && !this.canCreatePlayer()
        );
    };

    proto.getZoom = function () {
        const zoom = game.renderer.zoom * game.renderer.scaleHUD;
        return zoom;
    };

    proto.setMouseCoordinates = function (x, y) {
        // TODO Width and Height not clamping mouse properly.

        const r = game.renderer;
        let scale = r.scale,
            width = r.innerWidth,
            height = r.innerHeight,
            mouse = game.mouse;

        const zoom = 1 / r.resolution;

        width = ~~(width / zoom) - 1;
        height = ~~(height / zoom) - 1;

        mouse.x = ~~((Utils.clamp(0, width, x) * zoom) / scale);
        mouse.y = ~~((Utils.clamp(0, height, y) * zoom) / scale);
    };

    proto.initPlayerBar = function () {
        const player = game.player;

        if (player && !game.isMobile) {
            const anim = new PlayerAnim();
            anim.sprites = [];
            anim.addSprite(player.getSprite(0));
            anim.addSprite(player.getSprite(1));
            anim.setHTML(['#characterLookArmor2', '#characterLookWeapon2']);
            anim.showHTML('#characterLook2', 2, 2);
            anim.idle(Types.Orientations.DOWN);
            anim.show();
        }
    };

    // The speaker's portrait in the dialogue box (NPCs and the player): the upper
    // half of the character in its first idle frame facing down, zoomed to fill
    // the 68px gold frame. Where the character is in its frame is found
    // from its pixels (frames have empty space around the character, different
    // for players and NPCs): exactly the character's upper half (its whole
    // width, top half of its height). Same crop as the Godot
    // client (hud.gd portrait()).
    proto.npcDialoguePic = function (entity) {
        const scale = 2; // the sprite sheets' scale (img/2/...)
        const box = 68;

        const sprite = entity.getSprite();
        // FIX: sprite.animations was dereferenced before the sprite-null checks below ran,
        // so a falsy sprite (e.g. not loaded yet) threw instead of no-oping like the rest
        // of this function was clearly designed to handle
        if (!sprite || !sprite.animations) return;

        const anim = sprite.animations['idle_down'] || Object.values(sprite.animations)[0];
        if (!anim) return;
        // One frame, in sheet pixels. FIX: player sprites have no "col" (only "row"),
        // which made the old position NaN.
        const fw = (anim.width || sprite.width) * scale;
        const fh = (anim.height || sprite.height) * scale;
        const fx = (anim.col || 0) * fw;
        const fy = (anim.row || 0) * fh;

        const jq = app.jqNpcDialoguePic;
        const key = sprite.filepath + '|' + fx + '|' + fy;
        app.npcDialoguePicKey = key;
        jq.css('visibility', 'hidden'); // until the crop is known (cached after the first time)
        dialoguePicRegion(sprite.filepath, fx, fy, fw, fh, function (r) {
            if (app.npcDialoguePicKey !== key) return; // another speaker since
            // Zoomed so it fills the frame (its wider side), centred.
            const k = box / Math.max(r.w, r.h);
            jq.css({
                width: r.w + 'px',
                height: r.h + 'px',
                left: Math.round((box - r.w * k) / 2) + 'px',
                top: Math.round((box - r.h * k) / 2) + 'px',
                transform: 'scale(' + k + ')',
                'background-image': 'url("' + sprite.filepath + '")',
                'background-position': -r.x + 'px ' + -r.y + 'px',
                visibility: 'visible'
            });
        });
    };

    //Init the hud that makes it show what creature you are mousing over and attacking
    proto.initTargetHud = function () {
        const guiScale = game.renderer.getUiScaleFactor();

        // app.jqTarget/jqTargetName/jqTargetHealth/jqTargetHealthText/jqTargetHealthChild/
        // jqCombatContainer are cached once in App's constructor (app.js) and reused here by
        // the onSetTarget/onUpdateTarget/onRemoveTarget callbacks registered below, which fire
        // repeatedly for the lifetime of these listeners - `app.` (not `this.`) is used
        // because these are plain (non-arrow) callbacks with no bound `this`.
        if (game.player) {
            game.player.onSetTarget(function (target, mouseover) {
                // Resource nodes and NPCs never show the target frame.
                const noFrameTypes = [
                    Types.EntityTypes.NODE,
                    Types.EntityTypes.NPCSTATIC,
                    Types.EntityTypes.NPCMOVE
                ];
                if (noFrameTypes.includes(target.type)) {
                    app.jqTarget.fadeOut('fast');
                    return;
                }
                let targetName = target.name;
                if (!(
                    targetName &&
                    target.hasOwnProperty('stats') &&
                    target.stats.hasOwnProperty('hpMax') &&
                    target.stats.hpMax > 0
                )) {
                    return;
                }

                const mobData = MobData.Kinds[target.kind];
                if (target instanceof Mob && mobData) {
                    if (mobData.name) targetName = mobData.name;
                    else targetName = mobData.key;
                }

                targetName = targetName.capitalizeFirstLetter();
                app.jqTargetName.text(targetName + ' Lv' + target.level);

                if (target.stats.hp) {
                    app.jqTargetHealth.css(
                        'width',
                        Math.round(
                            (target.stats.hp / target.stats.hpMax) *
                                60 *
                                guiScale
                        ) + 'px'
                    );
                    app.jqTargetHealthText.html(
                        'HP: ' + target.stats.hp + '/' + target.stats.hpMax
                    );
                } else {
                    app.jqTargetHealth.css('width', 60 * guiScale + 'px');
                }

                app.jqTarget.fadeIn('fast');
            });
        }

        game.onUpdateTarget(function (target) {
            log.info(
                'targetHealth: ' + target.stats.hp + ' ' + target.stats.hpMax
            );
            app.jqTargetHealth.css(
                'width',
                Math.round(
                    (target.stats.hp / target.stats.hpMax) * 60 * guiScale
                ) + 'px'
            );
            app.jqTargetHealthText.html(
                'HP: ' + target.stats.hp + '/' + target.stats.hpMax
            );
        });

        if (game.player) {
            game.player.onRemoveTarget(function (targetId) {
                app.jqTarget.fadeOut('fast');
                app.jqTargetHealthChild.css('width', 60 * guiScale + 'px');

                app.jqCombatContainer.fadeOut('fast');
            });
        }
    };

    proto.initExpBar = function () {
        // app.jqExp/jqExpBar/jqExpLevel cached once in App's constructor (app.js).
        let maxWidth = parseInt(app.jqExpBar.width());

        game.onPlayerExpChange(function (level, exp) {
            const prevLvlExp = Types.expForLevel[level - 1];
            const expInThisLevel = exp - prevLvlExp;
            const expForLevelUp = Types.expForLevel[level] - prevLvlExp;

            if (!expInThisLevel && !expForLevelUp) {
                app.jqExp.css('width', '0px');
                app.jqExpBar.attr('title', 'Exp: 0%');
                app.jqExpBar.html('Exp: 0%');
                return;
            }

            maxWidth = parseInt(app.jqExpBar.width());
            const rate = Utils.clamp(0, 1, expInThisLevel / expForLevelUp);

            const rateFmt = Utils.Percent(rate, 0);
            app.jqExp.css('width', rateFmt);
            app.jqExpBar.attr('title', 'Exp: ' + rateFmt);
            app.jqExpBar.html('Exp: ' + rateFmt);
            app.jqExpLevel.html(level);
        });
    };

    proto.initHealthBar = function () {
        // app.jqStatBars/jqHealth/jqHealthText cached once in App's constructor (app.js).
        let healthMaxWidth = app.jqStatBars.width();
        log.info('healthMaxWidth=' + healthMaxWidth);

        game.onPlayerHealthChange(function (hp, maxHp) {
            healthMaxWidth = app.jqStatBars.width();
            const barWidth = Math.round(
                (healthMaxWidth / maxHp) * (hp > 0 ? hp : 0)
            );
            app.jqHealth.css('width', barWidth + 'px');
            app.jqHealthText.html('HP: ' + hp + '/' + maxHp);
        });

        game.onPlayerHurt(this.blinkHealthBar.bind(this));
    };

    proto.blinkHealthBar = function () {
        // app.jqHealth cached once in App's constructor (app.js); shared with initHealthBar.
        app.jqHealth.addClass('white');
        setTimeout(function () {
            app.jqHealth.removeClass('white');
        }, 500);
    };

    // The game menu, like the Godot client's (hud.gd + menu_window.gd): the Menu
    // button (#charactermenu, three lines) opens / closes the MENU window
    // (#menucontainer), every option a big labelled button. Pressing one closes
    // the menu and does it -- each icon / label is wired to its action by
    // mainui.js (Button2), the Chat one opens the chat box.
    proto.initMenuButton = function () {
        log.info('initMenuButton');

        // app.jqMenuContainer/jqCharacterMenu cached once in App's constructor (app.js).
        app.showMenu = function (on) {
            app.jqMenuContainer.toggle(!!on);
            app.jqCharacterMenu.toggleClass('open', !!on);
        };
        app.showMenu(false);

        app.jqCharacterMenu.click(function () {
            app.showMenu(!app.jqMenuContainer.is(':visible'));
        });
        $('#menuclose').click(function () {
            app.showMenu(false);
        });

        app.jqMenuContainer.on('click', '.menutile', function (e) {
            const tile = $(this);
            app.showMenu(false);
            if (tile.is('#chatmenutile')) {
                $('#chatbutton').trigger('click'); // opens / closes the chat box (main.js)
                return;
            }
            // A click on the button's edge (not its icon or label, which have
            // their own handlers): the same action.
            if ($(e.target).closest('.menuicon, .menulabel').length === 0) {
                tile.find('.menuicon').trigger('click');
            }
        });

        $(window).resize(function () {
            app.resizeUi();
        });
    };

    proto.initCombatBar = function () {
        // app.jqCombatContainer cached once in App's constructor (app.js); shared with
        // initTargetHud.
        app.jqCombatContainer.children().click(function (e) {
            app.jqCombatContainer.children().removeClass('lightup');
            $(this).addClass('lightup');
        });
        app.jqCombatContainer.children().eq(1).addClass('lightup');
    };

    proto.hideIntro = function () {
        clearInterval(this.watchNameInputInterval);
        // app.jqBody cached once in App's constructor (app.js).
        app.jqBody.removeClass('intro');
        setTimeout(function () {
            app.jqBody.addClass('game');
        }, 500);
    };

    proto.showChat = function (flag) {
        if (game.started) {
            if (flag) {
                this.jqChatbox.addClass('active');
                this.jqChatInput.focus();
                this.jqChatButton.addClass('active');
            } else {
                this.jqChatbox.removeClass('active');
                this.jqChatInput.blur();
                this.jqChatButton.removeClass('active');
            }
        }
    };

    proto.showChatLog = function () {
        if (game.started) {
            this.jqChatButton.addClass('active');
            this.jqChatLog.hide();
        }
    };

    proto.hideChatLog = function () {
        if (game.started) {
            this.jqChatButton.removeClass('active');
            this.jqChatLog.css('display', 'flex');
        }
    };

    proto.showDropDialog = function (dropAction) {
        if (game.started) {
            // this.jqDropCount cached once in App's constructor (app.js).
            this.jqDropDialog.show();
            this.jqDropCount.focus();
            this.jqDropCount.select();

            this.dropAction = dropAction;
            this.dropDialogPopuped = true;
        }
    };

    proto.hideDropDialog = function () {
        if (game.started) {
            this.jqDropDialog.hide();

            this.dropDialogPopuped = false;
        }
    };

    proto.showAuctionSellDialog = function (inventoryNumber) {
        if (game.started) {
            // this.jqAuctionSellCount cached once in App's constructor (app.js).
            this.jqAuctionSellDialog.show();
            this.jqAuctionSellCount.focus();
            this.jqAuctionSellCount.select();

            this.inventoryNumber = inventoryNumber;
            this.auctionsellDialogPopuped = true;
        }
    };

    proto.hideAuctionSellDialog = function () {
        if (game.started) {
            this.jqAuctionSellDialog.hide();

            this.auctionsellDialogPopuped = false;
        }
    };

    proto.hideWindows = function () {};

    proto.loadWindow = function (origin, destination) {
        // TODO: origin/destination are computed selectors, and this function is called with
        // many different id pairs across the codebase (not just 'user_window'/'player_window' -
        // see also 'playerwindow'/'errorwindow' in gameclient.js, 'loginWindow'/'passwordWindow'
        // in main.js, 'loginwindow'/'errorwindow' in userclient.js), so there's no single fixed
        // pair of elements to cache here the way the other selectors in this file were. It's
        // also called once synchronously from App's constructor before this.jqUserWindow/
        // this.jqPlayerWindow (set later in that same constructor) are populated, so even the
        // two most common id values couldn't be pre-cached as a special case without reordering
        // the constructor.
        $('#' + origin).hide();
        $('#' + destination).show();
        if (destination !== 'user_window' && destination !== 'start_window') {
            this.jqAboutButton.hide();
        } else {
            this.jqAboutButton.show();
        }
        if (destination === 'player_window') {
            // Logged in - SETTINGS (e-mail, new password, delete account) sits bottom left,
            // INVITE beside it.
            this.jqSettingsButton.show();
            this.jqInviteButton.show();
            this.updateGuestUi();
            // Logged in / account created - the create-account window may still be up
            // (it's opened over a hidden #user_window, see showRegisterWindow below).
            this.jqRegisterWindow.hide();
            this.jqForgotWindow.hide();
            this.jqSettingsWindow.hide();
            this.jqInviteWindow.hide();
            // Logged in from the continue window's CONTINUE.
            this.jqStartWindow.hide();
            this.continueMode = null;
        } else {
            this.jqSettingsButton.hide();
            this.jqInviteButton.hide();
        }
    };

    /**
     * Opens the create-account window (#register_window) in place of the login window.
     * Carries over whatever username was typed on the login window and starts with
     * empty password fields.
     */
    proto.updateRegisterSubmit = function () {
        // CREATE / SAVE on the create-account window stays greyed out (and ignores
        // clicks, app.js) until the Terms of Service / Privacy Policy box is ticked.
        this.jqRegisterSubmit.toggleClass('disabled', !this.jqRegisterAgree.is(':checked'));
    };

    proto.showRegisterWindow = function () {
        this.clearValidationErrors();
        this.jqRegisterName.val(this.jqUsernameInput.val());
        this.jqRegisterPassword.val('');
        this.jqRegisterPassword2.val('');
        this.jqRegisterInvite.val(this.inviteCode || '');
        this.jqRegisterAgree.prop('checked', false);
        this.updateRegisterSubmit();
        this.updateRegisterInviteRow();
        this.jqRegisterInfo.text(lang.data['REGISTER_EMAIL_HINT']);
        this.jqUserWindow.hide();
        this.jqStartWindow.hide();
        this.jqRegisterWindow.show();
        (this.jqRegisterName.val() ? this.jqRegisterPassword : this.jqRegisterName).focus();
    };

    /**
     * Opens the account settings window (#settings_window) over the character-select
     * screen (only reachable once logged in - the SETTINGS button is only shown there),
     * with the account's saved e-mail filled in.
     */
    proto.showSettingsWindow = function () {
        this.clearValidationErrors();
        this.jqSettingsEmail.val(this.userEmail || '');
        this.jqSettingsPassword.val('');
        this.jqSettingsPassword2.val('');
        this.settingsPending = 0;
        this.settingsMessages = [];
        this.jqSettingsInfo.text('');
        this.updateSettingsSaveButton();
        this.jqPlayerWindow.hide();
        this.jqSettingsButton.hide();
        this.jqSettingsWindow.show();
        this.jqSettingsWindow.focus();
    };

    /**
     * Settings window: SAVE is enabled when there's something valid to save - the e-mail
     * differs from the account's saved one (this.userEmail), and/or a new password has
     * been typed in both fields that's valid and matches (settingsPasswordProblem in
     * appvalidation.js) - and no earlier SAVE is still waiting for its answers. A
     * half-entered or invalid new password keeps it disabled even if the e-mail changed.
     *
     * Called when the window opens, once a SAVE is fully answered, and on every edit
     * (app.js, `edited` = true): an edit clears the last SAVE's messages and, once the
     * confirm field has been typed in, shows why the new password can't be saved yet.
     */
    proto.updateSettingsSaveButton = function (edited) {
        const emailChanged =
            this.jqSettingsEmail.val().trim() !== (this.userEmail || '');
        const pw = this.jqSettingsPassword.val();
        const pw2 = this.jqSettingsPassword2.val();
        const pwEntered = pw !== '' || pw2 !== '';
        const pwProblem = pwEntered ? this.settingsPasswordProblem(pw, pw2) : null;

        const canSave =
            this.settingsPending === 0 &&
            (emailChanged || pwEntered) &&
            pwProblem === null;
        this.jqSettingsSave.toggleClass('disabled', !canSave);

        if (edited) {
            this.settingsMessages = [];
            this.clearValidationErrors();
            this.jqSettingsInfo.text(
                pwProblem && pw2 !== '' ? lang.data[pwProblem] : ''
            );
        }
    };

    /**
     * One answer to the settings window's SAVE (app.js info_callback): adds its message to
     * the ones shown under the form (errorField = the field to mark red, for a failure)
     * and, once every answer has arrived, re-enables SAVE if there's still something to save.
     */
    proto.settingsSaveAnswered = function (message, errorField) {
        this.settingsPending = Math.max(0, this.settingsPending - 1);
        this.settingsMessages.push({ text: message, error: !!errorField });
        if (errorField) errorField.addClass('field-error');

        this.jqSettingsInfo.empty();
        for (const m of this.settingsMessages) {
            $('<div/>', {
                class: m.error ? 'validation-error' : '',
                text: m.text
            }).appendTo(this.jqSettingsInfo);
        }
        if (this.settingsPending === 0) this.updateSettingsSaveButton();
    };

    /** Back to the character-select screen. */
    proto.hideSettingsWindow = function () {
        this.clearValidationErrors();
        this.jqSettingsPassword.val('');
        this.jqSettingsPassword2.val('');
        $('#remove_window').hide();
        this.jqSettingsWindow.hide();
        this.jqPlayerWindow.show();
        this.jqSettingsButton.show();
        this.jqPlayerWindow.focus();
    };

    /**
     * Opens the delete-account window (#remove_window) in place of the settings window
     * (its DELETE button), with empty password / "YES" fields.
     */
    proto.showDeleteWindow = function () {
        this.clearValidationErrors();
        $('#remove_password').val('');
        $('#remove_confirm').val('');
        this.jqSettingsInfo.text('');
        this.jqSettingsWindow.hide();
        $('#remove_window').show();
        $('#remove_password').focus();
    };

    /** Back to the settings window from the delete-account window. */
    proto.hideDeleteWindow = function () {
        $('#remove_password').val('');
        $('#remove_confirm').val('');
        $('#remove_window').hide();
        this.jqSettingsWindow.show();
        this.jqSettingsWindow.focus();
    };

    /**
     * Opens the forgot-password window (#forgot_window) in place of the login window,
     * carrying over the username typed there.
     */
    proto.showForgotWindow = function () {
        this.clearValidationErrors();
        this.jqForgotName.val(this.jqUsernameInput.val());
        this.jqForgotInfo.text('');
        this.jqUserWindow.hide();
        this.jqForgotWindow.show();
        (this.jqForgotName.val() ? this.jqForgotEmail : this.jqForgotName).focus();
    };

    /** Back to the login window, keeping the username typed on the forgot-password window. */
    proto.hideForgotWindow = function () {
        this.clearValidationErrors();
        if (this.jqForgotName.val()) this.jqUsernameInput.val(this.jqForgotName.val());
        this.jqForgotWindow.hide();
        this.jqUserWindow.show();
        this.jqUserWindow.focus();
    };

    /** Back to the login window, keeping the username typed on the create-account window. */
    /**
     * The first window, once this device's saved login and guest account are known
     * (app.js constructor): the continue window for a remembered login (CONTINUE logs
     * in with its remember-me token) or, failing that, a guest account (CONTINUE plays
     * it); otherwise the login window.
     */
    proto.chooseStartWindow = function () {
        if (this.loggedIn) return;
        if (this.savedLogin) this.showContinueWindow('login');
        else if (this.guestCreds) this.showContinueWindow('guest');
        else this.showLoginWindow();
    };

    /** The continue window (#start_window) for mode 'login' or 'guest'. */
    proto.showContinueWindow = function (mode) {
        this.clearValidationErrors();
        this.continueMode = mode;
        if (mode === 'login') {
            this.jqStartText.text(lang.data['START_WELCOME_BACK'].format([this.savedLogin.name]));
            this.jqStartOther.text(lang.data['START_NOT_YOU']);
        } else {
            this.jqStartText.text(lang.data['START_GUEST_BACK']);
            this.jqStartOther.text(lang.data['START_SIGN_IN_OTHER']);
        }
        this.jqStartContinue.toggleClass('loading', !this.userReady);
        this.jqUserWindow.hide();
        this.jqRegisterWindow.hide();
        this.jqForgotWindow.hide();
        this.jqStartWindow.show();
        this.jqAboutButton.show();
        this.jqStartWindow.focus();
    };

    /**
     * The login window (#user_window): shown first on a new device, from the continue
     * window's link, and by BACK on the create-account and forgot-password windows.
     */
    proto.showLoginWindow = function (loginForm) {
        this.clearValidationErrors();
        this.continueMode = null;
        this.jqStartWindow.hide();
        this.jqRegisterWindow.hide();
        this.jqForgotWindow.hide();
        this.jqUserWindow.show();
        this.jqAboutButton.show();
        this.setLoginMode(!!loginForm);
    };

    /**
     * The welcome window's two modes: the three buttons (PLAY NOW, LOGIN, REGISTER), or
     * (on = true, after LOGIN) the login form with BACK. menu.css #user_window.login-mode.
     */
    proto.setLoginMode = function (on) {
        this.clearValidationErrors();
        this.jqUserWindow.toggleClass('login-mode', on);
        this.jqUserHeading.text(on ? 'LOGIN' : 'WELCOME');
        if (!on) {
            // The window itself, not a field, so phones don't pop the keyboard up
            // (Enter on it plays as a guest, maininput.js).
            this.jqUserWindow.focus();
            return;
        }
        (this.jqUsernameInput.val() ? this.jqUserPasswordInput : this.jqUsernameInput).focus();
    };

    /**
     * "Not you?" (remembered login): forgets it on this device and opens an empty login
     * window. "Sign in or create an account" (guest): just opens the login window - its
     * button still says CONTINUE GUEST.
     */
    proto.leaveContinueWindow = function () {
        if (this.jqStartContinue.hasClass('loading') && this.userReady) return; // in flight
        if (this.continueMode === 'login') {
            this.forgetSavedLogin(true);
            this.jqUsernameInput.val('');
            this.jqUserPasswordInput.val('');
        }
        this.showLoginWindow();
    };

    /**
     * Create-account window: the invite code row only when there's a code (from an
     * invite link, or opened with "Have an invite code?"); otherwise just that link.
     */
    proto.updateRegisterInviteRow = function (open) {
        const show = !!open || !!this.jqRegisterInvite.val();
        this.jqRegisterInvite.toggle(show);
        this.jqLblRegisterInvite.toggle(show);
        this.jqRegisterInviteLink.toggle(!show);
        if (open) this.jqRegisterInvite.focus();
    };

    /** Forgets this device's remember-me token, and the username too if withName. */
    proto.forgetSavedLogin = function (withName) {
        this.savedLogin = null;
        localforage.removeItem('login_token');
        if (withName) localforage.removeItem('user_name');
    };

    /**
     * SAVE ACCOUNT on the character-select screen of a guest account: opens the
     * create-account window, relabelled, to choose a username and password (and
     * optional e-mail) for it. CREATE there then sends CU_UPGRADE_GUEST (appvalidation.js
     * tryUpgradeGuest) instead of creating a new account; BACK returns here.
     */
    proto.showUpgradeWindow = function () {
        this.clearValidationErrors();
        this.upgradingGuest = true;
        this.jqRegisterHeading.text(lang.data['GUEST_SAVE_ACCOUNT']);
        this.jqRegisterSubmit.text('SAVE');
        this.jqRegisterName.val('');
        this.jqRegisterPassword.val('');
        this.jqRegisterPassword2.val('');
        this.jqRegisterEmail.val('');
        this.jqRegisterInvite.val(this.inviteCode || '');
        this.jqRegisterAgree.prop('checked', false);
        this.updateRegisterSubmit();
        this.updateRegisterInviteRow();
        this.jqRegisterInfo.text(lang.data['GUEST_UPGRADE_INFO']);
        this.jqPlayerWindow.hide();
        this.jqSettingsButton.hide();
        this.jqInviteButton.hide();
        this.jqRegisterWindow.show();
        this.jqRegisterName.focus();
    };

    /**
     * Character-select screen: a guest account gets SAVE ACCOUNT in the window (and no
     * SETTINGS button) and a line saying it's a guest account.
     */
    proto.updateGuestUi = function () {
        this.jqPlayerSave.toggle(!!this.isGuest);
        this.jqPlayerWindow.toggleClass('guest', !!this.isGuest); // taller, see menu.css
        if (this.isGuest) {
            this.jqSettingsButton.hide();
            this.jqInviteButton.hide(); // SAVE ACCOUNT first (userserver 'inviteguest')
            this.jqPlayerSummary.text(lang.data['GUEST_NOTICE']);
        }
    };

    /**
     * Invite code from an invite link (?invite=CODE): kept in localforage so it's still
     * there for CREATE ACCOUNT - or SAVE ACCOUNT after playing as a guest - even if the
     * page is reloaded, and filled into the create-account window's invite field.
     * Forgotten once used (forgetInviteCode).
     */
    proto.readInviteCode = function () {
        const self = this;
        let fromUrl = '';
        try {
            fromUrl = new URLSearchParams(window.location.search).get('invite') || '';
        } catch (e) {
            fromUrl = '';
        }
        fromUrl = fromUrl.replace(/[^A-Za-z0-9]/g, '').toUpperCase().substr(0, 20);
        if (fromUrl) {
            this.inviteCode = fromUrl;
            this.jqRegisterInvite.val(fromUrl);
            localforage.setItem('invite_code', fromUrl);
            return;
        }
        localforage.getItem('invite_code', function (e, val) {
            if (!val) return;
            self.inviteCode = String(val);
            if (!self.jqRegisterInvite.val()) self.jqRegisterInvite.val(self.inviteCode);
        });
    };

    /** The invite code was sent with a new / saved account (or this device has an account). */
    proto.forgetInviteCode = function () {
        this.inviteCode = '';
        localforage.removeItem('invite_code');
    };

    /**
     * Opens the invite window (#invite_window) over the character-select screen: the
     * friend's e-mail (optional) and SEND, which asks the user server for an invite link
     * (appvalidation.js trySendInvite).
     */
    proto.showInviteWindow = function () {
        if (this.isGuest) return;
        this.clearValidationErrors();
        this.jqInviteText.text(
            lang.data['INVITE_INFO'].format([String(this.inviteRewardGems)])
        );
        this.jqInviteEmail.val('');
        this.jqInviteInfo.text('');
        this.jqInviteMore.text('');
        this.jqInviteLink.val('').prop('hidden', true);
        this.jqInviteCopy.prop('hidden', true);
        this.jqInviteSend.toggleClass('disabled', this.invitePending);
        this.jqPlayerWindow.hide();
        this.jqSettingsButton.hide();
        this.jqInviteButton.hide();
        this.jqInviteWindow.show();
        this.jqInviteEmail.focus();
    };

    proto.hideInviteWindow = function () {
        this.clearValidationErrors();
        this.jqInviteWindow.hide();
        this.jqPlayerWindow.show();
        this.jqSettingsButton.show();
        this.jqInviteButton.show();
        this.updateGuestUi();
    };

    /**
     * The user server's answer to the invite window's SEND (app.js info_callback):
     * 'invitesent' [code, link, invitesLeftThisHour, mailed 0/1], or 'invitelimit'
     * [minutes], 'inviteguest', 'inviteself', 'invalidemail', 'invitefail'.
     */
    proto.inviteAnswered = function (data) {
        this.invitePending = false;
        this.jqInviteSend.removeClass('disabled');
        const code = data[0];
        if (code === 'invitesent') {
            const email = this.jqInviteEmail.val().trim();
            const mailed = Number(data[4]) === 1;
            this.jqInviteInfo.text(
                !email
                    ? lang.data['INVITE_SENT_LINK']
                    : mailed
                      ? lang.data['INVITE_SENT_MAIL']
                      : lang.data['INVITE_MAIL_FAILED']
            );
            this.jqInviteLink.val(String(data[2])).prop('hidden', false);
            this.jqInviteCopy.prop('hidden', false);
            this.jqInviteMore.text(
                lang.data['INVITE_CODE'].format([String(data[1])]) +
                    '\n' +
                    lang.data['INVITE_LEFT'].format([String(data[3])])
            );
            this.jqInviteEmail.val('');
            return;
        }
        this.jqInviteLink.prop('hidden', true);
        this.jqInviteCopy.prop('hidden', true);
        this.jqInviteMore.text('');
        if (code === 'invalidemail' || code === 'inviteself') {
            this.addValidationError(
                this.jqInviteEmail,
                lang.data[code === 'inviteself' ? 'INVITE_SELF' : 'EMAIL_INVALID']
            );
            return;
        }
        if (code === 'invitelimit') {
            this.jqInviteInfo.text(lang.data['INVITE_LIMIT'].format([String(data[1])]));
            return;
        }
        this.jqInviteInfo.text(
            lang.data[code === 'inviteguest' ? 'INVITE_GUEST' : 'INVITE_FAILED']
        );
    };

    /** COPY next to the invite link. */
    proto.copyInviteLink = function () {
        const link = this.jqInviteLink.val();
        if (!link) return;
        const done = () => this.jqInviteMore.text(lang.data['INVITE_COPIED']);
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(link).then(done, () => {
                this.jqInviteLink.focus().select();
            });
            return;
        }
        this.jqInviteLink.focus().select();
        try {
            if (document.execCommand('copy')) done();
        } catch (e) {
            // Selected - the player can copy it themselves.
        }
    };

    proto.hideRegisterWindow = function () {
        this.clearValidationErrors();
        if (this.upgradingGuest) {
            // Opened as SAVE ACCOUNT from the character list: put the labels back and
            // return there (saved or not).
            this.upgradingGuest = false;
            this.jqRegisterHeading.text('NEW ACCOUNT');
            this.jqRegisterSubmit.text('CREATE');
            this.jqRegisterPassword.val('');
            this.jqRegisterPassword2.val('');
            this.jqRegisterInfo.text('');
            this.loadWindow('register_window', 'player_window');
            this.jqPlayerWindow.focus();
            return;
        }
        if (this.jqRegisterName.val()) this.jqUsernameInput.val(this.jqRegisterName.val());
        this.jqRegisterPassword.val('');
        this.jqRegisterPassword2.val('');
        // Opened from the welcome window's REGISTER - back to its buttons.
        this.showLoginWindow(false);
    };

    proto.resizeUi = function () {
        if (game && game.started) {
            game.resize(game.zoom);
            this.initHealthBar();
            this.initTargetHud();
            this.initExpBar();
            this.initPlayerBar();
            game.updateBars();
        }
    };

    proto.onUserReady = function () {
        app.userReady = true;
        app.jqUserCreate.removeClass('loading');
        app.jqUserLoad.removeClass('loading');
        if (!app.guestPending) app.jqUserGuest.removeClass('loading');
        app.jqLoginInfo.text('Connected.');
        app.jqStartInfo.text('');
        app.jqStartContinue.removeClass('loading');
    };
}
