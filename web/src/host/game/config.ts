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
} as const;

/** Arena background look (game/Arena.ts). Alphas are kept low on purpose: gameplay must pop. */
export const ARENA_STYLE = {
  depth: -100,
  seed: 2026,
  baseTop: '#1e1f22',
  baseBottom: '#19191c',
  /** JetBrains brand colors used for glows and traces. */
  palette: ['#FF318C', '#B345F1', '#087CFA', '#21D789', '#FC801D'],
  /** Corner glows; x, y are fractions of the play area. */
  glows: [
    { x: 0.0, y: 0.0, radius: 420, color: '#FF318C', alpha: 0.11 },
    { x: 0.32, y: -0.1, radius: 300, color: '#B345F1', alpha: 0.07 },
    { x: 1.0, y: 1.0, radius: 460, color: '#087CFA', alpha: 0.12 },
    { x: 0.0, y: 1.05, radius: 300, color: '#21D789', alpha: 0.06 },
    { x: 1.02, y: 0.05, radius: 260, color: '#FC801D', alpha: 0.05 },
  ],
  dotStep: 32,
  dotSize: 1.5,
  dotAlpha: 0.07,
  majorEvery: 4,
  plusSize: 3,
  plusAlpha: 0.13,
  traces: 12,
  traceMaxSteps: 3,
  traceAlpha: 0.14,
  /** Ghost code blocks in the corners; x, y are fractions of the play area. */
  codeBlocks: [
    { x: 0.02, y: 0.06, lines: 7 },
    { x: 0.8, y: 0.07, lines: 5 },
    { x: 0.03, y: 0.74, lines: 6 },
    { x: 0.79, y: 0.72, lines: 7 },
  ],
  syntax: ['#CF8E6D', '#6AAB73', '#56A8F5', '#C77DBB', '#BCBEC4', '#2AACB8'],
  codeAlpha: 0.08,
  codeBarHeight: 5,
  codeLineHeight: 14,
  codeIndent: 16,
  gutterWidth: 36,
  gutterColor: '#1b1c1f',
  gutterLineAlpha: 0.06,
  lineNumberAlpha: 0.2,
  frame: ['#FF318C', '#B345F1', '#087CFA'],
  frameAlpha: 0.35,
  vignetteAlpha: 0.35,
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

/** Agent avatars (ui/avatars.ts): slot 1 the Claude mark, slot 2 the Codex mark, others the round blob. */
export const AVATARS = {
  bySlot: ['claude', 'codex', 'blob', 'blob'],
  /** Names of the two keyboard agents. */
  keyboardNames: ['Claude', 'Codex'],
  /** Thin ring in the slot color around the logo (width as a fraction of the radius). */
  ringWidth: 0.08,
  ringAlpha: 0.9,
  /** Logo rotation while moving, in radians per pixel moved. */
  spinRate: 0.012,
  claude: {
    color: 0xd97757,
    background: 0x1e1f22,
    backgroundAlpha: 0.85,
    size: 0.86,
    rays: 12,
    rayWidth: 0.15,
    rayLengths: [1, 0.82, 0.94, 0.78],
    rotation: 0.15,
  },
  codex: {
    color: 0xf2f2f2,
    background: 0x111111,
    backgroundAlpha: 0.95,
    size: 0.78,
    lineWidth: 0.16,
    rotation: Math.PI / 6,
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
