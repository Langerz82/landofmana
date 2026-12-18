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

// Converted from AMD (define) + Class.extend to a native ES6 module/class.
// FIX (maintainability): this file used to declare three classes (Shortcut/Cooldown/
// ShortcutHandler) together; split into sibling files (shortcut.js/cooldown.js), same pattern
// used for dialog/appearancedialog.js. This file now keeps only the ShortcutHandler class.
import Shortcut, { shortcutPick } from './shortcut.js';
// FIX: Cooldown import is no longer used directly here now that cooldownItems()
// goes through slot.cooldownStart() instead of constructing its own Cooldown
// instance (see that method below).

export default class ShortcutHandler {
    constructor() {
        this.shortcuts = [];
        this.shortcutCount = 6;

        let shortcut;
        for (let i = 0; i < this.shortcutCount; ++i) {
            shortcut = new Shortcut(this, i, 0);
            shortcut.clear();
            this.shortcuts.push(shortcut);
        }

        // Like the Godot client (shortcut_bar.gd _process): while a skill or
        // inventory item is selected in its window, waiting for a slot
        // (shortcutPick()), the slots light up (#shortcut_bar.picking,
        // controls.css), so a tap on one puts it there. The selection is set
        // and cleared in many places, so it's checked a few times a second.
        this.jqBar = $('#shortcut_bar');
        this.picking = false;
        setInterval(() => this.updatePicking(), 150);
    }

    updatePicking() {
        let on = false;
        try {
            on = shortcutPick() !== null;
        } catch (e) {
            on = false; // game data not loaded yet
        }
        if (on === this.picking) return;
        this.picking = on;
        this.jqBar.toggleClass('picking', on);
    }

    installAll(arr) {
        for (let sc of arr) {
            if (sc) {
                if (sc[0] >= this.shortcutCount) continue;
                this.shortcuts[sc[0]].install(sc[0], sc[1], sc[2]);
            }
        }
    }

    install(slot, type, shortcutId) {
        if (slot >= this.shortcutCount) return;

        if (this.shortcuts[slot])
            this.shortcuts[slot].install(slot, type, shortcutId);

        // This is a little hacky to apply the cooldown immediately if shortcut installed.
        // Considering it's not much overhead re-showing all child cooldowns it's fine.
        for (let sc of this.shortcuts) {
            if (
                sc &&
                type === sc.type &&
                shortcutId === sc.shortcutId &&
                sc.cooldown
            ) {
                sc.cooldown.show();
                break;
            }
        }
    }

    cooldownStart(type, shortcutId) {
        for (let slot of this.shortcuts) {
            if (!slot) continue;

            if (slot.type === type && slot.shortcutId === shortcutId) {
                slot.cooldownStart(slot.cooldownTime);
            }
        }
    }

    cooldownItems(itemKind) {
        // FIX: used to match only on `type === 1` and apply a cooldown to the
        // FIRST item-type shortcut found, regardless of whether it was the
        // consumable actually used -- with 6 hotbar slots, having two
        // different consumables slotted put the cooldown overlay on the
        // wrong slot. It also constructed a brand-new Cooldown(slot) directly
        // and called .start() on that throwaway instance instead of the
        // existing slot.cooldownStart(), so slot.cooldown itself was never
        // set -- Shortcut.exec()'s own cooldown guard never saw it, letting
        // the player re-trigger that hotbar slot before the real
        // server-tracked cooldown ended. Item shortcuts are just type 1, so
        // this is now a thin wrapper around the already-correct
        // cooldownStart(type, shortcutId), which matches both type AND
        // shortcutId and goes through slot.cooldownStart() properly.
        this.cooldownStart(1, itemKind);
    }

    exec(slot) {
        if (this.shortcuts[slot]) this.shortcuts[slot].exec();
    }

    refresh() {
        for (let sc of this.shortcuts) {
            sc.display();
        }
    }

    getSameShortcuts(shortcut) {
        const shortcuts = [];
        // FIX: the type-1 (item) branch used to match on type alone, grouping every item shortcut
        // in the bar together regardless of shortcutId. That's inconsistent with cooldownStart()
        // (below), which is the actual source of truth for which shortcuts share a cooldown and
        // requires both type AND shortcutId to match - so using one consumable's cooldown was
        // visually shown on every item shortcut, not just the one that was used. Now requiring
        // shortcutId here too, the old type-1-only branch is a strict subset of the general
        // type+shortcutId match below, so the two have been collapsed into one check.
        for (let sc of this.shortcuts) {
            if (
                sc.type === shortcut.type &&
                sc.shortcutId === shortcut.shortcutId
            ) {
                shortcuts.push(sc);
            }
        }
        return shortcuts;
    }
}
