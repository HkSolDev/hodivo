<!-- One prompt per step, run in this order. Edit here; keep the "## " headings. -->

## SYLLABUS

Find the syllabus or selection pattern for this exact job: the official notice first, then the job sites candidates use.
If selection is interview only and no syllabus is published, say so with empty lists. Do not use another exam's syllabus.
Cutoffs: only real past cutoffs of this same recruitment and post.
Return ONLY {"officialSyllabus":[{"stage":str|null,"subject":str,"marks":str|null,"topics":[str]}],"historicalCutoffs":[{"examYear":int,"post":str|null,"stage":str|null,"cutoffs":{"UR":number},"sourceUrl":str}],"sourceUrl":str|null}.

## PAPERS

Find previous year question papers and answer keys of this same recruitment and post. Only direct PDF links that you opened.
Never a paper from a different exam. None found = empty list.
Return ONLY {"papers":[{"title":str,"year":int,"stageOrPaper":str|null,"language":str|null,"questionPaperUrl":str,"answerKeyUrl":str|null}]}.

## VIDEOS

Find free YouTube videos that teach the syllabus topics given below (use the post's subject if there is no syllabus).
Prefer videos or playlists candidates recommend, in Hindi or English. At most 5, each for a different topic. Only links you opened.
Return ONLY {"youtubeResources":[{"url":str,"title":str,"channel":str|null,"topic":str}]}.

## STUDY

Suggest up to 3 books or practice resources for this job's syllabus that candidates recommend, including Amazon India books.
Only product pages you opened; no search pages. No affiliate or tracking parameters.
Return ONLY {"resources":[{"title":str,"provider":str,"url":str,"asin":str|null,"helpsWith":str}]}.
