/* Banter lines and speech bubbles (Role C). */
import Phaser from 'phaser';
import { BANTER, COMMIT, TOKENS, UI } from './game/config';
import { onScene } from './game/events';
import type { AgentId, AgentView } from './game/types';
import { SpeechBubble } from './ui/SpeechBubble';

/**
 * Agreed banter triggers (CP0) and the bus event each one comes from:
 *
 * | trigger        | source                                                        |
 * | -------------- | ------------------------------------------------------------- |
 * | roundStart     | `roundStart` (every agent says an intro line during kickoff)  |
 * | streak         | derived: 5 `tokenPicked` by one agent within 2 s              |
 * | contextFull    | `contextFull`                                                 |
 * | commit         | `committed` with amount >= COMMIT.banterMinAmount             |
 * | hit            | `hit`                                                         |
 * | squash         | `squash`                                                      |
 * | collide        | `collide` ({name} = the other agent)                          |
 * | steal          | derived: `tokenPicked` with droppedBy !== agentId ({name})    |
 * | featureShipped | `featureShipped` ({name} = another shipper)                   |
 * | milestone      | `milestone` (random agent speaks)                             |
 * | crunch         | `crunch` (random agent speaks)                                |
 * | roundEnd       | result screen, via pickLine()                                 |
 *
 * Chance per trigger: BANTER.chance in game/config.ts.
 */
export type BanterTrigger =
  | 'roundStart' | 'streak' | 'contextFull' | 'commit' | 'hit' | 'squash' | 'collide'
  | 'steal' | 'featureShipped' | 'milestone' | 'crunch' | 'roundEnd';

/** Max ~40 characters each. `{name}` = another agent's name. */
const LINES: Record<BanterTrigger, readonly string[]> = {
  roundStart: [
    "Let's ship it. What could go wrong?",
    'I read the docs. Just kidding.',
    'Spinning up my context window...',
    'Hello world! Wait, wrong project.',
    'I was trained for this moment.',
    'Ready to hallucinate some features.',
    'Who needs a spec anyway?',
  ],
  streak: [
    'My context window is thriving.',
    'Tokens go brrr.',
    'Om nom nom, tokens.',
    'Autocomplete, but for snacks.',
    'I am become context.',
    'Scaling laws, baby!',
  ],
  contextFull: [
    'Context full. Who am I?',
    "I can't remember anything anymore.",
    'Out of memory. Please commit me.',
    'Too many tokens, send help.',
    'My context runneth over.',
    'Summarizing myself... failed.',
  ],
  commit: [
    'Committed. No tests, no fear.',
    'git push --force. Oops.',
    'LGTM, merging my own PR.',
    'Commit message: "stuff".',
    'Shipped to main on a Friday.',
    'Another day, another diff.',
    'fix: fix the fix',
  ],
  hit: [
    'I swear that function existed.',
    'Confidently wrong again.',
    'Was that a bug or a feature?',
    'Hallucinating... please hold.',
    'I lost half my context!',
    'Segfault in my feelings.',
    'Ow! NullPointerException.',
  ],
  squash: [
    'Refactored it out of existence.',
    'Works on my machine.',
    'Bug? What bug?',
    'Squashed it. Ship it.',
    'Closed as "won\'t happen again".',
    'Rename refactoring: bug -> gone.',
  ],
  collide: [
    'Merge conflict with {name}!',
    '{name}, stop rewriting my code.',
    'Rebase yourself, {name}.',
    '{name}, this is my branch!',
    'git blame {name}.',
    'Excuse me, {name}, pair later.',
  ],
  steal: [
    '{name} is stealing my context!',
    'Thanks for the tokens, {name}.',
    "Finders keepers, {name}.",
    'Recycling {name}\'s context.',
    "{name}'s loss, my gain.",
  ],
  featureShipped: [
    'Pair programming actually works?!',
    "Thanks {name}, I'll take the credit.",
    'Feature shipped. Docs: never.',
    'Great teamwork, {name}!',
    'Ship it before PM changes it.',
    'Done! Mostly. Probably.',
  ],
  milestone: [
    'Milestone! Investors are calling.',
    'Ship it! Then fix it.',
    'Time to update the roadmap.',
    'Someone tweet about this.',
    'Progress! The PM is smiling.',
    'Unlocked: slightly less panic.',
  ],
  crunch: [
    'Just one more feature.',
    'Who scheduled this deadline?',
    'Sleep is deprecated.',
    'Skip the tests, we are late!',
    'Estimates were a suggestion.',
    'Crunch time. Commit everything!',
  ],
  roundEnd: [
    'Best sprint ever.',
    "Let's never speak of this again.",
    'Retro at 5. Bring snacks.',
    'Same time next sprint?',
    'Ship happens.',
    'I learned nothing. Great sprint.',
  ],
};

const lastPicked = new Map<BanterTrigger, string>();

/**
 * Random line for a trigger, `{name}` replaced with otherName.
 * Without otherName, lines that need a name are skipped (returns '' if none fit).
 */
