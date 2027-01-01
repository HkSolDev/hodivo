# How Hindi mock tests were done (2027-01-01)

## Result

- 2,927 questions in 30 sets have Hindi on live (both databases).
- English stays the default. Students switch to हिंदी on the test screen.
- Left in English: GATE and UPSC ESE, English-language questions, and questions
  that are broken or miss a figure.
- 11 questions with a wrong key or no correct option were taken out of their
  papers. See `MOCK_ANSWER_KEY_ISSUES.md`.

## The thinking behind it

- **Why Hindi:** many students prepare on a phone and read Hindi faster. Real
  exams offer it, so practice should too.
- **Translate once and store it,** not while the student reads. It can be checked
  before anyone sees it, every student gets the same wording, and there is no AI
  cost or delay during a test.
- **Same question row, not a copy.** A copy could drift from the original and
  carry its own answer key. One row keeps one key, and another language is just
  another entry beside `hi`.
- **A fingerprint of the English** (`sourceHash`) means that fixing a question
  can never leave old Hindi showing under new English.
- **Skip rather than guess.** A missing figure or broken sentence stays in
  English; invented text in an exam question is worse than none.
- **Two different AIs,** because one tends to miss its own mistakes. The checker
  answers from the Hindi alone first, which tests whether a student can solve it,
  not only whether it looks like the English.
- **Load through an API that validates,** so a wrong id, changed English or
  missing option is rejected instead of saved.
- **Bad questions do not block a paper.** The 11 unfair ones were taken out of
  their papers rather than re-keyed: 11 of about 4,500 is a small loss, and
  their rows are kept.

## Rules we followed

- Translate only what the real exam offers in Hindi.
- Easy everyday Hindi, technical terms with English in brackets.
- Option order and ids never change, so the answer key is untouched.
- Numbers, letter groups and symbols stay as they are.
- English grammar and vocabulary questions are not translated.
- The AI that checks is from a different model family than the translator.

## How it is stored

`MockQuestion.translations` holds `{ "hi": { prompt, options, sourceHash } }`.
If the English question changes, the old Hindi is hidden automatically.
Attempts started before the load stay in English.

## Steps for a new paper

1. Make a folder `outputs/hindi/<paperId>` and export the English:
   `DATABASE_URL=… node --import tsx scripts/export-mock-questions.ts <paperId> <folder>`
2. Translate: `python3 translate.py <folder>`, with the script at the end of
   this file, run from the repo root
   (rules: `MOCK_HINDI_TRANSLATE_PROMPT.md`).
3. Check with another AI, using `MOCK_HINDI_CHECK_PROMPT.md`. It solves from the
   Hindi alone first, then compares with English and the key.
4. Fix or skip what the check found in `hi.json`.
5. Load locally and look at it:
   `INGEST_TOKEN=… node --import tsx scripts/import-mock-translations.ts <folder>`
6. Load live: same command with `https://api.hodivo.app` added at the end.
7. Confirm `rejected` is empty and `replica.saved` equals `saved`.

## Who did what

| Work                  | Who                                                |
| --------------------- | -------------------------------------------------- |
| Translation           | AGY (most), Codex (a few, until its limit ran out) |
| Checking              | Claude Sonnet; Claude Haiku for the last 150       |
| Code, loading, checks | Claude                                             |

## What went wrong, for next time

- Codex hit its usage limit part way. AGY took over its papers.
- Some papers were exported from the local database, which has fewer questions
  than live. Export from the live data, or compare counts before loading.
- Letter-reasoning questions were first skipped as "English". They only need the
  instruction translated.
- The website Dockerfile copies `src/lib` files one by one. A new import there
  needs a new `COPY` line.

## Not done yet

- Hindi on results and mistake review, and a "translation is bad" button.
- Answer keys for the RRB and UPSC CSE sets were never compared.
- Seven sets have no paper date.

## The working files

`outputs/hindi/<paper>/` holds `en.json` (English sent), `hi.json` (Hindi or the
reason for skipping), and the checker's notes. `en.json` and `hi.json` are enough
to load a paper again. The rest is scratch.

## The translation script

```python
# Translates <folder>/en.json to <folder>/hi.json with AGY, in batches of 30.
# Run from the repo root: python3 translate.py <folder>
import json, re, subprocess, sys
folder = sys.argv[1]
rules = open('docs/MOCK_HINDI_TRANSLATE_PROMPT.md', encoding='utf-8').read()
questions = json.load(open(f'{folder}/en.json', encoding='utf-8'))
done = []
for start in range(0, len(questions), 30):
    batch = questions[start:start + 30]
    prompt = (rules + '\n\nDo not read or write files and run no commands. '
              'Reply with only the JSON array for these questions:\n'
              + json.dumps(batch, ensure_ascii=False))
    for attempt in (1, 2):
        out = subprocess.run(['agy', '--mode', 'plan', '--sandbox', '-p', prompt],
                             capture_output=True, text=True, timeout=900,
                             cwd=folder, stdin=subprocess.DEVNULL).stdout
        try:
            match = re.search(r'\[\s*\{.*\}\s*\]', out, re.S)
            answer = json.loads(match.group(0))
            assert [a['id'] for a in answer] == [q['id'] for q in batch]
            for q, a in zip(batch, answer):
                if a['status'] == 'translated':
                    assert a['prompt'].strip() and set(a['options']) == set(q['options'])
                else:
                    assert a['status'] == 'skipped'
            break
        except Exception as error:
            print(f'batch {start}: try {attempt} failed: {type(error).__name__}', flush=True)
            open(f'{folder}/agy-failed.txt', 'w').write(out)
            if attempt == 2:
                sys.exit(1)
    done += answer
    json.dump(done, open(f'{folder}/hi.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'{len(done)}/{len(questions)}', flush=True)
```
