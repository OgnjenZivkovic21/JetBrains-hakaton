/*
 * Admin panel (Role A): admin.html on a staff phone. Logs in to the server with the ADMIN_PIN,
 * then changes the booth's settings, starts / stops rounds, resets today's scoreboard and removes
 * players. The booth screen (host/admin.ts) applies everything and sends back admin_state.
 */
import { ADMIN, COLORS } from '../host/game/config';
import type { AdminSettings, AdminState, AdminToServer, ServerToAdmin } from '../shared/protocol';
import { parseMessage, wsUrl } from '../shared/socket';

const PIN_KEY = 'air-arena.admin.pin';
const ROOM_KEY = 'air-arena.admin.room';
const RETRY_MS = 2000;
/** After a local change, incoming state doesn't overwrite that control for this long (ms). */
const EDIT_HOLD_MS = 1200;
/** Volume sliders send while dragging, at most this often (ms). */
const SLIDER_SEND_MS = 150;

const SCREENS: Record<AdminState['screen'], string> = {
  lobby: 'Lobby',
  arena: 'Round running',
  result: 'Result',
  scoreboard: 'Scoreboard',
  other: '—',
};
const HALLUCINATIONS: [AdminSettings['hallucinations'], string][] = [
  ['off', 'Off'],
  ['few', 'Few'],
  ['normal', 'Normal'],
  ['chaos', 'Chaos'],
];

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing in admin.html`);
  return el as T;
};

const loginCard = $('login');
const panel = $('panel');
const roomInput = $<HTMLInputElement>('room-input');
const pinInput = $<HTMLInputElement>('pin-input');
const loginBtn = $<HTMLButtonElement>('login-btn');
const loginError = $('login-error');
const roomCode = $('room-code');
const screenPill = $('screen-pill');
const conn = $('conn');
const startBtn = $<HTMLButtonElement>('start-btn');
const lobbyBtn = $<HTMLButtonElement>('lobby-btn');
const playersList = $('players');
const botsLine = $('bots-line');
const round = $<HTMLInputElement>('round');
const roundVal = $('round-val');
const bots = $('bots');
const hallucinations = $('hallucinations');
const secret = $<HTMLInputElement>('secret');
const music = $<HTMLInputElement>('music');
const musicVal = $('music-val');
const sfx = $<HTMLInputElement>('sfx');
const sfxVal = $('sfx-val');
const resetBtn = $<HTMLButtonElement>('reset-btn');
const logoutBtn = $<HTMLButtonElement>('logout-btn');

let socket: WebSocket | null = null;
/** Credentials of the current login; kept to log in again after a dropped connection. */
let creds: { room: string; pin: string } | null = null;
let loggedIn = false;
let retryTimer: number | undefined;
let state: AdminState | null = null;
const heldUntil = new Map<keyof AdminSettings, number>();

// ---------- connection ----------

function connect(): void {
  if (!creds) return;
  window.clearTimeout(retryTimer);
  const ws = new WebSocket(wsUrl('/ws/admin'));
  socket = ws;
  ws.onopen = () => {
    if (creds) send({ type: 'admin_auth', room: creds.room, pin: creds.pin });
  };
  ws.onmessage = (event) => {
    const msg = parseMessage<ServerToAdmin>(event.data);
    if (msg) handle(msg);
  };
  ws.onclose = (event) => {
    if (socket !== ws) return;
    socket = null;
    if (event.reason === 'Too many wrong PINs') return showLogin('Too many wrong PINs. Reload the page to try again.');
    if (!loggedIn) return showLogin("Can't reach the server.");
    // logged in before: keep trying (server restart, booth screen reload)
    conn.textContent = 'Connection lost, reconnecting…';
    loggedIn = false;
    retryTimer = window.setTimeout(connect, RETRY_MS);
  };
}

function send(message: AdminToServer): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function handle(msg: ServerToAdmin): void {
  switch (msg.type) {
    case 'admin_ok':
      loggedIn = true;
      conn.textContent = '';
      roomCode.textContent = msg.room;
      try {
        sessionStorage.setItem(PIN_KEY, creds?.pin ?? '');
        sessionStorage.setItem(ROOM_KEY, creds?.room ?? '');
      } catch {
        // no storage: log in again after a reload
      }
      loginCard.classList.add('hidden');
      panel.classList.remove('hidden');
      break;
    case 'admin_denied':
      if (msg.reason === 'pin') showLogin('Wrong PIN.');
      else
        showLogin(
          creds?.room
            ? 'Room not found. Check the code on the booth screen.'
            : 'No booth found, or several are open: enter the room code from the booth screen.',
        );
      break;
    case 'admin_state':
      state = msg.state;
      render();
      break;
  }
}

function showLogin(error: string): void {
  window.clearTimeout(retryTimer);
  loggedIn = false;
  creds = null;
  const ws = socket;
  socket = null;
  ws?.close();
  panel.classList.add('hidden');
  loginCard.classList.remove('hidden');
  loginBtn.disabled = false;
  loginError.textContent = error;
}

// ---------- rendering ----------

function held(key: keyof AdminSettings): boolean {
  return (heldUntil.get(key) ?? 0) > Date.now();
}

function formatRound(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function render(): void {
  if (!state) return;
  const s = state.settings;
  const inLobby = state.screen === 'lobby';
  screenPill.textContent = SCREENS[state.screen];
  screenPill.classList.toggle('live', state.screen === 'arena');
  startBtn.disabled = !inLobby;
  lobbyBtn.disabled = inLobby;

  playersList.replaceChildren(
    ...state.players.map((p) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = COLORS.slots[p.id - 1] ?? '#ffffff';
      name.append(dot, `${p.name}  (${p.id % 2 === 1 ? 'pink' : 'blue'})`);
      const kick = document.createElement('button');
      kick.className = 'kick';
      kick.textContent = 'Remove';
      kick.addEventListener('click', () => {
        if (confirm(`Remove ${p.name} from the game?`)) send({ type: 'admin_kick', player: p.id });
      });
      li.append(name, kick);
      return li;
    }),
  );
  if (state.players.length === 0) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = 'No phones connected';
    playersList.append(li);
  }
  botsLine.textContent = inLobby && state.bots > 0 ? `+ ${state.bots} bot${state.bots === 1 ? '' : 's'} keeping the teams even` : '';

  if (!held('round')) round.value = String(s.round);
  roundVal.textContent = formatRound(Number(round.value));
  if (!held('bots')) setSeg(bots, String(s.bots));
  if (!held('hallucinations')) setSeg(hallucinations, s.hallucinations);
  if (!held('secretEnding')) secret.checked = s.secretEnding;
  if (!held('music')) music.value = String(s.music);
  musicVal.textContent = `${music.value}%`;
  if (!held('sfx')) sfx.value = String(s.sfx);
  sfxVal.textContent = `${sfx.value}%`;
}

function setSeg(seg: HTMLElement, value: string): void {
  for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', b.dataset.value === value);
}

// ---------- controls ----------

function change<K extends keyof AdminSettings>(key: K, value: AdminSettings[K]): void {
  heldUntil.set(key, Date.now() + EDIT_HOLD_MS);
  send({ type: 'admin_settings', settings: { [key]: value } });
}

function buildSeg<K extends 'bots' | 'hallucinations'>(
  seg: HTMLElement,
  key: K,
  options: [string, string][],
  parse: (v: string) => AdminSettings[K],
): void {
  for (const [value, label] of options) {
    const b = document.createElement('button');
    b.dataset.value = value;
    b.textContent = label;
    b.addEventListener('click', () => {
      setSeg(seg, value);
      change(key, parse(value));
    });
    seg.append(b);
  }
}

function slider(input: HTMLInputElement, key: 'music' | 'sfx' | 'round', show: () => void, live: boolean): void {
  let lastSent = 0;
  input.addEventListener('input', () => {
    heldUntil.set(key, Date.now() + EDIT_HOLD_MS);
    show();
    if (live && Date.now() - lastSent > SLIDER_SEND_MS) {
      lastSent = Date.now();
      change(key, Number(input.value));
    }
  });
  input.addEventListener('change', () => change(key, Number(input.value)));
}

function init(): void {
  round.min = String(ADMIN.round.min);
  round.max = String(ADMIN.round.max);
  round.step = String(ADMIN.round.step);
  slider(round, 'round', () => (roundVal.textContent = formatRound(Number(round.value))), false);
  slider(music, 'music', () => (musicVal.textContent = `${music.value}%`), true);
  slider(sfx, 'sfx', () => (sfxVal.textContent = `${sfx.value}%`), true);
  const botOptions: [string, string][] = [['0', 'Off']];
  for (let n = 1; n <= ADMIN.botsMax; n++) botOptions.push([String(n), String(n)]);
  buildSeg(bots, 'bots', botOptions, Number);
  buildSeg(hallucinations, 'hallucinations', HALLUCINATIONS, (v) => v as AdminSettings['hallucinations']);
  secret.addEventListener('change', () => change('secretEnding', secret.checked));

  startBtn.addEventListener('click', () => send({ type: 'admin_action', action: 'start' }));
  lobbyBtn.addEventListener('click', () => {
    if (state?.screen !== 'arena' || confirm('Stop the running round and go back to the lobby?')) {
      send({ type: 'admin_action', action: 'lobby' });
    }
  });
  resetBtn.addEventListener('click', () => {
    if (confirm("Delete today's scoreboard on the booth screen?")) send({ type: 'admin_action', action: 'reset_board' });
  });
  logoutBtn.addEventListener('click', () => {
    try {
      sessionStorage.removeItem(PIN_KEY);
    } catch {
      // nothing stored
    }
    pinInput.value = '';
    showLogin('');
  });

  const login = (): void => {
    const pin = pinInput.value.trim();
    if (!pin) {
      loginError.textContent = 'Enter the PIN.';
      return;
    }
    creds = { room: roomInput.value.trim().toUpperCase(), pin };
    loginBtn.disabled = true;
    loginError.textContent = '';
    connect();
  };
  loginBtn.addEventListener('click', login);
  pinInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') login();
  });

  // room from the link (?room=ABCD), else the last one; PIN remembered for this browser tab
  let savedPin = '';
  try {
    roomInput.value = new URLSearchParams(location.search).get('room') ?? sessionStorage.getItem(ROOM_KEY) ?? '';
    savedPin = sessionStorage.getItem(PIN_KEY) ?? '';
  } catch {
    roomInput.value = new URLSearchParams(location.search).get('room') ?? '';
  }
  if (savedPin) {
    pinInput.value = savedPin;
    login();
  }
}

init();
