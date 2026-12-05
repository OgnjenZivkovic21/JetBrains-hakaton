/** WebSocket URL on the same host that served the page (works for Vite dev proxy and Ktor). */
export function socketUrl(path: '/ws/host' | '/ws/player'): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${scheme}://${location.host}${path}`;
}

export function sendJson(socket: WebSocket | null, message: object): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}
