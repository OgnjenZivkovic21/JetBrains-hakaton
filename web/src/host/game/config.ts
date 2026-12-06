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
  /** Singularity mode: slot colors are team colors (odd = Team Pink, even = Team Blue), like Rooms.kt. */
  slots: ['#FF318C', '#087CFA', '#FF318C', '#087CFA', '#FF318C', '#087CFA'],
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
  /** Singularity tuning: distance = speed * multiplier * duration = 476 * 2.25 * 0.13 ≈ 140 px. */
  speedMultiplier: 2.25,
  duration: 0.13,
  cooldown: 1,
  /** Singularity: each dash's cooldown is cooldown ± up to this (s), so two players don't stay in sync. */
  cooldownJitter: 0.15,
} as const;

/**
 * Play area in world px. Same as ARENA by default; Singularity mode makes it bigger than the screen
 * (the camera zooms out to show it all). `top` = first row under the HUD strip.
 */
export const BOUNDS = { width: ARENA.width as number, height: ARENA.height as number, top: ARENA.hudHeight as number };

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
  /** Logo icons (web/public/icons/agents) on a light disc; scale = icon size / ball radius. */
  icons: {
    disc: 0xf4f5f7,
    // claude, codex and deepseek are round icons that fill the whole ball (the ring stays visible at the edge)
    scale: { claude: 1.9, codex: 1.9, deepseek: 1.9, gemini: 1.55, copilot: 1.45, junie: 1.3 },
  },
  gemini: { background: 0x14161f, backgroundAlpha: 0.95, size: 0.8, outer: 0x4796e3, inner: 0x9b8cf0 },
  copilot: { background: 0x6e40c9, backgroundAlpha: 0.95, size: 0.72, color: 0xffffff, lens: 0x2b1a55 },
  junie: { background: 0x1e1f22, backgroundAlpha: 0.9, size: 0.62, colorA: 0x47e054, colorB: 0x21d789 },
  deepseek: { background: 0xeef2ff, backgroundAlpha: 0.95, size: 0.66, color: 0x4d6bfe },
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
  /** When a bubble flips under the ball: distance from the ball's edge (clears the name label). */
  bubbleBelow: 30,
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

/** Admin panel (admin.html): ranges of the settings and what the hallucination levels mean. */
export const ADMIN = {
  storageKey: 'air-arena.settings',
  round: { min: 30, max: 180, step: 15 },
  botsMax: 3,
  /** Hallucination levels: spawn interval multiplier and how many can be on the map. */
  hallucinations: {
    few: { every: 1.7, max: 2 },
    normal: { every: 1, max: 4 },
    chaos: { every: 0.55, max: 7 },
  },
} as const;

/** Adaptive background music (ui/Music.ts): synthesized, no files. M mutes it with the effects. */
export const MUSIC = {
  /** Music level into its compressor; `makeup` is the gain after it (a limiter keeps the peaks clean). */
  volume: 1.4,
  makeup: 1.9,
  /** Tempo per mood (BPM). */
  bpm: { lobby: 118, kickoff: 140, fight: 140, final: 150, result: 128 },
  /** Seconds the scheduler looks ahead, and how often it runs (ms). */
  lookahead: 0.15,
  tickMs: 25,
  /** Slow-motion last second: the music winds down like a tape stop over this many seconds. */
  tapeStop: 1.1,
  /** After the round, the result loop starts this many seconds later (the fanfare plays first). */
  resultDelay: 2.2,
  /** 32-bit console space: echo (in beats, feedback, level) and reverb (seconds, level). */
  echo: { beats: 0.75, feedback: 0.32, wet: 0.22 },
  reverb: { seconds: 2.2, wet: 0.28 },
} as const;

// ---------- Singularity mode (experiment, exp/singularity) ----------

