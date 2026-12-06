# CLAUDE.md

Project context for Claude Code. Read this whole file before every task. If something here conflicts with older notes or docs, **this file wins**.

---

## 1. What we are building

**Context Rush** (working title) is a 75-second co-op party game for a **JetBrains booth** at events like job fairs (JetBrains Hackathon, Belgrade, December 2026). Target audience: tech students. Goal: get people to stop at the booth, have fun together and remember JetBrains.

**The pitch in one sentence:** 1–4 players are AI coding agents who must ship a project before the deadline by collecting tokens, committing them to the repo, dodging bugs and building features together, while the agents roast each other in speech bubbles.

How it is played at the booth:

1. A big screen (laptop or TV) shows the game lobby with a **QR code**.
2. Visitors scan it with their phones. A **controller page opens in the phone browser** (no app install). They type a name and join.
3. The phone becomes a **joystick + one button**. Up to 4 players.
4. The round lasts **75 seconds**. Then a result screen shows whether the team "shipped" and gives each player a funny award.
5. After 15 seconds the game returns to the lobby for the next group.

The whole experience from scanning to leaving should take about 2 minutes.

Hackathon constraint: the project must be built in a JetBrains IDE using the **Air** plugin, and the final demo must show how Air was used. Do not remove or work around anything related to that.

---

## 2. Game design (detailed)

### 2.1 The arena

- Fixed logical size **1280 × 720**, scaled to fit the screen (Phaser `Scale.FIT`). All numbers below are in these logical pixels.
- Dark background (`#1e1f22`, like a dark IDE theme) with a faint code-editor grid or line numbers for flavor.
- Contents: agents (players), tokens, dropped tokens, the commit zone, bugs, feature crates, power-ups, HUD.

### 2.2 Agents (players)

- Each player is a **circle (blob)** in their slot color with their name under it and a small "face" or icon inside.
  - Slot colors: 1 `#FF318C` (pink), 2 `#21D789` (green), 3 `#087CFA` (blue), 4 `#FCF84A` (yellow).
- Spawn positions: the four corners of the arena, 120 px from the edges.
- **Movement:** the joystick gives a direction vector (`dx`, `dy` in −1..1). Velocity = direction × current speed. Agents cannot leave the arena.
- **Agent–agent collision:** overlapping agents are pushed apart (no damage). On a head-on collision a "merge conflict" banter line can fire.

### 2.3 Tokens and the context window (core mechanic #1)

- **Tokens** are small glowing dots (radius 6, white/cyan). There are always **25 tokens** on the floor; when one is picked up, a new one spawns at a random spot at least 60 px away from every agent.
- Touching a token picks it up: the agent's **carried** count goes +1. Carried tokens are NOT points yet. They are your "context".
- **The context window makes you bigger and slower:**
  - radius = `18 + 1.0 × carried` (18 px empty, 58 px when full)
  - speed = `280 × max(0.45, 1 − 0.02 × carried)` px/s (280 empty, 126 when full)
- **Context limit = 40 tokens.** At 40 the agent shows "CONTEXT FULL", can't pick up more tokens and should go commit.

### 2.4 Commit zone (core mechanic #2)

- A glowing circle (radius 70) labeled with a Git icon / "COMMIT". It starts in the **center of the arena**.
- While an agent stands inside it, its carried tokens drain into the team's **Project progress** at **8 tokens per second** (a full context takes 5 s). Each drained token = **1 progress point** (2 during deadline crunch). The agent shrinks back as it drains.
- The tokens the agent commits are counted in its personal `committed` stat.
- **Bugs cannot enter the commit zone.** It is a safe zone.
- **Code review event:** at 30 s into the round, the zone blinks for 3 s ("Reviewer requested changes!") and then moves to a random new spot at least 300 px away.

### 2.5 Bugs (the danger)

- Red bug enemies (beetle sprite or a red spiky circle, radius 16). **2 bugs at the start, +1 every 15 s, max 6.** New bugs enter from a random arena edge.
- Behaviour:
  - If any agent carries **10 or more** tokens, the bug chases the **nearest** such agent at 110 px/s.
  - Otherwise it wanders (random direction, changed every 2 s) at 80 px/s.
  - Bugs bounce off arena edges and avoid the commit zone.
