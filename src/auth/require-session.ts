import type { FastifyReply, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import type { AppAuth } from './auth.js';
import { logSecurityEvent } from '../lib/logging.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUserId?: string;
  }
}

export function requireSession(auth: AppAuth) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    request.authUserId = undefined;
    reply.header('cache-control', 'no-store');

    try {
      // Read authoritative storage without renewing or trusting a cached cookie.
      const result = await auth.api.getSession({
        headers: fromNodeHeaders(request.headers),
        query: { disableCookieCache: true, disableRefresh: true },
      });

      if (!result || result.session.expiresAt.getTime() <= Date.now()) {
        logSecurityEvent(
          request,
          'session_rejected',
          result ? 'expired' : 'session_not_found',
        );
        return reply.code(401).send({ error: 'Please sign in again.' });
      }

      request.authUserId = result.user.id;
    } catch {
      logSecurityEvent(request, 'session_check_failed', 'verification_failed');
      return reply.code(503).send({
        error: 'We could not check your sign-in. Please try again shortly.',
      });
    }
  };
}

export function createSessionGuard(auth: AppAuth | null) {
  if (auth) return requireSession(auth);
  return async (_request: FastifyRequest, reply: FastifyReply) =>
    reply.code(503).send({
      error: 'Sign-in is temporarily unavailable. Please try again later.',
    });
}

export function createOriginGuard(auth: AppAuth | null) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (auth && request.headers.origin !== auth.options.baseURL) {
      logSecurityEvent(request, 'origin_rejected', 'origin_mismatch');
      return reply.code(403).header('cache-control', 'no-store').send({
        error:
          'This request could not be verified. Refresh Aptus and try again.',
      });
    }
  };
}
