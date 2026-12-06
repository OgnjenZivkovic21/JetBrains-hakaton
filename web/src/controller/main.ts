/*
 * Phone controller (Role A), ported from the `relja` branch.
 *
 * Join screen -> controller screen with a dynamic joystick (left half) and a DASH button (right half)
 * with a "cheese wheel" cooldown, phase status line and vibration on game events.
 * Room code comes from `?room=` or is typed in; after an unexpected disconnect the phone rejoins
 * the same room automatically for a while.
 * Adapted to this codebase: shared/protocol.ts types, shared/socket.ts helpers, nipplejs 1.x API,
 * and numbers from host/game/config.ts.
 */
import nipplejs from 'nipplejs';
import { COLORS, DASH, SINGULARITY } from '../host/game/config';
import type { Phase, PhoneToServer, ServerToPhone } from '../shared/protocol';
import { parseMessage, wsUrl } from '../shared/socket';

const DASH_COOLDOWN_MS = DASH.cooldown * 1000;
const INPUT_INTERVAL_MS = 50; // ~20 Hz
const ACTION_PULSE_MS = 80; // how long `action` stays true for a tap
const DASH_READY_PATTERN = [30, 40, 30]; // gentle "dash is back" confirmation
const DASH_PATTERN = [100, 30, 100]; // strong buzz on dash
const LOBBY_STATUS = 'Press READY when you are set. The round starts when everyone is ready.';
const NAME_STORAGE_KEY = 'context-rush.name';
const ROOM_CODE_LENGTH = 4;
/** Close reason the server uses when the booth screen goes away (Sockets.kt). */
const HOST_LEFT_REASON = 'Host left';
/** After an unexpected disconnect, keep trying to rejoin the same room for this long. */
const RECONNECT_WINDOW_MS = 20_000;
const RECONNECT_DELAY_MS = 1500;

