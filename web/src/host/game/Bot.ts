/*
 * Singularity mode bots: a utility AI that plays like a sensible player.
 * Every think tick (~8 times a second) it scores what pays off most right now:
 *   collect  - the best token cluster, weighed by distance, enemy threat and hallucination fields
 *   commit   - go to the commit zone; more urgent with more tokens and as the clock runs out
 *   attack   - dash an enemy who carries tokens (low HP spills more) or who blocks the zone
 *   contest  - push enemies out of the zone in a merge conflict
 * and steers there with lead for the sliding movement, around hallucination fields and walls.
 * Teammates are never dashed; carrying many tokens near a ready enemy makes it keep its distance.
 * Bots are tuned for the show more than for winning: each has a random style (brawler / hoarder /
 * balanced), fights even for no tokens, backs off and circles while its dash recharges and then
 * charges in from range (big collisions), and wanders instead of camping the commit zone.
 * It returns the same ControlState as a phone or the keyboard, so the scene treats bots like players.
 */
import { BOUNDS, DASH, SINGULARITY } from './config';
import type { Agent } from './Agent';
import type { ControlState } from './input';

const B = SINGULARITY.bots;
const S = SINGULARITY;

export interface BotWorld {
  agents: readonly Agent[];
  /** Tokens that can be picked up now (floor + landed dropped tokens). */
  tokens: readonly { x: number; y: number }[];
  pad: { x: number; y: number; radius: number; conflict: boolean; contains(a: { x: number; y: number }): boolean };
  /** Hallucination fields (active = can catch). */
  hazards: readonly { x: number; y: number; r: number; active: boolean }[];
  timeLeft: number;
}

type Mode = 'collect' | 'commit' | 'attack' | 'contest' | 'idle';

export class BotBrain {
  private think = Math.random() * B.thinkEvery;
  private mode: Mode = 'idle';
  private goal = { x: 0, y: 0 };
  private target: Agent | null = null;
  /** Small per-bot personality so bots don't move in lockstep. */
  private readonly greed = 0.85 + Math.random() * 0.3;
  /** Play style for this round (score multipliers). */
  private readonly style = B.styles[Math.floor(Math.random() * B.styles.length)];
  /** Seconds left of pulling away after a dash at a target. */
  private retreat = 0;
  /** Which way this bot circles a target while its dash recharges. */
  private readonly orbitDir = Math.random() < 0.5 ? -1 : 1;

  constructor(private readonly me: Agent) {}

  read(world: BotWorld, dt: number): ControlState {
    const me = this.me;
    if (me.stun > 0 || me.held) return { dx: 0, dy: 0, actionPressed: false };
    this.think -= dt;
    if (this.think <= 0) {
      this.think = B.thinkEvery * (0.8 + Math.random() * 0.4);
      this.plan(world);
    }
    if (this.target && (this.target.stun > 0 || this.target.held)) this.target = null;
    this.retreat = Math.max(0, this.retreat - dt);
    if ((this.mode === 'attack' || this.mode === 'contest') && this.target) this.goal = this.windUp(this.target);

    const inPad = world.pad.contains(me);
    // Merge conflict while we sit in the zone: push the nearest enemy out instead of waiting.
    if (world.pad.conflict && inPad && me.carried > 0 && this.mode !== 'attack' && this.mode !== 'contest') {
      const rival = nearest(me, world.agents.filter((a) => a.team !== me.team && !a.held && a.stun <= 0 && world.pad.contains(a)));
      if (rival) {
        this.mode = 'contest';
        this.target = rival;
        this.goal = lead(rival, B.leadTime);
      }
    }
    // Staying in the zone to commit: stand still (the zone has grip).
    if (this.mode === 'commit' && inPad && !world.pad.conflict) {
      const back = toward(me.x, me.y, world.pad.x, world.pad.y);
      const deep = Math.hypot(me.x - world.pad.x, me.y - world.pad.y) < world.pad.radius * 0.45;
      return { dx: deep ? 0 : back.x * 0.6, dy: deep ? 0 : back.y * 0.6, actionPressed: this.defendDash(world) };
    }

    const dir = this.steer(world);
    const dash = this.wantsDash(world, dir);
    if (dash && (this.mode === 'attack' || this.mode === 'contest')) this.retreat = DASH.duration + B.retreat;
    // charging a target: full stick for a hard hit
    const scale = this.target && me.dashReady && this.retreat <= 0 ? 1 : B.inputScale;
    return { dx: dir.x * scale, dy: dir.y * scale, actionPressed: dash };
  }

