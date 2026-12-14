import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authDatabase } from './helpers/auth-database.js';
import { RedisStreamTestServer } from './helpers/redis-stream-test-server.js';
import {
  recordExamUpdateNotificationOutbox,
  recordJobNotificationOutbox,
  recordPaperNotificationOutbox,
  recoverStrandedNotificationOutbox,
} from '../src/lib/notification-outbox.js';
import {
  cleanupExpiredNotificationOutbox,
  cleanupNeonNotificationHandoff,
} from '../src/lib/notification-cleanup.js';
import {
  requireNotificationLocalPrisma,
  USER_JOB_TRACKING_CHECKPOINT_KEY,
} from '../src/lib/notification-db.js';
import { assertNotificationPilotConfig } from '../src/lib/notification-matching.js';
import { NOTIFICATION_STREAM_KEY } from '../src/lib/notification-queue.js';
import { recordUserJobTrackingSyncOutbox } from '../src/lib/sync-outbox.js';
import {
  consumeNotificationStreamOnce,
  fanoutNotificationEvent,
} from '../src/worker/notification-fanout-worker.js';
import {
  applySyncEvent,
  consumeSyncStreamOnce,
  runBackfill,
  runNotificationBootstrap,
  syncExamPaper,
  syncRecruitmentUpdate,
  syncSource,
  syncUserJobTracking,
} from '../src/worker/sync-worker.js';
import { runIdempotentBatchImport } from '../src/lib/researched-jobs-importer.js';
import { publishPendingOutbox } from '../src/lib/sync-outbox.js';

const connection = process.env.TEST_DATABASE_URL;

