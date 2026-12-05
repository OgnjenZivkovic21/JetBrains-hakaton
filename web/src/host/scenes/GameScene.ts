import Phaser from 'phaser';
import { PLAYER_COLORS, type InputState, type PlayerId } from '../../shared/protocol';
import { banter, type BanterEvent } from '../banter';
import { net, type NetPlayer } from '../net';
import type { RoundResult } from './ResultScene';

// ---- Tunable game values ----
export const ROUND_SECONDS = 75;
export const AGENT_SPEED = 260; // px per second
export const BOOST_MULTIPLIER = 1.9;
export const BOOST_MS = 600;
export const BOOST_COOLDOWN_MS = 2500;
export const TOKEN_COUNT = 30;
export const TOKEN_RADIUS = 9;
export const AGENT_BASE_RADIUS = 22;
export const RADIUS_PER_TOKEN = 0.7;
export const AGENT_MAX_RADIUS = 60;
export const SPEED_LOSS_AT_MAX_RADIUS = 0.35; // bigger agents are a bit slower
export const BANTER_COOLDOWN_MS = 2500;
export const BANTER_BUBBLE_MS = 2200;
export const TOKEN_BANTER_CHANCE = 0.2;
export const HUD_HEIGHT = 56;
// ------------------------------

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const TOKEN_COLORS = [0xff318c, 0x21d789, 0x087cfa, 0xfcf84a, 0xb345f1];

type InputSource = () => InputState;

interface Agent {
  id: PlayerId;
  name: string;
  color: number;
  score: number;
  radius: number;
  active: boolean;
  readInput: InputSource;
  body: Phaser.GameObjects.Arc;
  label: Phaser.GameObjects.Text;
  bubble: Phaser.GameObjects.Container | null;
  lastBanterAt: number;
  boostUntil: number;
  boostReadyAt: number;
}

export class GameScene extends Phaser.Scene {
  private agents = new Map<PlayerId, Agent>();
  private tokens: Phaser.GameObjects.Arc[] = [];
  private timerText!: Phaser.GameObjects.Text;
  private scoreText!: Phaser.GameObjects.Text;
  private endsAt = 0;
  private leader: PlayerId | null = null;
  private over = false;

  constructor() {
    super('Game');
  }

  create(): void {
    const { width } = this.scale;
    this.agents = new Map();
    this.tokens = [];
    this.leader = null;
    this.over = false;
    this.endsAt = this.time.now + ROUND_SECONDS * 1000;

    this.add.rectangle(width / 2, HUD_HEIGHT / 2, width, HUD_HEIGHT, 0x111111);
    this.timerText = this.add.text(width / 2, HUD_HEIGHT / 2, '', {
      fontFamily: FONT, fontSize: '32px', fontStyle: 'bold', color: '#ffffff',
    }).setOrigin(0.5).setDepth(10);
    this.scoreText = this.add.text(16, HUD_HEIGHT / 2, '', {
      fontFamily: FONT, fontSize: '22px', color: '#ffffff',
    }).setOrigin(0, 0.5).setDepth(10);

    for (let i = 0; i < TOKEN_COUNT; i++) this.tokens.push(this.spawnToken());

    if (net.players.size > 0) {
      for (const player of net.players.values()) this.addPhoneAgent(player);
    } else {
      this.addKeyboardAgents();
    }

    const offs = [
      net.on('player_joined', (player) => {
        if (!this.over) this.addPhoneAgent(player);
      }),
      net.on('player_left', (player) => this.deactivate(player.id)),
    ];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => offs.forEach((off) => off()));