  /** Where to go while fighting `t`: pull away after a dash, circle at range while recharging, else charge. */
  private windUp(t: Agent): { x: number; y: number } {
    const me = this.me;
    const away = toward(t.x, t.y, me.x, me.y);
    if (this.retreat > 0) return { x: me.x + away.x * 200, y: me.y + away.y * 200 };
    if (me.dashReady) return lead(t, B.leadTime);
    // recharging: hold a spot at standoff range, sliding around the target
    const r = this.dashRange() * B.standoff;
    const a = Math.atan2(away.y, away.x) + this.orbitDir * B.orbit * 0.35;
    return { x: t.x + Math.cos(a) * r, y: t.y + Math.sin(a) * r };
  }

  // ---------- deciding ----------

  private plan(w: BotWorld): void {
    const me = this.me;
    const enemies = w.agents.filter((a) => a.team !== me.team && a.stun <= 0 && !a.held);
    const padDist = Math.max(0, Math.hypot(me.x - w.pad.x, me.y - w.pad.y) - w.pad.radius * 0.5);

    // commit: tokens are worth nothing until committed; urgent when time is short
    const travel = padDist / me.speed;
    const needed = travel + me.carried / S.pad.drainRate + B.safety;
    const late = w.timeLeft < needed + 2;
    const threat = this.threat(enemies);
    const commitAt = B.commitAt * this.greed * this.style.commitAt;
    let commit = me.carried > 0 ? (me.carried * B.commitWeight * this.style.commit * (1 + threat)) / (1 + padDist / 400) : 0;
    if (me.carried >= commitAt) commit *= 1.6;
    if (late && me.carried > 0) commit *= 6;

    // contest: enemies sitting in the zone while we (or a teammate) want to commit
    const inPadEnemies = enemies.filter((e) => w.pad.contains(e));
    // what our side wants to commit: our own tokens and teammates' already near the zone
    const teamCarry = w.agents
      .filter((a) => a.team === me.team && (a === me || Math.hypot(a.x - w.pad.x, a.y - w.pad.y) < w.pad.radius * 1.6))
      .reduce((s, a) => s + a.carried, 0);
    let contest = 0;
    let contestTarget: Agent | null = null;
    // a conflict blocks our commits: breaking it is worth what we (and teammates in the zone) carry
    const blocked = w.pad.conflict && w.agents.some((a) => a.team === me.team && a.carried > 0 && w.pad.contains(a));
    for (const e of inPadEnemies) {
      const d = Math.hypot(e.x - me.x, e.y - me.y);
      const u = ((e.carried + teamCarry) * B.contestWeight * (blocked ? B.conflictBoost : 1)) / (1 + d / 300);
      if (u > contest) {
        contest = u;
        contestTarget = e;
      }
    }

    // attack: expected tokens knocked out (they land near the victim, we can grab them)
    let attack = 0;
    let attackTarget: Agent | null = null;
    const dashSoon = me.dashCooldown < B.dashSoon;
    for (const e of enemies) {
      if (e.hitImmunity > 0) continue;
      const d = Math.hypot(e.x - me.x, e.y - me.y);
      const missing = 1 - Math.max(0, e.hp - S.hp.dashDamage) / S.hp.max;
      const spill = e.carried * (S.spill.base + S.spill.lowHpBonus * missing);
      const u =
        ((spill * B.attackWeight + B.brawlBase + (w.pad.contains(e) ? 4 : 0)) * this.style.attack * (dashSoon ? 1 : B.attackWait)) /
        (1 + d / 260);
      if (u > attack) {
        attack = u;
        attackTarget = e;
      }
    }
    if (me.carried >= commitAt) attack *= 0.5; // don't brawl with a full pocket

    // collect: best token cluster, discounted near enemies and fields
    let collect = 0;
    let best: { x: number; y: number } | null = null;
    for (const t of w.tokens) {
      const d = Math.hypot(t.x - me.x, t.y - me.y);
      let cluster = 1;
      for (const o of w.tokens) if (o !== t && Math.hypot(o.x - t.x, o.y - t.y) < B.clusterRadius) cluster += 0.6;
      let u = (cluster * B.collectWeight) / (1 + d / 220);
      for (const h of w.hazards) if (Math.hypot(h.x - t.x, h.y - t.y) < h.r + me.radius + 20) u *= 0.15;
      for (const e of enemies) {
        if (Math.hypot(e.x - t.x, e.y - t.y) < 170 && e.dashReady) u *= 1 - Math.min(0.6, me.carried / 40);
      }
      if (w.pad.contains(t)) u *= 0.2;
      if (u > collect) {
        collect = u;
        best = t;
      }
    }
    collect *= this.style.collect;
    if (late) collect *= 0.2;

    // a little randomness each think: less optimal, more lively
    const jitter = (): number => 1 + (Math.random() * 2 - 1) * B.noise;
    const options: [Mode, number][] = [
      ['commit', commit * (late ? 1 : jitter())],
      ['contest', contestTarget ? contest * jitter() : 0],
      ['attack', attackTarget ? attack * jitter() : 0],
      ['collect', best ? collect * jitter() : 0],
    ];
    // stickiness: keep the current plan unless another is clearly better
    const scored = options.map(([m, u]) => [m, m === this.mode ? u * B.stickiness : u] as [Mode, number]);
    scored.sort((a, b) => b[1] - a[1]);
    const [mode, u] = scored[0];
    const wasIdle = this.mode === 'idle';
    this.mode = u > 0 ? mode : 'idle';
    this.target = mode === 'attack' ? attackTarget : mode === 'contest' ? contestTarget : null;
    if (this.mode === 'commit') {
      // aim for a free spot inside the zone (away from teammates there)
      this.goal = { x: w.pad.x + (me.team === 0 ? -20 : 20), y: w.pad.y + 10 };
    } else if (this.mode === 'collect' && best) {
      this.goal = { x: best.x, y: best.y };
    } else if (this.mode === 'idle' && !wasIdle) {
      // nothing to do: roam somewhere instead of camping by the zone
      const m = B.wallMargin * 2;
      this.goal = { x: m + Math.random() * (BOUNDS.width - 2 * m), y: BOUNDS.top + m + Math.random() * (BOUNDS.height - BOUNDS.top - 2 * m) };
    }
  }

