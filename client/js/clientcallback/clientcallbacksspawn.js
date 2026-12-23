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

// Mixin extracted from clientcallbacks.js: entity spawn/despawn/destroy
// (onSpawnItem, spawnEntity, onSpawnCharacter, onDespawnEntity, onEntityDestroy).
// Applied onto ClientCallbacks.prototype via install*(...) call in clientcallbacks.js; not a standalone class.
import EntityMoving from '../entity/entitymoving/entitymoving.js';
import Item from '../entity/item.js';
import ItemLoot from '../data/itemlootdata.js';
import Mob from '../entity/mob.js';
import NpcStatic from '../entity/npcstatic.js';
import NpcMove from '../entity/npcmove.js';
import NpcData from '../data/npcdata.js';
import Character from '../entity/character/character.js';
import Block from '../entity/block.js';
import MobData from '../data/mobdata.js';
import { game } from '../context.js';
import Types from '../../shared/js/gametypes.js';
import ItemTypes from '../../shared/js/itemtypes.js';
import log from '../log.js';

export function installClientCallbacksSpawn(proto) {
    proto.onSpawnItem = function (data, item) {
        if (!item) return;

        const x = Number(data[5]),
            y = Number(data[6]),
            count = Number(data[8]);

        item.setSprite(game.sprites[item.getSpriteName()]);
        item.wasDropped = true;
        item.setPosition(x, y);
        item.count = parseInt(count);

        game.addItem(item);
        game.updateCursor();
        game.updateCameraEntity(item.id, item);
    };

    // Where a spawn message carries its optional sprite override: right after
    // each type's own fields (see the gameserver's Messages.Spawn).
    // Missing or empty means "draw the kind's own sprite".
    const SPRITE_OVERRIDE_INDEX = {
        [Types.EntityTypes.MOB]: 12,
        [Types.EntityTypes.NODE]: 10,
        [Types.EntityTypes.NPCSTATIC]: 9,
        [Types.EntityTypes.NPCMOVE]: 9,
        [Types.EntityTypes.TRAP]: 9,
        [Types.EntityTypes.BLOCK]: 8
    };

    // Sets a spawned entity's sprite: the server's override if it sent one
    // that exists, otherwise the sprite its kind names in the shared data.
    function setSpawnSprite(entity, data) {
        const index = SPRITE_OVERRIDE_INDEX[entity.type];
        const override = index !== undefined && data.length > index ? data[index] : '';
        if (override) {
            if (game.sprites[override]) {
                entity.setSprite(game.sprites[override]);
                return;
            }
            log.info('Unknown sprite override "' + override + '" for entity ' + entity.id + ', using its kind\'s sprite');
        }
        const spriteName = entity.getSpriteName();
        const sprite = spriteName ? game.sprites[spriteName] : null;
        if (!sprite)
            log.error('No sprite for entity ' + entity.id + ' (type ' + entity.type + ', kind ' + entity.kind + ')', true);
        entity.setSprite(sprite);
    }

    proto.spawnEntity = function (data, entity) {
        const id = Number(data[0]);
        if (id === game.playerId) return;

        // DEBUG-VERIFY (monster teleport bug): if a MOVE/MOVE_PATH for this id was dropped
        // earlier because the entity wasn't known yet (see clientcallbacksmovement.js /
        // game.unknownEntityDrops), compare that dropped destination to where we're spawning
        // it now. A large gap here is the confirmation: the entity's rendered position never
        // caught up to the dropped move, so this spawn is the visible "jump."
        const droppedMove =
            game.unknownEntityDrops && game.unknownEntityDrops[id];
        if (droppedMove) {
            const spawnX = Number(data[5]),
                spawnY = Number(data[6]);
            const dist = Math.hypot(
                spawnX - droppedMove.x,
                spawnY - droppedMove.y
            );
            console.warn(
                '[teleport-debug] entity id=' +
                    id +
                    ' had a dropped ' +
                    droppedMove.source +
                    ' to (' +
                    droppedMove.x +
                    ',' +
                    droppedMove.y +
                    ') ' +
                    (Date.now() - droppedMove.droppedAt) +
                    'ms before spawning at (' +
                    spawnX +
                    ',' +
                    spawnY +
                    ') - distance=' +
                    dist.toFixed(2)
            );
            delete game.unknownEntityDrops[id];
        }

        entity.setPosition(Number(data[5]), Number(data[6]));
        const orientation = Number(data[7]);
        entity.level = Number(data[8]);
        if (data.length > 10 && entity instanceof Character) {
            // FIX: setHpMax() (character.js) unconditionally sets stats.hp = hpMax as well
            // (it's the "just learned the max, default current to full" init path) - calling
            // it after setHp() clobbered the real spawned hp value with the max, so every
            // spawned character/mob visually appeared at full health regardless of the
            // server-sent current hp. Set the max first, then apply the real current hp.
            entity.setHpMax(Number(data[10]));
            entity.setHp(Number(data[9]));
        }
        // A mob's real aggro (its area's "aggro" can override its kind's
        // isAggressive); older servers don't send it, so keep the kind's.
        if (entity.type === Types.EntityTypes.MOB && data.length > 11)
            entity.isAggressive = Number(data[11]) === 1;

        if (entity.type === Types.EntityTypes.PLAYER) {
            entity.setSpriteByIndex(0, Number(data[12]));
            entity.setSpriteByIndex(1, Number(data[13]));
        }
        if (entity.type === Types.EntityTypes.NODE) {
            entity.name = data[3];
            entity.isDying = entity.isDead = false;
            entity.weaponType = data[9];
            setSpawnSprite(entity, data);
            entity.animate('idle_down', entity.idleSpeed);
        }

        if (entity instanceof Mob) {
            entity.name = entity.getSpriteName();
            setSpawnSprite(entity, data);
        } else if (entity instanceof Block) {
            const nameData = data[3].split('-');
            setSpawnSprite(entity, data);
            entity.animate(nameData[1], entity.idleSpeed);
        } else if (entity.type === Types.EntityTypes.TRAP) {
            setSpawnSprite(entity, data);

            // FIX: missing var, was an implicit global in the old non-strict build (silently undefined, so animName
            // was always "on"); under ES module strict mode this threw a ReferenceError, crashing all TRAP spawns.
            // Declared locally to preserve original behavior.
            // FLAG (not fixed): `spriteId` is still never assigned from `data`, so
            // `spriteId === 0` is always false and every trap spawns/animates 'on' regardless
            // of its real armed/disarmed state - trap entities can never visually show as
            // disarmed. Left unresolved rather than guessing which `data[n]` field carries
            // this: unlike the other fields read in this function (level, hp, sprite index),
            // there's no existing read of a trap on/off flag anywhere else in the client to
            // infer the correct index from, and the server-side spawn payload isn't visible
            // from this repo. Confirm the field with whoever owns the gameserver spawn
            // encoding before wiring this up.
            let spriteId;
            const animName = spriteId === 0 ? 'off' : 'on';
            entity.animate(animName, entity.idleSpeed);
        } else if (entity instanceof NpcStatic) {
            setSpawnSprite(entity, data);
            // FIX: NpcMove registered itself here (npcQuestId + game.npc) but
            // NpcStatic never did, so game.getNpcByQuestKind() (used by
            // onQuest -> questSpeech to auto-show the "quest in progress"
            // dialogue) could never find a static NPC. Now that
            // gameserver/js/entity/npcstatic.js's getState() sends
            // npcQuestId as field 8 too (matching NpcMove), mirror the same
            // registration here.
            entity.npcQuestId = Number(data[8]);
            game.npc[entity.id] = entity;
        } else if (entity instanceof NpcMove) {
            setSpawnSprite(entity, data);
            entity.npcQuestId = Number(data[8]);
            game.npc[entity.id] = entity;
        }

        if (entity instanceof EntityMoving && !(entity instanceof Block)) {
            entity.setOrientation(orientation);
            entity.idle(orientation);
        }

        game.addEntity(entity);

        let entityName = entity.name;

        if (!entityName && entity instanceof NpcStatic)
            entityName = NpcData.Kinds[entity.kind].uid;
        if (entity instanceof Item)
            entityName = ItemTypes.KindData[entity.kind].name;

        log.debug(
            'Spawned ' +
                entityName +
                ' (' +
                entity.id +
                ') at ' +
                entity.x +
                ', ' +
                entity.y
        );

        if (entity instanceof Character) {
            entity.onBeforeStep(function () {});

            entity.onStep(function () {});

            entity.onStopPathing(function (x, y) {});

            entity.onRequestPath(function (x, y) {
                const include = [];
                const ignored = [entity], // Always ignore self
                    ignoreTarget = function (target) {
                        ignored.push(target);
                    };

                if (entity.hasTarget()) {
                    ignoreTarget(entity.target);
                } else if (entity.previousTarget) {
                    ignoreTarget(entity.previousTarget);
                }

                const path = game.findPath(entity, x, y, ignored, include);
                if (!game.pathfinder.isValidPath(path)) {
                    try {
                        throw new Error();
                    } catch (err) {
                        console.error('invalidpath: ' + JSON.stringify(path));
                    }
                }
                return path;
            });

            entity.onHasMoved(function (entity) {});
        }

        if (
            entity instanceof Character ||
            entity.type === Types.EntityTypes.NODE
        ) {
            entity.isDead = false;
            entity.isDying = false;

            entity.onRemove(function () {
                const p = game.player;
                if (p.target === entity) {
                    p.disengage();
                }

                log.info(entity.id + ' was removed');

                entity.isDead = true;
                game.removeEntity(entity);
            });

            entity.onDeath(function () {
                const p = game.player;

                if (entity === p) return;

                p.targetIndex = 0;
                log.info(entity.id + ' is dead');

                if (p.target === entity) {
                    p.disengage();
                    clearTimeout(p.attackInterval);
                    p.attackInterval = null;
                }

                entity.isDying = true;
                entity.forceStop();
                entity.freeze = true;
                entity.setSprite(game.sprites['death']);
                entity.animate('death', 150, 1, function () {
                    log.info(entity.id + ' was removed');

                    entity.isDead = true;
                    game.removeEntity(entity);
                });

                if (game.camera.isVisible(entity, 0)) {
                    game.audioManager.playSound(
                        'kill' + Math.floor(Math.random() * 2 + 1)
                    );
                }

                game.updateCursor();
            });
        }
    };

    proto.onSpawnCharacter = function (data, entity) {
        this.spawnEntity(data, entity);
    };

    proto.onDespawnEntity = function (data) {
        if (game.mapIndex !== Number(data[1])) return;

        const entity = game.getEntityById(Number(data[0]));
        if (entity) {
            let entityName;

            if (entity instanceof Mob)
                entityName = MobData.Kinds[entity.kind].name;
            else if (entity instanceof NpcStatic || entity instanceof NpcMove)
                entityName = NpcData.Kinds[entity.kind].name;
            else if (entity instanceof Item) {
                if (ItemTypes.isLootItem(entity.kind))
                    entityName = ItemLoot[entity.kind - 1000].name;
                else entityName = ItemTypes.KindData[entity.kind].name;
            }
            log.info(
                'Despawned ' +
                    entityName +
                    ' (' +
                    entity.id +
                    ') at ' +
                    entity.x +
                    ', ' +
                    entity.y
            );

            if (entity instanceof Item) {
                game.removeItem(entity);
            } else if (entity instanceof Character) {
                entity.die();
            } else if (entity instanceof Block) {
                game.removeEntity(entity);
            } else if (entity.type === Types.EntityTypes.TRAP) {
                game.removeEntity(entity);
            } else if (entity.type === Types.EntityTypes.NODE) {
                game.removeEntity(entity);
            }
            entity.clean();
        }
    };

    proto.onEntityDestroy = function (data) {
        const id = Number(data[0]);
        const entity = game.getEntityById(id);
        if (entity) {
            if (entity instanceof Item) {
                game.removeItem(entity);
            } else {
                game.removeEntity(entity);
            }
            log.debug('Entity was destroyed: ' + entity.id);
        }
    };
}
