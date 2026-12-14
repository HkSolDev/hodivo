import type { FastifyRequest, FastifyReply } from 'fastify';
import { prisma } from '../db.js';
import { sendJson } from '../lib/http.js';
import {
  ingestReviewedCandidate,
  ReviewSubmissionError,
} from './reviewed-ingest.js';
import {
  AutonomousIngestError,
  ingestAutonomousNotice,
} from './autonomous-ingest.js';
import {
  type EducationLevel,
  type PostGroup,
  Prisma,
} from '../../generated/prisma/index.js';
import { validatePost } from '../../scripts/validate-post.js';
import { notifyJobsRevalidated } from '../lib/notify-jobs-revalidation.js';
import {
  publishPendingSourceOutbox,
  recordSourceSyncOutbox,
} from '../lib/sync-outbox.js';
import { matchPostWithinNotice } from '../lib/post-identity-matcher.js';
import {
  isEligibilityRules,
  type EligibilityRules,
} from '../schemas/eligibility-rules.js';

interface IngestPost {
  post_name: string | null;
  recruiting_body?: string | null;
  vacancies: number | null;
  application_last_date: string | null;
  official_posted_date?: string | null;
  age_as_on_date: string | null;
  min_age: number | null;
  max_age: number | null;
  education_required: string | null;
  post_group: PostGroup | null;
  pay_level: string | null;
  min_education_level: EducationLevel | null;
  min_marks_percent: number | null;
  category_relaxation_applies: boolean | null;
  category_relaxation_rules: Record<string, number | null> | null;
  // Legacy producers can omit rules; current Python output always includes them.
  eligibility_rules?: EligibilityRules;
}

interface IngestRequestBody {
  kind?: string;
  reviewed_candidate_json?: string;
  approval?: unknown;
  source_url?: string;
  source_name?: string;
  raw_hash?: string | null;
  notification_pdf_url?: string | null;
  official_site_url?: string | null;
  apply_url?: string | null;
  source_text?: string;
  posts?: IngestPost[];
  [key: string]: unknown;
}

