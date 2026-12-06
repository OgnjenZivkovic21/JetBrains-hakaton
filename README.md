# Context Rush

A 75-second co-op party game for the JetBrains booth. 1–4 players are AI coding agents: they collect tokens,
commit them to the repo, dodge bugs and ship features together before the deadline.
The booth screen shows a QR code; visitors scan it and their phone becomes a joystick + DASH button.

Built in IntelliJ IDEA with the **Air** plugin. Game design and architecture: see [`CLAUDE.md`](CLAUDE.md).

## Team

| Role | Owns | Name |
| --- | --- | --- |
| A – Server, network, phone controller | `server/`, `web/src/shared/`, `web/src/host/net.ts`, `web/play.html`, `web/src/controller/` | _TBD_ |
| B – Core gameplay | `web/src/host/main.ts`, `web/src/host/game/`, `GameScene.ts` | _TBD_ |
| C – Content, UI and fun | Lobby / Result scenes, `web/src/host/ui/`, banter, awards, features, power-ups | _TBD_ |

## Requirements

- JDK 21 or newer (the Gradle wrapper downloads everything else for the server)
- Node.js 20+ and npm (on the team laptop: `source ~/.nvm/nvm.sh` first)
- Phones and laptop on the **same Wi-Fi** (or a phone hotspot, see below)

## Run for development

Two terminals:

```bash
./gradlew :server:run                 # Ktor relay on 0.0.0.0:8080
cd web && npm install && npm run dev  # Vite on 0.0.0.0:5173, proxies /ws to :8080
```

Open `http://<LAN-IP>:5173/host.html` on the booth screen. Not `localhost`: the QR code uses the address
in the browser bar, and phones can't reach your `localhost`. Find the IP with `hostname -I` (Linux),
`ipconfig getifaddr en0` (macOS) or `ipconfig` (Windows).

No phones? The game works without the server: press **SPACE** in the lobby to start a keyboard round.
Player 1 uses **WASD + Left Shift** (dash), player 2 uses **arrow keys + Enter**.

Note: in dev mode Vite reloads open phone pages when `web/src/host/game/config.ts` changes,
so phones go back to the join screen. That doesn't happen in the production build.

## Run for the demo (one address, no Vite)

```bash
cd web && npm run build && cd ..      # type-check + build into server/src/main/resources/static
./gradlew :server:run
```

The server prints the address to open, for example:

```
Booth screen: open http://192.168.15.211:8080/  (not localhost, the QR code uses this address)
```

Open it on the booth screen, press F11 for full screen, and you're live. Phones load `/play.html` from the same server.
If the server logs `No web build found`, you skipped `npm run build`.

## Phones can't connect? Checklist

1. **Same network.** The phone must be on the same Wi-Fi as the laptop. Guest or event Wi-Fi often blocks
   devices from talking to each other ("client isolation"): if so, switch to the hotspot backup.
2. **Right address.** The booth screen must be opened via the LAN IP the server printed, not `localhost`.
3. **Firewall.** Port 8080 (and 5173 in dev) must be open for incoming connections.
   - Fedora: `firewall-cmd --list-ports` (the default `FedoraWorkstation` zone already allows 1025–65535).
     Otherwise: `sudo firewall-cmd --add-port=8080/tcp`.
   - macOS: allow incoming connections for Java when asked. Windows: allow Java on private networks.
4. **Test from a phone browser:** open `http://<LAN-IP>:8080/play.html`. If that page doesn't load, it's the network, not the game.

## Hotspot backup

If the venue Wi-Fi is blocked or overloaded:

1. Turn on a personal hotspot on one phone. Connect the laptop **and** all player phones to it.
2. Restart the server (`./gradlew :server:run`) so it prints the new address, or check `hostname -I`.
3. Reload the booth screen on the **new** address: the QR code now points to it. Players scan again.

If nothing works, play the keyboard round (SPACE in the lobby, two players on the laptop keyboard).

## Tests

```bash
./gradlew :server:build      # compiles the server and runs the WebSocket tests (rooms, join, relay, phases)
cd web && npm run build      # strict TypeScript check + production build
```

## How it fits together

```
[Booth screen: Phaser game]  <--WebSocket /ws/host-->  [Ktor relay]  <--WebSocket /ws/player-->  [Phones]
```

- The booth screen runs **all** game logic. The server only creates rooms (4-letter codes), assigns slots 1–4
  and forwards messages (see `CLAUDE.md` section 6). Phones send joystick input about 20 times per second.
- The phone shows the phase, the context counter (`Context 23/40`), the DASH cooldown and vibrates on hits and commits.
- If a phone loses its connection it rejoins the same room on its own for up to 20 s and gets its agent back.
  If the booth screen reloads, it gets a new room: players scan the new QR code.

## Demo day checklist

- [ ] `main` builds cleanly: `cd web && npm run build` and `./gradlew :server:build`
- [ ] Production build runs on the demo laptop; LAN IP written down; QR code tested from a fresh phone
- [ ] Laptop: charger in, screen sleep and notifications off, browser in full screen (F11)
- [ ] Backup tested: phone hotspot (see above) and keyboard round (SPACE)
- [ ] `demo/` has the Air session screenshots for the presentation

## Admin panel (staff phone)

Open `http://<server>/admin.html` on a staff phone and log in with the admin PIN. Set it with the
`ADMIN_PIN` env variable (e.g. `ADMIN_PIN=482913 ./gradlew :server:run`); without it the server prints a
random PIN at startup (`Admin panel: ... PIN ...` in the log). Leave the room code empty when only one
booth screen is open. The panel starts / stops rounds, changes the round length, bots, hallucinations,
secret ending and volumes, resets today's scoreboard and can remove a player. Settings are kept on the
booth screen (localStorage).

## Playing across networks (players not on the booth Wi-Fi)

Phones only need to reach the Ktor server over HTTPS; the game itself runs on the booth screen.

1. Give the server a public HTTPS address, either:
   - **Tunnel from the laptop** (no account): `cloudflared tunnel --url http://localhost:8080`
     prints `https://<random>.trycloudflare.com`.
   - **Cloud host**: build the container from the `Dockerfile` (`podman build -t air-arena .`) and deploy it
     on Fly.io / Render / Railway / a VPS. The server reads the `PORT` env variable.
2. Start the server with `PUBLIC_URL` set to that address, e.g.
   `PUBLIC_URL=https://abc.trycloudflare.com ./gradlew :server:run`.
3. Open the booth screen on `http://localhost:8080/` (lowest latency) or on the public address.
   The QR code links phones to `PUBLIC_URL`, so they can join from any network (mobile data included).

Without `PUBLIC_URL` nothing changes: the QR code uses the address the booth page was opened with (same Wi-Fi).
