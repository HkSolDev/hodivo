# Corporate jobs: where the website reads its data

Call these from the website as `/api/corporate/...` (locally the API is also on
`127.0.0.1:8081`).

## Public, no sign-in

| Page     | Address                          | Returns                                                                        |
| -------- | -------------------------------- | ------------------------------------------------------------------------------ |
| All jobs | `GET /api/corporate/jobs`        | `data` (cards, each with `places` and each city's `publishedAt`), `pagination` |
| All jobs | `GET /api/corporate/filters`     | `fields` and `places` that currently have jobs                                 |
| Job      | `GET /api/corporate/jobs/:slug`  | `job`, `otherPlaces`, `similar`, `fromCompany`, `prepare`                      |
| Prepare  | `GET /api/corporate/roles`       | `roles` with stage and job counts                                              |
| Role     | `GET /api/corporate/roles/:slug` | `stages` (videos, reading links), `jobs`                                       |

List filters, all optional: `q` (title, company, role or skill), `field`,
`country` (two letters), `city`, `workMode` (`remote`, `hybrid`, `onsite`, or
several with commas), `role` (a slug from `/filters`), `type` (`full_time`, `part_time`, `contract`,
`internship`, or several with commas), `visa=true`, `experience`
(years the person has), `days` (1 to 14), `page`. A bad value answers 400.
`pagination.totalItems` counts cards, not jobs. A page of the website should
answer 404 when a page number past the end is empty; an empty search shows "No
matching jobs".

Cards: when `payVaries` or `workModeVaries` is true, the cities differ and those
values are null. Show "Varies by city", not "Not stated". `/filters` also lists
`roles` with job counts. Show visa wording only when `visaSponsorship` is true or
false, never when null.

Job page answers: 404 never existed, 410 no longer listed. `prepare.stages` can
be empty: hide the block then.

## Signed in

| Action        | Address                              |
| ------------- | ------------------------------------ |
| Saved page    | `GET /api/corporate/tracking`        |
| Save or apply | `PUT /api/corporate/tracking/:jobId` |

The body is `{"saved": true}`, `{"applied": true}` or both; `false` removes the
mark. The list holds the newest 200. Each listed job has `savedAt`, `appliedAt` and `removed` (show "Removed").
`jobId` is the card's or job's `id`.

## Left to the website

- Guess the country from Cloudflare's country header and pass it as `country`.
- Remember filters, the last visit (for "New", compare `publishedAt`) and hidden
  jobs in the browser.