/** Team PvP: bring tokens to the commit pad, dash enemies into hallucination black holes. */
export const SINGULARITY = {
  kickoff: 3,
  round: 90,
  /** All-bot rounds (SPACE with no phones): bots play longer, as an attract show for passers-by. */
  botRound: 180,
  result: 15,
  hp: {
    /** A dash hits an enemy within this many px beyond touching (bigger = more forgiving hurtbox). */
    dashReach: 16,
    max: 100,
    /** A dash hit removes a fifth of the max HP. HP never kills: it raises knockback and token spill. */
    dashDamage: 20,
    /** Short immunity after taking a dash hit, so one dash hits once. */
    hitImmunity: 0.35,
    /** Out of combat (no dash hit dealt or taken) for `delay` s: HP regenerates at `rate` per second. */
    regen: { delay: 3, rate: 36 },
  },
  knockback: {
    /** Knockback speed at full HP; grows to base * (1 + lowHpBonus) at 0 HP. */
    base: 650,
    lowHpBonus: 2,
    /** Exponential decay of the knockback speed per second. */
    friction: 4,
    /** While knocked back, joystick control is scaled down to this minimum. */
    minControl: 0.2,
    controlLossAt: 1000,
    /** The attacker bounces back by this fixed speed when the dash connects (its own HP doesn't matter). */
    attackerRecoil: 380,
    /** Dashing into a teammate: both bounce apart with this speed, no damage. */
    teammateBounce: 300,
  },
  /** A dash hit knocks carried tokens out of the victim, towards the attacker. */
  spill: {
    /** Fraction of carried tokens spilled at full HP (after the hit), up to base + lowHpBonus at 0 HP. */
    base: 0.15,
    lowHpBonus: 0.5,
    /** At least this many when the victim carries anything. */
    min: 1,
    /** The spilled tokens burst out of the victim to a ring minDist..maxDist px around it, in flight for `flight` s. */
    minDist: 85,
    /** IntelliJ passive animation: kept tokens pop out this far (+ jitter) and fall back in. */
    flyBack: { out: 55, jitter: 35, duration: 0.52, stagger: 0.03, hop: 20 },
    maxDist: 190,
    flight: 0.35,
  },
  /**
   * One shared commit zone at the top center. Agents in it drain their tokens into team points
   * (1 token = 1 point). If both teams have someone in the zone, it is a merge conflict: nobody commits.
   */
  pad: {
    x: 640,
    /** Center distance below the HUD strip. */
    yFromHud: 150,
    radius: 120,
    drainRate: 7,
    /**
     * When its task is done the zone moves to a random spot the camera currently shows (`margin` px
     * inside the view, at least `minDist` px from where it was); its next place is shown `warn` s before.
     */
    move: { warn: 1.5, margin: 40, minDist: 360 },
    /**
     * A merge conflict (both teams in the zone) that lasts `after` s knocks every ball in the zone
     * out of it at `knock` px/s, away from the center.
     */
    conflict: { after: 2.5, knock: 900 },
    /**
     * Each zone is a task that needs `min`..`max` committed tokens (anyone's, both teams count).
     * When it is done the zone moves (see `move`) and gets a new task.
     */
    task: {
      min: 18,
      max: 30,
      names: [
        'Fix login bug',
        'Add dark mode',
        'Write unit tests',
        'Refactor auth',
        'Ship search',
        'Update deps',
        'Fix CI pipeline',
        'Add AI button',
        'Speed up queries',
        'Patch memory leak',
        'Export to PDF',
        'Onboarding flow',
        'Kill flaky test',
        'Ship v2 API',
      ],
    },
    /** Much less slippery inside the zone (higher = more grip). */
    slide: 14,
    /** Committed tokens fly to the team score as orbs: flight time (s), random extra, stagger per orb, arc height. */
    orbs: { flight: 0.85, jitter: 0.2, stagger: 0.09, arc: 120 },
    /** Look of the zone: halo, rotating rings (rad/s), git-graph nodes on the ring, rising commit hashes, shockwaves. */
    look: {
      halo: 28,
      ringSpin: 0.15,
      /** Spin multiplier while someone commits. */
      commitSpin: 3,
      nodes: 5,
      hashes: 4,
      hashRise: 60,
      hashEvery: 0.4,
      shockSpeed: 200,
      shockEvery: 0.35,
    },
  },
  /** Movement with inertia ("move and slide"): velocity eases towards the joystick target at this rate (1/s). Lower = more slippery. */
  movement: {
    slide: 1.2,
  },
  /** Balls are big (co-op size +50%, +70%, then -25%) and fast; size and speed ignore tokens. */
  agent: {
    /** 34.5 * 1.15 (balls 15% bigger). */
    radius: 39.7,
    /** Extra token pickup range beyond the ball's edge (px). */
    pickupReach: 18,
    speed: 476,
  },
  /** Balls bounce off the arena edges, keeping this share of their speed. */
  bounce: {
    restitution: 0.75,
  },
  /** Stretch and squish of the ball sprite (scale along one axis, the other keeps the area). */
  squish: {
    /** Stretch along the dash direction while dashing. */
    dashStretch: 0.35,
    /** Squash on impact: speed (px/s) / perSpeed, capped at max. */
    impactPerSpeed: 1400,
    impactMax: 0.4,
    /** Spring back to round. */
    stiffness: 260,
    damping: 13,
  },
  fields: {
    firstAt: 4,
    every: 4,
    max: 4,
    lifetime: 12,
    /** Fade-in time before a new field becomes active. */
    warmup: 1,
    radius: 77,
    stun: 1.4,
    /** A ball is caught when its center gets within radius + ballRadius * catchReach of the hole. */
    catchReach: 0.3,
    /** Caught balls are dragged to the center at this speed (px/s); the stun starts there. */
    dragSpeed: 420,
    /** A hole holds one ball. Others touching it while it is busy are knocked away at this speed. */
    busyBounce: 520,
    /** ...and can't be caught again for this long (so the bounce isn't repeated every frame). */
    busyImmunity: 0.4,
    /** After the stun the agent cannot be stunned by a field again for this long (HP is not restored). */
    immunity: 2,
    minDistPad: 230,
    /** Seconds the stunned ball shakes and its shake amplitude in px. */
    shake: 3,
    minDistBase: 170,
    minDistAgent: 120,
    minDistField: 180,
    margin: 30,
    /** Look of a hallucination: glitchy disc with RGB split, drifting garbage glyphs and pixel noise. */
    look: {
      /** Height of the horizontal glitch slices (px) and how far a slice jumps sideways in a burst. */
      slice: 7,
      glitchShift: 14,
      /** Glitch bursts: per second, and the share of each period that glitches. */
      burstRate: 1.3,
      burstShare: 0.22,
      /** RGB split of the rim (px) and its wobble. */
      rgbSplit: 3,
      wobble: 3,
      /** Garbage glyphs drifting inside, and noise pixels per frame. */
      glyphs: 5,
      glyphOrbit: 0.6,
      noise: 14,
    },
  },
  /** Result screen: card size, MVP confetti. */
  results: {
    card: { width: 204, height: 262, gap: 8, y: 282 },
    confetti: 70,
  },
  /** Speech bubbles in the arena: shorter on screen; never drawn over the commit zone (+ margin px). */
  bubbles: { visible: 1.6, avoidMargin: 10 },
  /** HUD: tug-of-war bar under the clock, last-seconds alarm. */
  hud: {
    bar: { width: 300, height: 6, y: 50 },
    /** Seconds left when the clock turns red, pulses each second and ticks. */
    finalSeconds: 10,
    /** Red screen-edge glow: merge conflict and the final seconds. */
    edgeGlow: 26,
  },
  /** Arena background: base color, team tint strength, trace color, data pulses, vignette darkness. */
  field: { base: '#131417', teamTint: 0.13, trace: 'rgba(120, 140, 170, 0.22)', pulsesPerTrace: 2, pulseSpeed: 110, vignette: 0.55 },
  /** Arena tokens: drawn as "AI" chips of this core radius (px), tinted cyan (floor) / orange (dropped). */
  tokenLook: { radius: 12 },
  /**
   * Bots: the lobby fills empty slots with them so the teams are always even. Utility AI in game/Bot.ts; weights compare
   * "points worth" of collecting, committing, attacking and contesting the zone.
   */
  bots: {
    /** Smallest team size: bots fill slots so both teams match the bigger human team (at least this many). */
    teamSize: 1,
    names: ['bot_byte', 'bot_null', 'bot_cache', 'bot_sudo', 'bot_regex', 'bot_lint'],
    /** Bots move at this share of full speed (a bit easier than a player at full stick). */
    inputScale: 0.9,
    /** Re-plan this often (s), with a little jitter. */
    thinkEvery: 0.2,
    /** A plan is kept unless another one scores this many times better. */
    stickiness: 1.25,
    collectWeight: 1.6,
    /** Tokens within this distance of a token count as one cluster (worth more). */
    clusterRadius: 90,
    commitWeight: 0.7,
    /** Carrying this many tokens makes committing clearly the best plan. */
    commitAt: 18,
    /** Extra seconds kept in hand to reach the zone and commit before the end. */
    safety: 1.5,
    attackWeight: 0.9,
    contestWeight: 0.5,
    /** Contesting is worth this many times more while a merge conflict blocks our own commits. */
    conflictBoost: 3,
    /** Plans an attack only if its dash is ready within this many seconds. */
    dashSoon: 0.3,
    /** Fraction of the dash reach used to decide to dash at a target. */
    dashRangeUse: 0.75,
    /** Aims where a target will be in this many seconds. */
    leadTime: 0.08,
    /** Steers against its own slide (seconds of velocity). */
    slideLead: 0.15,
    hazardMargin: 18,
    hazardPush: 2,
    detour: 1.2,
    /** Carrying tokens: keeps this far from ready enemies. */
    fleeRadius: 220,
    fleePush: 1.4,
    wallMargin: 60,
    /** Dashes to travel when the goal is farther than this and nobody is near (chance per frame). */
    travelDash: 380,
    travelDashChance: 0.05,
    // ---- show over efficiency: bots that brawl and make chaos ----
    /**
     * Each bot gets a random style for the round: multipliers on its plan scores, and on commitAt
     * (how many tokens it hoards before it goes to commit).
     */
    styles: [
      { name: 'brawler', attack: 1.8, collect: 0.9, commit: 0.7, commitAt: 0.8 },
      { name: 'hoarder', attack: 0.7, collect: 1.3, commit: 0.8, commitAt: 1.6 },
      { name: 'balanced', attack: 1.1, collect: 1, commit: 0.9, commitAt: 1 },
    ],
    /** An attack is worth this much even on an enemy with no tokens (a hit just for the show). */
    brawlBase: 2.2,
    /** Attack plans keep this share of their value while the dash is still recharging. */
    attackWait: 0.7,
    /** Each plan score is scaled by a random 1 ± noise every think, so bots are less predictable. */
    noise: 0.3,
    /**
     * While its dash recharges, an attacking bot backs off to this fraction of its dash reach and
     * circles the target (orbit, rad/s), then charges in from range when the dash is ready.
     */
    standoff: 0.7,
    orbit: 1.4,
    /** After a dash at a target the bot pulls away for this long (s) before winding up again. */
    retreat: 0.45,
  },
  /**
   * Broadcast camera (like football games): zooms in up to `maxZoom` when all balls are in one spot,
   * zooming out (everything smaller, more room) as they spread, down to the whole arena. HUD stays fixed.
   */
  camera: { margin: 320, maxZoom: 1.25, zoomLerp: 2.2, panLerp: 3.5, hudDepth: 999 },
  /**
   * The arena is wider than the screen: zoom 1 (normal size) when the balls are close together,
   * down to ARENA.width / width (whole arena) when they spread out. Height follows the screen ratio.
   */
  world: { width: 1564, tokens: 40 },
  /**
   * Game feel. hitStop: freeze on a dash hit (s); shake: camera shake per hit (ms, base + per token
   * knocked out, intensity). commitPitch: semitones up per committed token in a row (reset after
   * `streakGap` s, capped at `maxSteps`). task: bonus points for finishing a commit task + banner time.
   * finale: the last `at` s run at `slow` speed while the camera zooms on the commit zone.
   * popups: floating "+1" / "−6" / "+12" numbers (font px, rise px, time s).
   */
  juice: {
    hitStop: 0.07,
    shake: { base: 110, perToken: 12, max: 260, intensity: 0.006 },
    commitPitch: { semitone: 1, maxSteps: 24, streakGap: 0.45 },
    task: { bonus: 5, banner: 1.4, confetti: 90 },
    finale: { at: 1, slow: 0.3, zoom: 1.45 },
    popups: { pickup: 20, hit: 34, commit: 36, rise: 60, time: 0.8 },
  },
  /** Ball look (arena only): ground shadow, team glow, carried tokens in orbit, dash trail, gloss, flashes. */
  ball: {
    /** Team-colored border of the ball: this many times the normal ring width. */
    ring: 2,
    shadow: { alpha: 0.4, width: 1.7, height: 0.42, y: 0.95 },
    glow: { width: 7, alpha: 0.32 },
    orbit: { max: 24, gap: 11, dot: 2.6, speed: 1.4 },
    trail: { life: 0.2, alpha: 0.4 },
    gloss: { alpha: 0.4 },
    flash: { hit: 0.3, commit: 0.25 },
  },
  /** Scoreboard: rounds kept per day, rows shown, seconds on screen after a round. */
  board: { keep: 50, rows: 7, afterRound: 10 },
  /** Lobby: everyone presses READY on the phone, then this countdown (s) runs; a new join cancels it. */
  readyCountdown: 3,
  /** Secret ending: a ball that hallucinates this many times ends the round, "Developer defeated", its team wins. */
  secretWin: { falls: 10 },
  /**
   * Before the result: a glitchy "there is a secret ending, ask at the booth" screen, shown when the
   * round ended normally and the secret ending is on (admin panel). SPACE skips it after `skipAfter` s.
   */
  teaser: { enabled: false, seconds: 6.5, skipAfter: 1.5 },
  /** Subtle line on the result screen (round without the secret ending): there is one, ask at the booth. */
  secretHint: { y: 656, text: '🔒 psst… this game has secret endings. Ask the JetBrains team at the booth.' },
  /** Stunned (hallucinating) ball: RGB split px, glitch bars, burst rhythm, orbiting noise pixels. */
  stunGlitch: { split: 3, bars: 5, shift: 18, burstRate: 2, burstShare: 0.3, pixels: 6 },
  /** Team bases (spawn), as fractions of the play area: left and right side. */
  bases: [
    { x: 0.12, y: 0.5 },
    { x: 0.88, y: 0.5 },
  ],
  baseSpread: 110,
  /** Small triangle next to each ball pointing where its joystick points. */
  aim: {
    gap: 7,
    length: 14,
    width: 16,
    idleAlpha: 0.3,
  },
  vitals: {
    barWidth: 64,
    barHeight: 7,
    gap: 10,
    /** Booth-TV readable text (px): name under the ball, token count next to the HP bar. */
    nameSize: 30,
    tokenSize: 19,
    /** Token count turns this color when carrying at least `highlight` tokens. */
    highlight: 10,
  },
} as const;

