# Team checkpoints

Sync points for all three roles (A: server/network/controller, B: core gameplay, C: content/UI/fun).
Times are suggestions relative to the start of the hackathon (T+0); adjust once we know the exact schedule.
The order matters more than the times.

**At every checkpoint:**

1. Everyone merges their branch into `main` (`cd web && npm run build` and `./gradlew :server:build` must pass first).
2. Everyone pulls `main` and runs the game on one machine.
3. Walk through the "Done when" list below. If anything fails, fix it before starting new work.
4. Quick 5-minute sync: what is blocked, what changes in the contract (`protocol.ts`, `events.ts`), what is next.
5. Save a screenshot of a good Air session into `demo/` (we need these for the final presentation).

---

## CP0 – Contract and bootstrap (T+0:30, all together)

Goal: everyone can start working in parallel without waiting on each other.

| Role | Deliverable |
| --- | --- |
| A | `settings.gradle.kts`, `server/build.gradle.kts`, empty Ktor app that starts on `0.0.0.0:8080`; `web/package.json`, `vite.config.ts` (two pages, `/ws` proxy); `shared/protocol.ts` + `Messages.kt` matching section 6 |
| B | `host/main.ts` + empty Phaser `GameScene` (1280×720, `Scale.FIT`); `game/config.ts` with all numbers from section 2; `game/events.ts` with all events from section 7 |
| C | Empty `LobbyScene` / `ResultScene` wired into the Phaser config; agreed list of banter triggers |

Done when:
- [ ] `npm run dev` opens `host.html` and `play.html` without errors
- [ ] `./gradlew :server:run` starts
- [ ] `protocol.ts` and `events.ts` reviewed by all three and pushed to `main`

---

## CP1 – Phone moves an agent (T+3h)

Goal: the end-to-end pipeline works. This is the riskiest integration point, so we do it early.

| Role | Deliverable |
| --- | --- |
| A | Rooms, `/ws/host`, `/ws/player`, join + `room_full` / `room_not_found`; phone join screen + joystick sending `input` at ~20 Hz; `host/net.ts` with players map and latest input |
| B | `Agent` blob moving from `net.ts` input **and** from keyboard (WASD / arrows); arena bounds; agent–agent push |
| C | Lobby shows QR code (`/play.html?room=CODE` on `location.host`) and the list of joined agents with colors |

Done when:
- [ ] Booth screen opened via LAN IP shows a QR code
- [ ] 2 real phones scan, join with names and see their color
- [ ] Each phone moves its own agent smoothly
- [ ] Keyboard fallback moves 2 agents with no phones connected

---

## CP2 – Core loop (T+7h)

Goal: the game is actually a game: collect, commit, get hit.

| Role | Deliverable |
| --- | --- |
| A | `player_state` (context counter on the phone), `player_event` forwarding, vibration; `game_state` phase on the phone (status line) |
| B | Tokens, context growth/slowdown, commit zone draining into progress; bugs (wander/chase) + hallucination with dropped tokens; all events emitted on the bus |
| C | HUD: progress bar, timer; speech bubbles + `banter.ts` hooked to at least 5 triggers |

Done when:
- [ ] Agent grows and slows down while collecting, shrinks while committing
- [ ] Progress bar fills from commits
- [ ] Bug hit drops tokens, phone vibrates, banter bubble appears
- [ ] Phone shows "Context 23/40"

---

## CP3 – Full round playable (T+11h)

Goal: the full booth flow works without anyone touching the laptop. **This is the minimum demo** (all "Must" items in section 2.14).

| Role | Deliverable |
| --- | --- |
| A | Phone DASH in the lobby starts the round; phone result status ("You are: MVP Agent"); reconnect / leave handling |
| B | Round state machine LOBBY → KICKOFF → SPRINT (75 s) → RESULT; `roundEnd` with stats; refactor dash + squashing |
| C | ResultScene with outcome + awards (`awards.ts`), auto return to lobby after 15 s; auto-start countdown in lobby |

Done when:
- [ ] Two full rounds in a row with phones, no reload needed
- [ ] Two full rounds in a row with keyboard only (SPACE to start)
- [ ] Phones show the correct phase and award
- [ ] A player leaving mid-round does not break the game

---

## CP4 – Should + Nice features (T+15h)

Goal: the game is fun and polished, not just working.

| Role | Deliverable |
| --- | --- |
| A | Production build served by Ktor from one address; 4-phone test; phone hotspot backup tested |
| B | Code review event (zone moves), deadline crunch (double commits), tuning numbers in `config.ts` after playtests |
| C | Feature crates, milestone banners + confetti, power-ups, crunch effects, sounds, booth leaderboard |

Done when:
- [ ] 4 people play a full round on 4 phones against `./gradlew :server:run` only (no Vite dev server)
- [ ] At least one playtest with someone outside the team; notes on what was confusing

---

## CP5 – Feature freeze (demo − 1h)

Goal: a stable demo. **After this, only bug fixes and polish. No new features.**

Done when:
- [ ] `main` builds cleanly and is tagged (`git tag demo`)
- [ ] Demo machine: production build runs, LAN IP known, QR code works from a fresh phone
- [ ] Backup plan tested: phone hotspot + keyboard fallback
- [ ] `demo/` contains Air session screenshots; demo script agreed (who talks, who plays)

---

## CP6 – Demo rehearsal (demo − 30 min)

- [ ] One full run-through of the presentation, including how Air was used
- [ ] One live round on the real screen with real phones
- [ ] Laptop charged, screen sleep disabled, notifications off
