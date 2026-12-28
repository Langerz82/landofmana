# Userserver layout

Players connect here first (accounts, login, character select), and every
gameserver connects here to load and save its data. This is the only process
that talks to the database. The folders follow the gameserver's (`gameserver/js`).

| Folder | What is in it |
|---|---|
| `main.js` | Entry point: `node ./js/main [config file]`. |
| `app/` | `config.js` lists the settings and their defaults, `bootstrap.js` starts the server, `connections.js` handles whatever connects, `shoproutes.js` answers the gem shop's web requests, `lifecycle.js` saves and shuts down. |
| `console/` | The admin console: `prompt.js` reads lines, `commands.js` runs them, `replay.js` re-runs a rejected packet, `failedsaves.js` stores saves the database refused, `gemorders.js` lists unsettled gem orders. |
| `core/` | Used everywhere: `context.js` (config, database, connected worlds, logged-in users), `background.js` (work nobody waits for), `common.js`, `sanitize.js`. |
| `net/` | Messages: `format.js` (checks what arrives), `protocol.js`, `usermessage.js` (messages sent), `rejectlog.js` (reject.log). |
| `ws/` | The socket.io transport, set up for this server. |
| `user/` | One player connection (`user.js`) and its handlers: accounts, logins, characters, CrazyGames; plus `sessionstate.js` (what a connection may do when), `credentials.js` (is this password right?) and rate limits. |
| `world/` | One gameserver connection (`worldhandler.js`) and its handlers: loading and saving characters, world data, whole-world saves; plus the leaderboard. |
| `services/` | Features used from several places: invites, e-mail, rename notices, the gem shop (`gemshop.js`, and PayPal's API in `paypal.js`), drop-off counters, metrics. |
| `database/` | See below. |

## Database

Everything goes through `DBLogic` (`core/context.js`), one `DatabaseLogic`
object written across several files:

- `logic/`: the game rules on stored data (caps, bans, locks, registration).
- `storage/`: which collection and field holds what.
- `storageformat.js`: how values are encoded.
- `redis/`: the generic Redis handler, and `redis/migrations/` for the data
  migrations run at startup.

`logic/` calls `storage/`, `storage/` calls the handler, never the other way.
None of them knows about connections or packets: they return results, and
`user/` and `world/` decide what to tell a client or gameserver.

Every call returns a promise, rejected on a database error. "Not found",
"taken" and "refused" are return values. Only the migrations still take
callbacks (`logic/maintenancelogic.js` wraps the ones the console runs).

A save the database doesn't take is kept in two log files in the userserver
folder (`failedsaves.js`):

- `failed_saves.log`: the `DatabaseLogic` calls and their data, whatever the
  database (`savelog.js`). The console's `failedsaves` command stores them.
- `failed_saves_redis.log`: the same as redis-cli commands to run by hand
  (`redis/redissavelog.js`). Another database would extend `SaveLog` the same way.

A new write that would lose game data if it failed should go through
`keepIfLost()`.

## Settings

`app/config.js` lists every setting: what it must be, and its default. They are
checked and completed once, at startup (`shared/server/config.js`); after that the
code reads `MainConfig.x` as it is. Give a new setting its default there, not
where it is used.

## Logging in

`User.state` holds one `SessionState`; `moveTo()` refuses a move that
`user/sessionstate.js` doesn't list. A login goes through `login()`
(loads the account), `checkCredential()` (is the password or token right?),
`admit()` (may the account log in now: bans, already in game) and
`showCharacters()`.

## Saving a world

Every database write goes through `trackWrite()` (`world/worldsaving.js`), which
keeps it in `pendingWrites` until it has finished. A shutdown waits until that
is empty.

## Large classes

`User`, `WorldHandler` and `DatabaseLogic` are each split into files whose
methods `shared/server/mixin.js` copies onto one class, so they share `this`. To add a
method, put it in the file for its subject; two methods with the same name
stop the server at startup with an error naming both.

## Checks

`npm test` runs the tests in `test/`, `npm run lint` runs ESLint.
