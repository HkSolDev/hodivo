import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { authDatabase } from './helpers/auth-database.js';

const connection = process.env.TEST_DATABASE_URL;
const token = 'fictional-notification-outbox-test-token';
const importExamUpdatesUrl = '/api/admin/import-exam-updates';
const importPapersUrl = '/api/admin/import-papers';
const importJobsUrl = '/api/admin/import-jobs';

function makeAdmitCard(overrides: Record<string, unknown> = {}) {
  return {
    recruitment: {
      identityKey: 'ssc:cgl-2026-notif',
      issuerKey: 'ssc',
      title: 'SSC CGL 2026',
      cycleLabel: '2026',
      advertisementNumber: 'CGL/2026/01',
    },
    slug: 'ssc-cgl-2026-tier1-admit-card',
    sourceItemKey: 'notice-cgl-2026-tier1-admit',
    kind: 'ADMIT_CARD',
    scope: 'RECRUITMENT_WIDE',
    stage: 'TIER_1',
    title: 'SSC CGL 2026 Tier 1 Admit Card',
    summary: 'Admit card released.',
    officialNoticeUrl: 'https://ssc.gov.in/notices/cgl-2026-admit',
    officialPublishedAt: '2026-12-10T00:00:00.000Z',
    verifiedAt: '2026-12-10T01:00:00.000Z',
    publicationStatus: 'PUBLISHED',
    details: {
      availability: 'AVAILABLE',
      portalUrl: 'https://ssc.gov.in/admit-portal',
    },
    ...overrides,
  };
}

function makePaper(overrides: Record<string, unknown> = {}) {
  return {
    examKey: 'ssc-cgl',
    slug: 'ssc-cgl-2026-tier1-shift1',
    examName: 'SSC CGL',
    title: 'SSC CGL 2026 Tier 1 Shift 1',
    year: 2026,
    stageOrPaper: 'Tier 1',
    language: 'English',
    questionPaperR2Url: 'https://cdn.hodivo.app/papers/ssc-cgl-2026-t1-s1.pdf',
    questionPaperOfficialUrl: 'https://ssc.gov.in/papers/cgl-2026-t1-s1.pdf',
    questionPaperHash: 'a'.repeat(64),
    questionPaperSizeBytes: 102400,
    answerKeyStatus: 'NONE',
    isPublished: true,
    ...overrides,
  };
}

function makeJobBundle(index: number, overrides: Record<string, unknown> = {}) {
  return {
    source: {
      name: `Commission ${index}`,
      url: `https://agency-${index}.gov.in/notices/advt-${index}`,
      officialSiteUrl: `https://agency-${index}.gov.in`,
    },
    researchDetails: {
      advertisementNumber: `ADVT-${index}/2026`,
      officialPostedDate: '2026-11-01',
      locations: ['All India'],
      employmentType: 'Permanent',
      pay: {
        minimum_amount: 35400,
        maximum_amount: 112400,
        currency: 'INR',
        period: 'MONTH',
      },
    },
    posts: [
      {
        postName: `Assistant Engineer ${index}`,
        organization: `Commission ${index}`,
        vacancies: 10 + index,
        payLevel: 'Level-6',
        minAge: 21,
        maxAge: 30,
        applicationLastDate: '2026-12-31',
        educationRequired: 'Bachelor of Engineering',
        minEducationLevel: 'BACHELORS',
        ...overrides,
      },
    ],
  };
}

