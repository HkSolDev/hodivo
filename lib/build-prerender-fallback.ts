import { connection } from 'next/server';

/**
 * Allows `next build` in CI and Docker (where no backend is running) to defer
 * an unreachable static-path ISR catalogue to request time instead of failing
 * the build or baking empty HTML into the cache.
 */
export async function deferCataloguePrerenderOnBuild(
  unavailableMessage: string,
): Promise<never> {
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    await connection();
  }
  throw new Error(unavailableMessage);
}
