# CLAUDE.md

Project context for Claude Code. Read this whole file before every task. If something here conflicts with older notes or docs, **this file wins**.

---

## 1. What we are building

**Air Arena** is a 90-second team PvP party game for a **JetBrains booth** at events like job fairs (JetBrains Hackathon, Belgrade, December 2026). Target audience: tech students. Goal: get people to stop at the booth, have fun together and remember JetBrains.

**The pitch in one sentence:** two teams of AI coding agents (pink vs blue, each one a JetBrains IDE project) grab "AI" tokens, commit them in a shared commit zone and dash each other into hallucinations, while the agents roast each other in speech bubbles.

How it is played at the booth:

1. A big screen (laptop or TV) shows the lobby with a **QR code**.
2. Visitors scan it with their phones. A **controller page opens in the phone browser** (no app install). They type a name and join.
3. The phone becomes a **joystick + one button** (READY in the lobby, DASH in the game). Up to 6 players (3v3); **bots** fill empty slots so the teams are always even.
4. The round lasts **90 seconds**. A result screen shows the winning team and an award per player, then today's scoreboard, then the lobby again.

The whole experience from scanning to leaving should take about 2 minutes.

Hackathon constraint: the project must be built in a JetBrains IDE using the **Air** plugin, and the final demo must show how Air was used. Do not remove or work around anything related to that.

The older co-op mode ("Context Rush": bugs, feature crates, power-ups, `GameScene` / `ResultScene` / `Hud.ts` / `CommitZone.ts` / `Bugs.ts` / `Features.ts` / `PowerUps.ts`) is still in the repo but the lobby never starts it. Don't extend it; Air Arena is the game.

---

## 2. Game design

All numbers below live in `web/src/host/game/config.ts` (mostly the `SINGULARITY` object) and may be retuned there.

### 2.1 Screen, arena and camera

- Screen: fixed logical size **1280 × 720**, scaled to fit (Phaser `Scale.FIT`); a 56 px HUD strip on top.
- The **arena is bigger than the screen** (1564 px wide, height in the same ratio). A broadcast camera (like football games) follows the players: it zooms in up to 1.25× when everyone is in one spot and zooms out down to the whole arena as they spread. The HUD is drawn by a second, fixed camera (everything at depth ≥ 999).
- Background: a dark circuit-board pitch, pink half / blue half, traces with data pulses flowing into the commit zone.

### 2.2 Teams, players and bots

- 6 slots: **odd slots = Team Pink (team 0), even slots = Team Blue (team 1)**. Slot colors come from the server.
- Each lobby picks a random **IDE matchup** (PyCharm, CLion, WebStorm, IntelliJ, Rider, GoLand) with a small **passive** per team: PyCharm a dash hit refunds 0.25 s cooldown, CLion +12% knockback, WebStorm 20% shorter hallucination stun, IntelliJ 25% of knocked-out tokens fly back, Rider +7% speed, GoLand +10 px pickup range. The passive is shown in the lobby under the team name.
- Each slot gets a random **AI character** per lobby (Claude, Codex, Gemini, Copilot, Junie, DeepSeek): a ball with that logo, a thick team-colored border and the player's name under it.
- **Bots** (`game/Bot.ts`, utility AI) fill empty slots so both teams match the bigger human team (at least 1v1). A phone that joins or switches team takes a bot's place. Bots weigh collecting, committing, attacking and contesting the zone, never dash teammates and avoid hallucinations. They are tuned for the show more than for winning: a random style per bot (brawler / hoarder / balanced), fights even for no tokens, backing off and circling while the dash recharges, then charging in from range, and roaming instead of camping the zone.

### 2.3 Movement and dash

