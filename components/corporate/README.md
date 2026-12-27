# Corporate jobs: where things are

| What you want to change         | File                                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------- |
| Search and filters              | `list/job-filters.tsx`                                                              |
| Results, paging, loading shape  | `list/job-results.tsx`                                                              |
| One job card, hide and undo     | `list/job-card.tsx`, `list/hideable-card.tsx`                                       |
| Apply window                    | `job/job-actions.tsx`                                                               |
| "Can I apply?", work and skills | `job/job-facts.tsx`                                                                 |
| Similar jobs, Share             | `job/related-jobs.tsx`, `job/share-button.tsx`                                      |
| Save, signed-in state           | `shared/save-button.tsx`, `shared/tracking-provider.tsx`                            |
| Saved and applied list          | `saved/saved-jobs.tsx`                                                              |
| Prepare videos, progress, jobs  | `prepare/stage-video.tsx`, `prepare/role-progress.tsx`, `prepare/role-job-card.tsx` |
| Shared localStorage list hook   | `shared/use-stored-list.ts`                                                         |
| Icons                           | `shared/icons.tsx`                                                                  |

- Pages: `app/corporate/jobs/`, `app/corporate/prepare/`, `app/corporate/saved/`.
  Data and text helpers: `lib/corporate/`.
- Styles: `public/css/corporate.css` (shared and list), `corporate-filters.css`,
  `corporate-job.css` (job page), `corporate-saved.css` (saved page),
  `corporate-prepare.css` (prepare pages).
