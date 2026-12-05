/**
 * Banter: short, friendly, developer-themed lines, grouped by game event.
 * All lines live here. Keep them short enough for a speech bubble.
 */

export type BanterEvent = 'join' | 'roundStart' | 'token' | 'collision' | 'leadChange' | 'roundEnd' | 'winner';

const LINES: Record<BanterEvent, readonly string[]> = {
  join: [
    'Agent online. Coffee not found.',
    'Booting up… loading opinions.',
    'Hello, world! Literally.',
    'Who wrote this spec?',
  ],
  roundStart: [
    'Sprint started. No pressure.',
    'Ship it by the end of the round!',
    'Let\'s pair program this arena.',
    'Standup is over, go go go!',
  ],
  token: [
    'Token acquired!',
    'Context window +1',
    'Mine. Committed.',
    'That one compiled first try.',
    'Tokens go brrr.',
    'Smart completion, baby!',
    'Added to the backlog.',
  ],
  collision: [
    'Merge conflict!',
    'Hey, that was my branch!',
    'Rebase yourself!',
    'Pair programming, but rude.',
    'Who force-pushed into me?',
    'Lock contention detected.',
  ],
  leadChange: [
    'New tech lead in town.',
    'Promoted to senior agent!',
    'Look at me, I\'m the main branch now.',
    'Refactored my way to the top.',
  ],
  roundEnd: [
    'Code freeze!',
    'Ship it!',
    'Deploying on a Friday…',
    'Works on my machine.',
  ],
  winner: [
    'Ship it. I\'ll write the docs later.',
    'Zero bugs. Allegedly.',
    'Green build, green team!',
    'Merged to main. Celebrate!',
  ],
};

const lastLine = new Map<BanterEvent, string>();

/** Random line for an event, never the same line twice in a row. */
export function banter(event: BanterEvent): string {
  const lines = LINES[event];
  let line = lines[Math.floor(Math.random() * lines.length)];
  if (lines.length > 1 && line === lastLine.get(event)) {
    line = lines[(lines.indexOf(line) + 1) % lines.length];
  }
  lastLine.set(event, line);
  return line;
}
