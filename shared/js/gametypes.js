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

/* global bootKind, _, exports, module, Types */

const EventType = {
    KILLMOB: 1,
    LOOTITEM: 2,
    KILLPLAYER: 3,
    DAMAGE: 4,
    USE_NODE: 5,
    HARVEST: 6,
    // Went up a base level: object { level, prevLevel }, count = levels
    // gained (gameserver playerprogression.js levelUp()).
    LEVELUP: 7
};

const QuestType = {
    KILLMOBKIND: 1,
    GETITEMKIND: 2,
    // (3 and 4 are not used)
    USENODE: 5,
    // Gain a level (EventType.LEVELUP -> taskhandler.js ->
    // playerquests.js questAboutLevelUp()).
    LEVELUP: 6
};

const QuestStatus = {
    STARTED: 0,
    INPROGRESS: 1,
    COMPLETE: 2
};

const InventoryMode = {
    MODE_NORMAL: 0,
    MODE_SELL: 1,
    MODE_REPAIR: 2,
    MODE_ENCHANT: 3,
    MODE_BANK: 4,
    MODE_AUCTION: 5
};

const SkillEffects = {
    SkillType: {
        SELF: 0,
        TARGET: 1,
        ATTACK: 2
    },
    TargetType: {
        SELF: 0,
        ENEMY: 1,
        PLAYER_AOE: 2,
        ENEMY_AOE: 3
    },
    EffectStat: {
        HP: 0,
        EP: 1,
        ATTACK: 2,
        DEFENSE: 3,
        DAMAGE: 4,
        FREEZE: 5,
        MOVESPEED: 6
    }
};

