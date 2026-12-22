// This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2023-2026 Joshua Langley and contributors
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

// Invite a friend: a logged-in (non-guest) player asks for an invite -- with
// or without a friend's e-mail -- and gets a one-time invite code and link
// (user/accounthandler.js handleSendInvite). When a new account is created with that code
// (CU_CREATE_USER, or SAVE ACCOUNT on a guest account -- CU_UPGRADE_GUEST),
// the inviter is credited INVITE_REWARD_GEMS gems.
//
// Rules:
//   - At most invites_per_hour (default 5) invites per account in any
//     rolling hour (Redis sorted set invlog:<username>, redis.js
//     reserveInviteSlot) -- so the server restarting doesn't reset it.
//   - Each code works once (redis.js takeInvite reads and deletes it in one
//     MULTI) and expires after invite_expire_days (default 14).
//   - Guest accounts can't invite (SAVE ACCOUNT first), and a guest account
//     made with a code only pays out when it's saved as a real account --
//     the same rule as the free new-account gems, so PLAY AS GUEST can't be
//     used to farm them.
//   - No reward when the new account signs up from an IP address the
//     inviter's own account has logged in from (u:<inviter> "ipAddresses"),
//     so one person can't invite themselves. The code is still used up and
//     the inviter gets a notice saying why.
//
// The gems are staged in the inviter's "gemsoffline" field (redis.js
// addUserGemsOffline), the same way admin gem credits work, and land in the
// account at its next login along with a notice -- safe even when the
// inviter is in game right now (the game server's own saves of "gems" can't
// overwrite a staged credit).
//
// config.json (all optional):
//   invite_url            page the invite link points at, e.g.
//                         "https://www.landofmana.com/play/index.html"
//   invites_per_hour      default 5
//   invite_reward_gems    default 1000
//   invite_expire_days    default 14


import crypto from 'crypto';
import { mailConfigured, sendMail } from './mailer.js';
import { DBLogic, MainConfig } from '../core/context.js';

const DEFAULT_INVITE_URL = 'https://www.landofmana.com/play/index.html';
const INVITE_WINDOW_MS = 60 * 60 * 1000;

// No 0/O/1/I/L, so a code read out loud or typed from a screenshot works.
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LEN = 10;
export const INVITE_CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/;

const cfg = () =>
    typeof MainConfig !== 'undefined' && MainConfig ? MainConfig : {};

const cfgNumber = (key, fallback, min) => {
    const v = Number(cfg()[key]);
    return Number.isFinite(v) && v >= min ? Math.floor(v) : fallback;
};

export const invitesPerHour = () => cfgNumber('invites_per_hour', 5, 1);
export const inviteRewardGems = () => cfgNumber('invite_reward_gems', 1000, 0);
// Level a character on the invited account must reach before the inviter is
// paid ("invite_reward_level" in config.json). The client text in
// shared/data/lang.json (INVITE_INFO) says level 10 -- change both together.
export const inviteRewardLevel = () => cfgNumber('invite_reward_level', 10, 1);
const inviteExpireDays = () => cfgNumber('invite_expire_days', 14, 1);

const serverName = () => cfg().server_name || 'Land of Mana';

export function inviteLink(code) {
    const base = String(cfg().invite_url || DEFAULT_INVITE_URL);
    return base + (base.includes('?') ? '&' : '?') + 'invite=' + code;
}

// Upper-cases and strips spaces/dashes, so "abcd-efgh 23" style typing works.
// Returns '' if it isn't a well-formed code.
export function normalizeInviteCode(raw) {
    if (typeof raw !== 'string') return '';
    const code = raw.replace(/[\s-]/g, '').toUpperCase();
    return INVITE_CODE_RE.test(code) ? code : '';
}

function makeCode() {
    const bytes = crypto.randomBytes(INVITE_CODE_LEN);
    let code = '';
    for (let i = 0; i < INVITE_CODE_LEN; ++i) {
        code += CODE_CHARS[bytes[i] % CODE_CHARS.length];
    }
    return code;
}

function inviteEmailText(inviter, code) {
    return (
        'Hello,\n\n' +
        inviter + ' has invited you to play ' + serverName() +
        ', a free online RPG you can play in your browser.\n\n' +
        'Create your account here:\n' + inviteLink(code) + '\n\n' +
        'Or enter this invite code when you create your account: ' + code + '\n\n' +
        'The invite works once and expires in ' + inviteExpireDays() + ' days.\n\n' +
        'If you do not know ' + inviter + ', you can ignore this e-mail.\n'
    );
}

