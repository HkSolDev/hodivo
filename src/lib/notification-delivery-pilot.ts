import type { PrismaClient } from '../../generated/prisma/index.js';
import {
  buildAdmitCardEmail,
  buildJobPublishedEmail,
} from './notification-email-template.js';
import { getNotificationExpiryCutoff } from './notification-outbox.js';
import {
  sendDeliveryWithFallback,
  validatePilotEmailConfig,
  type EmailProviderName,
} from './notification-provider.js';

export type PilotDeliveryResult =
  | {
      status: 'sent';
      deliveryId: string;
      provider: EmailProviderName;
      providerMessageId: string;
      acceptedAt: string;
    }
  | {
      status:
        | 'not_found'
        | 'already_processed'
        | 'recipient_mismatch'
        | 'ineligible'
        | 'already_claimed';
      deliveryId: string;
      reason: string;
    }
  | {
      status: 'reconciliation_required' | 'failed';
      deliveryId: string;
      provider?: EmailProviderName;
      reason: string;
    };

/**
 * Checks local DB count for Brevo sends today UTC when BREVO_DAILY_LIMIT is set.
 * Note: Account-wide Brevo capacity across external senders is outside this pilot;
 * without BREVO_DAILY_LIMIT, capacity is assumed available until Brevo returns 402/quota.
 */
export async function checkLocalBrevoCapacity(
  slave: PrismaClient,
  env: NodeJS.ProcessEnv,
  now: Date = new Date(),
): Promise<{ available: boolean; reason?: string }> {
  const rawLimit = env.BREVO_DAILY_LIMIT?.trim();
  if (!rawLimit) return { available: true };
  const limit = Number(rawLimit);
  if (!Number.isFinite(limit) || limit < 0) return { available: true };

  const startOfUtcDay = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const sentToday = await slave.notificationDelivery.count({
    where: {
      provider: 'brevo',
      acceptedAt: { gte: startOfUtcDay },
    },
  });
  if (sentToday >= limit) {
    return {
      available: false,
      reason: `brevo: local daily limit reached (${sentToday}/${limit})`,
    };
  }
  return { available: true };
}

