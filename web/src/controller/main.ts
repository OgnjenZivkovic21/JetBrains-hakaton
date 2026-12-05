/*
 * Phone controller (Role A, CLAUDE.md 2.12).
 * Join screen -> controller screen with a static joystick (left) and a DASH button (right).
 * Sends `input` to the server about 20 times per second while joined.
 */
import nipplejs from 'nipplejs';
import type { PhoneToServer, PlayerId, ServerToPhone } from '../shared/protocol';
import { parseMessage, wsUrl } from '../shared/socket';

const INPUT_INTERVAL_MS = 50; // ~20 Hz
const NAME_MAX = 12;
const NAME_STORAGE_KEY = 'context-rush.name';
/** Close reason the server uses when the booth screen goes away (Sockets.kt). */
const HOST_LEFT_REASON = 'Host left';

const MESSAGES = {
  roomNotFound: 'Room not found, scan the QR code again',
  roomFull: 'Room is full (4/4)',
  hostLeft: 'The booth screen disconnected. Scan the new QR code.',
  unreachable: "Can't reach the game. Are you on the booth Wi-Fi?",
  lost: 'Connection lost. Tap JOIN to reconnect.',
  missingRoom: 'Enter the 4-letter room code from the screen',
  missingName: 'Enter your name',
} as const;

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
  stick: el('stick'),
  dash: el<HTMLButtonElement>('dash'),
  status: el('status'),
};

// ---------- state ----------

interface Session {
  socket: WebSocket;
  player: PlayerId | null;
  color: string;
}

let session: Session | null = null;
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
  destroyJoystick();
  resetInput();
  ui.pad.classList.add('hidden');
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
  ui.status.textContent = 'Connected! Waiting for the round… (press DASH to start)';

  ui.join.classList.add('hidden');
  ui.pad.classList.remove('hidden');
  (document.activeElement as HTMLElement | null)?.blur();
  createJoystick();
  void keepScreenOn();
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
  session?.socket.close();
  ui.joinBtn.disabled = true;
  showError('');

  const socket = new WebSocket(wsUrl('/ws/player'));
  const current: Session = { socket, player: null, color: '' };
  session = current;

  socket.onopen = () => send({ type: 'join', room, name });
  socket.onmessage = (event) => {
    const message = parseMessage<ServerToPhone>(event.data);
    if (message && session === current) handleMessage(current, message, name);
  };
  socket.onclose = (event) => {
    if (session !== current) return;
    session = null;
    if (current.player == null) {
      // Rejections already showed their own message.
      if (!ui.error.textContent) showJoin(MESSAGES.unreachable);
      else ui.joinBtn.disabled = false;
    } else {
      showJoin(event.reason === HOST_LEFT_REASON ? MESSAGES.hostLeft : MESSAGES.lost);
    }
  };
}

function handleMessage(current: Session, message: ServerToPhone, name: string): void {
  switch (message.type) {
    case 'joined':
      current.player = message.player;
      current.color = message.color;
      showPad(message.player, message.color, name);
      break;
    case 'room_not_found':
      showError(MESSAGES.roomNotFound);
      current.socket.close();
      break;
    case 'room_full':
      showError(MESSAGES.roomFull);
      current.socket.close();
      break;
    default:
      // game_state, player_state, player_event: handled from CP2 on.
      break;
  }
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
  if (document.visibilityState === 'visible' && session?.player != null) void keepScreenOn();
  else resetInput();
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
  join(room, name);
});

showJoin();
if (!ui.roomInput.value) ui.roomInput.focus();