const MESSAGES = {
  roomNotFound: 'Room not found, scan the QR code again',
  roomFull: 'Room is full (6/6)',
  hostLeft: 'The booth screen disconnected. Scan the new QR code.',
  unreachable: "Can't reach the game. Are you on the booth Wi-Fi?",
  lost: 'Connection lost. Tap JOIN to reconnect.',
  reconnecting: 'Connection lost — reconnecting…',
  missingRoom: 'Enter the 4-letter room code from the screen',
  missingName: 'Enter a name',
  kicked: 'You were removed by the booth staff.',
} as const;

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id} in play.html`);
  return el as T;
}

const joinScreen = byId('join-screen');
const controllerScreen = byId('controller-screen');
const roomCodeEl = byId('room-code');
const roomLine = byId('room-line');
const roomInput = byId<HTMLInputElement>('room-input');
const nameInput = byId<HTMLInputElement>('name-input');
const joinBtn = byId<HTMLButtonElement>('join-btn');
const joinError = byId('join-error');
const playerLabel = byId('player-label');
const switchBtn = byId('switch-btn');
/** Set while a switch_team request is pending (the next "joined" is the new slot). */
let switching = false;
/** One-off lobby status after a team switch (game_state follows the new "joined"). */
let lobbyNote: string | null = null;
const dashBtn = byId<HTMLButtonElement>('dash-btn');
const dashLabel = byId('dash-label');
const dashCooldown = byId('dash-cooldown');
const statusLine = byId('status-line');
const secretHint = byId('secret-hint');
const joystickZone = byId('joystick-zone');
const joyGhost = byId('joy-ghost');

let socket: WebSocket | null = null;
let color: string = COLORS.slots[0];
let phase: Phase = 'lobby';
/** Pressed READY in this lobby (reset whenever the lobby starts again). */
let iAmReady = false;
let cooldownEnd = 0; // performance.now() timestamp; 0 = ready
let actionPressed = false;
let joyX = 0;
let joyY = 0;
let score = 0;
let award: string | undefined;
let joystick: ReturnType<typeof nipplejs.create> | null = null;
let audioContext: AudioContext | null = null;
/** Room and name of the current session; kept while reconnecting. */
let session: { room: string; name: string } | null = null;
let reconnectUntil = 0;
let reconnectTimer: number | undefined;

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
    // private mode: just don't remember the name
  }
}

function setAgentColor(c: string): void {
  color = c;
  document.documentElement.style.setProperty('--agent-color', c);
}

function show(el: HTMLElement, visible: boolean): void {
  el.classList.toggle('hidden', !visible);
}

function vibrate(pattern: number | number[]): boolean {
  if (!('vibrate' in navigator)) return false;
  try {
    return navigator.vibrate(pattern);
  } catch {
    return false;
  }
}

// Unlock the AudioContext during a user gesture (autoplay policies require this).
function unlockAudio(): void {
  try {
    const ctx = (audioContext ??= new AudioContext());
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    // audio unavailable; vibration is the primary feedback
  }
}

// Soft, short "ready" blip for phones without vibration (kept quiet on purpose).
function playDashReadySound(): void {
  try {
    const ctx = (audioContext ??= new AudioContext());
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  } catch {
    // ignore: neither vibration nor audio is available
  }
}

function dashReadyFeedback(): void {
  if (!vibrate(DASH_READY_PATTERN)) playDashReadySound();
}

function updateStatus(text: string): void {
  statusLine.textContent = text;
}


function updateDashLabel(): void {
  dashLabel.textContent = phase === 'lobby' ? (iAmReady ? '✓ READY' : 'READY') : 'DASH';
  dashBtn.classList.toggle('is-ready', phase === 'lobby' && iAmReady);
}

function setReadyVisual(ready: boolean): void {
  dashBtn.classList.toggle('ready', phase === 'playing' && ready);
}

function startCooldown(): void {
  cooldownEnd = performance.now() + DASH_COOLDOWN_MS;
  setReadyVisual(false);
}

function finishCooldown(): void {
  if (cooldownEnd === 0) return; // already ready; no feedback
  cooldownEnd = 0;
  setReadyVisual(true);
  dashReadyFeedback();
}

function tickCooldown(now: number): void {
  const active = phase === 'playing' && cooldownEnd > 0;
  if (!active) {
    dashCooldown.style.opacity = '0';
    return;
  }
  const remaining = Math.max(0, cooldownEnd - now);
  const bite = (1 - remaining / DASH_COOLDOWN_MS) * 360; // elapsed wedge angle
  dashCooldown.style.opacity = '1';
  dashCooldown.style.setProperty('--bite', `${bite}deg`);
  if (remaining === 0) finishCooldown();
}

function animationLoop(now: number): void {
  tickCooldown(now);
  requestAnimationFrame(animationLoop);
}

function send(message: PhoneToServer): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function sendInput(): void {
  send({ type: 'input', dx: joyX, dy: joyY, action: actionPressed });
}

function sendActionPulse(): void {
  actionPressed = true;
  sendInput();
  window.setTimeout(() => {
    actionPressed = false;
    sendInput();
  }, ACTION_PULSE_MS);
}

function handleMessage(msg: ServerToPhone): void {
  switch (msg.type) {
    case 'joined': {
      const name = session?.name ?? nameInput.value.trim();
      stopReconnect();
      setAgentColor(msg.color);
      // Singularity mode: the slot decides character and team.
      // The team (IDE project) is picked on the booth screen; the color bar shows the side.
      // The character (AI) is shuffled per lobby on the booth screen, so the phone shows just the name.
      playerLabel.textContent = name;
      saveName(name);
      show(joinScreen, false);
      show(controllerScreen, true);
      iAmReady = false;
      if (switching) {
        lobbyNote = 'Switched team! Press READY when you are set.';
        vibrate([40, 40, 40]);
      }
      updateStatus(lobbyNote ?? LOBBY_STATUS);
      switching = false;
      updateDashLabel();
      setupJoystick();
      break;
    }
    case 'team_full':
      switching = false;
      updateStatus('The other team is full.');
      vibrate([30, 40, 30]);
      break;
    case 'room_full':
      showJoin(MESSAGES.roomFull);
      break;
    case 'room_not_found':
      // While reconnecting, a missing room means the booth screen restarted with a new code.
      showJoin(reconnecting() ? MESSAGES.hostLeft : MESSAGES.roomNotFound);
      break;
    case 'kicked':
      showJoin(MESSAGES.kicked);
      break;
    case 'game_state':
      phase = msg.phase;
      if (typeof msg.score === 'number') score = msg.score;
      if (msg.award) award = msg.award;
      applyPhase();
      break;
    case 'player_state':
      // The token count is shown on the booth screen (no context limit in Singularity mode).
      if (msg.dashReady) finishCooldown();
      else if (cooldownEnd === 0) startCooldown();
      break;
    case 'player_event':
      if (msg.event === 'hit') vibrate(200);
      else if (msg.event === 'commit') vibrate(50);
      else if (msg.event === 'full') vibrate([50, 50, 50]);
      else if (msg.event === 'squash') vibrate([40, 40]);
      else if (msg.event === 'stun') shakeJoystick(SINGULARITY.fields.stun * 1000);
      break;
  }
}

/** Hallucinating: the joystick area shakes and the phone buzzes in pulses while the stun lasts. */
let shakeTimer = 0;
function shakeJoystick(ms: number): void {
  joystickZone.classList.add('stunned');
  window.clearTimeout(shakeTimer);
  shakeTimer = window.setTimeout(() => joystickZone.classList.remove('stunned'), ms);
  const pattern: number[] = [];
  for (let t = 0; t < ms; t += 120) pattern.push(80, 40);
  vibrate(pattern);
}

function applyPhase(): void {
  switchBtn.classList.toggle('hidden', phase !== 'lobby');
  updateDashLabel();
  cooldownEnd = 0;
  setReadyVisual(true);
  if (phase === 'lobby') {
    iAmReady = false;
    updateDashLabel();
    updateStatus(lobbyNote ?? LOBBY_STATUS);
    lobbyNote = null;
    dashBtn.classList.remove('disabled');
  } else if (phase === 'playing') {
    updateStatus('Go! Collect tokens and commit them!');
    dashBtn.classList.remove('disabled');
  } else {
    updateStatus(`Round over. You are: ${award ?? 'Team Player'} (${score} committed)`);
    dashBtn.classList.add('disabled');
  }
  // after a round: a nudge to come and ask about the secret ending at the booth
  secretHint.classList.toggle('hidden', phase !== 'result');
}

function setupJoystick(): void {
  if (joystick) return;
  const size = Math.max(
    96,
    Math.min(150, Math.floor(Math.min(joystickZone.clientWidth, joystickZone.clientHeight) * 0.5)),
  );
  joystick = nipplejs.create({
    zone: joystickZone,
    mode: 'dynamic', // the joystick appears where you press and hold
    color,
    size,
  });
  // A resting joystick stays visible in the zone's center and hides while the real one is in use.
  joystickZone.style.setProperty('--joy-size', `${size}px`);
  joystick.on('start', () => joyGhost.classList.add('hidden'));
  joystick.on('move', (event) => {
    joyX = Math.max(-1, Math.min(1, event.data.vector.x));
    // nipplejs y is up-positive; the protocol wants down-positive.
    joyY = Math.max(-1, Math.min(1, -event.data.vector.y));
  });
  joystick.on('end', () => {
    joyX = 0;
    joyY = 0;
    joyGhost.classList.remove('hidden');
  });
}

// ---------- connection ----------

function normalizeRoom(value: string): string {
  return value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, ROOM_CODE_LENGTH);
}

function reconnecting(): boolean {
  return reconnectUntil > Date.now();
}

function stopReconnect(): void {
  reconnectUntil = 0;
  window.clearTimeout(reconnectTimer);
}

/** Back to the join screen (rejected, host gone or reconnect gave up). */
function showJoin(error: string): void {
  stopReconnect();
  session = null;
  const ws = socket;
  socket = null;
  ws?.close();
  joyX = 0;
  joyY = 0;
  actionPressed = false;
  phase = 'lobby';
  show(controllerScreen, false);
  show(joinScreen, true);
  joinBtn.disabled = false;
  joinError.textContent = error;
}

function connect(room: string, name: string): void {
  window.clearTimeout(reconnectTimer);
  let opened = false;
  const ws = new WebSocket(wsUrl('/ws/player'));
  socket = ws;
  ws.onopen = () => {
    opened = true;
    send({ type: 'join', room, name });
  };
  ws.onmessage = (ev) => {
    if (socket !== ws) return;
    const msg = parseMessage<ServerToPhone>(ev.data);
    if (msg) handleMessage(msg);
  };
  ws.onclose = (ev) => {
    if (socket !== ws) return; // replaced or closed on purpose
    socket = null;
    joyX = 0;
    joyY = 0;
    actionPressed = false;
    if (ev.reason === HOST_LEFT_REASON) {
      showJoin(MESSAGES.hostLeft);
      return;
    }
    const wasPlaying = !controllerScreen.classList.contains('hidden');
    if (session && (wasPlaying || reconnecting())) {
      if (reconnectUntil === 0) reconnectUntil = Date.now() + RECONNECT_WINDOW_MS;
      if (reconnecting()) {
        updateStatus(MESSAGES.reconnecting);
        const { room: r, name: n } = session;
        reconnectTimer = window.setTimeout(() => connect(r, n), RECONNECT_DELAY_MS);
        return;
      }
      showJoin(MESSAGES.lost);
      return;
    }
    showJoin(opened ? MESSAGES.lost : MESSAGES.unreachable);
  };
}

/**
 * iOS Safari ignores user-scalable=no: block double-tap and pinch zoom ourselves, and if the page
 * still ends up zoomed in (e.g. after typing the name), snap it back to 1x.
 */
function preventZoom(): void {
  // inputs and buttons have touch-action: manipulation (no double-tap zoom) and need their clicks
  const isInput = (t: EventTarget | null): boolean =>
    t instanceof HTMLInputElement || (t instanceof Element && t.closest('button') !== null);
  let lastTouchEnd = 0;
  document.addEventListener(
    'touchend',
    (e) => {
      const now = Date.now();
      if (now - lastTouchEnd < 350 && !isInput(e.target)) e.preventDefault();
      lastTouchEnd = now;
    },
    { passive: false },
  );
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1) e.preventDefault();
    },
    { passive: false },
  );
  for (const g of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(g, (e) => e.preventDefault(), { passive: false });
  }
  // Already zoomed: rewriting the viewport tag makes iOS reset the scale.
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  const reset = (): void => {
    if (!meta || !window.visualViewport || window.visualViewport.scale <= 1.01) return;
    const content = meta.content;
    meta.content = content + ', minimum-scale=1';
    window.setTimeout(() => (meta.content = content), 50);
  };
  window.visualViewport?.addEventListener('resize', reset);
  document.addEventListener('focusout', () => window.setTimeout(reset, 100));
}

function init(): void {
  preventZoom();
  const urlRoom = normalizeRoom(new URLSearchParams(location.search).get('room') ?? '');
  roomCodeEl.textContent = urlRoom || '—';
  // No code in the link (typed URL): let the player type it.
  show(roomLine, urlRoom !== '');
  show(roomInput, urlRoom === '');
  nameInput.value = loadName();

  roomInput.addEventListener('input', () => {
    roomInput.value = normalizeRoom(roomInput.value);
    joinError.textContent = '';
  });

  joinBtn.addEventListener('click', () => {
    const room = urlRoom || normalizeRoom(roomInput.value);
    const name = nameInput.value.trim();
    if (room.length !== ROOM_CODE_LENGTH) {
      joinError.textContent = MESSAGES.missingRoom;
      return;
    }
    if (!name) {
      joinError.textContent = MESSAGES.missingName;
      return;
    }
    unlockAudio();
    joinBtn.disabled = true;
    joinError.textContent = '';
    stopReconnect();
    session = { room, name };
    connect(room, name);
  });

  roomInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') nameInput.focus();
  });

  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinBtn.click();
  });

  switchBtn.addEventListener('click', () => {
    if (phase !== 'lobby' || switching) return;
    switching = true;
    send({ type: 'switch_team' });
  });

  dashBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    unlockAudio();
    if (phase === 'lobby') {
      sendActionPulse(); // host reads this as "toggle ready"
      iAmReady = !iAmReady;
      updateDashLabel();
      updateStatus(iAmReady ? 'Ready! Waiting for the other agents… (tap again to unready)' : LOBBY_STATUS);
      vibrate(iAmReady ? 50 : [30, 40, 30]);
      return;
    }
    if (phase !== 'playing' || cooldownEnd > 0) return;
    sendActionPulse();
    startCooldown();
    vibrate(DASH_PATTERN); // strong feedback on dash
  });

  const endAction = (): void => {
    if (actionPressed) {
      actionPressed = false;
      sendInput();
    }
  };
  dashBtn.addEventListener('pointerup', endAction);
  dashBtn.addEventListener('pointercancel', endAction);

  window.setInterval(sendInput, INPUT_INTERVAL_MS);
  requestAnimationFrame(animationLoop);
}

init();
