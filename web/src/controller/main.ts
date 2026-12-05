/*
 * Phone controller (Role A, CLAUDE.md 2.12).
 * Join screen -> controller screen with a static joystick (left) and a DASH button (right).
 * Sends `input` about 20 times per second while joined and shows what the host tells it:
 * phase status line, context counter, dash cooldown, vibration on game events.
 */
import nipplejs from 'nipplejs';
import { AGENT, DASH } from '../host/game/config';
import type { Phase, PhoneToServer, PlayerEventKind, PlayerId, ServerToPhone } from '../shared/protocol';
import { parseMessage, wsUrl } from '../shared/socket';

const INPUT_INTERVAL_MS = 50; // ~20 Hz
const NAME_MAX = 12;
const NAME_STORAGE_KEY = 'context-rush.name';
/** Close reason the server uses when the booth screen goes away (Sockets.kt). */
const HOST_LEFT_REASON = 'Host left';
/** After an unexpected disconnect, keep trying to rejoin the same room for this long. */
const RECONNECT_WINDOW_MS = 20_000;
const RECONNECT_DELAY_MS = 1500;

const MESSAGES = {
  roomNotFound: 'Room not found, scan the QR code again',
  roomFull: 'Room is full (4/4)',
  hostLeft: 'The booth screen disconnected. Scan the new QR code.',
  unreachable: "Can't reach the game. Are you on the booth Wi-Fi?",
  lost: 'Connection lost. Tap JOIN to reconnect.',
  missingRoom: 'Enter the 4-letter room code from the screen',
  missingName: 'Enter your name',
} as const;

const STATUS: Record<Phase, string> = {
  lobby: 'Waiting for the round… (press DASH to start)',
  playing: 'Go! Collect tokens and commit them!',
  result: 'Round over! Check the big screen.',
};

/** navigator.vibrate patterns per game event (CLAUDE.md 2.12). */
const VIBRATION: Record<PlayerEventKind, number | number[]> = {
  hit: 200,
  commit: 50,
  full: [50, 50, 50],
  squash: [30, 30, 80],
};

// ---------- DOM ----------

function el<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id} missing in play.html`);
  return element as T;
}

const ui = {
  join: el('join'),
  form: el<HTMLFormElement>('join-form'),
  roomInput: el<HTMLInputElement>('room-input'),
  nameInput: el<HTMLInputElement>('name-input'),
  joinBtn: el<HTMLButtonElement>('join-btn'),
  error: el('error'),
  pad: el('pad'),
  who: el('who'),
  context: el('context'),
  contextText: el('context-text'),
  contextFill: el('context-fill'),
  stick: el('stick'),
  dash: el<HTMLButtonElement>('dash'),
  status: el('status'),
  flash: el('flash'),
};

ui.dash.style.setProperty('--cooldown', `${DASH.cooldown}s`);

// ---------- state ----------

interface Session {
  socket: WebSocket;
  room: string;
  name: string;
  player: PlayerId | null;
  color: string;
  /** Set when the server rejected the join; the close handler then keeps that message. */
  rejected: boolean;
}

let session: Session | null = null;
/** Room and name of the last successful join; used to rejoin after a dropped connection. */
let lastJoin: { room: string; name: string } | null = null;
let reconnectUntil = 0;
let reconnectTimer: number | undefined;
let phase: Phase = 'lobby';
let dashReady = true;
const input = { dx: 0, dy: 0, action: false };

// ---------- storage (private mode can throw) ----------

function loadName(): string {
  try {
    return localStorage.getItem(NAME_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_STORAGE_KEY, name);
  } catch {
    // ignore
  }
}

// ---------- screens ----------

function showError(message: string): void {
  ui.error.textContent = message;
}

function showJoin(error = ''): void {
  stopReconnect();
  lastJoin = null;
  destroyJoystick();
  resetInput();
  ui.pad.classList.add('hidden');
  ui.pad.classList.remove('offline');
  ui.join.classList.remove('hidden');
  ui.joinBtn.disabled = false;
  showError(error);
}

/** Dark text on light slot colors (green, yellow), white on the others. */
function textColorFor(hex: string): string {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  if (Number.isNaN(value)) return '#ffffff';
  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#1e1f22' : '#ffffff';
}

function showPad(player: PlayerId, color: string, name: string): void {
  const root = document.documentElement.style;
  root.setProperty('--agent', color);
  root.setProperty('--agent-text', textColorFor(color));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);

  const num = ui.who.querySelector('.num');
  const label = ui.who.querySelector('.name');
  if (num) num.textContent = `#${player}`;
  if (label) label.textContent = name;

  ui.join.classList.add('hidden');
  ui.pad.classList.remove('hidden', 'offline');
  (document.activeElement as HTMLElement | null)?.blur();
  createJoystick();
  void keepScreenOn();
}

