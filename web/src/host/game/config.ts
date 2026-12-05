/*
 * ALL tunable numbers (CLAUDE.md section 2). Never inline them elsewhere.
 * Times are in seconds, distances in logical pixels, speeds in px/s.
 * Owner: Role B. Role C may add its own sections at the bottom (features, power-ups, UI).
 */

export const ARENA = {
  width: 1280,
  height: 720,
  background: 0x1e1f22,
  /** Height reserved at the top for the HUD (progress bar, timer). */
  hudHeight: 56,
  spawnInset: 120,
  /** Faint code-editor grid in the background. */
  gridSize: 40,
  gridColor: 0x2b2d30,
} as const;

export const COLORS = {
  slots: ['#FF318C', '#21D789', '#087CFA', '#FCF84A'],
  token: 0x7ff5ff,
  droppedToken: 0xff9f1c,
  bug: 0xe5484d,
  commitZone: 0x21d789,
  text: '#dfe1e5',
  muted: '#8c8f96',
  danger: '#ff5c5c',
} as const;

export const AGENT = {
  baseRadius: 18,
  radiusPerToken: 1.0,
  baseSpeed: 280,
  slowPerToken: 0.02,
  minSpeedFactor: 0.45,
  contextLimit: 40,
  invulnerableTime: 1.5,
  /** Blink toggles per second while invulnerable. */
  invulnerableBlinkRate: 10,
  collideBanterCooldown: 3,
} as const;

export const DASH = {
  speedMultiplier: 3,
  duration: 0.3,
  cooldown: 2,
} as const;

export const TOKENS = {
  floorCount: 25,
  radius: 6,
  minSpawnDistanceFromAgent: 60,
  /** Keep new tokens this far from the arena edges. */
  spawnMargin: 24,
  spawnAttempts: 40,
  streakCount: 5,
  streakWindow: 2,
} as const;

export const DROPPED = {
  scatterRadius: 80,
  lifetime: 10,
  /**
   * The agent who dropped tokens can't pick them up for this long (playtest tuning:
   * otherwise a hit agent just re-collects its own tokens and hits cost nothing).
   */
  ownerLock: 1.5,
} as const;

export const COMMIT = {
  radius: 70,
  drainPerSecond: 8,
  pointsPerToken: 1,
  crunchPointsPerToken: 2,
  codeReviewAt: 30,
  codeReviewBlink: 3,
  codeReviewMinMove: 300,
  /** Code review: new spot keeps this margin from the arena edges. */
  edgeMargin: 40,
  /** Minimum drained tokens for the `commit` banter line. */
  banterMinAmount: 10,
} as const;

export const BUGS = {
  radius: 16,
  startCount: 2,
  addEvery: 15,
  maxCount: 6,
  chaseThreshold: 10,
  chaseSpeed: 110,
  wanderSpeed: 80,
  wanderTurnEvery: 2,
  squashProgress: 5,
  respawnDelay: 3,
  /** After hitting an agent the bug flies away at this speed for bounceTime seconds. */
  bounceSpeed: 220,
  bounceTime: 0.5,
  /** Splat effect after a squash. */
  splatTime: 0.4,
} as const;

export const ROUND = {
  kickoff: 3,
  sprint: 75,
  result: 15,
  crunchLast: 15,
  commitWarningLast: 10,
  lobbyAutoStart: 10,
} as const;

export const SCORING = {
  baseTarget: 80,
  targetPerPlayer: 40,
  keyboardPlayers: 2,
  milestones: [
    { name: 'MVP', fraction: 0.3 },
    { name: 'Beta', fraction: 0.6 },
    { name: 'Release', fraction: 1.0 },
  ],
  shippedAt: 1.0,
  knownIssuesAt: 0.6,
} as const;

export function targetFor(players: number): number {
  return SCORING.baseTarget + SCORING.targetPerPlayer * players;
}

// ---------- Role C ----------

export const FEATURES = {
  firstAt: 15,
  every: 20,
  width: 100,
  height: 60,
  shipTime: 2,
  soloShipTime: 5,
  minAgents: 2,
  lifetime: 15,
  progress: 15,
  names: ['Dark mode', 'Login page', 'Search', 'Dark mode v2', 'Settings', 'Onboarding', 'Export to PDF', 'AI button'],
} as const;

export const POWERUPS = {
  every: 18,
  lifetime: 10,
  effect: 5,
  radius: 16,
  coffeeSpeed: 1.5,
  magnetRange: 150,
  magnetPull: 320,
} as const;

export const BANTER = {
  maxChars: 40,
  visible: 2,
  perAgentCooldown: 3,
  maxOnScreen: 2,
  /** Chance (0..1) that a trigger produces a line (CLAUDE.md 2.11). */
  chance: {
    roundStart: 1,
    streak: 0.3,
    contextFull: 1,
    commit: 0.5,
    hit: 1,
    squash: 0.7,
    collide: 0.5,
    steal: 0.6,
    featureShipped: 1,
    milestone: 1,
    crunch: 1,
    roundEnd: 1,
  },
} as const;

export const LEADERBOARD = {
  size: 5,
  storageKey: 'context-rush.leaderboard',
} as const;

export const UI = {
  /** Seconds after a scene opens during which SPACE / phone DASH are ignored (avoids double starts). */
  inputGuard: 1,
  /** Seconds between intro lines during kickoff. */
  introStagger: 0.9,
  /** Distance of a speech bubble above the agent's edge. */
  bubbleGap: 10,
} as const;

export const FX = {
  /** Banner on screen time (s), queued so banners never overlap. */
  bannerTime: 1.8,
  confettiMilestone: 70,
  confettiRelease: 160,
  /** Crunch red edge pulse period (s). */
  crunchPulse: 0.6,
  /** Min seconds between token pickup sounds (avoid a buzz on magnet pulls). */
  pickupSoundGap: 0.05,
} as const;

export const SOUND = {
  volume: 0.25,
  storageKey: 'context-rush.muted',
} as const;