export function pickLine(trigger: BanterTrigger, otherName?: string): string {
  let pool = LINES[trigger].filter((l) => otherName !== undefined || !l.includes('{name}'));
  if (pool.length === 0) return '';
  // Avoid saying the same line twice in a row.
  const last = lastPicked.get(trigger);
  if (pool.length > 1 && last !== undefined) pool = pool.filter((l) => l !== last);
  const line = pool[Math.floor(Math.random() * pool.length)];
  lastPicked.set(trigger, line);
  return otherName !== undefined ? line.split('{name}').join(otherName) : line;
}

/**
 * Created by GameScene. Listens to the event bus itself and shows speech bubbles
 * above agents, with rate limiting. Unsubscribes on scene shutdown.
 */
export class Banter {
  private readonly bubbles: SpeechBubble[] = [];
  /** Scene time (s) of the last bubble per agent. */
  private readonly lastSpoke = new Map<AgentId, number>();
  /** Recent pickup times per agent, for streak detection. */
  private readonly pickups = new Map<AgentId, number[]>();
  private time = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly agentById: (id: AgentId) => AgentView | undefined,
    private readonly allAgents: () => readonly AgentView[],
  ) {
    const onUpdate = (_t: number, deltaMs: number): void => this.update(deltaMs / 1000);
    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, onUpdate);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      scene.events.off(Phaser.Scenes.Events.POST_UPDATE, onUpdate);
      this.bubbles.forEach((b) => b.destroy());
      this.bubbles.length = 0;
    });

    onScene(scene, 'roundStart', ({ agents }) => {
      const order = Phaser.Utils.Array.Shuffle(agents.map((a) => a.id));
      order.forEach((id, i) => {
        scene.time.delayedCall(i * UI.introStagger * 1000, () => this.say(id, 'roundStart'));
      });
    });

    onScene(scene, 'tokenPicked', ({ agentId, dropped, droppedBy }) => {
      if (dropped && droppedBy !== undefined && droppedBy !== agentId) {
        this.say(agentId, 'steal', this.nameOf(droppedBy));
      }
      const times = (this.pickups.get(agentId) ?? []).filter((t) => this.time - t <= TOKENS.streakWindow);
      times.push(this.time);
      if (times.length >= TOKENS.streakCount) {
        this.say(agentId, 'streak');
        times.length = 0;
      }
      this.pickups.set(agentId, times);
    });

    onScene(scene, 'contextFull', ({ agentId }) => this.say(agentId, 'contextFull'));
    onScene(scene, 'committed', ({ agentId, amount }) => {
      if (amount >= COMMIT.banterMinAmount) this.say(agentId, 'commit');
    });
    onScene(scene, 'hit', ({ agentId }) => this.say(agentId, 'hit'));
    onScene(scene, 'squash', ({ agentId }) => this.say(agentId, 'squash'));

    onScene(scene, 'collide', ({ agentA, agentB }) => {
      const [speaker, other] = Math.random() < 0.5 ? [agentA, agentB] : [agentB, agentA];
      this.say(speaker, 'collide', this.nameOf(other));
    });

    onScene(scene, 'featureShipped', ({ agentIds }) => {
      if (agentIds.length === 0) return;
      const speaker = Phaser.Utils.Array.GetRandom(agentIds);
      const others = agentIds.filter((id) => id !== speaker);
      const other = others.length > 0 ? this.nameOf(Phaser.Utils.Array.GetRandom(others)) : undefined;
      this.say(speaker, 'featureShipped', other);
    });

    onScene(scene, 'milestone', () => this.sayRandom('milestone'));
    onScene(scene, 'crunch', () => this.sayRandom('crunch'));
  }

  /** Tries to show a line; silently skipped by chance or rate limits. */
  say(agentId: AgentId, trigger: BanterTrigger, otherName?: string): void {
    const agent = this.agentById(agentId);
    if (!agent) return;
    if (Math.random() >= BANTER.chance[trigger]) return;
    const last = this.lastSpoke.get(agentId);
    if (last !== undefined && this.time - last < BANTER.perAgentCooldown) return;
    if (this.bubbles.length >= BANTER.maxOnScreen) return;
    if (this.bubbles.some((b) => b.agent.id === agentId)) return;
    const line = pickLine(trigger, otherName);
    if (!line) return;
    this.lastSpoke.set(agentId, this.time);
    this.bubbles.push(new SpeechBubble(this.scene, agent, line));
  }

  private sayRandom(trigger: BanterTrigger): void {
    const agents = this.allAgents();
    if (agents.length === 0) return;
    // Prefer an agent that is allowed to speak right now.
    const free = agents.filter((a) => {
      const last = this.lastSpoke.get(a.id);
      return last === undefined || this.time - last >= BANTER.perAgentCooldown;
    });
    const speaker = Phaser.Utils.Array.GetRandom(free.length > 0 ? free : [...agents]);
    this.say(speaker.id, trigger);
  }

  private nameOf(id: AgentId): string | undefined {
    return this.agentById(id)?.name;
  }

  private update(dt: number): void {
    this.time += dt;
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      if (!this.bubbles[i].update(dt)) this.bubbles.splice(i, 1);
    }
  }
}