test(
  'isolated database: NotificationOutboxEvent across exam updates, papers/answer keys, jobs, rollback, and CHECK constraint',
  { skip: !connection },
  async (t) => {
    const { database, client } = await authDatabase(t, connection!);
    const publishEvents = async () => new Set<string>();
    const app = buildApp(
      undefined,
      { AUTH_ENABLED: 'false', INGEST_TOKEN: token },
      database,
      undefined,
      undefined,
      { database, publishEvents },
    );
    t.after(() => app.close());

    const postAdmin = (
      url: string,
      idempotencyKey: string,
      payload: Record<string, unknown>,
    ) =>
      app.inject({
        method: 'POST',
        url,
        headers: {
          authorization: `Bearer ${token}`,
          'idempotency-key': idempotencyKey,
        },
        payload,
      });

    // 1. Exam updates: ADMIT_CARD, RESULT, CITY_DETAILS each emit 1 event; DRAFT emits 0.
    const draftAdmit = makeAdmitCard({
      slug: 'ssc-cgl-2026-tier2-admit-card',
      sourceItemKey: 'notice-cgl-2026-tier2-admit',
      stage: 'TIER_2',
      publicationStatus: 'DRAFT',
      verifiedAt: null,
    });
    const resultNotice = {
      recruitment: {
        identityKey: 'ssc:cgl-2026-notif',
        issuerKey: 'ssc',
        title: 'SSC CGL 2026',
        cycleLabel: '2026',
        advertisementNumber: 'CGL/2026/01',
      },
      slug: 'ssc-cgl-2026-tier1-result',
      sourceItemKey: 'notice-cgl-2026-tier1-result',
      kind: 'RESULT',
      scope: 'RECRUITMENT_WIDE',
      stage: 'TIER_1',
      title: 'SSC CGL 2026 Tier 1 Result',
      summary: 'Result declared.',
      officialNoticeUrl: 'https://ssc.gov.in/notices/cgl-2026-result',
      officialPublishedAt: '2026-12-11T00:00:00.000Z',
      verifiedAt: '2026-12-11T01:00:00.000Z',
      publicationStatus: 'PUBLISHED',
      details: { listType: 'SHORTLIST', lists: [] },
    };
    const cityNotice = makeAdmitCard({
      slug: 'ssc-cgl-2026-tier1-city',
      sourceItemKey: 'notice-cgl-2026-tier1-city',
      kind: 'CITY_DETAILS',
      title: 'SSC CGL 2026 Tier 1 City Intimation',
    });

    const mixedUpdatesRes = await postAdmin(
      importExamUpdatesUrl,
      'notif-mixed-exam-updates',
      { updates: [makeAdmitCard(), draftAdmit, resultNotice, cityNotice] },
    );
    assert.equal(mixedUpdatesRes.statusCode, 200);
    const mixedItems = mixedUpdatesRes.json().items as Array<{ id: string }>;
    const [admitId, draftId, resultId, cityId] = mixedItems.map((i) => i.id);

    const admitEvents = await database.notificationOutboxEvent.findMany({
      where: { noticeId: admitId },
    });
    assert.equal(admitEvents.length, 1);
    assert.equal(admitEvents[0].eventType, 'ADMIT_CARD_PUBLISHED');
    assert.equal(admitEvents[0].dedupeKey, `ADMIT_CARD_PUBLISHED:${admitId}`);
    assert.equal(admitEvents[0].postId, null);
    assert.equal(admitEvents[0].paperId, null);
    assert.equal(admitEvents[0].fanoutCompletedAt, null);

    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { noticeId: draftId },
      }),
      0,
    );
    assert.equal(
      (
        await database.notificationOutboxEvent.findUniqueOrThrow({
          where: { dedupeKey: `RESULT_PUBLISHED:${resultId}` },
        })
      ).eventType,
      'RESULT_PUBLISHED',
    );
    assert.equal(
      (
        await database.notificationOutboxEvent.findUniqueOrThrow({
          where: { dedupeKey: `CITY_DETAILS_PUBLISHED:${cityId}` },
        })
      ).eventType,
      'CITY_DETAILS_PUBLISHED',
    );

    // Replay & ordinary edit leave count at 1.
    assert.equal(
      (
        await postAdmin(importExamUpdatesUrl, 'notif-mixed-exam-updates', {
          updates: [makeAdmitCard(), draftAdmit, resultNotice, cityNotice],
        })
      ).json().replayed,
      true,
    );
    await postAdmin(importExamUpdatesUrl, 'notif-admit-ordinary-edit', {
      updates: [makeAdmitCard({ title: 'SSC CGL 2026 Tier 1 Admit (Edited)' })],
    });
    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { noticeId: admitId },
      }),
      1,
    );

    // Concurrent promotion of DRAFT admit card -> PUBLISHED produces 1 event.
    const promoted = {
      ...draftAdmit,
      publicationStatus: 'PUBLISHED',
      verifiedAt: '2026-12-12T01:00:00.000Z',
    };
    await Promise.all([
      postAdmin(importExamUpdatesUrl, 'notif-promote-a', {
        updates: [promoted],
      }),
      postAdmin(importExamUpdatesUrl, 'notif-promote-b', {
        updates: [promoted],
      }),
    ]);
    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { noticeId: draftId },
      }),
      1,
    );

    // 2. Papers & Answer Keys: mixed batch (published + draft), promotion, and answer-key transitions.
    const paperRes = await postAdmin(importPapersUrl, 'notif-papers-mixed', {
      papers: [
        makePaper(),
        makePaper({
          slug: 'ssc-cgl-2026-tier1-shift2',
          title: 'SSC CGL 2026 Tier 1 Shift 2',
          isPublished: false,
        }),
      ],
    });
    assert.equal(paperRes.statusCode, 200);
    const [pubPaperId, draftPaperId] = (
      paperRes.json().items as Array<{ paperId: string }>
    ).map((i) => i.paperId);

    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { paperId: pubPaperId, eventType: 'PAPER_PUBLISHED' },
      }),
      1,
    );
    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { paperId: draftPaperId },
      }),
      0,
    );

    // Promote draft paper -> creates PAPER_PUBLISHED; add PROVISIONAL answer key -> creates ANSWER_KEY_PUBLISHED.
    await postAdmin(importPapersUrl, 'notif-paper-promote', {
      papers: [
        makePaper({
          slug: 'ssc-cgl-2026-tier1-shift2',
          title: 'SSC CGL 2026 Tier 1 Shift 2',
          isPublished: true,
        }),
      ],
    });
    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { paperId: draftPaperId, eventType: 'PAPER_PUBLISHED' },
      }),
      1,
    );

    await postAdmin(importPapersUrl, 'notif-paper-add-provisional-key', {
      papers: [
        makePaper({
          answerKeyStatus: 'PROVISIONAL',
          answerKeyR2Url:
            'https://cdn.hodivo.app/papers/ssc-cgl-2026-t1-s1-key.pdf',
          answerKeyHash: 'b'.repeat(64),
          answerKeySizeBytes: 51200,
        }),
      ],
    });
    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { paperId: pubPaperId, eventType: 'ANSWER_KEY_PUBLISHED' },
      }),
      1,
    );

    // Replay same key & unrelated edit -> 0 new ANSWER_KEY_PUBLISHED events.
    await postAdmin(importPapersUrl, 'notif-paper-unrelated-edit', {
      papers: [
        makePaper({
          title: 'SSC CGL 2026 Tier 1 Shift 1 (Updated Title)',
          answerKeyStatus: 'PROVISIONAL',
          answerKeyR2Url:
            'https://cdn.hodivo.app/papers/ssc-cgl-2026-t1-s1-key.pdf',
          answerKeyHash: 'b'.repeat(64),
          answerKeySizeBytes: 51200,
        }),
      ],
    });
    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { paperId: pubPaperId, eventType: 'ANSWER_KEY_PUBLISHED' },
      }),
      1,
    );

    // Upgrade PROVISIONAL -> FINAL -> creates 1 new ANSWER_KEY_PUBLISHED event for FINAL.
    await postAdmin(importPapersUrl, 'notif-paper-final-key', {
      papers: [
        makePaper({
          answerKeyStatus: 'FINAL',
          answerKeyR2Url:
            'https://cdn.hodivo.app/papers/ssc-cgl-2026-t1-s1-final-key.pdf',
          answerKeyHash: 'c'.repeat(64),
          answerKeySizeBytes: 61440,
        }),
      ],
    });
    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { paperId: pubPaperId, eventType: 'ANSWER_KEY_PUBLISHED' },
      }),
      2,
    );

    // 3. Jobs: new job creates 1 JOB_PUBLISHED event + SyncOutbox; ordinary update creates 0 new events.
    const jobRes = await postAdmin(importJobsUrl, 'notif-job-create-1', {
      bundles: [makeJobBundle(1)],
    });
    assert.equal(jobRes.statusCode, 200);
    const createdPostId = jobRes.json().items[0].postId as string;
    const createdSourceId = jobRes.json().items[0].sourceId as string;

    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { postId: createdPostId, eventType: 'JOB_PUBLISHED' },
      }),
      1,
    );
    assert.equal(
      await database.syncOutbox.count({
        where: { entityType: 'SOURCE', entityId: createdSourceId },
      }),
      1,
    );

    // Ordinary update to the same job -> 0 new JOB_PUBLISHED events.
    await postAdmin(importJobsUrl, 'notif-job-update-1', {
      bundles: [makeJobBundle(1, { vacancies: 99 })],
    });
    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { postId: createdPostId, eventType: 'JOB_PUBLISHED' },
      }),
      1,
    );

    // 3b. Draft Post (publishedAt: null) promoted via import-jobs -> 1 JOB_PUBLISHED event; subsequent edit -> still 1.
    const draftSource = await database.source.create({
      data: {
        name: 'Draft Commission',
        url: 'https://agency-draft.gov.in/notices/advt-draft',
        officialSiteUrl: 'https://agency-draft.gov.in',
      },
    });
    const draftPost = await database.post.create({
      data: {
        sourceId: draftSource.id,
        postName: 'Draft Engineer',
        publishedAt: null,
      },
    });
    const promoteJobRes = await postAdmin(
      importJobsUrl,
      'notif-job-promote-draft-1',
      {
        bundles: [
          {
            ...makeJobBundle(2, { postName: 'Draft Engineer' }),
            source: {
              name: 'Draft Commission',
              url: 'https://agency-draft.gov.in/notices/advt-draft',
              officialSiteUrl: 'https://agency-draft.gov.in',
            },
          },
        ],
      },
    );
    assert.equal(promoteJobRes.statusCode, 200);
    const promoteBody = promoteJobRes.json();
    assert.equal(promoteBody.succeeded, 1);
    assert.equal(promoteBody.items[0].status, 'SUCCEEDED');
    assert.equal(promoteBody.items[0].postId, draftPost.id);

    const promotedRow = await database.post.findUniqueOrThrow({
      where: { id: draftPost.id },
    });
    assert.notEqual(promotedRow.publishedAt, null);
    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { postId: draftPost.id, eventType: 'JOB_PUBLISHED' },
      }),
      1,
    );

    const editPromotedRes = await postAdmin(
      importJobsUrl,
      'notif-job-edit-promoted-1',
      {
        bundles: [
          {
            ...makeJobBundle(2, { postName: 'Draft Engineer', vacancies: 42 }),
            source: {
              name: 'Draft Commission',
              url: 'https://agency-draft.gov.in/notices/advt-draft',
              officialSiteUrl: 'https://agency-draft.gov.in',
            },
          },
        ],
      },
    );
    assert.equal(editPromotedRes.statusCode, 200);
    const editPromotedBody = editPromotedRes.json();
    assert.equal(editPromotedBody.succeeded, 1);
    assert.equal(editPromotedBody.items[0].status, 'SUCCEEDED');

    const editedRow = await database.post.findUniqueOrThrow({
      where: { id: draftPost.id },
    });
    assert.equal(editedRow.vacancies, 42);
    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { postId: draftPost.id, eventType: 'JOB_PUBLISHED' },
      }),
      1,
    );

    // 3c. Legacy re-import via POST /api/internal/ingest preserves Post ID and pending NotificationOutboxEvent.
    for (const key of [
      'post',
      'source',
      'syncOutbox',
      '$transaction',
    ] as const) {
      const original = Reflect.get(prisma, key);
      const value =
        key === '$transaction'
          ? database.$transaction.bind(database)
          : database[key];
      Object.defineProperty(prisma, key, { configurable: true, value });
      t.after(() =>
        Object.defineProperty(prisma, key, {
          configurable: true,
          value: original,
        }),
      );
    }

    const legacyRes = await app.inject({
      method: 'POST',
      url: '/api/internal/ingest',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        source_url: 'https://agency-1.gov.in/notices/advt-1',
        source_name: 'Commission 1',
        source_text: 'Commission 1 Assistant Engineer 1 vacancies 77',
        posts: [
          {
            post_name: 'Assistant Engineer 1',
            recruiting_body: 'Commission 1',
            vacancies: 77,
          },
        ],
      },
    });
    assert.equal(legacyRes.statusCode, 200);
    const legacyUpdatedPost = await database.post.findUniqueOrThrow({
      where: { id: createdPostId },
    });
    assert.equal(legacyUpdatedPost.vacancies, 77);
    assert.equal(
      await database.notificationOutboxEvent.count({
        where: { postId: createdPostId, eventType: 'JOB_PUBLISHED' },
      }),
      1,
    );

    // 4. Forced outbox write failure rolls back both the publication and the event.
    await client.query(`
      CREATE OR REPLACE FUNCTION fail_notification_outbox_insert()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'simulated notification outbox failure';
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_fail_notification_outbox_insert
      BEFORE INSERT ON "NotificationOutboxEvent"
      FOR EACH ROW EXECUTE FUNCTION fail_notification_outbox_insert();
    `);

    const countBeforeRollback = await database.notificationOutboxEvent.count();
    const failRes = await postAdmin(
      importExamUpdatesUrl,
      'notif-rollback-test',
      {
        updates: [
          makeAdmitCard({
            slug: 'ssc-cgl-2026-rollback-admit-card',
            sourceItemKey: 'notice-cgl-2026-rollback-admit',
          }),
        ],
      },
    );
    assert.equal(failRes.statusCode, 200);
    assert.equal(failRes.json().failed, 1);
    assert.equal(
      await database.recruitmentUpdate.count({
        where: { slug: 'ssc-cgl-2026-rollback-admit-card' },
      }),
      0,
    );
    assert.equal(
      await database.notificationOutboxEvent.count(),
      countBeforeRollback,
    );

    await client.query(`
      DROP TRIGGER trg_fail_notification_outbox_insert ON "NotificationOutboxEvent";
      DROP FUNCTION fail_notification_outbox_insert();
    `);

    // 5. PostgreSQL CHECK constraint rejects mismatched or multi/empty source references.
    await assert.rejects(
      client.query(
        `INSERT INTO "NotificationOutboxEvent" ("id", "paperId", "eventType", "dedupeKey")
         VALUES ('bad-1', $1, 'JOB_PUBLISHED', 'bad-1')`,
        [pubPaperId],
      ),
    );
    await assert.rejects(
      client.query(
        `INSERT INTO "NotificationOutboxEvent" ("id", "postId", "paperId", "eventType", "dedupeKey")
         VALUES ('bad-2', $1, $2, 'JOB_PUBLISHED', 'bad-2')`,
        [createdPostId, pubPaperId],
      ),
    );
    await assert.rejects(
      client.query(
        `INSERT INTO "NotificationOutboxEvent" ("id", "eventType", "dedupeKey")
         VALUES ('bad-3', 'ADMIT_CARD_PUBLISHED', 'bad-3')`,
      ),
    );

    // 6. Restrict delete protects pending events across all 3 source tables.
    await assert.rejects(
      database.recruitmentUpdate.delete({ where: { id: admitId } }),
    );
    await assert.rejects(
      database.examPaper.delete({ where: { id: pubPaperId } }),
    );
    await assert.rejects(
      database.post.delete({ where: { id: createdPostId } }),
    );
  },
);
