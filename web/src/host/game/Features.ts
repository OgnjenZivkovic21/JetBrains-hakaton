/* Feature crates (Role C), CLAUDE.md section 2.7. */
import Phaser from 'phaser';
import { ARENA, COLORS, FEATURES } from './config';
import type { AgentId, AgentView } from './types';
import { sfx } from '../ui/Sound';

export interface ShippedFeature {
  name: string;
  agentIds: AgentId[];
}

/** Optional check for spots a crate must not cover (e.g. the commit zone). */
export type AvoidFn = (x: number, y: number, radius: number) => boolean;

const FONT = '"JetBrains Mono", "Fira Code", Consolas, monospace';
const CRATE_COLOR = 0x9775f8;
const RING_RADIUS = 72;
const EDGE_MARGIN = 90;

interface Crate {
  name: string;
  x: number;
  y: number;
  age: number;
  /** 0..1 */
  progress: number;
  root: Phaser.GameObjects.Container;
  ring: Phaser.GameObjects.Graphics;
  hint: Phaser.GameObjects.Text;
}

/**
 * GameScene calls update() every frame during the sprint. When a crate is shipped it returns it once;
 * GameScene then adds FEATURES.progress, updates stats and emits `featureShipped`.
 */
export class Features {
  private crate: Crate | null = null;
  private nextSpawnAt: number = FEATURES.firstAt;
  private readonly unused: string[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly avoid?: AvoidFn,
  ) {}

  update(dt: number, elapsed: number, agents: readonly AgentView[], playerCount: number): ShippedFeature | null {
    if (!this.crate && elapsed >= this.nextSpawnAt) {
      this.spawn(agents);
      this.nextSpawnAt += FEATURES.every;
    }
    const crate = this.crate;
    if (!crate) return null;

    crate.age += dt;
    if (crate.age >= FEATURES.lifetime) {
      this.descope(crate);
      return null;
    }

    const solo = playerCount <= 1;
    const touching = agents.filter((a) => this.touches(crate, a));
    const enough = solo ? touching.length >= 1 : touching.length >= FEATURES.minAgents;
    if (enough) {
      crate.progress += dt / (solo ? FEATURES.soloShipTime : FEATURES.shipTime);
    }
    this.drawRing(crate, touching.length > 0 && !enough, enough);

    // Blink in the last 3 s so players see it is about to be descoped.
    const left = FEATURES.lifetime - crate.age;
    crate.root.setAlpha(left < 3 && Math.floor(left * 4) % 2 === 0 ? 0.45 : 1);

    if (crate.progress >= 1) {
      this.ship(crate);
      return { name: crate.name, agentIds: touching.map((a) => a.id) };
    }
    return null;
  }

  private touches(crate: Crate, agent: AgentView): boolean {
    const hw = FEATURES.width / 2;
    const hh = FEATURES.height / 2;
    const cx = Phaser.Math.Clamp(agent.x, crate.x - hw, crate.x + hw);
    const cy = Phaser.Math.Clamp(agent.y, crate.y - hh, crate.y + hh);
    return Phaser.Math.Distance.Between(agent.x, agent.y, cx, cy) <= agent.radius;
  }

  private pickName(): string {
    if (this.unused.length === 0) this.unused.push(...Phaser.Utils.Array.Shuffle([...FEATURES.names]));
    return this.unused.pop() ?? FEATURES.names[0];
  }