export async function handleIngest(
  req: FastifyRequest<{ Body: IngestRequestBody }>,
  res: FastifyReply,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  try {
    const body = req.body ?? {};

    if (body.kind === 'autonomous_notice') {
      try {
        sendJson(res, 200, await ingestAutonomousNotice(body, prisma, env));
      } catch (error) {
        sendJson(res, error instanceof AutonomousIngestError ? 400 : 503, {
          error: 'Autonomous publication rejected',
        });
      }
      return;
    }

    if ('reviewed_candidate_json' in body || 'approval' in body) {
      try {
        const published = await ingestReviewedCandidate(body);
        // Publication has committed; cache refresh is best-effort after it.
        await Promise.all(
          published.post_ids.map((id) => notifyJobsRevalidated(env, id)),
        );
        await notifyJobsRevalidated(env);
        sendJson(res, 200, published);
      } catch (error) {
        // Safe to resend the identical approved draft after transient failures.
        const conflict =
          error instanceof Error &&
          /Source already published|Reviewed candidate/.test(error.message);
        sendJson(
          res,
          error instanceof ReviewSubmissionError ? 400 : conflict ? 409 : 503,
          { error: 'Reviewed publication rejected' },
        );
      }
      return;
    }

    if (!body.source_url || !body.source_name) {
      sendJson(res, 400, {
        error: 'source_url and source_name are required',
      });
      return;
    }
    if (!Array.isArray(body.posts)) {
      sendJson(res, 400, { error: 'posts must be an array' });
      return;
    }

    for (const [index, post] of body.posts.entries()) {
      if (
        post === null ||
        typeof post !== 'object' ||
        Array.isArray(post) ||
        (post.eligibility_rules !== undefined &&
          !isEligibilityRules(post.eligibility_rules))
      ) {
        sendJson(res, 400, {
          error: `posts[${index}] must be an object with valid eligibility_rules when supplied`,
        });
        return;
      }
    }

    for (const [index, post] of body.posts.entries()) {
      if (
        post.post_name !== undefined &&
        post.post_name !== null &&
        typeof post.post_name !== 'string'
      ) {
        sendJson(res, 400, {
          error: `posts[${index}].post_name must be a string or null when supplied`,
        });
        return;
      }
    }

    for (const [index, post] of body.posts.entries()) {
      const organization = post.recruiting_body;
      if (
        organization != null &&
        (typeof organization !== 'string' ||
          organization.length > 200 ||
          /[\u0000-\u001f\u007f]/u.test(organization))
      ) {
        sendJson(res, 400, {
          error: `posts[${index}].recruiting_body must be nullable text of at most 200 characters`,
        });
        return;
      }
    }

    if (
      body.posts.length > 0 &&
      !body.posts.some(
        (post) =>
          typeof post.post_name === 'string' &&
          post.post_name.trim().length > 0,
      )
    ) {
      sendJson(res, 400, {
        error: 'at least one nonblank post_name is required',
      });
      return;
    }

    const existing = await prisma.source.findUnique({
      where: { url: body.source_url },
    });

    // A resend of content we already have nothing new to say about —
    // skip the write entirely rather than re-validating and re-deleting
    // posts for no reason. This is the durable backstop behind Python's
    // own local hash cache: even if that cache is empty or stale, this
    // check still stops duplicate work from reaching the database.
    if (
      existing &&
      body.raw_hash &&
      existing.rawHash === body.raw_hash &&
      body.posts.length === 0
    ) {
      sendJson(res, 200, {
        sourceId: existing.id,
        skippedAsUnchanged: true,
        created: 0,
        skipped: [],
      });
      return;
    }

    const { posts, source_url: sourceUrl, source_name: sourceName } = body;
    const sourceText = body.source_text ?? '';
    const skipped: string[] = [];
    const toCreate: Omit<Prisma.PostCreateManyInput, 'sourceId'>[] = [];

    for (const raw of body.posts) {
      if (!raw.post_name || !raw.post_name.trim()) {
        skipped.push('post with no post_name');
        continue;
      }

      const validated = validatePost(
        {
          minAge: raw.min_age,
          maxAge: raw.max_age,
          minMarksPercent: raw.min_marks_percent,
          categoryRelaxationRules: raw.category_relaxation_rules ?? {},
        },
        sourceText,
      );

      const organization = raw.recruiting_body?.trim() || null;
      toCreate.push({
        postName: raw.post_name.trim(),
        organization:
          organization && sourceText.includes(organization)
            ? organization
            : null,
        postGroup: raw.post_group,
        payLevel: raw.pay_level,
        minAge: validated.minAge,
        maxAge: validated.maxAge,
        vacancies: raw.vacancies,
        applicationLastDate: raw.application_last_date
          ? new Date(raw.application_last_date)
          : null,
        officialPostedDate:
          typeof raw.official_posted_date === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(raw.official_posted_date)
            ? new Date(`${raw.official_posted_date}T00:00:00.000Z`)
            : null,
        ageAsOnDate: raw.age_as_on_date ? new Date(raw.age_as_on_date) : null,
        educationRequired: raw.education_required,
        minEducationLevel: raw.min_education_level,
        minMarksPercent: validated.minMarksPercent,
        categoryRelaxationApplies: raw.category_relaxation_applies,
        categoryRelaxationRules: validated.categoryRelaxationRules,
        eligibilityRules: raw.eligibility_rules ?? Prisma.DbNull,
        // This legacy path replaces the source's whole post set without stable
        // per-post identity. Replacement time cannot establish first publication.
        publishedAt: null,
      });
    }

    // Re-extraction of a changed page can add, drop, or reorder posts —
    // matching old rows to new ones isn't attempted here (that's the
    // separate dedup task). Replacing the set atomically keeps this
    // idempotent: a retry or duplicate send never leaves duplicate Posts.
    const { source, affectedJobs } = await prisma.$transaction(async (db) => {
      const source = await db.source.upsert({
        where: { url: sourceUrl },
        update: {
          name: sourceName,
          rawHash: body.raw_hash ?? null,
          notificationPdfUrl: body.notification_pdf_url ?? null,
          officialSiteUrl: body.official_site_url ?? null,
          applyUrl: body.apply_url ?? null,
        },
        create: {
          url: sourceUrl,
          name: sourceName,
          rawHash: body.raw_hash ?? null,
          notificationPdfUrl: body.notification_pdf_url ?? null,
          officialSiteUrl: body.official_site_url ?? null,
          applyUrl: body.apply_url ?? null,
        },
      });
      const existingPosts = await db.post.findMany({
        where: { sourceId: source.id },
        orderBy: { id: 'asc' },
        select: { id: true, postName: true },
      });
      const affectedJobs = existingPosts.map(({ id }) => ({ id }));
      // An empty extraction can mean the upstream extractor failed.
      if (posts.length === 0) return { source, affectedJobs };

      let remaining = [...existingPosts];
      for (const post of toCreate) {
        const match = matchPostWithinNotice(
          { postName: post.postName, postCode: null },
          remaining.map((p) => ({
            id: p.id,
            postName: p.postName,
            postCode: null,
          })),
        );
        if (match.outcome === 'match') {
          const { publishedAt: _legacyPublishedAt, ...updateFields } = post;
          await db.post.update({
            where: { id: match.postId },
            data: updateFields,
          });
          remaining = remaining.filter((p) => p.id !== match.postId);
        } else {
          await db.post.create({
            data: { ...post, sourceId: source.id },
          });
        }
      }

      if (remaining.length > 0) {
        await db.post.deleteMany({
          where: {
            id: { in: remaining.map((p) => p.id) },
            notificationEvents: { none: {} },
          },
        });
      }
      await recordSourceSyncOutbox(db, source.id);
      return { source, affectedJobs };
    });

    await publishPendingSourceOutbox({ database: prisma, env }).catch(
      () => undefined,
    );
    await Promise.all(
      affectedJobs.map(({ id }) => notifyJobsRevalidated(env, id)),
    );
    if (posts.length || affectedJobs.length) await notifyJobsRevalidated(env);
    sendJson(res, 200, {
      sourceId: source.id,
      created: toCreate.length,
      skipped,
    });
  } catch {
    sendJson(res, 500, { error: 'Internal Server Error' });
  }
}