- **Hallucination (bug hits an agent):** the agent drops **half of its carried tokens** (rounded down). The dropped tokens scatter within 80 px as orange **dropped tokens** that any agent can pick up (they work like normal tokens, but don't count toward the 25 floor tokens and disappear after 10 s). The agent is invulnerable and blinking for 1.5 s. The bug bounces away. The phone vibrates.
- Design intent: the more greedy you are, the bigger target you become. Dropped tokens create funny scrambles.

### 2.6 Refactor dash (the one button)

- Pressing the action button gives a short **dash**: 3× current speed for 0.3 s in the current joystick direction. **Cooldown 2 s** (shown as a ring around the agent and on the phone button).
- **Dashing into a bug squashes it:** the bug is removed with a splat effect, the team gets **+5 progress**, the agent's `bugsSquashed` stat +1. A new bug enters 3 s later (still respecting the max).
- A dashing agent does not get hit by bugs.

### 2.7 Pair-programming features (co-op mechanic)

- First **Feature crate** spawns at 15 s, then every 20 s; **max 1 on the field**. It is a rectangle (100 × 60) labeled with a random feature name: "Dark mode", "Login page", "Search", "Dark mode v2", "Settings", "Onboarding", "Export to PDF", "AI button".
- To ship it, **2 or more different agents** must touch the crate at the same time. A progress ring fills while at least 2 agents are on it; it needs **2 s** total (the ring pauses, not resets, when they step off).
  - If the game has only **1 player**, that player can ship it alone in **5 s**.
- Shipping gives **+15 progress**, a banner "Shipped: Dark mode!", and +1 `featuresShipped` for each agent that was touching it.
- Unshipped crates disappear after 15 s with the label "Descoped".

### 2.8 Power-ups (nice-to-have)

- One power-up spawns every **18 s** at a random spot, disappears after 10 s if not taken. Effect lasts **5 s**, shown as an icon above the agent.
  - **Coffee:** speed × 1.5.
  - **Unit tests:** immune to bugs (shield outline).
  - **Autocomplete:** magnet, pulls tokens within 150 px toward the agent.

### 2.9 Round flow (state machine on the host)

```
LOBBY --start--> KICKOFF (3 s) --> SPRINT (75 s) --> RESULT (15 s) --> LOBBY
```

- **LOBBY:** QR code + join URL, list of joined agents (name, color), booth leaderboard. Start when: someone presses the action button on the phone, or SPACE on the keyboard, or automatically 10 s after the 2nd player joins (countdown shown).
- **KICKOFF:** "Sprint starts in 3… 2… 1…", each agent says an intro line.
- **SPRINT:** everything above. Timer at the top. Events:
  - 0 s: 2 bugs, 25 tokens, commit zone in the center
  - 15 s: first feature crate; every 15 s +1 bug
  - 30 s: code review event (commit zone moves)
  - **last 15 s: Deadline crunch.** Timer turns red, screen edges pulse, commits count double, banter line "Who scheduled this deadline?".
- **RESULT:** team outcome, progress bar, awards per agent. Back to LOBBY after 15 s (or SPACE).

Tokens still carried at the end of the round are lost (only committed tokens count). The HUD warns in the last 10 s: "Commit before the deadline!".

### 2.10 Scoring, outcome and awards

- **Project progress** is a shared team bar at the top of the screen.
- **Target** depends on player count: `target = 80 + 40 × players` (1 player: 120, 2: 160, 3: 200, 4: 240). Keyboard mode counts as 2 players.
- **Milestones:** 30% = **MVP**, 60% = **Beta**, 100% = **Release**. Each milestone triggers a banner, confetti and a banter line. Progress can go over 100% (shown as e.g. "Release +12%").
- **Team outcome** on the result screen:
  - ≥ 100%: **"Shipped!"**
  - ≥ 60%: **"Shipped with known issues"**
  - < 60%: **"Postponed to next sprint"**
- **Per-agent stats:** `committed`, `bugsSquashed`, `featuresShipped`, `tokensDropped`.
- **Awards** (each agent gets exactly one; assign in this order, each award to the best agent that has none yet, skip an award if the best value is 0):
  1. **MVP Agent** – most `committed`
  2. **QA Hero** – most `bugsSquashed`
  3. **Pair Programmer** – most `featuresShipped`
  4. **Hallucinator** – most `tokensDropped`
  - Anyone left gets **Team Player**. Ties go to higher `committed`.
- **Booth leaderboard:** top 5 rounds of the day (progress %, player names), stored in `localStorage` on the host (wrapped in try/catch), shown in the lobby.

### 2.11 Banter

- Agents speak in **speech bubbles** above their blob: max ~40 characters, visible 2 s, **at most one bubble per agent every 3 s**, at most 2 bubbles on screen at once (otherwise skip the line).
- Lines live in `web/src/host/banter.ts`, grouped by trigger. `{name}` is replaced with another agent's name. 5–8 lines per trigger so repeat players don't see the same joke.
- Not every event must talk: use a chance per trigger (e.g. pickup streak 30%, hit 100%, commit 50%).

| Trigger | When | Example lines |
| --- | --- | --- |
| `roundStart` | Kickoff | "Let's ship it. What could go wrong?" · "I read the docs. Just kidding." |
| `streak` | 5 tokens within 2 s | "My context window is thriving." · "Tokens go brrr." |
| `contextFull` | Carried hits 40 | "Context full. Who am I?" · "I can't remember anything anymore." |
| `commit` | Agent finishes draining 10+ tokens | "Committed. No tests, no fear." · "git push --force. Oops." |
| `hit` | Bug hits agent | "I swear that function existed." · "Confidently wrong again." |
| `squash` | Dash kills a bug | "Refactored it out of existence." · "Works on my machine." |
| `collide` | Two agents bump | "Merge conflict with {name}!" · "{name}, stop rewriting my code." |
| `steal` | Agent picks up tokens dropped by another | "{name} is stealing my context!" |
| `featureShipped` | Feature crate shipped | "Pair programming actually works?!" · "Thanks {name}, I'll take the credit." |
| `milestone` | MVP / Beta / Release reached | "MVP! Investors are calling." · "Ship it! Then fix it." |
| `crunch` | Last 15 s start | "Just one more feature." · "Who scheduled this deadline?" |
| `roundEnd` | Result screen | "Best sprint ever." · "Let's never speak of this again." |

Humor rules: friendly, developer-themed (commits, bugs, refactoring, merge conflicts, IDE and AI jokes). No offensive humor, no making fun of real people or companies.

### 2.12 Phone controller

Two screens, mobile-first, no scrolling, `touch-action: none`, works in portrait and landscape (landscape recommended).

1. **Join screen:** room code from the URL (`?room=ABCD`), name input (max 12 characters, remembered in `localStorage`), big JOIN button. Errors: "Room not found, scan the QR code again", "Room is full (4/4)".
2. **Controller screen:**
   - Top bar in the agent's color: name, agent number, **context counter** "Context 23/40" with a small bar.
   - Left half: virtual joystick (nipplejs, static mode).
   - Right half: big **DASH** button with cooldown fill.
   - Status line by phase: lobby "Waiting for the round… (press DASH to start)", playing "Go! Collect tokens and commit them!", result "Round over. You are: MVP Agent (34 committed)".
   - Vibration (`navigator.vibrate`, if available): hit 200 ms, commit 50 ms, context full `[50, 50, 50]`.

### 2.13 Keyboard fallback (no phones)

When no phones are connected and a round starts, the game uses two keyboard players: **player 1** WASD + Left Shift (dash), **player 2** arrow keys + Enter (dash). SPACE starts a round in the lobby. This must always work: it lets everyone develop and test the game without the server.

### 2.14 Scope and priorities

Build in this order. Everything in **Must** must work for the demo; stop wherever time runs out.

- **Must:** QR join + phone movement; tokens, context growth/slowdown, commit zone, progress bar; bugs + hallucination; 75 s timer, result screen with outcome, auto return to lobby; banter on at least 5 triggers; keyboard fallback.
- **Should:** refactor dash + squashing; feature crates; awards; phone context counter + vibration; milestones banners.
- **Nice:** power-ups; code review event; deadline crunch effects; sounds and music; booth leaderboard; sprites instead of circles.

---

## 3. Architecture

```
[Booth screen: game]  <--WebSocket-->  [Ktor server]  <--WebSocket-->  [Phones: controller]
   browser, Phaser                      rooms + relay                    browser, nipplejs
```

- **Booth screen (host)** runs ALL game logic: movement, tokens, bugs, scores, timer, awards, banter.
- **Server** is a thin relay: creates rooms, assigns player slots 1–4 and colors, forwards phone input to the host and host updates to the right phone. **No game rules on the server.**
- **Phone** sends joystick input about 20 times per second and shows what the host tells it.

## 4. Tech stack

| Part | Tech |
| --- | --- |
| Server | Kotlin, Ktor 3 (Netty, WebSockets, static resources), kotlinx.serialization JSON, Gradle Kotlin DSL, JDK 21 |
| Game | TypeScript (strict), Phaser 3, Vite |
| Controller | TypeScript, nipplejs |
| QR code | `qrcode` npm package |
| Banter | Pre-written lines (no LLM API calls; the demo must work offline) |

## 5. Project structure

```
.
├── CLAUDE.md
├── README.md                     # how to run, team roles
├── settings.gradle.kts           # includes :server
├── server/                       # ROLE A
│   ├── build.gradle.kts
│   └── src/main/
│       ├── kotlin/com/hackathon/
│       │   ├── Application.kt    # entry point, routing, static files
│       │   ├── Rooms.kt          # room codes, host + up to 4 players
│       │   ├── Messages.kt       # JSON helpers, protocol mirror
│       │   └── Sockets.kt        # /ws/host and /ws/player endpoints
│       └── resources/static/     # Vite build output (generated, git-ignored)
└── web/
    ├── package.json
    ├── vite.config.ts            # two pages, /ws proxy to :8080, build into server static
    ├── host.html                 # booth screen
    ├── play.html                 # phone controller          (ROLE A)
    └── src/
        ├── shared/
        │   ├── protocol.ts       # message types, mirror of Messages.kt (ROLE A owns, all review)
        │   └── socket.ts         # WebSocket URL helper       (ROLE A)
        ├── controller/
        │   └── main.ts           # join screen, joystick, dash, counter, vibration (ROLE A)
        └── host/
            ├── main.ts           # starts network + Phaser   (ROLE B)
            ├── net.ts            # host socket, players, latest inputs, send helpers (ROLE A)
            ├── game/             # ROLE B: core gameplay
            │   ├── config.ts     # ALL tunable numbers from section 2
            │   ├── events.ts     # typed game event bus (see section 7)
            │   ├── Agent.ts      # blob, movement, context size/speed, dash, invulnerability
            │   ├── Tokens.ts     # floor tokens + dropped tokens
            │   ├── CommitZone.ts # zone, draining, moving on code review
            │   ├── Bugs.ts       # spawning, chase/wander AI, hits, squash
            │   ├── Features.ts   # feature crates (ROLE C)
            │   └── PowerUps.ts   # power-ups (ROLE C)
            ├── scenes/
            │   ├── LobbyScene.ts   # QR code, players, leaderboard (ROLE C)
            │   ├── GameScene.ts    # orchestrates game/ systems and round timer (ROLE B)
            │   └── ResultScene.ts  # outcome, awards (ROLE C)
            ├── ui/               # ROLE C
            │   ├── Hud.ts        # progress bar, milestones, timer, banners
            │   └── SpeechBubble.ts
            ├── awards.ts         # award assignment from stats (ROLE C)
            └── banter.ts         # trigger -> lines, rate limiting (ROLE C)
```

If a file in this tree does not exist yet, create it in this location rather than inventing a new layout.

## 6. Message protocol

All messages are JSON objects with a `type` field. `web/src/shared/protocol.ts` and `server/.../Messages.kt` must always change together.

| Direction | type | Payload | When |
| --- | --- | --- | --- |
| host → server | `create_room` | — | Host socket opens |
| server → host | `room_created` | `room` (4 letters) | Host shows QR code for `/play.html?room=CODE` |
| phone → server | `join` | `room`, `name` | Player scans the QR code |
| server → phone | `joined` | `player` (1–6 on the `exp/singularity` branch, 1–4 on `main`), `color` | Join accepted |
| server → phone | `room_full` / `room_not_found` | — | Join rejected |
| server → host | `player_joined` | `player`, `name`, `color` | Lobby update |
| server → host | `player_left` | `player`, `name` | Lobby update |
| phone → server | `input` | `dx`, `dy` (−1..1, screen coords, +y = down), `action` (bool) | ~20 Hz |
| phone → server | `switch_team` | — | `exp/singularity`, lobby only: move to the first free slot of the other team |
| server → phone | `team_full` | — | `switch_team` refused (no free slot on the other team, or not in the lobby) |
| server → host | `input` | same + `player` | Server adds the player id |
| host → server | `start` | — | Kickoff begins |
| host → server | `lobby` | — | Host is back in the lobby after the result screen |
| host → server | `player_state` | `player`, `carried`, `max`, `dashReady` (bool) | When it changes, max 5 Hz per player |
| host → server | `player_event` | `player`, `event` (`hit` / `commit` / `full` / `squash` / `stun`) | For phone vibration (`stun` on `exp/singularity`: hallucination, the phone shakes the joystick while it lasts) |
| host → server | `end` | `scores` (`{"1": 34}` committed), `awards` (`{"1": "MVP Agent"}`) | Round ends |
| server → phone | `game_state` | `phase` (`lobby` / `playing` / `result`), `score?`, `award?` | Phase changes: on join (`lobby`), `start` → `playing`, `end` → `result` with that player's score and award, `lobby` → `lobby` |
| server → phone | `player_state` / `player_event` | same as above, without `player` | Forwarded to that player's phone only |

Phone `action: true` while in the lobby means "start the round" (the host decides). On `exp/singularity` a successful `switch_team` is answered with a new `joined` (new slot and color) + `game_state`, and the host gets `player_left` (old slot) then `player_joined` (new slot). On `exp/singularity` it toggles "READY" (press again to unready): the round starts with a 3 s countdown once 2+ joined players are all ready, and a new join cancels the countdown.

## 7. Game event bus (host)

`web/src/host/game/events.ts` exports a typed Phaser `EventEmitter`. Core gameplay (Role B) **emits**, UI/banter/awards (Role C) and net (Role A) **listen**. This is the main contract between roles; extend it, don't bypass it.

| Event | Payload |
| --- | --- |
| `tokenPicked` | `agentId`, `dropped` (bool), `droppedBy?` |
| `contextFull` | `agentId` |
| `committed` | `agentId`, `amount` |
| `hit` | `agentId`, `dropped` |
| `squash` | `agentId` |
| `collide` | `agentA`, `agentB` |
| `featureShipped` | `name`, `agentIds` |
| `progress` | `value`, `target` |
| `milestone` | `name` (`MVP` / `Beta` / `Release`) |
| `crunch` | — |
| `codeReview` | — |
| `roundEnd` | `stats` per agent, `progress`, `target` |
| `teamScore` | `scores` [pink, blue], `team`, `points`, `agentId` (tokens committed in the shared zone) — Singularity mode (`exp/singularity`) |
| `mergeConflict` | `active` — Singularity mode |
| `dashHit` | `attacker`, `victim`, `hp`, `spilled` — Singularity mode |
| `fieldStun` | `agentId` — Singularity mode |
| `commitTask` | `name`, `need`, `done` — Singularity mode: commit zone task started (`done: false`) or completed (`done: true`, the zone moves) |

On `exp/singularity`, `roundEnd` also carries `teams` (scores, winner, `secret?` = the agent that hallucinated 10 times: secret "Developer defeated" ending) and `awards`, and `timer` is reused for the 60 s fight.

## 8. Team roles

Three people. Each role owns separate files (see section 5) so we rarely edit the same file. Write your name next to your role in README.md.

### Role A – Server, network and phone controller

Owns: `server/`, `shared/protocol.ts`, `shared/socket.ts`, `host/net.ts`, `play.html`, `controller/main.ts`.

1. Ktor rooms, `/ws/host`, `/ws/player`, input relay, `player_state` / `player_event` forwarding, `game_state` broadcast.
2. Phone join screen and errors, joystick, DASH button with cooldown, context counter, vibration, status texts.
3. `net.ts` on the host: players map, latest input per player, typed `send()`; listens to the event bus for `player_state` / `player_event`.
4. LAN setup and demo networking: run on `0.0.0.0`, find the laptop IP, test with 4 real phones, phone hotspot as backup.
5. Production build: `npm run build` → served by Ktor from one address.

### Role B – Core gameplay

Owns: `host/main.ts`, `host/game/` (except `Features.ts`, `PowerUps.ts`), `GameScene.ts`.

1. `config.ts` with every number from section 2; `events.ts` contract (agree with Role C first).
2. Agents: movement from input or keyboard, context size/speed, arena bounds, agent–agent push.
3. Tokens and dropped tokens; commit zone with draining and progress.
4. Bugs: spawning, chase/wander, hallucination, invulnerability.
5. Refactor dash and squashing.
6. Round timer, kickoff, deadline crunch logic, code review move, `roundEnd` with stats.
7. Keyboard fallback always working.

### Role C – Content, UI and fun

Owns: `LobbyScene.ts`, `ResultScene.ts`, `host/ui/`, `banter.ts`, `awards.ts`, `game/Features.ts`, `game/PowerUps.ts`, visuals and sound.

1. LobbyScene: title, QR code + URL, joined agents, auto-start countdown, leaderboard.
2. HUD: progress bar with milestones, timer, banners, crunch effects.
3. Speech bubbles + `banter.ts` with 5–8 lines per trigger and rate limiting.
4. ResultScene: outcome, awards (`awards.ts`), auto return to lobby.
5. Feature crates and power-ups (emit events, use Role B's agent API).
6. Look and feel: JetBrains-like colors, agent faces, bug sprite, sounds, confetti.

### How we work together

- First 30 minutes together: agree on `protocol.ts` and `events.ts`, bootstrap both projects, push to `main`.
- Branch per feature (`a/rooms`, `b/bugs`, `c/banter`), merge to `main` at least every 1–2 hours, pull often.
- Integration checkpoints: (1) phone moves an agent, (2) full round playable with lobby and result, (3) feature freeze 1 hour before the demo: only bug fixes and polish after that.
- Everyone uses **Air** sessions for real work and saves screenshots of good sessions (prompt + result) into `demo/` for the final presentation.

## 9. Commands

```bash
# Server (port 8080, listens on 0.0.0.0)
./gradlew :server:run            # or run Application.kt main() from IntelliJ

# Frontend dev server (port 5173, proxies /ws to :8080)
cd web && npm install
npm run dev                      # open http://<LAN-IP>:5173/host.html on the booth screen
npm run build                    # type-check + build into server/src/main/resources/static
```

For phones to connect, the booth screen must be opened via the laptop's **LAN IP** (find it with `ip addr` or `hostname -I`), not `localhost`: the QR code uses `location.host`. Phones and laptop must be on the same Wi-Fi; a phone hotspot is the backup.

## 10. Conventions

- Everything in English: code, comments, commit messages, UI text, file names.
- TypeScript strict mode; no `any` unless unavoidable. Kotlin: idiomatic, small files, coroutines for concurrency.
- All tunable numbers live in `host/game/config.ts`, never inline.
- Gameplay code talks to UI/banter/network only through the event bus.
- Keep the server dumb: no game rules, scoring or physics on the server.
- No new dependencies without a good reason; prefer Phaser built-ins.
- Small, focused commits with clear messages.
- When a task touches another role's files or the protocol/event contract, say so explicitly in the summary.

## 11. Before finishing a task

- `cd web && npm run build` passes (no TypeScript errors).
- Server compiles (`./gradlew :server:build`).
- Keyboard fallback still works (start a round with SPACE, no phones).
- If the protocol or event bus changed: both mirrors updated and sections 6–7 of this file updated.
