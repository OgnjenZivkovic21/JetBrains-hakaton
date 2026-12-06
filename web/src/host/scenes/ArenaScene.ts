/*
 * Singularity mode (experiment): team PvP. KICKOFF -> FIGHT (90 s) -> roundEnd -> ArenaResultScene.
 * Two teams collect tokens and bring them to the shared commit zone at the top center: every token
 * committed is one point for the team. Both teams in the zone at once = merge conflict, nobody commits.
 * The zone has grip; everywhere else the balls slide a lot. Dashing into an enemy costs it HP and knocks tokens out of it
 * towards the attacker; the lower its HP, the more tokens fly and the bigger the knockback.
 * Hallucination fields stun whoever enters them (no healing). Movement slides a little.
 * Talks to UI / banter / net only through the event bus.
 */
import { settings } from '../game/settings';
import { BotBrain, type BotWorld } from '../game/Bot';
import Phaser from 'phaser';
import { arenaAwards } from '../arenaAwards';
import { Banter } from '../banter';
import { ArenaField } from '../game/ArenaField';
import { Agent, separateAgents } from '../game/Agent';
import { AGENT, ARENA, BOUNDS, COLORS, PASSIVES, SINGULARITY } from '../game/config';
import { SpeechBubble } from '../ui/SpeechBubble';
import { currentMatchup } from '../game/matchup';
import { orbTexture } from '../ui/orb';
import { bus } from '../game/events';
import { CommitPad } from '../game/CommitPad';
import { HallucinationFields } from '../game/HallucinationFields';
import { Controls, KEYMAPS } from '../game/input';
import { Tokens } from '../game/Tokens';
import { SCENES, type AgentId, type AgentInfo, type GameStartData, type RoundEndPayload } from '../game/types';
import { net } from '../net';
import { ArenaHud } from '../ui/ArenaHud';
import { Popups } from '../ui/Popups';
import { teamFor } from '../../shared/characters';

type Phase = 'kickoff' | 'fight' | 'over';
const S = SINGULARITY;
const J = SINGULARITY.juice;

/** Spawn point of an agent: its team side, spread vertically by slot. */
export function basePoint(id: AgentId): { x: number; y: number } {
  const base = S.bases[teamFor(id)];
  const index = Math.floor((id - 1) / 2); // 0, 1, 2 within the team
  const offset = [0, -1, 1][index] ?? 0;
  return {
    x: base.x * BOUNDS.width,
    y: BOUNDS.top + base.y * (BOUNDS.height - BOUNDS.top) + offset * S.baseSpread,
  };
}

export class ArenaScene extends Phaser.Scene {
  private agents: Agent[] = [];
  private controls!: Controls;
  private tokens!: Tokens;
  private pad!: CommitPad;
  private conflict = false;
  /** Round length (s), taken from the admin settings when the round starts. */
  private roundLength: number = settings.round;
  /** How long the current merge conflict has lasted (s); at pad.conflict.after everyone is ejected. */
  private conflictTime = 0;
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
  /** Seconds of hit-stop left (the game freezes for a moment on a dash hit). */
  private hitStop = 0;
  /** Last second of the round: slow motion and the camera zooms on the commit zone. */
  private finale = false;
  /** Commit zone task: name, tokens committed into it, tokens needed. */
  private task = { name: '', done: 0, need: 1 };
  /** Task done: the zone moves at this round time (elapsed s), or null. */
  private moveAt: number | null = null;
  private nextSpot = { x: 0, y: 0 };
  /** Commit zone entry of the hallucination fields' keep-away list (moves with the zone). */
  private padAvoid = { x: 0, y: 0, dist: 0 };
  /** Fixed camera for the HUD; the main camera zooms and follows the players. */
  private uiCam!: Phaser.Cameras.Scene2D.Camera;
  /** AI brains of the bot agents. */
  private readonly bots = new Map<AgentId, BotBrain>();

  constructor() {
    super(SCENES.arena);
  }