export async function sendPilotDeliveryOnce(options: {
  deliveryId: string;
  slave: PrismaClient;
  env?: NodeJS.ProcessEnv;
  now?: Date;
  fetchFn?: typeof fetch;
  checkCapacity?: (
    provider: EmailProviderName,
  ) => Promise<{ available: boolean; reason?: string }>;
  onAfterProviderAcceptBeforeDb?: (info: {
    provider: EmailProviderName;
    messageId: string;
  }) => void | Promise<void>;
}): Promise<PilotDeliveryResult> {
  const env = options.env ?? process.env;
  const deliveryId = options.deliveryId.trim();
  if (!deliveryId) {
    throw new Error('Delivery ID is required.');
  }

  // Validate configuration before claiming any row.
  const config = validatePilotEmailConfig(env);
  const now = options.now ?? new Date();

  const delivery = await options.slave.notificationDelivery.findUnique({
    where: { id: deliveryId },
    include: {
      user: { select: { email: true } },
      event: {
        include: {
          notice: { include: { recruitment: { select: { title: true } } } },
          post: { include: { source: { select: { name: true } } } },
        },
      },
    },
  });

  if (!delivery) {
    return {
      status: 'not_found',
      deliveryId,
      reason: 'Notification delivery not found.',
    };
  }

  if (delivery.reconciliationRequired || delivery.status === 'CLAIMED') {
    return {
      status: 'already_processed',
      deliveryId,
      reason: `Delivery is in ${delivery.status} state and requires reconciliation (provider=${delivery.provider ?? 'unknown'}).`,
    };
  }

  if (delivery.status !== 'QUEUED') {
    return {
      status: 'already_processed',
      deliveryId,
      reason: `Delivery already processed with status ${delivery.status}.`,
    };
  }

  if (delivery.user.email.toLowerCase() !== config.testEmail.toLowerCase()) {
    return {
      status: 'recipient_mismatch',
      deliveryId,
      reason: 'Delivery recipient does not match NOTIFICATION_TEST_EMAIL.',
    };
  }

  const { event } = delivery;
  const isUnexpired = event.createdAt > getNotificationExpiryCutoff(now);
  const isEligibleAdmitCard =
    event.eventType === 'ADMIT_CARD_PUBLISHED' &&
    Boolean(event.notice) &&
    event.notice?.status === 'PUBLISHED' &&
    Boolean(event.notice?.verifiedAt);
  const isEligibleJob =
    event.eventType === 'JOB_PUBLISHED' &&
    Boolean(event.post) &&
    Boolean(event.post?.publishedAt);

  if (
    delivery.channel !== 'EMAIL' ||
    !isUnexpired ||
    (!isEligibleAdmitCard && !isEligibleJob)
  ) {
    return {
      status: 'ineligible',
      deliveryId,
      reason:
        'Delivery must target an unexpired published job or verified admit-card notice.',
    };
  }

  // Conditional atomic claim: QUEUED -> CLAIMED.
  const claimed = await options.slave.notificationDelivery.updateMany({
    where: {
      id: deliveryId,
      status: 'QUEUED',
      reconciliationRequired: false,
    },
    data: {
      status: 'CLAIMED',
      claimedAt: new Date(),
      attemptCount: { increment: 1 },
    },
  });
  if (claimed.count === 0) {
    return {
      status: 'already_claimed',
      deliveryId,
      reason: 'Delivery was claimed by another run.',
    };
  }

  const rendered =
    event.eventType === 'JOB_PUBLISHED' && event.post
      ? buildJobPublishedEmail({
          id: event.post.id,
          slug: event.post.slug,
          postName: event.post.postName,
          organization: event.post.organization,
          sourceName: event.post.source.name,
          applicationLastDate: event.post.applicationLastDate,
          vacancies: event.post.vacancies,
          payLevel: event.post.payLevel,
          educationRequired: event.post.educationRequired,
          reviewedDetails: event.post.reviewedDetails,
          isPreview: true,
        })
      : buildAdmitCardEmail({
          slug: event.notice!.slug,
          title: event.notice!.title,
          summary: event.notice!.summary,
          examTitle: event.notice!.recruitment.title,
          recipientTracksRecruitment: true,
        });

  const capacityChecker =
    options.checkCapacity ??
    (async (provider: EmailProviderName) =>
      provider === 'brevo'
        ? checkLocalBrevoCapacity(options.slave, env, now)
        : { available: true });

  const result = await sendDeliveryWithFallback({
    email: {
      deliveryId,
      from: config.from,
      to: delivery.user.email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    },
    env,
    fetchFn: options.fetchFn,
    checkCapacity: capacityChecker,
    onAttemptEvent: async (attempt) => {
      if (attempt.outcome === 'ATTEMPTING') {
        await options.slave.$transaction([
          options.slave.notificationDelivery.update({
            where: { id: deliveryId },
            data: {
              provider: attempt.provider,
              reconciliationRequired: true,
            },
          }),
          options.slave.notificationDeliveryAttempt.create({
            data: {
              deliveryId,
              provider: attempt.provider,
              outcome: 'ATTEMPTING',
            },
          }),
        ]);
        return;
      }

      if (attempt.outcome === 'ACCEPTED') {
        await options.onAfterProviderAcceptBeforeDb?.({
          provider: attempt.provider,
          messageId: attempt.messageId!,
        });
        const acceptedAt = new Date();
        await options.slave.$transaction([
          options.slave.notificationDelivery.update({
            where: { id: deliveryId },
            data: {
              status: 'SENT',
              provider: attempt.provider,
              providerMessageId: attempt.messageId,
              acceptedAt,
              sentAt: acceptedAt,
              reconciliationRequired: false,
              lastError: null,
            },
          }),
          options.slave.notificationDeliveryAttempt.create({
            data: {
              deliveryId,
              provider: attempt.provider,
              outcome: 'ACCEPTED',
              providerMessageId: attempt.messageId,
            },
          }),
        ]);
        return;
      }

      await options.slave.notificationDeliveryAttempt.create({
        data: {
          deliveryId,
          provider: attempt.provider,
          outcome: attempt.outcome,
          errorMessage: attempt.reason ?? null,
        },
      });
    },
  });

  if (result.ok) {
    const saved = await options.slave.notificationDelivery.findUniqueOrThrow({
      where: { id: deliveryId },
      select: { acceptedAt: true },
    });
    return {
      status: 'sent',
      deliveryId,
      provider: result.provider,
      providerMessageId: result.messageId,
      acceptedAt: (saved.acceptedAt ?? new Date()).toISOString(),
    };
  }

  if (result.kind === 'ambiguous') {
    await options.slave.notificationDelivery.update({
      where: { id: deliveryId },
      data: {
        status: 'CLAIMED',
        provider: result.provider ?? null,
        reconciliationRequired: true,
        lastError: result.reason,
      },
    });
    return {
      status: 'reconciliation_required',
      deliveryId,
      provider: result.provider,
      reason: result.reason,
    };
  }

  await options.slave.notificationDelivery.update({
    where: { id: deliveryId },
    data: {
      status: 'FAILED',
      provider: result.provider ?? null,
      reconciliationRequired: false,
      lastError: result.reason,
    },
  });
  return {
    status: 'failed',
    deliveryId,
    provider: result.provider,
    reason: result.reason,
  };
}
