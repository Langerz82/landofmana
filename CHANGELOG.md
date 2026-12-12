### Update 13/12/26
* Version bump v135.1 (ed5ba201) - Bumped client, Godot client and server build versions to v135.1.
* All - exploit fixes, and improvements (3073faf2) - Limited new accounts per IP per hour, stopped potions being used when they'd have no effect, tightened guild and invite checks, and validated userserver messages on the gameserver.
* Gs/us various fixes and exploit fixes (1bae9313) - Fixed stack top-ups deleting overflow items when the bag was full, and added exploit checks to combat, item actions, parties, world actions, loot and the userserver.
* Gs/us - exploit fixes (170d56b5) - The server-to-server secret can now be set with LOM_USER_PASSWORD or a git-ignored config_local.json, with a warning while the public default is used; also hardened the shop and auction against exploits.
* Gs/us - important security fixes please apply (2ecd9865) - Replaced the gameserver login key with a random per-load key, rejected empty keys, tied keys to the player name, and blocked account switching during login.

### Update 12/12/26
* Version bump 134.1 (4b5392db) - Bumped build versions to v134.1.
* Clients - fix player create name exists bug (9c61dc0e) - Clients remember names the server rejected as taken and keep Create disabled until the name changes.
* Gs/us stored data overhaul (45cae96f) - Overhauled how game and user data is stored: saved data now uses JSON objects with named fields instead of positional arrays.
* README update fix to typos and screenshot (c5c3815d) - Fixed README typos and added a Godot client screenshot and play links.

### Update 11/12/26
* Gs - mob movement tile claiming fix (5b7f0ab5) - Mobs now claim the tile they are moving to so two mobs can't pick the same spot.
* Gs - mobai, mob roaming on tiles already occupied fix (04fbfc9d) - Mob roaming now avoids tiles taken by players, NPCs, nodes and chests, not just other mobs.
* Godot-client version bump v133.4 (8380d863) - Bumped the Godot client to v133.4.
* Godot-client - intro window, set focus to new character name when no players disabled (aade9e9f) - The Godot intro window no longer auto-focuses the character name on phones and tablets, so the keyboard doesn't pop up.
* Godot-client - mobile game window adjustments, default shortcut alignment changed (ebb93b8c) - Adjusted Godot mobile window sizing and centring, and changed the default shortcut bar alignment.
* Godot-client - mobile ui fixes and improvements (9d947f00) - Godot mobile UI improvements: full-height windows on phones, resizable touch buttons, joystick tweaks and health bar settings.

### Update 09/12/26
* Clients/gs - non-aggro name colors fix (9b6575ee) - Mob name colours now reflect each area's aggro override, so non-aggressive mobs no longer show red.
* Gs - map1 entityarea removed aggro for wizards up to level 5 (937a159f) - Made wizards up to level 5 on map1 non-aggressive.
* Compress and css update (564045ce) - Rebuilt the compressed client bundle and minified CSS.
* Version bump v133.1 (3f99fd33) - Bumped build versions to v133.1.
* All - intro windows improvements (d350b63e) - Reworked the intro login, register and player windows, and added "remember me" token logins.
* Version bump v132.1 (483223bd) - Bumped build versions to v132.1.
* All - invite user rewards feature (84784969) - Added an invite-a-friend feature with rewards (hidden for guest accounts).
* All - guilds feature added (7df6d759) - Added guilds: create, invite, join and leave via commands and a new social menu.
* Clients - menu icons update (2a7f6d6e) - Updated the menu icons in both clients.

### Update 07/12/26
* Us - username and player name sanitized logging (2ebcf419) - The username and player-name sanitizing migration now logs what it changes.
* Godot-client v131.1 bump (c652a357) - Bumped the Godot client build config to v131.1.
* Version bump 131.1 (194d8d1f) - Bumped build versions to v131.1.
* Clients - group menu items. compress update (698e6005) - Grouped the game menu items into categories (character, journal, more) with gamepad support, and rebuilt the bundle.
* All - strip html chars from chat (af281e58) - Chat now strips < and > characters on both clients and the server.
* All - leaderboard changes (80a171ce) - Reworked the leaderboard into a Rankings window fed by the gameserver.
* Clients - share preview changes (3b3e8c63) - Updated the share preview image and page metadata.
* All - username and player name english and prevent injection (057745bc) - Usernames and player names are limited to English letters, filtered as typed and validated server-side to prevent injection.
* Revise funding information in README.md (6a02a5d9) - Updated the funding section of the README.

### Update 06/12/26
* Tool makezips moved into tools directory (e960482e) - Moved the release zip tool into the tools folder.
* Added zip helper command for packaging releases (e6a4a704) - Added a script that builds the release zip files.
* Version bump 130.1 (42d38e4f) - Bumped build versions to v130.1.
* Godot-client - missing assets update (d4163494) - Added missing Godot client assets (font and language data).
* Godot-client - minor hud fixes (6e98cb7b) - Minor Godot HUD fixes for chat log height and menu fitting.
* Clients - font KOMIKAH quote fix (1bd89a55) - Fixed the quote character in the KOMIKAH font.
* Gs/shared - starting mobs non-aggro. mobai aggro change reverted (d7bbb9c0) - Made starting-area mobs non-aggressive through area settings and reverted the earlier mob AI aggro change.

### Update 05/12/26
* Compress update, TODO updated (f05a0589) - Rebuilt the compressed bundle and updated the TODO list.
* Gs - mobai, mob aggro, player level 1 ignored by mobs level 2 or lower (9a54b340) - Level 1 players are no longer attacked on sight by mobs of level 2 or lower.
* Godot-client - chat log minor sizing changes (adc0b25b) - Minor Godot chat log sizing changes.
* Godot-client make mobile ui scale default to 1.25 (e3f902bf) - The Godot client now defaults the UI scale to 1.25 on phones and tablets.
* Bump version 129.1 (919a915e) - Bumped build versions to v129.1 along with the new tutorial quests.
* Us/shared - drink potion/skills tutorial update (0b05d7fc) - New characters start with potions and a skill on the shortcut bar, and the tutorial quests teach using them.
* Clients/gs - beginner tutorials (2a9355f8) - Added beginner tutorials: chat tips pointing new players to Guide Aria and her teaching quests.
* Gs - pvp disabled except for map3 (7d096029) - Disabled PvP everywhere except map3.
* Update README to remove PvP combat details (ec240298) - Removed PvP details from the README.
* Version bump 128.1 (18d9302f) - Bumped build versions to v128.1.
* All - play as guest feature added (78bcf8f6) - Added Play as Guest, which creates a guest account that can be upgraded later.

### Update 04/12/26
* Update gitignore (b3b6585c) - Updated .gitignore.

### Update 03/12/26
* Version bump 127.1 (2958c1d6) - Bumped build versions to v127.1.
* All - skill particle effects, arrows from bows, whitespace fix for shared files (f9557728) - Added skill particle effects and visible arrows from bows, and normalised whitespace in shared data files.
* Version bump 126.1 (03b65f1f) - Bumped build versions to v126.1.
* Clients/gs/shared - skill fixes applied (5aee354b) - Skills are now sent with the attack packet so range checks use the player's final position, plus other skill fixes.

### Update 02/12/26
* Version 125.2 (server address fix) (b023c3f1) - Fixed the server address in the Godot build (v125.2).
* Godot-client - shared manifest update (613905fe) - Updated the Godot client's shared data manifest.
* Update compress.js (db2f3afc) - Rebuilt the compressed client bundle.
* All - version bump 125.1 (6a7ae1e5) - Bumped build versions to v125.1.
* Gs - mob combat functions made more difficult because of extra skills (2be8e487) - Made mobs harder overall to balance the larger skill roster.
* Clients/shared - new skills added by AI (befdd4d9) - Added new skills, and the skill dialog now builds its slots from the skill data file.
* All - skills capped at level 10, added level 1 skill mod, new skill vampyrism (e7cb6a6b) - Capped skills at level 10, added a level-1 value to skill modifiers, and added the Vampyrism skill.
* Gs/us - socket.io, socket.io-client update with ws override (25bb4df3) - Updated socket.io and socket.io-client, with a ws version override.

### Update 30/11/26
* Godot-client - version bump 124.3 (5b733e25) - Bumped the Godot client to v124.3 and capped it at 60 fps.
* All - maps update fix for ground edges, and spawnDelay conversion fix (4fdb0a8b) - Fixed ground edge tiles in the maps and the spawnDelay conversion in the map tools.

### Update 29/11/26
* Version bump 124.2 (1cd0e4a7) - Bumped the Godot client to v124.2.
* Clients - off-screen pointers for mobs tweaked a bit (c14ac464) - Tweaked off-screen mob pointers: nearby mobs of one kind share an arrow, nearest first.

### Update 28/11/26
* Godot-client - mobile fps drop fix (d152f48d) - Fixed Godot mobile FPS drops by drawing map chunks directly on the RenderingServer.
* Version bump 124.1 (565a4b92) - Bumped build versions to v124.1.
* Godot-client - fps map traverse fix (c01d1bb8) - Fixed Godot FPS drops when crossing the map by streaming tiles in chunks.
* All - fix unreachable areas by making the collisions (16e4cb17) - Map sections that can't be reached are now made solid so mobs and players can't end up stuck in them.
* Clients - mob off-screen pointers jitter fixes and pointer grouping (6ec34844) - Fixed off-screen mob pointer jitter and grouped pointers by mob kind.
* Gs - minor fix to quests pending rewards (084516ed) - NPCs only offer one quest at a time and won't start another while a reward is still pending.
* Version bump 123.1 (11e25fcd) - Bumped build versions to v123.1.
* Clients/gs - return to npc only if need to return or there is a reward (73739a9f) - Players are only guided back to an NPC when the quest needs returning or a reward is waiting.
* Clients - fix npc colors depending on quest status (7486438e) - NPC name colours now show quest status (return, available).
* Version bump 112.2 (44bde75a) - Bumped the Godot client to v112.2.
* Clients - off-screen markers, color coding and monsters added (b67315ec) - Added colour-coded off-screen markers for quest NPCs and quest mobs.

### Update 27/11/26
* Update compress.js (cc4114da) - Rebuilt the compressed client bundle.

### Update 26/11/26
* Version bump 122.1 (b5e26622) - Bumped build versions to v122.1.
* Clients/gs - no quests remove npc marker (080fb9bd) - The server now tells clients which NPCs have no quests left, and their guide markers are removed.
* Clients/gs/shared - quest npc markers, return to npc quest summary added (66a2f9f6) - Added quest NPC markers and a quest summary guiding players back to the NPC when a quest is completed.
* Godot-client - default game zoom for mobiles and tablet 0.6, max fps 60 (76ea7c63) - The Godot client defaults to 0.6 game zoom on phones and tablets, with max FPS set to 60.

### Update 24/11/26
* Clients - targeting npc while not facing them fix (de5f2001) - Targeting an NPC the player isn't next to and facing now picks the next closest entity instead of walking to the NPC.
* Clients - skill attack ordering fix (4981ee2d) - Fixed skill ordering: the skill packet is now sent before the attack so it applies first.
* Clients - skills hit-based fixes (ea338e10) - Fixed hit-based skills so pressing one arms it for the next attack.

### Update 22/11/26
* Gs - new players receive 10 small health flasks (f949097c) - New characters start with 10 small health flasks on shortcut 1.
* Gs - skills mod values revision (293e6f38) - Revised skill modifier values; percentage buffs now apply to base stats so they don't compound.
* Gs - cancel harvest on move or attack (ba9809ce) - Harvesting is cancelled when the player moves, attacks or uses a skill.
* Gs - minor change to hp regen rate (378efe22) - Adjusted the HP regeneration rate.
* Clients - harvest weapon swapping if the type is in your inventory (5dfc4e17) - Clients auto-swap to the right harvesting tool from the inventory and swap back when harvesting ends.
* Clients - assign weapons to shortcut bar (1830198e) - Weapons can be put on the shortcut bar to equip them, and light up when equipped.

### Update 18/11/26
* Godot-client - version bump 121.2 (3474cb31) - Bumped the Godot client to v121.2.
* Version bump v121 (14e59562) - Bumped build versions to v121; a server host typed at login now applies to that session only.
* All - user account details window fixes (74158985) - Added an account details window for updating the email address, and fixed the account windows.
* All - forgot and resest password options (262e4977) - Added forgot-password and reset-password options.
* All - user change password feature (64197a13) - Added a change-password feature.
* All - register user window with e-mail (264366c0) - Added a register window with email and confirm-password fields.

### Update 16/11/26
* Client/gs - entitymovingspatial fixes (10602b3b) - Fixed mobs stacking on one spot by checking for other characters around the destination, not the mob.

### Update 15/11/26
* Gs - predictTile improvement (b1e1932e) - Improved predictTile for moving entities.
* Map1 - wizards level one higher than mobs in area (85bc6d62) - Map1 wizards are now one level above the mobs in their area.
* Gs - mob getClosestSpot fix (3fa7ce31) - Fixed mobs not attacking off-centre players by checking melee reach by tile.

### Update 14/11/26
* Gs/maps - add spawnDelay fixes for entity and entityarea's (b8393835) - Added per-area spawnDelay overrides for entities and entity areas, with admin command support.
* Gs - mob roam within mobarea (2e068c22) - Mobs now only roam along paths that stay inside their mob area.
* All - for mobarea's strip definite and exclude (1230713a) - Removed the definite and exclude fields from mob areas; areas now spawn their include kinds or mobs by level.
* Version bump v120 (4a2c56a7) - Bumped build versions to v120.
* Map3 - mobarea fixes (7c925a03) - Fixed map3 mob areas.
* Gs/maps - mobarea's removed un-needed fields (c12a59a0) - Removed unneeded mob area fields; levels are now a single value or a range.
* Gs/map - fix to area's that get splint and have un-even values (019c5f81) - Fixed areas that are split across map parts with uneven sizes.
* All - labelled entity and entityarea captions, id's renewed (4a43b3d6) - Added readable captions to entity and entity area records and renumbered their IDs from 1.
* All - map split structure fix (f75d66d5) - Fixed the split map structure so a split map's parts share one entity file.

### Update 13/11/26
* Gs/us - main fix - uncaughtException: Error: write EIO (99600e6c) - Servers no longer crash with "write EIO" when their terminal (e.g. a tmux pane) goes away.
* Version bump 119.1 (75e74038) - Bumped build versions to v119.1.
* Map1 - added shop/functional npc's to each town (068c686c) - Added shop and service NPCs to each town on map1.
* Clients/shared/tools - added player_name in quest dialogue (5cb43858) - Quest dialogue can now include the player's name.
* Godot-client - shared updates (143cfdaf) - Godot client checks downloaded shared data against hashes before using it, plus shared data updates.
* Shared - gametypes xp formula changed (80c10b80) - Changed the XP formula in the shared game types.
* Userserver - xplevel migration added (91eb2d14) - Added a userserver migration (and "xplevels" console command) that converts player XP to the new formula.
* Map 1 - dungeons bosses in end room dungeons (3b7fc3ce) - Added bosses to the end rooms of map1 dungeons.
* Map1 - added dungeon chests and dugeon mobs aggro (3df98075) - Added chests to map1 dungeons and made dungeon mobs aggressive.
* Map1 - mobarea mob levels updated (b5db2a43) - Updated map1 mob area levels and quest level ranges.
* Gs/tools - entities centered on tile in tilegrid fix (8a458782) - Entities are now centred on their tile instead of the tile's top-left corner.
* Map1 - new npc's and quests (a7360f2d) - Added new NPCs and quests to map1.
* Clients - mob name fix (f1d9afbb) - Fixed mob names in quest text on both clients.

