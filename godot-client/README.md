# Land of Mana – Godot 4 client

A Godot 4 (GDScript) port of the browser client in `../client`. It talks to the
**unchanged** user server and game server using the same Socket.IO protocol as
the JavaScript client, so both clients can play together on one server.

Open this folder in **Godot 4.7** (`project.godot`) and press **F5**.

## What is ported

| Area | Status | Original JS |
| --- | --- | --- |
| Socket.IO v4 / Engine.IO v4 client over WebSocket | done | `socket.io.js` |
| Packet framing (`1`+JSON, `2`+gzip, CSV), one connection class for both servers | done | `net/connection.js`, `gameclient/*`, `userclient/*` |
| Login hash (SHA-1 + CryptoJS-compatible AES) | done | `user.js` |
| Login, account creation, world + character select, character creation | done | `app/*.js`, `userclient/*` |
| Map loading (map0–2), tile layers, "high" tiles above entities, camera areas | done | `map/*.js`, `renderer/*` |
| Sprites & animations (2x sheets, flipped left, weapon layer) | done | `sprite.js`, `animation.js`, `rendererdrawentities.js` |
| Players, mobs, NPCs, items, harvest nodes/chests, blocks, traps | done (display) | `entity/*` |
| Keyboard movement (arrows/WASD/numpad) with the original tile-centre stop rules | done | `playerlocalmovement.js`, `updatermovement.js` |
| Click-to-move with path finding (AStarGrid2D, server path format) | done | `pathfinder.js`, `gamemovement.js` |
| Remote movement (`WC_MOVE`, `WC_MOVEPATH` lock-step) | done | `clientcallbacksmovement.js` |
| Stuns: no moves, attacks, harvesting or skills; a held key walks on afterwards | done | `gamemovement.js` (`onStunChange`), `playerlocalmovement.js`, `transition.js` |
| Combat: targeting (T/Y), click/Space attack, auto-repeat, damage numbers, death & respawn | done | `gameinteraction*.js`, `clientcallbackscombat.js` |
| Doors / teleports between maps | done | `gamecallbacks.js`, `clientcallbacksmap.js` |
| Chat, speech bubbles, notifications, announcements | done | `chathandler`, `bubble.js` |
| NPC dialogue & accepting quests | done | `gamedialogue.js`, `clientcallbacksquest.js` |
| HUD: HP / XP bars, gold, target frame, FPS/coords | done | `renderer/rendererdrawhud.js`, HTML HUD |
| Sound effects, per-map music (M toggles) | done | `audio.js` |
| Inventory (30) + equipment (5): use, equip, drag & drop, split stacks, drop on the ground | done | `dialog/inventorydialog/*`, `inventoryhandler.js` |
| Shortcut bar (6 + ATK): drag items/skills on, keys 1–6, cooldowns, 4 layouts | done | `shortcut/*` |
| Skills: list, levels, details, self/target/attack skills, cooldowns | done | `dialog/skilldialog.js`, `skillhandler.js` |
| Player stats: levels, stat points (+), crit/damage formulas | done | `dialog/statdialog.js`, `shared/js/entity/player/playercombat.js` |
| Store (buy, sell mode), bank (items + gold), auction (list, buy, delete, sell) | done | `dialog/store*`, `bankdialog/*`, `auction*` |
| Craft, enchant and repair (NPC modes), looks (switch + unlock with gems) | done | `craft*`, `appearance/*` |
| Quest log, achievements (+ completion notice) | done | `questdialog.js`, `achievement*` |
| Party: invite / accept / kick / leader / leave, player right-click menu | done | `socialdialog.js` |
| Settings (chat, sound, music, joystick, fullscreen, menu/button/panel border/panel background colours, font size, zoom, shortcut layout, health bar speed, log out) | done | `settingsdialog.js` |
| Gem shop (opens the payment page), leaderboard | done | `gemshop*`, `leaderboard*` |
| Chat commands (`/w`, `//`, `///`, `/party`, `/invite`, `/kick`, `/leader`, `/leave`, `/guild`, `/g`, `/warp`, `/autopotion`, `/debug`, `/id`) | done | `chathandler.js` |
| Harvesting (axe/pickaxe on trees, rocks and nodes), pushing/placing blocks | done | `gameinteraction*.js` |
| Gamepad, touch joystick, cursor shapes | done | `gamepad.js`, `joystick.js`, `cursor*.js` |

### Notes on features that were dead in the JS client

* **Leaderboard** – the JS dialog had no data source. The gameserver now sends
  the rankings (`gameserver/js/world/leaderboard.js`).
