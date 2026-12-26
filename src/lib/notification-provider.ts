export type EmailProviderName = 'resend' | 'brevo' | 'mailtrap';

export const EMAIL_PROVIDER_ORDER: readonly EmailProviderName[] = [
  'resend',
  'brevo',
  'mailtrap',
];

export const DEFAULT_NOTIFICATION_FROM =
  'Hodivo Alerts <updates@alerts.hodivo.app>';

export interface EmailMessage {
  deliveryId: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface ParsedSender {
  name?: string;
  email: string;
}

export type ProviderAttemptOutcome =
  | { kind: 'accepted'; messageId: string }
  | { kind: 'quota_rejected'; reason: string }
  | { kind: 'ambiguous'; reason: string }
  | { kind: 'config_or_delivery_error'; reason: string };

export interface ProviderAttemptEvent {
  provider: EmailProviderName;
  outcome:
    | 'ATTEMPTING'
    | 'ACCEPTED'
    | 'SKIPPED_CAPACITY'
    | 'QUOTA_REJECTED'
    | 'AMBIGUOUS'
    | 'ERROR';
  messageId?: string;
  reason?: string;
}

export type SendFallbackResult =
  | { ok: true; provider: EmailProviderName; messageId: string }
  | {
      ok: false;
      kind: 'ambiguous' | 'error' | 'no_available_provider';
      provider?: EmailProviderName;
      reason: string;
    };

const PROVIDER_TIMEOUT_MS = 10_000;
const SIMPLE_EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export function parseSenderAddress(rawFrom: string): ParsedSender {
  const trimmed = rawFrom.trim();
  const bracketMatch = /^(.*?)\s*<([^<>]+)>$/.exec(trimmed);
  if (bracketMatch) {
    const name = bracketMatch[1].replace(/^"|"$/g, '').trim();
    const email = bracketMatch[2].trim();
    if (!SIMPLE_EMAIL_RE.test(email)) {
      throw new Error('NOTIFICATION_FROM contains an invalid email address.');
    }
    return name ? { name, email } : { email };
  }
  if (!SIMPLE_EMAIL_RE.test(trimmed)) {
    throw new Error('NOTIFICATION_FROM must be a valid email or Name <email>.');
  }
  return { email: trimmed };
}

export function validatePilotEmailConfig(env: NodeJS.ProcessEnv): {
  testEmail: string;
  from: string;
  configuredProviders: EmailProviderName[];
} {
  const testEmail = env.NOTIFICATION_TEST_EMAIL?.trim() ?? '';
  if (!SIMPLE_EMAIL_RE.test(testEmail)) {
    throw new Error(
      'NOTIFICATION_TEST_EMAIL must be set to a valid recipient email address.',
    );
  }
  const from = env.NOTIFICATION_FROM?.trim() || DEFAULT_NOTIFICATION_FROM;
  parseSenderAddress(from);

  const configuredProviders = EMAIL_PROVIDER_ORDER.filter((name) => {
    if (name === 'resend') return Boolean(env.RESEND_API_KEY?.trim());
    if (name === 'brevo') return Boolean(env.BREVO_API_KEY?.trim());
    return Boolean(env.MAILTRAP_API_TOKEN?.trim());
  });
  if (configuredProviders.length === 0) {
    throw new Error(
      'At least one provider credential is required (RESEND_API_KEY, BREVO_API_KEY, or MAILTRAP_API_TOKEN).',
    );
  }

  return { testEmail, from, configuredProviders };
}

function getProviderKey(
  provider: EmailProviderName,
  env: NodeJS.ProcessEnv,
): string | null {
  if (provider === 'resend') return env.RESEND_API_KEY?.trim() || null;
  if (provider === 'brevo') return env.BREVO_API_KEY?.trim() || null;
  return env.MAILTRAP_API_TOKEN?.trim() || null;
}

async function readJsonSafely(
  response: Response,
): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await response.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

async function sendViaResend(
  email: EmailMessage,
  apiKey: string,
  fetchFn: typeof fetch,
): Promise<ProviderAttemptOutcome> {
  let response: Response;
  try {
    response = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `hodivo-delivery-${email.deliveryId}`,
      },
      body: JSON.stringify({
        from: email.from,
        to: [email.to],
        subject: email.subject,
        text: email.text,
        ...(email.html ? { html: email.html } : {}),
      }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch {
    return { kind: 'ambiguous', reason: 'resend: request failed or timed out' };
  }

  const body = await readJsonSafely(response);
  if (!response.ok) {
    const errorName = typeof body?.name === 'string' ? body.name : '';
    if (
      response.status === 429 &&
      (errorName === 'daily_quota_exceeded' ||
        errorName === 'monthly_quota_exceeded')
    ) {
      return { kind: 'quota_rejected', reason: `resend: ${errorName}` };
    }
    if (response.status >= 500 || response.status === 408) {
      return { kind: 'ambiguous', reason: `resend: HTTP ${response.status}` };
    }
    return {
      kind: 'config_or_delivery_error',
      reason: `resend: HTTP ${response.status}`,
    };
  }

  const messageId = typeof body?.id === 'string' ? body.id.trim() : '';
  if (!messageId) {
    return {
      kind: 'ambiguous',
      reason: 'resend: unreadable acceptance response',
    };
  }
  return { kind: 'accepted', messageId };
}

async function sendViaBrevo(
  email: EmailMessage,
  apiKey: string,
  fetchFn: typeof fetch,
): Promise<ProviderAttemptOutcome> {
  const sender = parseSenderAddress(email.from);
  let response: Response;
  try {
    response = await fetchFn('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      redirect: 'error',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify({
        sender,
        to: [{ email: email.to }],
        subject: email.subject,
        textContent: email.text,
        ...(email.html ? { htmlContent: email.html } : {}),
      }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch {
    return { kind: 'ambiguous', reason: 'brevo: request failed or timed out' };
  }

  const body = await readJsonSafely(response);
  if (!response.ok) {
    const code = typeof body?.code === 'string' ? body.code : '';
    if (
      response.status === 402 ||
      code === 'not_enough_credits' ||
      code === 'credit_limit_exceeded'
    ) {
      return {
        kind: 'quota_rejected',
        reason: `brevo: quota/credits exhausted (HTTP ${response.status})`,
      };
    }
    if (response.status >= 500 || response.status === 408) {
      return { kind: 'ambiguous', reason: `brevo: HTTP ${response.status}` };
    }
    return {
      kind: 'config_or_delivery_error',
      reason: `brevo: HTTP ${response.status}`,
    };
  }

  const messageId =
    typeof body?.messageId === 'string' ? body.messageId.trim() : '';
  if (!messageId) {
    return {
      kind: 'ambiguous',
      reason: 'brevo: unreadable acceptance response',
    };
  }
  return { kind: 'accepted', messageId };
}

async function sendViaMailtrap(
  email: EmailMessage,
  apiToken: string,
  fetchFn: typeof fetch,
): Promise<ProviderAttemptOutcome> {
  const from = parseSenderAddress(email.from);
  let response: Response;
  try {
    response = await fetchFn('https://send.api.mailtrap.io/api/send', {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [{ email: email.to }],
        subject: email.subject,
        text: email.text,
        ...(email.html ? { html: email.html } : {}),
      }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch {
    return {
      kind: 'ambiguous',
      reason: 'mailtrap: request failed or timed out',
    };
  }

  const body = await readJsonSafely(response);
  if (!response.ok) {
    const errors = Array.isArray(body?.errors) ? body.errors.join(' ') : '';
    if (
      response.status === 402 ||
      (response.status === 429 && /limit|quota/i.test(errors))
    ) {
      return {
        kind: 'quota_rejected',
        reason: `mailtrap: quota rejected (HTTP ${response.status})`,
      };
    }
    if (response.status >= 500 || response.status === 408) {
      return { kind: 'ambiguous', reason: `mailtrap: HTTP ${response.status}` };
    }
    return {
      kind: 'config_or_delivery_error',
      reason: `mailtrap: HTTP ${response.status}`,
    };
  }

  const messageIds = Array.isArray(body?.message_ids) ? body.message_ids : [];
  const messageId =
    typeof messageIds[0] === 'string' ? messageIds[0].trim() : '';
  if (!messageId) {
    return {
      kind: 'ambiguous',
      reason: 'mailtrap: unreadable acceptance response',
    };
  }
  return { kind: 'accepted', messageId };
}

export async function sendDeliveryWithFallback(options: {
  email: EmailMessage;
  env: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
  order?: readonly EmailProviderName[];
  checkCapacity?: (
    provider: EmailProviderName,
  ) => Promise<{ available: boolean; reason?: string }>;
  onAttemptEvent?: (event: ProviderAttemptEvent) => Promise<void>;
}): Promise<SendFallbackResult> {
  const fetchFn = options.fetchFn ?? fetch;

  for (const provider of options.order ?? EMAIL_PROVIDER_ORDER) {
    const key = getProviderKey(provider, options.env);
    if (!key) continue;

    if (options.checkCapacity) {
      const capacity = await options.checkCapacity(provider);
      if (!capacity.available) {
        await options.onAttemptEvent?.({
          provider,
          outcome: 'SKIPPED_CAPACITY',
          reason: capacity.reason ?? `${provider}: capacity exhausted`,
        });
        continue;
      }
    }

    await options.onAttemptEvent?.({
      provider,
      outcome: 'ATTEMPTING',
    });

    const outcome =
      provider === 'resend'
        ? await sendViaResend(options.email, key, fetchFn)
        : provider === 'brevo'
          ? await sendViaBrevo(options.email, key, fetchFn)
          : await sendViaMailtrap(options.email, key, fetchFn);

    if (outcome.kind === 'accepted') {
      await options.onAttemptEvent?.({
        provider,
        outcome: 'ACCEPTED',
        messageId: outcome.messageId,
      });
      return { ok: true, provider, messageId: outcome.messageId };
    }

    if (outcome.kind === 'quota_rejected') {
      await options.onAttemptEvent?.({
        provider,
        outcome: 'QUOTA_REJECTED',
        reason: outcome.reason,
      });
      continue;
    }

    if (outcome.kind === 'ambiguous') {
      await options.onAttemptEvent?.({
        provider,
        outcome: 'AMBIGUOUS',
        reason: outcome.reason,
      });
      return {
        ok: false,
        kind: 'ambiguous',
        provider,
        reason: outcome.reason,
      };
    }

    await options.onAttemptEvent?.({
      provider,
      outcome: 'ERROR',
      reason: outcome.reason,
    });
    return {
      ok: false,
      kind: 'error',
      provider,
      reason: outcome.reason,
    };
  }

  return {
    ok: false,
    kind: 'no_available_provider',
    reason: 'All configured email providers are out of capacity or quota.',
  };
}