/** Team passive (Singularity mode), from the team's IDE. Small on purpose: flavor, not a different game. */
export interface Passive {
  /** One line for the lobby, under the team name. */
  readonly text: string;
  /** Seconds taken off the dash cooldown when a dash hits an enemy. */
  readonly dashRefund: number;
  /** Multiplier on the knockback this team's dashes cause. */
  readonly knockback: number;
  /** Multiplier on the black hole stun this team suffers. */
  readonly stun: number;
  /** Share of the tokens knocked out of this team's balls that fly straight back to them. */
  readonly keepBack: number;
  /** Multiplier on movement speed. */
  readonly speed: number;
  /** Extra token pickup range (px). */
  readonly pickup: number;
}

const NO_PASSIVE = { dashRefund: 0, knockback: 1, stun: 1, keepBack: 0, speed: 1, pickup: 0 } as const;

export const PASSIVES: Record<'intellij' | 'clion' | 'goland' | 'pycharm' | 'rider' | 'webstorm', Passive> = {
  pycharm: { ...NO_PASSIVE, text: 'Hitting an enemy cuts dash cooldown by 0.25 s', dashRefund: 0.25 },
  clion: { ...NO_PASSIVE, text: '+12% knockback on dash hits', knockback: 1.12 },
  webstorm: { ...NO_PASSIVE, text: '20% shorter hallucination stun', stun: 0.8 },
  intellij: { ...NO_PASSIVE, text: '25% of knocked-out tokens fly back', keepBack: 0.25 },
  rider: { ...NO_PASSIVE, text: '+7% movement speed', speed: 1.07 },
  goland: { ...NO_PASSIVE, text: '+10 px token pickup range', pickup: 10 },
};

