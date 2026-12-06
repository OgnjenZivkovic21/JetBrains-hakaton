/*
 * Singularity mode (experiment): team PvP. KICKOFF -> FIGHT (60 s) -> roundEnd -> ArenaResultScene.
 * Two teams collect tokens and bring them to the shared commit zone at the top center: every token
 * committed is one point for the team. Both teams in the zone at once = merge conflict, nobody commits.
 * The zone has grip; everywhere else the balls slide a lot. Dashing into an enemy costs it HP and knocks tokens out of it
 * towards the attacker; the lower its HP, the more tokens fly and the bigger the knockback.
 * Hallucination fields stun whoever enters them (no healing). Movement slides a little.
 * Talks to UI / banter / net only through the event bus.
 */
import Phaser from 'phaser';
import { arenaAwards } from '../arenaAwards';
import { Banter } from '../banter';
import { ArenaField } from '../game/ArenaField';
import { Agent, separateAgents } from '../game/Agent';
import { AGENT, ARENA, COLORS, PASSIVES, SINGULARITY } from '../game/config';
import { SpeechBubble } from '../ui/SpeechBubble';
import { currentMatchup } from '../game/matchup';
import { orbTexture } from '../ui/orb';
import { bus } from '../game/events';
import { CommitPad } from '../game/CommitPad';
import { HallucinationFields } from '../game/HallucinationFields';
import { Controls } from '../game/input';
import { Tokens } from '../game/Tokens';
import { SCENES, type AgentId, type AgentInfo, type GameStartData, type RoundEndPayload } from '../game/types';
import { net } from '../net';
import { ArenaHud } from '../ui/ArenaHud';
import { teamFor } from '../../shared/characters';

type Phase = 'kickoff' | 'fight' | 'over';
const S = SINGULARITY;

/** Spawn point of an agent: its team side, spread vertically by slot. */
export function basePoint(id: AgentId): { x: number; y: number } {
  const base = S.bases[teamFor(id)];
  const index = Math.floor((id - 1) / 2); // 0, 1, 2 within the team
  const offset = [0, -1, 1][index] ?? 0;
  return {
    x: base.x * ARENA.width,
    y: ARENA.hudHeight + base.y * (ARENA.height - ARENA.hudHeight) + offset * S.baseSpread,
  };
}

export class ArenaScene extends Phaser.Scene {
  private agents: Agent[] = [];
  private controls!: Controls;
  private tokens!: Tokens;
  private pad!: CommitPad;
  private conflict = false;
  private fields!: HallucinationFields;
  private phase: Phase = 'kickoff';
  private clock = 0;
  private elapsed = 0;
  /** This frame's dt, for render-only animation (ball look). */
  private frameDt = 1 / 60;
  private field!: ArenaField;
  private scores: [number, number] = [0, 0];
  private readonly touching = new Set<string>();
  private readonly lastState = new Map<AgentId, string>();
  /** Tokens committed in the current visit to the zone, reported as one `committed` event. */
  private readonly depositing = new Map<AgentId, number>();

  constructor() {
    super(SCENES.arena);
  }

  create(data: GameStartData): void {
    this.agents = [];
    this.touching.clear();
    this.lastState.clear();
    this.depositing.clear();
    this.phase = 'kickoff';
    this.clock = 0;
    this.elapsed = 0;
    this.scores = [0, 0];
    this.conflict = false;

    this.controls = new Controls(this, data.keyboard);
    this.pad = new CommitPad(this);
    // Circuit-board pitch with data flowing into the commit zone.
    this.field = new ArenaField(this, this.pad);
    SpeechBubble.tuning = {
      avoid: { x: this.pad.x, y: this.pad.y, r: this.pad.radius + S.bubbles.avoidMargin },
      visible: S.bubbles.visible,
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      SpeechBubble.tuning = null;
    });
    const avoid = [
      { x: this.pad.x, y: this.pad.y, dist: S.fields.minDistPad },
      ...[0, 1].map((t) => {
        const b = S.bases[t];
        return { x: b.x * ARENA.width, y: ARENA.hudHeight + b.y * (ARENA.height - ARENA.hudHeight), dist: S.fields.minDistBase };
      }),
    ];
    this.fields = new HallucinationFields(this, avoid);
    this.tokens = new Tokens(this, (x, y) => this.pad.blocks(x, y) || this.fields.blocks(x, y));
    this.tokens.extraReach = S.agent.pickupReach;
    this.tokens.chipRadius = S.tokenLook.radius;
    // Knocked-out tokens are free for everyone, the owner included.
    this.tokens.ownerLock = 0;
    for (const info of data.agents) this.addAgent(info);
    this.tokens.fill(this.agents);