    net.start();
    for (const agent of this.agents.values()) this.say(agent, 'roundStart', true);
  }

  override update(time: number, delta: number): void {
    if (this.over) return;
    const dt = delta / 1000;

    for (const agent of this.agents.values()) {
      if (agent.active) this.moveAgent(agent, time, dt);
    }
    this.resolveCollisions(time);
    this.collectTokens(time);
    for (const agent of this.agents.values()) this.followAgent(agent);

    const remaining = Math.max(0, Math.ceil((this.endsAt - time) / 1000));
    this.timerText.setText(`${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`);
    this.timerText.setColor(remaining <= 10 ? '#FF318C' : '#ffffff');
    this.updateScoreboard();

    if (time >= this.endsAt) this.endRound();
  }

  // ---- Agents ----

  private addPhoneAgent(player: NetPlayer): void {
    const existing = this.agents.get(player.id);
    if (existing) {
      // Same slot rejoined: reuse the agent and its score.
      existing.active = true;
      existing.name = player.name;
      existing.label.setText(player.name);
      existing.body.setAlpha(1);
      existing.readInput = () => net.input(player.id);
      return;
    }
    this.addAgent(player.id, player.name, () => net.input(player.id));
  }

  /** Fallback without phones: P1 = WASD + SHIFT, P2 = arrows + ENTER. */
  private addKeyboardAgents(): void {
    const keyboard = this.input.keyboard;
    if (!keyboard) return;
    const K = Phaser.Input.Keyboard.KeyCodes;
    const layouts: Array<[PlayerId, string, number[]]> = [
      [1, 'WASD', [K.W, K.A, K.S, K.D, K.SHIFT]],
      [2, 'Arrows', [K.UP, K.LEFT, K.DOWN, K.RIGHT, K.ENTER]],
    ];
    for (const [id, name, codes] of layouts) {
      const [up, left, down, right, boost] = codes.map((code) => keyboard.addKey(code));
      this.addAgent(id, name, () => {
        const dx = (right.isDown ? 1 : 0) - (left.isDown ? 1 : 0);
        const dy = (down.isDown ? 1 : 0) - (up.isDown ? 1 : 0);
        const len = Math.hypot(dx, dy) || 1;
        return { dx: dx / len, dy: dy / len, action: boost.isDown };
      });
    }
  }

  private addAgent(id: PlayerId, name: string, readInput: InputSource): void {
    const { width, height } = this.scale;
    const color = Phaser.Display.Color.HexStringToColor(PLAYER_COLORS[id]).color;
    const corners: Record<PlayerId, [number, number]> = {
      1: [width * 0.25, HUD_HEIGHT + (height - HUD_HEIGHT) * 0.3],
      2: [width * 0.75, HUD_HEIGHT + (height - HUD_HEIGHT) * 0.3],
      3: [width * 0.25, HUD_HEIGHT + (height - HUD_HEIGHT) * 0.75],
      4: [width * 0.75, HUD_HEIGHT + (height - HUD_HEIGHT) * 0.75],
    };
    const [x, y] = corners[id];
    const body = this.add.circle(x, y, AGENT_BASE_RADIUS, color).setStrokeStyle(3, 0xffffff, 0.8).setDepth(2);
    const label = this.add.text(x, y, name, {
      fontFamily: FONT, fontSize: '16px', fontStyle: 'bold', color: '#ffffff', stroke: '#000000', strokeThickness: 4,
    }).setOrigin(0.5, 0).setDepth(3);

    this.agents.set(id, {
      id, name, color, score: 0, radius: AGENT_BASE_RADIUS, active: true, readInput, body, label,
      bubble: null, lastBanterAt: -Infinity, boostUntil: 0, boostReadyAt: 0,
    });
  }

  private deactivate(id: PlayerId): void {
    const agent = this.agents.get(id);
    if (!agent) return;
    agent.active = false;
    agent.body.setAlpha(0.3);
  }

  private moveAgent(agent: Agent, time: number, dt: number): void {
    const input = agent.readInput();
    if (input.action && time >= agent.boostReadyAt) {
      agent.boostUntil = time + BOOST_MS;
      agent.boostReadyAt = time + BOOST_COOLDOWN_MS;
    }
    const growth = (agent.radius - AGENT_BASE_RADIUS) / (AGENT_MAX_RADIUS - AGENT_BASE_RADIUS);
    let speed = AGENT_SPEED * (1 - SPEED_LOSS_AT_MAX_RADIUS * growth);
    if (time < agent.boostUntil) speed *= BOOST_MULTIPLIER;

    // Clamp the input vector to length 1 so diagonals are not faster.
    const len = Math.hypot(input.dx, input.dy);
    const scale = len > 1 ? 1 / len : 1;
    agent.body.x += input.dx * scale * speed * dt;
    agent.body.y += input.dy * scale * speed * dt;
    this.keepInArena(agent);
  }

  private keepInArena(agent: Agent): void {
    const { width, height } = this.scale;
    agent.body.x = Phaser.Math.Clamp(agent.body.x, agent.radius, width - agent.radius);
    agent.body.y = Phaser.Math.Clamp(agent.body.y, HUD_HEIGHT + agent.radius, height - agent.radius);
  }

  private followAgent(agent: Agent): void {
    agent.label.setPosition(agent.body.x, agent.body.y + agent.radius + 4);
    agent.bubble?.setPosition(agent.body.x, agent.body.y - agent.radius - 8);
  }

  private resolveCollisions(time: number): void {
    const list = [...this.agents.values()].filter((a) => a.active);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const dx = b.body.x - a.body.x;
        const dy = b.body.y - a.body.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        const overlap = a.radius + b.radius - dist;
        if (overlap <= 0) continue;
        // Push both agents apart equally.
        const nx = dx / dist;
        const ny = dy / dist;
        a.body.x -= (nx * overlap) / 2;
        a.body.y -= (ny * overlap) / 2;
        b.body.x += (nx * overlap) / 2;
        b.body.y += (ny * overlap) / 2;
        this.keepInArena(a);
        this.keepInArena(b);
        this.say(Math.random() < 0.5 ? a : b, 'collision', false, time);
      }
    }
  }

  // ---- Tokens ----

  private spawnToken(): Phaser.GameObjects.Arc {
    const { width, height } = this.scale;
    const margin = 30;
    const x = Phaser.Math.Between(margin, width - margin);
    const y = Phaser.Math.Between(HUD_HEIGHT + margin, height - margin);
    const token = this.add.circle(x, y, TOKEN_RADIUS, Phaser.Utils.Array.GetRandom(TOKEN_COLORS)).setDepth(1);
    token.setScale(0);
    this.tweens.add({ targets: token, scale: 1, duration: 250, ease: 'Back.Out' });
    return token;
  }

  private collectTokens(time: number): void {
    for (let i = 0; i < this.tokens.length; i++) {
      const token = this.tokens[i];
      for (const agent of this.agents.values()) {
        if (!agent.active) continue;
        const dist = Phaser.Math.Distance.Between(agent.body.x, agent.body.y, token.x, token.y);
        if (dist > agent.radius + TOKEN_RADIUS) continue;

        agent.score += 1;
        agent.radius = Math.min(AGENT_MAX_RADIUS, agent.radius + RADIUS_PER_TOKEN);
        agent.body.setRadius(agent.radius);
        token.destroy();
        this.tokens[i] = this.spawnToken();
        if (Math.random() < TOKEN_BANTER_CHANCE) this.say(agent, 'token', false, time);
        this.checkLeader(time);
        break;
      }
    }
  }

  private checkLeader(time: number): void {
    let best: Agent | null = null;
    for (const agent of this.agents.values()) {
      if (!best || agent.score > best.score) best = agent;
    }
    if (!best || best.score === 0 || best.id === this.leader) return;
    const hadLeader = this.leader !== null;
    this.leader = best.id;
    if (hadLeader) this.say(best, 'leadChange', true, time);
  }

  // ---- Banter ----

  private say(agent: Agent, event: BanterEvent, force = false, time = this.time.now): void {
    if (!force && time - agent.lastBanterAt < BANTER_COOLDOWN_MS) return;
    agent.lastBanterAt = time;
    agent.bubble?.destroy();

    const text = this.add.text(0, 0, banter(event), {
      fontFamily: FONT, fontSize: '16px', color: '#000000', align: 'center', wordWrap: { width: 200 },
    }).setOrigin(0.5, 1);
    const pad = 8;
    const bg = this.add.graphics();
    bg.fillStyle(0xffffff, 0.95);
    bg.lineStyle(3, agent.color, 1);
    const w = text.width + pad * 2;
    const h = text.height + pad * 2;
    bg.fillRoundedRect(-w / 2, -h - pad / 2, w, h, 10);
    bg.strokeRoundedRect(-w / 2, -h - pad / 2, w, h, 10);
    text.setY(-pad);

    const bubble = this.add.container(agent.body.x, agent.body.y - agent.radius - 8, [bg, text]).setDepth(20);
    agent.bubble = bubble;
    this.time.delayedCall(BANTER_BUBBLE_MS, () => {
      bubble.destroy();
      if (agent.bubble === bubble) agent.bubble = null;
    });
  }

  // ---- Round ----

  private updateScoreboard(): void {
    const parts = [...this.agents.values()].map((a) => `${a.name}: ${a.score}`);
    this.scoreText.setText(parts.join('   '));
  }

  private endRound(): void {
    this.over = true;
    const results: RoundResult[] = [...this.agents.values()]
      .map((a) => ({ id: a.id, name: a.name, color: PLAYER_COLORS[a.id], score: a.score }))
      .sort((a, b) => b.score - a.score);

    net.end(new Map(results.map((r) => [r.id, r.score])));
    for (const agent of this.agents.values()) this.say(agent, 'roundEnd', true);
    this.timerText.setText('Code freeze!');
    this.time.delayedCall(1500, () => this.scene.start('Result', { results }));
  }
}
