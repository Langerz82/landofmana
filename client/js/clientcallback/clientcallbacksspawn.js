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

// Entity spawn/despawn/destroy (onSpawnItem, spawnEntity, onSpawnCharacter, onDespawnEntity). Added
// to ClientCallbacks.prototype by clientcallbacks.js.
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
            log.debug(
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
            // setHpMax() also fills hp up to the maximum, so the real hp comes after it.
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

            // spriteId is never set: the spawn message has no on/off state for traps that we know
            // of, so every trap shows as 'on'.
            let spriteId;
            const animName = spriteId === 0 ? 'off' : 'on';
            entity.animate(animName, entity.idleSpeed);
        } else if (entity instanceof NpcStatic) {
            setSpawnSprite(entity, data);
            // game.getNpcByQuestKind() finds NPCs by this, to show the "quest in progress"
            // dialogue.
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
            // Only for the log. Moving NPCs aren't in the data, but have a name.
            let data;
            if (entity instanceof Mob) data = MobData.Kinds[entity.kind];
            else if (entity instanceof NpcStatic) data = NpcData.Kinds[entity.kind];
            else if (entity instanceof Item) {
                if (ItemTypes.isLootItem(entity.kind))
                    data = ItemLoot[entity.kind - 1000];
                else data = ItemTypes.KindData[entity.kind];
            }
            const entityName = data?.name || entity.name;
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
        }
    };
}
