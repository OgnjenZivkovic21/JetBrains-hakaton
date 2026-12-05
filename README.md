# Agent Arena

A short multiplayer browser game for the JetBrains booth. Up to 4 visitors scan a QR code, their phones
become joysticks, and they play AI agents collecting tokens together in a 75-second round.

See [CLAUDE.md](CLAUDE.md) for architecture, protocol and conventions.

## Run

Requirements: JDK 21+, Node 20+.

```bash
# 1. Server (port 8080)
./gradlew :server:run

# 2. Frontend dev server (port 5173, proxies /ws to :8080)
cd web
npm install
npm run dev
```

Open `http://<LAN-IP>:5173/host.html` on the booth screen (not `localhost`, the QR code uses the page's host).
Phones must be on the same Wi-Fi.

Without the dev server: `cd web && npm run build`, then `./gradlew :server:run` serves everything at
`http://<LAN-IP>:8080/`.

## Controls

- **Phones**: joystick to move, BOOST for a short speed burst. Holding BOOST in the lobby starts the round.
- **Keyboard fallback** (no phones joined): P1 = WASD + Shift, P2 = arrows + Enter. Space starts the round.

## Team roles

1. **Server & infra**: `server/`, protocol mirror, LAN/deploy setup.
2. **Game (booth screen)**: `web/src/host/scenes/`, game logic.
3. **Controller, UI & banter**: `web/src/controller/`, `LobbyScene`, `banter.ts`, visual theme.
