import {
  AnswerKeyStatus,
  NotificationOutboxEventType,
  RecruitmentUpdateKind,
  type Prisma,
} from '../../generated/prisma/index.js';

export type NotificationOutboxTxClient = Pick<
  Prisma.TransactionClient,
  'notificationOutboxEvent'
>;

type NotificationOutboxTarget =
  | { postId: string; paperId?: undefined; noticeId?: undefined }
  | { paperId: string; postId?: undefined; noticeId?: undefined }
  | { noticeId: string; postId?: undefined; paperId?: undefined };

const EXAM_UPDATE_EVENT_TYPES: Record<
  RecruitmentUpdateKind,
  NotificationOutboxEventType
> = {
  ADMIT_CARD: NotificationOutboxEventType.ADMIT_CARD_PUBLISHED,
  RESULT: NotificationOutboxEventType.RESULT_PUBLISHED,
  CITY_DETAILS: NotificationOutboxEventType.CITY_DETAILS_PUBLISHED,
};

async function recordNotificationOutboxEvent(
  db: NotificationOutboxTxClient,
  eventType: NotificationOutboxEventType,
  dedupeKey: string,
  target: NotificationOutboxTarget,
): Promise<void> {
  await db.notificationOutboxEvent.createMany({
    data: [
      {
        ...target,
        eventType,
        dedupeKey,
        status: 'PENDING',
      },
    ],
    skipDuplicates: true,
  });
}

export async function recordJobNotificationOutbox(
  db: NotificationOutboxTxClient,
  postId: string,
): Promise<void> {
  await recordNotificationOutboxEvent(
    db,
    NotificationOutboxEventType.JOB_PUBLISHED,
    `JOB_PUBLISHED:${postId}`,
    { postId },
  );
}

export async function recordPaperNotificationOutbox(
  db: NotificationOutboxTxClient,
  paperId: string,
): Promise<void> {
  await recordNotificationOutboxEvent(
    db,
    NotificationOutboxEventType.PAPER_PUBLISHED,
    `PAPER_PUBLISHED:${paperId}`,
    { paperId },
  );
}

export async function recordAnswerKeyNotificationOutbox(
  db: NotificationOutboxTxClient,
  paperId: string,
  answerKeyStatus: Exclude<AnswerKeyStatus, 'NONE'>,
): Promise<void> {
  await recordNotificationOutboxEvent(
    db,
    NotificationOutboxEventType.ANSWER_KEY_PUBLISHED,
    `ANSWER_KEY_PUBLISHED:${paperId}:${answerKeyStatus}`,
    { paperId },
  );
}

export async function recordExamUpdateNotificationOutbox(
  db: NotificationOutboxTxClient,
  noticeId: string,
  kind: RecruitmentUpdateKind,
): Promise<void> {
  const eventType = EXAM_UPDATE_EVENT_TYPES[kind];
  await recordNotificationOutboxEvent(
    db,
    eventType,
    `${eventType}:${noticeId}`,
    { noticeId },
  );
}
