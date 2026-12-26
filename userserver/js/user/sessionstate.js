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

// Where one client connection is between connecting and entering a world. A
// connection is in exactly one state, and User.moveTo() refuses any move not
// listed here -- so "one login at a time", "nothing else while the account is
// being renamed" and the like follow from the state.
//
//   LOGIN_SCREEN <-> AUTHENTICATING -> LOADING_LIST -> CHOOSING
//   CHOOSING <-> CREATING | ENTERING | UPGRADING
//   CHOOSING  -> REMOVING   (the connection closes afterwards)

export const SessionState = Object.freeze({
    // Not logged in.
    LOGIN_SCREEN: 'login screen',
    // A login or new account is waiting on bcrypt or the database.
    AUTHENTICATING: 'authenticating',
    // Logged in (listed in core/context.js users); the character list is on
    // its way.
    LOADING_LIST: 'loading the character list',
    // Logged in, at the character list.
    CHOOSING: 'choosing a character',
    // A new character, or an existing one, is on its way into a world. Stays so
    // once it is in, until the client disconnects.
    CREATING: 'creating a character',
    ENTERING: 'entering a world',
    // SAVE ACCOUNT: the guest account is being renamed.
    UPGRADING: 'saving a guest account',
    // The account is being deleted.
    REMOVING: 'deleting the account'
});

const S = SessionState;
const MOVES = {
    [S.LOGIN_SCREEN]: [S.AUTHENTICATING],
    [S.AUTHENTICATING]: [S.LOGIN_SCREEN, S.LOADING_LIST],
    [S.LOADING_LIST]: [S.CHOOSING],
    [S.CHOOSING]: [S.CREATING, S.ENTERING, S.UPGRADING, S.REMOVING],
    [S.CREATING]: [S.CHOOSING],
    [S.ENTERING]: [S.CHOOSING],
    [S.UPGRADING]: [S.CHOOSING],
    [S.REMOVING]: []
};

export const canMove = (from, to) => MOVES[from].includes(to);

export const isLoggedIn = (state) => state !== S.LOGIN_SCREEN && state !== S.AUTHENTICATING;

// Where account actions (password, e-mail, invites...) are accepted: not while
// the account is being renamed or deleted.
export const takesAccountActions = (state) =>
    state === S.CHOOSING || state === S.CREATING || state === S.ENTERING;
