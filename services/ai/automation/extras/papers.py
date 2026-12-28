"""Builds stable slugs for verified exam paper records."""

import re
from urllib.parse import urlparse
from services.ai.automation.collect.site_catalogue import OFFICIAL_TLDS
from services.ai.automation.extras.link_checks import pdf

# "Final Exam" names the paper; only the key itself being called final makes it final.
FINAL_KEY = re.compile(r"final[\s_-]*(answer[\s_-]*)?key|key[\s_-]*final", re.I)

def slug(*parts):
    return re.sub(r"-+", "-", "-".join(re.sub(r"[^a-z0-9]+", "-", str(x or "").lower()).strip("-") for x in parts if x)).strip("-")[:100]


def official(url):
    host = (urlparse(url or "").hostname or "").lower()
    return any(host.endswith("." + tld) for tld in OFFICIAL_TLDS)


def links(url):
    """The site previews any link; only a government or institute copy is also filed as official."""
    return url, url if official(url) else None


def validated_papers(rows, facts, dropped):
    papers, seen = [], set()
    for item in rows:
        if not isinstance(item, dict) or not pdf(item.get("questionPaperUrl")):
            dropped.append({"step": "PAPERS", "url": item.get("questionPaperUrl") if isinstance(item, dict) else None, "reason": "question paper is not an HTTPS PDF"})
            continue
        year, title = item.get("year"), item.get("title")
        if not isinstance(year, int) or isinstance(year, bool) or not isinstance(title, str) or not title:
            dropped.append({"step": "PAPERS", "url": item.get("questionPaperUrl"), "reason": "invalid year or title"})
            continue
        answer = item.get("answerKeyUrl")
        if answer and not pdf(answer):
            dropped.append({"step": "PAPERS", "url": answer, "reason": "answer key is not an HTTPS PDF"})
            answer = None
        stage, language = item.get("stageOrPaper"), item.get("language")
        for fact in facts:
            key = fact.get("examKey")
            name = fact.get("display_title") or fact.get("organization") or fact.get("postName")
            if not key or not name:
                dropped.append({"step": "PAPERS", "url": item.get("questionPaperUrl"), "reason": "post lacks examKey or examName"})
                continue
            paper_slug = slug(key, year, stage, language)
            if (key, paper_slug) in seen:
                continue
            seen.add((key, paper_slug))
            paper_reader, paper_official = links(item["questionPaperUrl"])
            answer_reader, answer_official = links(answer) if answer else (None, None)
            papers.append({"examKey": key, "slug": paper_slug, "examName": name, "title": title, "seoTitle": title[:60], "year": year, "stageOrPaper": stage, "language": language, "questionPaperOfficialUrl": paper_official, "questionPaperReaderUrl": paper_reader, "answerKeyOfficialUrl": answer_official, "answerKeyReaderUrl": answer_reader, "answerKeyStatus": "NONE" if not answer else "FINAL" if FINAL_KEY.search(f"{title} {answer}") else "PROVISIONAL", "isPublished": True})
    return papers