const Types = {
    UserMessages: {
        CU_CONNECT_USER: 1,
        CU_CREATE_USER: 2,
        CU_LOGIN_USER: 3,
        CU_CREATE_PLAYER: 4,
        CU_LOGIN_PLAYER: 5,
        CU_REMOVE_USER: 6,
        // [newHash] from the clients' change-password window on the character-select
        // screen, once logged in (userserver/js/user.js handleChangePassword).
        CU_CHANGE_PASSWORD: 7,
        // [username, email] from the clients' forgot-password window, before logging
        // in (userserver/js/user.js handleForgotPassword).
        CU_FORGOT_PASSWORD: 8,
        // [email] ('' clears it) from the clients' settings window, once logged in
        // (userserver/js/user.js handleUpdateEmail).
        CU_UPDATE_EMAIL: 9,
        // [guestUsername, hash] from the clients' PLAY AS GUEST button, before logging in
        // (userserver/js/user.js handleCreateGuest). The client makes up the guest
        // username ("guest" + 8 lowercase letters/digits) and a random password, keeps
        // both on the device, and logs in with them like any account afterwards.
        CU_CREATE_GUEST: 10,
        // [username, hash, email] from the clients' SAVE ACCOUNT window, once logged in
        // to a guest account (userserver/js/user.js handleUpgradeGuest): renames the guest
        // account and gives it a real password. Answered with 'guestupgraded'.
        CU_UPGRADE_GUEST: 11,
        // [email] ('' = just make a link) from the clients' invite window, once logged
        // in to a non-guest account (userserver/js/user.js handleSendInvite). Answered
        // 'invitesent' [code, link, invitesLeftThisHour, mailed 0/1], or 'invitelimit'
        // [minutes], 'inviteguest', 'inviteself', 'invalidemail', 'invitefail'.
        // CU_CREATE_USER and CU_UPGRADE_GUEST take the invite code as an optional
        // 4th field (see userserver/js/invites.js).
        CU_SEND_INVITE: 12,
        // [username, token] from the clients' CONTINUE button: logs in with a remember-me
        // token instead of the password (userserver/js/user.js handleLoginToken). Answered
        // like a login, or 'invalidtoken' (expired, revoked or unknown - log in again).
        CU_LOGIN_TOKEN: 13,
        // [] once logged in to a non-guest account with "Remember" ticked: asks for a
        // remember-me token (user.js handleMakeLoginToken). Answered 'logintoken' [token].
        // Tokens last 60 days from their last use and are revoked when the password
        // changes or is reset.
        CU_MAKE_LOGIN_TOKEN: 14,
        // [CrazyGames user token, create 0/1] from the Godot client's CrazyGames
        // build: logs in to the account linked to that CrazyGames user (or, with
        // create = 1, makes and links a new one). userserver/js/user/crazygames.js.
        CU_LOGIN_CRAZYGAMES: 15,
        // [CrazyGames user token], once logged in: links this account to that
        // CrazyGames user (a guest account made before the player signed in to
        // CrazyGames). Answered 'cglinked' / 'cglinkfail' / 'cginvalid'.
        CU_LINK_CRAZYGAMES: 16,

        UC_WORLD_READY: 101,
        UC_WORLDS: 102,
        UC_VERSION: 103,
        UC_PLAYER_SUM: 104,
        UC_ERROR: 105,
        // [email, isGuest, inviteRewardGems] -- the logged-in account's saved e-mail
        // ('' if none) and 1 if it is a guest account (0 otherwise), sent with the player
        // list after login so the settings window can show it and guests get the SAVE
        // ACCOUNT button; and the gems a friend joining from an invite earns (invite window).
        UC_USER_INFO: 106,
        // userserver -> client after a login: one-time notices for the account
        // (e.g. its username or a character was renamed); [text, ...]
        UC_NOTICE: 107,

        WU_CONNECT_WORLD: 501,
        WU_GAMESERVER_INFO: 502,
        WU_PLAYER_LOADED: 503,
        WU_SAVE_PLAYER_AUCTIONS: 504,
        WU_SAVE_PLAYER_LOOKS: 505,
        WU_SAVE_PLAYERS_LIST: 506,
        WU_SAVE_PLAYER_DATA: 507,
        WU_PLAYER_LOGGED_IN: 508,
        WU_SAVE_USER_BANS: 509,
        WU_ADD_PLAYER_GOLD: 510,
        WU_UPDATE_PLAYER_COUNT: 511,
        // gameserver -> userserver: every guild on this world as one JSON
        // string (gameserver/js/world/guildmanager.js); [json]
        WU_SAVE_GUILDS: 512,
        // gameserver -> userserver: sent straight after the save messages
        // that answer a UW_WORLD_SAVE, so the userserver knows every one of
        // them has arrived (messages on the link stay in order); []
        WU_WORLD_SAVE_DONE: 513,
        // gameserver -> userserver: the gameserver is shutting down on its own
        // (Ctrl+C / a signal) and asks for a confirmed save: the userserver runs
        // its normal UW_WORLD_SAVE and answers UW_WORLD_SAVED when done; []
        WU_WORLD_SAVE_REQUEST: 514,
        // gameserver -> userserver: this player's connection was lost; they stay
        // in the world for a while and can come back to it (gameserver
        // js/net/linger.js); [username, playerName]
        WU_PLAYER_LOST: 515,
        // gameserver -> userserver: answer to UW_PLAYER_REJOIN when the player
        // has left the world after all; [username, playerName]
        WU_REJOIN_FAILED: 516,

        UW_LOAD_PLAYER_AUCTIONS: 601,
        UW_LOAD_PLAYER_LOOKS: 602,
        // userserver -> gameserver: save everything now; [] or, when the
        // userserver is shutting down and this is the last save, [1]
        UW_WORLD_SAVE: 603,
        UW_WORLD_CLOSE: 604,
        UW_LOAD_PLAYER_DATA: 605,
        UW_LOAD_USER_BANS: 606,
        // userserver -> gameserver: WU_GAMESERVER_INFO password rejected;
        // the userserver disconnects right after sending this.
        UW_AUTH_FAILED: 607,
        // userserver -> gameserver: player rankings rebuilt from the database
        // every few minutes (userserver/js/leaderboard.js);
        // [[name, exp, pk, pd, [achievement totals]], ...]
        UW_LEADERBOARD: 608,
        // userserver -> gameserver: this world's saved guilds, sent once the
        // gameserver has authenticated; [json] ('' when none saved yet)
        UW_LOAD_GUILDS: 609,
        // userserver -> gameserver: characters deleted with their account, so
        // their guild places can be freed; [[playerName, ...]]
        UW_PLAYERS_DELETED: 610,
        // userserver -> gameserver: answer to WU_WORLD_SAVE_REQUEST once every
        // database write for that save has finished ([1]), or after the
        // userserver gave up waiting ([0]).
        UW_WORLD_SAVED: 611,
        // userserver -> gameserver: this account is in game on another world, so
        // disconnect it here; [username]
        UW_KICK_USER: 612,
        // userserver -> gameserver: a lost player's account has logged in again:
        // keep them in the world while they pick their character; [username]
        UW_PLAYER_HOLD: 613,
        // userserver -> gameserver: let a lost player back into the world with
        // this one-time key; answered with WU_PLAYER_LOADED or WU_REJOIN_FAILED;
        // [username, playerName, key]
        UW_PLAYER_REJOIN: 614
    },

    Messages: {
        BI_SYNCTIME: 200,

        CW_LOGIN_PLAYER: 201,
        CW_ITEMSLOT: 202,
        CW_APPEARANCEUNLOCK: 203,
        CW_ATTACK: 204,
        CW_AUCTIONBUY: 205,
        CW_AUCTIONDELETE: 206,
        CW_AUCTIONOPEN: 207,
        CW_AUCTIONSELL: 208,
        CW_BANKRETRIEVE: 209,
        CW_BANKSTORE: 210,
        CW_CHAT: 211,
        CW_COLOR_TINT: 212,
        CW_BLOCK_MODIFY: 213,
        CW_GOLD: 214,
        CW_PARTY: 215,
        CW_HARVEST: 216,
        CW_USE_NODE: 217,
        CW_LOOKUPDATE: 218,
        CW_LOOT: 219,
        CW_MOVE: 220,
        CW_MOVEPATH: 221,
        CW_QUEST: 222,
        CW_STATADD: 223,
        CW_STOREBUY: 224,
        CW_STORE_MODITEM: 225,
        CW_STORESELL: 226,
        CW_TALKTONPC: 227,
        CW_CRAFT: 228,
        CW_TELEPORT_MAP: 229,
        CW_WHO: 230,
        CW_SKILL: 231,
        CW_SHORTCUT: 232,
        CW_REQUEST: 233,
        CW_CONFIG: 234,
        // client data updates (gameserver/js/net/clientdata.js): hello / one-file request
        CW_CLIENTDATA: 235,
        // guilds (gameserver/js/packets/guildhandler.js): [action, text|null, number]
        // 1 create [name], 2 invite [player], 3 reply [null, 1 yes | 0 no],
        // 4 leave, 5 kick [player], 6 leader [player], 7 chat [message]
        CW_GUILD: 236,

        WC_ERROR: 300,
        WC_PLAYER: 301,
        WC_ACHIEVEMENT: 302,
        WC_AUCTIONOPEN: 303,
        WC_ITEMSLOT: 304,
        WC_CHANGEPOINTS: 305,
        WC_CHAT: 306,
        WC_COLOR_TINT: 307,
        WC_DAMAGE: 308,
        WC_DESPAWN: 309,
        //    WC_SWAPSPRITE: 310, // removed WC_SET_SPRITE replacement.
        WC_APPEARANCE: 311,
        WC_GOLD: 312,
        WC_PARTY: 313,
        WC_PLAYERINFO: 314,
        WC_ITEMLEVELUP: 315,
        WC_STAT: 316,
        WC_LEVELUP: 317,
        WC_LIST: 318,
        //      WC_LOOKS: 319, // removed WC_SET_SPRITE replacement.
        WC_LOG: 320,
        WC_HARVEST: 321,
        WC_MOVE: 322,
        WC_MOVEPATH: 323,
        WC_NOTIFY: 324,
        WC_QUEST: 325,
        WC_SKILLEFFECTS: 326,
        WC_SKILLLOAD: 327,
        WC_SPAWN: 328,
        WC_SPEECH: 329,
        WC_STATINFO: 330,
        WC_TELEPORT_MAP: 331,
        WC_SKILL_XP: 332,
        WC_SET_SPRITE: 334,
        WC_SET_ANIMATION: 335,
        WC_BLOCK_MODIFY: 336,
        WC_VERSION: 338,
        // client data updates pushed by the game server (gameserver/js/net/clientdata.js)
        WC_CLIENTDATA: 339,
        WC_SKILL_CAST: 340,
        // rankings, the reply to CW_REQUEST 4 (gameserver/js/world/leaderboard.js)
        WC_LEADERBOARD: 341,
        // guilds: [1, guildId, guildName, name, online(0|1), ...] member list
        // (leader first; guildId 0 = not in a guild), [2, guildId, guildName,
        // inviterName] invite, [3, senderName, message] guild chat
        WC_GUILD: 342,
        // daily tasks (gameserver/js/world/dailytasks.js): [secondsUntilReset,
        // [[kind, target, progress, xp, gold], ...]] -- at login, as tasks move,
        // and as the reply to CW_REQUEST 5
        WC_DAILY_TASKS: 343,
        // the main story (gameserver/js/quests/storyline.js): [1, mode, chapter,
        // chapters, chapterId, npcsDone, npcs, npcQuestId, npcKey, npcName, level,
        // [[x, y], ...], town(0|1)] where the player stands; [2, chapter, chapterId, gold] a
        // finished chapter's reward
        WC_STORY: 344
    },

    Orientations: {
        NONE: 0,
        UP: 1,
        DOWN: 2,
        LEFT: 3,
        RIGHT: 4
    },

    EntityTypes: {
        NONE: 0,
        PLAYER: 1,
        MOB: 2,
        ITEM: 3,
        ITEMLOOT: 4,
        NPCSTATIC: 5,
        NPCMOVE: 6,
        BLOCK: 8,
        TRAP: 9,
        NODE: 10
    },

    Keys: {
        ENTER: 13,
        ESCAPE: 27,
        UP: 38,
        DOWN: 40,
        LEFT: 37,
        RIGHT: 39,
        W: 87,
        A: 65,
        S: 83,
        D: 68,
        SPACE: 32,
        I: 73,
        H: 72,
        M: 77,
        P: 80,
        T: 84,
        Y: 89,
        KEYPAD_4: 100,
        KEYPAD_6: 102,
        KEYPAD_8: 104,
        KEYPAD_2: 98,
        KEY_0: 48,
        KEY_1: 49,
        KEY_2: 50,
        KEY_3: 51,
        KEY_4: 52,
        KEY_5: 53,
        KEY_6: 54,
        KEY_7: 55,
        KEY_8: 56,
        KEY_9: 57
    },

    Skills: {
        BLOODSUCKING: 1,
        RECOVERHEALTH: 2,
        HEALANDHEAL: 3,
        AVOIDATTACK: 4,
        ADDEXPERIENCE: 5,
        ATTACKWITHBLOOD: 6,
        CRITICALATTACK: 7,
        CRITICALRATIO: 8
    },

    PlayerClass: {
        FIGHTER: 0,
        ARCHER: 1,
        DEFENDER: 2,
        MAGE: 3
    },

    PlayerState: {
        Roaming: 0,
        Moving: 1,
        Following: 2,
        Aggro: 3,
        Hurting: 4,
        GettingItems: 5,
        FollowPlayer: 6
    }
};