* **Guilds** – the JS client had a guild panel and `/guild` commands but no
  server support. The gameserver now has guilds (saved by the userserver), and
  here they have their own window (menu: Social → Guild, or G: create,
  invite, kick, make leader, leave, online members), next to Party (Social →
  Party, or O), plus "Invite to guild" on the player right-click menu and
  chat (`/guild ...`, `/g message`).
* **Player popup menu** – never opened in the JS client; here it is on right
  click on another player.
* **Auto potion** (`/autopotion`) is implemented on the client.
* The gem shop opens `"shopurl"` from `config_build.json` (default
  `https://www.landofmana.com/play/paypal.html`) in the system browser.

## Controls

| Input | Action |
| --- | --- |
| Left click | move / target / attack / talk / pick up / harvest |
| Right click on a player | party / whisper menu |
| Arrows, WASD, numpad 8/4/6/2 | walk |
| Space | attack or talk to what you face, advance dialogue, harvest |
| T / Y | next / previous target |
| 1–6 | shortcut bar |
| I / C / K / Q / J / O | inventory, player stats, skills, quests, achievements, social |
| Esc | close windows (or open settings when none is open) |
| Enter | open chat, Enter again to send, Esc to cancel |
| M | music on/off |
| F3, or `/debug on` / `/debug off` in chat | FPS / coordinate overlay (hidden by default) |

Health bars (your HP, the target frame and the bars over heads) slide to
new values over 500 ms; Settings -> Health bars changes it (instant, 250,
500 or 1000 ms).

The Menu button (three lines) opens the menu window: chat, items, player,
skills, quests, achievements, rankings, party, guild, town, store and
settings as big labelled buttons. With the horizontal shortcut bar
(bottom-right corner) the Menu button sits in the middle of the right edge;
with the vertical shortcut bar (middle of the right edge) it sits in the
bottom-right corner (Settings -> Shortcuts). The chat log stays in the bottom-left corner.

Windows: click an item once to select it, again to use it (or double click);
drag it onto another slot to move it, onto the shortcut bar to install it, or
outside the windows to drop it. Right click uses an item.