### Update 12/11/26
* Gs - mob target moving and return fixes (6e40f486) - Fixed mobs chasing moving targets and returning home, and stopped them stacking on one spot.
* Map1 - starting area mob changes (b69da662) - Changed mobs in the map1 starting area.
* Maps - converter, minLevel/maxLevel now just level. weight now levelWeight, and kindWeight (271e29e7) - Map converter: mob area minLevel/maxLevel merged into level, and weight split into levelWeight and kindWeight.
* Maps - converter remove hidden tiles behind opaque tiles (bc0b9463) - Map converter now removes tiles hidden behind opaque tiles, making client maps smaller.
* Map generator - fix for showing rough edges behind partially covered tiles (e2a6ab8a) - Map generator no longer shows rough edges behind partly covered tiles.
* Map generator - smooth joint fix for grass (55fb413e) - Map generator now lines up grass edge joints.
* Map fixes to irregular tiles (845d296a) - Fixed irregular tiles in the maps.
* Gs - processWho dead mobs fix (5efc4f4c) - The "who" command now skips dead mobs and harvested nodes.
* Clients/gs - checks for updated maps (74e4eae6) - Clients now check for updated maps using file hashes so stale cached copies aren't used.

### Update 11/11/26
* Map0 teleport fix (a7776916) - Fixed a teleport on map0.
* Version bump 117.1 (af0f1d69) - Bumped build versions to v117.1.
* All - map restructure (05144690) - Restructured maps into split parts and folders, with updated music and warp command support.
* Version bump 116.1 (996b50cf) - Bumped build versions to v116.1.
* Map5 - fixes and updates (71953519) - Map5 fixes, including sand continuing under grass edges.
* Clients - teleport movement fix (d0902309) - Fixed movement after teleporting: held keys keep moving the player without bouncing them back through the door.
* Map5 fixes to cave mobareas (0200527c) - Fixed map5 cave mob areas and gave every cave mouth a cave.
* Map5 fixes and client teleport fix (1182734a) - Map5 fixes, and doors now only trigger when the player is exactly on the door tile.
* Maps _to_delete files removed (700248fc) - Removed leftover map generator files.
* Clients - fix targeting next to entity (269cf8f1) - Fixed targeting an entity standing next to the player.
* Maps - map5 created (b8b2e363) - Created map5, a new generated overworld with caves, volcanoes, deserts and beaches.
* Clients - weapon sprite fix when dead and respawn (dd32a9f9) - Fixed the weapon sprite after dying and respawning.

### Update 10/11/26
* Clients - player targeting fixes, entity status bar hidden for some entities (f059a3a8) - Player targeting fixes; resource nodes and NPCs no longer show a target status bar.
* Version bump 115.3 (dfa32d35) - Bumped the Godot client to v115.3.
* Godot-client - game zoom/ui scale fixes (98036c52) - Godot client game zoom and UI scale fixes.

### Update 09/11/26
* Clients - fix to next/previous target already targeted (4a269718) - Next/previous target no longer picks the entity already targeted.

### Update 08/11/26
* Godot-client - ui bank minor dialog button select fix (6627544d) - Fixed gamepad button navigation in the Godot bank dialog.
* Godot-client - on-screen keyboard for gamepads (a170ff89) - Added an on-screen keyboard for gamepad players in the Godot client.
* Godot-client - amount dialog fixes, bank dialog fixes (a09519cb) - Godot amount and bank dialog fixes, including digit-by-digit number editing on gamepad.
* Clients - gamepad improvements (a322bfa8) - Gamepad improvements: slower cursor, stick walking and better face button actions.
* Godot-client - ui mouse cursor stale fix (2b80f84e) - Fixed the Godot mouse hover going stale while the mouse isn't moving.
* Client - gamepad and targeting fixes (48dd228a) - Gamepad and targeting fixes in the web client.
* Godot-client - better gamepad support (97b812bf) - Added full gamepad support to the Godot client.
* Godot-client - ui maximize menu bar for desktops (7cad5019) - The Godot menu bar starts maximised on desktop.
* Godot-client - android update button, config change, version bump 115.2 (dfc778b0) - Added an update button for Android builds that opens Google Play, and bumped to v115.2.

### Update 07/11/26
* Shared data uses hashes now, version bump 115 (e3be52d7) - Shared data is now identified by hashes instead of version numbers (v115).
* Compress update and shared zip update (5b278075) - Rebuilt the compressed bundle and shared zip.
* Version bump 114 (6b587a09) - Bumped build versions to v114.
* All - shared json files now pushed from gameserver (471e6567) - Shared JSON data files are now sent from the gameserver instead of bundled.
* Clients/gs - lockstepping latency on client and server (9adb42b6) - Added lockstep movement latency so the client and server start moves at the same time.
* Version 113 bump, and godot sync (d874e04d) - Bumped to v113 and synced the Godot client's map data.
* Maps - random npc positions (d3a68522) - Randomised NPC positions.
* Map1 - quests and mob fixes (46e839a9) - Map1 quest and mob fixes.
* Quests - map4 added 8 npc's, with 16 new quests (026b1db2) - Added 8 NPCs with 16 new quests to map4.
* Quests - map4, added 8 npc's to it, with 16 new quests (b071dc5a) - Added 8 NPCs with 16 new quests to map4.

### Update 06/11/26
* Version bump v112.2 (a617a93f) - Bumped build versions to v112.2.
* Version bump 112 (077fb06c) - Bumped build versions to v112.
* Clients/gs - fixed entity moving speeds (9268bad5) - Fixed entity movement speeds on the clients and the gameserver.

### Update 04/11/26
* Revise README (47c89d32) - Revised the README.
* Clients - admin, keep chat log and ignore entity blocking (38a9eb5a) - Admins keep their full chat log and can walk through entities.
* Gs/maps - admin command addarea/delarea (e8841b18) - Added /addarea and /delarea admin commands that save areas to the map's entity area file.
* Version bump v111 (25e4f908) - Bumped build versions to v111.
* Godot version bump (55cdd554) - Bumped the Godot client version.
* Clients/gs - admin select entity feature (0ecc95fc) - Admins can select an entity by clicking it, without walking to it.
* Gs/shared/maps - quests now map index and entity index based (5941b564) - Quests are now linked to NPCs by map index and entity ID instead of NPC kind.
* Gs - quest reward fix (fc5b70d1) - Fixed XP-only quest rewards: they're marked collected without an empty reward dialogue.
* Client/gs/shared - quest sample (db0145eb) - Added a sample quest.
* All - version bump 110 (04b211c3) - Bumped build versions to v110.
* Clients/gs/us - new quests overhaul. (wipes old quests) (4f835a82) - Overhauled quests with a new format (wipes old quest progress), and the server now tells clients when admin mode is on.
* Gs - fixed entity id  (2cd51259) - Fixed NPC entity IDs so they stay fixed and quests stay attached to the right NPC.
* Gs - loot algorithm change (6bdac526) - Changed the loot algorithm: drop weights are chances out of 1000 and boss multipliers scale them.
* Gs - mob damage mod (01a41370) - Adjusted mob damage for the faster mob attack rate.
* Gs - attack interval fixes (9e98d4a1) - Fixed attack intervals: players attack once per second and early attacks are held until due.
* Gs - update mapmanager cleanup (30805eb3) - Cleaned up the map manager to load every map from the map list.
* Gs/tools - bug fixes, debug logging (074439dc) - Bug fixes including the crit chance roll, plus extra debug logging.

### Update 03/11/26
* Clients - teleport once fix (2ebc7843) - Fixed doors re-triggering a teleport the server refused until the player steps off.
* Clients - teleport max level added (4e78b307) - Doors can now have a maximum level, shown to the player when refused.
* Clients - teleport min level message (36c18563) - Clients show a message when a door needs a higher level.
* Clients/gs/maps - teleport min/max levels (0c09f271) - Added minimum and maximum levels to teleport doors, checked by the server.

### Update 01/11/26
* All - version bump 109 (27783f6d) - Bumped build versions to v109.
* Clients/gs - lang NO_MORE_QUESTS improvements (64ae77cd) - Each NPC can have its own "no more quests" dialogue.
* Godot-client - version 2.108.2 (a2aa8a61) - Bumped the Godot client to v2.108.2.
* Update README.md to remove old Android link (46a1ae91) - Removed the old Android link from the README.
* Client/gs/us - version bump (108) (b55428a5) - Bumped build versions to v108.
* Clients/gs quest in-progress dialogue fix (08417ccd) - Fixed the in-progress quest dialogue showing the wrong quest.
* Maps - entity and entity areas now in separate files generated by convertor (01babdfa) - The map converter now writes entities and entity areas into separate files; added per-map drop bonuses.
* Clients/gs - combat/health/energy modified functions (a9830f76) - Reworked the combat, health and energy formulas on clients and server.

### Update 31/10/26
* Maps - map4 improvements (c5d59cc3) - Map4 improvements: lakes, rivers, canyons and towns.

### Update 30/10/26
* Gs - chat admin command setadmin (75bfc87b) - Added the /setadmin chat command to turn admin mode on or off for a session.
* Client - map traversal player disappear bug fix (7fb31d04) - Fixed players disappearing on the last row or column of a map.
* Client - load map zip files first, fallback to json (0311b7ec) - The client loads maps from zip files first and falls back to JSON.
* Clients/gs - map4 creation and teleport changes (689fe24d) - Created map4 and changed teleports, including an admin /warp command.
* Tools/maps - map3 improvements (fb68af39) - Map3 generator improvements: rivers, villages and enterable houses.

### Update 29/10/26
* Clients/gs/us - map0 update uses entity.json and version bump (e8ebe8fa) - Map0 now uses entity.json, and bumped versions.
* Gs - admin spawn npc command add quests parameter (78549bed) - The admin spawn command can set quests on spawned NPCs.
* Gs - admin spawn command fixes (66f951b4) - Fixed the admin spawn command.
* Gs/us/shared - admin commands for spawning/despawning entities (66fdb5ab) - Added admin commands for spawning and despawning entities, saved to the map files.
* Tools/maps - map3 improvements (190b0a56) - Map3 generator improvements: lava rivers and volcano terrain.
* Tools/maps - map 3 improvements (048105b9) - Map3 generator improvements: caves and item density settings.
* Tools - map 3 initial ai work (e966aa09) - Started an AI-assisted map3 generator.
* Include Godot Engine details in README (c24fe92f) - Added Godot Engine details to the README.
* Client - Update compress.js (5fb2555a) - Rebuilt the compressed client bundle.
* Version correction (4634eadb) - Corrected the build version.
* Gs/us - connection fixes (7c134a44) - Server connection fixes, with clearer connection error logging.

### Update 28/10/26
* Clients/gs - exploit fixes (547f37da) - Exploit fixes: moving away closes shop/bank windows, and the server checks distance, harvesting and combat actions.
* Gs/us - gs to us separate listener for security (72be0975) - The gameserver-to-userserver link now uses a separate listener for security.
* Update compress.js (879df97a) - Rebuilt the compressed client bundle.
* Userserver - bug fixes, security fixes (022e8bf4) - Userserver bug and security fixes, including account deletion leaving names behind.
* Gameserver - bug fixes and improvements (a2cacc81) - Gameserver bug fixes, including a cap on player gold so saves don't fail.
* Clients/gs - quest in-progress dialogue fix (c334ffe0) - Fixed quest variables in the in-progress quest dialogue.
* Version bump (3272eac7) - Bumped build versions.
* Clients/gs - quest dialogue/and dialogues new format (9b567ea7) - Quests and dialogues now use a new format with text resolved by the server.
* Clients - show debug output when set in config (fad03eb1) - Clients show debug output when "debug" is set in the config.

### Update 27/10/26
* Godot-client - version bump (20c89ad0) - Bumped the Godot client version.
* Godot-client - version bump (7fd49020) - Bumped the Godot client version.
* Godot-client - UI hud layout changes to player and target status bars (5b1c8398) - Changed the Godot HUD layout of the player and target status bars.
* Godot-client - UI adjust font scale (ffbbfcb7) - Adjusted the Godot UI font scale.

### Update 25/10/26
* Godot-client - version bump (085e6086) - Bumped the Godot client version.
* Clients - item background fix to 32-bit PNG (dee85af1) - Converted the item background image to 32-bit PNG.
* Gs/us - update gitignore (9b351a50) - Git-ignored the server chat and console logs.
* Clients - img equipment background fix (7b824d0e) - Fixed the equipment background image.
* Godot-client - ui looks window updated (446428ea) - Updated the Godot looks window with Unlock and Appearance tabs.
* Godot-client - ui added looks preview window (79ab9174) - Added a looks preview window to the Godot client.

### Update 24/10/26
* All - version bump 105 (78d67260) - Bumped build versions to v105.
* Godot-client - hud.gd fixes (e502dd3b) - Godot HUD fixes: chat lines fade out and menu bar button sizing.
* Godot-client - login ui size change (8a3276bf) - Changed the Godot login panel size.
* Godot-client - skills slot size change (f8c0a810) - Made Godot skill slots the same size as inventory slots.
* Gdot-client ui scroll style adjustments (e9e86d56) - Adjusted Godot scroll bar styles.
* Godot-client - ui window adjustments (c2f2d810) - Godot window adjustments, with scroll bars wide enough for touch.
* All - revert inventory size from 25 back to 30 (2565b3ba) - Reverted the inventory size from 25 back to 30.
* Godot-client - bank/inventory window adjustements (6c152106) - Adjusted the Godot bank and inventory window layouts.
* All - inventory size decreased from 30 to 25 to fit in window better (b32c0b37) - Reduced the inventory size from 30 to 25 to fit the window better.
* Godot-client - Update inventory_window.gd (ecb0198e) - Adjusted the Godot inventory window layout.
* Godot-client - ui windows adjustments (46c47132) - Godot window adjustments; the menu is hidden by default with a show/hide button.
* All - user inventory now equal to 30 (1bc0b966) - Set the user inventory size to 30.
* Godot-client - gui scaling for vertical/horizontal view (e01bed89) - Godot GUI scaling for portrait and landscape views.

### Update 22/10/26
* Godot-client - version bump (1597e194) - Bumped the Godot client version.
* Godot-client - sound settings, shortcut layout moved to UI settings (319eb64b) - Added Godot sound settings and moved the shortcut layout to UI settings.
* Godot-client - modify hud.gd game bar spacing and alignment fix (af95465f) - Fixed Godot HUD bar spacing and alignment.
* Godot-client - version update (161884ce) - Bumped the Godot client version.
* Godot-client - UI Scale Mobile/Tablet fix (4419e673) - Fixed the Godot UI scale on phones and tablets by accounting for pixel density.
* Godot-client - android tablet ui scale default (7108bd2b) - Set a default Godot UI scale for Android tablets.
* Gameserver - movement sync and validate fixes and improvements (08444d13) - Improved gameserver movement sync and validation.

