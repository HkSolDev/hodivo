import { isIPv4, isIPv6 } from 'node:net';
import type { FastifyRequest } from 'fastify';

// request.ip is our own tunnel or frontend, the same for every visitor.
// Cloudflare overwrites cf-connecting-ip, so it can be trusted only while the
// API has no published port and is reached through the tunnel.
export function visitorIp(
  request: Pick<FastifyRequest, 'headers' | 'ip'>,
): string {
  const header = request.headers['cf-connecting-ip'];
  if (typeof header !== 'string') return request.ip;
  if (isIPv4(header)) return header;
  if (!isIPv6(header) || header.includes('%')) return request.ip;
  return ipv6Network(header);
}

// One connection usually holds a whole /64, so limiting single IPv6 addresses
// would let it take a fresh allowance, and fill the limiter, at will.
function ipv6Network(address: string): string {
  const short = new URL(`http://[${address}]`).hostname.slice(1, -1);
  if (short.startsWith('::ffff:')) return short;
  const [head = '', tail = ''] = short.split('::');
  const start = head ? head.split(':') : [];
  const end = tail ? tail.split(':') : [];
  const zeros = Array<string>(8 - start.length - end.length).fill('0');
  return `${[...start, ...zeros, ...end].slice(0, 4).join(':')}::/64`;
}