function setPhase(next: Phase, score?: number, award?: string): void {
  phase = next;
  ui.pad.dataset.phase = next;
  if (next === 'result' && award) {
    ui.status.textContent = `Round over. You are: ${award} (${score ?? 0} committed)`;
  } else {
    ui.status.textContent = STATUS[next];
  }
  if (next === 'playing') {
    setContext(0, AGENT.contextLimit);
    ui.context.classList.remove('hidden');
  } else {
    ui.context.classList.add('hidden');
  }
  setDashReady(true);
}

function setContext(carried: number, max: number): void {
  const safeMax = max > 0 ? max : AGENT.contextLimit;
  ui.contextText.textContent = `Context ${carried}/${safeMax}`;
  ui.contextFill.style.width = `${Math.min(100, (carried / safeMax) * 100)}%`;
  ui.context.classList.toggle('full', carried >= safeMax);
}

function setDashReady(ready: boolean): void {
  if (ready === dashReady) return;
  dashReady = ready;
  // Restart the refill animation on every new cooldown.
  ui.dash.classList.remove('cooling');
  if (!ready) {
    void ui.dash.offsetWidth;
    ui.dash.classList.add('cooling');
  }
}

function playerEvent(event: PlayerEventKind): void {
  try {
    navigator.vibrate?.(VIBRATION[event]);
  } catch {
    // some browsers throw without a user gesture; vibration is optional
  }
  if (event === 'full') return; // the counter blinks instead
  ui.flash.className = '';
  void ui.flash.offsetWidth;
  ui.flash.className = event;
}

// ---------- network ----------

function send(message: PhoneToServer): void {
  if (session?.socket.readyState === WebSocket.OPEN) session.socket.send(JSON.stringify(message));
}

function sendInput(): void {
  if (session?.player == null) return;
  send({ type: 'input', dx: round(input.dx), dy: round(input.dy), action: input.action });
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function join(room: string, name: string): void {
  if (session) {
    const old = session;
    session = null;
    old.socket.close();
  }
  window.clearTimeout(reconnectTimer);
  ui.joinBtn.disabled = true;
  if (!reconnecting()) showError('');

  const socket = new WebSocket(wsUrl('/ws/player'));
  const current: Session = { socket, room, name, player: null, color: '', rejected: false };
  session = current;

  socket.onopen = () => send({ type: 'join', room, name });
  socket.onmessage = (event) => {
    const message = parseMessage<ServerToPhone>(event.data);
    if (message && session === current) handleMessage(current, message);
  };
  socket.onclose = (event) => {
    if (session !== current) return;
    session = null;
    onClosed(current, event.reason);
  };
}

function onClosed(closed: Session, reason: string): void {
  if (reason === HOST_LEFT_REASON) {
    showJoin(MESSAGES.hostLeft);
  } else if (closed.player != null) {
    // Dropped while playing (Wi-Fi hiccup, phone locked): rejoin the same room quietly.
    startReconnect();
  } else if (reconnecting() && !closed.rejected) {
    scheduleReconnect();
  } else if (reconnecting()) {
    // Rejoin was rejected; handleMessage already chose the message.
    showJoin(ui.error.textContent ?? MESSAGES.lost);
  } else if (reconnectUntil > 0) {
    showJoin(MESSAGES.lost);
  } else if (!closed.rejected) {
    showJoin(MESSAGES.unreachable);
  } else {
    ui.joinBtn.disabled = false;
  }
}

function handleMessage(current: Session, message: ServerToPhone): void {
  switch (message.type) {
    case 'joined':
      current.player = message.player;
      current.color = message.color;
      lastJoin = { room: current.room, name: current.name };
      stopReconnect();
      showPad(message.player, message.color, current.name);
      break;
    case 'room_not_found':
      current.rejected = true;
      showError(reconnecting() ? MESSAGES.hostLeft : MESSAGES.roomNotFound);
      current.socket.close();
      break;
    case 'room_full':
      current.rejected = true;
      showError(MESSAGES.roomFull);
      current.socket.close();
      break;
    case 'game_state':
      setPhase(message.phase, message.score, message.award);
      break;
    case 'player_state':
      if (phase === 'playing') setContext(message.carried, message.max);
      setDashReady(message.dashReady);
      break;
    case 'player_event':
      playerEvent(message.event);
      break;
  }
}

// ---------- reconnect ----------

function reconnecting(): boolean {
  return reconnectUntil > Date.now();
}

function startReconnect(): void {
  if (!lastJoin) {
    showJoin(MESSAGES.lost);
    return;
  }
  resetInput();
  reconnectUntil = Date.now() + RECONNECT_WINDOW_MS;
  ui.pad.classList.add('offline');
  ui.status.textContent = 'Connection lost. Reconnecting…';
  join(lastJoin.room, lastJoin.name);
}

function scheduleReconnect(): void {
  window.clearTimeout(reconnectTimer);
  reconnectTimer = window.setTimeout(() => {
    if (lastJoin && reconnecting()) join(lastJoin.room, lastJoin.name);
    else showJoin(MESSAGES.lost);
  }, RECONNECT_DELAY_MS);
}

function stopReconnect(): void {
  reconnectUntil = 0;
  window.clearTimeout(reconnectTimer);
}

setInterval(sendInput, INPUT_INTERVAL_MS);

// ---------- joystick ----------

let joystick: ReturnType<typeof nipplejs.create> | null = null;

function resetInput(): void {
  input.dx = 0;
  input.dy = 0;
  input.action = false;
  ui.dash.classList.remove('pressed');
}

function createJoystick(): void {
  destroyJoystick();
  const rect = ui.stick.getBoundingClientRect();
  const size = Math.max(100, Math.min(180, Math.min(rect.width, rect.height) * 0.6));
  joystick = nipplejs.create({
    zone: ui.stick,
    mode: 'static',
    position: { left: '50%', top: '50%' },
    size,
    color: { front: session?.color || '#ffffff', back: 'rgba(255, 255, 255, 0.12)' },
    restOpacity: 0.8,
  });
  joystick.on('move', (event) => {
    const { x, y } = event.data.vector;
    // nipplejs vector is up-positive; the protocol uses screen coordinates (+y = down).
    input.dx = Math.max(-1, Math.min(1, x));
    input.dy = Math.max(-1, Math.min(1, -y));
  });
  joystick.on('end', () => {
    input.dx = 0;
    input.dy = 0;
    sendInput();
  });
}

function destroyJoystick(): void {
  joystick?.destroy();
  joystick = null;
  input.dx = 0;
  input.dy = 0;
}

let resizeTimer: number | undefined;
window.addEventListener('resize', () => {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    if (joystick) createJoystick();
  }, 150);
});