  private spawn(agents: readonly AgentView[]): void {
    const minX = EDGE_MARGIN;
    const maxX = ARENA.width - EDGE_MARGIN;
    const minY = ARENA.hudHeight + EDGE_MARGIN;
    const maxY = ARENA.height - EDGE_MARGIN;
    let x = ARENA.width / 2;
    let y = (minY + maxY) / 2;
    for (let i = 0; i < 40; i++) {
      x = Phaser.Math.Between(minX, maxX);
      y = Phaser.Math.Between(minY, maxY);
      const blocked = this.avoid?.(x, y, RING_RADIUS) ?? false;
      const onAgent = agents.some((a) => Phaser.Math.Distance.Between(a.x, a.y, x, y) < RING_RADIUS + a.radius);
      if (!blocked && !onAgent) break;
    }

    const name = this.pickName();
    const box = this.scene.add.graphics();
    box.fillStyle(0x2b2d30, 1);
    box.fillRoundedRect(-FEATURES.width / 2, -FEATURES.height / 2, FEATURES.width, FEATURES.height, 8);
    box.lineStyle(3, CRATE_COLOR, 1);
    box.strokeRoundedRect(-FEATURES.width / 2, -FEATURES.height / 2, FEATURES.width, FEATURES.height, 8);
    const label = this.scene.add
      .text(0, 2, name, {
        fontFamily: FONT,
        fontSize: '14px',
        fontStyle: 'bold',
        color: COLORS.text,
        align: 'center',
        wordWrap: { width: FEATURES.width - 12 },
      })
      .setOrigin(0.5);
    const tag = this.scene.add
      .text(0, -FEATURES.height / 2 + 2, 'FEATURE', { fontFamily: FONT, fontSize: '10px', color: '#9775F8' })
      .setOrigin(0.5, 0);
    const ring = this.scene.add.graphics();
    const hint = this.scene.add
      .text(0, FEATURES.height / 2 + 26, '', { fontFamily: FONT, fontSize: '13px', color: COLORS.muted })
      .setOrigin(0.5);

    const root = this.scene.add.container(x, y, [ring, box, tag, label, hint]).setDepth(5).setScale(0);
    this.scene.tweens.add({ targets: root, scale: 1, duration: 300, ease: 'Back.Out' });

    this.crate = { name, x, y, age: 0, progress: 0, root, ring, hint };
    sfx.spawn();
  }

  private drawRing(crate: Crate, needsMore: boolean, shipping: boolean): void {
    const g = crate.ring;
    g.clear();
    g.lineStyle(6, 0x3c3f41, 0.8);
    g.strokeCircle(0, 0, RING_RADIUS);
    if (crate.progress > 0) {
      g.lineStyle(6, CRATE_COLOR, 1);
      g.beginPath();
      g.arc(0, 0, RING_RADIUS, -Math.PI / 2, -Math.PI / 2 + Math.min(1, crate.progress) * Math.PI * 2);
      g.strokePath();
    }
    crate.hint.setText(shipping ? 'Shipping…' : needsMore ? 'Need a pair! 2 agents' : 'Pair up to ship');
    crate.hint.setColor(shipping ? '#9775F8' : needsMore ? '#FCF84A' : COLORS.muted);
  }

  private ship(crate: Crate): void {
    this.crate = null;
    const burst = this.scene.add.graphics({ x: crate.x, y: crate.y }).setDepth(6);
    burst.lineStyle(4, CRATE_COLOR, 1);
    burst.strokeCircle(0, 0, RING_RADIUS);
    this.scene.tweens.add({ targets: burst, alpha: 0, scale: 1.4, duration: 400, onComplete: () => burst.destroy() });
    this.scene.tweens.add({
      targets: crate.root,
      scale: 0,
      duration: 250,
      ease: 'Back.In',
      onComplete: () => crate.root.destroy(),
    });
  }

  private descope(crate: Crate): void {
    this.crate = null;
    crate.root.setAlpha(0.6);
    const label = this.scene.add
      .text(crate.x, crate.y, 'Descoped', {
        fontFamily: FONT,
        fontSize: '22px',
        fontStyle: 'bold',
        color: COLORS.danger,
        stroke: '#1e1f22',
        strokeThickness: 5,
      })
      .setOrigin(0.5)
      .setDepth(7)
      .setAngle(-8);
    this.scene.tweens.add({ targets: crate.root, alpha: 0, duration: 900, onComplete: () => crate.root.destroy() });
    this.scene.tweens.add({
      targets: label,
      y: crate.y - 40,
      alpha: 0,
      delay: 600,
      duration: 900,
      onComplete: () => label.destroy(),
    });
    sfx.descoped();
  }
}