/**
 * "Who will I delegate this to?" scene between the lobby and the arena (scenes/DelegateScene.ts):
 * the JetBrains Air logo as a face picks its champions; two white gloves hold each team's marbles.
 * Times in seconds from the scene start, sizes in logical pixels.
 */
export const DELEGATE = {
  /** The scene ends and the arena starts (its kickoff VS intro follows). */
  duration: 5.2,
  logo: { x: 640, y: 236, size: 210, in: 0.5, glow: 0x9b6bff, talkPulse: 0.05 },
  bubble: { x: 640, y: 78, width: 820, height: 74, typeRate: 30 },
  /** Bubble lines: [start time, text]. */
  lines: [
    [0.6, 'New task in the queue… who do I delegate it to?'],
    [3.0, 'Who will be my champion?'],
  ] as readonly (readonly [number, string])[],
  /** The face leans toward a hand at these times (team 0 = left glove, 1 = right glove), null = center. */
  looks: [
    [1.7, 0],
    [2.4, 1],
    [3.0, null],
  ] as readonly (readonly [number, 0 | 1 | null])[],
  lean: { x: 26, angle: 7, duration: 0.35 },
  hands: {
    x: [330, 950],
    /** Center of the marble row in the palm. */
    y: 510,
    /** Rise from below the screen. */
    in: 0.3,
    inDuration: 0.7,
    bob: { amplitude: 7, period: 1.6 },
    /** The considered hand lifts and grows a little. */
    pick: { lift: 22, scale: 1.08 },
  },
  marble: { radius: 38, spacing: 76 },
  /** Team name and player names, under each glove. */
  captions: { titleY: 664, namesY: 696 },
  /** Hands throw toward the center, the screen flashes, the arena starts. */
  exit: 4.6,
  caption: 'JetBrains Air  ·  delegates your tasks to AI agents',
  depthFront: 10,
} as const;
