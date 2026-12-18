export type AuthConfig = {
  origin: string;
  secret: string;
  authRedisUrl?: string;
} & (
  | { localDummy: true }
  | { localDummy?: never; googleClientId: string; googleClientSecret: string }
);

export function readAuthConfig(
  env: NodeJS.ProcessEnv = process.env,
): AuthConfig | null {
  if (env.AUTH_ENABLED === undefined || env.AUTH_ENABLED === 'false')
    return null;
  if (env.AUTH_ENABLED !== 'true')
    throw new Error('AUTH_ENABLED must be true or false.');

  const required = (name: string) => {
    const value = env[name]?.trim();
    if (!value || value.length > 4096)
      throw new Error(`Configure ${name} on the backend.`);
    return value;
  };
  const url = new URL(required('BETTER_AUTH_URL'));
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' &&
      !(local && env.NODE_ENV !== 'production' && url.protocol === 'http:'))
  ) {
    throw new Error(
      'BETTER_AUTH_URL must be an exact HTTPS origin (HTTP is local-development only).',
    );
  }
  const secret = required('BETTER_AUTH_SECRET');
  if (secret.length < 32)
    throw new Error(
      'BETTER_AUTH_SECRET must contain at least 32 random characters.',
    );
  const authRedisUrl = env.AUTH_REDIS_URL?.trim();
  const common = {
    origin: url.origin,
    secret,
    ...(authRedisUrl ? { authRedisUrl } : {}),
  };
  if (
    env.HODIVO_LOCAL_AUTH === '1' &&
    env.NODE_ENV === 'development' &&
    env.HOST === '127.0.0.1' &&
    url.origin === 'http://localhost:8080' &&
    env.DATABASE_URL ===
      'postgresql://hodivo:hodivo-dev@127.0.0.1:55432/hodivo' &&
    env.SLAVE_DATABASE_URL ===
      'postgresql://hodivo:hodivo-dev@127.0.0.1:55433/hodivo' &&
    authRedisUrl === 'redis://127.0.0.1:56379/1'
  )
    return { ...common, localDummy: true };
  return {
    ...common,
    googleClientId: required('GOOGLE_CLIENT_ID'),
    googleClientSecret: required('GOOGLE_CLIENT_SECRET'),
  };
}
