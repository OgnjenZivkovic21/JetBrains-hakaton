/*
 * Game scene (Role B): KICKOFF (3 s) -> SPRINT (75 s) -> roundEnd -> ResultScene.
 * Orchestrates agents, tokens, commit zone, bugs, features and power-ups.
 * Talks to UI / banter / net only through the event bus.
 */
import Phaser from 'phaser';
import { Banter } from '../banter';
import { Agent, separateAgents, spawnPoint } from '../game/Agent';
import { Bugs } from '../game/Bugs';
import { CommitZone } from '../game/CommitZone';
import { AGENT, ARENA, BUGS, COLORS, COMMIT, FEATURES, POWERUPS, ROUND, SCORING, TOKENS, targetFor } from '../game/config';
import { bus } from '../game/events';
import { Features } from '../game/Features';
import { Controls } from '../game/input';
import { PowerUps } from '../game/PowerUps';
import { Tokens } from '../game/Tokens';
import {
  SCENES,
  type AgentId,
  type AgentInfo,
  type GameStartData,
  type MilestoneName,
  type RoundEndPayload,
} from '../game/types';
import { net } from '../net';
import { Hud } from '../ui/Hud';

type Phase = 'kickoff' | 'sprint' | 'over';

export class GameScene extends Phaser.Scene {
  private agents: Agent[] = [];
  private controls!: Controls;
  private tokens!: Tokens;
  private zone!: CommitZone;
  private bugs!: Bugs;
  private features!: Features;
  private powerUps!: PowerUps;

  private phase: Phase = 'kickoff';
  /** Seconds since kickoff began. */
  private clock = 0;
  /** Seconds since the sprint began. */
  private elapsed = 0;
  private progress = 0;
  private target = 0;
  private reached = new Set<MilestoneName>();
  private crunch = false;
  private reviewed = false;

  /** Pairs currently touching ("1:2"), to fire collide only when contact starts. */
  private readonly touching = new Set<string>();
  /** Last collide event time per pair, for AGENT.collideBanterCooldown. */
  private readonly lastCollide = new Map<string, number>();
  /** Last agentState sent per agent, to emit only on change. */
  private readonly lastState = new Map<AgentId, string>();

  constructor() {
    super(SCENES.game);
  }

  create(data: GameStartData): void {
    this.agents = [];
    this.touching.clear();
    this.lastCollide.clear();
    this.lastState.clear();
    this.reached = new Set();
    this.phase = 'kickoff';
    this.clock = 0;
    this.elapsed = 0;
    this.progress = 0;
    this.crunch = false;
    this.reviewed = false;
    this.target = targetFor(data.keyboard ? SCORING.keyboardPlayers : data.agents.length);

    this.drawArena();
    this.controls = new Controls(this, data.keyboard);
    this.zone = new CommitZone(this);
    this.tokens = new Tokens(this, (x, y) => this.zone.contains(x, y, TOKENS.radius));
    this.bugs = new Bugs(this, this.zone, {
      onHit: (agent) => this.onHit(agent),
      onSquash: (agent) => this.onSquash(agent),
    });
    for (const info of data.agents) this.addAgent(info);
    this.tokens.fill(this.agents);

    this.features = new Features(this);
    this.powerUps = new PowerUps(this, (view, kind) => {
      const agent = this.agentById(view.id);
      if (agent) agent.powerups[kind] = POWERUPS.effect;
    });
    new Hud(this);
    new Banter(this, (id) => this.agentById(id), () => this.agents);

    if (!data.keyboard) {
      const off = net.on('playerJoined', (p) => {
        if (this.phase !== 'over' && !this.agentById(p.id)) this.addAgent(p);
      });
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
    }

    bus.emit('roundStart', { agents: data.agents });
    this.emitProgress();

    // Dev builds only: expose state for bot playtests (balance tuning).
    if (import.meta.env.MODE !== 'production') (window as unknown as { contextRush?: GameScene }).contextRush = this;
  }

