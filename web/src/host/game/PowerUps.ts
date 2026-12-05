/* Power-ups (Role C), CLAUDE.md section 2.8. */
import Phaser from 'phaser';
import { ARENA, COLORS, POWERUPS } from './config';
import type { AvoidFn } from './Features';
import type { AgentView, PowerUpKind } from './types';
import { sfx } from '../ui/Sound';

const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const EDGE_MARGIN = 70;

const KINDS: Record<PowerUpKind, { label: string; effect: string; color: number; icon: string }> = {
  coffee: { label: 'Coffee', effect: 'Coffee: speed boost!', color: 0xc47a3a, icon: 'C' },
  tests: { label: 'Unit tests', effect: 'Unit tests: bug immune!', color: 0x21d789, icon: 'T' },
  magnet: { label: 'Autocomplete', effect: 'Autocomplete: token magnet!', color: 0x087cfa, icon: 'A' },
};

interface Pickup {
  kind: PowerUpKind;
  x: number;
  y: number;
  age: number;
  root: Phaser.GameObjects.Container;
}

/**
 * GameScene calls update() every frame during the sprint. On pickup, call grant(agent, kind):
 * GameScene passes a function that sets the effect on the real Agent (Role B applies the effects).
 */
export class PowerUps {
  private pickup: Pickup | null = null;
  private nextSpawnAt: number = POWERUPS.every;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly grant: (agent: AgentView, kind: PowerUpKind) => void,
    private readonly avoid?: AvoidFn,
  ) {}

  update(dt: number, elapsed: number, agents: readonly AgentView[]): void {
    if (elapsed >= this.nextSpawnAt) {
      this.nextSpawnAt += POWERUPS.every;
      if (!this.pickup) this.spawn(agents);
    }
    const p = this.pickup;
    if (!p) return;

    p.age += dt;
    if (p.age >= POWERUPS.lifetime) {
      this.pickup = null;
      this.scene.tweens.add({ targets: p.root, alpha: 0, scale: 0.3, duration: 300, onComplete: () => p.root.destroy() });
      return;
    }
    const left = POWERUPS.lifetime - p.age;
    p.root.setAlpha(left < 2.5 && Math.floor(left * 5) % 2 === 0 ? 0.35 : 1);

    const taker = agents.find((a) => Phaser.Math.Distance.Between(a.x, a.y, p.x, p.y) <= a.radius + POWERUPS.radius);
    if (taker) this.take(p, taker);
  }

  private spawn(agents: readonly AgentView[]): void {
    let x = ARENA.width / 2;
    let y = ARENA.height / 2;
    for (let i = 0; i < 40; i++) {
      x = Phaser.Math.Between(EDGE_MARGIN, ARENA.width - EDGE_MARGIN);
      y = Phaser.Math.Between(ARENA.hudHeight + EDGE_MARGIN, ARENA.height - EDGE_MARGIN);
      const blocked = this.avoid?.(x, y, POWERUPS.radius) ?? false;
      const near = agents.some((a) => Phaser.Math.Distance.Between(a.x, a.y, x, y) < a.radius + 80);
      if (!blocked && !near) break;
    }
    const kind = Phaser.Utils.Array.GetRandom(Object.keys(KINDS) as PowerUpKind[]);
    const def = KINDS[kind];

    const g = this.scene.add.graphics();
    g.fillStyle(def.color, 0.25);
    g.fillCircle(0, 0, POWERUPS.radius + 8);
    g.fillStyle(def.color, 1);
    g.fillCircle(0, 0, POWERUPS.radius);
    g.lineStyle(2, 0xffffff, 0.9);
    g.strokeCircle(0, 0, POWERUPS.radius);
    const icon = this.scene.add
      .text(0, 1, def.icon, { fontFamily: FONT, fontSize: '18px', fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(0.5);
    const label = this.scene.add
      .text(0, POWERUPS.radius + 14, def.label, {
        fontFamily: FONT,
        fontSize: '12px',
        color: COLORS.text,
        stroke: '#1e1f22',
        strokeThickness: 4,
      })
      .setOrigin(0.5);
    const bob = this.scene.add.container(0, 0, [g, icon]);
    const root = this.scene.add.container(x, y, [bob, label]).setDepth(6).setScale(0);
    this.scene.tweens.add({ targets: root, scale: 1, duration: 300, ease: 'Back.Out' });
    this.scene.tweens.add({ targets: bob, y: -5, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.InOut' });

    this.pickup = { kind, x, y, age: 0, root };
    sfx.spawn();
  }

  private take(p: Pickup, agent: AgentView): void {
    this.pickup = null;
    this.grant(agent, p.kind);
    sfx.powerUp();
    this.scene.tweens.add({ targets: p.root, scale: 1.8, alpha: 0, duration: 250, onComplete: () => p.root.destroy() });
    const text = this.scene.add
      .text(p.x, p.y - 30, `${agent.name}: ${KINDS[p.kind].effect}`, {
        fontFamily: FONT,
        fontSize: '16px',
        fontStyle: 'bold',
        color: agent.color,
        stroke: '#1e1f22',
        strokeThickness: 5,
      })
      .setOrigin(0.5)
      .setDepth(800);
    text.setX(Phaser.Math.Clamp(p.x, text.width / 2 + 6, ARENA.width - text.width / 2 - 6));
    this.scene.tweens.add({ targets: text, y: p.y - 70, alpha: 0, delay: 600, duration: 800, onComplete: () => text.destroy() });
  }
}