  /** 0..1: how dangerous ready enemies close by are for what we carry. */
  private threat(enemies: readonly Agent[]): number {
    const me = this.me;
    let t = 0;
    for (const e of enemies) {
      if (!e.dashReady) continue;
      const d = Math.hypot(e.x - me.x, e.y - me.y);
      t = Math.max(t, 1 - d / 320);
    }
    return Math.max(0, t) * Math.min(1, me.carried / 20);
  }

  // ---------- moving ----------

  /** Unit input towards the goal: leads the slide, avoids hallucination fields, walls and threats. */
  private steer(w: BotWorld): { x: number; y: number } {
    const me = this.me;
    // aim where we want to be, compensating for the current slide
    let x = this.goal.x - (me.x + me.vx * B.slideLead);
    let y = this.goal.y - (me.y + me.vy * B.slideLead);
    const d = Math.hypot(x, y) || 1;
    x /= d;
    y /= d;

    // hallucination fields: push away when close, and slip around one that sits on the path
    for (const h of w.hazards) {
      const hx = me.x - h.x;
      const hy = me.y - h.y;
      const hd = Math.hypot(hx, hy) || 1;
      const clear = h.r + me.radius + B.hazardMargin;
      if (hd < clear + 60) {
        const k = ((clear + 60 - hd) / 60) * B.hazardPush;
        x += (hx / hd) * k;
        y += (hy / hd) * k;
      }
      // goal behind the field: add a sideways detour
      const along = (h.x - me.x) * x + (h.y - me.y) * y;
      if (along > 0 && along < Math.hypot(this.goal.x - me.x, this.goal.y - me.y)) {
        const px = me.x + x * along;
        const py = me.y + y * along;
        const miss = Math.hypot(px - h.x, py - h.y);
        if (miss < clear) {
          const side = (px - h.x) * -y + (py - h.y) * x >= 0 ? 1 : -1;
          const ox = x;
          x += -y * side * B.detour;
          y += ox * side * B.detour;
        }
      }
    }

    // carrying a lot: keep away from ready enemies (unless we are attacking them)
    if (this.mode !== 'attack' && this.mode !== 'contest' && me.carried >= 6) {
      for (const e of w.agents) {
        if (e.team === me.team || !e.dashReady || e.stun > 0) continue;
        const ex = me.x - e.x;
        const ey = me.y - e.y;
        const ed = Math.hypot(ex, ey) || 1;
        if (ed < B.fleeRadius) {
          const k = ((B.fleeRadius - ed) / B.fleeRadius) * B.fleePush * Math.min(1, me.carried / 25);
          x += (ex / ed) * k;
          y += (ey / ed) * k;
        }
      }
    }

    // walls: gentle push back towards the middle
    const m = B.wallMargin;
    if (me.x < m) x += (m - me.x) / m;
    if (me.x > BOUNDS.width - m) x -= (me.x - (BOUNDS.width - m)) / m;
    if (me.y < BOUNDS.top + m) y += (BOUNDS.top + m - me.y) / m;
    if (me.y > BOUNDS.height - m) y -= (me.y - (BOUNDS.height - m)) / m;

    const len = Math.hypot(x, y) || 1;
    // ease off near a collect goal so we don't overshoot on the ice
    const near = this.mode === 'collect' && Math.hypot(this.goal.x - me.x, this.goal.y - me.y) < 40 ? 0.6 : 1;
    return { x: (x / len) * near, y: (y / len) * near };
  }