test(
  'Stage 2 local-only fanout: sync handoff, pilot guard, partial fanout, crash recovery, and Neon-off execution',
  { skip: !connection },
  async (t) => {
    const { database: master } = await authDatabase(t, connection!);
    const { database: slave } = await authDatabase(t, connection!);

    const redisServer = new RedisStreamTestServer();
    await redisServer.start();
    t.after(() => redisServer.stop());

    const baseEnv: NodeJS.ProcessEnv = {
      NOTIFICATION_REDIS_URL: redisServer.url,
      NOTIFICATIONS_PILOT_ENABLED: 'true',
      NOTIFICATIONS_PILOT_USER_IDS: 'u-saved,u-applied,u-multi,u-other',
    };

    for (const id of [
      'u-saved',
      'u-applied',
      'u-multi',
      'u-other',
      'u-nonpilot',
    ]) {
      await master.authUser.create({
        data: { id, name: id, email: `${id}@example.test` },
      });
    }

    const source = await master.source.create({
      data: {
        id: 'src-1',
        name: 'SSC',
        url: 'https://ssc.gov.in/notices/stage2',
      },
    });
    const rec = await master.recruitment.create({
      data: {
        id: 'rec-ssc-cgl',
        identityKey: 'ssc:cgl-2026',
        issuerKey: 'ssc',
        title: 'SSC CGL 2026',
        cycleLabel: '2026',
      },
    });

    const [postA, postB, postOther, postCtet, postUpsc] = await Promise.all([
      master.post.create({
        data: {
          id: 'post-a',
          sourceId: source.id,
          recruitmentId: rec.id,
          examKey: 'ssc-cgl',
          postName: 'Inspector (Post A)',
          publishedAt: new Date(),
        },
      }),
      master.post.create({
        data: {
          id: 'post-b',
          sourceId: source.id,
          recruitmentId: rec.id,
          examKey: 'ssc-cgl',
          postName: 'Auditor (Post B)',
          publishedAt: new Date(),
        },
      }),
      master.post.create({
        data: {
          id: 'post-other',
          sourceId: source.id,
          examKey: 'rrb-ntpc',
          postName: 'Other Post',
          publishedAt: new Date(),
        },
      }),
      master.post.create({
        data: {
          id: 'post-ctet',
          sourceId: source.id,
          examKey: 'ctet',
          postName: 'CTET Teacher',
          publishedAt: new Date(),
        },
      }),
      master.post.create({
        data: {
          id: 'post-upsc',
          sourceId: source.id,
          examKey: 'upsc-cse',
          postName: 'UPSC CSE',
          publishedAt: new Date(),
        },
      }),
    ]);

    await master.savedJob.createMany({
      data: [
        { authUserId: 'u-saved', postId: postA.id },
        { authUserId: 'u-saved', postId: postCtet.id },
        { authUserId: 'u-multi', postId: postA.id },
        { authUserId: 'u-other', postId: postOther.id },
        { authUserId: 'u-nonpilot', postId: postA.id },
      ],
    });
    await master.appliedJob.createMany({
      data: [
        { authUserId: 'u-applied', postId: postA.id },
        { authUserId: 'u-multi', postId: postB.id },
      ],
    });

    await runBackfill(master, slave, baseEnv);

    // 1. Pilot disabled -> 0 deliveries, event stays PENDING on slave.
    const postScopedNotice = await master.recruitmentUpdate.create({
      data: {
        id: 'upd-post-scoped',
        recruitmentId: rec.id,
        slug: 'ssc-cgl-post-a-admit',
        sourceItemKey: 'ssc-cgl-post-a-admit',
        kind: 'ADMIT_CARD',
        scope: 'POST_SCOPED',
        title: 'Post A Admit Card',
        summary: 'Admit card for Post A.',
        officialNoticeUrl: 'https://ssc.gov.in/admit-a',
        verifiedAt: new Date(),
        status: 'PUBLISHED',
        publishedAt: new Date(),
        details: { availability: 'AVAILABLE' },
        posts: { create: [{ postId: postA.id }] },
      },
    });
    await recordExamUpdateNotificationOutbox(
      master,
      postScopedNotice.id,
      'ADMIT_CARD',
    );
    await syncRecruitmentUpdate(postScopedNotice.id, master, slave);
    const postScopedEvent =
      await slave.notificationOutboxEvent.findUniqueOrThrow({
        where: { dedupeKey: `ADMIT_CARD_PUBLISHED:${postScopedNotice.id}` },
      });

    const disabledRes = await fanoutNotificationEvent(postScopedEvent.id, {
      slave,
      env: { ...baseEnv, NOTIFICATIONS_PILOT_ENABLED: 'false' },
    });
    assert.equal(disabledRes.status, 'pilot_disabled');
    assert.equal(await slave.notificationDelivery.count(), 0);

    // 2. Exact-post notice queues deliveries on slave only.
    const exactRes = await fanoutNotificationEvent(postScopedEvent.id, {
      slave,
      env: baseEnv,
    });
    assert.equal(exactRes.status, 'completed');
    const exactDeliveries = await slave.notificationDelivery.findMany({
      where: { eventId: postScopedEvent.id },
      orderBy: { userId: 'asc' },
    });
    assert.deepEqual(
      exactDeliveries.map((d) => d.userId),
      ['u-applied', 'u-multi', 'u-saved'],
    );
    assert.equal(await master.notificationDelivery.count(), 0);

    // 3. Recruitment-wide notice: partial batch crash + concurrent replay on slave.
    const wideNotice = await master.recruitmentUpdate.create({
      data: {
        id: 'upd-wide',
        recruitmentId: rec.id,
        slug: 'ssc-cgl-wide-result',
        sourceItemKey: 'ssc-cgl-wide-result',
        kind: 'RESULT',
        scope: 'RECRUITMENT_WIDE',
        title: 'SSC CGL Result',
        summary: 'Result declared.',
        officialNoticeUrl: 'https://ssc.gov.in/result',
        verifiedAt: new Date(),
        status: 'PUBLISHED',
        publishedAt: new Date(),
        details: { listType: 'SHORTLIST', lists: [] },
      },
    });
    await recordExamUpdateNotificationOutbox(master, wideNotice.id, 'RESULT');
    await syncRecruitmentUpdate(wideNotice.id, master, slave);
    const wideEvent = await slave.notificationOutboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `RESULT_PUBLISHED:${wideNotice.id}` },
    });

    await assert.rejects(
      fanoutNotificationEvent(wideEvent.id, {
        slave,
        env: baseEnv,
        batchSize: 2,
        onBatchCommitted: (batchIndex) => {
          if (batchIndex === 0) throw new Error('simulated mid-fanout crash');
        },
      }),
    );
    assert.equal(
      await slave.notificationDelivery.count({
        where: { eventId: wideEvent.id },
      }),
      2,
    );

    await Promise.all([
      fanoutNotificationEvent(wideEvent.id, {
        slave,
        env: baseEnv,
        batchSize: 2,
      }),
      fanoutNotificationEvent(wideEvent.id, {
        slave,
        env: baseEnv,
        batchSize: 2,
      }),
    ]);
    assert.equal(
      await slave.notificationDelivery.count({
        where: { eventId: wideEvent.id },
      }),
      3,
    );

    // 4. LIMITED_OR_UNRESOLVED notice is held for review.
    const unresolvedNotice = await master.recruitmentUpdate.create({
      data: {
        id: 'upd-unresolved',
        recruitmentId: rec.id,
        slug: 'ssc-cgl-unresolved',
        sourceItemKey: 'ssc-cgl-unresolved',
        kind: 'ADMIT_CARD',
        scope: 'LIMITED_OR_UNRESOLVED',
        title: 'Unresolved Notice',
        summary: 'Needs review.',
        officialNoticeUrl: 'https://ssc.gov.in/unresolved',
        verifiedAt: new Date(),
        status: 'PUBLISHED',
        publishedAt: new Date(),
        details: { availability: 'AVAILABLE' },
      },
    });
    await recordExamUpdateNotificationOutbox(
      master,
      unresolvedNotice.id,
      'ADMIT_CARD',
    );
    await syncRecruitmentUpdate(unresolvedNotice.id, master, slave);
    const unresolvedEvent =
      await slave.notificationOutboxEvent.findUniqueOrThrow({
        where: { dedupeKey: `ADMIT_CARD_PUBLISHED:${unresolvedNotice.id}` },
      });
    const heldRes = await fanoutNotificationEvent(unresolvedEvent.id, {
      slave,
      env: baseEnv,
    });
    assert.equal(heldRes.status, 'held');
    assert.equal(
      await slave.notificationDelivery.count({
        where: { eventId: unresolvedEvent.id },
      }),
      0,
    );

    // 5. Paper alias + new job related track + unrelated exam.
    const ctetPaper = await master.examPaper.create({
      data: {
        id: 'paper-cbse-ctet',
        examKey: 'cbse-ctet',
        slug: 'cbse-ctet-2026-p1',
        examName: 'CTET',
        title: 'CTET Paper 1',
        year: 2026,
        language: 'English',
        questionPaperR2Url: 'https://cdn.hodivo.app/ctet-2026.pdf',
        isPublished: true,
      },
    });
    await recordPaperNotificationOutbox(master, ctetPaper.id);
    await syncExamPaper(ctetPaper.id, master, slave);
    const paperEvent = await slave.notificationOutboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `PAPER_PUBLISHED:${ctetPaper.id}` },
    });
    await fanoutNotificationEvent(paperEvent.id, { slave, env: baseEnv });
    assert.deepEqual(
      (
        await slave.notificationDelivery.findMany({
          where: { eventId: paperEvent.id },
        })
      ).map((d) => d.userId),
      ['u-saved'],
    );

    const chslPost = await master.post.create({
      data: {
        id: 'post-chsl-new',
        sourceId: source.id,
        examKey: 'ssc-chsl',
        postName: 'SSC CHSL LDC 2026',
        publishedAt: new Date(),
      },
    });
    await recordJobNotificationOutbox(master, chslPost.id);
    await syncSource(source.id, master, slave);
    const chslEvent = await slave.notificationOutboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `JOB_PUBLISHED:${chslPost.id}` },
    });
    await fanoutNotificationEvent(chslEvent.id, { slave, env: baseEnv });
    assert.deepEqual(
      (
        await slave.notificationDelivery.findMany({
          where: { eventId: chslEvent.id },
          orderBy: { userId: 'asc' },
        })
      ).map((d) => d.userId),
      ['u-applied', 'u-multi', 'u-saved'],
    );

    const upscPaper = await master.examPaper.create({
      data: {
        id: 'paper-upsc',
        examKey: postUpsc.examKey!,
        slug: 'upsc-cse-2026-gs1',
        examName: 'UPSC CSE',
        title: 'UPSC CSE GS 1',
        year: 2026,
        language: 'English',
        questionPaperR2Url: 'https://cdn.hodivo.app/upsc-2026.pdf',
        isPublished: true,
      },
    });
    await recordPaperNotificationOutbox(master, upscPaper.id);
    await syncExamPaper(upscPaper.id, master, slave);
    const upscEvent = await slave.notificationOutboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `PAPER_PUBLISHED:${upscPaper.id}` },
    });
    await fanoutNotificationEvent(upscEvent.id, { slave, env: baseEnv });
    assert.equal(
      await slave.notificationDelivery.count({
        where: { eventId: upscEvent.id },
      }),
      0,
    );

    // 6. Sync commits event to slave while Redis is down; Neon is then disconnected
    //    and recovery + fanout + crash-before-ack run purely against slave + Redis!
    const cityNotice = await master.recruitmentUpdate.create({
      data: {
        id: 'upd-city',
        recruitmentId: rec.id,
        slug: 'ssc-cgl-city-notice',
        sourceItemKey: 'ssc-cgl-city-notice',
        kind: 'CITY_DETAILS',
        scope: 'RECRUITMENT_WIDE',
        title: 'City Details',
        summary: 'City intimation.',
        officialNoticeUrl: 'https://ssc.gov.in/city',
        verifiedAt: new Date(),
        status: 'PUBLISHED',
        publishedAt: new Date(),
        details: { availability: 'AVAILABLE' },
      },
    });
    await recordExamUpdateNotificationOutbox(
      master,
      cityNotice.id,
      'CITY_DETAILS',
    );
    await applySyncEvent(
      { entityType: 'RECRUITMENT_UPDATE', entityId: cityNotice.id },
      master,
      slave,
      { ...baseEnv, NOTIFICATION_REDIS_URL: 'redis://127.0.0.1:1' },
    );

    // Simulate Neon unavailable during notification dispatch & fanout.
    await master.$disconnect();

    const cityEvent = await slave.notificationOutboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `CITY_DETAILS_PUBLISHED:${cityNotice.id}` },
    });
    assert.equal(cityEvent.status, 'PENDING');

    const recovered = await recoverStrandedNotificationOutbox({
      database: slave,
      env: baseEnv,
    });
    assert.equal(recovered.dispatched, true);
    assert.ok(
      redisServer.getStreamEntries(NOTIFICATION_STREAM_KEY).length >= 1,
    );

    await assert.rejects(
      consumeNotificationStreamOnce({
        slave,
        env: baseEnv,
        consumerName: 'worker-crash',
        onAfterCommitBeforeAck: () => {
          throw new Error('simulated crash before XACK');
        },
      }),
    );
    assert.equal(
      await slave.notificationDelivery.count({
        where: { eventId: cityEvent.id },
      }),
      3,
    );

    const reclaimed = await consumeNotificationStreamOnce({
      slave,
      env: baseEnv,
      consumerName: 'worker-crash',
      readPending: true,
    });
    assert.equal(reclaimed.processed, 1);
    assert.equal(reclaimed.acked, 1);
    assert.equal(
      await slave.notificationDelivery.count({
        where: { eventId: cityEvent.id },
      }),
      3,
    );
  },
);