  create(data: GameStartData): void {
    // only bots (SPACE without phones): a longer show; rounds with players use the admin setting
    const allBots = data.agents.length > 0 && data.agents.every((a) => a.bot);
    this.roundLength = allBots ? S.botRound : settings.round;
    this.agents = [];
    this.touching.clear();
    this.lastState.clear();
    this.depositing.clear();
    this.bots.clear();
    this.moveAt = null;
    this.hitStop = 0;
    this.finale = false;
    this.phase = 'kickoff';
    this.clock = 0;
    this.elapsed = 0;
    this.scores = [0, 0];
    this.conflict = false;

    // Bigger arena than the screen: the camera zooms out to show it all (reset when the scene ends).
    const minZoom = ARENA.width / S.world.width;
    BOUNDS.width = S.world.width;
    BOUNDS.height = Math.round(ARENA.height / minZoom);
    BOUNDS.top = Math.round(ARENA.hudHeight / minZoom);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      BOUNDS.width = ARENA.width;
      BOUNDS.height = ARENA.height;
      BOUNDS.top = ARENA.hudHeight;
    });

    this.controls = new Controls(this, data.keyboard);
    this.pad = new CommitPad(this);
    this.pad.moveTo(BOUNDS.width / 2, (BOUNDS.top + BOUNDS.height) / 2);
    // Circuit-board pitch with data flowing into the commit zone.
    this.field = new ArenaField(this, this.pad);
    SpeechBubble.tuning = {
      avoid: { x: this.pad.x, y: this.pad.y, r: this.pad.radius + S.bubbles.avoidMargin },
      visible: S.bubbles.visible,
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      SpeechBubble.tuning = null;
    });
    this.padAvoid = { x: this.pad.x, y: this.pad.y, dist: S.fields.minDistPad };
    const avoid = [
      this.padAvoid,
      ...[0, 1].map((t) => {
        const b = S.bases[t];
        return { x: b.x * BOUNDS.width, y: BOUNDS.top + b.y * (BOUNDS.height - BOUNDS.top), dist: S.fields.minDistBase };
      }),
    ];
    this.fields = new HallucinationFields(this, avoid);
    this.tokens = new Tokens(this, (x, y) => this.pad.blocks(x, y) || this.fields.blocks(x, y));
    this.tokens.extraReach = S.agent.pickupReach;
    this.tokens.chipRadius = S.tokenLook.radius;
    this.tokens.floorCount = S.world.tokens;
    this.task = { name: '', done: 0, need: 1 };
    this.newTask();
    // Knocked-out tokens are free for everyone, the owner included.
    this.tokens.ownerLock = 0;
    for (const info of data.agents) this.addAgent(info);
    this.tokens.fill(this.agents);

    this.setupCameras();
    new ArenaHud(
      this,
      (id) => this.agentById(id),
      (x, y) => this.worldToScreen(x, y),
    );
    new Banter(this, (id) => this.agentById(id), () => this.agents);
    new Popups(this, (id) => this.agentById(id));

    if (data.keyboard) {
      // All-bot round (no phones): WASD / Shift takes over bot 1, arrows / Enter bot 2.
      const takeOver = (e: KeyboardEvent): void => {
        for (const id of [1, 2]) {
          const keys = Object.values(KEYMAPS[id]);
          if (!keys.includes(e.code) || !this.bots.has(id)) continue;
          this.bots.delete(id);
          this.agentById(id)?.flash(0xffffff, 0.4);
        }
      };
      this.input.keyboard?.on('keydown', takeOver);
    }
    if (!data.keyboard) {
      const off = net.on('playerJoined', (p) => {
        if (this.phase === 'over') return;
        // A phone that joins into a bot's slot takes over from the bot.
        const taken = this.agentById(p.id);
        if (taken && this.bots.has(p.id)) {
          this.bots.delete(p.id);
          taken.destroy();
          this.agents = this.agents.filter((a) => a !== taken);
        }
        if (!this.agentById(p.id)) this.addAgent(p);
      });
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
    }

    bus.emit('roundStart', { agents: data.agents });
    if (import.meta.env.MODE !== 'production') (window as unknown as { singularity?: ArenaScene }).singularity = this;
  }

  update(_time: number, deltaMs: number): void {
    if (this.phase === 'over') return;
    let dt = Math.min(deltaMs / 1000, 0.05);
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

    // Hit-stop: everything holds still for a few frames after a dash hit.
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      this.renderAll();
      return;
    }
    // Finale: the last second plays in slow motion.
    if (this.roundLength - this.elapsed <= J.finale.at) {
      this.finale = true;
      dt *= J.finale.slow;
    }

    this.elapsed += dt;
    const remaining = Math.max(0, this.roundLength - this.elapsed);
    bus.emit('timer', { phase: 'sprint', remaining });

    for (const agent of this.agents) {
      const bot = this.bots.get(agent.id);
      const input = bot ? bot.read(this.botWorld(remaining), dt) : this.controls.read(agent.id);
      const wasStunned = agent.stun > 0;
      agent.tick(dt);
      // Out of combat for a while: HP slowly comes back.
      agent.outOfCombat += dt;
      if (agent.outOfCombat >= S.hp.regen.delay && agent.hp < S.hp.max) {
        agent.hp = Math.min(S.hp.max, agent.hp + S.hp.regen.rate * dt);
      }
      if (wasStunned && agent.stun <= 0) this.recover(agent);
      if (input.actionPressed && agent.stun <= 0 && !agent.held) agent.tryDash(input.dx, input.dy);
      // Grip inside the commit zone, ice everywhere else.
      agent.slide = this.pad.contains(agent) ? S.pad.slide : S.movement.slide;
      agent.move(input.dx, input.dy, dt);
    }
    this.updatePadMove();
    this.dashHits();
    separateAgents(this.agents, this.touching, () => undefined);

    this.tokens.update(dt, this.agents.filter((a) => a.stun <= 0));
    for (const agent of this.fields.update(dt, this.elapsed, this.agents)) this.stun(agent);
    this.deposit(dt);
    if (this.pad.conflict !== this.conflict) {
      this.conflict = this.pad.conflict;
      this.conflictTime = 0;
      bus.emit('mergeConflict', { active: this.conflict });
    }
    if (this.conflict) {
      this.conflictTime += dt;
      if (this.conflictTime >= S.pad.conflict.after) {
        this.conflictTime = 0;
        this.ejectFromPad();
      }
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
      remaining: this.roundLength - this.elapsed,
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
    if (info.bot) this.bots.set(agent.id, new BotBrain(agent));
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
        victim.outOfCombat = 0;
        attacker.outOfCombat = 0;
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
        bus.emit('dashHit', { attacker: attacker.id, victim: victim.id, hp: victim.hp, spilled });
        // Game feel: freeze for a moment, then a camera kick that grows with the tokens knocked out.
        this.hitStop = J.hitStop;
        const sh = J.shake;
        this.cameras.main.shake(Math.min(sh.max, sh.base + sh.perToken * spilled), sh.intensity);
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
    if (settings.secretEnding && agent.pvp.falls >= S.secretWin.falls) this.endRound(agent);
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
      this.progressTask(amount, agent);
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

  // ---------- commit zone moves ----------

  /** A long merge conflict: everyone in the zone is knocked out of it, away from its center. */
  private ejectFromPad(): void {
    const v = S.pad.conflict.knock;
    for (const agent of this.agents) {
      if (agent.held || !this.pad.contains(agent)) continue;
      let dx = agent.x - this.pad.x;
      let dy = agent.y - this.pad.y;
      const d = Math.hypot(dx, dy);
      if (d < 1) {
        const a = Math.random() * Math.PI * 2;
        dx = Math.cos(a);
        dy = Math.sin(a);
      } else {
        dx /= d;
        dy /= d;
      }
      agent.dashTime = 0;
      agent.vx = agent.vy = 0;
      agent.knock(dx * v, dy * v);
      agent.impact(-dx, -dy, v);
      agent.flash(0xff4d4d, S.ball.flash.hit);
    }
    this.cameras.main.shake(200, 0.008);
  }

  /** A new random task for the zone (not the same name twice in a row). */
  private newTask(): void {
    const T = S.pad.task;
    const names = T.names.filter((n) => n !== this.task.name);
    this.task = {
      name: names[Math.floor(Math.random() * names.length)],
      done: 0,
      need: Phaser.Math.Between(T.min, T.max),
    };
    this.pad.setTask(this.task.name, 0, this.task.need);
    bus.emit('commitTask', { name: this.task.name, need: this.task.need, done: false });
  }

  /** Committed tokens (any team) count toward the task; when it is done the zone's next spot is announced. */
  private progressTask(amount: number, agent: Agent): void {
    if (this.moveAt !== null) return;
    this.task.done += amount;
    this.pad.setTask(this.task.name, this.task.done, this.task.need);
    if (this.task.done < this.task.need) return;
    this.moveAt = this.elapsed + S.pad.move.warn;
    this.nextSpot = this.pickPadSpot();
    this.pad.announce(this.nextSpot.x, this.nextSpot.y);
    // The team that closes the task gets bonus points (they fly from the finisher like commits).
    const bonus = J.task.bonus;
    this.scores[agent.team] += bonus;
    bus.emit('commitTask', { name: this.task.name, need: this.task.need, done: true, team: agent.team, agentId: agent.id });
    bus.emit('teamScore', { scores: [this.scores[0], this.scores[1]], team: agent.team, points: bonus, agentId: agent.id });
  }

  /** Task done: after the announcement the zone moves and gets a new task. */
  private updatePadMove(): void {
    if (this.moveAt !== null && this.elapsed >= this.moveAt) {
      this.moveAt = null;
      const { x, y } = this.nextSpot;
      this.pad.moveTo(x, y);
      this.field.setPad(this.pad);
      this.padAvoid.x = x;
      this.padAvoid.y = y;
      this.fields.clearNear(x, y, this.pad.radius + S.fields.radius + 10);
      this.tokens.evict(this.agents);
      if (SpeechBubble.tuning) SpeechBubble.tuning = { ...SpeechBubble.tuning, avoid: { x, y, r: this.pad.radius + S.bubbles.avoidMargin } };
      this.cameras.main.shake(180, 0.004);
      this.newTask();
    }
  }

  /** A random spot for the zone inside what the camera shows now (under the HUD), away from where it is. */
  private pickPadSpot(): { x: number; y: number } {
    const M = S.pad.move;
    const view = this.cameras.main.worldView;
    const r = this.pad.radius + M.margin;
    const hud = ARENA.hudHeight / this.cameras.main.zoom;
    const x0 = Math.max(view.x, 0) + r;
    const x1 = Math.min(view.right, BOUNDS.width) - r;
    const y0 = Math.max(view.y + hud, BOUNDS.top) + r;
    const y1 = Math.min(view.bottom, BOUNDS.height) - r;
    let best = { x: BOUNDS.width / 2, y: (BOUNDS.top + BOUNDS.height) / 2 };
    let bestDist = -1;
    for (let i = 0; i < 30; i++) {
      const x = x1 > x0 ? Phaser.Math.FloatBetween(x0, x1) : (x0 + x1) / 2;
      const y = y1 > y0 ? Phaser.Math.FloatBetween(y0, y1) : (y0 + y1) / 2;
      const d = Math.hypot(x - this.pad.x, y - this.pad.y);
      if (d >= M.minDist) return { x, y };
      if (d > bestDist) {
        bestDist = d;
        best = { x, y };
      }
    }
    return best;
  }

  // ---------- broadcast camera ----------

  /** Main camera zooms on the play; a second, fixed camera draws the HUD (depth >= hudDepth). */
  private setupCameras(): void {
    const main = this.cameras.main;
    main.setBounds(0, 0, BOUNDS.width, BOUNDS.height).setZoom(ARENA.width / BOUNDS.width);
    main.centerOn(BOUNDS.width / 2, BOUNDS.height / 2);
    this.uiCam = this.cameras.add(0, 0, ARENA.width, ARENA.height);
    const split = (): void => {
      for (const obj of this.children.list) {
        const depth = (obj as unknown as { depth?: number }).depth ?? 0;
        obj.cameraFilter = depth >= S.camera.hudDepth ? main.id : this.uiCam.id;
      }
    };
    this.events.on(Phaser.Scenes.Events.PRE_RENDER, split);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.events.off(Phaser.Scenes.Events.PRE_RENDER, split));
  }

  /** Normal size while the balls are close together, zooming out to the whole arena as they spread (smoothed). */
  private updateCamera(dt: number): void {
    const C = S.camera;
    const cam = this.cameras.main;
    const live = this.agents;
    if (live.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const a of live) {
      minX = Math.min(minX, a.x);
      maxX = Math.max(maxX, a.x);
      minY = Math.min(minY, a.y);
      maxY = Math.max(maxY, a.y);
    }
    const w = maxX - minX + C.margin * 2;
    const h = maxY - minY + C.margin * 2;
    // zoom 1 when they fit at normal size; less (zoomed out) as they spread, down to the whole arena
    const playH = ARENA.height - ARENA.hudHeight;
    const minZoom = ARENA.width / BOUNDS.width;
    let want = Phaser.Math.Clamp(Math.min(ARENA.width / w, playH / h), minZoom, C.maxZoom);
    // finale: zoom on the commit zone
    if (this.finale) want = J.finale.zoom;
    const rate = this.finale ? C.zoomLerp * 2.5 : C.zoomLerp;
    const zoom = cam.zoom + (want - cam.zoom) * Math.min(1, rate * dt);
    cam.setZoom(zoom);
    // center on the players (or the zone in the finale), keeping them under the HUD strip
    const cx = this.finale ? this.pad.x : (minX + maxX) / 2;
    const cy = (this.finale ? this.pad.y : (minY + maxY) / 2) - ARENA.hudHeight / (2 * zoom);
    const mid = cam.midPoint;
    const k = Math.min(1, (this.finale ? C.panLerp * 2.5 : C.panLerp) * dt);
    cam.centerOn(mid.x + (cx - mid.x) * k, mid.y + (cy - mid.y) * k);
  }

  /** World position -> screen position under the zooming main camera. */
  worldToScreen(x: number, y: number): { x: number; y: number } {
    const cam = this.cameras.main;
    const view = cam.worldView;
    return { x: (x - view.x) * cam.zoom, y: (y - view.y) * cam.zoom };
  }

  /** What the bots can see this frame. */
  private botWorld(timeLeft: number): BotWorld {
    return {
      agents: this.agents,
      tokens: this.tokens.positions(),
      pad: this.pad,
      hazards: this.fields.zones(),
      timeLeft,
    };
  }

  private renderAll(): void {
    this.updateCamera(this.frameDt);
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
    // No secret ending this round: tease it first (ask at the booth), then the result.
    const tease = S.teaser.enabled && settings.secretEnding && !secret;
    this.scene.start(tease ? SCENES.teaser : SCENES.arenaResult, result);
  }
}