    new ArenaHud(this, (id) => this.agentById(id));
    new Banter(this, (id) => this.agentById(id), () => this.agents);

    if (!data.keyboard) {
      const off = net.on('playerJoined', (p) => {
        if (this.phase !== 'over' && !this.agentById(p.id)) this.addAgent(p);
      });
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
    }

    bus.emit('roundStart', { agents: data.agents });
    if (import.meta.env.MODE !== 'production') (window as unknown as { singularity?: ArenaScene }).singularity = this;
  }

  update(_time: number, deltaMs: number): void {
    if (this.phase === 'over') return;
    const dt = Math.min(deltaMs / 1000, 0.05);
    this.frameDt = dt;
    this.clock += dt;

    if (this.phase === 'kickoff') {
      const remaining = S.kickoff - this.clock;
      if (remaining > 0) {
        for (const agent of this.agents) this.controls.read(agent.id);
        bus.emit('timer', { phase: 'kickoff', remaining });
        this.renderAll();
        return;
      }
      this.phase = 'fight';
    }

    this.elapsed += dt;
    const remaining = Math.max(0, S.round - this.elapsed);
    bus.emit('timer', { phase: 'sprint', remaining });

    for (const agent of this.agents) {
      const input = this.controls.read(agent.id);
      const wasStunned = agent.stun > 0;
      agent.tick(dt);
      if (wasStunned && agent.stun <= 0) this.recover(agent);
      if (input.actionPressed && agent.stun <= 0 && !agent.held) agent.tryDash(input.dx, input.dy);
      // Grip inside the commit zone, ice everywhere else.
      agent.slide = this.pad.contains(agent) ? S.pad.slide : S.movement.slide;
      agent.move(input.dx, input.dy, dt);
    }
    this.dashHits();
    separateAgents(this.agents, this.touching, () => undefined);

    this.tokens.update(dt, this.agents.filter((a) => a.stun <= 0));
    for (const agent of this.fields.update(dt, this.elapsed, this.agents)) this.stun(agent);
    this.deposit(dt);
    if (this.pad.conflict !== this.conflict) {
      this.conflict = this.pad.conflict;
      bus.emit('mergeConflict', { active: this.conflict });
    }

    this.renderAll();
    for (const agent of this.agents) this.emitAgentState(agent);
    if (remaining <= 0) this.endRound();
  }

  agentById(id: AgentId): Agent | undefined {
    return this.agents.find((a) => a.id === id);
  }

  /** Snapshot for bot playtests (dev builds only). */
  debugState(): object {
    return {
      phase: this.phase,
      remaining: S.round - this.elapsed,
      scores: this.scores,
      agents: this.agents.map((a) => ({
        id: a.id, team: a.team, x: a.x, y: a.y, r: a.radius, hp: a.hp, carried: a.carried,
        stun: a.stun, vx: a.vx, vy: a.vy, dashReady: a.dashReady, pvp: a.pvp,
      })),
      tokens: this.tokens.positions(),
    };
  }

  private addAgent(info: AgentInfo): void {
    const p = basePoint(info.id);
    const agent = new Agent(this, info, p.x, p.y);
    agent.vitals = true;
    agent.arena = true;
    agent.useArenaText();
    agent.slide = S.movement.slide;
    agent.team = teamFor(info.id);
    agent.passive = PASSIVES[currentMatchup()[agent.team].key];
    agent.pvp.team = agent.team;
    this.agents.push(agent);
    this.agents.sort((a, b) => a.id - b.id);
  }

  /** A dashing agent that touches an enemy hits it once per dash. Stunned enemies can be hit too. */
  private dashHits(): void {
    const H = S.hp;
    const K = S.knockback;
    for (const attacker of this.agents) {
      if (!attacker.dashing) continue;
      for (const victim of this.agents) {
        if (victim === attacker || victim.held || attacker.dashVictims.has(victim.id)) continue;
        const dx = victim.x - attacker.x;
        const dy = victim.y - attacker.y;
        const d = Math.hypot(dx, dy);
        if (d > attacker.radius + victim.radius + S.hp.dashReach) continue;
        if (victim.team === attacker.team) {
          this.teammateBump(attacker, victim, dx, dy, d);
          continue;
        }
        if (victim.invulnerable > 0 || victim.hitImmunity > 0) continue;

        attacker.dashVictims.add(victim.id);
        victim.hitImmunity = H.hitImmunity;
        victim.hp = Math.max(0, victim.hp - H.dashDamage);
        victim.flash(0xff4d4d, S.ball.flash.hit);
        const missing = 1 - victim.hp / H.max;

        // The two fly apart: victim mostly along the contact normal (bent a bit with the dash),
        // attacker straight back with a fixed recoil.
        const dir = attacker.dashDir;
        const nx = d > 0.001 ? dx / d : dir.x;
        const ny = d > 0.001 ? dy / d : dir.y;
        let kx = nx * 0.7 + dir.x * 0.3;
        let ky = ny * 0.7 + dir.y * 0.3;
        const len = Math.hypot(kx, ky) || 1;
        kx /= len;
        ky /= len;
        const power = K.base * (1 + K.lowHpBonus * missing) * (attacker.passive?.knockback ?? 1);
        victim.knock(kx * power, ky * power);
        attacker.dashTime = 0;
        attacker.dashCooldown = Math.max(0, attacker.dashCooldown - (attacker.passive?.dashRefund ?? 0));
        attacker.vx = 0;
        attacker.vy = 0;
        attacker.knockX = 0;
        attacker.knockY = 0;
        attacker.knock(-nx * K.attackerRecoil, -ny * K.attackerRecoil);
        victim.impact(-kx, -ky, power + 300);
        attacker.impact(nx, ny, power);

        const spilled = this.spill(victim, missing);
        attacker.pvp.dashHits += 1;
        attacker.pvp.spilled += spilled;
        this.cameras.main.shake(90, 0.004 + 0.006 * missing);
        bus.emit('dashHit', { attacker: attacker.id, victim: victim.id, hp: victim.hp, spilled });
        bus.emit('squash', { agentId: attacker.id });
        if (spilled > 0) bus.emit('hit', { agentId: victim.id, dropped: spilled });
      }
    }
  }

  /** Dashing into a teammate: no damage, both bounce apart a little. */
  private teammateBump(attacker: Agent, mate: Agent, dx: number, dy: number, d: number): void {
    const dir = attacker.dashDir;
    const nx = d > 0.001 ? dx / d : dir.x;
    const ny = d > 0.001 ? dy / d : dir.y;
    const v = S.knockback.teammateBounce;
    attacker.dashVictims.add(mate.id);
    attacker.dashTime = 0;
    attacker.vx = attacker.vy = 0;
    attacker.knock(-nx * v, -ny * v);
    mate.knock(nx * v, ny * v);
    attacker.impact(nx, ny, v * 2);
    mate.impact(-nx, -ny, v * 2);
  }

  /** Knocks a share of the victim's tokens out onto the floor. Lower HP spills a bigger share. */
  private spill(victim: Agent, missing: number): number {
    const P = S.spill;
    if (victim.carried <= 0) return 0;
    const share = P.base + P.lowHpBonus * missing;
    const count = Math.min(victim.carried, Math.max(P.min, Math.round(victim.carried * share)));
    // IntelliJ passive: a share of the knocked-out tokens flies straight back into the ball.
    const back = Math.round(count * (victim.passive?.keepBack ?? 0));
    if (back > 0) this.flyBack(victim, back);
    victim.carried -= count - back;
    victim.stats.tokensDropped += count - back;
    // Burst out on the floor all around the victim: anyone can grab them once they land.
    if (count - back > 0) this.tokens.scatter(victim.x, victim.y, count - back, victim.id, P.minDist, P.maxDist, P.flight);
    return count - back;
  }

  /** Tokens pop out of the ball and fall back into it (visual only; they were never dropped). */
  private flyBack(agent: Agent, count: number): void {
    const B = S.spill.flyBack;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const out = B.out + Math.random() * B.jitter;
      const ox = Math.cos(angle) * out;
      const oy = Math.sin(angle) * out;
      const orb = this.add.image(agent.x, agent.y, orbTexture(this)).setTint(COLORS.droppedToken).setDepth(12);
      const state = { t: 0 };
      this.tweens.add({
        targets: state,
        t: 1,
        duration: B.duration * 1000,
        delay: i * B.stagger * 1000,
        onUpdate: () => {
          // out and back: the offset grows then shrinks while following the ball
          const k = Math.sin(state.t * Math.PI);
          orb.setPosition(agent.x + ox * k, agent.y + oy * k - B.hop * k);
          orb.setScale(0.7 + 0.3 * k);
        },
        onComplete: () => orb.destroy(),
      });
    }
  }

  /** Entered a hallucination field: stunned and shaking (HP is not restored). */
  private stun(agent: Agent): void {
    agent.stunFor(S.fields.stun * (agent.passive?.stun ?? 1));
    agent.pvp.falls += 1;
    bus.emit('fieldStun', { agentId: agent.id });
    // Secret ending: hallucinate often enough and the developer gives up.
    if (agent.pvp.falls >= S.secretWin.falls) this.endRound(agent);
  }

  /** Stun over: a short immunity so the ball can walk away (hallucinations don't heal). */
  private recover(agent: Agent): void {
    agent.fieldImmune = S.fields.immunity;
  }

  /** Commit zone: tokens become team points, one per token (frozen during a merge conflict). */
  private deposit(dt: number): void {
    const done = new Set(this.depositing.keys());
    for (const { agent, amount } of this.pad.update(dt, this.agents)) {
      done.delete(agent.id);
      this.depositing.set(agent.id, (this.depositing.get(agent.id) ?? 0) + amount);
      agent.stats.committed += amount;
      agent.flash(0x21d789, S.ball.flash.commit);
      agent.pvp.committed += amount;
      this.scores[agent.team] += amount;
      bus.emit('teamScore', { scores: [this.scores[0], this.scores[1]], team: agent.team, points: amount, agentId: agent.id });
    }
    // Agents that stopped depositing this frame report the whole visit once (banter, phone buzz, feed).
    for (const id of done) {
      const agent = this.agentById(id);
      if (agent && this.pad.contains(agent) && agent.carried > 0 && agent.stun <= 0 && !this.pad.conflict) continue;
      const amount = this.depositing.get(id) ?? 0;
      this.depositing.delete(id);
      if (amount > 0) bus.emit('committed', { agentId: id, amount });
    }
  }

  private renderAll(): void {
    this.field.update(this.frameDt);
    this.pad.render();
    this.fields.render();
    this.tokens.render();
    for (const agent of this.agents) agent.render(this.frameDt);
  }

  private emitAgentState(agent: Agent): void {
    const key = `${agent.carried}|${agent.dashReady}`;
    if (this.lastState.get(agent.id) === key) return;
    this.lastState.set(agent.id, key);
    bus.emit('agentState', { agentId: agent.id, carried: agent.carried, max: AGENT.contextLimit, dashReady: agent.dashReady });
  }

  private endRound(secret?: Agent): void {
    if (this.phase === 'over') return;
    this.phase = 'over';
    for (const [id, amount] of this.depositing) if (amount > 0) bus.emit('committed', { agentId: id, amount });
    this.depositing.clear();
    const [a, b] = this.scores;
    const agents = this.agents.map((ag) => ({
      id: ag.id,
      name: ag.name,
      color: ag.color,
      stats: { ...ag.stats },
      pvp: { ...ag.pvp },
    }));
    const result: RoundEndPayload = {
      agents,
      progress: 0,
      target: 0,
      teams: secret
        ? { scores: [a, b], winner: secret.team, secret: { agentId: secret.id, name: secret.name, falls: secret.pvp.falls } }
        : { scores: [a, b], winner: a === b ? null : a > b ? 0 : 1 },
      awards: arenaAwards(agents),
    };
    bus.emit('roundEnd', result);
    this.scene.start(SCENES.arenaResult, result);
  }
}
