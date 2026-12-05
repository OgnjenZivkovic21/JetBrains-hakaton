import nipplejs from 'nipplejs';
import { parseMessage, type InputState, type Phase, type ServerToPhone } from '../shared/protocol';
import { sendJson, socketUrl } from '../shared/socket';

const SEND_INTERVAL_MS = 50; // ~20 Hz
const NAME_KEY = 'agent-arena-name';

const AGENT_NAMES = ['Copilot-ish', 'NullPointer', 'Refactorio', 'BugHunter', 'Kotlinator', 'Linty', 'StackTrace'];

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

const joinScreen = $<HTMLElement>('join');
const padScreen = $<HTMLElement>('pad');
const nameInput = $<HTMLInputElement>('name');
const joinButton = $<HTMLButtonElement>('join-btn');
const joinError = $<HTMLElement>('join-error');
const playerLabel = $<HTMLElement>('player-label');
const statusText = $<HTMLElement>('status');
const actionButton = $<HTMLButtonElement>('action');
const retryButton = $<HTMLButtonElement>('retry');

const room = new URLSearchParams(location.search).get('room')?.trim().toUpperCase() ?? '';

let socket: WebSocket | null = null;
let sendTimer: number | undefined;
let joined = false;
const input: InputState = { dx: 0, dy: 0, action: false };

// ---- Join screen ----

nameInput.value = localStorage.getItem(NAME_KEY) ?? AGENT_NAMES[Math.floor(Math.random() * AGENT_NAMES.length)];
if (!room) {
  joinError.textContent = 'No room code. Scan the QR code on the booth screen.';
  joinButton.disabled = true;
}

joinButton.addEventListener('click', join);
nameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') join();
});
retryButton.addEventListener('click', join);

function join(): void {
  const name = nameInput.value.trim().slice(0, 16) || 'Agent';
  localStorage.setItem(NAME_KEY, name);
  joinError.textContent = '';
  connect(name);
}

// ---- Network ----

function connect(name: string): void {
  socket?.close();
  joined = false;
  const ws = new WebSocket(socketUrl('/ws/player'));
  socket = ws;
  setStatus('Connecting…');

  ws.addEventListener('open', () => sendJson(ws, { type: 'join', room, name }));
  ws.addEventListener('message', (event) => {
    const msg = parseMessage<ServerToPhone>(event.data);
    if (msg) handle(msg, name);
  });
  ws.addEventListener('close', () => {
    if (socket !== ws) return;
    stopSending();
    if (joined) {
      setStatus('Disconnected');
      retryButton.classList.remove('hidden');
    } else if (!joinError.textContent) {
      showJoin('Could not connect. Are you on the booth Wi-Fi?');
    }
    joined = false;
  });
}

function handle(msg: ServerToPhone, name: string): void {
  switch (msg.type) {
    case 'joined':
      joined = true;
      padScreen.style.setProperty('--color', msg.color);
      playerLabel.textContent = `${name} · P${msg.player}`;
      retryButton.classList.add('hidden');
      joinScreen.classList.add('hidden');
      padScreen.classList.remove('hidden');
      startSending();
      break;
    case 'room_full':
      showJoin('Room is full (4 agents max). Next round!');
      break;
    case 'room_not_found':
      showJoin('Room not found. Scan the QR code again.');
      break;
    case 'game_state':
      showPhase(msg.phase, msg.score);
      break;
  }
}

function showPhase(phase: Phase, score?: number): void {
  switch (phase) {
    case 'lobby':
      setStatus('In lobby. Hold BOOST to start!');
      break;
    case 'playing':
      setStatus('Go! Collect tokens!');
      navigator.vibrate?.(100);
      break;
    case 'result':
      setStatus(`Round over · ${score ?? 0} tokens`);
      navigator.vibrate?.([80, 60, 80]);
      break;
  }
}

function showJoin(error: string): void {
  stopSending();
  joined = false;
  const ws = socket;
  socket = null;
  ws?.close();
  joinError.textContent = error;
  padScreen.classList.add('hidden');
  joinScreen.classList.remove('hidden');
}

function setStatus(text: string): void {
  statusText.textContent = text;
}

function startSending(): void {
  stopSending();
  sendTimer = window.setInterval(() => sendJson(socket, { type: 'input', ...input }), SEND_INTERVAL_MS);
}

function stopSending(): void {
  if (sendTimer !== undefined) window.clearInterval(sendTimer);
  sendTimer = undefined;
}

// ---- Controls ----

const stick = nipplejs.create({
  zone: $<HTMLElement>('stick-zone'),
  mode: 'static',
  position: { left: '50%', top: '50%' },
  size: 160,
  color: 'white',
  restOpacity: 0.6,
});

stick.on('move', (evt) => {
  const { vector, force } = evt.data;
  const strength = Math.min(1, force);
  const len = Math.hypot(vector.x, vector.y) || 1;
  // nipplejs uses +y = up; the protocol uses screen coordinates (+y = down).
  input.dx = (vector.x / len) * strength;
  input.dy = (-vector.y / len) * strength;
});
stick.on('end', () => {
  input.dx = 0;
  input.dy = 0;
});

function setAction(pressed: boolean): void {
  input.action = pressed;
  actionButton.classList.toggle('pressed', pressed);
}
actionButton.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  setAction(true);
});
for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
  actionButton.addEventListener(type, () => setAction(false));
}

// Keep the page from scrolling or zooming while playing.
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