// ---------- DASH button ----------

function setAction(pressed: boolean): void {
  if (input.action === pressed) return;
  input.action = pressed;
  ui.dash.classList.toggle('pressed', pressed);
  sendInput(); // send edges immediately, don't wait for the next tick
}

ui.dash.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  ui.dash.setPointerCapture(event.pointerId);
  setAction(true);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
  ui.dash.addEventListener(type, () => setAction(false));
}
ui.dash.addEventListener('contextmenu', (event) => event.preventDefault());

// ---------- screen wake lock (best effort) ----------

let wakeLock: WakeLockSentinel | null = null;

async function keepScreenOn(): Promise<void> {
  if (wakeLock || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
    });
  } catch {
    // not allowed (e.g. low battery); the game still works
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') {
    resetInput();
    return;
  }
  if (session?.player != null) void keepScreenOn();
  // Timers are throttled while the phone is locked: retry right away when it comes back.
  else if (!session && lastJoin) startReconnect();
});

// No pinch zoom / double-tap zoom on iOS.
document.addEventListener('gesturestart', (event) => event.preventDefault());
document.addEventListener('dblclick', (event) => event.preventDefault());

// ---------- join form ----------

const params = new URLSearchParams(location.search);
ui.roomInput.value = (params.get('room') ?? '').trim().toUpperCase().slice(0, 4);
ui.nameInput.value = loadName().slice(0, NAME_MAX);

ui.roomInput.addEventListener('input', () => {
  ui.roomInput.value = ui.roomInput.value.toUpperCase().replace(/[^A-Z]/g, '');
});

ui.form.addEventListener('submit', (event) => {
  event.preventDefault();
  const room = ui.roomInput.value.trim().toUpperCase();
  const name = ui.nameInput.value.trim().slice(0, NAME_MAX);
  if (room.length !== 4) {
    showError(MESSAGES.missingRoom);
    ui.roomInput.focus();
    return;
  }
  if (!name) {
    showError(MESSAGES.missingName);
    ui.nameInput.focus();
    return;
  }
  saveName(name);
  stopReconnect();
  join(room, name);
});

showJoin();
if (!ui.roomInput.value) ui.roomInput.focus();
