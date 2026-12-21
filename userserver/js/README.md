# Userserver layout

Players connect here first (accounts, login, character select), and every
gameserver connects here to load and save its data. This is the only process
that talks to the database. The folders follow the gameserver's (`gameserver/js`).

| Folder | What is in it |
|---|---|
| `main.js` | Entry point: `node ./js/main [config file]`. |
| `app/` | `config.js` loads the settings, `bootstrap.js` starts the server, `connections.js` handles whatever connects, `lifecycle.js` saves and shuts down. |
| `console/` | The admin console: `prompt.js` reads lines, `commands.js` runs them, `replay.js` re-runs a rejected packet. |
| `core/` | Used everywhere: `context.js` (config, database, connected worlds, logged-in users), `common.js`, `utils.js`, `mixin.js`. |
| `net/` | Messages: `format.js` (checks what arrives), `protocol.js`, `usermessage.js` (messages sent), `rejectlog.js` (reject.log). |
| `ws/` | The socket.io transport, set up for this server. |
| `user/` | One player connection (`user.js`) and its handlers: accounts, logins, characters, CrazyGames; plus passwords and rate limits. |
| `world/` | One gameserver connection (`worldhandler.js`) and its handlers: loading and saving characters, world data, whole-world saves; plus the leaderboard. |
| `services/` | Features used from several places: invites, e-mail, rename notices, drop-off counters, metrics. |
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

## Large classes

`User`, `WorldHandler` and `DatabaseLogic` are each split into files whose
methods `core/mixin.js` copies onto one class, so they share `this`. To add a
method, put it in the file for its subject; two methods with the same name
stop the server at startup with an error naming both.

## Checks

`npm test` runs the tests in `test/`, `npm run lint` runs ESLint.