  update(_time: number, deltaMs: number): void {
    if (this.phase === 'over') return;
    const dt = Math.min(deltaMs / 1000, 0.05);
    this.clock += dt;

    if (this.phase === 'kickoff') {
      const remaining = ROUND.kickoff - this.clock;
      if (remaining > 0) {
        // Agents wait during kickoff; reading keeps the action edge in sync (no dash from the start press).
        for (const agent of this.agents) this.controls.read(agent.id);
        bus.emit('timer', { phase: 'kickoff', remaining });
        this.renderAll();
        return;
      }
      this.phase = 'sprint';
    }

    this.elapsed += dt;
    const remaining = Math.max(0, ROUND.sprint - this.elapsed);
    bus.emit('timer', { phase: 'sprint', remaining });
    this.roundEvents(remaining);

    // Agents: input, dash, movement.
    for (const agent of this.agents) {
      const input = this.controls.read(agent.id);
      agent.tick(dt);
      if (input.actionPressed) agent.tryDash(input.dx, input.dy);
      agent.move(input.dx, input.dy, dt);
    }
    separateAgents(this.agents, this.touching, (a, b) => this.onCollide(a, b));

    this.tokens.update(dt, this.agents);
    this.bugs.update(dt, this.elapsed, this.agents);
    this.addProgress(this.zone.update(dt, this.agents));

    const shipped = this.features.update(dt, this.elapsed, this.agents, this.agents.length);
    if (shipped) {
      for (const id of shipped.agentIds) {
        const agent = this.agentById(id);
        if (agent) agent.stats.featuresShipped += 1;
      }
      this.addProgress(FEATURES.progress);
      bus.emit('featureShipped', shipped);
    }
    this.powerUps.update(dt, this.elapsed, this.agents);

    this.renderAll();
    for (const agent of this.agents) this.emitAgentState(agent);

    if (remaining <= 0) this.endRound();
  }

  /** Snapshot for bot playtests (dev builds only). */
  debugState(): object {
    return {
      phase: this.phase,
      remaining: ROUND.sprint - this.elapsed,
      progress: this.progress,
      target: this.target,
      zone: { x: this.zone.x, y: this.zone.y, r: this.zone.radius },
      agents: this.agents.map((a) => ({ id: a.id, x: a.x, y: a.y, r: a.radius, carried: a.carried, dashReady: a.dashReady, stats: a.stats })),
      tokens: this.tokens.positions(),
      bugs: this.bugs.positions(),
    };
  }

  agentById(id: AgentId): Agent | undefined {
    return this.agents.find((a) => a.id === id);
  }

  /** Timed sprint events: code review and deadline crunch. */
  private roundEvents(remaining: number): void {
    if (!this.reviewed && this.elapsed >= COMMIT.codeReviewAt) {
      this.reviewed = true;
      this.zone.startReview();
    }
    if (!this.crunch && remaining <= ROUND.crunchLast) {
      this.crunch = true;
      this.zone.crunch = true;
      bus.emit('crunch', {});
    }
  }

  private renderAll(): void {
    this.zone.render();
    this.tokens.render();
    this.bugs.render();
    for (const agent of this.agents) agent.render();
  }

  private addAgent(info: AgentInfo): void {
    const p = spawnPoint(info.id);
    this.agents.push(new Agent(this, info, p.x, p.y));
    this.agents.sort((a, b) => a.id - b.id);
  }

  /** Hallucination: drop half of the carried tokens, become invulnerable for a while. */
  private onHit(agent: Agent): void {
    const dropped = Math.floor(agent.carried / 2);
    agent.carried -= dropped;
    agent.stats.tokensDropped += dropped;
    agent.invulnerable = AGENT.invulnerableTime;
    this.tokens.drop(agent.x, agent.y, dropped, agent.id);
    bus.emit('hit', { agentId: agent.id, dropped });
  }

  private onSquash(agent: Agent): void {
    agent.stats.bugsSquashed += 1;
    this.addProgress(BUGS.squashProgress);
    bus.emit('squash', { agentId: agent.id });
  }

  private onCollide(a: Agent, b: Agent): void {
    const key = `${a.id}:${b.id}`;
    const last = this.lastCollide.get(key);
    if (last !== undefined && this.clock - last < AGENT.collideBanterCooldown) return;
    this.lastCollide.set(key, this.clock);
    bus.emit('collide', { agentA: a.id, agentB: b.id });
  }

  private addProgress(points: number): void {
    if (points <= 0) return;
    this.progress += points;
    this.emitProgress();
    for (const m of SCORING.milestones) {
      if (!this.reached.has(m.name) && this.progress >= m.fraction * this.target) {
        this.reached.add(m.name);
        bus.emit('milestone', { name: m.name });
      }
    }
  }

  private emitProgress(): void {
    bus.emit('progress', { value: this.progress, target: this.target });
  }

  private emitAgentState(agent: Agent): void {
    const key = `${agent.carried}|${agent.dashReady}`;
    if (this.lastState.get(agent.id) === key) return;
    this.lastState.set(agent.id, key);
    bus.emit('agentState', { agentId: agent.id, carried: agent.carried, max: AGENT.contextLimit, dashReady: agent.dashReady });
  }

  /** Sprint over: carried tokens are lost, only committed tokens count. */
  private endRound(): void {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.zone.finishAll(this.agents);
    const result: RoundEndPayload = {
      agents: this.agents.map((a) => ({ id: a.id, name: a.name, color: a.color, stats: { ...a.stats } })),
      progress: this.progress,
      target: this.target,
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
