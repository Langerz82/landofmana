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

// The Looks NPC's window: armor looks to unlock with gems, and LOOKS to change
// between the ones the player has. Both show the player in a window of their
// own (#appearanceDialog), in place of the list.
import ShopDialog from '../shop/shopdialog.js';
import ConfirmDialog from '../confirmdialog.js';
import AppearancePage from './appearancepage.js';
import AppearanceData from '../../data/appearancedata.js';
import lang from '../../data/langdata.js';
import PlayerAnim from '../../sprite/playeranim.js';
import { game } from '../../context.js';
import Utils from '../../utils.js';

export default class AppearanceDialog extends ShopDialog {
    constructor() {
        super('#storeDialog', 'store', {
            title: 'LOOKS',
            tabs: ['ARMOR'],
            sideButton: 'LOOKS',
            usesGems: true
        });
        this.frame.add(new AppearancePage(this.frame));

        this.jqLookWindow = $('#appearanceDialog');
        this.jqLookPlayer = $('#looksDialogPlayer');
        this.jqPrev = $('#changeLookPrev');
        this.jqNext = $('#changeLookNext');
        this.jqUnlock = $('#changeLookUnlock');

        this.playerAnim = new PlayerAnim(); // updater.js moves it
        this.animTimer = null;
        this.armorLooks = []; // the ones the player has (AppearanceData indexes)
        this.armorLook = -1; // which of those is on
        this.unlockLookMode = false; // showing a look to unlock, not the player's own
        this.previewed = null; // that look

        this.confirmDialog = new ConfirmDialog();
        this.jqPrev.click(() => this.changeLook(this.armorLook - 1));
        this.jqNext.click(() => this.changeLook(this.armorLook + 1));
        this.jqUnlock.click(() => this.askUnlock());
        $('#appearanceCloseButton').click(() => this.showList(true));
    }

    show() {
        super.show();
        this.jqLookPlayer.show();
        game.client.sendAppearanceList();
    }

    hide() {
        clearInterval(this.animTimer);
        this.jqLookPlayer.hide();
        this.jqLookWindow.hide();
        super.hide();
    }

    // WC_APPEARANCE, the answer to sendAppearanceList() and to unlocking one:
    // which looks the player has, as bits (Utils.BinArrayToBase64), then the
    // price of each.
    assign(data) {
        const { player } = game;
        player.appearances = Utils.Base64ToBinArray(data[0], AppearanceData.length);
        AppearanceData.forEach((look, i) => (look.buy = parseInt(data[i + 1])));

        const type = player.isArcher() ? 'armorarcher' : 'armor';
        const owned = (look, i) => look.type === type && player.appearances[i] !== 0;
        this.armorLooks = [...AppearanceData.keys()].filter((i) => owned(AppearanceData[i], i));
        this.armorLook = this.armorLooks.findIndex(
            (i) => game.sprites[AppearanceData[i].sprite] === player.getArmorSprite()
        );

        if (!this.visible) return; // closed before the answer came
        const page = this.frame.getActivePage();
        page.load();
        page.reload();
        this.showList(true);
        this.showPlayer();
    }

    // ---- The list, or the player

    showList(on) {
        this.jqLookWindow.toggle(!on);
        this.jqBody.toggle(on);
    }

    // unlock: with UNLOCK, instead of PREV and NEXT through the player's own.
    showLook(unlock) {
        this.unlockLookMode = unlock;
        this.jqPrev.toggle(!unlock);
        this.jqNext.toggle(!unlock);
        this.jqUnlock.toggle(unlock);
        this.showList(false);
    }

    // The player wearing `armor`, walking and attacking, facing another way each
    // time.
    showPlayer(armor = game.player.getArmorSprite()) {
        const anim = this.playerAnim;
        anim.sprites = [];
        anim.addSprite(armor);
        anim.addSprite(game.player.getWeaponSprite());
        anim.setHTML(['#characterLookArmor', '#characterLookWeapon']);
        anim.showHTML('#characterLook', 3, 3);

        let step = 0;
        clearInterval(this.animTimer);
        this.animTimer = setInterval(() => {
            const orientation = ((step >> 1) % 3) + 1;
            if (step % 2 === 0) anim.walk(orientation);
            else anim.hit(orientation);
            step++;
        }, 1500);
    }

    // ---- Unlocking

    preview(item) {
        this.previewed = item;
        this.showPlayer(game.sprites[AppearanceData[item.index].sprite]);
        this.showLook(true);
    }

    askUnlock() {
        const { index, buyPrice } = this.previewed;
        this.confirmDialog.confirm(lang.data['SHOP_UNLOCK_CONFIRM'].format(buyPrice), (yes) => {
            if (!yes) return;
            game.client.sendAppearanceUnlock(index, buyPrice);
            this.showList(true);
        });
    }

    // ---- The player's own looks

    onSideButton() {
        this.showLook(false);
        this.changeLook(Math.max(0, this.armorLook));
    }

    changeLook(index) {
        const count = this.armorLooks.length;
        if (count === 0) return;
        this.armorLook = (index + count) % count;
        const look = this.armorLooks[this.armorLook];
        game.player.setSpriteByIndex(0, look);
        game.client.sendLook(0, look);
        this.showPlayer();
        game.app.bars.showLook();
    }
}
