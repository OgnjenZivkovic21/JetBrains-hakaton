# CLAUDE.md

Project context for Claude Code. Read this before every task.

## What we are building

A short, addictive multiplayer browser game for a **JetBrains booth** at events like job fairs (JetBrains Hackathon, Belgrade, December 2026). Target audience: tech students. Goal: get people interested in JetBrains.

- Up to **4 players** use their **phones as joysticks** (no app install: they scan a QR code and a controller page opens in the browser).
- Players are **AI agents working together on a project**, collecting tokens in an arena (agar.io style), with **funny banter** between the agents.
- Rounds are short (about 60–90 seconds) so booth visitors can play quickly and leave.

Hackathon constraint: the project must be built in a JetBrains IDE using the **Air** plugin, and the final demo must show how Air was used. Do not remove or work around anything related to that.

## Architecture

```
[Booth screen: game]  <--WebSocket-->  [Ktor server]  <--WebSocket-->  [Phones: joystick]
   browser, Phaser                      rooms + relay                    browser, nipplejs
```

- **Booth screen (host)** runs the game and ALL game logic (movement, tokens, scores, timer, banter). It shows a QR code linking to `/play.html?room=CODE`.
- **Server** is a thin relay: creates rooms, assigns player slots 1–4 and colors, forwards phone input to the host, broadcasts game phase to phones. No game logic on the server.
- **Controller (phone)** sends joystick input about 20 times per second and shows status/score.

## Tech stack

| Part | Tech |
| --- | --- |
| Server | Kotlin, Ktor 3 (Netty, WebSockets, static resources), kotlinx.serialization JSON, Gradle Kotlin DSL, JDK 21 |
| Game | TypeScript, Phaser 3, Vite |
| Controller | TypeScript, nipplejs |
| QR code | `qrcode` npm package |
| Banter | Pre-written lines triggered by game events (no LLM API calls, the demo must work offline) |

## Project structure

```
.
├── CLAUDE.md
├── README.md                  # how to run, team roles
├── settings.gradle.kts        # includes :server
├── server/                    # Kotlin + Ktor
│   ├── build.gradle.kts
│   └── src/main/
│       ├── kotlin/com/hackathon/
│       │   ├── Application.kt # entry point, routing, static files
│       │   ├── Rooms.kt       # room codes, host + up to 4 players
│       │   ├── Messages.kt    # JSON helpers, protocol mirror
│       │   └── Sockets.kt     # /ws/host and /ws/player endpoints
│       └── resources/static/  # Vite build output (generated, git-ignored)
└── web/                       # TypeScript + Vite
    ├── package.json
    ├── vite.config.ts         # two pages, /ws proxy to :8080, build into server static
    ├── host.html              # booth screen
    ├── play.html              # phone controller
    └── src/
        ├── shared/
        │   ├── protocol.ts    # message types (mirror of Messages.kt)
        │   └── socket.ts      # WebSocket URL helper
        ├── host/
        │   ├── main.ts        # starts network + Phaser
        │   ├── net.ts         # host socket, players, latest inputs, event emitter
        │   ├── banter.ts      # event -> funny lines
        │   └── scenes/
        │       ├── LobbyScene.ts   # QR code, joined players
        │       ├── GameScene.ts    # arena, agents, tokens, timer
        │       └── ResultScene.ts  # scores, back to lobby
        └── controller/
            └── main.ts        # name entry, joystick, action button
```

If a file in this tree does not exist yet, create it in this location rather than inventing a new layout.

## Message protocol

All messages are JSON objects with a `type` field. `web/src/shared/protocol.ts` and `server/.../Messages.kt` must always change together.

| Direction | type | Payload | When |
| --- | --- | --- | --- |
| host → server | `create_room` | — | Host socket opens |
| server → host | `room_created` | `room` (4 letters) | Host shows QR code |
| phone → server | `join` | `room`, `name` | Player scans the QR code |
| server → phone | `joined` | `player` (1–4), `color` | Join accepted |
| server → phone | `room_full` / `room_not_found` | — | Join rejected |
| server → host | `player_joined` | `player`, `name`, `color` | Lobby update |
| server → host | `player_left` | `player`, `name` | Lobby update |
| phone → server | `input` | `dx`, `dy` (−1..1, screen coords, +y = down), `action` (bool) | ~20 Hz |
| server → host | `input` | same + `player` | Server adds the player id |
| host → server | `start` | — | Round starts |
| host → server | `end` | `scores` (`{"1": 12, "2": 7}`) | Round ends |
| server → phone | `game_state` | `phase` (`lobby` / `playing` / `result`), `score?` | Phone status |

Player colors by slot: 1 `#FF318C`, 2 `#21D789`, 3 `#087CFA`, 4 `#FCF84A`.

## Commands

```bash
# Server (port 8080, listens on 0.0.0.0)
./gradlew :server:run            # or run Application.kt main() from IntelliJ

# Frontend dev server (port 5173, proxies /ws to :8080)
cd web && npm install
npm run dev                      # open http://<LAN-IP>:5173/host.html on the booth screen
npm run build                    # type-check + build into server/src/main/resources/static
```

For phones to connect, the booth screen must be opened via the laptop's **LAN IP**, not `localhost` (the QR code uses `location.host`). Phones and laptop must be on the same Wi-Fi; a phone hotspot is the backup.

## Conventions

- Everything in English: code, comments, commit messages, UI text, file names.
- TypeScript in strict mode; no `any` unless unavoidable. Kotlin: idiomatic, small files, coroutines for concurrency.
- The game must stay playable **without the server**: when no phones are connected, GameScene falls back to keyboard players (WASD and arrow keys). Keep this working; it lets the game developer work independently.
- Keep the server dumb: no game rules, scoring or physics on the server.
- Tunable game values (round length, speed, token count, radius growth) are constants at the top of `GameScene.ts`.
- Banter lines live only in `banter.ts`, grouped by event. Keep them short (fits in a speech bubble), friendly and developer-themed (commits, bugs, refactoring, merge conflicts, IDE jokes). No offensive humor.
- No new dependencies without a good reason; prefer Phaser built-ins.
- Small, focused commits; one feature per branch, merge to `main` often.

## Team roles

Three people, each owning separate folders to avoid merge conflicts:

1. **Server & infra**: `server/`, protocol mirror, LAN/deploy setup.
2. **Game (booth screen)**: `web/src/host/scenes/`, game logic.
3. **Controller, UI & banter**: `web/src/controller/`, `LobbyScene`, `banter.ts`, visual theme.

When a task touches another role's folder or the protocol, say so explicitly in the summary.

## Work plan

1. **Setup**: repo, Air works in everyone's IDE, both projects bootstrapped, protocol agreed.
2. **Skeleton**: server rooms + relay; arena with keyboard agents and tokens; joystick page sending `input`.
3. **First playable**: phone moves an agent, lobby with QR code, timer, scores, result screen, play again.
4. **Fun**: banter on events (token, collision, lead change, round end), co-op bonus when agents collect together, JetBrains look and sounds.
5. **Polish and demo**: test on real phones over venue Wi-Fi, short rounds, demo script, Air screenshots.

## Before finishing a task

- `cd web && npm run build` passes (no TypeScript errors).
- Server compiles (`./gradlew :server:build`).
- If the protocol changed: both mirrors updated and this file's protocol table updated.