### Update 21/10/26
* Client - Update compress.js (8f2f6d5a) - Rebuilt the compressed client bundle.
* Godot-client - android icon fixes (ce614611) - Fixed the Godot Android icons.
* Godot-client - android icon fixes (e8d1d783) - Fixed the Godot Android icons.
* Client both - pathfinder fix (70fd1a11) - Fixed the pathfinder for entities starting or ending off-centre on both clients.
* Godot-client - hud update (dda87620) - Minor Godot HUD update.
* Godot-client - android icon fix (033d2f52) - Fixed the Godot Android icon.
* Godot-client - music normalization (4cda42d7) - Normalised the Godot music and fixed looping so tracks don't fade out and jump back.
* Godot-client - android export fixes (845f023e) - Fixed the Godot Android export.
* Godot client - login screen fixes (74f1702b) - Godot login screen fixes; fields are no longer auto-focused.
* Godot-client - font fixes, user alarm improvements (1ccafcb7) - Godot font fixes, and alerts now show icons for quests, achievements and level-ups.

### Update 20/10/26
* Client-godot - item buy/sell confirm dialogues (cba1e167) - Added Yes/No confirmations to buying and selling items in the Godot client.
* Client-godot - entity name resize (ac7dd3a6) - Resized entity names in the Godot client.
* Gameserver - idle timeout feature (7e8e01e6) - Added an idle timeout that disconnects inactive players.

### Update 16/10/26
* Userserver - migrate aution, looks and userbans to prefix gs: and us: (2adbfee2) - Migrated auction, looks and ban keys to gs: and us: prefixes in the database.
* Userserver - ban fixes (85c07150) - Fixed the shared ban list key and record format.
* Gs/us - ban fixes (4d2fdf33) - Bans are now userserver-wide, and gameservers drop online players who have been banned.
* Update client reference from JavaScript to Web client (f31caa54) - Renamed the JavaScript client to Web client in the README.
* Add web client link for Android release (529230cb) - Added the web client link next to the Android release in the README.
* Update README.md - GoDot client information (6878aa64) - Added Godot client information to the README.
* Update README with GoDot Android link (6d383c2e) - Added the Godot Android link to the README.
* Header license url fix (306266c7) - Fixed the project URL in the license headers.

### Update 15/10/26
* Js/gd files LICENSE header (55c15036) - Added GPL license headers to all JS and GDScript files.
* LICENSE fixes (db0edb77) - Fixed the license files and third-party credits.
* Clients - LICENSE update (90e8b551) - Added a client LICENSE file with third-party credits.

### Update 14/10/26
* Update privacy.html (0b8f01b4) - Updated the privacy policy page.
* Client - Update privacy.html (e9a54293) - Updated the privacy policy page.
* Gs - chat logging (d9babc4a) - Added a chat.log recording every chat message with time, account, player and IP.
* Client - privacy policy update (ff3affe7) - Updated the privacy policy.
* Gs/us - remove password logs (2c189941) - Servers now redact passwords and password hashes from all log output.

### Update 13/10/26
* Godot4 - mobile export fixes (0c314c93) - Fixed the Godot mobile export and icon.
* Godot4 - export_presets.cfg unique_name updated (94ab6c9e) - Updated the Godot export package name.

### Update 12/10/26
* Godot4 - export android settings (28dc997c) - Added Godot Android export settings.
* Godot4 - sizing fixes (74af3be4) - Godot sizing fixes for the mobile bar layout.
* Godot4 - game text ui scale fix (fcfdd105) - Fixed Godot in-game text scaling with UI scale.
* Godot4 - mobile display fixes (06ca8f29) - Godot mobile display fixes: no key hints and a closer default zoom.
* Godot4 - mobile fixes (ea4d6ddd) - Godot mobile fixes, including UI scale on the login screen.
* Godot4  - client UI Scale up to 3.0 (4add3f12) - Godot UI scale can now go up to 3.0, with a bigger default on mobile.
* Godot4 - android build settings (ea8d2e55) - Updated the Godot Android build settings.

### Update 11/10/26
* Update itembackground.png (ed3ffd5e) - Updated the item background image.
* Godot4 - attack shortcut appearance fix, equipment sword hand fix (5e19fb63) - Fixed the Godot attack shortcut icon and the sword in the equipment slot.
* Gdot4 - settings, UI Settings seperate window (92906dde) - Moved Godot UI options into a separate UI Settings window.
* Godot4 - entity name zoom text fix (46d5ddc6) - Godot entity names now scale with the zoom setting.
* Godot4 - window centering when scaling fix (96862fd9) - Godot windows re-centre when scaling changes.
* Godot4 - font scaling readable fix (2c9ee6c0) - Godot text stays readable at small UI scales.
* Update export_presets.cfg (a258db71) - Updated the Godot export presets.
* Godot4 - ui settings menu scale feature (ea7d7fe7) - Added a Godot UI scale setting for menus.
* Godot4 - zoom fix (c1dcb4e6) - Fixed the Godot zoom setting.
* Godot4 - added missing tests (ca395a0f) - Added missing Godot tests.
* Godot4 - ui, menu chat button (3fa7e957) - Added a chat button to the Godot menu.
* Godot4 - web map loading fix (69244b68) - Fixed Godot map loading on web builds without threads.
* Add GoDot client link to README (6e157c74) - Added the Godot client link to the README.

### Update 10/10/26
* Godot4 - resizable chat window (b2715cbb) - The Godot chat window can now be resized by dragging its top edge.
* Godot4 - alarm box (593221fd) - Added a Godot alert box for quest and achievement notices.

### Update 09/10/26
* Client - removed node package lock file (2bf26126) - Removed the client's package lock file from git.
* Godot4 client - blank map traversal (06c1c9c6) - The Godot client shows a black loading screen during map transitions.
* Godot4 - layout fixes (801e4cd3) - Godot layout fixes for chat and bars.
* Godot4 - player entity blocking (c31afa49) - Godot players can no longer walk through other entities.
* Godot4 - font size fixes (9e31f852) - Godot font size fixes.
* Godot4 - configurable panel border/background (03ecd737) - Godot panel border and background colours are now configurable.
* Godot4 - intial commit (18fdbe70) - Initial commit of the Godot 4 client.
* Client/gs - AStar new algorithm (761c4fab) - Switched to a new A* pathfinding algorithm on client and server.

### Update 08/10/26
* Fix: CVE-2026-90711 security vulnerability (92b3207c) - Updated a dependency to fix security vulnerability CVE-2026-90711.
* Godot4 - Update audio_manager.gd (e628fa99) - Updated the Godot audio manager.

### Update 04/09/26
* Client - package.json dependencies update (d666df77) - Updated client package dependencies.

### Update 03/09/26
* Gs/us - package update, remove old deps (ebaaed6f) - Updated server packages and removed old dependencies.
* Gs - claude CW_ITEMSLOT error report fix (97c3cfbd) - Format errors now say which field failed and why.

### Update 02/09/26
* Update compress.js (aa3ba489) - Rebuilt the compressed client bundle.
* Map refactor new version 104 (43b81eca) - Refactored maps and fixed camera clamping (v104).

### Update 26/08/26
* Gameserver - claude bug fixes (baa48194) - Gameserver fixes for the spatial index and parties.

### Update 25/08/26
* Gs - mapentities fixed missing imports (71fd9e12) - Fixed missing imports in the map entities code.
* Shared/tools EntityTypes constant correction (a0623120) - Corrected the EntityTypes constants.
* Gs/us/shared/tools - wipenewquests command, and fixes to ITEMLOOT (174e7efa) - Added a wipenewquests command and fixed item loot spawning.
* Client map zip files update (ca186f84) - Updated the client map zip files.
* Client/gs - map entity node animName fix (7e8d8391) - Fixed animation names for map node entities.
* Update compress.js (799576dc) - Rebuilt the compressed client bundle.
* Update map2.json (08752fdd) - Updated map2.
* Client/gs - camera bounds overlapping click fix (00dae95a) - Fixed clicks landing on the wrong entity near camera bounds, and depleted nodes being left behind.
* Gameserver - claude harvest on moving fix (368322e9) - Harvest and node-use requests sent while walking are now carried out on arrival.
* Client - drawentityname clear on camera bounds switch (2d2f079e) - Entity names and health bars are cleared when they leave the camera bounds.
* Gs/tools - map entity area updates (6a53f392) - Map entity area updates.
* Gs - mapmanager node name fix (2bcd3aab) - Fixed node names in the map manager.
* Gs/tools - add weapontype to map entity areas (b6cf88f7) - Added a weapon type to map entity areas.
* Gs/tools - add map entity areas data feature (23cb6730) - Added data for map entity areas.

### Update 24/08/26
* Merge branch 'mapSpawnEntityCode' (90146e90) - Merged the mapSpawnEntityCode branch.
* Map manager fix add chests (ad0b87fa) - The map manager now adds chests.
* Ga - mobai return on mob target removed (89ac22c4) - Mobs no longer return home when they still have a target.
* Gs mapentities include entity node (33410002) - Included node entities in map entities.
* Gs/shared/tools - spawn map entities fixes (c7237a83) - Fixed spawning map entities; a bad spawn entry no longer stops the map loading.

### Update 23/08/26
* Us/gs - claude logging output fix (a994e7a1) - Fixed server logging output and added Node debug options.

### Update 22/08/26
* Userserver - claude reject.log fix (416f45b4) - Fixed the userserver reject.log for rejected packets.
* Userserver - console output fix (c7f919e5) - Fixed userserver console output going to the log file.
* Userserver - claude enable replay of rejected packets in console (8acf4f4f) - Rejected packets can now be replayed from the userserver console.

### Update 21/08/26
* Update _processmap.js (9b47ccbc) - Updated the map processing tool.
* Tools - map, entity type now string types (eda8393e) - Map entity types are now strings.
* Userserver - claude fixlegacylooks remove legacy fields fix (fa86acd2) - Fixed the fixlegacylooks command removing legacy fields.
* Update compress.js (7fbfcbe2) - Rebuilt the compressed client bundle.
* Client/gs/us - looks to b64 format change (4d942735) - Player looks are now stored in base64 format.
* Userserver - claude format.js fixes (f1a1ac40) - Fixed caps in the userserver format checks.

### Update 20/08/26
* Userserver - manual user account set default bank_gold and bank values (98ecd16b) - Manually created accounts now get default bank gold and bank values.
* Userserver - claude accountlogic.js moved to databaselogic.js and all references updated (00661224) - Renamed accountlogic.js to databaselogic.js.
* Userserver - claude DBH functions called in accountlogic.js instead (8b937a40) - Database calls now go through the account logic layer.
* Gameserver/userserver - claude bank_gold fixes (2d4ef6de) - Fixed account-level bank gold on both servers.
* Userserver - claude migrateGold1ToUser fix (5acf7e44) - Fixed the gold migration's already-migrated check.
* Userserver - claude re-structured database code (0160b18f) - Restructured the userserver database code.
* Userserver - claude redis.js into redis.js and migration.js (5669bfa6) - Split migrations out of redis.js into migration.js.
* Userserver - accountlogic and redis change user account bank gold (b1e65073) - Bank gold is now stored on the user account.
* Userserver - claude offline gold and gems fixes (b872f9cc) - Fixed adding gold and gems to offline accounts.
* Userserver - added debug info for migrateBankToUser and migrateGold1ToUser (0c15a306) - Added debug info to the bank and gold migrations.
* Gameserver - claude bug fixes (c314b762) - Gameserver bug fixes, including spots at x or y 0 being treated as missing.

### Update 19/08/26
* Gameserver - handleAttack interval timer check fix (6d9c1017) - Fixed the attack interval timer check.
* Gameserver - claude baseitemroomstore refactor (114a7915) - Refactored the base item store code.
* Gameserver - removeEntity player destroy fix (93e7e0db) - Fixed player removal destroying the player when changing maps.
* Gameserver - claude reduce equipment durability on player death and respawn (79a150ca) - Equipment loses durability when a player dies and respawns.
* Gameserver - claude player disconnect, call die and return mobs to spawn fix (4cc4808c) - Disconnecting players now go through the death path so mobs return to spawn.
* Client - claude user remember fix (05ea8d60) - Fixed the "Remember Login" checkbox.
* Client - claude player entity hovering fixes, Detects moved in game (d2eda702) - Fixed player hover info and target updates.
* Client - claude entity hovering info fix (c5558ab9) - Fixed entity hover info.
* Revise donation information in README (4673fbc5) - Revised the README donation details.
* Gameserver - claude code bug fixes, code optimizations (cf81f02e) - Gameserver bug fixes and performance improvements.

### Update 18/08/26
* Fix typo in donation request in README (9ca7bb4e) - Fixed a typo in the README.
* Update README with donation details and feature changes (5d8abc27) - Updated the README with donation details and features.
* Userserver - claude implemented gems offline to add gems to a user while server is online (9d21fb4b) - Gems can be added to a user while the server is online.

### Update 11/08/26
* Client - party sendPartyLeave fix (c073d8a6) - Fixed leaving a party being rejected by the server.
* Client/gs - claude chat whisper added (8643e79b) - Added chat whispers.
* Gameserver - claude fixes (cf270bb2) - Gameserver fixes, including removing per-pickup loot logging.

### Update 07/08/26
* Update lang.json (a137cded) - Updated language text.
* Client/gs - claude game disconnect error handling (6ca8ad02) - The client now shows translated gameserver disconnect errors such as "already logged in" and "banned".
* Client - claude better disconnect error handling (127da708) - The client shows the real reason when the server disconnects it.
* Client/us - claude better server error handling (83d3d34d) - Better server error handling on the client and userserver.

### Update 06/08/26
* Gs/us - claude packet error reporting (e6ca3477) - Servers now catch and report errors when encoding outgoing packets.
* Update compress.js (0c1961c1) - Rebuilt the compressed client bundle.
* Client - entity Map object instead of standard object (22911886) - The client stores entities in a Map instead of a plain object, for speed.
* Gs/us - format type max fix (d83925be) - Raised the quest object type limit so valid quest records aren't rejected.

### Update 04/08/26
* Gameserver - claude mapentities countEntityAround improvement (f5654a14) - Made counting nearby entities faster.
* Update compress.js (eb2e52c4) - Rebuilt the compressed client bundle.
* Gameserver - claude various fixes (571b57b7) - Gameserver fixes, including the "adjacent" check accepting tiles only aligned on one axis.

### Update 03/08/26
* Client - claude/me renderFrame fixes (51864d60) - Fixed the render loop when requestAnimationFrame isn't available.
* Client - claude requestAnimFrame fix (1376cd7b) - Fixed the render loop being called once instead of every frame.
* Client - claude various fixes (9d8b0dc1) - Various client fixes, plus a client code review document.

### Update 02/08/26
* Update compress.js (8f2cbe3f) - Rebuilt the compressed client bundle.
* Client - claude moved jqVariables in constructors (93aabeda) - Moved cached jQuery lookups into constructors across the client.
* Client - requestAnimFrame fix, compress update (9b78e27c) - Fixed requestAnimationFrame and rebuilt the bundle.

