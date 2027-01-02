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

import Dialog from '../dialog/dialog.js';
import TabPage from '../ui/tabpage.js';
import SkillData from '../data/skilldata.js';
import { game } from '../context.js';
import uiState from '../uistate.js';
import Types from '../../shared/js/gametypes.js';
import log from '../log.js';

class Skill {
    constructor(parent, i, exp, position) {
        const id = (this.id = '#skill' + i);
        this.jqBackground = $(id);
        this.jqBody = $(id + ' .skillbody');
        this.jqCooltime = $(id + ' .skillcd');
        this.levels = [];
        this.parent = parent;

        this.index = i;

        const data = (this.data = SkillData.Data[i]);
        this.cooldownDuration = data.recharge ? data.recharge : 2000;
        log.info(i + ' = ' + JSON.stringify(data));

        this.position = position;
        this.scale = game.renderer.getUiScaleFactor();

        const self = this;

        const fnSelectSkill = function (index) {
            self.parent.clearHighlight();
            self.parent.selectedSkill = self;
            self.jqBody.css('border', self.scale + 'px solid #f00');
            self.showDetail();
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

        // A new Skill is made for the same element each time the skills are set, so take off the
        // last one's handlers.
        this.jqBody.off('dragstart').bind('dragstart', function (event) {
            fnSelectSkill($(this).data('skillIndex'));
            log.info('Began DragStart.');
        });

        this.jqBody.off('click').on('click', function (event) {
            clickSkill($(this).data('skillIndex'));
            event.stopPropagation();
        });

        this.rescale();
        this.setExp(exp);
    }

    showDetail() {
        const { data, level } = this;
        const detail = data.detail
            .replace('[l]', level)
            .replace('[u]', data.baseLevel + data.perLevel * level);
        this.parent.jqSkillDetail.html(detail + '<br>' + Types.getSkillProgress(this.exp));
    }

    // Its level and how far it is to the next, as the server last said.
    setExp(exp) {
        this.exp = exp;
        this.setLevel(Types.getSkillLevel(exp));
        this.jqBody.html('Lv ' + this.level);
        this.jqBackground.attr(
            'title',
            this.data.name + ' Lv: ' + this.level + ' (' + Types.getSkillProgress(exp) + ')'
        );
        if (this.parent.selectedSkill === this) this.showDetail();
    }

    cooldownStart() {
        this.cooltime = Date.now();
        clearInterval(this.cooltimeHandle); // (each shortcut slot with the skill starts it)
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
        super(parent, '#frameSkillsPage');
        this.skills = [];
        this.selectedSkill = null;
        this.jqSkillDetail = $('#skillDetail');
        this.buildSlots();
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
            this.skills[i] = { exp: skillExps[i], skill: null };
        }
        this.assign();
    }
    setSkill(index, exp) {
        const tSkill = this.skills[index];
        if (!tSkill) return;
        tSkill.exp = exp;
        if (tSkill.skill) tSkill.skill.setExp(exp);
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
                tSkill.skill.jqBackground.attr('title', '');
                tSkill.skill.jqBackground.html('');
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
                const skill = new Skill(this, i, tSkill.exp, data.iconOffset);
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
                skill.jqBody.css({
                    'text-align': 'center',
                    color: '#fff',
                    'line-height': 24 * scale + 'px',
                    'font-size': 6 * scale + 'px',
                    'font-weight': 'bold'
                });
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
        super(null, '#skillsDialog');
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
        super.show();
    }

    update(datas) {
        this.page.setSkills(datas);
    }
}
