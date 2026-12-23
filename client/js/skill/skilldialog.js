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
import Dialog from '../dialog/dialog.js';
import TabPage from '../ui/tabpage.js';
import SkillData from '../data/skilldata.js';
import { game } from '../context.js';
import uiState from '../uistate.js';
import Types from '../../shared/js/gametypes.js';
import log from '../log.js';

class Skill {
    constructor(parent, i, level, position) {
        const id = (this.id = '#skill' + i);
        this.jqBackground = $(id);
        this.jqBody = $(id + ' .skillbody');
        this.jqCooltime = $(id + ' .skillcd');
        this.levels = [];
        this.level = level;
        this.parent = parent;

        this.index = i;

        const data = (this.data = SkillData.Data[i]);
        this.cooldownDuration = data.recharge ? data.recharge : 2000;
        log.info(i + ' = ' + JSON.stringify(data));
        this.detail = data.detail
            .replace('[l]', this.level)
            .replace('[u]', data.baseLevel + data.perLevel * this.level);

        this.position = position;
        this.scale = game.renderer.getUiScaleFactor();

        const self = this;

        const fnSelectSkill = function (index) {
            self.parent.clearHighlight();
            self.parent.selectedSkill = self;
            self.jqBody.css('border', self.scale + 'px solid #f00');
            // NOTE: reuses SkillPage's cached jqSkillDetail (this Skill instance is
            // recreated on every setSkills()/assign() pass, so caching '#skillDetail'
            // here on the Skill itself would just re-query the DOM just as often;
            // the parent SkillPage lives for the dialog's lifetime instead).
            self.parent.jqSkillDetail.html(self.detail);
            uiState.shortcutData = self;
        };

        const clickSkill = function (index) {
            if (self.parent.selectedSkill === self) {
                if (game.player.skillHandler.execute(self.index)) {
                    self.cooldownStart();
                    game.shortcuts.cooldownStart(2, self.index);
                }
            } else {
                fnSelectSkill(index);
            }
        };

        this.jqBody.data('skillIndex', this.index);

        // FIX: setSkills()/assign() constructs a brand-new Skill for the same
        // `#skill<i>` DOM node every time it runs (every "player info" response, e.g.
        // each time the stats/character dialog is opened - see clientcallbacks.js /
        // statdialog.js). Binding without unbinding first stacked duplicate
        // dragstart/click handlers on the shared node, so a single click executed the
        // skill once per past dialog-open. Unbind this element's handlers before
        // rebinding (mirrors the same fix already applied in dialog.js/socialhandler.js).
        this.jqBody.off('dragstart').bind('dragstart', function (event) {
            fnSelectSkill($(this).data('skillIndex'));
            log.info('Began DragStart.');
        });

        this.jqBody.off('click').on('click', function (event) {
            clickSkill($(this).data('skillIndex'));
            event.stopPropagation();
        });

        this.rescale();
    }

    cooldownStart() {
        this.cooltime = Date.now();
        this.cooldown();
        this.cooltimeHandle = setInterval(this.cooldown.bind(this), 1000);
    }

    cooldown() {
        const duration = Date.now() - this.cooltime;
        const coolms = this.cooldownDuration;
        if (duration < coolms) {
            const counter = Math.ceil((coolms - duration) / 1000);
            this.jqCooltime.css('display', 'block');
            this.jqCooltime.html('' + counter.toFixed(0));
        } else {
            this.jqCooltime.css('display', 'none');
            clearInterval(this.cooltimeHandle);
            this.cooltimeHandle = null;
        }
    }

    rescale() {
        const scale = (this.scale = game.renderer.getUiScaleFactor());
        const position = this.position;

        this.jqBody.css({
            position: 'absolute',
            left: '0',
            top: '0',
            width: 24 * scale,
            height: 24 * scale,
            display: 'none'
        });
        if (position) {
            this.jqBody.css({
                'background-image':
                    'url("img/' + scale + '/misc/skillicons.png")',
                'background-position':
                    -position[0] * 24 * scale +
                    'px ' +
                    -position[1] * 24 * scale +
                    'px',
                'background-size': 360 * scale + 'px ' + 336 * scale + 'px',
                display: 'block',
                border: scale + 'px solid #000'
            });
        }
    }

    getName() {
        return this.name;
    }
    getLevel() {
        return this.level;
    }
    setLevel(value) {
        this.level = value;
        if (value > 0) {
            this.jqBody.css('display', 'inline');
            if (this.jqBody[0]) this.jqBody[0].draggable = true;
        } else {
            this.jqBody.css('display', 'none');
            if (this.jqBody[0]) this.jqBody[0].draggable = false;
        }
    }
}

class SkillPage extends TabPage {
    constructor(parent) {
        super(parent, '#frameSkillsPage'); // FIX (conversion): this._super(parent, '#frameSkillsPage') -> super(parent, '#frameSkillsPage')
        this.skills = [];
        this.selectedSkill = null;
        this.jqSkillDetail = $('#skillDetail');
        this.buildSlots();
        const self = this;
    }

