import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

// request.ip is our own tunnel or frontend, the same for every visitor.
// Cloudflare overwrites cf-connecting-ip, so it can be trusted only while the
// API has no published port and is reached through the tunnel.
export function visitorIp(
  request: Pick<FastifyRequest, 'headers' | 'ip'>,
): string {
  const header = request.headers['cf-connecting-ip'];
  return typeof header === 'string' && isIP(header) ? header : request.ip;
}
