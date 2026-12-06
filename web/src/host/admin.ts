/*
 * Admin panel on the booth screen's side (Role A). A staff phone opens admin.html, logs in with the
 * server's ADMIN_PIN, and its settings and actions arrive here through net.ts. This module applies
 * them (game/settings.ts, scenes) and keeps the panel up to date with admin_state.
 */
import type Phaser from 'phaser';
import type { AdminActionKind, AdminState } from '../shared/protocol';
import { net } from './net';
import { onSettings, settings, updateSettings } from './game/settings';
import { SCENES } from './game/types';
import { clearBoard } from './ui/arenaBest';
import { lobbyBotCount, type LobbyScene } from './scenes/LobbyScene';

/** How often the state is checked for changes while an admin is connected (ms). */
const STATE_POLL_MS = 700;

export function initAdmin(game: Phaser.Game): void {
  let active = false;
  let last = '';

  const activeKeys = (): string[] => game.scene.getScenes(true).map((s) => s.scene.key);

  const screen = (): AdminState['screen'] => {
    const keys = activeKeys();
    // the delegate intro opens the round, so it counts as a running round
    if (keys.includes(SCENES.arena) || keys.includes(SCENES.delegate)) return 'arena';
    if (keys.includes(SCENES.arenaResult) || keys.includes(SCENES.teaser)) return 'result';
    if (keys.includes(SCENES.scoreboard)) return 'scoreboard';
    if (keys.includes(SCENES.lobby)) return 'lobby';
    return 'other';
  };

  const send = (force: boolean): void => {
    if (!active) return;
    const state: AdminState = {
      settings: { ...settings },
      screen: screen(),
      players: net.players().map((p) => ({ id: p.id, name: p.name })),
      bots: screen() === 'lobby' ? lobbyBotCount() : 0,
    };
    const json = JSON.stringify(state);
    if (!force && json === last) return;
    last = json;
    net.send({ type: 'admin_state', state });
  };

  const lobby = (): LobbyScene | null => {
    const scene = game.scene.getScene(SCENES.lobby) as LobbyScene | null;
    return scene && activeKeys().includes(SCENES.lobby) ? scene : null;
  };

  const act = (action: AdminActionKind): void => {
    if (action === 'start') {
      lobby()?.startNow();
    } else if (action === 'lobby') {
      for (const key of activeKeys()) {
        if (key !== SCENES.lobby) game.scene.getScene(key).scene.start(SCENES.lobby);
      }
    } else if (action === 'reset_board') {
      clearBoard();
      lobby()?.scene.restart();
    }
  };

  net.on('adminJoined', () => {
    active = true;
    send(true);
  });
  net.on('adminSettings', (patch) => updateSettings(patch));
  net.on('adminAction', (action) => {
    act(action);
    window.setTimeout(() => send(true), 150);
  });
  net.on('room', () => {
    // a new room (server restart / reconnect): admins must log in again
    active = false;
  });
  onSettings(() => send(true));
  window.setInterval(() => send(false), STATE_POLL_MS);
}