    // One `#skill<i>` slot per skill in skills2.json, built here instead of
    // hard-coded in index.html/debug.html, so adding a skill to the data
    // file is enough. Skill (above) and gamepad.js look slots up by id.
    buildSlots() {
        const jqList = $('#skillList');
        for (let i = 0; i < SkillData.Data.length; ++i) {
            if ($('#skill' + i).length) continue;
            jqList.append(
                $('<div>', { id: 'skill' + i }).append(
                    $('<div>', { class: 'skillbody' }),
                    $('<div>', { class: 'skillcd' })
                )
            );
        }
    }

    setSkills(skillExps) {
        for (let i = 0; i < skillExps.length; ++i) {
            this.skills[i] = {
                level: Types.getSkillLevel(skillExps[i]),
                skill: null
            };
        }
        this.assign();
    }
    setSkill(index, level) {
        this.skills[index] = { level: level, skill: null };
    }

    cooldownStart(index) {
        if (this.skills[index]) this.skills[index].skill.cooldownStart();
    }

    clear() {
        const scale = game.renderer.getUiScaleFactor();
        for (let i = this.skills.length - 1; i >= 0; --i) {
            const tSkill = this.skills[i];
            if (tSkill.skill) {
                tSkill.skill.jqBackground.css({
                    //'display': 'none'
                    'background-image':
                        'url("../img/' + scale + '/misc/itembackground.png")'
                });
                // FIX: .html() with no argument is a getter and had no effect - the
                // "Lv N" label was never actually cleared. Pass an empty string to clear it.
                // NOTE: reuses the Skill's own cached jqBackground - `#skill<i>` is the
                // exact selector Skill's constructor already caches, so no need to re-query.
                tSkill.skill.jqBackground.attr('title', '');
                tSkill.skill.jqBackground.html('');
                tSkill.level = 0;
            }
        }
        this.skills.splice(0, this.skills.length);
    }

    rescale() {
        for (let i = 0; i < this.skills.length; ++i) {
            const skill = this.skills[i].skill;
            skill.rescale();
        }
    }

    assign() {
        const scale = game.renderer.getUiScaleFactor();
        for (let i = 0; i < this.skills.length; ++i) {
            const tSkill = this.skills[i];
            const data = SkillData.Data[i];
            if (tSkill) {
                log.info('#skill1' + i);
                const skill = new Skill(this, i, tSkill.level, data.iconOffset);
                const ix = i % 4,
                    iy = Math.floor(i / 4);
                skill.jqBackground.css({
                    position: 'absolute',
                    left: ix * 26 * scale + 'px',
                    top: iy * 26 * scale + 'px',
                    width: 24 * scale + 'px',
                    height: 24 * scale + 'px',
                    display: 'block'
                });
                this.skills[i].skill = skill;
                // NOTE: reuses skill.jqBackground/jqBody (cached in the Skill
                // constructor for this exact `#skill<i>` / `#skill<i> .skillbody`
                // selector) instead of re-querying the DOM here.
                skill.jqBackground.attr(
                    'title',
                    data.name + ' Lv: ' + tSkill.level
                );
                skill.jqBody.css({
                    'text-align': 'center',
                    color: '#fff',
                    'line-height': 24 * scale + 'px',
                    'font-size': 6 * scale + 'px',
                    'font-weight': 'bold'
                });
                skill.jqBody.html('Lv ' + tSkill.level);
                skill.setLevel(tSkill.level);
            }
        }
    }

    clearHighlight() {
        this.selectedSkill = null;
        for (let i = 0; i < this.skills.length; ++i) {
            if (this.skills[i].skill)
                this.skills[i].skill.jqBody.css('border', '3px solid black');
        }
    }
}

export default class SkillDialog extends Dialog {
    constructor() {
        super(null, '#skillsDialog'); // FIX (conversion): this._super(null, '#skillsDialog') -> super(null, '#skillsDialog')
        this.addClose();
        this.page = new SkillPage(this);

        uiState.shortcutData = null;

        const jqSkillsCloseTargets = $('#skillsCloseButton')
            .add('#skillsDialog')
            .add('#game');
        jqSkillsCloseTargets.on('click', function (event) {
            if (uiState.shortcutData) uiState.shortcutData.parent.clearHighlight();
            uiState.shortcutData = null;
        });
    }

    show() {
        this.page.rescale();
        super.show(); // FIX (conversion): this._super() -> super.show()
    }

    update(datas) {
        // FIX: was `this.page.update(datas)` - SkillPage has no `update` method (only
        // setSkills/setSkill/assign/clear/rescale/clearHighlight), so this threw if ever
        // called. No current caller invokes SkillDialog.update() (real callers use
        // game.skillDialog.page.setSkills()/setSkill() directly), so this was unreachable
        // rather than a live bug - fixed by delegating to setSkills(), the method whose
        // signature (an array of skill exps) matches this method's `datas` param.
        this.page.setSkills(datas);
    }
}
