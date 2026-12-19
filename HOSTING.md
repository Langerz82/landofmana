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


## Server configuration (config.json)

Each server reads `config.json` from its own folder (`userserver/config.json`, `gameserver/config.json`). To keep your real settings out of git, copy it to `config_local.json` in the same folder and edit that instead. It's git-ignored, and when it exists it is used **instead of** `config.json`, not merged with it, so it must contain every field. You can also pass another file's path as the first argument, e.g. `node ./js/main ./config_world2.json`.

The values in the repository work as-is for running everything on one machine for testing. For a public server, change at least `user_password`, the gameserver's `address`, the client's `config_build.json` and the firewall, as described below.

**How the pieces connect:**

```
players ──► userserver  ip:port        (public: logins, characters)
players ──► gameserver  ip:port        (public: the game; players are sent to address:port)
gameserver ──► userserver  world_port  (private: only gameservers, firewall it)
userserver ──► Redis  redis_host:redis_port
```

### userserver/config.json

**Network**

| Field | What it does | What to use |
|---|---|---|
| `ip` | Address the userserver listens on, for players and gameservers. | `"0.0.0.0"` (all network interfaces). Use `"127.0.0.1"` if only this machine should reach it. |
| `port` | Public port players connect to for login. | `1340`. Must match `port` in `client/config/config_build.json` (and the Godot client's settings). Open it in the firewall. |
| `protocol` | `"http"` or `"https"` for the public port. | `"https"` if the client is served from an https page (browsers block an http connection from an https page), otherwise `"http"`. |
| `https_cert`, `https_key` | Paths to the TLS certificate and private key, used when a protocol is `"https"`. | e.g. `"/etc/letsencrypt/live/example.com/fullchain.pem"` and `".../privkey.pem"`. Leave `""` for http. |
| `world_port` | Separate port that gameservers connect to. Players can't use it. | `1341` (default: `port` + 1). Must match `user_port` in each gameserver's config. In the firewall, allow it only from your gameservers' IPs. |
| `world_protocol` | Protocol for `world_port`. | Same as `protocol` unless you have a reason not to (default: `protocol`). `"https"` reuses `https_cert`/`https_key`. |
| `world_allowed_ips` | IP addresses allowed to connect on `world_port`. | The IPs of your gameservers, e.g. `["127.0.0.1"]` when they run on the same machine. An empty list allows any address and logs a warning. This adds to the firewall; it doesn't replace it. |
| `user_password` | Shared secret each gameserver sends to prove it's yours. | A long random string, the **same** on the userserver and every gameserver. Never leave the public default `"thisisatest"`. You can set the `LOM_USER_PASSWORD` environment variable instead, which overrides this field on both servers. |

**Database**

| Field | What it does | What to use |
|---|---|---|
| `redis_host`, `redis_port` | Where Redis is. | `"127.0.0.1"` and `6379` for Redis on the same machine. |
| `redis_password` | Redis password (`requirepass`). | `""` if Redis has no password and only listens on localhost. Set one if Redis is reachable from other machines. |
| `database` | Not used: the userserver always uses Redis. | Leave as `"redis"`. |

**Game and accounts**

| Field | What it does | What to use |
|---|---|---|
| `version` | Client version the server expects. Clients with a different version are told to update. | Must equal `version` in `client/config/config_build.json` (and the Godot client's). Raise both together when you release a client that needs the new server. |
| `server_name` | Name used in invite e-mails and metrics keys. | Your server's name, e.g. `"RRO2"`. |
| `max_username_attempts` | Times a player may pick a taken username when registering before being disconnected. | `5`. `0` disconnects on the first try. |
| `max_password_attempts` | Wrong passwords allowed before the connection is closed. | `3`. |
| `max_accounts_per_ip_per_hour` | Accounts one IP address can create per hour. | `5`. Raise it if many players share one IP (a school, a café). |
| `debug` | When set to `1`, logs every incoming message. Not in the file by default. | Leave it out, or `0`. Very noisy. |

**E-mail** (password resets, invites, rename notices). Leave `smtp_host` empty to turn e-mail off.

| Field | What it does | What to use |
|---|---|---|
| `smtp_host` | SMTP server. | e.g. `"smtp.gmail.com"`, or your mail provider's host. `""` turns e-mail off. |
| `smtp_port`, `smtp_secure` | Port and TLS mode. | `587` with `false` (STARTTLS), or `465` with `true`. |
| `smtp_user`, `smtp_password` | SMTP login. | Your mail account and its password or app password. `""` for no login. |
| `mail_from` | Sender shown on the e-mails. | e.g. `"RRO2 <noreply@example.com>"`. Required for e-mail to work. |
| `password_reset_cooldown_minutes` | Minimum time between password reset e-mails for an account. | `15`. |

**Invites**

| Field | What it does | What to use |
|---|---|---|
| `invite_url` | Page the invite link opens. | The address of your web client, e.g. `"https://example.com/play/index.html"`. |
| `invites_per_hour` | Invites one account can send per hour. | `5`. |
| `invite_reward_gems` | Gems given to the inviter when the invited player joins. | `1000`. |
| `invite_expire_days` | Days before an unused invite expires. | `14`. |

**Optional extras**

| Field | What it does | What to use |
|---|---|---|
| `leaderboard_file` | If set, the rankings are also written to this JSON file, so `client/leaderboard.html` can show them without logging in. | A path inside your web server's document root, e.g. `"/var/www/html/play/leader.json"`. `""` = off. |
| `leaderboard_file_top` | Players per category written to that file. | `100`. |
| `crazygames_game_id` | Your game's ID on CrazyGames, needed to accept CrazyGames logins. | `""` unless you publish on CrazyGames. |
| `metrics_enabled`, `memcached_host`, `memcached_port`, `nb_worlds` | Writes player counts to memcached for an external dashboard. | Leave `metrics_enabled` as `false` unless you run memcached for that. |
| `production` | Name of an optional override file, `userserver/production_hosts/<name>.js`, merged over the config when it exists. | Leave as is. There's no `production_hosts` folder, so it does nothing. |
| `address`, `nb_players_per_world`, `world_id`, `use_one_port`, `debug_level` | Not used by the userserver. | Leave as is. |

### gameserver/config.json

Run one gameserver per world. Each world needs its own folder copy (or config file), its own `port`, `world_name` and `world_key`.

**Network**

| Field | What it does | What to use |
|---|---|---|
| `ip` | Address the gameserver listens on for players. | `"0.0.0.0"`. |
| `port` | Port players connect to for this world. | `1342`. Each gameserver on the same machine needs a different port. Open it in the firewall. |
| `address` | **Public** hostname or IP that players are sent to for this world. | Your server's public hostname or IP, e.g. `"game.example.com"`. `"127.0.0.1"` only works for players on the same machine. With https it must be the name on your certificate. |
| `protocol` | `"http"` or `"https"` for players. | Same rule as the userserver's `protocol`. |
| `https_cert`, `https_key` | TLS certificate and key for `"https"`. | Same as the userserver's. |
| `user_address` | Where the userserver is. | `"127.0.0.1"` when both run on the same machine, otherwise the userserver's IP or hostname. |
| `user_port` | The userserver's `world_port`. | `1341`. |
| `user_protocol` | Protocol for the link to the userserver. | The userserver's `world_protocol` (default: `protocol`). |
| `user_password` | Must equal the userserver's `user_password`. | The same long random string (or set `LOM_USER_PASSWORD`). |
| `user_tls_ca` | Not in the file by default. Path to a CA or self-signed certificate to trust for an https link to the userserver. | Only needed with a self-signed certificate. |
| `user_tls_insecure` | Not in the file by default. `true` skips checking the userserver's certificate. | Leave it out. Not recommended. |

**World**

| Field | What it does | What to use |
|---|---|---|
| `world_name` | Name shown in the world list. | e.g. `"North America"`. |
| `world_key` | ID the world's auctions, guilds and looks are saved under in Redis. | A unique, short value per world, e.g. `"na1"`. **Don't change it after the world goes live**, or that world's auctions, guilds and looks are left behind under the old key. |
| `world_id` | Number shown in the startup log. | `1`, `2`, … per world. |
| `nb_players_per_world` | Most players this world accepts. | `100`. Lower it on a small VPS. |
| `start_map` | Map new players start on: a map index, a name from `maps/maplist.json`, or a split map like `"map1"` for its start town. | `"map1"`. Falls back to map 0 if the name doesn't exist. |
| `idle_timeout_minutes` | Disconnects players who do nothing for this long. | `30`. `0` turns it off. |
| `max_latency` | Movement lag allowance in milliseconds for the anti-cheat movement check. | `100`. Raise it (e.g. `200`) if players far from the server get pulled back while walking. |
| `version` | Must match the userserver's `version` and the client's. | Same number in all three. |
| `client_data.shared_dir` | Folder of shared data sent to clients. | `"shared"`. |
| `debug` | `1` turns on detailed logging. | `0`. |
| `production` | Same as the userserver's: an optional `gameserver/production_hosts/<name>.js` override. | Leave as is (does nothing without that folder). |
| `memcached_host`, `memcached_port`, `metrics_enabled`, `nb_worlds`, `server_name`, `use_one_port`, `debug_level` | Not used by the gameserver. | Leave as is. |

### Client settings to match

In `client/config/config_build.json` (web client): `host` is the userserver's public hostname or IP, `port` is the userserver's `port`, `protocol` is its `protocol`, and `version` must equal the servers' `version`.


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
