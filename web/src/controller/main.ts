import nipplejs from 'nipplejs';
import type { JoystickManager } from 'nipplejs';
import { playerWsUrl } from '../shared/socket';
import {
  CONTEXT_LIMIT,
  SLOT_COLORS,
  type GameStateMessage,
  type Phase,
  type PhonePlayerEventMessage,
  type PhonePlayerStateMessage,
  encodeMessage,
  parseMessage,
} from '../shared/protocol';

// Cooldown duration must match host/game/config.ts DASH_COOLDOWN (2 s, section 2.6).
const DASH_COOLDOWN_MS = 2000;
const INPUT_INTERVAL_MS = 50; // ~20 Hz
const ACTION_PULSE_MS = 80; // how long `action` stays true for a tap
const DASH_READY_PATTERN = [30, 40, 30]; // gentle "dash is back" confirmation
const DASH_PATTERN = [100, 30, 100]; // strong buzz on dash

const joinScreen = document.getElementById('join-screen') as HTMLElement;
const controllerScreen = document.getElementById('controller-screen') as HTMLElement;
const roomCodeEl = document.getElementById('room-code') as HTMLElement;
const nameInput = document.getElementById('name-input') as HTMLInputElement;
const joinBtn = document.getElementById('join-btn') as HTMLButtonElement;
const joinError = document.getElementById('join-error') as HTMLElement;
const playerLabel = document.getElementById('player-label') as HTMLElement;
const contextLabel = document.getElementById('context-label') as HTMLElement;
const contextFill = document.getElementById('context-fill') as HTMLElement;
const dashBtn = document.getElementById('dash-btn') as HTMLButtonElement;
const dashLabel = document.getElementById('dash-label') as HTMLElement;
const dashCooldown = document.getElementById('dash-cooldown') as HTMLElement;
const statusLine = document.getElementById('status-line') as HTMLElement;
const joystickZone = document.getElementById('joystick-zone') as HTMLElement;

let socket: WebSocket | null = null;
let playerNumber = 0;
let color: string = SLOT_COLORS[0];
let phase: Phase = 'lobby';
let carried = 0;
let maxContext = CONTEXT_LIMIT;
let cooldownEnd = 0; // performance.now() timestamp; 0 = ready
let actionPressed = false;
let joyX = 0;
let joyY = 0;
let score = 0;
let award: string | undefined;
let joystick: JoystickManager | null = null;
let audioContext: AudioContext | null = null;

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
  if (!vibrate(DASH_READY_PATTERN)) {
    playDashReadySound();
  }
}

function updateStatus(text: string): void {
  statusLine.textContent = text;
}

function updateContext(): void {
  contextLabel.textContent = `Context ${carried}/${maxContext}`;
  const pct = maxContext > 0 ? Math.min(100, (carried / maxContext) * 100) : 0;
  contextFill.style.width = `${pct}%`;
}

function updateDashLabel(): void {
  dashLabel.textContent = phase === 'lobby' ? 'START' : 'DASH';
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
  if (remaining === 0) {
    finishCooldown();
  }
}

function animationLoop(now: number): void {
  tickCooldown(now);
  requestAnimationFrame(animationLoop);
}

function sendInput(): void {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(encodeMessage({ type: 'input', dx: joyX, dy: joyY, action: actionPressed }));
  }
}

function sendActionPulse(): void {
  actionPressed = true;
  sendInput();
  window.setTimeout(() => {
    actionPressed = false;
    sendInput();
  }, ACTION_PULSE_MS);
}

function handleMessage(raw: string): void {
  const msg = parseMessage(raw);
  if (!msg) return;
  switch (msg.type) {
    case 'joined':
      playerNumber = msg.player;
      setAgentColor(msg.color);
      playerLabel.textContent = `P${msg.player} · ${nameInput.value.trim()}`;
      localStorage.setItem('cr-name', nameInput.value.trim());
      show(joinScreen, false);
      show(controllerScreen, true);
      updateStatus('Waiting for the round… (press DASH to start)');
      updateContext();
      updateDashLabel();
      setupJoystick();
      break;
    case 'room_full':
      joinError.textContent = 'Room is full (4/4)';
      joinBtn.disabled = false;
      break;
    case 'room_not_found':
      joinError.textContent = 'Room not found, scan the QR code again';
      joinBtn.disabled = false;
      break;
    case 'game_state': {
      const g = msg as GameStateMessage;
      phase = g.phase;
      if (typeof g.score === 'number') score = g.score;
      if (g.award) award = g.award;
      applyPhase();
      break;
    }
    case 'player_state': {
      if ('player' in msg) break; // host form; phones receive the version without `player`
      const s = msg as PhonePlayerStateMessage;
      carried = s.carried;
      maxContext = s.max;
      if (s.dashReady) {
        finishCooldown();
      } else if (cooldownEnd === 0) {
        startCooldown();
      }
      updateContext();
      break;
    }
    case 'player_event': {
      if ('player' in msg) break;
      const event = (msg as PhonePlayerEventMessage).event;
      if (event === 'hit') vibrate(200);
      else if (event === 'commit') vibrate(50);
      else if (event === 'full') vibrate([50, 50, 50]);
      else if (event === 'squash') vibrate([40, 40]);
      break;
    }
  }
}

function applyPhase(): void {
  updateDashLabel();
  cooldownEnd = 0;
  setReadyVisual(true);
  if (phase === 'lobby') {
    updateStatus('Waiting for the round… (press DASH to start)');
    dashBtn.classList.remove('disabled');
  } else if (phase === 'playing') {
    updateStatus('Go! Collect tokens and commit them!');
    dashBtn.classList.remove('disabled');
  } else {
    updateStatus(`Round over. You are: ${award ?? 'Team Player'} (${score} committed)`);
    dashBtn.classList.add('disabled');
  }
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
  joystick.on('move', (_evt, data) => {
    joyX = data.vector.x;
    joyY = -data.vector.y; // nipplejs y is up-positive; the protocol wants down-positive
  });
  joystick.on('end', () => {
    joyX = 0;
    joyY = 0;
  });
}

function init(): void {
  const room = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase();
  roomCodeEl.textContent = room || '—';
  nameInput.value = localStorage.getItem('cr-name') ?? '';

  if (!room) {
    joinError.textContent = 'No room code — scan the QR code on the booth screen';
  }

  joinBtn.addEventListener('click', () => {
    const name = nameInput.value.trim();
    if (!name) {
      joinError.textContent = 'Enter a name';
      return;
    }
    if (!room) {
      joinError.textContent = 'No room code — scan the QR code on the booth screen';
      return;
    }
    joinBtn.disabled = true;
    joinError.textContent = '';
    socket = new WebSocket(playerWsUrl());
    socket.onopen = () => {
      socket?.send(encodeMessage({ type: 'join', room, name }));
    };
    socket.onmessage = (ev) => handleMessage(String(ev.data));
    socket.onclose = () => {
      updateStatus('Connection lost — refresh the page to rejoin');
      joinBtn.disabled = false;
    };
  });

  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinBtn.click();
  });

  dashBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    unlockAudio();
    if (phase === 'lobby') {
      sendActionPulse(); // host reads this as "start the round"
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
