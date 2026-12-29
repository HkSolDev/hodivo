# Admin job edit API

Corrects a published government job. Imports (`/api/admin/import-jobs`) add jobs
and fill gaps; they cannot rename a job, replace a link or clear a value.

## Where the code is

| File                             | What it holds                                                 |
| -------------------------------- | ------------------------------------------------------------- |
| `src/routes/admin-jobs.ts`       | HTTP: token, request and response                             |
| `src/lib/job-edit-fields.ts`     | Which fields can change and how each is checked (no database) |
| `src/lib/job-edit-details.ts`    | Shape of each `reviewedDetails` value the job page reads      |
| `src/lib/job-edit.ts`            | Read, compare, write and sync                                 |
| `scripts/admin-job-edit.test.ts` | Tests                                                         |

## Going live

A merge to `main` deploys, so do the first two steps before merging.

1. Apply the migration to **both** Neon and `slave-db`. It only replaces a
   trigger, so the old code keeps working with it. Without it nothing errors,
   but cached job lists can show an old title until midnight India time.
2. On the server, set `JOB_EDIT_TOKEN` in `.env.ec2` and add the
   `JOB_EDIT_TOKEN` line to `/opt/hodivo/docker-compose.prod.yml` by hand: the
   deploy does not copy that file. Until then the route answers `503`.
3. Merge, wait for the deploy, then send a dry run.

## Request

`PATCH /api/admin/jobs/:slug`, `Authorization: Bearer <JOB_EDIT_TOKEN>`.

The token is its own secret (`JOB_EDIT_TOKEN` or `JOB_EDIT_TOKEN_FILE`), same
format as `INGEST_TOKEN`. `INGEST_TOKEN` is not accepted. Unset means `503`;
wrong or missing means `401`. The same value as `INGEST_TOKEN` is refused with
`503`.

```json
{
  "reason": "Official notice says 1,386 posts",
  "dryRun": true,
  "version": "from the dry run",
  "changes": {
    "displayTitle": "New title",
    "vacancies": 1386,
    "applyUrl": null
  }
}
```

- `reason`: required, single line, 5 to 500 characters.
- `changes`: required, at least one field. Only the fields listed below.
- `dryRun`: optional boolean. Nothing is written.
- `version`: required when `dryRun` is not true. It is the `version` a dry run
  returned. If the job or its links changed since, the answer is `409`.

## Fields

`null` clears a field. `postName` cannot be changed: re-imports find the job by
it. To rename what readers see, send `displayTitle` (`null` goes back to
`postName`), and `seoTitle` too if the job has one, or the browser title stays.

| Field                                                      | Rule                                                                                                                                                                                                                                                |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `displayTitle`                                             | single line, 1 to 300                                                                                                                                                                                                                               |
| `seoTitle`                                                 | single line, up to 200                                                                                                                                                                                                                              |
| `organization`, `payLevel`                                 | single line, up to 256                                                                                                                                                                                                                              |
| `educationRequired`                                        | up to 4000                                                                                                                                                                                                                                          |
| `vacancies`                                                | whole number, 0 to 1000000                                                                                                                                                                                                                          |
| `minAge`, `maxAge`                                         | whole number, 0 to 100; min not above max after the change                                                                                                                                                                                          |
| `minMarksPercent`                                          | 0 to 100                                                                                                                                                                                                                                            |
| `minEducationLevel`, `postGroup`                           | a value of the database enum                                                                                                                                                                                                                        |
| `applicationLastDate`, `officialPostedDate`, `ageAsOnDate` | real date, `YYYY-MM-DD`                                                                                                                                                                                                                             |
| `categoryRelaxationApplies`                                | boolean                                                                                                                                                                                                                                             |
| `categoryRelaxationRules`                                  | object of category name to whole years, 0 to 30                                                                                                                                                                                                     |
| `eligibilityRules`                                         | the full object, as `isEligibilityRules` accepts                                                                                                                                                                                                    |
| `reviewedDetails`                                          | object merged key by key into the current one; `null` removes a key. A value keeps the key's JSON type. A missing key can be added only if listed in `NEW_DETAIL_TYPES`. Keys that copy a field or link are refused: send that field. At most 64 KB |
| `officialSiteUrl`, `applyUrl`, `notificationPdfUrl`        | official http(s) URL, accepted by `sanitizeOfficialUrl` and `officialPublicUrl`                                                                                                                                                                     |

The three links are stored on the job's source, which several jobs can share.
Changing one changes them all, and `affectedSlugs` lists them.

`reviewedDetails` holds copies of many fields and links (`apply_url`,
`application_last_date`, ...) that the page reads first. An edit updates the
copies too. A sibling job keeps its own link if it differs from the shared one.
A later import may fill a cleared value again.

Lists and objects in `reviewedDetails` that the job page reads (locations, pay,
fee rules, vacancies, syllabus, cutoffs, videos, ...) are checked down to each
value. A wrong one is `400` and named, such as
`reviewedDetails.fee_rules[0].amount must be a number.` Fields may be `null` or
left out, but list items may not be `null`. Fields the page does not read are
kept as sent. When the page starts reading a new one, add it to
`DETAIL_SHAPES`.

Any other field (`slug`, `publishedAt`, ...) or invalid value is `400`, and
nothing is written.

## Titles and SEO

The URL never changes. Google and the browser tab show `seoTitle`, or a title
built from the display name and organization when there is none. The job page
heading, share image and structured data show the display name.

Job cards and lists show it too. Every list of jobs (`GET /api/jobs`, saved and
applied jobs, government preparation jobs, jobs on paper pages) sends
`reviewedDetails: { "display_title": "..." }` for a job that has one, and no
`reviewedDetails` at all otherwise. The markdown copy of a job page uses the
display name as its heading. A database trigger advances
`JobsListingRevision` when `display_title`, `locations` or `officialPostedDate`
changes, so cached lists refresh. Search still matches `postName`, not the new
title.

- Follow the `seoTitle` rule in `RESEARCH_EXTRACTION_PROMPT.md`: organization,
  role, year, "Recruitment", vacancy count; no "| Hodivo".
- Keep `displayTitle` short and plain: what the job is.
- When you change the vacancy count or the role, check `seoTitle` for the old
  value and send a new one.

## Response

`200`:

```json
{
  "slug": "the-job",
  "dryRun": false,
  "version": "version of the job as returned",
  "changed": { "vacancies": { "from": 1082, "to": 1386 } },
  "affectedSlugs": ["the-job"]
}
```

`changed` lists only fields whose value differs. If none differ, nothing is
written. In a dry run `version` is the current one, to send back when applying.
`404`: no job with that slug. `409`: `version` does not match.

## What a successful edit does

- Keeps the slug and `publishedAt`, and sends no user notification.
- Sets `reviewedAt` to now and `reviewNote` to `reason`.
- Records the sync outbox row in the same transaction, then publishes it. A
  Redis outage does not fail the request; the row stays pending.
- Logs `job_edited` with slug, reason and the old and new values. The response
  holds the same values: keep it if you may need to undo.

The sync worker then refreshes the job pages by slug.
