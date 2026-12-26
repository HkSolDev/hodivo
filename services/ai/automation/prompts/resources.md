<!-- One prompt per step, run in this order. Edit here; keep the "## " headings. -->

## SYLLABUS

Find the syllabus or selection pattern for this exact job: the official notice first, then the job sites candidates use.
Do not use another exam's syllabus.
If no syllabus is published (common for contract and interview posts), list what candidates and their communities recommend preparing,
and set stage to "Suggested preparation" on those rows.
Cutoffs: only real past cutoffs of this same recruitment and post.
Return ONLY {"officialSyllabus":[{"stage":str|null,"subject":str,"marks":str|null,"topics":[str]}],"historicalCutoffs":[{"examYear":int,"post":str|null,"stage":str|null,"cutoffs":{"UR":number},"sourceUrl":str}],"sourceUrl":str|null}.

## PAPERS

Find previous year question papers and answer keys of this same recruitment and post. Only direct PDF links that you opened.
Never a paper from a different exam. None found = empty list.
Return ONLY {"papers":[{"title":str,"year":int,"stageOrPaper":str|null,"language":str|null,"questionPaperUrl":str,"answerKeyUrl":str|null}]}.

## VIDEO_QUERIES

Write at most 3 YouTube search queries that will find free lessons for the most important syllabus topics of this job.
The YouTube API matches plain search terms, so write them the way a student types: 3 to 7 words, the subject plus a word like
"complete lecture", "one shot" or "in Hindi". Add the exam name only if it is well known on YouTube (RPSC, SSC CGL, UGC NET).
Never put a person's name, an office, an advertisement number or a long job title in a query.
Return ONLY {"queries":[str]}.

## VIDEOS

Below are real YouTube search results. Pick at most 5 that would genuinely help prepare for this job, each for a different topic.
Judge by title, channel, description, views and length. Prefer full lessons from established teaching channels over very short clips. Reject promotions, news, shorts, unrelated subjects and videos for a different exam.
Fewer is better than a weak match. Use only videoId values from the list.
Set "topic" to the exact syllabus subject the video teaches. Cover as many different subjects as you can; skip a video that fits none.
Return ONLY {"youtubeResources":[{"videoId":str,"topic":str}]}.

## VIDEO_CHECK

Another model picked these YouTube videos for this job. Remove every one a candidate would not find useful for it.
Use only videoId values from the picks.
Return ONLY {"youtubeResources":[{"videoId":str,"topic":str}]}.

## STUDY

Find up to 3 products on Amazon India (amazon.in) that candidates and their communities recommend for preparing for this job: books, guides, solved papers or practice sets.
Open each product page and confirm the title, author and that it matches this job's subjects. Only amazon.in/dp/ product pages; no search pages.
Return ONLY {"resources":[{"title":str,"provider":"Amazon India","url":str,"asin":str,"helpsWith":str,"recommendedBy":str|null}]}.

## STUDY_CHECK

Another model picked these Amazon India products for this job. Open each product page yourself.
Remove any that does not open, is a different title than stated, is an outdated edition or does not help with this job.
Return ONLY {"resources":[the products you confirmed, unchanged apart from corrected titles]}.
