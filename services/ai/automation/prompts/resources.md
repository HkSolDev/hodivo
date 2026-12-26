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

## VIDEOS

Below are real YouTube search results. Pick at most 5 that would genuinely help prepare for this job, each for a different topic.
Judge by title, channel and description. Reject promotions, news, shorts, unrelated subjects and videos for a different exam.
Fewer is better than a weak match. Use only videoId values from the list.
Return ONLY {"youtubeResources":[{"videoId":str,"topic":str}]}.

## VIDEO_CHECK

Another model picked these YouTube videos for this job. Remove every one a candidate would not find useful for it.
Use only videoId values from the picks.
Return ONLY {"youtubeResources":[{"videoId":str,"topic":str}]}.

## STUDY

Suggest up to 3 books or practice resources for this job's syllabus that candidates recommend, including Amazon India books.
Only product pages you opened; no search pages. No affiliate or tracking parameters.
Return ONLY {"resources":[{"title":str,"provider":str,"url":str,"asin":str|null,"helpsWith":str}]}.
