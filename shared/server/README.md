# shared/server

Server-side code used by **both** the gameserver and the userserver. Each
server imports it through its `shared` link (e.g.
`gameserver/js/main.js` -> `../shared/server/logging.js`).

**Rule: nothing in this folder may import an npm package** (only Node
built-ins such as `fs`, `zlib`, `http`). Node resolves a symlinked file from
its real location (`<repo>/shared/server/...`), so a bare import like
`'socket.io'` would be looked up in `<repo>/node_modules`, not in the server's
own `node_modules`, and fail. Anything that needs an npm package receives it
from the server instead -- e.g. `configureWs({ IoServer })` in
`ws/wsconfig.js`, or `createWorldUserProtocol(z)` in `protocol/worlduser.js`.

| File | What it is |
|---|---|
| `redact.js` | Strips player password material out of log text. |
| `logging.js` | Tees console output to `console.log` (redacted), hides `console.debug` unless `log_level` is `debug`, and builds the `log` object. |
| `logfile.js` | A log file that starts a new one when it gets big, and keeps the last few. |
| `attemptlimit.js` | How often something may be done by each address or account: logins, sign-ups, resets, downloads. |
| `gempacks.js` | The gem packs sold in the shop: their prices and gems. |
| `ids.js` | The id ranges for connections (players) and other map entities. |
| `config.js` | Loads a server's settings, checks them and fills in the defaults, from the list in that server's `js/app/config.js`. |
| `productionconfig.js` | Loads an optional `production_hosts/<name>.js` override. |
| `restart.js` | Starting a server again after an error nobody caught. |
| `processhandlers.js` | Signals and uncaught errors, passed to a server's `app/lifecycle.js`. |
| `serverutils.js` | `Utils` for the servers: `shared/js/utils.js` plus `cleanText` and `captureStack`. |
| `ws/` | socket.io transport: `WebsocketServer`, `SocketioConnection`, and the `sServer`/`Connection` base classes. |
| `protocol/worlduser.js` | The gameserver <-> userserver messages (`WU_*`, `UW_*`): every message's shape, checked by the sender and the receiver. Built with `createWorldUserProtocol(z)` (each server's `js/net/protocol.js`). |