test(
  'Stage 2 local readiness checkpoint, queued-not-applied save, stale notice, zero-match, worker restart, and 30-day cleanup',
  { skip: !connection },
  async (t) => {
    const { database: master } = await authDatabase(t, connection!);
    const { database: slave } = await authDatabase(t, connection!);

    const redisServer = new RedisStreamTestServer();
    await redisServer.start();
    t.after(() => redisServer.stop());

    const baseEnv: NodeJS.ProcessEnv = {
      NOTIFICATION_REDIS_URL: redisServer.url,
      NOTIFICATIONS_PILOT_ENABLED: 'true',
      NOTIFICATIONS_PILOT_USER_IDS: 'u-1,u-2',
    };

    // 1. Config guards: SLAVE_DATABASE_URL required/distinct & non-empty pilot allowlist.
    assert.throws(
      () => requireNotificationLocalPrisma({ DATABASE_URL: connection }),
      /SLAVE_DATABASE_URL is required/,
    );
    assert.throws(
      () =>
        requireNotificationLocalPrisma({
          DATABASE_URL: connection,
          SLAVE_DATABASE_URL: connection,
        }),
      /must differ/,
    );
    assert.throws(
      () =>
        assertNotificationPilotConfig({
          NOTIFICATIONS_PILOT_ENABLED: 'true',
          NOTIFICATIONS_PILOT_USER_IDS: ' , ',
        }),
      /NOTIFICATIONS_PILOT_USER_IDS/,
    );

    for (const id of ['u-1', 'u-2']) {
      await master.authUser.create({
        data: { id, name: id, email: `${id}@example.test` },
      });
    }
    const source = await master.source.create({
      data: { id: 'src-s2', name: 'UPSC', url: 'https://upsc.gov.in/notices' },
    });
    const rec = await master.recruitment.create({
      data: {
        id: 'rec-upsc',
        identityKey: 'upsc:cse-2026',
        issuerKey: 'upsc',
        title: 'UPSC CSE 2026',
        cycleLabel: '2026',
      },
    });
    const post1 = await master.post.create({
      data: {
        id: 'post-upsc-1',
        sourceId: source.id,
        recruitmentId: rec.id,
        examKey: 'upsc-cse',
        postName: 'IAS',
        publishedAt: new Date(),
      },
    });
    const postZero = await master.post.create({
      data: {
        id: 'post-zero',
        sourceId: source.id,
        examKey: 'gate-cs',
        postName: 'GATE CS',
        publishedAt: new Date(),
      },
    });
    await runBackfill(master, slave, baseEnv);

    // 2. Save committed on Neon and marked SENT (Redis accepted), but NOT yet applied to slave:
    //    LocalSyncCheckpoint is behind event.createdAt -> fanout stays sync_pending!
    const saveTime = new Date(Date.now() - 2_000);
    await master.savedJob.create({
      data: { authUserId: 'u-1', postId: post1.id, savedAt: saveTime },
    });
    const trackingOutbox = await recordUserJobTrackingSyncOutbox(master, 'u-1');
    await master.syncOutbox.update({
      where: { id: trackingOutbox.id },
      data: { status: 'SENT', sentAt: saveTime, createdAt: saveTime },
    });

    const pubTime = new Date(saveTime.getTime() + 1_000);
    const notice = await master.recruitmentUpdate.create({
      data: {
        id: 'upd-checkpoint',
        recruitmentId: rec.id,
        slug: 'upsc-admit',
        sourceItemKey: 'upsc-admit',
        kind: 'ADMIT_CARD',
        scope: 'POST_SCOPED',
        title: 'UPSC Admit Card',
        summary: 'Admit card out.',
        officialNoticeUrl: 'https://upsc.gov.in/admit',
        status: 'PUBLISHED',
        verifiedAt: pubTime,
        publishedAt: pubTime,
        updatedAt: pubTime,
        posts: { create: [{ postId: post1.id }] },
        details: { availability: 'AVAILABLE' },
      },
    });
    await master.notificationOutboxEvent.create({
      data: {
        noticeId: notice.id,
        eventType: 'ADMIT_CARD_PUBLISHED',
        dedupeKey: `ADMIT_CARD_PUBLISHED:${notice.id}`,
        status: 'PENDING',
        createdAt: pubTime,
      },
    });

    // Simulate a stale local notice + behind checkpoint on slave before sync finishes.
    await slave.recruitmentUpdate.create({
      data: {
        id: notice.id,
        recruitmentId: rec.id,
        slug: notice.slug,
        sourceItemKey: notice.sourceItemKey,
        kind: 'ADMIT_CARD',
        scope: 'POST_SCOPED',
        title: notice.title,
        summary: 'Draft',
        officialNoticeUrl: notice.officialNoticeUrl,
        status: 'DRAFT',
        updatedAt: new Date(pubTime.getTime() - 10_000),
        details: { availability: 'AVAILABLE' },
      },
    });
    const localNoticeEvent = await slave.notificationOutboxEvent.create({
      data: {
        id: 'evt-local-stale',
        noticeId: notice.id,
        eventType: 'ADMIT_CARD_PUBLISHED',
        dedupeKey: `ADMIT_CARD_PUBLISHED:${notice.id}`,
        status: 'PENDING',
        createdAt: pubTime,
      },
    });

    // Checkpoint is behind pubTime -> sync_pending.
    await slave.localSyncCheckpoint.update({
      where: { key: USER_JOB_TRACKING_CHECKPOINT_KEY },
      data: { syncedThrough: new Date(saveTime.getTime() - 1_000) },
    });
    const behindRes = await fanoutNotificationEvent(localNoticeEvent.id, {
      slave,
      env: baseEnv,
    });
    assert.deepEqual(behindRes, {
      status: 'sync_pending',
      reason: 'user_tracking_checkpoint_behind',
      ack: false,
    });

    // Advance checkpoint manually to isolate stale local DRAFT notice check.
    await slave.localSyncCheckpoint.update({
      where: { key: USER_JOB_TRACKING_CHECKPOINT_KEY },
      data: { syncedThrough: pubTime },
    });
    const staleNoticeRes = await fanoutNotificationEvent(localNoticeEvent.id, {
      slave,
      env: baseEnv,
    });
    assert.deepEqual(staleNoticeRes, {
      status: 'sync_pending',
      reason: 'stale_local_notice',
      ack: false,
    });

    // Reset checkpoint back before running real syncRecruitmentUpdate, which flushes u-1's
    // queued-not-applied Save, syncs the PUBLISHED notice, and advances the checkpoint.
    await slave.localSyncCheckpoint.update({
      where: { key: USER_JOB_TRACKING_CHECKPOINT_KEY },
      data: { syncedThrough: new Date(saveTime.getTime() - 1_000) },
    });
    await slave.notificationOutboxEvent.delete({
      where: { id: localNoticeEvent.id },
    });

    await applySyncEvent(
      { entityType: 'RECRUITMENT_UPDATE', entityId: notice.id },
      master,
      slave,
      baseEnv,
    );

    const syncedEvent = await slave.notificationOutboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `ADMIT_CARD_PUBLISHED:${notice.id}` },
    });

    // Previous consumer reads from Redis and leaves unacked (simulate crash before ack),
    // then a new consumer on restart reclaims via XAUTOCLAIM.
    // Force an unacked read by temporarily disabling pilot on worker-old.
    const oldConsumerRes = await consumeNotificationStreamOnce({
      slave,
      env: { ...baseEnv, NOTIFICATIONS_PILOT_ENABLED: 'false' },
      consumerName: 'worker-old',
    });
    assert.equal(oldConsumerRes.processed, 1);
    assert.equal(oldConsumerRes.acked, 0);

    const newConsumerRes = await consumeNotificationStreamOnce({
      slave,
      env: baseEnv,
      consumerName: 'worker-new',
      reclaimIdleMs: 0,
    });
    assert.equal(newConsumerRes.processed, 1);
    assert.equal(newConsumerRes.acked, 1);
    assert.equal(
      await slave.notificationDelivery.count({
        where: { eventId: syncedEvent.id },
      }),
      1,
    );
    assert.equal(await master.notificationDelivery.count(), 0);

    // 3. Valid zero-match event completes; later Save + sync does not reopen it.
    await recordJobNotificationOutbox(master, postZero.id);
    await syncSource(source.id, master, slave);
    const zeroEvent = await slave.notificationOutboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `JOB_PUBLISHED:${postZero.id}` },
    });
    const zeroRes = await fanoutNotificationEvent(zeroEvent.id, {
      slave,
      env: baseEnv,
    });
    assert.equal(zeroRes.status, 'completed');
    assert.equal(zeroRes.deliveriesCreated, 0);

    await master.savedJob.create({
      data: { authUserId: 'u-2', postId: postZero.id },
    });
    await syncUserJobTracking('u-2', master, slave);
    const afterSignupRes = await fanoutNotificationEvent(zeroEvent.id, {
      slave,
      env: baseEnv,
    });
    assert.equal(afterSignupRes.status, 'already_completed');
    assert.equal(
      await slave.notificationDelivery.count({
        where: { eventId: zeroEvent.id },
      }),
      0,
    );

    // 4. 30-day cleanup on slave (Neon disconnected!) for both SENT and UNSENT deliveries,
    //    preserving Post/RecruitmentUpdate; plus Neon handoff retirement.
    const oldDate = new Date(Date.now() - 31 * 86_400_000);
    await slave.notificationOutboxEvent.update({
      where: { id: syncedEvent.id },
      data: { createdAt: oldDate },
    });
    await slave.notificationDelivery.updateMany({
      where: { eventId: syncedEvent.id },
      data: { status: 'SENT', sentAt: oldDate },
    });

    const expiredUnsentEvent = await slave.notificationOutboxEvent.create({
      data: {
        postId: postZero.id,
        eventType: 'JOB_PUBLISHED',
        dedupeKey: `JOB_PUBLISHED:${postZero.id}:expired-unsent`,
        status: 'DISPATCHED',
        createdAt: oldDate,
      },
    });
    await slave.notificationDelivery.create({
      data: {
        eventId: expiredUnsentEvent.id,
        userId: 'u-2',
        channel: 'EMAIL',
        status: 'QUEUED',
      },
    });

    // Retire transferred Neon handoff rows first, then disconnect Neon completely.
    const neonCleanup = await cleanupNeonNotificationHandoff({
      database: master,
      batchSize: 1,
    });
    assert.ok(neonCleanup.deletedHandoffEvents >= 2);
    await master.$disconnect();

    const localCleanup = await cleanupExpiredNotificationOutbox({
      database: slave,
      batchSize: 1,
    });
    assert.equal(localCleanup.deletedEvents, 2);
    assert.equal(localCleanup.deletedDeliveries, 2);
    assert.equal(localCleanup.batches, 2);

    assert.ok(
      await slave.notificationOutboxEvent.findUnique({
        where: { id: zeroEvent.id },
      }),
    );
    assert.ok(await slave.post.findUnique({ where: { id: post1.id } }));
    assert.ok(
      await slave.recruitmentUpdate.findUnique({ where: { id: notice.id } }),
    );
  },
);

