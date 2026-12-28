# Government exam preparation: plan and quality rules

Agreed with the owner on 28 December 2026.

## What a student gets

Course, subject, topic. A topic has videos (added by hand), then practice from
the mock questions, then "mark done". Where a topic has too few questions,
subject practice is offered and labelled as such. Previous year papers are
reachable from every subject and topic. Matching jobs appear quietly at the end.

## Order of work, all local

1. Match syllabus topics to mock questions.
2. Database tables: course, subject, topic, video.
3. Repeatable import of `content/prep/government.json` through an admin route,
   so the public replica is updated by the existing sync.
4. One read query: a course with topics, practice, papers and matching jobs.
5. Test on a local database. Never the live one.
6. Screens.

Done marks stay in the browser until the owner asks for account sync.

## Database and import decisions

- Progress uses the track id, then subject and topic keys under their parent.
  Videos use the parent's path and YouTube id. Positions can change independently.
- With `INGEST_TOKEN` set, run `node scripts/import-government-prep.mjs`
  (`BASE_URL` defaults to `http://127.0.0.1:8080`). The admin API checks
  practice links against the track's mock exam before replacing the full catalogue.
- A transaction lock serializes imports. The same transaction queues one catalogue
  sync so the replica also loses removed entries and keeps the file's order.

## Course reads

`GET /api/prep/government` lists courses. Append `/:id` for the ordered syllabus,
videos, practice, published papers and jobs. Both read the replica. Only the
ingest bearer token reveals drafts. Responses use `no-store` to protect previews.

Each subject and topic keeps its question count, including zero. Each entry in
`practiceSets` comes from the mock exam catalogue. A topic set needs five questions
on its own. Below that, use the parent subject's sets and label them as subject
practice. Progress stays in the browser.

## Related jobs are automatic

The API checks up to 40 public posts with a known, open deadline, the exact
education level and the branch word ("electrical") in the qualification, not
in an experience clause, department name or ITI trade. It shows
up to six with the label **your degree qualifies**. Selection may use a
different exam. A future GATE score claim requires explicit notice evidence.

No match or no evidence means no claim.

## Quality rules

1. **Never guess.** A missing fact stays empty and is not shown as a yes.
2. **Official text stays official.** Syllabus words are compared with the text
   extracted from the source PDF. Our own suggestions are labelled as ours.
3. **Every claim has a source.** Job links and weights carry their evidence.
4. **Honest labels.** Derived answers are marked apart from official keys. A
   score never decides whether a topic is done.
5. **Safe to repeat.** Importing twice changes nothing; removals and reordering
   are tested.
6. **Local first.** No live database, deploy or email without the owner's yes.
7. **Small, simple code.** Reuse first, one job per file, no new dependency
   without a real need (`claude.md`, `docs/CODING_STANDARD.md`).
8. **Every step is proved.** A test that fails when the thing is wrong, plus
   Prettier, lint and type check.
9. **Second pair of eyes.** A model from a different family reviews each step.
10. **Stop and ask** before changing an agreed design.

## Known gaps

- Some questions in the GATE EE bank carry the wrong topic (seen in calculus,
  differential equations, phase controlled rectifiers, signals introduction and
  both General Aptitude topics). Fix the bank before showing topic scores.
- Of 120 questions, 87 have derived answers and only the 2020 paper is verified.
- 18 of 50 topics have no question and 25 have one to four.

## Student experience rules

- **Good to read:** up to three free, legal links on a topic or subject, added
  by hand, shown under the videos and hidden when empty. Stored as a list on the
  row, so it imports and syncs with it. No pirated books; books for sale stay
  separate.

- Removing or replacing a video never breaks a topic. A topic with no video or
  no practice still shows its syllabus and can be marked done.
- Done marks follow the topic's permanent id, not its position, title or video.
  A published id never changes; add a test for this before the first publish.
- Practice is by subject; topic practice only where there are enough questions.
- Closed jobs are filtered out each time the list is loaded.
- **Report a problem:** one table for videos, questions and topics, storing the
  item's id, a reason and an optional note. No sign-in or personal details.
- **Revise:** seven days after a topic is marked done, saved in the browser.

## Topic notes

- `notes` on a topic: why it matters (200 characters), up to eight short points
  to master, and at most one "watch out" with a source link. Never an article.
- "In past papers" is counted from the question bank, never typed in, and shown
  only on topics with notes. Check their tags before publishing.
- The maths notes are sample wording. Check all content before it goes to
  production; warnings come from university teaching pages, not from students.

## Saved progress

- One `PrepProgress` table for government topics and corporate role stages,
  linked to the account and deleted with it.
- Keyed by course and item IDs, not linked to topic rows: each content import
  replaces those rows and would otherwise wipe everyone's ticks.
- An untick is stored as `done=false`, so importing ticks made while signed out
  can't bring it back. The import only adds rows that are missing.