### Update 01/08/26
* Client/gameserver - claude various fixes (cd1f6aa7) - Removed a duplicate move call on the client and fixed a map issue on the gameserver.
* Gameserver - claude character endEffects skilleffect fix (f717c5f1) - Fixed skill effects being skipped when several ended at once.
* Gameserver - claude minor fixes (7dccc3f1) - Fixed item cooldowns being checked against the previous item's cooldown.

### Update 31/07/26
* Userserver - claude ws re-structured (53f8b1d2) - Split the userserver socket code into separate files.
* Gs - clause recv message zprefix removed (0aa58ffe) - Removed the legacy "z|" message prefix from server connections.
* Us - claude fixes (1f350ffe) - Userserver fixes, including loading the wrong player's data in a loop.
* Update compress.js (1d18bd6b) - Rebuilt the compressed client bundle.
* Client - claude remove dead/unused files (f498ae13) - Removed dead and unused client files.
* Us - claude redis.js client keys to scanKeys fix (1ef4b300) - The userserver now scans database keys instead of listing them all, and dropped unused imports.
* Client/gs/us - claude fixes (8f34df05) - Various client and server fixes.
* Client/gs/us - claude fixes and improvements (56e552f8) - Various fixes, including escaping server-supplied notification text in chat.
* Client - claude css prettify code (8ce3e312) - Reformatted the client CSS.

### Update 30/07/26
* Client - claude css remove unused styles (af17f019) - Removed unused CSS styles.
* Update compress.js (bf18001d) - Rebuilt the compressed client bundle.
* Client - userclient supress intentional disconnect window error (e2651787) - The client no longer shows an error for its own disconnect when moving from the userserver to the gameserver.
* Client - claude code fixes, improvements and optimizations (8b86f4dc) - Client fixes and performance improvements, such as not rebuilding the achievement log on every update.
* Shared - claude objectToArray fix (daae9c94) - Fixed objectToArray dropping entries with falsy values like 0.
* Shared - claude fixes (363f92c6) - Shared code fixes and cleanup.
* Shared - utils.js logging removed (f6b98ad2) - Removed leftover logging from the shared utils.
* Gs - claude fixes and improvements (a818a1e3) - Gameserver fixes, including mob area levels shifting on repeated spawns.
* Gameserver - claude code fixes (beee8851) - Gameserver fixes, including saving spawns to the wrong path.
* Gameserver - claude optimizations and code improvements (56d173b9) - Gameserver optimisations and code cleanup.
* Client/gameserver - claude code optimizations and improvements (b298a9f8) - Pathfinding and gameserver optimisations.

### Update 29/07/26
* Client - privacy update (cb558c39) - Updated the privacy page.
* Minor map2 fix (89ef2ce2) - Minor map2 fix.
* Client/gs/us/tools - version 102, and various fixes (01944edf) - Bumped to v102 with various fixes, including sending empty quest data in the right format.

### Update 28/07/26
* Client/gs/tools - various changes (a9fb2456) - Various client and server changes, including static NPCs registering for quest dialogue.

### Update 26/07/26
* Client/gs - claude various fixes (f1ead1b7) - Fixed paths being reused instead of recalculated, plus NPC, harvest and quest fixes.
* Gs/us - newquests fixes (bbe8417a) - Fixes for the new quests: every NPC gets a unique quest ID based on its map and entity ID.

### Update 25/07/26
* Gs/shared - QUESTS_NONE_2 fix (d6381fcf) - Fixed the QUESTS_NONE_2 dialogue.
* Gs/shared - npc quests improvements (13ba001e) - Improved NPC quests.

### Update 24/07/26
* Gs/tools - map2 update, weighted mobarea levels, roam fix (8c6fc5d2) - Updated map2, added weighted levels to mob areas, and fixed mob roaming.
* Gameserver - claude and manual fixes to mobareas (8d3ecedc) - Fixed mob areas spawning before the map's entities were ready.

### Update 23/07/26
* Client - teleport in same screen flicker fix (e162f921) - Fixed flicker when teleporting within the same screen.
* Client - teleport in same screen bug fix (765f67b7) - Fixed a blank map after teleporting within the same screen.
* Client/gs/tools map2 update plateau fix (a390cad4) - Fixed plateau tiles in map2 for the server.
* Client/gameserver/tools - map2 fixes (775f3136) - Map2 fixes.
* Client - maps update, hide entities out of map camera in renderer.js (83824038) - Updated maps, and the client hides entities outside the map camera area.

### Update 22/07/26
* Client - css main background and logo changes (37eb27f8) - Changed the main background and logo.
* Client map zip update. compress update (3e033e14) - Updated client map zips and rebuilt the bundle.
* Client/gs map changes (cc4077e3) - Map changes for the client and gameserver.
* Client/gs/tools - map camera bounds feature (6f186da4) - Added map camera bounds so the camera stays within an area.
* Version 101 - Because of map0 change (63c770a9) - Bumped to v101 for the map0 change.
* Client/gs - claude grid map display fixes (5fc1417b) - Fixed grid map display on the client.
* Update compress.js (2df4c56a) - Rebuilt the compressed client bundle.
* Client - css updates to drop dialogs (a6b4370c) - Updated the CSS for drop dialogs.
* Client/gameserver - claude entity merges (6d5a8c97) - Merged entity code on the client and gameserver, with attackers stored in a Map.

### Update 21/07/26
* Update compress.js (a36f3f0e) - Rebuilt the compressed client bundle.
* Config version 100 (a22d88e0) - Bumped the config version to 100.
* Shared/userserver - claude prettify (fddf4b86) - Reformatted the shared and userserver code with Prettier.
* Client/gameserver - claude prettify all files + fix incorrect import paths (0fb57934) - Reformatted the client and gameserver code with Prettier and fixed wrong import paths.
* Client/gameserver - claude merged similiar files (49de8b96) - Merged similar entity movement files.
* Gameserver - claude entity files renamed (46758b1c) - Renamed the gameserver entity movement files.
* Gameserver - claude code restructure (cb0c94c5) - Restructured the gameserver code into components.
* Client - claude added monsters disappearing/appearing logging (38a9eb2c) - Added client logging to track mobs disappearing and reappearing.
* Gameserver - claude massive code restructure (35881c81) - Large gameserver code restructure, splitting big files into folders.
* Client - claude massive code-restructure (e0f4ddf5) - Large client code restructure, converting it to ES6 modules and classes.
* Client - claude clientcallbacksquest.js fixed missing imports (3fad5d8c) - Fixed missing client imports for quests.
* Client - claude gameclient.js code restructure (22530d45) - Restructured the client game connection code.
* Client - claude inventorydialog.js code restructure (4ddcdce9) - Restructured the client inventory dialog code.
* Client - claude mapcontainer.js code re-structure (7488bafe) - Restructured the client map container code.
* Client - claude app.js code re-structure (00c4f37d) - Restructured the client app code.
* Client - rm old files (9349a483) - Removed old backup files from the client.
* Update gameinteraction.js (4c10787b) - Updated the client game interaction code.
* Client - claude gamepad.js code re-structure (dac768c7) - Restructured the client gamepad code.
* Client - claude clientcallback.js code re-structure (39784081) - Restructured the client callback code.
* Client - claude renderer.js code re-structure (7abd2aa0) - Restructured the client renderer code.
* Client - game.js re-structure import paths fixed (1a6ec29c) - Fixed client import paths after the game.js restructure.
* Client - claude game.js code re-structure (8c9c4437) - Restructured the client game.js into smaller files.
* Gamerver - claude mob.js code re-structure (cbc30436) - Split the gameserver mob code into components.
* Gameserver - claude player.js re-structure (22ed4578) - Split the gameserver player code into components.
* Gameserver - claude mapentities code re-structure (a68cfe0f) - Split the gameserver map entities code into separate services.
* Gameserver - claude packhandler re-factor (2ad5a611) - Refactored the gameserver packet handler into separate handlers.
* Gameserver - claude code structure improvements (1773d93f) - Gameserver code structure improvements, moving shared constants out of main.js.
* Gameserver - player shortcuts fix (4106d914) - Fixed player shortcuts saved in slots that are never loaded.
* Gameserver - claude code improvements (c83bd818) - Gameserver code improvements.

### Update 20/07/26
* Update compress.js (4de625d6) - Rebuilt the compressed client bundle.
* Client - claude jqShowItem scale fix (206077ae) - Fixed equipped item icons rendering too large.
* Client/gs - claude fixes to itemroom arrays, various fixes (2fcefdbe) - Fixed item room arrays and string/number ID mismatches, plus other fixes.
* Gameserver - itemstore fixes (764382ee) - Fixed the item store sending empty equipment slots.
* Client/gs - claude simplify and optmizations (647e60c6) - Simplified and optimised client and gameserver code.
* Client compress update (3e1e022a) - Rebuilt the compressed client bundle.
* Client - claude key attacking fixes (1dec8acb) - Fixed attacking with the keyboard when the target is briefly unreachable.
* Client - claude questdata object iterate fix (3e9a4f91) - Fixed iterating quest data on the client.
* Client - claude simplify large files (6b546073) - Simplified large client files.
* Client - claude simplification main js dir (fae8dbe8) - Simplified the main client code directory.
* Client - claude dir dialog removed dead code mainly (aee37762) - Removed dead code from the client dialogs.
* Client - claude dir entity simplification (3654482a) - Simplified the client entity code.
* Client - claude dir data simplifications (6a39ffc9) - Simplified the client data files.
* Gameserver - claude code simplification (ba6ec07d) - Simplified the gameserver code.
* Client/gs G_DEBUG config (41363889) - Added a debug setting to the client and gameserver config.

### Update 19/07/26
* Gameserver - claude debug fixes (6c8f963e) - Gameserver debug fixes.
* Client - player.js isNextTooTile utils import (564e0f36) - Fixed a missing import for isNextTooTile on the client.
* Client/gs - entity isNextTooTile added (9247aab0) - Added an isNextTooTile check to entities.
* Update compress.js (e827f385) - Rebuilt the compressed client bundle.
* Client - canvas width/height fix (c41d2983) - Fixed the canvas width and height being ignored.
* Client/gs map tile grid type change (68dd20aa) - Changed the map tile grid type.
* Client player harvest fixes (a658721b) - Fixed harvesting when clicking far corners of a tile.

### Update 18/07/26
* Client - player target minor fix to clicking entity when next too (5fc0029f) - Fixed clicking an entity that is next to the player.
* Client - click target fixes (5116167b) - Click targeting fixes.
* Client - game.js fix target entity error (8d83d95c) - Fixed a targeting error on the client.
* Client - game.gs mobile target fix (788181e7) - Fixed targeting on mobile.
* Client - game.js player targetting fixes (05eeb91a) - Clicking an already-targeted entity again now acts on it.
* Client - game.js harvest fixes (d2328562) - Harvest fixes on the client.
* Client/gs - minor changes (1ebf46e3) - Minor camera and movement changes, using rounding instead of truncation for tile positions.
* Client - moving to around a collision tile fix (c5dd2a48) - Fixed moving to tiles around a blocked tile.
* Gs - claude improvements (4bf513d9) - Gameserver improvements, including less logging on mob path requests.
* Update log.js (924419c8) - Updated the client logger.
* Gs - claude logging fixes (a6817f7f) - Gameserver logging fixes on hot paths.

### Update 17/07/26
* Gs - packet format completeQuests crash fix (b8d266e4) - Fixed a crash for players with no completed quests saved.
* Client/gs minor canReach fix (6eb0fd4d) - Minor canReach fix.
* Client/gs - isWithinDist fixes (9ff61e16) - Fixed isWithinDist distance checks.
* Update compress.js (3f2638e7) - Rebuilt the compressed client bundle.
* Client - claude attacking range target fix (b1b4aabf) - Attacks now respect the weapon's attack range instead of a fixed one-tile check.
* Update compress.js (3de1e80c) - Rebuilt the compressed client bundle.
* Gs - base item fixes. worldhandler sendToUserServer fix (6b58c3d0) - Base item fixes, and fixed the gameserver sending to the userserver before its connection existed.
* Update compress.js (b98d2e03) - Rebuilt the compressed client bundle.
* Client/gs - entity canReach fixes (ab10e9c3) - Fixed canReach checks for entities, including diagonals.
* Update compress.js (73c95b92) - Rebuilt the compressed client bundle.
* Userserver - claude offline gold fix (2e07cec0) - Fixed offline gold transfers.
* Userserver - claude offline gold fixes (040a6680) - Fixed offline gold transfers.
* Us - claude migrate bank gold to user, and remove old player bank gold and items (bf491c54) - Migrated bank gold to the user account and removed old per-player bank gold and items.
* Userserver - bank items migrated to be user account bound (28425c0f) - Bank items are now tied to the user account instead of each player.
* Gs - claude gold fix (744bc9c9) - Fixed gold loading on the gameserver.
* Gs - fix to attack interval, client - fix to store price for multiple items (c67483d0) - Fixed the attack interval, and the store price when buying several items.
* Gs/us claude gold fixes (e7445e09) - Gold fixes on both servers: gold is now sent as two separate values.
* Gameserver - claude comments update. no code fixes (ae6da005) - Updated gameserver comments only.

### Update 16/07/26
* Gameserver - claude processWho performance improvment (7a391a4f) - Improved processWho performance.
* Userserver - claud and manual fixes, redis stripped of logic code and in new class account logic (019facb9) - Moved account logic out of redis.js into a new account logic class.
* Gs/us - claude gold fix 2 (0539c42e) - Repaired corrupted gold fields and fixed the gold update script.
* Gameserver - claude gold fix (2722c47b) - Fixed gold parsing for missing or corrupted values.
* Userserver - removed some user logic from redis and fixes (9877bbfb) - Moved user logic out of redis.js and fixed a duplicate declaration error.
* Userserver - claude user security fixes (b1bf5f5a) - Userserver security fixes, including the change-password command saving hashes that broke logins.
* Userserver - claude salt/hash fixes, packet handling (10eb2f8f) - Fixed password salt and hash handling, and packet handling.
* Gameserver - claude improvements (1ae61c5f) - Gameserver improvements, such as finding a mob's top target without sorting.
* Gameserver - claude fixes (5a5cbabc) - Gameserver fixes, including the modgold console command.
* Gameserver - claude fixes (2f641175) - Gameserver fixes, including reloading the auction.
* Gameserver - claude fixes (c12a928e) - Gameserver fixes for trap areas, items, quests, shops and user handling.
* Gameserver - effecthandler applyStacking fix (1e79dbb9) - Skill effects on attack, defense and damage now stack instead of overwriting each other.
* Gameserver - claude fixes (fafbe857) - Gameserver fixes for quest data, effects and tasks.
* Gameserver - claude exploit fixes (d5c70385) - Gameserver exploit fixes for effects, items, packets and login handling.
* Gameserver - mob added returning debugging (8d595864) - Added debugging for mobs returning to spawn.
* Gameserver - mob returning to spawn fix (bff141a4) - Fixed mobs getting stuck when their return-to-spawn path is interrupted.
* Update compress.js (aaa79d6e) - Rebuilt the compressed client bundle.
* Client/userserver username/password lockout attempts (c086290f) - Added lockouts after too many wrong username or password attempts.
* Client - menu/button color fixes (8f4aef1f) - Menu and button colours now apply on the login screens too.
* Client - player name taken fix (0f64a649) - Fixed the player create button staying stuck when a name is taken.
* Client/gameserver - claude fixes and dead code removal (2add3e1f) - Fixes and dead code removal on the client and gameserver.
* Client - fetchjsonsync moved to js/lib (8f2de0ff) - Moved fetchJsonSync into the client's lib folder.
* Gameserver/userserver - claude fixes, sh scripts converted to LF's (f484ba2d) - Server fixes, including "find N" quests needing N+1 finds, and converted shell scripts to LF line endings.
* Gamerver/shared - claude fixes (c3e6c625) - Gameserver and shared data fixes, including notification text never loading.
* Gameserver/shared - claude fixes (99973bad) - Gameserver and shared data fixes for items, harvesting and NPCs.
* Gameserver - claude fixes (beabb4fb) - Gameserver fixes.
* Gameserver - claude fixes (eee54130) - Gameserver fixes for areas and skills.
* Gameserver - claude fixes. client - compress update (3b777ba6) - Gameserver fixes and optimisations, and rebuilt the client bundle.

