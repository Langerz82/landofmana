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

const Detect = {};

Detect.userAgentContains = function (string) {
    return navigator.userAgent.indexOf(string) !== -1;
};

// The shortest side of the screen, in CSS px, from which a phone is a tablet (as in the Godot
// client, ui_style.gd).
const TABLET_MIN_SIDE = 600;

Detect.isAndroid = function () {
    return Detect.userAgentContains('Android');
};

// A phone or a tablet. An iPad's Safari says that it's a Mac, but no Mac has a touch screen.
Detect.isHandheld = function () {
    return (
        Detect.isAndroid() ||
        ['Mobile', 'iPhone', 'iPad'].some(Detect.userAgentContains) ||
        (Detect.userAgentContains('Macintosh') && navigator.maxTouchPoints > 1)
    );
};

Detect.isTablet = function () {
    return Detect.isHandheld() && Math.min(screen.width, screen.height) >= TABLET_MIN_SIDE;
};

// (phones only)
Detect.isMobile = function () {
    return Detect.isHandheld() && !Detect.isTablet();
};

Detect.isWindows = function () {
    return Detect.userAgentContains('Windows');
};

Detect.isCanaryOnWindows = function () {
    return (
        Detect.userAgentContains('Chrome/52') &&
        Detect.userAgentContains('Windows')
    );
};

Detect.isEdgeOnWindows = function () {
    return (
        Detect.userAgentContains('Edge') && Detect.userAgentContains('Windows')
    );
};

Detect.isFirefox = function () {
    return Detect.userAgentContains('Firefox');
};

Detect.isSafari = function () {
    return (
        Detect.userAgentContains('Safari') &&
        !Detect.userAgentContains('Chrome')
    );
};

Detect.isOpera = function () {
    return Detect.userAgentContains('Opera');
};

Detect.isFirefoxAndroid = function () {
    return (
        Detect.userAgentContains('Android') &&
        Detect.userAgentContains('Firefox')
    );
};

export default Detect;
