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
`ws/wsconfig.js`, or `addServerUtils(Utils, sanitizer)` in `serverutils.js`.

| File | What it is |
|---|---|
| `redact.js` | Strips player password material out of log text. |
| `logging.js` | Tees console output to `console.log` (redacted) and builds the `log` object. |
| `ids.js` | The id ranges for connections (players) and other map entities. |
| `timer.js` | Simple interval timer. |
| `productionconfig.js` | Loads an optional `production_hosts/<name>.js` override. |
| `serverutils.js` | Server-only additions to `shared/js/utils.js` (`sanitize`, `cleanText`, `captureStack`). |
| `ws/` | socket.io transport: `WebsocketServer`, `SocketioConnection`, and the `sServer`/`Connection` base classes. |
| `protocol/worlduser.js` | The gameserver <-> userserver messages (`WU_*`, `UW_*`): every message's shape, checked by the sender and the receiver. Built with `createWorldUserProtocol(z)` (each server's `js/protocol.js`). |
