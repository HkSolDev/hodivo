# AI explanations and chat for mock tests

Students get an AI explanation and a private chat for each question of a test
they have submitted. Free during the beta.

## Status

| Part                          | State                                                         |
| ----------------------------- | ------------------------------------------------------------- |
| Tables and sync               | Built, checked locally                                        |
| Explain, vote and chat APIs   | Built, under review                                           |
| Screens                       | Built; checked locally (desktop and phone width) (plan below) |
| Live: AI key, database tables | Needs the owner                                               |

## Rules

- Nothing is created in advance. The first click writes an explanation.
- At most **3** are shown to everyone and **5** are ever written per question.
- Score is 👍 minus 👎. Best first. At **−2** it is hidden.
- A hidden one frees its place, and the next one written is public again.
- With three already shown, another is written only for someone who disliked all
  three. It is private until they like it; then it replaces the lowest-scored.
- One explanation is written at a time per question. The checks for that run
  inside the write, because the replica may be behind.
- The AI is not told the answer key. If its answer differs from the key, nothing
  is shown and no further call is made until the question changes.
- A corrected question gets a new fingerprint, so it gets new explanations.
- No button for questions with diagrams yet.
- Chat: **20** messages per day for each student (India time), with no limit per
  question. Private.
- New explanations across the whole site: 300 a day (`MOCK_AI_DAILY_CAP`).

## APIs

All are `POST /api/mock-tests/:examKey/:setSlug/...`, need a signed-in user, take
`attemptId` and `questionId`, and answer `404` unless the question is in that
user's submitted attempt.

| Path               | Extra body                                                       | Returns                                   |
| ------------------ | ---------------------------------------------------------------- | ----------------------------------------- |
| `explain`          | `seen?: string[]` (ids already read; asks for a different one)   | `status`, `explanation`, `canAsk`         |
| `explanation-vote` | `explanationId`, `helpful`, `reason?` (`wrong`, `hard`, `long`)  | `upCount`, `downCount`, `myVote`          |
| `chat`             | `message?` (up to 500 characters; leave out to load the history) | `messages, left` or `status, reply, left` |

`explain` statuses: `ready`, `writing` (someone else is creating it), `checking`
(AI disagreed with the key), `diagram`, `failed`, `unavailable`.
`chat` statuses: `ready`, `limit`, `diagram`, `failed`, `unavailable`.

## Data

Write to Neon, copy through the outbox and sync worker, read from the replica.
The API never reads explanations or chat from Neon. Redis holds limits and the
last 10 chat turns.

| Table                 | One row is              |
| --------------------- | ----------------------- |
| `MockExplanation`     | one written explanation |
| `MockExplanationVote` | one user's vote on it   |
| `MockChatMessage`     | one chat message        |

## Prompts

- Explanation: `src/lib/mock-ai/explanation.ts`. Solve first, then teach: idea,
  small steps with numbers, why each option is right or wrong, one rule to keep.
- Chat: `src/lib/mock-ai/chat.ts`. Gets the question, key and the student's
  answer; refuses other topics.
- Change `PROMPT_VERSION` when the explanation prompt changes.
- Quality check before launch: 10 real questions (maths, reasoning, English, GK,
  GATE numerical). The owner reads them.

## Folders

```text
src/lib/mock-ai/        question, explanation (prompt), explanations, chat,
                        gemini (only model caller), limits
src/routes/mock-ai.ts   the three APIs
src/worker/sync-mock-ai.ts
components/mock-tests/ai/
  question-help.tsx     the two buttons under a reviewed question
  explanation-panel.tsx steps, options, ratings
  chat-panel.tsx        messages, suggestions, input
  use-ai-request.ts     shared loading and error handling
  math-text.tsx         shared formula display (KaTeX)
  ai.module.css
```

## Screens

Mobile first, using the existing buttons, colours and card styles. Checked at
360, 768 and 1280 px wide.

**Under each reviewed question:** two buttons, `Explain this` and
`Ask a question`, full width on a phone and side by side on wider screens.

**Explanation** (opens under the question):

1. Idea.
2. Steps, one at a time: `Show next step` or `Show all`.
3. Options, the student's own pick first.
4. Remember.
5. `Was this helpful?` 👍 count, 👎 count; after 👎 three reasons.
6. `Explain it differently`.

**Chat** (separate from the explanation): full-height sheet on a phone, a boxed
panel under the question on wider screens. Suggestion chips, message count,
`Beta` label, and: "Chats are saved and may be read to improve Hodivo. Don't
type personal details."

Long formulas scroll sideways inside their own line; the page never does.

## Before going live

1. Apply the migration to Neon **and** the replica.
2. Add `GEMINI_API_KEY` for the API on the server and to its compose file.
3. Deploy the sync worker with the API.
4. Add the chat and AI note to the privacy page.

## Analogies

Prompt version 3 teaches CS50-style and asks for one everyday analogy (left empty when it would
confuse), the mistake behind each wrong option, and 2 to 6 short steps. Cards
saved by earlier versions stay as they are.

## Cost ceiling

Across all students: 300 new explanations and 1000 chat replies a day
(`MOCK_AI_DAILY_CAP`, `MOCK_AI_CHAT_DAILY_CAP`).

## Server settings

`GEMINI_API_KEY` for the API service (use a paid key), and optionally
`MOCK_AI_MODEL` (default `gemini-3.8-flash`) and `MOCK_AI_DAILY_CAP`.

## Usage and discovery

- `GET /api/mock-ai/usage` returns `{ left, perDay }` for the signed-in student.
  The profile shows it. The count resets at midnight India time.
- A temporary popover (`ai-promo.tsx`, rules in `promo-rules.ts`) introduces the
  tutor after 60 seconds on the site, until 31 January 2027. Not on a running
  test, typing, sign-in or admin pages. Closing it is remembered.

## Language

- Explain takes an optional `language` (`en` default, `hi`). The screen sends the
  student's "My language" choice when the question has a Hindi translation. A
  question written in Hindi is explained in Hindi either way.
- Each language has its own saved explanations, limits of 3 shown and 5 written,
  and votes. A disputed answer key stops both.
- Chat replies in the language the student types (Hindi or Hinglish).
- Chat suggestions and the input hint follow the student's last message (Hindi or
  English), or the "My language" choice before the first one.

## What the chat model receives

The question and options, the answer key, the student's pick, the written
explanation on the card, and the last 10 chat turns for that question. The chat also
takes an optional `explanationId`: the AI explanation card on screen, used only
if that student may see it. Input is at most 500 characters; output is capped at 4096
tokens (8192 for explanations) and the prompt asks for about 120 words.

- Diagrams: the model draws with text between ``` lines and the screen shows it
  in a fixed-width box. No drawing library.
