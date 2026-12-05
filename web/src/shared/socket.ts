/** WebSocket URL helper. Uses the page origin so phones on the LAN reach the same host. */
export function wsUrl(path: string): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}${path}`;
}

export function hostWsUrl(): string {
  return wsUrl('/ws/host');
}

export function playerWsUrl(): string {
  return wsUrl('/ws/player');
}