### Update 15/07/26
* Gameserver - claude fixes (c4de8e7f) - Gameserver fixes for NPC movement and items.
* Client/gs/us - claude common utils.js moved to shared (534153ff) - Moved the common utils.js into the shared folder.
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (9b73bbf7) - Merged changes from GitHub main.
* Link-shared files (5b319ff5) - Fixed the shared folder link script.
* Update README with shared directory setup instructions (5efea4bd) - Added shared directory setup instructions to the README.
* Update .gitignore (004db96a) - Git-ignored the userserver shared link.
* Update .gitignore (778d2ae5) - Git-ignored the release zips.
* Shared package fix (4f08025a) - Fixed the shared package file.
* Shared fixes (87032efe) - Added the shared data files.
* Shared fix (28419909) - Removed duplicate shared type files.
* Shared fix remmoved old js types files (f5e729ce) - Removed old shared type files.
* Shared data in it's own directory now (34381157) - Moved shared data into its own directory.
* Us - claude login fix (23bdb167) - Fixed a userserver login issue with pending loads being deleted too early.
* Client/us fixes (d390f573) - Client and userserver fixes, including a player getting stuck mid map transition.
* Client/gs data cleanup (2fc41eba) - Cleaned up client and gameserver data files, with cache-busting on data requests.
* Client/gs/us utils function fix (b535da7c) - Fixed a utils function.
* Client/gameserver claude fixes to player teleporting on same map (5a72582a) - Fixed players teleporting within the same map.
* Client/gs/us utils structure update and consolidation (6f8843d3) - Consolidated the utils files across client and servers.
* Client - utils filename change (823bc682) - Renamed the client utils file.
* Client/gs - claude fixes (122bdaa1) - Fixes including a cap on auction listings.
* Fix gs/us launch bat npm update fix (53b8e957) - Fixed npm update in the Windows server launch scripts.
* Us - claude pending login fixes (29328616) - Fixed pending logins left behind when a client disconnects mid-load.
* Us - claude format WU_PLAYER_LOADED fix (084b1704) - Fixed the player-loaded message format.
* Gs/us - multiple clients login fix (42d5ce2a) - Fixed logins when several clients log in at once by matching each load to its player.
* Client - claude fixes (4bf24803) - Client fixes.
* Client/gs/us - claude fixes and some manual fixes (5ea7a1f2) - Fixes across client and servers, including skill effects not stopping cleanly.

### Update 14/07/26
* Gameserver - claude fixes and improvements (70e971bd) - Gameserver fixes and improvements for areas, effects and harvesting.
* Gameserver - claude optimisation fixes (daed465b) - Gameserver optimisations for packet formats and tasks.
* Update Android release link in README (a9f85d5c) - Updated the Android release link in the README.
* Client - windows color fix (c49c7bec) - Fixed window colours.
* Client - window/menu color fixes (82410dd0) - Fixed window and menu colours.
* Client - player startKeyMovement moved into game player object instance (11ae8ed7) - Moved player key movement into the player object.
* Userserver - claude removed dead code (557fb3e9) - Removed dead userserver code.
* Gameserver - claude var conversions to let/const fixes (69f72585) - Converted gameserver var declarations to let/const.
* Gameserver - claude fixes and comments (2ecbbc75) - Gameserver fixes and comments, including less logging on path requests.
* Client checkTeleport fix, key movement fixes to align to grid during movement (f2b82f1f) - Fixed teleports while targeting, and key movement now aligns to the grid.
* Userserver format banDateMax fix (1a05f2f4) - Fixed the maximum ban date check.
* Client appearancedialog unlock appearance fix (f2202b6f) - Fixed unlocking appearances in the looks dialog.
* Client - claude fixes equality and var to let/const (2716b01e) - Client fixes for equality checks and var to let/const.
* Client - claude fixes (69f4d52e) - Client fixes.
* Client - claude fixes (4cfdc39b) - Client fixes, plus a code review notes file.
* Client claude minor key move fixes (e8cccda1) - Minor key movement fixes.
* Revert "client claude minor key move fixes." (fa771c16) - Reverted "client claude minor key move fixes".
* Client claude minor key move fixes (1f4cf93a) - Minor key movement fixes.
* Client - minor fix to targetting onStopPathing, compress update (4d1e9fb9) - Minor targeting fix and rebuilt the bundle.

### Update 13/07/26
* Client - claude game player if onStopPathing called and have target, call game makePlayerInteractNextTo (b9a6b3aa) - When the player stops next to a target, the client now interacts with it.
* Client - player setTarget override removed (615d5769) - Removed the player setTarget override.
* Client - claude player targetting auto-attack fixes (0f7ddb7b) - Fixed player targeting and auto-attack.
* Client - minor target fix (66bf9e12) - Minor targeting fix.
* Client - claude fix some targetting issues when directly facing entity (6e5bf006) - Fixed targeting an entity the player is directly facing.
* Client - claude player targeting fixes (adb587f3) - Fixed player targeting before attack range was set.
* Client - kay movement target fixes (f6b96858) - Key movement targeting fixes.
* Client - mapcontainer bug fixes (a00b47a6) - Map container bug fixes.
* Client - lookAt when stopped fixes (af1227ae) - Fixed looking at a target when stopped.
* Gameserver/userserver packet format fixes (f3b6ebbd) - Fixed packet formats and removed unused packets.
* Gameserver packet CW_TELEPORT_MAP minor validation fix (a4581d64) - Fixed validation for map teleport packets.
* Gameserver/userserver format fixes and added better error handling (2f7f51df) - Packet format fixes with clearer error messages.
* Gameserver format fix, node-pre.gyp package dependency removed, client debug removed (72f2eedb) - Gameserver format fix, removed the node-pre-gyp dependency, and removed client debug output.
* Gameserver - claud zod format fixes (566bf5df) - Fixed the Zod packet format checks.
* Client send config values, gameserver format replace with zod for data validation (b5199aed) - The client sends its config values, and the gameserver now validates packets with Zod.
* Version 99 (14588042) - Bumped build versions to v99.
* Gameserver - main.checkSaved scheduler poll update (d02e39f0) - The gameserver save check now uses the shared scheduler.
* Gameserver - claude schedule fixes and optimizations (9b412310) - Gameserver scheduling fixes and optimisations.
* Client/gameserver - claude fixes and optimizations (f3c02519) - Client and gameserver fixes, including repeat attack animations.
* Client/gameserver AStar grid fix (20348a8d) - Fixed the A* grid.
* Gameserver - findpath getshortgrid optimization (cc340d2b) - Optimised the pathfinding grid size.
* Client/gameserver AStar optimization (9aef21c4) - Optimised the A* pathfinder.
* Gameserver spatial map size change with comments (5efeb22e) - Changed the gameserver spatial grid cell size.

### Update 12/07/26
* Gameserver - claude optimization (79f3eaf1) - Gameserver optimisations for entity areas and players.
* Gameserver - claude fix and optimizations (04a0861e) - Gameserver fixes and optimisations, only updating the spatial grid when an entity changes cell.
* Gameserver - claude optimize fix (8e8a9478) - Gameserver optimisations, removing logging on every skill cast.
* Update shortcuthandler.js (1b8c02be) - Updated the shortcut handler.
* Client - claude gamepad main buttons fix (92320a56) - Fixed the main gamepad buttons.
* Initial commit (ee7385fc) - Gamepad and utility updates.
* Client/gameserver map changes (55d0547c) - Map changes for the client and gameserver.
* Client/gameserver player chests added (b85edf24) - Added chests that players can open.

### Update 11/07/26
* Client/gs claude fixes (6fc15bc7) - Client and gameserver fixes, including avoiding duplicate JSON encoding.
* Client claude fixes (d01dbd11) - Client fixes for stats and items.
* Userserver claude fixes (34eac97f) - Userserver fixes, including account removal being rejected by the format check.
* Gameserver claude fixes, updated client compress.js (d0c9baf9) - Gameserver fixes, including a crash when harvesting with the wrong tool.
* Gameserver claude various fixes (090dc62b) - Gameserver fixes, including a missing import that broke PvP drops.
* Client/gameserver claude fixes and improvements (7e52cf23) - Client and gameserver fixes, removing the Array parseInt monkey-patch.
* Gameserver claude fixes (f1005d56) - Gameserver fixes, including the modgold console command.
* Update README with news on code improvements (805bdf4c) - Added news about the AI-assisted code improvements and ES6 conversion to the README.
* Gameserver - logging debug, packet mapping, client/gameserver AStar optimization (dc0178b2) - Gated hot-path logging behind debug, mapped packets, and optimised A*.
* Update compress.js (78cdb02d) - Rebuilt the compressed client bundle.
* Client - claude various code fixes (24e2f7b4) - Various client fixes, with a code review document.
* Client - claude fixes (commenting and logging) (2614fdc8) - Client fixes, mainly comments and logging, and removed a dead render method.
* Client - renderer showCutScene fixes (4378602f) - Cutscene letterbox bars can now be turned on and off.
* Client claude fixes (2b48470b) - Client fixes for skills and entities.
* Client - player getting jammed after attacking fix (964c9eef) - Fixed players getting stuck after attacking, caused by shared animation state.
* Gameserver claude improvements (40027456) - Gameserver improvements, including eating from an empty slot.
* Gameserver npc grid position fix (d16d94c8) - Fixed NPC grid positions.

### Update 10/07/26
* Gameserver better grid positioning for npc's (95eac2c1) - Better grid positioning for NPCs.
* Client/gameserver npc positioning altered so npc in grid center, also pathing fixGridPosition disabled (40a2be1e) - NPCs are now positioned in the centre of their tile.
* Client who distance changed to 64 (d71c2789) - Changed the client "who" distance to 64.
* Update compress.js (20cb122b) - Rebuilt the compressed client bundle.
* Some fixes (af6367bf) - Some fixes for areas and NPCs.
* V98 change (77b03827) - Bumped build versions to v98.
* Client claude fixes (5c6ebf2d) - Client fixes, including removing duplicated methods.
* Client minor fixes targeting, remove entities fix, and entity lookAtEntity fix (a5b4460a) - Minor targeting fixes, entity removal fix and lookAtEntity fix.
* Client - claude fixes (1f46f4c2) - Client fixes, including undeclared variables and an impossible length check.
* Packet handling fix (9746db22) - Fixed packet handling.
* Gameserver - removed some move code (0dbe4bf1) - Removed some movement code from the gameserver player.
* Gameserver - claude fixes (962ecbed) - Gameserver fixes, including the weapon slot not being excluded from crit defence.
* Gameserver claude fixes with some manual fixes (995a2ed8) - Gameserver fixes, including chests missing an import.
* Gameserver - claude fixes (32005d1e) - Gameserver fixes and dead code cleanup.
* Gameserver minor fixes (0e8a7f98) - Minor gameserver fixes for items and traps.
* Gameserver crash bug fixes (20050067) - Fixed gameserver crashes, including door and portal detection.
* Fixes (2b5d2787) - Various fixes.
* Client appearancedialog.js update look fix (23438d35) - Fixed updating looks in the appearance dialog.
* Client html module fix (e650b208) - Fixed module loading in the client HTML.
* Client appearancedialog.js player scope fix (007564ad) - Fixed player scope in the appearance dialog.
* Gameserver npc orientation fix (7c897d51) - Fixed NPC facing direction.
* Client renderer.js minor fix to map grid caching (559ea5af) - Minor fix to map grid caching in the renderer.
* Client var's replaced with const/let (d8d2e550) - Replaced client var declarations with const/let.
* Gameserver fixes (bd4bd6ad) - Gameserver fixes for quests and loot.

### Update 09/07/26
* Client cls.Class converted to es6 modules (a664ea69) - Converted the client from AMD modules and Class.extend to ES6 modules and classes.
* Minor sprite fix (cb15156e) - Minor sprite fix.
* Client claude fixes (2b76bacd) - Client fixes, including setting form fields with .val().
* Gameserver formulas.js import letter casing fix (32c58d71) - Fixed import letter casing in formulas.js.
* Gameserver vars converted to let/const es6 syntax (dfcaf085) - Converted gameserver var declarations to let/const.
* Delete shared files not needed (04126ef2) - Deleted unneeded shared files.
* Userserver es6 let/const replacements from var, lib/class removed as should not be used (11d3d16e) - Replaced userserver var declarations with let/const and removed the old class library.
* Userserver claude fixes (e1b7f550) - Userserver fixes, including an undefined world distribution function.
* Fixes (2595ef61) - Fixes for packet broadcasting and mob AI.

### Update 08/07/26
* Import fixes (55da7253) - Fixed imports.
* Missing utils import fixes (d400ab50) - Fixed missing utils imports, and compressed messages decoding the wrong part.
* Fixes (c2552293) - Fixes to packet handling, shops and message formats.
* Claude - gameserver re-launch fix (e4091ff7) - The gameserver now tells the userserver it is shutting down, fixing relaunches.
* Fixes (a1a8bdd9) - Fixes to utils and common types.
* Gameserver es6 (32dd2510) - Converted the gameserver to ES6 modules.

### Update 07/07/26
* Es6 user server initial commit (5c1af984) - Initial commit of the ES6 userserver.
* Item drop fix (4e7e41e3) - Fixed item dropping.
* Store item sell fix (4e7016ab) - Fixed selling items in the store.
* Update compress (7d3c2c18) - Rebuilt the compressed client bundle.
* Login fix, spatial fix, teleport sprite fix (46fd557d) - Login fix, spatial fix and teleport sprite fix.

### Update 06/07/26
* Various (39df1640) - Various changes; weapon durability and player stats now affect damage.
* Initial commit (7c383ee2) - Gameserver entity and movement changes.

### Update 30/06/26
* Mobile target fixes (14d1625d) - Mobile targeting fixes.
* Minor fix to key movement grid snapping (822657c5) - Minor fix to key movement grid snapping.

### Update 29/06/26
* Stripped movement needing to be isGridAligned (bf768801) - Movement no longer requires being aligned to the grid.
* FixGridPosition fix (c2ee77aa) - Fixed fixGridPosition.
* Minor fixes, avoid player jamming (2384b627) - Minor fixes to stop players getting jammed.
* Key movement fixes, map collision array type fix, loot co-ordinates fix (a6c32040) - Key movement fixes, map collision array type fix and loot position fix.
* Variable gridExtra fix (e59a0c0b) - Fixed the gridExtra variable.
* Update compress.js (ca86f323) - Rebuilt the compressed client bundle.
* Pathing fixes, findpath function revised (6f6f021e) - Pathing fixes; findPath now uses A* directly with straight-line paths.

