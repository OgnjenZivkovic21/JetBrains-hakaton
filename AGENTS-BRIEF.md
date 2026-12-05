# Agents brief: build the full demo in parallel

You are one of **three agents** working at the same time, in the **same working tree**, on branch `demo/full-prototype`.
The user tells you your role: **A**, **B** or **C**.

Read **`CLAUDE.md`** first (game design, architecture, protocol), then this whole file.
`CLAUDE.md` is the spec. This file says who does what and how we avoid stepping on each other.

**Goal:** a fully playable booth demo. Everything in **Must** and **Should** (CLAUDE.md 2.14), then **Nice** if time allows.
Keyboard mode (no phones, no server) must work at every commit.

---

## 1. Current state (already done, don't redo)

- Gradle wrapper, `settings.gradle.kts`, `server/build.gradle.kts` (Ktor 3.6.2, test deps included).
- `Application.kt`, `Messages.kt` (protocol mirror), `Rooms.kt`, `Sockets.kt`: room creation, join, relay.
  Compiles, **not yet tested**.
- `web/`: `package.json`, `tsconfig.json` (strict), `vite.config.ts`, `host.html`, `play.html`.
- `shared/protocol.ts`, `shared/socket.ts`.
- **Contract files (section 4):** `game/types.ts`, `game/events.ts`, `game/config.ts`.
- **Stubs** with the final public API so everything compiles from the start:
  `host/net.ts` (A), `host/main.ts` + `scenes/GameScene.ts` (B),
  `scenes/LobbyScene.ts`, `scenes/ResultScene.ts`, `ui/Hud.ts`, `ui/SpeechBubble.ts`, `banter.ts`, `awards.ts`,
  `game/Features.ts`, `game/PowerUps.ts` (C).
  Replace the stub bodies with real implementations. Keep the exported names and signatures.

## 2. Setup

```bash
source ~/.nvm/nvm.sh           # node/npm live in nvm on this machine
cd web && npm install          # already done once, needed only if package.json changes
npm run typecheck              # fast check while working
npm run build                  # typecheck + Vite build (run before each commit)
./gradlew :server:build        # from the repo root (role A; others only if they touch server/)
```

The keyboard round can be tested with `npm run dev` on `http://localhost:5173/host.html` and SPACE. No server is needed.

## 3. Rules for working in parallel (important)

1. **Edit only the files your role owns** (table below). If you need a change in someone else's file, don't make it.
   Write it down in your final report under "Requests to other roles".
2. **Git:**
   - Stage explicit paths only: `git add web/src/host/game/Bugs.ts ...`. **Never** use `git add -A`, `git add .` or `git commit -a`.
   - **Never** run `git stash`, `git checkout`/`git switch`, `git reset`, `git restore`, `git rebase`, or `git push`.
     The user handles branches and pushing.
   - Commit small and often, with a message prefix: `[A] ...`, `[B] ...`, `[C] ...`.
     End each message with the `Co-Authored-By` line from your instructions.
3. **Builds:** before committing, run `npm run build`. Others are editing at the same time, so errors can come from their half-finished files.
   - If the errors are only in files you don't own: wait a minute and retry. Don't touch those files.
   - If the errors are in your own files: fix them before committing.
4. **Long-running processes:** only **role A** runs the Ktor server (port 8080) and `npm run dev` (port 5173).
   B and C rely on `npm run typecheck` / `npm run build`. If you start a process, stop it when you are done.
5. **Contracts (section 4):** you may **add** fields, events or config sections. **Never rename or remove** without asking the user.
   List every contract addition in your final report.
6. All tunable numbers go in `game/config.ts`.
   B owns the top part, and C owns the sections under `// ---------- Role C ----------`.
   Add only to your own part.
7. Gameplay talks to UI, banter and network **only through the event bus** (`bus` in `game/events.ts`).
   Inside scenes, subscribe with `onScene(scene, event, handler)` so handlers are removed when the scene restarts.

## 4. Contracts

### 4.1 Types: `web/src/host/game/types.ts`
`AgentId`, `AgentInfo`, `AgentStats`, `AgentResult`, `AgentView` (read view of an agent), `PowerUpKind`, `MilestoneName`,
`SCENES` (`Lobby`, `Game`, `Result`), `GameStartData` (Lobby → Game), `RoundEndPayload` (Game → Result, also the `roundEnd` event).

### 4.2 Event bus: `web/src/host/game/events.ts`

| Event | Emitted by | Listened to by |
| --- | --- | --- |
| `roundStart` | B (kickoff begins) | A (send `start`), C (intro banter) |
| `timer` | B (every frame) | C (HUD clock, crunch red, "Commit before the deadline!") |
| `tokenPicked`, `contextFull`, `committed`, `hit`, `squash`, `collide` | B | C (banter), A (`player_event`: hit / commit / full / squash) |
| `agentState` | B (when carried or dashReady changes) | A (`player_state`, throttled to 5 Hz per player) |
| `progress`, `milestone`, `crunch`, `codeReview` | B | C (HUD, banners, confetti, banter) |
| `featureShipped` | B (after `Features.update` returns a crate) | C (banner, banter) |
| `roundEnd` | B (sprint over, right before starting ResultScene) | A (send `end`), C |

