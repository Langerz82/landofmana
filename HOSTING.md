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

### Requirements
- **Node.js 22.19 or newer** (with npm), e.g. the current LTS.
- **Redis**, for the userserver's database.
- **tmux** on Linux, which the start and stop scripts use.
- A web server (nginx, Apache, IIS, …) to serve the web client.

The userserver and gameserver run straight from their source code, so there's nothing to build. Their start scripts run `npm install` and then `node js/main`. Each folder's package-lock.json says which version of every package to install, so all machines get the ones that were tested; to move to newer ones, run `npm update` in the folder, run its tests and commit the changed file. Only the web client has a build step (see [Building the web client](#building-the-web-client)).

### Setup steps
1. Clone this repository.
2. Link the shared folder into the client and both servers (see [Shared Directory](#shared-directory)).
3. Install and start Redis, and make it save right away (see [Make Redis save right away](#make-redis-save-right-away)).
4. Edit the servers' settings (see [Server configuration](#server-configuration-configjson)). The defaults work for trying everything on one machine.
5. Start the userserver, then the gameserver (see the Linux or Windows instructions below).
6. Point the web client at your userserver, build it and copy it to your web server (see [For Web Client](#for-web-client)).

**One userserver per Redis database.** Each userserver needs a Redis database of its own (any number of gameservers can connect to it). The userserver keeps its locks for gold, gems, notices and invites in memory, so a second userserver on the same database, or editing those values with redis-cli while it runs, can lose updates.

### For Web Client:
Copy the client directory to your web server, then open it in your browser, for example http://localhost/client/. It has to be served by a web server; opening index.html straight from disk won't work.

The two pages load different settings and code:
- **index.html** (the normal page) loads `js/compress.js`, `css/min.css` and `config/config_build_live.json`. It's generated from debug.html, so don't edit it: after changing the client's page, code or CSS, rebuild it (see [Building the web client](#building-the-web-client)).
- **debug.html** is the page to edit. It loads the unbuilt code (`js/home.js`) and `config/config_build.json`, so changes show up without a rebuild. Use it while developing.

To connect the client to your own server, edit `config/config_build_live.json` (and `config_build.json` for debug.html): set `host` to your userserver's public hostname or IP, and `port`, `protocol` and `version` to match the userserver's config (see [Client settings to match](#client-settings-to-match)).

The browser only lets the client connect to servers listed in the Content-Security-Policy at the top of the page. Add your server to the `connect-src` line in `debug.html` and rebuild, e.g. `https://game.example.com:* wss://game.example.com:*`. Without it the connection is blocked and the browser console shows a Content-Security-Policy error. `127.0.0.1` is already there for debug.html; the build only keeps it in index.html if `host` in `config/config_build_live.json` is `127.0.0.1`, so rebuild after changing that too.

### Building the web client
One command builds everything index.html needs. Run it after changing debug.html, the CSS, anything in `client/js` or the shared code it imports:
```
cd client
npm run build
```
Run `npm install` in the client folder first: once, and again whenever its package.json changes. The build (`client/build.js`) writes three files, so don't edit these by hand:

- `index.html`, from debug.html, with its `build:` blocks swapped for the two files below.
- `js/compress.js`: `js/home.js` and everything it imports, bundled and minified with esbuild.
- `css/min.css`: the stylesheets debug.html links, in the same order. Link a new stylesheet there, or the build stops and names it.

index.html links the other two with a `?v=` that changes whenever they do, so upload all three together. Players then get the new code without pressing Ctrl+F5, provided your web server doesn't tell browsers to keep index.html itself (send it with `Cache-Control: no-cache`).

`npm run build -- --check` only reports whether they're up to date.

On Windows, build from Windows (Command Prompt or PowerShell), not WSL: WSL can't read the `client\shared` link that link-shared-win.bat makes, and the build fails with `Cannot read directory "shared/js"`.

To check the code before building:
```
cd client
npm test
npm run lint
```
`npm test` loads the client's code outside a browser and needs the shared folder linked in (see [Shared Directory](#shared-directory)). `npm run lint` must report 0 errors; the warnings are unused variables.

### For Godot Client:
The Godot 4 client is in the godot-client directory. Open godot-client/project.godot in Godot 4.7 and press F5 to run it. It connects to the same user server and game server as the JavaScript client, so players on both clients can play together. See godot-client/README.md for details.

You can also play the Godot client in your browser at https://landofmana.com/play-godot/index.html or on Android at https://play.google.com/store/apps/details?id=com.landofmana.godot

### Shared Directory
The client, gameserver and userserver all need the shared directory. Either copy the shared directory into all three folders, or link it in with:

Windows run: **link-shared-win.bat**

Linux run: **link-shared-linux.sh**

Run the script once from the repository's top folder. You'll have to edit it if your gameserver, userserver and client are somewhere else. If you copy the folder instead of linking it, copy it again whenever shared changes.

shared/server holds server code used by both the gameserver and the userserver (logging, the socket.io transport, etc.) -- see shared/server/README.md.

After changing files in shared/data or shared/maps, restart the gameserver: it rebuilds shared/shared.zip and shared/manifest.json, which it sends to the clients, when it starts. To update them without starting it (e.g. before committing or building a client), run `node tools/sharedzip/make.mjs`, or on Windows double-click **tools/sharedzip/make-sharedzip-win.bat**.


### Map Files
Maps exist in three places. Only edit the sources in **tools/maps/data**:

* **tools/maps/data/** -- the Tiled source maps (edit these).
* **shared/maps/** and **gameserver/maps/** -- generated from those sources by **tools/maps/converter/run.js** (the client and server versions of each map, which is why their files differ). The converter also copies the client maps into **godot-client/assets/maps/**. Don't edit these by hand; re-run the converter.
* **gameserver/data/maps/<map>/** -- hand-maintained per-map spawn data (entity.json, and entityarea.json for most maps), also changed in-game by admin commands. Not generated. An optional map.json has the map's own settings: `{ "pvp": true }` lets players attack each other there (map3 has it).

The converter uses packages from the top folder: run `npm install` there once. Run it from **tools/maps/converter**, since it writes to the other folders by relative path:
```
cd tools/maps/converter
node run.js ../data/map1.json
```
Run it with no arguments to see its other modes.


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
| `port` | Public port players connect to for login. | `1340`. Must match `port` in the web client's `config/config_build_live.json` (and the Godot client's settings). Open it in the firewall. |
| `protocol` | `"http"` or `"https"` for the public port. | `"https"` if the client is served from an https page (browsers block an http connection from an https page), otherwise `"http"`. |
| `https_cert`, `https_key` | Paths to the TLS certificate and private key, used when a protocol is `"https"`. | e.g. `"/etc/letsencrypt/live/example.com/fullchain.pem"` and `".../privkey.pem"`. Leave `""` for http. |
| `world_port` | Separate port that gameservers connect to. Players can't use it. | `1341` (default: `port` + 1). Must match `user_port` in each gameserver's config. In the firewall, allow it only from your gameservers' IPs. |
| `world_protocol` | Protocol for `world_port`. | Same as `protocol` unless you have a reason not to (default: `protocol`). `"https"` reuses `https_cert`/`https_key`. |
| `world_allowed_ips` | IP addresses allowed to connect on `world_port`. | The IPs of your gameservers, e.g. `["127.0.0.1"]` when they run on the same machine. An empty list allows any address and logs a warning. This adds to the firewall; it doesn't replace it. |
| `user_password` | Shared secret each gameserver sends to prove it's yours. | A long random string (10 to 128 characters), the **same** on the userserver and every gameserver. Never leave the public default `"thisisatest"`: with it, the userserver doesn't start if `world_allowed_ips` lets other machines connect. You can set the `LOM_USER_PASSWORD` environment variable instead, which overrides this field on both servers. |

**Database**

| Field | What it does | What to use |
|---|---|---|
| `redis_host`, `redis_port` | Where Redis is. | `"127.0.0.1"` and `6379` for Redis on the same machine. |
| `redis_password` | Redis password (`requirepass`). | `""` if Redis has no password and only listens on localhost. Set one if Redis is reachable from other machines. |
| `database` | Not used: the userserver always uses Redis. | Leave as `"redis"`. |

**Game and accounts**

| Field | What it does | What to use |
|---|---|---|
| `version` | Client version the server expects. Clients with a different version are told to update. | Must equal `version` in the web client's `config/config_build_live.json` and `config_build.json` (and the Godot client's). Raise them together when you release a client that needs the new server. |
| `server_name` | Name used in invite e-mails. | Your server's name, e.g. `"RRO2"`. |
| `client_url` | Page players open to play: the link in invites and in the e-mail about a changed username. Either client works, as both read an invite's code from the link. Restart the userserver after changing it. | The address of your game, e.g. `"https://example.com/play-godot/index.html"` for the Godot web build (the default is the one on www.landofmana.com), or `"https://example.com/play/index.html"` for the web client. Older config files call it `invite_url`, which still works. |
| `max_username_attempts` | Times a player may pick a taken username when registering before being disconnected. | `5`. `0` disconnects on the first try. |
| `max_password_attempts` | Wrong passwords allowed before the connection is closed. | `3`. |
| `max_accounts_per_ip_per_hour` | Accounts one IP address can create per hour. | `5`. Raise it if many players share one IP (a school, a café). |
| `max_guests_per_ip_per_hour` | Not in the file by default. Guest accounts one IP address can create per hour. | `5` (default). |
| `max_connections_per_ip` | Not in the file by default. Connections one IP address can have open at once. Addresses of your own network (`127.*`, `10.*`, `192.168.*`...) aren't limited. | `50` (the default). Raise it if many players share one IP (a school, a café). `0` turns it off. Behind a reverse proxy, set `trusted_proxies`. |
| `trusted_proxies` | Not in the file by default. The IP addresses of your own reverse proxies (nginx...). Players who come through one count under the address it gives in the `X-Forwarded-For` header, for every limit per IP address and in the logs. | Leave it out if players connect directly. Behind nginx on the same machine: `["127.0.0.1"]`, with `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` in nginx. Without it all your players share one address and its limits (5 new accounts per hour). |
| `log_level` | Not in the file by default. `"debug"` also logs routine steps: map changes, saves, players being loaded. | `"info"` (the default). |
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
| `invites_per_hour` | Invites one account can send per hour. | `5`. |
| `invite_reward_gems` | Gems given to the inviter once a character on the invited account reaches `invite_reward_level`. No reward if the new account signs up from the inviter's own IP. | `1000`. |
| `invite_reward_level` | Not in the file by default. Level the invited player must reach before the reward is paid. | `10` (default). The in-game text in `shared/data/lang.json` (`INVITE_INFO`) says level 10, so change both together. |
| `invite_expire_days` | Days before an unused invite expires. | `14`. |

**Gem shop** (gems bought with PayPal). Closed while the ID or secret is empty. See [Gem shop](#gem-shop).

| Field | What it does | What to use |
|---|---|---|
| `paypal_mode` | Which PayPal the shop uses: `"sandbox"` (test payments) or `"live"` (real money). | `"live"` on a public server. **Never leave `"sandbox"` on a public server with the shop open**: anyone can make test payments, and they give real gems. |
| `paypal_client_id` | The Client ID of your PayPal app, for that mode. | From the PayPal Developer Dashboard. |
| `paypal_client_secret` | The same app's secret. | Keep it out of `config.json`, which is in the repository: set the `LOM_PAYPAL_CLIENT_SECRET` environment variable, which overrides this field, or use the git-ignored `config_local.json`. |

**Optional extras**

| Field | What it does | What to use |
|---|---|---|
| `leaderboard_file` | If set, the rankings are also written to this JSON file, so `client/leaderboard.html` can show them without logging in. | A path inside your web server's document root, e.g. `"/var/www/html/play/leader.json"`. `""` = off. |
| `leaderboard_file_top` | Players per category written to that file. | `100`. |
| `crazygames_game_id` | Your game's ID on CrazyGames, needed to accept CrazyGames logins. | `""` unless you publish on CrazyGames. |
| `nb_worlds` | Not used. | Leave as is. |
| `production` | Name of an optional override file, `userserver/production_hosts/<name>.js`, merged over the config when it exists. The server won't start if that file is broken. | Leave as is. There's no `production_hosts` folder, so it does nothing. |
| `address`, `nb_players_per_world`, `world_id`, `use_one_port`, `debug_level` | Not used by the userserver. | Leave as is. |

### Gem shop

Players buy gems on the web client's `paypal.html`, which the shop window of both clients opens. The userserver sets the price, takes the payment from PayPal and gives the gems, so nothing a player changes in their browser counts. The packs are in `shared/server/gempacks.js`; the clients' shop windows list them too (`client/debug.html` and `godot-client/scripts/ui/windows/gem_shop_window.gd`), and the client's `npm test` checks that they agree.

To open it:
1. In the [PayPal Developer Dashboard](https://developer.paypal.com/dashboard/), make an app under **Sandbox** and set `paypal_client_id` and `paypal_client_secret` (`paypal_mode` is `"sandbox"`). Restart the userserver.
2. If your userserver isn't on www.landofmana.com, add it to the `connect-src` line in `client/paypal.html`. Opened from `localhost` or `127.0.0.1`, that page uses `config/config_build.json`, otherwise `config/config_build_live.json`.
3. Buy a pack with one of the dashboard's sandbox test accounts and check that the gems arrive: they are added when a character next enters the game.
4. For real payments, make an app under **Live**, and set its ID and secret and `"paypal_mode": "live"`. Your userserver must use `https`.

The userserver's `port` answers the page's requests, so nothing else has to be opened in the firewall.

If PayPal's answer to a payment is lost, or the payment takes days to clear, the userserver keeps asking PayPal, also after a restart, and gives the gems once it is paid. Type `gemorders` at its console to list the payments that aren't settled. One marked `NEEDS ATTENTION` was paid but couldn't be given, for example because the account has been deleted: refund it in PayPal, then type `gemorders done <id>`.

A full refund made in PayPal takes the gems back by itself: the userserver looks at each paid order once a day, for 190 days. A partial refund it only reports at the console. PayPal may not show a chargeback as a refund, so after one, type `gemorders refund <id>` at the console, with PayPal's transaction ID. That also works for a refund that shouldn't wait, and is needed for orders paid before this check was added. It checks with PayPal that the payment was refunded in full, and takes the gems back when a character of that account next enters the game (never to below 0). For a chargeback PayPal doesn't show as refunded, or a partial refund, add `force` (`gemorders refund <id> force`). The whole pack is always taken back.

An order nobody pays is deleted after 7 days. Guest accounts have to be saved before gems can be bought for them.

### gameserver/config.json

Run one gameserver per world. Each world needs its own `port`, `world_name` and `world_key`. Give each extra world its own copy of the gameserver folder, since a gameserver writes its logs and map spawn data there. The start and stop scripts only handle one gameserver (tmux session `lom-game`), so copy and rename them for each extra world.

A gameserver doesn't start if `address`, `port`, `user_password`, `world_name` or `world_key` is missing or outside the lengths below; its log says which.

**Network**

| Field | What it does | What to use |
|---|---|---|
| `ip` | Address the gameserver listens on for players. | `"0.0.0.0"`. |
| `port` | Port players connect to for this world. | `1342` (1024 to 65535). Each gameserver on the same machine needs a different port. Open it in the firewall. |
| `address` | **Public** hostname or IP that players are sent to for this world. | Your server's public hostname or IP, e.g. `"game.example.com"`. `"127.0.0.1"` only works for players on the same machine. With https it must be the name on your certificate. 7 to 99 characters. |
| `protocol` | `"http"` or `"https"` for players. | Same rule as the userserver's `protocol`. |
| `https_cert`, `https_key` | TLS certificate and key for `"https"`. | Same as the userserver's. |
| `user_address` | Where the userserver is. | `"127.0.0.1"` when both run on the same machine, otherwise the userserver's IP or hostname. |
| `user_port` | The userserver's `world_port`. | `1341`. |
| `user_protocol` | Protocol for the link to the userserver. | The userserver's `world_protocol` (default: `protocol`). |
| `user_password` | Must equal the userserver's `user_password`. | The same long random string, 10 to 128 characters (or set `LOM_USER_PASSWORD`). |
| `user_tls_ca` | Not in the file by default. Path to a CA or self-signed certificate to trust for an https link to the userserver. | Only needed with a self-signed certificate. |
| `user_tls_insecure` | Not in the file by default. `true` skips checking the userserver's certificate. | Leave it out. Not recommended. |

**World**

| Field | What it does | What to use |
|---|---|---|
| `world_name` | Name shown in the world list. | 2 to 16 characters, e.g. `"North America"`. |
| `world_key` | ID the world's auctions, guilds and looks are saved under in Redis. | A unique value per world, 2 to 16 characters, e.g. `"na1"`. **Don't change it after the world goes live**, or that world's auctions, guilds and looks are left behind under the old key. |
| `world_id` | Number shown in the startup log. | `1`, `2`, … per world. |
| `nb_players_per_world` | Most players this world accepts. | `100` (2 to 1000). Lower it on a small VPS. |
| `start_map` | Map new players start on (others come back where they left): a map index, a name from `maps/maplist.json`, or a split map like `"map1"` for its start town. | `"map1"`. Falls back to map 0 if the name doesn't exist. |
| `idle_timeout_minutes` | Disconnects players who do nothing for this long. | `30`. `0` turns it off. |
| `disconnect_linger_seconds` | How long a player who loses connection stays in the world, where they can still be attacked, before being saved and removed. If they log back in before that, they carry on right where they were. | `10` (the default). `0` removes them straight away. |
| `max_connections_per_ip` | Not in the file by default. Connections one IP address can have open at once. Addresses of your own network (`127.*`, `10.*`, `192.168.*`...) aren't limited. | `50` (the default). Raise it if many players share one IP (a school, a café). `0` turns it off. Behind a reverse proxy, set `trusted_proxies`. |
| `trusted_proxies` | Not in the file by default. The IP addresses of your own reverse proxies (nginx...). Players who come through one count under the address it gives in the `X-Forwarded-For` header, for every limit per IP address and in the logs. | Leave it out if players connect directly. Behind nginx on the same machine: `["127.0.0.1"]`, with `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` in nginx. Without it all your players share one address and its limits (5 new accounts per hour). |
| `auction_max_listings_per_player` | Not in the file by default. Most auction listings one character can have at once. | `20` (the default). |
| `max_latency` | Movement lag allowance in milliseconds for the anti-cheat movement check. | `100`. Raise it (e.g. `200`) if players far from the server get pulled back while walking. |
| `version` | Must match the userserver's `version` and the client's. | Same number in all three. |
| `client_data.shared_dir` | Folder of shared data sent to clients. | `"shared"`. |
| `log_level` | Not in the file by default. `"debug"` also logs routine steps: map changes, saves, players being loaded. | `"info"` (the default). |
| `debug` | `1` turns on detailed logging. | `0`. |
| `production` | Same as the userserver's: an optional `gameserver/production_hosts/<name>.js` override. | Leave as is (does nothing without that folder). |
| `nb_worlds`, `server_name`, `use_one_port`, `debug_level` | Not used by the gameserver. | Leave as is. |

### Log files

Each server writes `console.log` in its own folder. The gameserver also writes `chat.log` (every chat message), and the userserver `reject.log` (packets it refused). At 10 MB a file is renamed, e.g. to `chat.1.log`, and a new one started. The last 5 old files are kept, or 10 for `chat.log`: copy them somewhere else if you need to keep chat for longer. `console.log` also starts anew when the server starts, so after a crash look in `console.1.log`.

### Client settings to match

In the web client's `config/config_build_live.json` (used by index.html) and `config/config_build.json` (used by debug.html):

| Field | What to use |
|---|---|
| `host` | The userserver's public hostname or IP. |
| `port`, `protocol` | The userserver's `port` and `protocol`. |
| `version` | Must equal the servers' `version`. When they differ, the client shows a "download the new version" message: desktop browsers are told to press Ctrl+F5, and mobile players get a link to the update page and are sent there. |
| `updatepage-android` | The update page for mobile players, e.g. your Google Play listing. The client also accepts `updatepage`, which it uses first if both are set. If neither is set, mobile players get the Ctrl+F5 message instead. The Godot client reads `updatepage-android` on Android and `updatepage` elsewhere, in its own `godot-client/assets/config/` files. |
| `debug` | `1` turns on the browser console's debug logging, `0` for a public server. |

Also add your server to the `connect-src` line in debug.html and rebuild (see [For Web Client](#for-web-client)).


## Linux Instructions for Servers:

### Install Node.js, Redis and tmux:
Install Node.js 22.19 or newer from https://nodejs.org/ or the NodeSource packages. Distributions' own Node packages are often too old; check with `node -v`. Then:
```
sudo apt-get update
sudo apt-get install redis-server tmux
sudo systemctl enable --now redis-server
redis-cli ping
```
`redis-cli ping` should answer `PONG`. Then follow the next section, so that a crash can't lose saved characters.

### Make Redis save right away:
Redis keeps everything in memory. As installed, it only writes to disk now and then: up to an hour apart when little changes. If the machine loses power or restarts before that, everything since is gone, even though the game had saved it. Run this once, while Redis is running (it's fine while people play):
```
redis-cli CONFIG SET appendonly yes
redis-cli CONFIG SET appendfsync always
redis-cli CONFIG REWRITE
```
Each should answer `OK`. From then on Redis writes every change to disk before it answers, and `CONFIG REWRITE` puts both settings in `redis.conf`, so they stay after a restart. If Redis has a password, add `-a yourpassword` after `redis-cli`.

**Don't turn `appendonly` on by editing `redis.conf` and restarting** if Redis already holds data: it would start up empty. The commands above write what it holds to the new file first. Before you next restart Redis, check that this has finished: `redis-cli INFO persistence` should show `aof_enabled:1` and `aof_rewrite_in_progress:0`.

Saving 100 characters at once this way took Redis about a tenth of a second in a test, and the game doesn't wait for it. If your disk is very slow, use `appendfsync everysec` instead of `always`: Redis then writes once a second, and a crash can lose about the last second.

This is about what reaches the disk. Players still in the game are saved every 10 minutes, when they log out and when the servers are stopped, so a crash of the gameserver itself can lose up to 10 minutes for them.

### Back up and restore Redis:
Make a backup before every update of the servers, as an update can change the saved data. Stop the servers first, so that everyone is saved, then:
```
redis-cli SAVE
sudo cp /var/lib/redis/dump.rdb ~/landofmana-backup.rdb
```
With `appendonly` on, Redis ignores `dump.rdb` when it starts, so putting the file back isn't enough. To restore a backup, with the game servers stopped:
1. Stop Redis: `sudo systemctl stop redis-server`
2. In `/etc/redis/redis.conf`, change `appendonly yes` to `appendonly no`.
3. Put the backup back: `sudo cp ~/landofmana-backup.rdb /var/lib/redis/dump.rdb`, then `sudo chown redis:redis /var/lib/redis/dump.rdb`
4. Start Redis: `sudo systemctl start redis-server`
5. Run the three `redis-cli` commands of [Make Redis save right away](#make-redis-save-right-away) again.

### Run User Server:
```
./userserver-linux.sh
```
The userserver runs in the tmux session `lom-user`. To see its console and type commands:
```
tmux attach -t lom-user
```
To leave it running and return to your shell, press Ctrl+B, then D.

Running `./userserver-linux.sh` while the userserver is already running restarts it. A restart also shuts down its gameservers (they're saved first), so start them again afterwards.

### Run Game Server:
Start the userserver first, then:
```
./gameserver-linux.sh
```
The gameserver runs in the tmux session `lom-game`. To see its console and type commands:
```
tmux attach -t lom-game
```
To leave it running and return to your shell, press Ctrl+B, then D.

Running `./gameserver-linux.sh` while the gameserver is already running restarts it (it saves first).

### After an unexpected error:
Started with these scripts (or the `.bat` files on Windows), a server that runs into an unexpected error starts itself again, as it could otherwise carry on with something half done. The gameserver saves everyone first, and its players have to log in again. The userserver leaves its gameservers running: they reconnect by themselves, and their players stay in game. The error is at the end of `console.1.log`. Started any other way, a server writes the error to `console.log` and carries on; to have your own service manager restart it instead, set the environment variable `LOM_RESTART=1` and restart it on exit code 70.

### Debug mode:
```
./userserver-inspect-linux.sh
./gameserver-inspect-linux.sh
```
These start the server with Node's debugger on port 9228 (userserver) or 9229 (gameserver) and **pause at the first line until a debugger attaches** (e.g. Chrome's `chrome://inspect`, or VS Code). If the server is already running, they stop it cleanly first, like the stop scripts. That means `userserver-inspect-linux.sh` also saves and closes the gameservers, so start them again afterwards.

The debugger only listens on the server itself (127.0.0.1), because anyone who can reach it can run code on your server. To debug from another computer, forward the port over SSH, then attach to `localhost:9229` (or `9228`) on your computer:
```
ssh -L 9229:127.0.0.1:9229 you@your-server
```

### Stopping the servers:
To stop the servers, run:
```
./userserver-stop-linux.sh
```
This saves and closes every gameserver connected to the userserver, then stops the userserver. To stop only a gameserver (for example to restart one world) while the userserver keeps running, run `./gameserver-stop-linux.sh`.

Restarting or stopping the userserver always takes its gameservers down with it, so start them again with `./gameserver-linux.sh` afterwards. A gameserver that loses the userserver without being told to close (a crash or a network problem) keeps its players in game and tries to reconnect for 2 minutes. If it can't, it shuts itself down, and its players' progress since their last save is lost.


## Windows Instructions for Servers:
Install Node.js 22.19 or newer from https://nodejs.org/. Redis doesn't run natively on Windows: use Memurai (a Redis-compatible server for Windows), or run Redis in WSL (`sudo apt-get install redis-server` inside Ubuntu on WSL) or Docker. See https://redis.io/tutorials/howtos/how-to-run-redis-on-windows-natively-with-memurai/ for a comparison.

Then make Redis save right away, with the same three commands as on Linux (see [Make Redis save right away](#make-redis-save-right-away)). With Memurai, type `memurai-cli` instead of `redis-cli`. In Docker, `CONFIG REWRITE` only works if you gave Redis a `redis.conf`. Otherwise start a new container with the settings and a volume for the data: `docker run -d --name redis -p 127.0.0.1:6379:6379 -v redis-data:/data redis:7 redis-server --appendonly yes --appendfsync always`

### Run User Server:
run userserver-win.bat

### Run Game Server:
Start the userserver first, then run gameserver-win.bat

### Debug mode:
Run userserver-inspect-win.bat or gameserver-inspect-win.bat. These start the server with Node's debugger, reachable from this machine only (connect with Chrome's `chrome://inspect` or VS Code). Both use port 9229, so only one of them can run at a time.

### Stopping the servers:
To stop everything, switch to the userserver's window and type `quit` (or press Ctrl+C). The userserver saves and closes every gameserver connected to it, then exits. To stop only a gameserver, type `quit` or press Ctrl+C in its window.

Don't close the windows with the X button. Windows gives the server only a few seconds to finish, which may not be enough to save.