### Update 28/06/26
* Initial commit (b6220d74) - Client movement changes for key interrupts.

### Update 27/06/26
* Update compress.js (9df6039a) - Rebuilt the compressed client bundle.
* Client player movepath fixes (f43fa674) - Client path movement fixes, snapping to the nearest grid point.
* Client mobile movement/touch fixes (1cc6d584) - Client mobile movement and touch fixes.

### Update 26/06/26
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (31c85a26) - Merged changes from GitHub main.
* Various client/server path movement fixes (294d9d0f) - Various client and server path movement fixes.
* Enhance README formatting with bold text (6ed05498) - Bolded the links in the README.

### Update 25/06/26
* Revise game description in README (b7fcccd2) - Revised the game description in the README.
* Enhance README with new features and resources (08f7c88b) - Added new features and resources to the README.
* Enhance README with game features and links (c8631e7c) - Added game features and links to the README.
* Client path movement orientation fix (f1f1f4c3) - Fixed facing direction during path movement.
* Server user timeout feature (1ffa6b70) - Added a server user timeout.

### Update 24/06/26
* V97 (a68db2d4) - Bumped build versions to v97.
* Map grid fixes (6219b18f) - Map grid fixes.
* Update compress.js (7f26ffb3) - Rebuilt the compressed client bundle.
* Removed map grid separate chunk files (01ed40ce) - Removed separate map grid chunk files.

### Update 21/06/26
* Pathing fixes (3a373c8b) - Pathing fixes, removing unnecessary path nodes.
* Skill fixes (e1dc31ae) - Skill fixes.

### Update 20/06/26
* Compress update (0b800d06) - Rebuilt the compressed client bundle.
* Client - player.lookAtEntity abort if moving fix (be8b0f93) - The player no longer turns to look at an entity while moving.

### Update 19/06/26
* Misc fixes (2566c76b) - Misc movement fixes.

### Update 17/06/26
* Initial revision (55c6703b) - Movement and mob area changes.

### Update 16/06/26
* Path fixes (3af59b47) - Path fixes.

### Update 15/06/26
* Valid path function name changes, (7ffd7bca) - Renamed the path validation functions.

### Update 14/06/26
* Minor gs updater fix (8e2a62df) - Minor gameserver updater fix.
* Client player key movement fixes and updater fixes (36a959f7) - Client key movement and updater fixes.

### Update 12/06/26
* Minor fixes (277b959d) - Minor gameserver fixes.
* Path movement fixes (c82d77e8) - Path movement fixes.

### Update 11/06/26
* Client keyboard movement fix (327eb613) - Client keyboard movement fix.
* Find direct path mid point fix (31d77a94) - Fixed the direct path mid point.

### Update 10/06/26
* Gs damage fix (04ca98ae) - Gameserver damage fix.
* Respawn fixes, modhp and modep fixes, mob return spawn fix (782ba6b2) - Respawn fixes, HP and EP change fixes, and mob return-to-spawn fix.

### Update 09/06/26
* Minor move fix (f1d242b7) - Minor movement fix.
* Move fixes (b8d23a3c) - Movement fixes.
* Move path move reset fixes (3abde62d) - Fixed resetting movement paths.
* Move path fix (62563969) - Movement path fix.

### Update 08/06/26
* Move path fixes (a75a71a1) - Movement path fixes.
* Moving path stopping fixes (844b5b29) - Fixed stopping during path movement.

### Update 06/06/26
* Gs move fix (66dd2e23) - Gameserver movement fix.
* Merge branch 'map_addition' (7354b73d) - Merged the map_addition branch.
* Update compress.js (e72ebba4) - Rebuilt the compressed client bundle.
* Update compress.js (e1570372) - Rebuilt the compressed client bundle.
* Movement fixes (9226b627) - Movement fixes for stopping and path steps.
* Minor fixes (8cc2ff64) - Minor client and server fixes.

### Update 05/06/26
* Gs mob roam enabled (146f90b9) - Enabled mob roaming on the gameserver.
* Mobile touch fixes, drop item fix (c0210077) - Mobile touch fixes and an item drop fix.

### Update 04/06/26
* Astar turn fixes and code refactor, client key move attack bug fix (17d7c4d1) - A* turn fixes and refactor, shortening paths to corners, and fixed attacking during key movement.
* Minor astar fix (cc0faec6) - Minor A* fix.
* Astar fixes, workaround separate functions (93b9055e) - A* fixes.

### Update 03/06/26
* Fixes (d1539b1c) - Various fixes, including loading indicators on the login buttons.

### Update 02/06/26
* Gameserver hopefully fixed memory corruption (503750ed) - Attempted to fix memory corruption on the gameserver.
* Fix gs mob spawn and returning delays (bd8b9f18) - Fixed mob respawn and return-to-spawn delays; mobs respawn inside their area.
* Some pathing fixes, bug respawning present (5aad19ea) - Some pathing fixes (respawn bug still present).

### Update 01/06/26
* Mobile click fixes (20a77b5b) - Mobile click position fixes.
* Map zips and client compress update (4e86d94c) - Updated map zips and the compressed client bundle.
* Map orientation traversal fixes (d117b8bc) - Fixed player facing direction when moving between maps.
* Update (e4cec012) - Map portal and teleport updates.

### Update 31/05/26
* Update (9165022c) - Movement, camera and pathing updates.

### Update 30/05/26
* Updates (9484cbf8) - Map2 updates.
* Map addition (f7a569d6) - Added new maps.
* One version number for game and user server now (17f43dbf) - The game and user servers now share one version number.
* Version update (a12549ca) - Version update.
* Map teleport fixes (8240464a) - Map teleport fixes.
* Compress update to teleport map fix (7c99f0cc) - Rebuilt the compressed bundle for the teleport fix.
* Map teleporting fixes (58befd68) - Map teleporting fixes.
* Map format fixes (c2979e3e) - Map format fixes.

### Update 28/05/26
* Target window bar moved, energy bar dropped (2782d425) - Moved the target window bar and removed the energy bar.

### Update 27/05/26
* Rm some console warn logging (666fe6f7) - Removed some console warning logging.
* Initial commit (478deab9) - Movement stop handling changes on client and gameserver.

### Update 25/05/26
* Rm old code (7f5f0b36) - Removed old movement code.
* Movement fixes (ca935820) - Movement fixes.

### Update 23/05/26
* Gameserver movement fixes (16b5e316) - Gameserver movement fixes for invalid paths.
* Fixes (44e37072) - Fixes, and git-ignored server zips.
* Rm some logging (f5de2003) - Removed some logging.
* Movement fix (95aa5f53) - Movement fix.
* Movement fixes (880380e3) - Movement fixes.

### Update 22/05/26
* Fixes (248f4650) - Fixes for equipment and the user.
* Update .gitignore (c3663391) - Updated .gitignore.
* Fixes (17911e11) - Fixes to the pathfinder and user movement.
* Movepath fixes (8c8fb7e5) - Movement path fixes.

### Update 21/05/26
* Delete client.zip (26b57666) - Deleted client.zip from the repo.
* Movement fix, and node quest summary fix (129a31f0) - Movement fix and a node quest summary fix.
* Small fixes (8923980e) - Small fixes.
* Minor fix (1dcfb98b) - Minor player fix.
* Minor fix (f99021b3) - Minor player fix.
* Cfg version update 95 (092f4377) - Bumped the config version to 95.
* Update compress.js (0d532357) - Rebuilt the compressed client bundle.
* Simple death animation fix (316e5725) - Fixed the death animation.

### Update 20/05/26
* Small fixes (ecc32eda) - Small player fixes.
* Update compress.js (3366754f) - Rebuilt the compressed client bundle.
* Build updates (3bb7824d) - Build script updates.
* Small fixes (953020cf) - Small fixes for player stats.
* Initial commit (29a1feb4) - Item, stats and data loading changes.

### Update 15/05/26
* Server shortcut fix (0b5de111) - Server shortcut fix.

### Update 14/05/26
* Shortcut fix (70e3a484) - Shortcut fix.

### Update 12/05/26
* Fixes (986a6ac8) - Fixes to entity movement paths and orientation.
* Fixes (1409ef9c) - Character and movement fixes.
* Fixes (925ebe5a) - Animation and entity fixes.

### Update 11/05/26
* Minor fix (0eabf12a) - Minor entity fix.
* Fixes (11ba1196) - Entity and character fixes.

### Update 10/05/26
* Update (811cc2b7) - Character, movement and map updates.

### Update 08/05/26
* Fixes (1dae14fa) - Fixes, including mob HP and EP maximums.

### Update 07/05/26
* Various fixes (b102f498) - Various fixes to characters and skill effects.
* Refactor (43527337) - Refactored characters and the client app.

### Update 05/05/26
* Small target fixes (c98480cc) - Small targeting fixes.

### Update 03/05/26
* Entity sprite improvements, misc fixes (b60c7b1f) - Entity sprite improvements and misc fixes.

### Update 01/05/26
* Move attack fixes, hp mod bug fix (3e3ee797) - Move-to-attack fixes and an HP change bug fix.

### Update 28/04/26
* Move attack minor fix (a0ecb40e) - Minor move-to-attack fix.

### Update 26/04/26
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (ab12b549) - Merged changes from GitHub main.
* Attack move fix (2bfbd092) - Move-to-attack fix.

### Update 06/04/26
* Update index.html (f3af74b3) - Updated index.html.
* Update (47e8bbb4) - Updated client libraries and HTML pages.

### Update 30/03/26
* Minor fix (4599bc7b) - Minor renderer fix.
* Tile render optimization 2 (faf6b029) - Further tile rendering optimisation.
* Tile redraw optimization and misc fixes (1232ec0a) - The tile grid is only redrawn when it changes, plus misc fixes.

### Update 01/01/26
* Update README.md (24ceefa8) - Updated the README.
* Docs update (e6d9b535) - Updated the README and CHANGELOG.

### Update 31/12/25
* Update README.md (7398eac8) - Updated the README.
* Update README.md (dace9343) - Updated the README.

### Update 21/12/25
* Update compress.js (9fb58bc1) - Rebuilt the compressed client bundle.
* Updates - auto attack system (094829e3) - Added an auto-attack system.

### Update 02/12/25
* Movement click fix (72735fd4) - Movement click fix.

### Update 01/12/25
* Fps fixes (8e036a47) - FPS fixes for the render loop.
* Fixes latest (cea95742) - Latest fixes to the camera, movement and rendering.

### Update 30/11/25
* Fixes (2d84c406) - Fixes for mob areas, maps, packets, groups and quests.
* Minor fixes (654389c1) - Minor fixes, and added an advanced pixel-based A* pathfinder.

### Update 22/11/25
* Latest files (7346f4c9) - Latest UI and dialog files.

### Update 21/09/25
* New quest fixes (a939b728) - New quest fixes.
* Quest missing data xp bug fix (0330d28e) - Fixed quests with missing data giving no XP.

### Update 20/09/25
* Fixes to quest system (fd8408bd) - Quest system fixes.
* Quests revision (7ad64862) - Revised the quest system, converting old quest data.

### Update 17/09/25
* Gameserver - revised the rewards code (247f1d23) - Revised the quest rewards code.
* Quest fixes (4585ce8c) - Quest fixes.

### Update 16/09/25
* Quest system modified, rewards added, experimental only (af577887) - Modified the quest system and added rewards (experimental).

### Update 11/09/25
* Version 94 (c55693e6) - Bumped build versions to v94.

### Update 10/09/25
* Update .gitignore (a631e095) - Updated .gitignore.
* Zips (6c242b32) - Added map zips.
* Update client compress.js (8c4f41f3) - Rebuilt the compressed client bundle.
* Map tool fix - tilesheet multiple properties (4ff99593) - Map tool fix for tiles with multiple properties.

### Update 09/09/25
* Map converter fixes (bd375490) - Map converter fixes.

### Update 08/09/25
* Map tools added. new map1 (799f30e0) - Added map tools and a new map1.

### Update 30/08/25
* Various fixes, shortcut bar layout choice setting (b4bf1988) - Various fixes and a setting to choose the shortcut bar layout.

### Update 29/08/25
* Minor hud adjustments (ef897680) - Minor HUD adjustments.
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (b1015ca3) - Merged changes from GitHub main.
* Appearance changes (8f68046f) - Appearance and UI style changes.

### Update 28/08/25
* Update README.md (54acc7a8) - Added an icon credit to the README.

### Update 27/08/25
* Update TODO.txt (bcc5f409) - Updated the TODO list.
* Minor fixes (ca6d76ce) - Minor fixes.
* Update to compress (c6282d6b) - Rebuilt the compressed client bundle.
* Changes to packet sending (0cb24a5a) - Changed how packets are sent from the gameserver.

### Update 24/08/25
* Damage adjustments (21dd5697) - Adjusted player and mob damage.

### Update 22/08/25
* Minor fixes (d8d32e78) - Minor fixes for areas, mobs, NPCs and players.

### Update 21/08/25
* Minor fix (48baf3cb) - Minor player fix.
* Damage fixes (9f92c00e) - Damage fixes, tracking damage dealt and taken per attacker.
* Fixes to player/mob die events, fix xp bug, handleparty moved to partyhandler (8daa8839) - Fixed player and mob death events and an XP bug, and moved party handling into its own handler.

### Update 18/08/25
* Gameserver - message set sprite fix (141e8610) - Fixed the set-sprite message.
* Fixes (0658ca01) - Fixes for areas, effects and characters.
* Minor fix to callbacks (effd8a75) - Minor fix to character and mob callbacks.
* Various fixes (4dca1166) - Various fixes; replaced set-sprite with swap-sprite and looks messages and cleaned out old sprite data.

### Update 16/08/25
* Fixes (1d632967) - Camera, player and quest fixes.

### Update 14/08/25
* Fixes to desktop rendering (565bc0e4) - Fixed desktop rendering and removed the old tilemap library.

### Update 13/08/25
* Rendering improved, min/max damage adjusted (d0babab7) - Improved rendering and adjusted min/max damage.
* Update astar.js (357201af) - Updated the A* library.
* Minor fixes (8058a5fd) - Minor fixes.
* Minor fixes (34cb9c42) - Minor fixes for the store and auction dialogs and settings.
* Item cooldown fix (788a65d2) - Item cooldown fix.
* Item cooldown fixes (c373caab) - Item cooldown fixes.
* Tiny correction to cooldown (56719486) - Small correction to cooldowns.
* Inventory cooldown fixes (d2e8ed6b) - Inventory cooldown fixes.
* Daily build (untested) (3af32494) - Daily build (untested) with dialog and equipment handler changes.

### Update 12/08/25
* Client/clientcallbacks removed uneeded deps (55355d3b) - Removed unneeded client callback dependencies.
* Shortcut item cooldown fix (38bfa5f1) - Fixed item cooldowns on the shortcut bar.
* Compress.js update (7f0dadb3) - Rebuilt the compressed client bundle.
* Minor fix (4a4e8991) - Minor inventory fix.
* Nightly build untested (9e0e9fca) - Nightly build (untested) with inventory and equipment changes.

