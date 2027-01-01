# Gameserver layout

One world: its maps, mobs and players. Players arrive here from the userserver
with a login key, and everything is loaded from and saved to the userserver; this
process never talks to the database.

| Folder | What is in it |
|---|---|
| `main.js` | Entry point: `node ./js/main [config file]`. |
| `app/` | `config.js` lists the settings and their defaults, `bootstrap.js` starts the server, `lifecycle.js` saves and shuts down. |
| `core/` | Used everywhere: `context.js` (config, login keys), `gameloop.js`, `scheduler.js`, `steadyclock.js`, `serverflag.js`, constants. |
| `net/`, `ws/` | Messages, their checks, and the connections. |
| `user/` | The link to the userserver (`userserverlink.js`, `world.userServer`) and one client's connection, its login and saves (`playerconnection.js`). |
| `packets/` | What a client can ask for, one handler per subject. |
| `world/` | The world and what is shared by all maps: online players, parties, guilds, auctions, loot. |
| `map/`, `area/` | One map, its entities, pathfinding, and spawn areas. |
| `entity/` | Players, mobs, NPCs, nodes, items on the ground. |
| `items/`, `quests/`, `combat/`, `effecthandler/` | Item stores, quests, damage formulas, skill effects. |
| `data/` | Loads the game data files. |

## Players

- `world.players` (`world/onlineplayers.js`) is the one list of who is in the
  world, by account and by name. Each map lists who is on it.
- `world.left` (`world/leftplayers.js`) remembers, for a minute or so, the health
  and cooldowns of those who left, so that logging back in doesn't restore them.
- `entity/player/playerpersistence.js` turns a saved record into a player and
  back. A new saved field goes in both halves, and in the shared protocol
  (`shared/server/protocol/worlduser.js`).

## Settings

`app/config.js` lists every setting: what it must be, and its default. They are
checked and completed once, at startup (`shared/server/config.js`); after that the
code reads `MainConfig.x` as it is. Give a new setting its default there, not
where it is used.

## Shared with the web client

What the gameserver and the web client both do is in `shared/js`, once: entities
and characters, movement, a player's combat ratings, map collisions, and reading
the data files. Each side keeps a file of the same name with only what needs its
own modules, such as messages here or drawing there.

Where the two differ a little, the shared code asks `IS_SERVER`
(`shared/js/serverflag.js`):

```js
if (IS_SERVER) this.map.entities.updateSpatial(this);
```

`core/serverflag.js` sets it to true, and `client/js/serverflag.js` to false. A file
that uses shared code reading it imports that module too
(`client/test/app/serverflag.test.js` checks this). Read it inside functions only,
and never import something of one side in `shared/js`.

The Godot client has its own port of these rules. After changing one, see
`client/test/app/sharedrules.test.js`: it checks that the port still agrees.

## Building classes

There are two ways, and no others:

- **A component**, for a concern of its own: an object the entity holds, with the
  entity as `this.entity`. Call it there: `mob.aggro.aggroPlayer(player)`,
  `player.progression.incExp(xp)`. Don't add a method to `Player` or `Mob` that
  only passes the call on. The exceptions are the few that are called without
  knowing whether it is a player or a mob (`getState`, `getXP`, `dropGold`,
  `onKillEntity`).
- **`mixin()`** (`shared/js/mixin.js`), for one class too long for one file, whose
  methods all work on the same fields (`Character`, `EntityMoving`,
  `MapEntities`). Two methods with the same name stop the server at startup.

No module may import itself through others (`test/core/imports.test.js`). To ask
what an entity is where importing its class would do that, check `entity.type`.

## Trades

Anything that costs gold in a shop goes through `trade()` (`packets/trade.js`):
everything is checked, then paid, then given, or nothing happens.

## Changing map

`packets/movementhandler.js` `handleTeleportMap()`: may they, where to, go. The
client asks once, and confirms once it has loaded the map.

## Checks

`npm test` and `npm run lint`.