- Read from the primary, like saved jobs, so a fresh tick never looks lost. The
  replica gets a copy through the outbox.
- Limits: 500 items per import, 5,000 per account.
- Routes: `GET /api/progress`, `PUT /api/progress`,
  `POST /api/progress/import`. All need sign-in. IDs travel in the body because
  topic IDs contain slashes.
- One hook (`components/prep/use-progress.ts`) serves government topics and
  corporate stages: the browser when signed out, the account when signed in.
- Adding device ticks never re-ticks something the account has unticked; that
  device tick is then dropped.
- No sign-in wall. Ticks made signed out join an account only after a yes,
  since a family computer may hold someone else's.
- A failed save says "Not saved yet" and can be retried. Unsaved taps are lost
  if the page is closed first.
- Known gap: the corporate role list's "x done" note loads all ticks, but has no
  import question of its own.
- Known gap: mock test attempts keep the user ID as text, not a database link.

## CDN caching

- Course pages are the same for everyone, so `next.config.ts` sends
  `CDN-Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400`.
  A content import or a closed job can take up to an hour to show.
- Ticks and sign-in are never cached; they load from the API after the page.
- At deploy, once, in Cloudflare: Caching, Cache Rules, add a rule for paths
  starting `/prepare/government`, set "Eligible for cache" and let the edge TTL
  follow the origin's cache headers. Without it Cloudflare does not cache pages.
  Then check the response shows `cf-cache-status: HIT` on a second request.
- `/papers` and `/mock-tests` are live as `no-store`, very likely because the
  build runs without the back end and `deferCataloguePrerenderOnBuild` then
  makes them dynamic. Not fixed here.

## Release order

Merging to `main` deploys by itself and does not migrate.

1. Before merging, apply `20261228100000_add_government_prep` and
   `20261228110000_add_prep_progress` to both Neon and the replica
   (`docs/AWS_EC2_DEPLOYMENT.md`). Both only add tables.
2. Merge. The API starts a moment before the new sync worker, so run the sync
   backfill afterwards to repair any progress event the old worker skipped.
3. Add the Cloudflare Cache Rule below.
4. Import course content only after the new worker is running.

## Course page

- `/prepare/government/<family>/<exam>/<branch>`, leaving out parts a course
  lacks. The first one is `/prepare/government/gate/electrical`.
- Reuses the corporate styles, progress bar, done button and video player. A
  subject counts as done when all its topics are.
- To preview a draft locally, run the web server with `GOV_PREP_PREVIEW_TOKEN`
  set to the API's ingest token. Production builds ignore it.
- One checklist. A "Full syllabus" button opens all the official wording over
  the page, as a native popover. Each topic has a round tick and
  opens to the official wording, notes, video, reading and practice. A source
  link to the official syllabus sits below.
- Each subject shows "x of y". The first unticked topic is "Up next", and the
  "Start" or "Continue" button goes to it. It means first unfinished, not last read.
- The menu entry "Prepare" replaces "Papers" and holds government exams,
  corporate roles, previous year papers and mock tests. Five items stay five.
- Main actions use `ActionButton`, which wraps the site's button style.
- Not built yet: "Report a problem" and "Revise".

## Publishing courses (2026-12-28)

**Decided:** the database becomes the master copy of courses. Until the editor
exists, `content/prep/government.json` is still the master and every upload
replaces all courses with its contents.

| API                                                                | Who          | What it does                                                                                       |
| ------------------------------------------------------------------ | ------------ | -------------------------------------------------------------------------------------------------- |
| `GET /api/admin/government-prep`                                   | operator     | Live courses with topic and video counts                                                           |
| `POST /api/admin/government-prep/preview`                          | operator     | What a course file would add and remove; writes nothing                                            |
| `POST /api/admin/government-prep?version=<v>&confirmRemovals=true` | operator     | Publishes the file. 409 if the live courses changed since the preview, or a removal is unconfirmed |
| `POST /api/admin/import-government-prep`                           | ingest token | Same publish, from `scripts/import-government-prep.mjs`; no removal check                          |

The screen is `/admin/courses`. Operators are the verified emails in
`APTUS_REVIEW_OPERATOR_EMAILS`. Every publish writes the primary database and a
`GOVERNMENT_PREP` outbox event in one transaction, under one lock; the sync
worker then copies the catalogue to the replica.

Known limit: the removal warning counts courses, topics and videos, not reading
links or a changed course address.

**Planned, one pull request each:**

1. Edit a topic's videos and reading links on screen.
2. Edit subjects and topics; publish or hide a course. Keys never change, so
   students' progress survives renames.
3. Add one new course from JSON without touching others, and download a course
   as a backup. Then remove both replace-all APIs and, once live counts match
   it, the course file.

The upload screen must be switched off when step 1 ships, or one upload would
overwrite screen edits.
