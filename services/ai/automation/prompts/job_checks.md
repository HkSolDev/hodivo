<!-- The three prompts fill/check adds around the owner's job prompt. Edit here; keep the "## " headings. -->

## COLLECT

Extra rules for this unattended run. They override anything above about review, repository access or importing.

- Search several official and job sites for every field of every post. Never use PDF text for facts. When sources disagree, the official notice page wins. Leave unknown values null.
- Copy the verified notice_url to source.url and apply_url to source.applyUrl and reviewedDetails.apply_url, including null. Only a PDF notice belongs in source.notificationPdfUrl. Only source.officialSiteUrl may contain a home page.
- Numbers, names and URLs in the example JSON are placeholders. Never copy them.
- Ages: give only the minimum and maximum. Leave category relaxation fields null.
- If men and women have different limits, maxAge is the higher one, and eligibilityRules.age_rules lists each limit with its gender.
- reviewedDetails.display_title: the post, its subject and the employer in plain words, under 80 characters, such as "Research Associate (Agriculture) – Disaster Management Project, CAZRI". Leave postName as the notice writes it.
- reviewedDetails.post_code: the post number or code the notice prints for this post, such as "05", else null. Never number posts yourself.
- source.name: the recruiter's full official name with no abbreviation in brackets.
- departmentLogoPath: the https link to the recruiter's or parent body's logo image: from Wikimedia first, then its official website, then a web search. Only if you opened that exact file and it is clearly theirs, else null.
- Structured fields hold values only. Put explanations in a conditions or notes field.
- Set called_off on every post: true if it is postponed, cancelled or withdrawn and not rescheduled, else false. Judge from what sites report.
- Set open_to_outsiders on every post: false only if people already in government service alone may apply (deputation, absorption or internal). True if anyone who meets the criteria may apply, even when deputation is also offered.
- For a walk-in, applicationLastDate is the final walk-in date, using the new date if it was rescheduled.
- Return ONE JSON object {"bundle": <one bundle>, "sources": {"field path": "url"}}. Unknown = null.
- seoTitle: at most 60 characters, no "| Hodivo". Write it as a student searches: employer short name, post, year, number of posts, such as "IIT Delhi Administrative Assistant 2026 – 39 Posts". If two jobs would share it, add the project or the last date. Leave out any number the notice does not state. Never write or import anything.

## CHECK

Search several official and job sites for every field of every post. Never use PDF text for facts. When sources disagree, the official notice page wins. Leave unknown values null.

You are an independent checker. Search the internet yourself and verify this bundle. You did not collect it.

Go through this list for every post, one by one:

1. Post name, recruiter, and called_off: true only if it is postponed, cancelled or withdrawn and not rescheduled; and open_to_outsiders: false only if serving staff alone may apply
2. Vacancies, total and by category
3. Application dates and last date
4. Minimum and maximum age
5. Qualification (and minEducationLevel, minMarksPercent, education_options)
6. Pay (payLevel and reviewedDetails.pay)
7. Fees and payment methods
8. Selection process and location

Link verification is complete. Leave notice, application and website links as supplied, including nulls.

A filled value that nothing supports must be removed: report it with mine = null.
Do not report category age relaxation; it is left out on purpose.

path is the full path, such as posts.0.reviewedDetails.fee_rules. theirs = the value in the bundle now. mine = the right value in the same JSON type.

Return ONLY {"confirmed":[path], "differences":[{"path":str,"theirs":value,"mine":value,"url":str|null,"quote":str|null}]}.

## SETTLE

Settle each difference. When sources disagree, the official notice page wins. Never use PDF text for facts. Leave unknown values null.

value must have the same JSON type and keys as the current value, with no commentary. Also settle every field tied to it (payLevel with reviewedDetails.pay; educationRequired with minMarksPercent and education_options; applicationLastDate with reviewedDetails.application_last_date).

Return ONLY [{"path":str,"value":value or null,"url":str|null,"quote":str|null}].