// FIX: removed `const EntityTypes = Types.EntityTypes;` -- declared but
// never read anywhere else in this file (not exported, not referenced
// again); every actual usage elsewhere in the codebase already goes
// through `Types.EntityTypes` directly. Dead code.

Types.expForLevel = [];
Types.defenseExp = [];
Types.attackExp = [];
Types.moveExp = [];
Types.skillExp = [];
Types.weaponExp = [];

Types.expForLevel[0] = 0;
Types.defenseExp[0] = 0;
Types.attackExp[0] = 0;
Types.moveExp[0] = 0;
Types.skillExp[0] = 0;
Types.weaponExp[0] = 0;

// FIX: was `console.info(\`level_${i}=${points}\`)` inside this loop --
// this file loads once at module-init time in every process that imports
// it (gameserver, userserver, AND the client), so this printed 49 lines
// unconditionally on every server startup and every single page load in
// every player's browser console, with no functional purpose (the
// computed value is only ever used via the Types.*Exp[] arrays built
// right below it). Removed as debug residue.
for (let i = 1; i < 50; i++) {
    const points = Math.floor(i * 280 * Math.pow(1.8, i / 4));
    Types.expForLevel[i] = points;
    Types.defenseExp[i] = points * 10 + 50;
    Types.attackExp[i] = points * 10 + 50;
    Types.moveExp[i] = points * 5 + 20;
    Types.skillExp[i] = ~~(points / 1.5);
    Types.weaponExp[i] = points * 10 + 50;
}