// Creates an invite for `inviter` (a logged-in, non-guest account).
// email: '' for a link only, or an already-validated address to e-mail it to.
// done(err, result):
//   err 'invitelimit' -> result { minutes } until the next invite is allowed
//   err 'invitefail'  -> the invite couldn't be saved
//   null              -> result { code, link, left, mailed }
export function createInvite(inviter, email, done) {
    const code = makeCode();
    const limit = invitesPerHour();
    const now = Date.now();
    DBLogic.reserveInviteSlot(inviter, now, INVITE_WINDOW_MS, limit, code, (allowed, count, oldest) => {
        if (count < 0) {
            done('invitefail');
            return;
        }
        if (!allowed) {
            const waitMs = oldest > 0 ? oldest + INVITE_WINDOW_MS - now : INVITE_WINDOW_MS;
            done('invitelimit', { minutes: Math.max(1, Math.ceil(waitMs / 60000)) });
            return;
        }
        const fields = { inviter, email: email || '', created: now };
        DBLogic.saveInvite(code, fields, inviteExpireDays() * 24 * 60 * 60, (ok) => {
            if (!ok) {
                DBLogic.releaseInviteSlot(inviter, code);
                done('invitefail');
                return;
            }
            const result = { code, link: inviteLink(code), left: Math.max(0, limit - count), mailed: false };
            console.info('Invite ' + code + ' created by ' + inviter + (email ? ' (e-mailed)' : ' (link)'));
            if (!email || !mailConfigured()) {
                done(null, result);
                return;
            }
            sendMail(
                email,
                inviter + ' invited you to ' + serverName(),
                inviteEmailText(inviter, code),
                (sent) => {
                    result.mailed = sent;
                    done(null, result);
                }
            );
        });
    });
}

// A new real (non-guest) account `newName` was just created -- or a guest
// account was just saved as `newName` -- with invite code `rawCode`, from IP
// address `ip`. Uses up the code and credits the inviter. Never fails the
// signup: anything wrong with the code is only logged.
export function redeemInvite(newName, rawCode, ip) {
    const code = normalizeInviteCode(rawCode);
    if (!code) return;
    DBLogic.takeInvite(code, (invite) => {
        if (!invite) {
            console.info('Invite ' + code + ' (used by ' + newName + '): unknown, used or expired');
            return;
        }
        const inviter = String(invite.inviter);
        if (inviter === newName) return;
        DBLogic.loadInviterInfo(inviter, (info) => {
            if (!info || info.guest) {
                console.info('Invite ' + code + ': inviter ' + inviter + ' no longer exists');
                return;
            }
            const knownIps = info.ipAddresses.map((s) => s.trim()).filter(Boolean);
            if (ip && knownIps.includes(ip)) {
                console.info('Invite ' + code + ': ' + newName + ' joined from inviter ' + inviter + "'s own IP - no reward");
                DBLogic.addUserNotice(
                    inviter,
                    newName + ' joined from your invite, but from the same internet connection as your account, so no gems were given.'
                );
                return;
            }
            // FIX: the gems used to be paid the moment the account was
            // created, so throwaway accounts made from other connections
            // (a VPN, mobile data) farmed them. Remember who invited this
            // account; rewardInviteIfDue() pays once one of its characters
            // reaches inviteRewardLevel().
            DBLogic.setUserFields(newName, { invitedBy: inviter }, (ok) => {
                if (!ok) {
                    console.warn('Invite ' + code + ': could not record ' + inviter + ' as inviter of ' + newName);
                    return;
                }
                inviteChecked.delete(newName);
                const gems = inviteRewardGems();
                DBLogic.addUserNotice(
                    inviter,
                    'Your friend ' + newName + ' joined from your invite! You will get ' + gems +
                        ' gems when their character reaches level ' + inviteRewardLevel() + '.'
                );
                console.info('Invite ' + code + ': ' + newName + ' joined, reward to ' + inviter + ' waits for level ' + inviteRewardLevel());
            });
        });
    });
}

// Accounts already looked at since this server started, at or above the
// reward level -- so a high-level player's every save doesn't ask Redis.
const inviteChecked = new Set();

// Called with each saved character's level (worldhandler.js
// handleSavePlayerData). Pays the inviter once, when a character on an
// invited account first reaches the reward level.
export function rewardInviteIfDue(username, level) {
    if (!username || !(level >= inviteRewardLevel())) return;
    if (inviteChecked.has(username)) return;
    inviteChecked.add(username);
    DBLogic.takeInviteReward(username, (inviter) => {
        if (!inviter) return;
        // FIX: an inviter who had deleted their account got a new, empty record
        // here, and the next account of that name got the gems.
        DBLogic.userExists(inviter, (err, exists) => {
            if (!err && !exists) {
                console.info('Invite reward: ' + inviter + ' no longer exists');
                return;
            }
            const gems = inviteRewardGems();
            if (gems > 0) DBLogic.addUserGemsOffline(inviter, gems);
            DBLogic.addInviteJoined(inviter);
            DBLogic.addUserNotice(
                inviter,
                'Your friend ' + username + ' reached level ' + inviteRewardLevel() + '! ' + gems +
                    ' gems have been added to your account.'
            );
            console.info('Invite reward: ' + username + ' reached the level, ' + inviter + ' credited ' + gems + ' gems');
        });
    });
}

export default { createInvite, redeemInvite, rewardInviteIfDue, normalizeInviteCode, inviteLink };
