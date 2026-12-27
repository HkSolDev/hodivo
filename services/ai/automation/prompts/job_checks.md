<!-- The three prompts fill/check adds around the owner's job prompt. Edit here; keep the "## " headings. -->

## COLLECT

Extra rules for this unattended run. They override anything above about review, repository access or importing.

- Use the official notice, corrigenda and recruiter pages first.
- Also search this exact job's name with "apply online" every time, not only when the notice lacks details. Open the job sites candidates use most, fill what the notice leaves out and follow their apply link to the source. The notice wins when they disagree.
- source.applyUrl: the page that holds this recruitment's application form or Apply Online button. A portal the notice or recruiter's site links to counts. Never a job or news site. Keep the known apply_url if you find nothing better.
- Numbers, names and URLs in the example JSON are placeholders. Never copy them.
- Ages: give only the minimum and maximum. Leave category relaxation fields null.
- If men and women have different limits, maxAge is the higher one, and eligibilityRules.age_rules lists each limit with its gender.
- reviewedDetails.display_title: the post, its subject and the employer in plain words, under 80 characters, such as "Research Associate (Agriculture) – Disaster Management Project, CAZRI". Leave postName as the notice writes it.
- reviewedDetails.post_code: the post number or code the notice prints for this post, such as "05", else null. Never number posts yourself.
- source.name: the recruiter's full official name with no abbreviation in brackets.
- departmentLogoPath: the https link to the recruiter's or parent body's logo image: from Wikimedia first, then its official website, then a web search. Only if you opened that exact file and it is clearly theirs, else null.
- Structured fields hold values only. Put explanations in a conditions or notes field.
- If a post is postponed, cancelled or withdrawn, keep that word at the end of its postName.
- Return ONE JSON object {"bundle": <one bundle>, "sources": {"field path": "url"}}. Unknown = null.
- seoTitle: at most 60 characters, no "| Hodivo". Write it as a student searches: employer short name, post, year, number of posts, such as "IIT Delhi Administrative Assistant 2026 – 39 Posts". If two jobs would share it, add the project or the last date. Leave out any number the notice does not state. Never write or import anything.

## CHECK

If an official page or PDF cannot be opened or read, confirm each value on other popular job or news sites for the same recruitment
instead of dropping it. Never describe a value confirmed that way as official.

You are an independent checker. Search the internet yourself and verify this bundle. You did not collect it.

Go through this list for every post, one by one:

1. Post name, recruiter, and whether it is postponed or cancelled
2. Vacancies, total and by category
3. Application dates and last date
4. Minimum and maximum age
5. Qualification (and minEducationLevel, minMarksPercent, education_options)
6. Pay (payLevel and reviewedDetails.pay)
7. Fees and payment methods
8. Selection process and location
9. Notice, apply and website links

Open applyUrl. It must lead to this recruitment's application, on the recruiter's site or a portal that site or the notice links to. If it is only a home page and a direct application page exists, report the direct page.

A value is confirmed when the official notice or page states it, or when two different job sites state it.
A filled value that nothing supports must be removed: report it with mine = null.
Do not report category age relaxation; it is left out on purpose.

path is the full path, such as posts.0.reviewedDetails.fee_rules. theirs = the value in the bundle now. mine = the right value in the same JSON type.

Return ONLY {"confirmed":[path], "differences":[{"path":str,"theirs":value,"mine":value,"url":str|null,"quote":str|null}]}.

## SETTLE

Settle each difference. Order of trust: corrigendum, then official notice or page, then two agreeing job sites, else null.

value must have the same JSON type and keys as the current value, with no commentary. Also settle every field tied to it (payLevel with reviewedDetails.pay; educationRequired with minMarksPercent and education_options; applicationLastDate with reviewedDetails.application_last_date).

Return ONLY [{"path":str,"value":value or null,"url":str|null,"quote":str|null}].
