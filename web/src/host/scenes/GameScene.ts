/* Game scene (Role B). CP1: agents move from keyboard or phones, arena bounds, agent push. SPACE ends (until CP3). */
import Phaser from 'phaser';
import { Banter } from '../banter';
import { Agent, separateAgents, spawnPoint } from '../game/Agent';
import { AGENT, ARENA, COLORS, SCORING, targetFor } from '../game/config';
import { bus } from '../game/events';
import { Controls } from '../game/input';
import { SCENES, type AgentId, type GameStartData, type RoundEndPayload } from '../game/types';
import { net } from '../net';
import { Hud } from '../ui/Hud';

export class GameScene extends Phaser.Scene {
  private agents: Agent[] = [];
  private controls!: Controls;
  private keyboard = false;
  private elapsed = 0;
  /** Pairs currently touching ("1:2"), to fire collide only when contact starts. */
  private readonly touching = new Set<string>();
  /** Last collide event time per pair, for AGENT.collideBanterCooldown. */
  private readonly lastCollide = new Map<string, number>();
  /** Last agentState sent per agent, to emit only on change. */
  private readonly lastState = new Map<AgentId, string>();
  private ended = false;

  constructor() {
    super(SCENES.game);
  }

  create(data: GameStartData): void {
    this.agents = [];
    this.touching.clear();
    this.lastCollide.clear();
    this.lastState.clear();
    this.elapsed = 0;
    this.ended = false;
    this.keyboard = data.keyboard;

    this.drawArena();
    this.controls = new Controls(this, data.keyboard);
    for (const info of data.agents) this.addAgent(info);

    new Hud(this);
    new Banter(this, (id) => this.agentById(id), () => this.agents);

    if (!data.keyboard) {
      const off = net.on('playerJoined', (p) => {
        if (!this.agentById(p.id)) this.addAgent(p);
      });
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
    }

    bus.emit('roundStart', { agents: data.agents });

    // Placeholder until the round timer (CP3).
    this.input.keyboard?.once('keydown-SPACE', () => this.endRound());
  }

  update(_time: number, deltaMs: number): void {
    if (this.ended) return;
    const dt = Math.min(deltaMs / 1000, 0.05);
    this.elapsed += dt;

    for (const agent of this.agents) {
      const input = this.controls.read(agent.id);
      agent.tick(dt);
      agent.move(input.dx, input.dy, dt);
    }

    separateAgents(this.agents, this.touching, (a, b) => this.onCollide(a, b));

    for (const agent of this.agents) {
      agent.render();
      this.emitAgentState(agent);
    }
  }

  agentById(id: AgentId): Agent | undefined {
    return this.agents.find((a) => a.id === id);
  }

  private addAgent(info: { id: AgentId; name: string; color: string }): void {
    const p = spawnPoint(info.id);
    this.agents.push(new Agent(this, info, p.x, p.y));
    this.agents.sort((a, b) => a.id - b.id);
  }

  private onCollide(a: Agent, b: Agent): void {
    const key = `${a.id}:${b.id}`;
    const last = this.lastCollide.get(key);
    if (last !== undefined && this.elapsed - last < AGENT.collideBanterCooldown) return;
    this.lastCollide.set(key, this.elapsed);
    bus.emit('collide', { agentA: a.id, agentB: b.id });
  }

  private emitAgentState(agent: Agent): void {
    const key = `${agent.carried}|${agent.dashReady}`;
    if (this.lastState.get(agent.id) === key) return;
    this.lastState.set(agent.id, key);
    bus.emit('agentState', { agentId: agent.id, carried: agent.carried, max: AGENT.contextLimit, dashReady: agent.dashReady });
  }

  private endRound(): void {
    if (this.ended) return;
    this.ended = true;
    const players = this.keyboard ? SCORING.keyboardPlayers : this.agents.length;
    const result: RoundEndPayload = {
      agents: this.agents.map((a) => ({ id: a.id, name: a.name, color: a.color, stats: { ...a.stats } })),
      progress: 0,
      target: targetFor(players),
    };
    bus.emit('roundEnd', result);
    this.scene.start(SCENES.result, result);
  }

  /** Faint code-editor grid below the HUD strip, with line numbers in the gutter. */
  private drawArena(): void {
    const g = this.add.graphics();
    g.lineStyle(1, ARENA.gridColor, 1);
    for (let x = 0; x <= ARENA.width; x += ARENA.gridSize) g.lineBetween(x, ARENA.hudHeight, x, ARENA.height);
    for (let y = ARENA.hudHeight; y <= ARENA.height; y += ARENA.gridSize) g.lineBetween(0, y, ARENA.width, y);
    let line = 1;
    for (let y = ARENA.hudHeight; y < ARENA.height; y += ARENA.gridSize) {
      this.add.text(4, y + 2, String(line++), { fontFamily: 'monospace', fontSize: '11px', color: COLORS.muted }).setAlpha(0.4);
    }
  }
}