### Update 10/08/25
* Targeting fix, defence change, minor fixes (66b52ca8) - Targeting fix, defence change and minor fixes.

### Update 09/08/25
* Block user logging in when player in use in world (40472cb8) - Blocks logging into an account while one of its players is already in the world.
* Minor fixes to error handling (70b3e3c1) - Minor error handling fixes.
* Better logging in user and player (0a4cf887) - Better logging for users and players.

### Update 07/08/25
* Minor fixes (075b5b80) - Minor fixes.
* Update min.css (24ea0fcd) - Updated the minified CSS.
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (f0371b4d) - Merged changes from GitHub main.
* Security login fix (a32e3763) - Login security fix.
* Quest/achievement fix (45c85ac6) - Quest and achievement layout fix.

### Update 06/08/25
* Config fix to local (24710f64) - Set the config back to local.
* Minor fixes to layout (9c9d7949) - Minor layout fixes for the quest and achievement logs.
* Minor fixes (7d654b76) - Minor camera, pathfinding and renderer fixes.
* Various fixes (b4f91871) - Various fixes, including the combat hit bar.

### Update 05/08/25
* Minor fixes (617a18dd) - Minor fixes and a new A* version.
* Experimental only, equality operator fixes (ff8570e9) - Experimental equality operator fixes across the client.

### Update 03/08/25
* Layout fixes to game menus (d222e5dc) - Layout fixes for the game menus.
* Fix - auto load look items on appearance dialog (db09152a) - Look items now load automatically in the appearance dialog.
* Fixes to compress (12a80a54) - Rebuilt the compressed client bundle.
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (5fe1f531) - Merged changes from GitHub main.
* Various layout fixes, looks unlock fix (d0ab824a) - Various layout fixes and a fix for unlocking looks.

### Update 02/08/25
* Minor fix to  getWorldTime fn (901dbc59) - Minor fix to getWorldTime.

### Update 01/08/25
* Some slight fixes (b3d4744d) - Slight fixes.
* Minor game zoom fixes (82332f2c) - Minor game zoom fixes.
* Game display and gui scaling fixes (086628d8) - Game display and GUI scaling fixes.

### Update 31/07/25
* Various fixes (af448362) - Various fixes.
* Delete client.zip (8b12e972) - Deleted client.zip from the repo.
* Minor move correction fix (ac210d32) - Minor movement correction fix.
* Update fixes (64e22675) - Updates and fixes to skills and menus.

### Update 30/07/25
* Update README.md (3468ea8f) - Updated the README.
* Minor fix to improve rubber banding (1cc3a201) - Minor fix to reduce rubber banding.
* Minor zoom order fix (2e15b5e4) - Minor zoom order fix.
* Zoom function fixed. rubber banding minor fix (60175803) - Fixed the zoom function and reduced rubber banding.
* Experimental fixes (edaf2d64) - Experimental fixes to key handling.

### Update 29/07/25
* Layout fixes and minor bug fixes (6b0cd454) - Layout fixes and minor bug fixes, including damage scaling.
* Download link fix (5d899521) - Fixed the download link.
* Update README.md (b1cd6d3f) - Updated the README.
* Version check fixes (36d374b3) - Version check fixes.
* Fixes to login, and fixes to attacking (1d48f993) - Login and attacking fixes.
* Revise to avatar looks dialog and player anim mods (411cc47a) - Revised the avatar looks dialog and player animation.

### Update 28/07/25
* V93 (a4b35ad0) - Bumped build versions to v93.
* Cleanup and fixes. not fully tested! (b7e1bb24) - Cleanup and fixes (not fully tested).

### Update 25/07/25
* Map fixes (8b7f6c9d) - Map fixes.

### Update 24/07/25
* Minor fixes (9393800e) - Minor dialog fixes.

### Update 23/07/25
* Fixes to gamepad minor fixes to UI (fcd6f1e8) - Gamepad fixes and minor UI fixes.

### Update 21/07/25
* Pathfinder fixes (06bf1c9e) - Pathfinder fixes.
* Minor fmt fixes, and xp adjustments (d8f9a93c) - Minor format fixes and XP adjustments.

### Update 20/07/25
* Minor client fixes (216687f2) - Minor client and gamepad fixes.
* Minor fixes (040ce569) - Minor fixes.

### Update 19/07/25
* Major cleanup and refactor (ca262938) - Major client cleanup and refactor.
* Refactoring (74d15a16) - Refactored skills, entities and movement lockstep.
* Skill fixes (2182258b) - Skill fixes.

### Update 17/07/25
* Minor attack button fixes (d40f72e7) - Minor attack button fixes.
* Attack button (b5c83704) - Added an attack button.

### Update 16/07/25
* Compress fix (fb7c8da3) - Fixed the compressed bundle.
* Damage adjustments (82bc9133) - Damage adjustments for players and mobs.

### Update 15/07/25
* Fixes and changes (fcb88b0f) - Fixes and changes to dialogs and stats.

### Update 13/07/25
* Inventory/bank fixes (15202584) - Inventory and bank fixes.
* Inventory and bank fixes (ce073f4d) - Inventory and bank fixes.
* Inventory fixes (db2f456e) - Inventory fixes.
* Inventory handler fixes (181f7749) - Inventory handler fixes.

### Update 12/07/25
* Mobile double tapping test fix (22f031cd) - Test fix for mobile double-tapping.
* Auction fixes, mobile inventory fix (5f35836c) - Auction fixes and a mobile inventory fix.
* Minor fix to inventory item splitting (9f571fdc) - Minor fix to splitting inventory items.
* Inventory fixes (7b0a05b9) - Inventory fixes.

### Update 11/07/25
* Shortcut inventory fix (1ef75735) - Shortcut inventory fix.
* V0.90.47.2 shortcut inventory assignment not working yet (92e64290) - v0.90.47.2: assigning inventory items to shortcuts (not working yet).

### Update 10/07/25
* V0.90.47.1 still un-tested updates (c0f98a12) - v0.90.47.1: untested updates to the game loop, inventory and pathfinding.

### Update 01/04/25
* V0.90.46.1 old live gameserver stripped from game index pages (63b8cd52) - v0.90.46.1: removed the old live gameserver from the game pages.

### Update 02/03/25
* V0.90.46 client build files (55dbfb6c) - v0.90.46: client build files.
* V0.90.45.1 client equipment layout fixes (1e97a68a) - v0.90.45.1: client equipment layout fixes.

### Update 28/02/25
* V0.90.45 client - minor font size fixes (9d54b0dd) - v0.90.45: minor client font size fixes.
* V0.90.44.3 client gamepad fixes for new layout (afe311d0) - v0.90.44.3: client gamepad fixes for the new layout.

### Update 27/02/25
* V0.90.44.2 client layout changes, some minor code fixes (a58c5034) - v0.90.44.2: client layout changes and minor code fixes.
* V0.90.44.1 client - minor sound effect fix (7fb12ce5) - v0.90.44.1: minor client sound effect fix.
* V0.90.44 gs skill fixes, spawn fixes (4f2c551f) - v0.90.44: gameserver skill and spawn fixes.
* V0.90.43.9 gs skill fixes and mob spawning fix (801adf0d) - v0.90.43.9: gameserver skill fixes and a mob spawning fix.
* V0.90.43.8 gs - monster memory fixes, minor client style fixes (588f1dcc) - v0.90.43.8: gameserver mob memory fixes and minor client style fixes.
* V0.90.43.7 client style fixes (ddcc633b) - v0.90.43.7: client style fixes.

### Update 26/02/25
* V0.90.43.6 gs hotfix mod respawn (1fe91d74) - v0.90.43.6: gameserver hotfix for mob respawning.
* V0.90.43.5 gs mob spawn fix and minor skill fix (c76fb77b) - v0.90.43.5: gameserver mob spawn fix and minor skill fix.

### Update 25/02/25
* V0.90.43.4 gs mob callback fixes (7f8e27d1) - v0.90.43.4: gameserver mob callback fixes.
* V0.90.43.3 gs - mobcallback memory fixes (1dca0b33) - v0.90.43.3: gameserver mob callback memory fixes.
* V0.90.43.2 minor skill fix (4dcce705) - v0.90.43.2: minor skill fix.
* V0.90.43.1 gameserver - some skill fixes (bc17d8b5) - v0.90.43.1: gameserver skill fixes, with HP changes clamped to the valid range.
* V0.90.43 skills minor fix (08c8164c) - v0.90.43: minor skills fix.
* V0.90.42.3 some skill fixes. tested briefly (10700996) - v0.90.42.3: skill fixes (briefly tested).

### Update 24/02/25
* V0.90.42.3 userserver.zip remove (b9aafcae) - Removed userserver.zip from the repo.
* V0.90.42.2 some minor skills fixes (0d824a74) - v0.90.42.2: minor skill and damage fixes.

### Update 23/02/25
* Update README.md (85d924bc) - Updated the README.
* V0.90.42.1 fix major rubber banding bug (1c0bdf08) - v0.90.42.1: fixed a major rubber-banding bug.
* V0.90.42 skills revision couple of fixes (f5520d05) - v0.90.42: skills revision with a couple of fixes.
* V0.90.41 skills revision (1fa4b0b6) - v0.90.41: revised skills with start, end, interval and on-hit effect phases.

### Update 15/02/25
* Update README.md (23e4605a) - Updated the README.

### Update 14/02/25
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (046f8c44) - Merged changes from GitHub main.
* Update README.md (a2082716) - Updated the README.
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (eeefad43) - Merged changes from GitHub main.
* V0.90.40 us logged in fix, client display fixes (ea23a1f8) - v0.90.40: fixed users stuck as logged in on the userserver, plus client display fixes.

### Update 13/02/25
* Update README.md (f18861b2) - Updated the README.
* V0.90.39.2 move throttling (0c66813e) - v0.90.39.2: added path movement throttling to reduce rubber-banding.

### Update 09/02/25
* V0.90.39.1 gs fixes (3bd77721) - v0.90.39.1: gameserver mob fixes.
* V.0.90.39 gs file restructure/refactoring and cleanup (c69bb3ea) - v0.90.39: restructured and cleaned up the gameserver files.
* V0.90.38.5 gs generic playergroup data structure added instead of "party" (b1d9e800) - v0.90.38.5: replaced the gameserver's "party" with a generic player group structure.

### Update 06/02/25
* V0.90.38.4 game server clean exit fix (f84fea9b) - v0.90.38.4: fixed the gameserver exiting cleanly.

### Update 31/01/25
* V0.90.38.3 client server notice fix (c97a434f) - v0.90.38.3: fixed client server notices.
* V0.90.38.2 gs various fixes, mob behaviour and player level fixes (d462d5fa) - v0.90.38.2: gameserver fixes for mob behaviour and player levels.

### Update 30/01/25
* V0.90.38.1 gs connection fixes (1c764777) - v0.90.38.1: gameserver connection fixes.

### Update 29/01/25
* V0.90.38 gs refactoring (3190fec7) - v0.90.38: gameserver refactoring.

### Update 25/01/25
* V0.90.37.4 pathing fixes (5eee082b) - v0.90.37.4: pathing fixes.
* V0.90.37.3 gs path finding fixes (e65a0d40) - v0.90.37.3: gameserver pathfinding fixes.

### Update 24/01/25
* V0.90.37.2 gs pathing optimizations (8b965aff) - v0.90.37.2: gameserver pathing optimisations.

### Update 22/01/25
* V0.90.37.1 gs npc talk fix (327ba7bd) - v0.90.37.1: fixed talking to NPCs.
* V0.90.37 gs entityquests fixes (6c47f75b) - v0.90.37: gameserver quest fixes for NPCs.

### Update 21/01/25
* V0.90.36.1 gs: dynamic quest dialog fix (477ed7ed) - v0.90.36.1: fixed the dynamic quest dialogue.
* V0.90.36 gameserver code-refactor/cleanup (9cf08630) - v0.90.36: gameserver code refactor and cleanup.

### Update 18/01/25
* V0.90.35 minor modifcations gs misc (07fb2aa7) - v0.90.35: minor gameserver changes for traps, packets and quests.

### Update 17/01/25
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (a2cf06a9) - Merged changes from GitHub main.
* V0.90.34 gs quest re-structure (3d6a10d1) - v0.90.34: restructured gameserver quests.

### Update 15/01/25
* V0.90.34 css fixes (32b373ef) - v0.90.34: CSS fixes.
* Update README.md (82f4b9d6) - Updated the README.
* Update README.md (6b7acf2a) - Updated the README server instructions for Linux and Windows.
* Update README.md (8d2bb65c) - Added Windows server launch instructions to the README.
* Update README.md (571001c9) - Updated the README.
* Update README.md (7d5c7355) - Added debug mode instructions to the README.
* V0.90.33.1 exec permissions on us/gs linux scripts (98a74309) - v0.90.33.1: made the Linux server scripts executable.
* Update README.md (fd462c32) - Updated the README for the separate user and game servers.

### Update 13/01/25
* V0.90.33 fixes (469a7778) - v0.90.33: bank dialog fix.

### Update 12/01/25
* V0.90.30.5 gs fixes (de018f58) - v0.90.30.5: gameserver fixes for movement orientation.

### Update 10/01/25
* V0.90.30.4 gs fixes (a477be4b) - v0.90.30.4: gameserver fixes.

### Update 09/01/25
* V0.90.30.3 maxlisteners bug hopefully fixed (1160dc5c) - v0.90.30.3: attempted fix for the max listeners bug.

### Update 08/01/25
* V0.90.30.2 gameserver fixed getEntityAround bug (e51d7829) - v0.90.30.2: fixed a getEntityAround bug on the gameserver.
* V0.90.30.1 minor fixes to save/update players (c495cb7b) - v0.90.30.1: minor fixes to saving and updating players.
* V0.90.30.0 some saving fixes (3d449772) - v0.90.30.0: player saving fixes.

### Update 06/01/25
* Update README.md (324b3a02) - Added play and Android links to the README.
* V0.90.29.0 gamepad fixes (524b6b3a) - v0.90.29.0: gamepad fixes.

### Update 05/01/25
* V0.90.28.3 joystick changes (2dd68c6f) - v0.90.28.3: joystick changes.

### Update 04/01/25
* V0.90.28.2 client fixes (3b655912) - v0.90.28.2: client time sync fixes.
* V0.90.28.1 - server error fix (7e910b8c) - v0.90.28.1: fixed a server error.
* V0.90.28 client/server timing fixes (f156a6e7) - v0.90.28: client and server timing fixes.
* V0.90.22.6.4 misc changes (2d6a06f0) - v0.90.22.6.4: misc changes to world time.

### Update 03/01/25
* V0.90.22.6.3 build files (d8e4dd95) - v0.90.22.6.3: client build files.
* V0.90.22.6.2 linux fixes (022205dd) - v0.90.22.6.2: Linux fixes.
* V0.90.22.6.1 some linux fixes (3147bbb8) - v0.90.22.6.1: Linux fixes.

### Update 30/12/24
* V.0.90.22.6 world player count (58fa09d1) - v0.90.22.6: world player counts are sent to the userserver.
* V0.90.22.5 added sh and bat scripts for launching user/game servers (7e7d95a3) - v0.90.22.5: added shell and batch scripts for launching the servers.
* V0.90.22.4 added windows batch files for launching servers (361efcfe) - v0.90.22.4: added Windows batch files for launching the servers.