// PERF: these five functions all used to loop `i < 200`, but every backing
// array (expForLevel/attackExp/defenseExp/moveExp/weaponExp) is only ever
// populated for indices 1-49 (see the build loop above). For any exp value
// at or above the level-49 threshold, `Types.*Exp[i]` is `undefined` for
// i >= 50, and `exp < undefined` is always false in JS -- so the loop never
// finds a match there and always ran out to i=199 before falling through to
// `return 50`, instead of stopping at i=49 where the real data ends. Same
// return value either way (both paths hit `return 50`), just up to 4x more
// wasted iterations per call. getAttackLevel()/getDefenseLevel() in
// particular are called from the combat damage-calculation path
// (entity/player/playercombat.js) and the XP-gain flow
// (entity/player/playerprogression.js, which calls each twice per hit --
// once before, once after adding XP) -- i.e. at least twice per combat hit,
// for every player, every attack. Tightened to the real data range.
Types.getLevel = (exp) => {
    if (typeof exp === 'undefined' || exp == 0) return 1;
    for (let i = 1; i < 50; i++) {
        if (exp < Types.expForLevel[i]) {
            return i;
        }
    }
    return 50;
};

Types.getAttackLevel = (exp) => {
    if (exp == 0) return 1;
    for (let i = 1; i < 50; i++) {
        if (exp < Types.attackExp[i]) {
            return i;
        }
    }
    return 50;
};

