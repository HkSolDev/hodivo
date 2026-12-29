# Paper PDFs: who can read them and where they load from

## The rule

- **Open paper:** one per exam, the first in the exam page's order. Anyone can
  read it, and it is the only paper page offered to search engines.
- **Every other paper:** only signed-in users. No page offers a download button.

## How a sign-in paper opens

The page holds no file address, only a signed link to
`GET /api/papers/official-pdf`. That route checks the rate limit, then sign-in,
and then does one of two things:

| File                                | What the route does                                              | Uses our bandwidth |
| ----------------------------------- | ---------------------------------------------------------------- | ------------------ |
| In our storage (`files.hodivo.app`) | Returns the CDN address; the browser loads the file from the CDN | No                 |
| On another website                  | Fetches the file and streams it to the reader                    | **Yes**            |

The open paper skips the sign-in check. Its stored file is linked straight to
the CDN.

## Why it works this way

- A sign-in button alone only hid the viewer; the address was in the page.
- Stored files stay on the CDN so our one small server does not send them.
- The CDN cannot check sign-in, so the server does, before naming the address.
- A plain redirect to the CDN does not work: its cross-origin rules refuse it.
- Third-party files cannot be loaded directly by the browser, and their address
  must not be shown, so they pass through our server.

## Limits

Per visitor, per minute: 30 whole files and 600 small ranges (the viewer reads a
paper in many pieces). A sign-in answer is reused for 60 seconds. See
`components/papers/paper-access.ts`. A Cloudflare rule on `/api/` must allow at
least this much, or it will cut off normal reading.

## API

| Request                                | Answer                                                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `GET /api/papers/official-pdf?url&sig` | Sign-in file: the PDF, or `{ "url" }` for a stored file                                                       |
| `…&open=1`                             | The open paper; no sign-in. Covered by the signature                                                          |
| Errors                                 | 400 bad link, 401 sign in, 403 opened as a page, 429 too many, 503 sign-in check failed, 502 file unavailable |

`/api/papers/kerala-assistant-2024-answer-key` follows the sign-in rule too.

## Not covered

- A `files.hodivo.app` address that someone already has opens without sign-in,
  and a signed-in reader can see it. A Cloudflare Worker that checks sign-in in
  front of the CDN would close this; it is not built.
- The public papers API still returns file addresses.
- A signed-in reader's browser receives the file, so saving it cannot be fully
  prevented.

## Where the code is

| Job                                 | File                                                        |
| ----------------------------------- | ----------------------------------------------------------- |
| Sign-in check and limits            | `components/papers/paper-access.ts`                         |
| Signed links, what goes into a page | `components/papers/paper-pdf-proxy.ts`                      |
| The route                           | `app/api/papers/official-pdf/route.ts`                      |
| Stored file lookup in the browser   | `components/papers/paper-viewer.tsx`                        |
| Which paper is open                 | `openPaperSlug()` in `components/papers/paper-hub-order.ts` |
