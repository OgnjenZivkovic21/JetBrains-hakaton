/* Agent controls (Role B): keyboard fallback (CLAUDE.md 2.13) or phone input from net.ts. */
import Phaser from 'phaser';
import type { PlayerId } from '../../shared/protocol';
import { net } from '../net';
import type { AgentId } from './types';

export interface ControlState {
  dx: number;
  dy: number;
  /** True only on the frame the action button goes down. */
  actionPressed: boolean;
}

interface KeyMap {
  up: string;
  down: string;
  left: string;
  right: string;
  action: string;
}

/** Keyboard agent 1: WASD + Left Shift; agent 2: arrows + Enter. Uses KeyboardEvent.code. */
export const KEYMAPS: Record<number, KeyMap> = {
  1: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', action: 'ShiftLeft' },
  2: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', action: 'Enter' },
};

export class Controls {
  private readonly down = new Set<string>();
  private readonly prevAction = new Map<AgentId, boolean>();

  constructor(
    scene: Phaser.Scene,
    private readonly keyboard: boolean,
  ) {
    const kb = scene.input.keyboard;
    if (!kb) return;
    const onDown = (e: KeyboardEvent): void => {
      this.down.add(e.code);
    };
    const onUp = (e: KeyboardEvent): void => {
      this.down.delete(e.code);
    };
    kb.on('keydown', onDown);
    kb.on('keyup', onUp);
    kb.addCapture('UP,DOWN,LEFT,RIGHT,SPACE,ENTER,SHIFT');
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      kb.off('keydown', onDown);
      kb.off('keyup', onUp);
      this.down.clear();
    });
  }

  /** Current input for an agent. Call exactly once per agent per frame (tracks the action edge). */
  read(id: AgentId): ControlState {
    let dx = 0;
    let dy = 0;
    let action = false;
    const map = KEYMAPS[id];
    if (this.keyboard && map) {
      dx = (this.down.has(map.right) ? 1 : 0) - (this.down.has(map.left) ? 1 : 0);
      dy = (this.down.has(map.down) ? 1 : 0) - (this.down.has(map.up) ? 1 : 0);
      action = this.down.has(map.action);
    } else if (!this.keyboard) {
      const input = net.input(id as PlayerId);
      dx = input.dx;
      dy = input.dy;
      action = input.action;
    }
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    const actionPressed = action && !this.prevAction.get(id);
    this.prevAction.set(id, action);
    return { dx, dy, actionPressed };
  }
}