### Update 29/12/24
* V0.90.22.3 minor fix to crash (1d312134) - v0.90.22.3: minor crash fix.
* V0.90.22.2 proper fix to crash (11ed5fc7) - v0.90.22.2: proper crash fix for player equipment.
* V0.90.22.2 minor fix to crash (92c97fda) - v0.90.22.2: minor crash fix.
* V0.90.22.1 minor fixes to servers (a7dde7bf) - v0.90.22.1: minor server fixes.
* V0.90.22  experimental to default, code fixes, refactoring, re-structure (ca0a7992) - v0.90.22: made the experimental separate user and game servers the default, with code fixes and restructuring.
* V0.90.21 experimental to default, code fixes, refactoring and restructuring (554b1a40) - v0.90.21: moved the experimental code to default, with fixes and restructuring.

### Update 23/12/24
* V0.90.20 experimental auctions fixed (91bc651e) - v0.90.20: fixed experimental auctions.
* V0.90.19.01 experimental btoa atob js functions incompatible with linux node (1bcf16ba) - v0.90.19.01: replaced btoa/atob, which didn't work in Node on Linux.
* V0.90.19 experimental appearance looks system working (5c268001) - v0.90.19: experimental appearance looks system working.

### Update 22/12/24
* V0.90.18.01 minor fix to entityspawndata (579520ec) - v0.90.18.01: minor fix to entity spawn data.
* V0.90.18 experimental restructured game data (ce1056a7) - v0.90.18: experimental restructured game data.

### Update 21/12/24
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (108c4f77) - Merged changes from GitHub main.
* V0.90.17 experimental code restructure and dependency cleanup (e4cfd332) - v0.90.17: experimental code restructure and dependency cleanup.

### Update 20/12/24
* Update README.md (56a67835) - Updated the README.
* Update README.md (72973226) - Updated the README.
* V0.90.16 experimental live version (31df17cb) - v0.90.16: experimental live version.

### Update 19/12/24
* V0.90.15 experimental within distance check changes (39d70771) - v0.90.15: experimental changes to distance checks.

### Update 18/12/24
* V0.90.14 experimental minor fixes (9d22ecc3) - v0.90.14: experimental minor fixes.
* V0.90.13 experimental itemstore combined items fixed (ce8ddf38) - v0.90.13: fixed combining items in the experimental item store.
* V0.90.12 experimental code fixes and re-factoring (6dc03367) - v0.90.12: experimental code fixes and refactoring.

### Update 17/12/24
* V0.90.11 experimental optimizations fixes (61a32475) - v0.90.11: experimental optimisations and fixes.

### Update 16/12/24
* V0.90.10 experimental server optimizations (c3e866ea) - v0.90.10: experimental server optimisations.
* V0.90.09 experimental fixes (00904ec7) - v0.90.09: experimental fixes, including harvesting tiles the player is facing.
* V0.90.08 experimental user bans impl (d7b8ac6b) - v0.90.08: experimental user bans.

### Update 13/12/24
* V0.90.07 experimental multi game servers working (0d432b7a) - v0.90.07: experimental support for multiple game servers working.

### Update 11/12/24
* V0.90.06 experimental client/server fixes mainly packet handling (ec7452c9) - v0.90.06: experimental client and server packet handling fixes.

### Update 10/12/24
* V0.90.05 game user experimental servers kind of working (42a53394) - v0.90.05: experimental separate game and user servers partly working.

### Update 07/12/24
* V0.90.04 user logged in lock fix (63c09b4b) - v0.90.04: fixed the user logged-in lock.
* V0.90.03 UC_ERROR fixes (bc990860) - v0.90.03: error message fixes.
* V0.92.03 - inavlidname and playerexists error fixes (cf05477c) - v0.92.03: fixed invalid name and player exists errors.
* V0.92.02 user server - create player fixed (bdcb9793) - v0.92.02: fixed creating players on the userserver.
* V0.92.01 experimental servers working, player packet condensed into whole packet (9ffda4af) - v0.92.01: experimental servers working, with the player data condensed into one packet.

### Update 06/12/24
* V0.91.03 backwards compatible client (3d9a88f3) - v0.91.03: made the client backwards compatible.
* V0.92.03 experimental working (bc5b5d64) - v0.92.03: experimental build working.

### Update 05/12/24
* V0.92.02 experimental working (kind of) (79c47a26) - v0.92.02: experimental build partly working, saving auctions and looks.
* V0.92.01 experimental (55b86017) - v0.92.01: experimental build with packet and shortcut changes.

### Update 02/12/24
* Experimental (979b57c0) - Added the experimental separate-server codebase.

### Update 26/11/24
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (a6b82341) - Merged changes from GitHub main.
* V0.91.02 missing request packet (e1a900b4) - v0.91.02: added a missing request packet.

### Update 25/11/24
* Update README.md (eaf61012) - Updated the README.
* V0.91.01 revised packets and refactored code (2e217544) - v0.91.01: revised packets and refactored code.

### Update 21/11/24
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (683fe0c7) - Merged changes from GitHub main.
* V.0.90.12 fps issue fixed (e98da609) - v0.90.12: fixed an FPS issue.

### Update 05/11/24
* Update README.md (8ae273fc) - Updated the README.
* Update README.md (eacbcc7c) - Updated the README changelog section.
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (3bfe2d2e) - Merged changes from GitHub main.
* V.0.90.11 project rename resources fixed (aeb57b60) - v0.90.11: fixed resources after the project rename.
* Update README.md (1346f677) - Updated the README.
* Update README.md (e1cd9afe) - Updated the README.

### Update 24/10/24
* V.0.90.10.1 fix entity lookAt (76d7e727) - v0.90.10.1: fixed entity lookAt.
* V0.90.10 minor move/pathing fix (2b886577) - v0.90.10: minor movement and pathing fix.

### Update 07/10/24
* V0.90.09 move and pathing fixes (7271d7bd) - v0.90.09: movement and pathing fixes.

### Update 28/09/24
* V0.90.09.1 minor interface fix (9350c340) - v0.90.09.1: minor interface fix.

### Update 25/09/24
* V0.90.08.4 minor movement fix (ea86a05d) - v0.90.08.4: minor movement fix.
* V0.90.08.3 minor movement fix (513630f3) - v0.90.08.3: minor movement fix.
* V0.90.08.2 minor movement fix (9e9b32df) - v0.90.08.2: minor movement fix.

### Update 20/09/24
* V0.90.08 map fix (519c07a9) - v0.90.08: map fix.
* V0.90.07.2 missing shared code (d9198201) - v0.90.07.2: added missing shared item type code.
* V0.90.07.1 server error fix (63ac20e1) - v0.90.07.1: server error fix.
* V0.90.07 refactor (6c886c31) - v0.90.07: refactored the camera, client callbacks and player code.

### Update 17/09/24
* V0.90.06 grid traverse fix (79137cd2) - v0.90.06: fixed moving across the map grid.

### Update 15/09/24
* V0.90.05 tick fix (4d29fa75) - v0.90.05: fixed the game tick.

### Update 16/08/24
* V0.90.04 - latest (ab16d6eb) - v0.90.04: latest player changes.

### Update 29/07/24
* V0.90.03.3 - timeout fix (9252389b) - v0.90.03.3: timeout fix.
* V0.90.03.2 - user idle timeout feature (93556297) - v0.90.03.2: added a user idle timeout.

### Update 26/07/24
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (315cea25) - Merged changes from GitHub main.
* V0.90.03 move fix (fe6e4822) - v0.90.03: movement fix based on elapsed frames.

### Update 19/07/24
* Update README.md (e04eaebe) - Updated the README build instructions.
* Update README.md (ee5120ff) - Updated the README build instructions.
* Update README.md (3e7e9933) - Updated the README.

### Update 18/07/24
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (e88748b9) - Merged changes from GitHub main.
* V0.90.02 final (a7dd82fd) - v0.90.02 final: added the full client source, including CSS and dialogs.

### Update 24/04/24
* Update README.md (6c8156c7) - Updated the README.
* Update README.md (339321fc) - Updated the README.

### Update 20/04/24
* V0.90.01.1 pathing fix (734bc3ee) - v0.90.01.1: pathing fix.
* Update README.md (3634484e) - Updated the README.

### Update 19/04/24
* Update README.md (1fd536a5) - Updated the README.
* Update README.md (14793bc3) - Updated the README.
* V0.90.01 - code restructure (41900c3f) - v0.90.01: code restructure.

### Update 14/04/24
* V0.89.04.2 pathfind check fix (c2d81704) - v0.89.04.2: pathfinding check fix.

### Update 13/04/24
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (9761118b) - Merged changes from GitHub main.
* V0.89.04.1 (dfa1bce8) - v0.89.04.1: client build update.
* Update README.md (3d48d1b8) - Updated the README.
* V0.89.04 (acba9e81) - v0.89.04: client and server build update.

### Update 12/04/24
* V0.89.03.3 move fix 2 (8ce4cff3) - v0.89.03.3: second movement fix.

### Update 10/04/24
* V0.89.03.2 move fix (0039c706) - v0.89.03.2: movement fix.
* V0.89.03.1 - reset pos fix (4f6c756c) - v0.89.03.1: position reset fix.
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (51c32883) - Merged changes from GitHub main.
* V0.89.03 - transition updates (791f4ae2) - v0.89.03: transition updates.

### Update 19/03/24
* Update README.md (4e525221) - Updated the README donation link.

### Update 18/03/24
* V0.89.03 (ea47bf6a) - v0.89.03: client build update.
* V.89.02 (b0d04e8d) - v0.89.02: client build update.
* V0.89.01 - target, gamepad shortcut fixes (91787145) - v0.89.01: targeting and gamepad shortcut fixes.
* V0.89.01 (72940676) - v0.89.01: updated the game pages.

### Update 16/03/24
* V0.89.0 - page fixes (91ded290) - v0.89.0: game page fixes.
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (7121a38d) - Merged changes from GitHub main.
* V0.89.0 (879cd25e) - v0.89.0: version bump.

### Update 13/03/24
* Update README.md (8158865e) - Updated the README license link.
* Update README.md (a861426f) - Updated the README license link.
* Update README.md (fad528c4) - Updated the README license link.
* Update README.md (59dd97ed) - Updated the README license section.
* Update README.md (50cc2a8f) - Updated the README asset licence credits.
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (a1f84862) - Merged changes from GitHub main.
* Update README.md (2e133e5b) - Updated the README.
* V0.88.6 (b5c7cf0c) - v0.88.6: client and server update.
* V0.88.61 (6bb50b05) - v0.88.61: server update.

### Update 11/03/24
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (af8d8be7) - Merged changes from GitHub main.
* V0.88.4 (a637e587) - v0.88.4: reset achievements with a new data format.
* Update README.md (dcbdb36d) - Added the achievements reset notice to the README.
* Update README.md (68e16e0c) - Updated the README.
* V0.88.4 (08dd203c) - v0.88.4: client and server build update.

### Update 10/03/24
* Update README.md (e37ab1d7) - Updated the README.

### Update 05/03/24
* Update README.md (1e088f40) - Updated the README links.
* 0.88 latest (7238b3be) - v0.88: latest build.

### Update 23/02/24
* Latest (63e04e63) - Changed enchant, sell and repair prices to take durability and stack size into account.

### Update 05/02/24
* Latest changes (fb2d34e3) - Latest page and heading image changes.
* Update README.md (3eb7a3c0) - Updated the README.
* Update README.md (6f116f94) - Updated the README.

### Update 08/01/24
* 0.88.1 server fix (4a0c4434) - v0.88.1: server fix.

### Update 07/01/24
* Latest 0.88 (0c5ab640) - v0.88: latest build with game type updates.

### Update 27/12/23
* Latest (7de63697) - Latest config and build updates.
* Latest (84258220) - Latest build with font and Android project files.

### Update 16/12/23
* Update README.md (16220e17) - Added menu icon credits to the README.

### Update 09/12/23
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (4c70c1f1) - Merged changes from GitHub main.
* V87 - latest (5e95eab0) - v87: latest build.

### Update 06/12/23
* Update README.md (5053ecea) - Updated the README server instructions.
* Update README.md (19d34ce5) - Updated the README.
* V87 - testing (1b897cfd) - v87 testing: added crafting and gathering assets and item types.

### Update 25/11/23
* Update README.md (24fe900e) - Updated the README.
* Update README.md (cd23a304) - Updated the README.

### Update 24/11/23
* Latest (a31b6051) - Client build update.
* Update README.md (dd5ade7e) - Updated the README client setup instructions.
* Latest (fad9992e) - Latest item and node sprite updates.

### Update 23/11/23
* Update README.md (01c61e2b) - Updated the README.
* Fix btoa (0e02c037) - Fixed btoa on the server.
* Version 86 (bfdfc8b4) - Version 86.

### Update 18/11/23
* Update README.md (7f69b0a8) - Updated the README server instructions.
* Update README.md (c77aeea6) - Updated the README server instructions.
* Update README.md (6ed8da84) - Updated the README.
* Rm node_modules (161bacdc) - Removed node_modules from the repo.
* Merge branch 'main' of https://github.com/Langerz82/retrorpgonline2-client (6e8df510) - Merged changes from GitHub main.
* Client and server 0.85.4 added (65c6a20f) - Added the client and server source for v0.85.4.

### Update 11/11/23
* Update README.md (adf7ee7c) - Updated the README.
* Update README.md (7e65e1bd) - Updated the README.

### Update 10/11/23
* Update README.md (8efc6385) - Updated the README.
* Update README.md (133a8e74) - Added skill icon credits to the README.
* Update README.md (dec9373d) - Updated the README asset credits.

### Update 09/11/23
* Update README.md (b5dec26e) - Added the v0.85 release notes to the README.

### Update 23/10/23
* Update README.md (b3930e77) - Updated the README testing status.
* Update README.md (e25cb8e7) - Added a note about faster loading to the README.
* Update README.md (e6c224c1) - Added a donation request to the README.
* Update README.md (44bfead1) - Added Android Play Store info and release notes to the README.

### Update 18/09/23
* Update README.md (d312fd69) - Updated the README.

### Update 12/09/23
* Update README.md (61ac4d73) - Updated the README.
* Update README.md (0ac08d76) - Added a game features list to the README.

### Update 07/09/23
* Update README.md (cf33de28) - Updated the README.

### Update 28/07/23
* Update README.md (deb160bf) - Updated the README.
* Update README.md (f285ed61) - Updated the README.

### Update 25/04/23
* Update README.md (930a997d) - Updated the README testing status.

### Update 16/04/23
* Update README.md (79ce6ef5) - Added sprite credits to the README.
* Update README.md (be8e2400) - Updated the README credits.
* Update README.md (d318ab4e) - Updated the README.

### Update 15/04/23
* Update README.md (79472230) - Updated the README.
* Update README.md (22cfddeb) - Updated the README.
* Add img (c04c8398) - Added the promo image.

### Update 14/04/23
* Update README.md (e679af8c) - Updated the README links.
* Update README.md (868bfffe) - Updated the README.
* Update README.md (838b61e6) - Updated the README controls instructions.
* Update README.md (2529c983) - Added testing notes to the README.
* Initial commit (b469b206) - Initial commit.