- Joystick → velocity; the arena floor is slippery (balls slide), the commit zone has grip.
- **Dash** (phone button / keyboard): a short burst. Cooldown **1 s ± 0.15 s** (random per dash, so two players don't stay in sync); shown as a ring around the ball.
- **Dash hit** on an enemy: 20 damage (HP 100), knockback that grows as HP drops, and a **spill** of carried tokens (15% at full HP, up to 65% at 0 HP, at least 1). The tokens burst onto the floor around the victim and **anyone** can pick them up once they land. HP never kills.
- Dashing into a teammate only bounces both apart.
- **Healing:** after 3 s without dealing or taking a dash hit, HP regenerates at 36/s.

### 2.4 Tokens

- "AI" chips on the floor (40 at a time, respawning away from players); knocked-out tokens are orange.
- Touching one picks it up (no carry limit). Carried tokens are not points yet: they must be committed.

### 2.5 Commit zone and tasks

- One shared commit zone. Standing in it drains your tokens into **your team's score** at 7 tokens/s (1 token = 1 point). Orbs fly from the ball to the team score.
- **Merge conflict:** if both teams have someone in the zone, nobody commits until one side is pushed out (red banner, red screen edges). If it lasts 2.5 s, every ball in the zone is knocked out of it.
- **Tasks:** the zone carries a short task ("Fix login bug 12/23") that needs 18–30 committed tokens from anyone. Whoever completes it gives their team **+5 bonus**; confetti in that team's color, then the zone moves to a random spot in the camera view (a dashed ghost shows the new spot 1.5 s before) and gets a new task.

### 2.6 Hallucinations

- Glitchy "hallucination" fields appear over time (first at 4 s, then every 4 s, max 4, each lives 12 s, radius 77 px).
- A ball that touches one is dragged to its center and **stunned for 1.4 s** (glitch effect, "HALLUCINATING"); the phone's joystick shakes and buzzes. Afterwards 2 s immunity. A busy field knocks other balls away.
- **Secret ending:** a player who hallucinates 10 times ends the round: "DEVELOPER DEFEATED". When a round ends normally, the result screen shows a subtle line that the game has secret endings and to **ask the JetBrains team at the booth** how to unlock it (a conversation starter); the phones show the same hint on their result screen. A full-screen glitch teaser (`TeaserScene`) also exists but is off (`SINGULARITY.teaser.enabled`).

### 2.7 Round flow

```
LOBBY --all ready--> 3 2 1 --> DELEGATE (5 s) --> KICKOFF (team intro, 3 s) --> FIGHT (90 s) --> RESULT (15 s) --> SCOREBOARD (10 s) --> LOBBY
```

- **LOBBY:** title, QR code + URL, two team columns with player / bot cards, passives, "Best today", scoreboard button (S). Phones press **READY** (toggle). When at least one phone is there and every phone is ready, a 3-2-1 countdown starts; a new join or an unready cancels it. **SPACE** starts right away; with no phones it starts an **all-bot round** that lasts **3 minutes** (`SINGULARITY.botRound`; keyboard players take over bot 1 / bot 2 by pressing their keys). Rounds with players use the admin round length (90 s by default).
- **DELEGATE** (`DelegateScene.ts`, numbers in `DELEGATE` in `config.ts`): dark stage, the JetBrains Air logo as a face in the middle asks "who do I delegate it to? Who will be my champion?" (typed speech bubble), two white cartoon gloves hold each team's marbles (left = pink team, right = blue team); it looks at one hand, then the other, then the gloves throw the marbles in and the arena starts. Shows what Air really does: delegating a task to AI agents. SPACE skips; a phone joining now takes a bot's slot.
- **FIGHT:** timer on top; tug-of-war score bar; the last 10 s pulse red; the **last second runs in slow motion** while the camera zooms on the commit zone.
- **RESULT:** winning team (or draw / secret ending), final score, one card per player with an award. **SCOREBOARD:** today's winning teams (IDE logo, player names, score) with this round highlighted, stored in `localStorage` on the host.

### 2.8 Awards

Each player gets one, in this order, the best player without an award (skip if the best value is 0): **Merge Master** (most committed), **Pickpocket** (most tokens knocked out), **Force Pusher** (most dash hits), **Hallucinator** (most hallucinations); anyone left is **Team Player**. Logic in `host/arenaAwards.ts`.

### 2.9 Game feel

Hit-stop (70 ms) and a camera kick on dash hits; floating "+1" / "−6" / "+12" numbers; commit ticks rising in pitch; confetti and a chord when a task is shipped; adaptive 32-bit retro music in code (FM e-piano and plucks, saw lead, drum machine, echo + reverb) (`ui/Music.ts`: calm lobby, riser into the kickoff, driving fight, faster last 10 s, tape stop in the slow-motion second, brighter result loop; M mutes it with the effects); speech bubbles with banter (`banter.ts`, rate limited, never over the commit zone).

### 2.10 Phone controller

Two screens, mobile-first, no scrolling, `touch-action: none`.

1. **Join screen:** room code from the URL (`?room=ABCD`), name (max 12 characters, remembered), JOIN. Errors: room not found, room full (6/6).
2. **Controller screen:** top bar in the team color with the name and a **Switch team** button (lobby only); left half a dynamic joystick (always visible at rest); right half the **READY / DASH** button with cooldown fill; a status line per phase. Vibration on hit, commit and hallucination (shaking joystick).

### 2.11 Keyboard fallback (no phones)

Player 1: WASD + Left Shift (dash), player 2: arrow keys + Enter. SPACE starts a round in the lobby (all bots without phones; keyboard players take over bots 1 and 2). This must always work: it lets everyone develop and test the game without phones.

### 2.12 Admin panel (staff phone)

`/admin.html` on a staff phone, protected by the server's **`ADMIN_PIN`** (env variable; without it the server prints a random 6-digit PIN at startup). The room code may be left empty when only one booth is open. From the panel the staff can:

- see the booth screen (lobby / round running / result / scoreboard) and the connected phones, and **remove** a player (the phone shows "removed by the booth staff" and doesn't reconnect);
- **Start round** (lobby) and **Back to lobby** (stops a running round);
- change **round length** (30–180 s), **bots per team** (Off / at least 1–3), **hallucinations** (Off / Few / Normal / Chaos), the **secret ending**, **music** and **effects** volume;
- **reset today's scoreboard**.

Settings live in `host/game/settings.ts` (defaults from `config.ts`, ranges in `ADMIN`), are stored in the booth screen's `localStorage` and apply from the next round (volumes and lobby bots right away).

## 3. Architecture

```
[Booth screen: game]  <--WebSocket-->  [Ktor server]  <--WebSocket-->  [Phones: controller]
   browser, Phaser                      rooms + relay                    browser, nipplejs
```

- **Booth screen (host)** runs ALL game logic: movement, tokens, bots, scores, timer, awards, banter.
- **Server** is a thin relay: creates rooms, assigns player slots 1–6 and colors, forwards phone input to the host and host updates to the right phone. **No game rules on the server.** (It doesn't know about bots: a slot a bot plays is free for it.)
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
├── README.md                     # how to run, team roles, playing across networks
├── Dockerfile, .dockerignore     # one container: Ktor + built web pages
├── settings.gradle.kts           # includes :server
├── server/                       # ROLE A
│   ├── build.gradle.kts
│   └── src/main/
│       ├── kotlin/com/hackathon/
│       │   ├── Application.kt    # entry point, PORT / PUBLIC_URL / ADMIN_PIN, /api/config, static files
│       │   ├── Rooms.kt          # room codes, host + up to 6 players, team switch
│       │   ├── Messages.kt       # JSON helpers, protocol mirror
│       │   └── Sockets.kt        # /ws/host, /ws/player and /ws/admin endpoints
│       └── resources/static/     # Vite build output (generated, git-ignored)
└── web/
    ├── package.json
    ├── vite.config.ts            # three pages, /ws + /api proxy to :8080, build into server static
    ├── host.html                 # booth screen
    ├── play.html                 # phone controller          (ROLE A)
    ├── admin.html                # admin panel for the staff (ROLE A)
    └── src/
        ├── shared/
        │   ├── protocol.ts       # message types, mirror of Messages.kt (ROLE A owns, all review)
        │   ├── socket.ts         # WebSocket URL helper       (ROLE A)
        │   └── characters.ts     # AI characters (shuffled per lobby), teams by slot
        ├── controller/
        │   └── main.ts           # join screen, joystick, READY / DASH, switch team, vibration (ROLE A)
        ├── admin/
        │   └── main.ts           # admin panel: PIN login, settings, actions, players (ROLE A)
        └── host/
            ├── main.ts           # starts network + Phaser   (ROLE B)
            ├── net.ts            # host socket, players, inputs, public URL, send helpers (ROLE A)
            ├── admin.ts          # applies admin settings / actions, sends admin_state (ROLE A)
            ├── game/             # ROLE B: core gameplay
            │   ├── config.ts     # ALL tunable numbers (Air Arena: the SINGULARITY object)
            │   ├── settings.ts   # runtime settings from the admin panel (localStorage)
            │   ├── events.ts     # typed game event bus (see section 7)
            │   ├── types.ts      # shared game types, scene keys
            │   ├── input.ts      # keyboard / phone controls
            │   ├── Agent.ts      # ball: movement, dash, HP, stun, look
            │   ├── Bot.ts        # bot AI (utility scoring)
            │   ├── Tokens.ts     # floor tokens + knocked-out tokens
            │   ├── CommitPad.ts  # commit zone: draining, merge conflict, task, moving
            │   ├── HallucinationFields.ts # stun fields
            │   ├── ArenaField.ts # arena background
            │   └── matchup.ts    # random IDE teams, icons
            ├── scenes/
            │   ├── LobbyScene.ts        # QR code, team cards, bots, READY countdown (ROLE C)
            │   ├── DelegateScene.ts     # Air face + gloves holding the teams' marbles (ROLE C)
            │   ├── ArenaScene.ts        # the match: systems, camera, tasks, round timer (ROLE B)
            │   ├── ArenaResultScene.ts  # winner, awards (ROLE C)
            │   └── ScoreboardScene.ts   # today's winning teams (ROLE C)
            ├── ui/               # ROLE C
            │   ├── ArenaHud.ts   # scores, timer, tug bar, merge conflict, confetti, sounds
            │   ├── TeamIntro.ts  # kickoff team intro
            │   ├── Popups.ts     # floating numbers
            │   ├── Music.ts      # adaptive background music (WebAudio, follows the timer)
            │   ├── SpeechBubble.ts, Sound.ts, avatars.ts, orb.ts
            │   └── arenaBest.ts  # today's scoreboard in localStorage
            ├── arenaAwards.ts    # award assignment from stats (ROLE C)
            └── banter.ts         # trigger -> lines, rate limiting (ROLE C)
```

Legacy co-op files (`GameScene.ts`, `ResultScene.ts`, `Hud.ts`, `CommitZone.ts`, `Bugs.ts`, `Features.ts`, `PowerUps.ts`, `awards.ts`, `leaderboard.ts`, `Arena.ts`) are not used by the lobby. If a file you need does not exist yet, create it in this layout rather than inventing a new one.

## 6. Message protocol

All messages are JSON objects with a `type` field. `web/src/shared/protocol.ts` and `server/.../Messages.kt` must always change together.

| Direction | type | Payload | When |
| --- | --- | --- | --- |
| host → server | `create_room` | — | Host socket opens |
| server → host | `room_created` | `room` (4 letters) | Host shows QR code for `/play.html?room=CODE` |
| phone → server | `join` | `room`, `name` | Player scans the QR code |
| server → phone | `joined` | `player` (1–6; odd = pink team, even = blue team), `color` | Join accepted (also after a team switch) |
| server → phone | `room_full` / `room_not_found` | — | Join rejected |
| server → host | `player_joined` | `player`, `name`, `color` | Lobby update |
| server → host | `player_left` | `player`, `name` | Lobby update |
| phone → server | `input` | `dx`, `dy` (−1..1, screen coords, +y = down), `action` (bool) | ~20 Hz |
| phone → server | `switch_team` | — | Lobby only: move to the first free slot of the other team |
| server → phone | `team_full` | — | `switch_team` refused (no free slot on the other team, or not in the lobby) |
| server → host | `input` | same + `player` | Server adds the player id |
| host → server | `start` | — | Kickoff begins |
| host → server | `lobby` | — | Host is back in the lobby after the result screen |
| host → server | `player_state` | `player`, `carried`, `max`, `dashReady` (bool) | When it changes, max 5 Hz per player |
| host → server | `player_event` | `player`, `event` (`hit` / `commit` / `full` / `squash` / `stun`) | For phone vibration (`stun`: hallucination, the phone shakes the joystick while it lasts) |
| host → server | `end` | `scores` (`{"1": 34}` committed), `awards` (`{"1": "Merge Master"}`) | Round ends |
| server → phone | `game_state` | `phase` (`lobby` / `playing` / `result`), `score?`, `award?` | Phase changes: on join (`lobby`), `start` → `playing`, `end` → `result` with that player's score and award, `lobby` → `lobby` |
| server → phone | `player_state` / `player_event` | same as above, without `player` | Forwarded to that player's phone only |
| server → phone | `kicked` | — | An admin removed the player (the server then closes the socket) |
| admin → server | `admin_auth` | `room` (may be empty: the only open room), `pin` | Admin panel logs in (`ADMIN_PIN`; 5 wrong PINs close the socket) |
| server → admin | `admin_ok` / `admin_denied` | `room` / `reason` (`pin` / `room`) | Login result |
| admin → server → host | `admin_settings` | `settings` (partial `AdminSettings`, unchecked by the server) | Admin changes a setting |
| admin → server → host | `admin_action` | `action` (`start` / `lobby` / `reset_board`) | Admin button |
| admin → server | `admin_kick` | `player` | Server sends `kicked` and closes that phone's socket |
| server → host | `admin_joined` | — | An admin logged in: host answers with `admin_state` |
| host → server → admin | `admin_state` | `state` (`settings`, `screen`, `players`, `bots`) | On login and whenever it changes |

Phone `action: true` while in the lobby toggles **READY** (press again to unready; the host decides): the round starts with a 3 s countdown once every phone is ready, and a new join cancels the countdown. A successful `switch_team` is answered with a new `joined` (new slot and color) + `game_state`, and the host gets `player_left` (old slot) then `player_joined` (new slot). `player_state.max` is unused by Air Arena (no carry limit).

Sockets: `/ws/host`, `/ws/player`, `/ws/admin`. Plain HTTP besides the sockets: `GET /api/config` → `{"publicUrl": string | null}` (the `PUBLIC_URL` env variable; the booth puts it in the QR code).

## 7. Game event bus (host)

`web/src/host/game/events.ts` exports a typed Phaser `EventEmitter`. Core gameplay (Role B) **emits**, UI/banter/awards (Role C) and net (Role A) **listen**. This is the main contract between roles; extend it, don't bypass it.

| Event | Payload |
| --- | --- |
| `roundStart` | `agents` |
| `timer` | `phase` (`kickoff` / `sprint`), `remaining` |
| `agentState` | `agentId`, `carried`, `max`, `dashReady` (net → phone `player_state`) |
| `tokenPicked` | `agentId`, `dropped` (bool), `droppedBy?` |
| `committed` | `agentId`, `amount` (one visit to the zone) |
| `teamScore` | `scores` [pink, blue], `team`, `points`, `agentId` (points added; orbs fly from that agent) |
| `dashHit` | `attacker`, `victim`, `hp`, `spilled` |
| `hit` | `agentId`, `dropped` (victim lost tokens) |
| `squash` | `agentId` (attacker landed a dash) |
| `mergeConflict` | `active` |
| `fieldStun` | `agentId` (fell into a hallucination) |
| `commitTask` | `name`, `need`, `done`, `team?`, `agentId?`: commit zone task started (`done: false`) or completed (`done: true`, by `agentId` of `team`; the zone moves) |
| `roundEnd` | `agents` (stats, `pvp`), `teams` (scores, winner, `secret?` = the agent that hallucinated 10 times), `awards` |

Legacy co-op events (`contextFull`, `collide`, `featureShipped`, `progress`, `milestone`, `crunch`, `codeReview`) are still typed but not emitted by Air Arena.

## 8. Team roles

Three people. Each role owns separate files (see section 5) so we rarely edit the same file. Write your name next to your role in README.md.

### Role A – Server, network and phone controller

Owns: `server/`, `shared/protocol.ts`, `shared/socket.ts`, `host/net.ts`, `play.html`, `controller/main.ts`, `admin.html`, `admin/main.ts`, `host/admin.ts`.

1. Ktor rooms, `/ws/host`, `/ws/player`, input relay, `player_state` / `player_event` forwarding, `game_state` broadcast.
2. Phone join screen and errors, joystick, READY / DASH button with cooldown, switch team, vibration, status texts.
3. `net.ts` on the host: players map, latest input per player, typed `send()`; listens to the event bus for `player_state` / `player_event`.
4. Demo networking: LAN (run on `0.0.0.0`, laptop IP, phone hotspot as backup) or players on other networks via `PUBLIC_URL` (tunnel or cloud, see README).
5. Production build: `npm run build` → served by Ktor from one address.

### Role B – Core gameplay

Owns: `host/main.ts`, `host/game/`, `ArenaScene.ts`.

1. `config.ts` with every number from section 2; `events.ts` contract (agree with Role C first).
2. Balls: movement, sliding, dash, HP, knockback, spill, healing, arena bounds, camera.
3. Tokens; commit zone with draining, merge conflict, tasks and moving.
4. Hallucination fields and stun; bots (`Bot.ts`).
5. Round timer, kickoff, finale, secret ending, `roundEnd` with stats.
6. Keyboard fallback always working.

### Role C – Content, UI and fun

Owns: `LobbyScene.ts`, `ArenaResultScene.ts`, `ScoreboardScene.ts`, `host/ui/`, `banter.ts`, `arenaAwards.ts`, visuals and sound.

1. LobbyScene: title, QR code + URL, team cards, bots, READY countdown, best today, scoreboard button.
2. HUD: scores, timer, tug bar, merge conflict, final seconds, confetti, floating numbers.
3. Speech bubbles + `banter.ts` with 5–8 lines per trigger and rate limiting.
4. Result screen, awards (`arenaAwards.ts`), scoreboard, return to the lobby.
5. Look and feel: JetBrains-like colors, AI logos, IDE teams, sounds, game feel.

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

# Players on other networks: give the server a public HTTPS address (tunnel or cloud, see README)
PUBLIC_URL=https://<public-host> ./gradlew :server:run   # the QR code then links to PUBLIC_URL

# Admin panel on a staff phone: http://<server>/admin.html with this PIN (random one in the log if unset)
ADMIN_PIN=482913 ./gradlew :server:run
```

Same Wi-Fi (default, for testing and simulations): open the booth screen via the laptop's **LAN IP** (find it with `ip addr` or `hostname -I`), not `localhost`: without `PUBLIC_URL` the QR code uses `location.host`. A phone hotspot is the backup.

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
- Keyboard fallback still works (SPACE starts a round with no phones; WASD / arrows take over bots 1 and 2).
- If the protocol or event bus changed: both mirrors updated and sections 6–7 of this file updated.
