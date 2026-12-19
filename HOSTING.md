# Land of Mana: hosting and development

This guide covers running your own Land of Mana server, building the clients and editing maps. If you just want to play, see the [README](README.md).

## Security notice for older versions

If you run a server from an older version, apply the security fix described in [issue #29](https://github.com/Langerz82/landofmana/issues/29).

Since then, the code has been converted to JavaScript ES6 modules, with a lot of it fixed with the help of AI.

## Project layout

- **client/**: the JavaScript web client (PixiJS for WebGL graphics, with HTML, JS and CSS for the game windows). It's at https://www.landofmana.com/play/index.html
- **godot-client/**: the Godot 4 client, used for the web build at https://landofmana.com/play-godot/index.html and the Android app. See [godot-client/README.md](godot-client/README.md).
- **userserver/**: accounts, characters and saving (Redis).
- **gameserver/**: the game world.
- **shared/**: data and code used by the clients and both servers.
- **tools/**: map converter, shared data bundler and release zip tools.

The engine began as BrowserQuest and the extended BrowserQuest-Asky engine, and is now its own engine. Both clients connect to the same servers, so their players play together.

## Host your own server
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

To stop it, see [Stopping the servers](#stopping-the-servers) below.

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

### Stopping the servers:
To stop the servers, run:
```
./userserver-stop-linux.sh
```
This saves and closes every gameserver connected to the userserver, then stops the userserver. To stop only a gameserver (for example to restart one world) while the userserver keeps running, run `./gameserver-stop-linux.sh`.

Restarting or stopping the userserver always takes its gameservers down with it, so start them again with `./gameserver-linux.sh` afterwards. A gameserver that loses the userserver without being told to close (a crash, or `forcequit` in the userserver console) shuts itself down too, and its players' progress since their last save is lost.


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