### 4.3 Network API: `web/src/host/net.ts` (A implements, B and C use)
- `net.connect()`: called once in `main.ts`.
- `net.status`: `'connecting' | 'online' | 'offline'`. `net.room` is the room code or `null`. `net.joinUrl()` is the URL for the QR code.
- `net.players()`: connected phone players. `net.input(id)`: latest `{dx, dy, action}`.
- `net.on('status' | 'room' | 'playerJoined' | 'playerLeft' | 'action', handler)` returns an unsubscribe function.
  `action` fires on the rising edge of a phone's button.
- `net.backToLobby()`: LobbyScene calls it when it opens.
- On `roundStart`, net sends `start`.
  On `roundEnd`, net sends `end` with `scores` = committed per player and `awards` from `assignAwards()` (C's `awards.ts`).

### 4.4 Role C classes used by GameScene (B)
- `new Hud(scene)`: driven only by bus events.
- `new Banter(scene, agentById, allAgents)`: subscribes to the bus itself and shows `SpeechBubble`s.
  `pickLine(trigger, otherName?)` returns one line, for use outside the game (e.g. the result screen).
- `new Features(scene)`, then `features.update(dt, elapsed, agents, playerCount)` every sprint frame.
  It returns a `ShippedFeature` once when a crate is shipped. B then adds `FEATURES.progress`, updates `featuresShipped` and emits `featureShipped`.
- `new PowerUps(scene, grant)`, then `powerUps.update(dt, elapsed, agents)`. On pickup C calls `grant(agent, kind)`.
  B sets `agent.powerups[kind] = POWERUPS.effect` and applies the effects:
  coffee changes speed, tests give bug immunity, magnet pulls tokens.

### 4.5 Scene flow
- `LobbyScene` (C) decides the agents. If `net.players()` is non-empty, it uses the phones (`keyboard: false`).
  Otherwise it uses two keyboard agents, ids 1 and 2, slot colors 1 and 2 (`keyboard: true`).
  Then it calls `scene.start(SCENES.game, data)`.
- `GameScene` (B) runs KICKOFF (3 s), then SPRINT (75 s). Then it emits `roundEnd` and calls `scene.start(SCENES.result, payload)`.
- `ResultScene` (C) shows the outcome and awards, then after 15 s (or SPACE) returns to `SCENES.lobby`.

### 4.6 Keyboard controls (CLAUDE.md 2.13)
Agent 1: WASD + Left Shift (dash). Agent 2: arrow keys + Enter (dash). SPACE starts a round in the lobby (C) and skips the result screen (C).

## 5. File ownership

| Role | Files |
| --- | --- |
| **A** | `server/**`, `web/src/shared/**`, `web/src/host/net.ts`, `web/play.html`, `web/src/controller/**`, `web/vite.config.ts`, `web/package.json`, `README.md` |
| **B** | `web/src/host/main.ts`, `web/host.html`, `web/src/host/game/**` except `Features.ts` and `PowerUps.ts` (shared contract files: see rule 5), `web/src/host/scenes/GameScene.ts` |
| **C** | `web/src/host/scenes/LobbyScene.ts`, `web/src/host/scenes/ResultScene.ts`, `web/src/host/ui/**`, `web/src/host/banter.ts`, `web/src/host/awards.ts`, `web/src/host/game/Features.ts`, `web/src/host/game/PowerUps.ts` |

`CLAUDE.md`, `AGENTS-BRIEF.md` and `checkpoint.md` belong to the user. Don't edit them.
Exception: role A updates CLAUDE.md section 6 if the protocol changes, and lists that change in the report.

## 6. Tasks per role

### Role A: server, network, phone controller
1. Review `Rooms.kt` / `Sockets.kt` and fix anything wrong.
   Add server tests with Ktor `testApplication` in `server/src/test/kotlin/com/hackathon/`:
   create room, join, `room_not_found`, `room_full` (5th player), input relayed to the host with `player` added,
   `player_state` reaching only the right phone, `end` → per-player `game_state` with score and award, phones notified when the host leaves.
2. Implement `host/net.ts` according to 4.3:
   - connects to `wsUrl('/ws/host')` and sends `create_room`
   - reconnects with backoff, getting a new room each time
   - goes `offline` without errors when there is no server
   - keeps the players map and the latest inputs
   - detects the action rising edge
   - listens to the bus as described in 4.2
3. Implement the phone controller (`play.html`, `controller/main.ts`) per CLAUDE.md 2.12:
   - join screen with the room code from `?room=` and a name remembered in `localStorage`
   - errors: room not found, room full, host disconnected
   - controller screen: colored top bar with name, number and "Context 23/40" bar; static nipplejs joystick on the left; DASH button with cooldown fill on the right
   - status line per phase, vibration, input sent at ~20 Hz
   - no scrolling, `touch-action: none`, works in portrait and landscape
   - nipplejs 1.x: `create({ zone, mode: 'static', position: {left:'50%', top:'50%'} })` and `on('move', e => e.data.vector)`. **`vector.y` is up-positive, so send `dy = -vector.y`.** Reset to 0 on `end`.
4. `vite.config.ts`: set `build.chunkSizeWarningLimit` (Phaser is big).
   `README.md`: how to run (dev + LAN + production build), team roles placeholder.
5. Check: `./gradlew :server:build` (with tests) passes, and production build served by Ktor at `http://localhost:8080/` works.

### Role B: core gameplay
1. `main.ts` (already wired; adjust if needed) and an arena background with a faint code-editor grid or line numbers.
2. `Agent.ts`:
   - implements `AgentView`: blob in slot color, face, name under it
   - radius and speed from `carried`, arena bounds (below `ARENA.hudHeight`)
   - dash with cooldown ring, invulnerability blink, power-up effects and timers, stats
3. `Tokens.ts`: 25 floor tokens with respawn rules and dropped tokens (orange, 10 s lifetime, `droppedBy`), pickup, context limit, magnet pull.
4. `CommitZone.ts`:
   - draining 8/s into progress, doubled during crunch; agent shrinks
   - `committed` event when a commit finishes
   - code review: blink 3 s at 30 s, then move ≥ 300 px away; bugs can't enter
5. `Bugs.ts`:
   - spawn from edges: 2 at start, +1 every 15 s, max 6, respawn 3 s after a squash
   - chase the nearest agent carrying ≥ 10, otherwise wander; bounce off edges, avoid the zone
   - hallucination: drop half, scatter, invulnerability; squash by dash: +5
6. `GameScene.ts`:
   - inputs: keyboard or `net.input`, dash on the rising edge
   - agent–agent push and `collide`
   - timers, kickoff, sprint, crunch, code review
   - progress, milestones, `agentState` events
   - integrates Hud / Banter / Features / PowerUps per 4.4
   - `roundEnd` → ResultScene
   - Optional: a phone that joins mid-round gets an agent at its corner. A phone that leaves keeps its agent idle.
7. Check: a full keyboard round from lobby to result to lobby works, and `npm run build` passes.

### Role C: content, UI, fun
1. `LobbyScene`:
   - title, QR code (`qrcode` → `toDataURL` → `this.textures.addBase64`, wait for the `addtexture` event) and the join URL
   - warning when opened on `localhost` (phones need the LAN IP); net status, "Offline – keyboard mode" when there is no server
   - 4 player slot cards, start via SPACE / phone `action` / auto-start 10 s after the 2nd player joins (countdown), leaderboard top 5
   - calls `net.backToLobby()` in `create()`
2. `ui/Hud.ts`:
   - progress bar with milestone marks at 30/60/100% and "Release +12%" overflow
   - timer that turns red in the crunch, pulsing red screen edges during the crunch
   - banners (milestones, "Shipped: X!", "Reviewer requested changes!", "Who scheduled this deadline?"), "Commit before the deadline!" in the last 10 s
   - kickoff countdown "Sprint starts in 3… 2… 1…", confetti
3. `ui/SpeechBubble.ts` and `banter.ts`:
   - 5–8 lines for each trigger in CLAUDE.md 2.11; chance per trigger
   - rate limits: 1 bubble per agent every 3 s, max 2 on screen, 2 s visible, ≤ 40 chars
   - streak detection (5 tokens in 2 s) from `tokenPicked`; `steal` when `droppedBy` ≠ the picker; bubbles follow the agent
4. `awards.ts` exactly per CLAUDE.md 2.10.
   `ResultScene`: outcome text, progress bar, per-agent card with award and stats, a `roundEnd` banter line,
   saves the leaderboard (`localStorage` in try/catch), 15 s countdown back to the lobby, SPACE to skip.
5. `Features.ts` and `PowerUps.ts` per CLAUDE.md 2.7 / 2.8 and the API in 4.4, including the "Descoped" label.
6. Nice: simple sound effects with the WebAudio API (no audio files), JetBrains-like look.
7. Check: `npm run build` passes, and the lobby works with and without the server.

## 7. Final report (each agent, at the end)

Reply to the user with:
- **Done:** what works now, with commit hashes.
- **Not done / known issues.**
- **Contract changes:** additions to `types.ts`, `events.ts`, `config.ts`, `net.ts` API, or the protocol.
- **Requests to other roles:** changes you needed in files you don't own.
- **How to test** your part.