Types.getDefenseLevel = (exp) => {
    if (exp == 0) return 1;
    for (let i = 1; i < 50; i++) {
        if (exp < Types.defenseExp[i]) {
            return i;
        }
    }
    return 50;
};

Types.getMoveLevel = (exp) => {
    if (exp == 0) return 1;
    for (let i = 1; i < 50; i++) {
        if (exp < Types.moveExp[i]) {
            return i;
        }
    }
    return 50;
};

Types.getWeaponLevel = (exp) => {
    if (exp == 0) return 1;
    for (let i = 1; i < 50; i++) {
        if (exp < Types.weaponExp[i]) {
            return i;
        }
    }
    return 50;
};

// Skills (logging, mining and the skill-dialog abilities) cap at this level.
// Keep in sync with PlayerData.SKILL_MAX_LEVEL in
// godot-client/scripts/world/player_data.gd.
Types.skillMaxLevel = 10;

// Was `i < 10` ... `return 20`, so a skill went 1-9 and then jumped
// straight to 20 once XP passed skillExp[9]. Now tops out at skillMaxLevel.
Types.getSkillLevel = (exp, level = 1) => {
    if (typeof exp === 'undefined' || exp == 0) return 1;
    for (let i = level; i < Types.skillMaxLevel; i++) {
        if (exp < Types.skillExp[i]) {
            return i;
        }
    }
    return Types.skillMaxLevel;
};

// STAT POINTS
// Below STAT_POINTS_LEVEL every level-up adds 2 to each of the five stats
// automatically (10 points). From STAT_POINTS_LEVEL on, every level-up gives
// STAT_FREE_POINTS_PER_LEVEL free points instead, which the player spends in
// MENU >> PLAYER (CW_STATADD). Used by the gameserver (playerprogression.js levelUp(),
// playerpersistence.js _loadPStats()) and the userserver xplevels migration.
Types.STAT_POINTS_LEVEL = 5;
Types.STAT_FREE_POINTS_PER_LEVEL = 5;

// Stat points gained on reaching `newLevel`.
Types.statPointsForLevelUp = (newLevel) =>
    newLevel < Types.STAT_POINTS_LEVEL ? 10 : Types.STAT_FREE_POINTS_PER_LEVEL;

// Total of all six stat fields (attack, defense, health, energy, luck, free)
// a character of level `lvl` must have.
Types.statTotalForLevel = (lvl) => {
    lvl = Math.max(1, parseInt(lvl, 10) || 1);
    const autoLevels = Types.STAT_POINTS_LEVEL - 1;
    if (lvl <= autoLevels) return lvl * 10;
    return autoLevels * 10 + Types.STAT_FREE_POINTS_PER_LEVEL * (lvl - autoLevels);
};

// Default stat layout for level `lvl`: [attack, defense, health, energy,
// luck, free] -- the auto-assigned stats from the levels below
// STAT_POINTS_LEVEL, with everything after that as free points.
Types.defaultStatsForLevel = (lvl) => {
    lvl = Math.max(1, parseInt(lvl, 10) || 1);
    const auto = 2 * Math.min(lvl, Types.STAT_POINTS_LEVEL - 1);
    const free = Types.statTotalForLevel(lvl) - 5 * auto;
    return [auto, auto, auto, auto, auto, free];
};

Types.isPlayer = (kind) => kind === 1 || kind === 222;

Types.getOrientationAsString = (orientation) => {
    switch (orientation) {
        case Types.Orientations.LEFT:
            return 'left';
        case Types.Orientations.RIGHT:
            return 'right';
        case Types.Orientations.UP:
            return 'up';
        case Types.Orientations.DOWN:
            return 'down';
    }
};

Types.getMessageTypeAsString = (type) => {
    let typeName;
    // Plain loop rather than underscore's _.each: this file is also loaded by
    // the servers, which no longer put `_` on the global object.
    for (const name in Types.Messages) {
        if (Types.Messages[name] === type) {
            typeName = name;
        }
    }
    if (!typeName) {
        typeName = 'UNKNOWN';
    }
    return typeName;
};

// Default time (ms) each line of NPC dialogue / quest speech stays on screen.
// The gameserver only sends a delay when it differs from this, so the server
// and every client must agree on it (godot-client/scripts/core/types.gd
// mirrors it as DIALOGUE_DELAY_DEFAULT).
Types.DIALOGUE_DELAY_DEFAULT = 5000;

Types.EventType = EventType;
Types.QuestType = QuestType;
Types.QuestStatus = QuestStatus;
Types.InventoryMode = InventoryMode;
Types.SkillEffects = SkillEffects;

export default Types;
