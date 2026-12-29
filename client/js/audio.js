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


import Detect from './detect.js';
import log from './log.js';

export default class AudioManager {
    constructor(game) {
        if (game.isMobile || typeof Native !== 'undefined')
            this.enabled = false;
        else this.enabled = true;
        this.extension = 'ogg';
        this.sounds = {};
        this.game = game;
        this.currentMusic = null;
        this.loadedMusic = {
            map0: false,
            map3: false,
            map2: false
        };

        this.loadedSound = {
            loot: false,
            hit1: false,
            hit2: false,
            hurt: false,
            heal: false,
            chat: false,
            revive: false,
            death: false,
            firefox: false,
            achievement: false,
            kill1: false,
            kill2: false,
            noloot: false,
            teleport: false,
            chest: false,
            npc: false,
            'npc-end': false
        };

        if (Detect.isSafari() && Detect.isWindows()) {
            this.enabled = false; // Disable audio on Safari Windows
        }
    }

    toggle(enabled) {
        this.enabled = enabled;
        if (this.enabled) {
            if (this.currentMusic) {
                this.resetMusic(this.currentMusic);
            }
        } else {
            this.stopMusic(this.currentMusic);
        }
        return this.enabled;
    }

    load(basePath, name, loaded_callback, channels) {
        const path = basePath + name + '.' + this.extension,
            sound = document.createElement('audio'),
            self = this;

        sound.addEventListener(
            'canplaythrough',
            function onCanPlayThrough(e) {
                this.removeEventListener(
                    'canplaythrough',
                    onCanPlayThrough,
                    false
                );
                log.debug(path + ' is ready to play.');
                if (loaded_callback) {
                    loaded_callback();
                }
            },
            false
        );
        sound.addEventListener(
            'error',
            function (e) {
                log.error('Error: ' + path + ' could not be loaded.');
                self.sounds[name] = null;
            },
            false
        );

        sound.preload = 'auto';
        sound.autobuffer = true;
        sound.src = path;
        sound.load();

        this.sounds[name] = [sound];
        for (let i = 1; i < channels; i++) {
            self.sounds[name].push(sound.cloneNode(true));
        }
    }

    loadSound(name, handleLoaded) {
        this.load('audio/sounds/', name, handleLoaded, 4);
    }

    loadMusic(name, handleLoaded) {
        this.load('audio/music/', name, handleLoaded, 1);
        const music = this.sounds[name][0];
        music.loop = true;
        music.addEventListener(
            'ended',
            function () {
                music.play();
            },
            false
        );
    }

    getSound(name) {
        if (!this.sounds[name]) {
            return null;
        }
        let sound = this.sounds[name].find(function (sound) {
            return sound.ended || sound.paused;
        });
        if (sound && sound.ended) {
            sound.currentTime = 0;
        } else {
            sound = this.sounds[name][0];
        }
        return sound;
    }

    playSound(name) {
        if (this.enabled) {
            if (name in this.loadedSound && this.loadedSound[name] === false) {
                this.loadSound(name);
                this.loadedSound[name] = true;
            }
            const sound = this.getSound(name);
            if (sound) {
                sound.play();
            }
        }
    }

    // TODO: music by area. The maps have no data for it yet.
    getSurroundingMusic(entity) {
        return null; // TEMP
    }

    updateMusic() {
        if (this.enabled) {
            const music = this.getSurroundingMusic(this.game.player);

            if (music) {
                if (!this.isCurrentMusic(music)) {
                    if (this.currentMusic) {
                        this.fadeOutCurrentMusic();
                    }
                    this.playMusic(music);
                }
            } else {
                this.fadeOutCurrentMusic();
            }
        } else {
            this.fadeOutCurrentMusic();
        }
    }

    isCurrentMusic(music) {
        return this.currentMusic && music.name === this.currentMusic.name;
    }

    playMusic(music) {
        if (
            music.name in this.loadedMusic &&
            this.loadedMusic[music.name] === false
        ) {
            this.loadMusic(music.name);
            this.loadedMusic[music.name] = true;
        }
        if (this.enabled && music && music.sound) {
            if (music.sound.fadingOut) {
                this.fadeInMusic(music);
            } else {
                music.sound.volume = 0.75;
                music.sound.play();
            }
            this.currentMusic = music;
        }
    }

    resetMusic(music) {
        if (music && music.sound && music.sound.readyState > 0) {
            music.sound.pause();
            music.sound.currentTime = 0;
            music.sound.play();
        }
    }

    stopMusic(music) {
        if (music && music.sound && music.sound.readyState > 0) {
            music.sound.pause();
            music.sound.currentTime = 0;
        }
    }

    fadeOutMusic(music, ended_callback) {
        const self = this;
        if (music && !music.sound.fadingOut) {
            this.clearFadeIn(music);
            music.sound.fadingOut = setInterval(function () {
                const step = 0.02;
                const volume = music.sound.volume - step;

                if (self.enabled && volume >= step) {
                    music.sound.volume = volume;
                } else {
                    music.sound.volume = 0;
                    self.clearFadeOut(music);
                    ended_callback(music);
                }
            }, 50);
        }
    }

    fadeInMusic(music) {
        const self = this;
        if (music && !music.sound.fadingIn) {
            this.clearFadeOut(music);
            music.sound.fadingIn = setInterval(function () {
                const step = 0.01;
                const volume = music.sound.volume + step;

                if (self.enabled && volume < 0.75 - step) {
                    music.sound.volume = volume;
                } else {
                    music.sound.volume = 0.75;
                    self.clearFadeIn(music);
                }
            }, 30);
        }
    }

    clearFadeOut(music) {
        if (music.sound.fadingOut) {
            clearInterval(music.sound.fadingOut);
            music.sound.fadingOut = null;
        }
    }

    clearFadeIn(music) {
        if (music.sound.fadingIn) {
            clearInterval(music.sound.fadingIn);
            music.sound.fadingIn = null;
        }
    }

    fadeOutCurrentMusic() {
        const self = this;
        if (this.currentMusic) {
            this.fadeOutMusic(this.currentMusic, function (music) {
                self.resetMusic(music);
            });
            this.currentMusic = null;
        }
    }
}
