// Sends the morning or evening digest. Without --send it only prints what it would do.
// Usage: node --env-file=.env --import tsx src/email-digest/sender/run.ts [--send | --test-to <email>]
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_NOTIFICATION_FROM,
  parseSenderAddress,
  sendDeliveryWithFallback,
} from '../../lib/notification-provider.js';
import { openSendRecord, takeRunLock } from './send-record.js';
import { runDigest } from './run-digest.js';
import { writeWording } from './write-email.js';

async function main(argv: string[], env: NodeJS.ProcessEnv) {
  const testAt = argv.indexOf('--test-to');
  const testTo = testAt === -1 ? null : (argv[testAt + 1] ?? '');
  const mode =
    testTo !== null ? 'test' : argv.includes('--send') ? 'send' : 'dry';
  const { DIGEST_API_URL, DIGEST_TOKEN, DIGEST_LAUNCH_DATE } = env;
  if (!DIGEST_API_URL || !DIGEST_TOKEN || !DIGEST_LAUNCH_DATE) {
    throw new Error(
      'Set DIGEST_API_URL, DIGEST_TOKEN and DIGEST_LAUNCH_DATE (YYYY-MM-DD).',
    );
  }
  if (testTo !== null && !testTo.includes('@')) {
    throw new Error('--test-to needs an email address.');
  }
  const path = env.DIGEST_DB_PATH || 'outputs/email-digest.sqlite';
  if (!takeRunLock(`${path}.lock`)) throw new Error('Another run is working.');

  const providers = (env.DIGEST_EMAIL_PROVIDERS || 'resend,brevo')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => ['brevo', 'resend', 'mailtrap'].includes(name)) as (
    'brevo' | 'resend' | 'mailtrap'
  )[];
  if (!providers.length)
    throw new Error('DIGEST_EMAIL_PROVIDERS is not valid.');

  const from = env.NOTIFICATION_FROM?.trim() || DEFAULT_NOTIFICATION_FROM;
  parseSenderAddress(from); // A bad address must stop the run before anything is claimed.

  const record = openSendRecord(path);
  try {
    const result = await runDigest({
      mode,
      testTo,
      record,
      apiUrl: DIGEST_API_URL,
      token: DIGEST_TOKEN,
      launchDate: DIGEST_LAUNCH_DATE,
      from,
      now: new Date(),
      write: writeWording,
      send: (email) =>
        sendDeliveryWithFallback({ email, env, order: providers }),
    });
    console.log(JSON.stringify({ mode, ...result }));
    if (result.failed || result.unsure) process.exitCode = 1;
  } finally {
    record.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main(process.argv.slice(2), process.env);
}