  // ---------- dashing ----------

  private dashRange(): number {
    return this.me.speed * DASH.speedMultiplier * DASH.duration + this.me.radius * 2 + S.hp.dashReach;
  }

  private wantsDash(w: BotWorld, dir: { x: number; y: number }): boolean {
    const me = this.me;
    if (!me.dashReady) return false;
    if ((this.mode === 'attack' || this.mode === 'contest') && this.target) {
      const p = lead(this.target, B.leadTime);
      const d = Math.hypot(p.x - me.x, p.y - me.y);
      if (d > this.dashRange() * B.dashRangeUse) return false;
      const aim = toward(me.x, me.y, p.x, p.y);
      return this.safeDash(w, aim) && aim.x * dir.x + aim.y * dir.y > 0.6;
    }
    // mobility: dash to a far goal when nobody is around to punish it
    if (this.mode === 'commit' || this.mode === 'collect') {
      const far = Math.hypot(this.goal.x - me.x, this.goal.y - me.y) > B.travelDash;
      const calm = !w.agents.some((a) => a.team !== me.team && Math.hypot(a.x - me.x, a.y - me.y) < 260);
      return far && calm && Math.random() < B.travelDashChance && this.safeDash(w, dir);
    }
    return false;
  }

  /** In the zone, committing: dash an enemy who comes to contest it, if it's close. */
  private defendDash(w: BotWorld): boolean {
    const me = this.me;
    if (!me.dashReady) return false;
    for (const e of w.agents) {
      if (e.team === me.team || e.stun > 0 || e.held) continue;
      if (!w.pad.contains(e)) continue;
      const d = Math.hypot(e.x - me.x, e.y - me.y);
      if (d < this.dashRange() * 0.8) {
        this.mode = 'contest';
        this.target = e;
        return false; // next frames steer + dash at it
      }
    }
    return false;
  }

  /** No teammate in the way and the dash doesn't end inside a hallucination field. */
  private safeDash(w: BotWorld, dir: { x: number; y: number }): boolean {
    const me = this.me;
    const reach = this.dashRange();
    for (const a of w.agents) {
      if (a === me || a.team !== me.team) continue;
      const along = (a.x - me.x) * dir.x + (a.y - me.y) * dir.y;
      if (along <= 0 || along > reach) continue;
      const off = Math.abs((a.x - me.x) * -dir.y + (a.y - me.y) * dir.x);
      if (off < me.radius + a.radius) return false;
    }
    const ex = me.x + dir.x * reach;
    const ey = me.y + dir.y * reach;
    return !w.hazards.some((h) => Math.hypot(h.x - ex, h.y - ey) < h.r + me.radius);
  }
}

function nearest(me: Agent, list: readonly Agent[]): Agent | null {
  let best: Agent | null = null;
  let bd = Infinity;
  for (const a of list) {
    const d = Math.hypot(a.x - me.x, a.y - me.y);
    if (d < bd) {
      bd = d;
      best = a;
    }
  }
  return best;
}

function lead(a: Agent, t: number): { x: number; y: number } {
  return { x: a.x + a.vx * t, y: a.y + a.vy * t };
}

function toward(x: number, y: number, tx: number, ty: number): { x: number; y: number } {
  const d = Math.hypot(tx - x, ty - y) || 1;
  return { x: (tx - x) / d, y: (ty - y) / d };
}
