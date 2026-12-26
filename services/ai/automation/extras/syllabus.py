"""Validates syllabus and cutoff values; a cutoff without a source is dropped."""


def validated_syllabus(value, dropped):
    if not isinstance(value, dict):
        raise ValueError("expected object")
    syllabus = value.get("officialSyllabus", [])
    cutoffs = value.get("historicalCutoffs", [])
    if not isinstance(syllabus, list) or not isinstance(cutoffs, list):
        raise ValueError("expected syllabus and cutoff lists")
    kept = [row for row in cutoffs if isinstance(row, dict) and row.get("sourceUrl")]
    dropped.extend({"step": "SYLLABUS", "url": row.get("sourceUrl") if isinstance(row, dict) else None, "reason": "cutoff missing sourceUrl"} for row in cutoffs if not isinstance(row, dict) or not row.get("sourceUrl"))
    return syllabus, kept
