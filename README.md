# Land of Mana - Beta.
formerly Retro RPG Online 2/Rogue Quest

## NEWS:
IMPORTANT SECURITY FLAW FIX NEEDED FOR OLDER VERSIONS:
See Issue for details: https://github.com/Langerz82/landofmana/issues/29

I have used AI to fix a lot of code, and converted the code into JavaScript ES6 Modules. A lot of work has been done, and I will add more features soon.

Land Of Mana is a free browser MMORPG inspired by Secret of Mana and classic Zelda, playable instantly with friends and powered by an open-source JavaScript engine.

🎮 Play instantly in your browser

⚔️ Real-time multiplayer combat

📱 Android version available

🌍 Persistent online world

🛠️ Open-source JavaScript MMORPG engine

**Godot Web Client Play Now: https://landofmana.com/play-godot/index.html**

**Web Client Play Now: https://www.landofmana.com/play/index.html**

**Godot Android: https://play.google.com/store/apps/details?id=com.landofmana.godot**

**Discord: https://discord.gg/NYV9aJtyK8**

**Land of Mana** is a free-to-play 2D Overhead Multiplayer Online Role Playing Game (MORPG) along the style of early SNES Zelda and Secret of Mana series. The client and server code is Open Source and the media content has mixed licensing. It runs in your browser with no download required and in the Google Play Store. It was originally based off the BrowserQuest Game Engine and Asky BrowserQuest extended engine and now uses its own Game Engine that also uses PixiJS for WebGL Graphics, and HTML/JS/CSS for the various game dialogue Screens.

![Land of Mana Godot client in play](screenshots/godot-client.png)

## PLAY FREE IN YOUR BROWSER NO DOWNLOAD REQUIRED:
* Godot Web client: https://landofmana.com/play-godot/index.html
* Web client: https://www.landofmana.com/play/index.html

## ANDROID RELEASE ON MOBILES, TABLETS AND SMART TV/BOXES (WITH A GAME CONTROLLER):
Godot client:
https://play.google.com/store/apps/details?id=com.landofmana.godot

## UPDATES:

## FEATURES:
* Game is online and many people can play on the Server at once.
* A real-time like battle system.
* An Inventory system, Equip armor and weapons at level 10 onwards.
* Quest NPC's to take on various quests (will make some more diverse and scripted ones in future).
* NPC Shops to buy various consumables and basic Weapons and Armor.
* Auction House to sell or buy items listed by players.
* Enchant your weapons and armor to make them more powerful.
* Bank system to store items should your inventory get full.
* Change your avatar's appearance with gems (2,000 gems free per account, donate for more).
* Player stat system that occurs at level 10, distribute the points how you want to make your character more unique.
* Skill system that is still a work in progress.

## INSTRUCTIONS:
* To move, you can click on the map, or use the arrow keys.
* To attack, click on the monster or get within attack range and press Space bar.
* To cycle through targets use keys T to target the closest Character or Y to reverse target.
* Keys 1-6 for Skill/Item Shortcuts.

## JOYPAD SUPPORT (Web Client Only):
* It should have limited support for Game Controllers.
* DPAD - Move Character.
* Down Button to Attack.
* Left Button to Target.
* Top Button to activate Mouse Cursor the use DPAD.
* Right Button to mouse click.
* Hold Shoulder-Left Button then other Button A,B,X,Y to activate Skill shortcut.
* Hold Shoulder-Right Button then other Button A,B,X,Y to activate Consumables.

## HOST YOUR OWN SERVER
Simply git clone this repository.

**One userserver per Redis database.** Each userserver needs a Redis database of its own (any number of gameservers can connect to it). The userserver keeps its locks for gold, gems, notices and invites in memory, so a second userserver on the same database, or editing those values with redis-cli while it runs, can lose updates.

### For Web Client:
Copy the client directory to an HTTP server in the root directory, then to access in your browser enter http://localhost/client, for example.
If you need to change the server's address, in client/config/config_build.json, then enter the IP address or hostname of your server and modify as needed.
If you change the IP address you might have to edit the CORS header in the client/index.html file to allow it to communicate with the server.

### For Godot Client:
The Godot 4 client is in the godot-client directory. Open godot-client/project.godot in Godot 4.7 and press F5 to run it. It connects to the same user server and game server as the JavaScript client, so players on both clients can play together. See godot-client/README.md for details.

You can also play the Godot client in your browser at https://landofmana.com/play-godot/index.html or on Android at https://play.google.com/store/apps/details?id=com.landofmana.godot

### Shared Directory
The client, gameserver, userserver all need to access the shared directory.
Either copy the shared directory into all 3 other sub-directories or create directory links with:

Windows run: **link-shared-win.bat**

Linux run: **link-shared-linux.sh**

You will have to modify these files if you have different paths for your gameserver, userserver, and client.

shared/server holds server code used by both the gameserver and the userserver (logging, the socket.io transport, etc.) -- see shared/server/README.md.


### Map Files
Maps exist in three places. Only edit the sources in **tools/maps/data**:

* **tools/maps/data/** -- the Tiled source maps (edit these).
* **shared/maps/** and **gameserver/maps/** -- generated from those sources by **tools/maps/converter/run.js** (the client and server versions of each map, which is why their files differ). The converter also copies the client maps into **godot-client/assets/maps/**. Don't edit these by hand; re-run the converter.
* **gameserver/data/maps/<map>/** -- hand-maintained per-map spawn data (entity.json, entityarea.json), also changed in-game by admin commands. Not generated.


## Linux Instructions for Servers:

### For Setup User Server:
```
sudo apt-get update
sudo apt-get install redis-server
```
Linux - see: https://www.dragonflydb.io/faq/how-to-start-redis-server

### Run User Server:
```
sudo apt-get update
sudo apt-get install tmux
./userserver-linux.sh
```
Debug mode:
```
./userserver-inspect-linux.sh
```
The userserver runs in the tmux session `lom-user`. To see its console and type commands:
```
tmux attach -t lom-user
```
To leave it running and return to your shell, press Ctrl+B, then D.

To stop the userserver (it saves first, and tells the gameservers to save and close):
```
tmux send-keys -t lom-user C-c
```
### Run Game Server:
```
sudo apt-get update
sudo apt-get install tmux
./gameserver-linux.sh
```
Debug mode:
```
./gameserver-inspect-linux.sh
```
The gameserver runs in the tmux session `lom-game`. To see its console and type commands:
```
tmux attach -t lom-game
```
To leave it running and return to your shell, press Ctrl+B, then D.

To stop the gameserver (it saves first):
```
tmux send-keys -t lom-game C-c
```


## Windows Instructions for Servers:
Windows - for a Windows Redis server, download here: https://redis.io/download/

### Run User Server:
run userserver-win.bat

For debug mode run userserver-inspect-win.bat

If you need to exit the server do not close the window, switch to it then press Ctrl+C to exit cleanly so it saves to redis.

### Run Game Server:
run gameserver-win.bat

For debug mode run gameserver-inspect-win.bat

If you need to exit the server do not close the window, switch to it then press Ctrl+C to exit cleanly so it saves to redis.

### Compiling Source:
To compile client run:
```
cd client
npm run build
npm run css
```
To compile Game Server run:
```
cd gameserver
npm run build
```
To compile User Server run:
```
cd userserver
npm run build
```

## License:
* **Code** (client, godot-client, userserver, gameserver, shared, tools) is licensed under the GNU General Public License v3 (GPLv3). Parts derived from BrowserQuest and BrowserQuest-Asky also remain available under MPL 2.0.
* **Game content** (images, sprites, tilesets, maps) is licensed under CC-BY-SA 3.0, except for the proprietary assets listed under Game Resources below, which are copyright their respective authors and may not be reused without your own license.
* This software is provided as is, without warranty of any kind.

See the [LICENSE](LICENSE) file for full details.

## FUNDING
This game is free-to-play but the server costs and domain expenses cost real money. If you can spare a few dollars I would much appreciate your donation to cover the costs. Support the project by donating here:

**https://www.paypal.com/paypalme/Langerz82**

Each $1 USD = 1,000 Gems in-game which can be used for cosmetics only. Be sure to e-mail me at **landofmana82 [at] gmail.com** your username along with the transaction id of your donation.
All money made will directly go back into the project costs.

## COMMENTS:
* Game is in Alpha Stage.
* This does not reflect the final product and features will be added later on.
* Game Server wipes will only occur if there is significant disruption to Character data or the in-game economy due to exploits.
* Gems that are purchased will be logged and will always be added despite any data wipes.

## LINKS:
* DISCORD:
https://discord.gg/NYV9aJtyK8

## CREDITS:
Copyright Joshua Langley 2023 - Head Developer and Game Designer https://github.com/Langerz82 .

* Godot Engine
Godot Engine is free and open source software released under the permissive MIT license (also named Expat license).
https://godotengine.org/license/

* Initial Game Engine - Browser Quest by Little Workshop
Code is licensed under MPL 2.0. Content is licensed under CC-BY-SA 3.0.
Franck Lecollinet - @whatthefranck
Guillaume Lecollinet - @glecollinet
https://github.com/mozilla/BrowserQuest

* Substantial modifications in this version (BrowserQuest) by Asky:
Code is licensed under MPL 2.0. Content is licensed under CC-BY-SA 3.0.
RedPain: yootiong@hanmail.net
Heyyo: kinora@gmail.com
https://github.com/browserquest/BrowserQuest-Asky

* PIXIJS - a rendering system that uses WebGL (or optionally Canvas) to display images and other 2D visual content.
This content is released under the (http://opensource.org/licenses/MIT) MIT License.
Copyright (c) 2013-2023 Mathew Groves, Chad Engler
https://github.com/pixijs/pixijs

* All the Node-JS Developers.

Additional Credits:
* Flavius Poenaru, https://github.com/Veradictus

### Game Resources:
* Sprites and game sounds, and some Content is licensed under CC-BY-SA 3.0, others like the resources below are copyright their respective owners.
* Sprites - Time Fantasy: https://finalbossblues.com/timefantasy/contact/
* Skill Icons, Rexard - [Unreal Engine Marketplace ](https://www.unrealengine.com/marketplace/en-US/profile/REXARD)
* Weapon & Armor Icons: Medievalmore https://cartoonsmart.com/profile/?ID=9323
* Craft Icons: BizmasterStudios https://opengameart.org/users/bizmasterstudios
* Menu Icons: Raven Fantasy https://clockworkraven.itch.io/raven-fantasy-pixel-art-rpg-icons-starter-pack
* [Message icons created by Freepik - Flaticon](https://www.flaticon.com/free-icons/message)


If you want to modify or extend on any code you can, I'm releasing only the code under GPL. The resources (sprites/images/fonts/audio) have various copyrights and are subject to the condition respective of the original authors. So you may need to pay for a license for some content if you wish to release the same content in a game; see Game Resources above for details.


If anything needs changing let me know.