Gamepad (`scripts/ui/gamepad.gd`, based on the JS client's): d-pad / left
stick walk, right stick moves the cursor, A interact / attack next to the
player (or press the selected button), B target the closest enemy (or, with
something open: close the top window, deselect the selected item, cancel a
popup, close chat), X mouse click at the cursor, Y held: cursor mode (left
stick moves the cursor), Back selects the menu bar and shortcut bar, Start
settings, L1 + A/B/X/Y for shortcuts 1–4, R1 + A/B for 5–6 (shown on the shortcut
bar from the first gamepad input until it is unplugged), and L1 / R1 switch
tabs in the store, craft, auction and looks windows. While a window, modal or
the menu bar is open the stick / d-pad moves the selection (held: repeats every
200 ms), shown with a blue frame. Dropdowns: A opens the list, A picks the
highlighted item, B closes it unchanged. Number text fields: A starts editing
(green frame), up / down then increase / decrease the value, B (or A) stops
editing. Counts, gold and prices (whole numbers up to 100 or more) are edited
digit by digit: left / right pick the digit, up / down change it.
While a popup (confirm, "how many?") is open, the gamepad only works inside
it until it's confirmed or cancelled: nothing in the windows behind reacts.
Chat with a gamepad: while chat is open and the gamepad is in use, an on-screen
keyboard with quick phrases shows (never for keyboard / mouse players): A types,
B deletes (empty line: closes), X space, Y shift, L1 / R1 symbols, Start sends,
Select closes.
Sliders: left / right decrease / increase. Window scroll bars: move right
onto the bar, then up / down scrolls (faster while held); left goes back. Colour picker: the stick moves
between its controls; A edits a slider, number box, the colour square or the
hue strip (stick changes it, A keeps, B cancels back to the old colour), A
presses its buttons and opens its menus (in a menu A picks, B closes); B
closes the picker.

## Server address

Defaults come from `assets/config/config_build.json` (same file as
`client/config/config_build.json`) when running from the editor or a debug
export, and from `assets/config/config_build_live.json` (same file as
`client/config/config_build_live.json`) in a release export -- untick "Export
With Debug", or use `--export-release`. The login screen has no server fields;
to use another server for one session, pass it on the command line:

```
godot --path godot-client -- --server=127.0.0.1:1340 --log-packets
```

`--log-packets` prints every packet sent and received.

## Project layout

```
project.godot            autoloads: Config, GameData, Game
scenes/main.tscn         entry point (scripts/main.gd)
scripts/core/            config, shared data tables (shared/data/*.json), Types, session/time helpers
scripts/net/             ServerConnection (one connection to a server) → UserClient, GameClient; GameMessages (which
                         function handles which game server message); ClientData (pushed shared data), Socket.IO
                         client, packet codec, CryptoJS-compatible login hash
scripts/world/           World (game.js): the state its parts share, the entities and the logic tick. Also PlayerData
                         (inventory/bank/quest/skill state), ItemActions, ChatCommands, quests, skill effects, audio
scripts/world/game/      World's parts (game/*.js, updater/*.js): movement, teleports, doors, targeting, combat,
                         clicks, dialogue, input, camera, ... -- world.movement, world.doors, ...
scripts/world/callbacks/ what the game server's messages do, by subject (clientcallback/*.js) -- world.callbacks.spawn, ...
scripts/world/map/       map list, map data, map renderer, path finder
scripts/world/entities/  Entity → EntityMoving → Character → Player / Mob / Npc, ItemEntity, StaticEntity, Transition,
                         PlayerCombat (damage and crit ratings)
scripts/ui/              LoginScreen, Hud, overlay (names, health bars, bubbles, combat text), gamepad, cursors
scripts/ui/login/        LoginScreen's parts: guest play, CrazyGames, register, invites, account settings, characters
scripts/ui/hud/          Hud's parts: status bars, chat, dialogue box, alarms, menu, touch buttons, popups
scripts/ui/gamepad/      the gamepad's parts: scrolling, fields, dropdowns, color picker, on-screen keyboard, cursor
scripts/ui/widgets/      GameWindow, ItemSlot (drag & drop), modals, shortcut bar, touch joystick
scripts/ui/windows/      inventory, bank, store, craft, auction, looks, stats, skills, quests, ...
assets/                  copies of client/img, audio, fonts, maps/*.json, data and shared/data
tests/                   integration tests (need running servers, except connection_test, server_messages_test,
                         shared_rules_test, delay_test, alarm_test, player_actions_test
                         and compile_all)
```

To handle a new game server message: its type in `scripts/core/types.gd`, what is in it in
`shared/js/packets.js`, a line in `scripts/net/game_messages.gd`, and the function it calls in
`scripts/world/callbacks/`, which gets it by field (`Packets.read()`). `scripts/net/packet_fields.gd` is a copy of
the list in `packets.js`, written by `sharedrules.test.js` (below). A new part of the world extends `WorldModule` and is listed in `world.gd`; state that several parts use goes in `World`,
the rest stays in the part.

`shared/test/servermessages.json` holds messages the gameserver really sends and what each should lead to. The
gameserver's tests check that it still sends them, and both clients' tests that they end up the same
(`gameserver/test/net/`, `client/test/net/`, `tests/server_messages_test.gd`). After changing a message, run
`UPDATE=1 node --test test/net/servermessages.test.js` in `gameserver/`, look at what changed in the file, and
run the clients' tests.

GDScript can't import `shared/js`, so the rules in it (prices, levels, combat ratings, reach, collisions, doors...) are
ported by hand. `shared/test/rules.json` has what `shared/js` answers in many cases, and `tests/shared_rules_test.gd`
checks that the port answers the same. After changing a rule, run `UPDATE=1 node --test test/app/sharedrules.test.js`
in `client/`, then change the port until its test passes.

The game logic intentionally mirrors the JS client: positions are integer
pixels, logic runs on the original fixed 16 ms tick, and movement/path rules
are ported line by line so the server's validation accepts them.

## Keeping assets in sync

`assets/` is a copy. After changing art, maps or `shared/data` re-copy:

```
client/img/{2,3,common}   -> assets/img/
client/audio              -> assets/audio
client/fonts/*.ttf|*.otf  -> assets/fonts
shared/maps/mapN/mapN.json -> assets/maps/mapN/
client/data/sprites/sprites.json -> assets/data/sprites.json
client/data/staticsheet.json     -> assets/data/
shared/data/*.json               -> assets/data/shared/
client/config/config_build.json  -> assets/config/
client/config/config_build_live.json -> assets/config/
```

## Exporting

`export_presets.cfg` has Windows, Linux and Web presets. `include_filter` is set
to `*.json` because the maps and data tables are plain JSON read at runtime.
For the Web export the page must reach the servers over `ws://` (or `wss://`
when the page is served over https).

The Web preset leaves the music out of the .pck (`assets/audio/music/*` in
its exclude filter); on the web the game downloads each map's track from
`music/<track>.ogg` next to index.html when that map first plays
(`scripts/world/audio_manager.gd`). After exporting the Web preset, run
`web-package-linux.sh` / `web-package-win.bat` (set `GODOT` to the Godot 4.7
editor to export too). They copy the music to `build/web/music/`, write
`build/web/index.pck.gz` and copy `web/htaccess` to `build/web/.htaccess`,
which makes Apache serve the gzipped .pck to browsers that accept gzip (needs
AllowOverride, mod_rewrite, mod_headers and mod_mime). `index.pck` is kept
too, for testing locally. Upload all of `build/web` except `index.pck`,
including `.htaccess`, `index.pck.gz` and `music/` -- or upload `web.zip` from
`tools/makezips`, which leaves `index.pck` out.

Exporting the Web or CrazyGames preset from the editor runs its package script
by itself afterwards (`addons/web_package`, enabled in Project Settings ->
Plugins; `-win.bat` on Windows, `-linux.sh` elsewhere) when the preset is
exported to its default `build/web/index.html` / `build/crazygames/index.html`.
The output appears in the editor's Output panel.

### itch.io

A **release** export of the Web preset is then pushed to
[itch.io](https://landofmana.itch.io/landofmana) with
[butler](https://itch.io/docs/butler/), by `itch-push-win.bat` /
`itch-push-linux.sh`. Only what changed is uploaded, under the version in
`project.godot`. The editor waits while it uploads. Debug exports ("Export With
Debug" ticked) are not pushed, and nothing is pushed when butler isn't installed
or logged in.

Setting it up, once:

1. Get butler from https://itchio.itch.io/butler and unzip it to `C:\butler`
   (Linux: anywhere on the PATH), then run `butler login`.
2. Run `itch-push-win.bat` / `itch-push-linux.sh` for the first push.
3. On the itch.io page's Edit game screen, tick "This file will be played in the
   browser" for the new `html5` upload, delete the old zip and save.

A client only connects to servers of its own version (`"version"` in
`config_build_live.json`), so players on itch.io can't log in between the push
and the server's update, or the other way round. To choose the moment, set the
environment variable `LOM_ITCH=0` (no push after an export) and run the push
script by hand when the server is updated. `LOM_ITCH_TARGET` and `LOM_BUTLER`
set another page (`user/game:channel`) and the path to butler.

The page itself is `web/shell.html` (Custom HTML Shell of both the Web and
CrazyGames presets): the loading screen with the logo, a progress bar and the
time left while `index.wasm` and `index.pck` download, and a "Try again" button
when a download fails or stops, and (not on CrazyGames, which does not allow it)
a link to the web client for players who find this one too slow. Change the page there, not in `build/`, which
every export overwrites.

## CrazyGames export

The **CrazyGames** preset (`export_presets.cfg`) is the Web preset plus:

* custom feature `crazygames` (checked with `CrazySDK.is_build()`),
* Head Include: the CrazyGames HTML5 SDK v3 script, `user-select: none`, and
  arrow / Space / Page keys kept from scrolling the CrazyGames page,
* single-threaded (no SharedArrayBuffer / cross-origin isolation needed in their iframe),
* left out of the .pck: the music, and (in every preset) art nothing uses
  (`crazygames/`, `img/common/tilesets/`, `img/2/sprites/misc/old/`,
  `img/2/misc/skillicons.png`, `ts-1-2/3.png`, `og-image.jpg`) -- about 21 MB to
  download (gzipped); CrazyGames' limit is 50 MB.

Build the upload with `crazygames-package-linux.sh` / `crazygames-package-win.bat`
(set `GODOT` to the Godot 4.7 editor to export too, or export the preset to
`build/crazygames/index.html` first). They add `music/` next to index.html --
the game downloads each map's track when that map first plays -- and make
`build/crazygames.zip`.

`scripts/core/crazy_sdk.gd` (autoload `CrazySDK`) wraps the SDK and does
nothing outside a CrazyGames page. It reports loading (boot -> login screen
ready) and gameplay start / stop (in the world; stopped when dead,
disconnected, back at the character list or during an ad), applies the
site's `muteAudio` (mutes the Master bus) and `disableChat` (chat log, chat
input and speech bubbles hidden), gives `UiStyle.is_mobile()` the SDK's device
type, and wraps ads, the user module and the Data module.

That build is a release export, so it loads `config_build_live.json` (see
"Server address") like every release build:

* the live server (wss),
* `"accountlogin": false` -> no own username / password login, account creation,
  "Save account" or account settings (CrazyGames account rules). Instead:
  * a player signed in to CrazyGames logs in to the account linked to their
    CrazyGames user (userserver `user/crazygames.js`; set
    `"crazygames_game_id"` in `userserver/config.json` -- without it the user
    server refuses CrazyGames logins and everyone plays as a guest);
  * someone new to the game there gets this device's guest account linked (so
    its characters are kept), or a new account;
  * everyone else plays a guest account (also kept in the SDK's Data module --
    select "Progress Save" when submitting);
  * guests have a small "Log in with CrazyGames" link on the character list
    (never shown on its own), which links their guest account;
  * the last character is entered by itself once per page load, and a new
    player's first character is made by itself, named after their CrazyGames
    username (else "Hero" and four digits);
* `"ads": false` -> set to `true` after Full Launch: a midgame ad when Respawn
  is pressed after dying, at most every 3 minutes (no ads on Basic Launch),
* no Fullscreen setting (the site has its own), no gem shop (external PayPal
  page -- CrazyGames purchases need their invite-only Xsolla programme), no
  "Invite friends", no update link, Escape doesn't open Settings (it leaves
  fullscreen there), and Settings -> "Log out" reads "Change character".

Chat, whispers and guild chat are filtered for bad words on the game server
(`shared/server/profanity.js`), and character and guild names with bad words
are refused -- for every client, not just this build.

Test locally with `?useLocalSdk=true` (and `&muteAudio=true` / `&disableChat=true`),
or upload the build to the CrazyGames QA Tool as an HTML5 game.

## Tests

GitHub runs these for every push (`.github/workflows/tests.yml`), with redis and both
servers. On Linux, `run-tests-linux.sh` does the same and says which failed:

```
GODOT=/path/to/Godot_v4.7-stable_linux.x86_64 ./run-tests-linux.sh offline   # those that need no server
GODOT=/path/to/Godot_v4.7-stable_linux.x86_64 ./run-tests-linux.sh online    # the others
```

A new `tests/*_test.tscn` is run too. When moving to another version of Godot, change
`GODOT_VERSION` and `GODOT_SHA512` in `tests.yml` as well.

One at a time, with redis, the user server and the game server running locally:

```
godot --headless --path godot-client res://tests/compile_all.tscn
godot --headless --path godot-client res://tests/shared_rules_test.tscn
godot --headless --path godot-client res://tests/net_smoke_test.tscn
godot --headless --path godot-client res://tests/delay_test.tscn
godot --headless --path godot-client res://tests/play_test.tscn     -- --user=tester1 --pass=secret1
godot --headless --path godot-client res://tests/scenario_test.tscn -- --user=tester2 --pass=secret1
godot --headless --path godot-client res://tests/death_test.tscn    -- --user=tester1 --pass=secret1
godot --headless --path godot-client res://tests/ui_flow_test.tscn
godot --headless --path godot-client res://tests/systems_test.tscn
godot --path godot-client res://tests/npc_dialogue_test.tscn
godot --path godot-client res://tests/npc_noquest_test.tscn
godot --path godot-client res://tests/menu_layout_test.tscn
godot --path godot-client res://tests/flash_capture_test.tscn -- --shots=/some/dir
godot --headless --path godot-client res://tests/health_bar_test.tscn
godot --headless --path godot-client res://tests/login_test.tscn
godot --headless --path godot-client res://tests/gamepad_test.tscn
godot --headless --path godot-client res://tests/dialog_keys_test.tscn
```

They create the account/character when it does not exist, then log in, walk,
attack, chat, talk to Guide Aria, use the map doors and so on.

`npc_dialogue_test` talks to Guide Aria with real mouse clicks and the Space
key: speech bubble, dialogue box, advancing lines, quest acceptance.
`login_test` goes through the login screen: guest, saved account, settings,
invite, deleting the account, a new character. `gamepad_test` works the menus
with a gamepad. `dialog_keys_test` presses Space and Enter while a question or
an invite is up.
`npc_noquest_test` checks her reward and last lines once her quests are done.

These two, `systems_test` and the tests based on them (`extends`) first put
their character in the state they need (quests, gold, place) in redis on
127.0.0.1:6379 (`tests/test_db.gd`), after waiting for it to have left the game.
With `--user=NAME` they use that character as it is and change nothing.

`systems_test` drives the town NPCs end to end: buy, equip/unequip, split,
sell, drop & loot, bank items and gold, enchant, repair, auction list/delete,
craft, looks, stat points, skills and shortcuts, and every other window. Add
`--shots=/some/dir` (run with a display, e.g. under `xvfb-run` with
`--rendering-driver opengl3`) to save a screenshot of each window.