test(
  'Stage 2 regressions: same-source missing post, Save during bootstrap, concurrent promotion snapshot, sync crash reclaim, and manual import -> Neon-unreachable fanout & cleanup',
  { skip: !connection },
  async (t) => {
    const { database: master } = await authDatabase(t, connection!);
    const { database: slave } = await authDatabase(t, connection!);

    const redisServer = new RedisStreamTestServer();
    await redisServer.start();
    t.after(() => redisServer.stop());

    const baseEnv: NodeJS.ProcessEnv = {
      SYNC_REDIS_URL: redisServer.url,
      NOTIFICATION_REDIS_URL: redisServer.url,
      NOTIFICATIONS_PILOT_ENABLED: 'true',
      NOTIFICATIONS_PILOT_USER_IDS: 'u-r1,u-r2',
      ADMIN_TOKEN: 'test-admin-token',
    };

    for (const id of ['u-r1', 'u-r2']) {
      await master.authUser.create({
        data: { id, name: id, email: `${id}@example.test` },
      });
    }

    // 1. Missing local post in the same source: no recursion when syncSource -> handoff -> syncUserJobTracking -> syncSourceContent.
    const sameSource = await master.source.create({
      data: {
        id: 'src-same',
        name: 'Same Source Board',
        url: 'https://example.test/same-source',
      },
    });
    const samePost1 = await master.post.create({
      data: {
        id: 'same-post-1',
        sourceId: sameSource.id,
        examKey: 'ssc-cgl',
        postName: 'Same Source Post 1',
        publishedAt: new Date(),
      },
    });
    const samePost2 = await master.post.create({
      data: {
        id: 'same-post-2',
        sourceId: sameSource.id,
        examKey: 'ssc-cgl',
        postName: 'Same Source Post 2',
        publishedAt: new Date(),
      },
    });
    await master.savedJob.create({
      data: { authUserId: 'u-r1', postId: samePost1.id },
    });
    await recordUserJobTrackingSyncOutbox(master, 'u-r1');
    await recordJobNotificationOutbox(master, samePost2.id);

    // Neither post exists on slave yet; syncSource must not recurse infinitely.
    await syncSource(sameSource.id, master, slave);
    assert.ok(await slave.post.findUnique({ where: { id: samePost1.id } }));
    assert.ok(await slave.post.findUnique({ where: { id: samePost2.id } }));
    assert.equal(
      await slave.savedJob.count({
        where: { authUserId: 'u-r1', postId: samePost1.id },
      }),
      1,
    );

    // 2. First Save committed during bootstrap: exact outbox IDs ensure the concurrent Save is NOT falsely acknowledged.
    await runNotificationBootstrap(master, slave, baseEnv);
    const concurrentSaveAt = new Date(Date.now() + 50);
    await master.savedJob.create({
      data: {
        authUserId: 'u-r2',
        postId: samePost1.id,
        savedAt: concurrentSaveAt,
      },
    });
    const concurrentOutbox = await recordUserJobTrackingSyncOutbox(
      master,
      'u-r2',
    );
    assert.equal(
      (
        await master.syncOutbox.findUniqueOrThrow({
          where: { id: concurrentOutbox.id },
        })
      ).appliedToSlaveAt,
      null,
    );
    // Running bootstrap again (or syncUserJobTracking) leaves checkpoint behind any unacked row,
    // and once synced, u-r2's outbox row is acknowledged by exact ID.
    await syncUserJobTracking('u-r2', master, slave);
    assert.notEqual(
      (
        await master.syncOutbox.findUniqueOrThrow({
          where: { id: concurrentOutbox.id },
        })
      ).appliedToSlaveAt,
      null,
    );
    assert.equal(
      await slave.savedJob.count({
        where: { authUserId: 'u-r2', postId: samePost1.id },
      }),
      1,
    );

    // 3. Notice promoted while sync is reading it: RepeatableRead snapshot guarantees
    //    slave never receives a NotificationOutboxEvent paired with a stale DRAFT notice.
    const rec = await master.recruitment.create({
      data: {
        id: 'rec-race',
        identityKey: 'race:2026',
        issuerKey: 'race',
        title: 'Race Recruitment 2026',
        cycleLabel: '2026',
      },
    });
    const raceNotice = await master.recruitmentUpdate.create({
      data: {
        id: 'upd-race',
        recruitmentId: rec.id,
        slug: 'race-admit',
        sourceItemKey: 'race-admit',
        kind: 'ADMIT_CARD',
        scope: 'RECRUITMENT_WIDE',
        title: 'Race Admit Card',
        summary: 'Draft summary.',
        officialNoticeUrl: 'https://example.test/race-admit',
        status: 'DRAFT',
        details: { availability: 'AVAILABLE' },
      },
    });
    await Promise.all([
      syncRecruitmentUpdate(raceNotice.id, master, slave),
      master.$transaction(async (tx) => {
        await tx.recruitmentUpdate.update({
          where: { id: raceNotice.id },
          data: {
            status: 'PUBLISHED',
            verifiedAt: new Date(),
            publishedAt: new Date(),
          },
        });
        await recordExamUpdateNotificationOutbox(
          tx,
          raceNotice.id,
          'ADMIT_CARD',
        );
      }),
    ]);
    const slaveRaceNotice = await slave.recruitmentUpdate.findUniqueOrThrow({
      where: { id: raceNotice.id },
    });
    const slaveRaceEvents = await slave.notificationOutboxEvent.count({
      where: { noticeId: raceNotice.id },
    });
    assert.ok(
      (slaveRaceNotice.status === 'DRAFT' && slaveRaceEvents === 0) ||
        (slaveRaceNotice.status === 'PUBLISHED' && slaveRaceEvents === 1),
      `Expected consistent snapshot on slave, got status=${slaveRaceNotice.status} events=${slaveRaceEvents}`,
    );

    // 4. Sync worker crash before ack on hodivo:sync:v1 -> restarted consumer reclaims via XAUTOCLAIM.
    await master.syncOutbox.create({
      data: {
        entityType: 'RECRUITMENT_UPDATE',
        entityId: raceNotice.id,
        status: 'PENDING',
      },
    });
    await publishPendingOutbox({
      database: master,
      env: baseEnv,
      entityTypes: ['RECRUITMENT_UPDATE'],
    });
    await assert.rejects(
      consumeSyncStreamOnce({
        master,
        slave,
        env: baseEnv,
        consumerName: 'sync-worker-old',
        onAfterApplyBeforeAck: () => {
          throw new Error('simulated sync-worker crash before xAck');
        },
      }),
    );
    const syncReclaimed = await consumeSyncStreamOnce({
      master,
      slave,
      env: baseEnv,
      consumerName: 'sync-worker-new',
      reclaimIdleMs: 0,
    });
    assert.equal(syncReclaimed.processed, 1);
    assert.equal(syncReclaimed.acked, 1);
    assert.equal(
      (
        await slave.recruitmentUpdate.findUniqueOrThrow({
          where: { id: raceNotice.id },
        })
      ).status,
      'PUBLISHED',
    );

    // 5. Manual publication through the normal import path -> sync commits locally ->
    //    Neon made unreachable -> worker creates local deliveries & local cleanup runs.
    const importRes = await runIdempotentBatchImport({
      database: master,
      env: baseEnv,
      idempotencyKey: 'manual-e2e-stage2-1',
      body: {
        bundles: [
          {
            source: {
              name: 'Manual Import Board',
              url: 'https://example.test/manual-import-e2e',
              officialSiteUrl: 'https://example.test',
            },
            researchDetails: {
              advertisementNumber: 'ADVT-E2E-1/2026',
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
                postName: 'SSC CGL Manual Import Post',
                organization: 'Manual Import Board',
                examKey: 'ssc-cgl',
                vacancies: 100,
                payLevel: 'Level-6',
                minAge: 21,
                maxAge: 30,
                applicationLastDate: '2026-12-31',
                educationRequired: 'Bachelor Degree',
                minEducationLevel: 'BACHELORS',
              },
            ],
          },
        ],
      },
    });
    assert.equal(importRes.items[0].status, 'SUCCEEDED');
    const importedPostId = importRes.items[0].postId!;

    // Drain sync stream so the manual import + JOB_PUBLISHED event land in slave and queue to notifications stream.
    let drained = 0;
    while (true) {
      const cycle = await consumeSyncStreamOnce({
        master,
        slave,
        env: baseEnv,
        consumerName: 'sync-e2e',
      });
      if (cycle.processed === 0) break;
      drained += cycle.processed;
    }
    assert.ok(drained >= 1);

    const importedEvent = await slave.notificationOutboxEvent.findUniqueOrThrow(
      {
        where: { dedupeKey: `JOB_PUBLISHED:${importedPostId}` },
      },
    );

    // Make Neon completely unreachable (disconnect client + invalid DATABASE_URL).
    await master.$disconnect();
    const neonUnreachableEnv: NodeJS.ProcessEnv = {
      ...baseEnv,
      DATABASE_URL: 'postgresql://127.0.0.1:1/unreachable',
    };

    // Drain notification stream until importedEvent is fanned out (earlier test events may also be on stream).
    while (true) {
      const notifCycle = await consumeNotificationStreamOnce({
        slave,
        env: neonUnreachableEnv,
        consumerName: 'notif-e2e',
      });
      if (notifCycle.processed === 0) break;
    }

    const importedDeliveries = await slave.notificationDelivery.findMany({
      where: { eventId: importedEvent.id },
      orderBy: { userId: 'asc' },
    });
    // u-r1 and u-r2 both saved samePost1 (ssc-cgl) and are in pilot allowlist -> 2 deliveries on slave,
    // or if we check exact count per user, each user gets 1 delivery. Let's assert exact count and uniqueness.
    assert.deepEqual(
      importedDeliveries.map((d) => d.userId),
      ['u-r1', 'u-r2'],
    );

    // Local 30-day cleanup still runs with Neon unreachable.
    await slave.notificationOutboxEvent.update({
      where: { id: importedEvent.id },
      data: { createdAt: new Date(Date.now() - 31 * 86_400_000) },
    });
    const cleanupAfterUnreachable = await cleanupExpiredNotificationOutbox({
      database: slave,
    });
    assert.equal(cleanupAfterUnreachable.deletedEvents, 1);
    assert.equal(cleanupAfterUnreachable.deletedDeliveries, 2);
    assert.ok(await slave.post.findUnique({ where: { id: importedPostId } }));
  },
);
