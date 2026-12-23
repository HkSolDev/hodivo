"""Deterministic official answer-key merger for extracted draft papers."""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

try:
    from .schema import (
        AnswerKeyDocument,
        AnswerKeyEntry,
        DraftPaper,
        DraftQuestion,
        ExcludedQuestion,
        ExcludedReason,
        dump_clean_draft,
    )
except ImportError:
    _THIS_DIR = str(Path(__file__).resolve().parent)
    if _THIS_DIR not in sys.path:
        sys.path.insert(0, _THIS_DIR)
    from schema import (
        AnswerKeyDocument,
        AnswerKeyEntry,
        DraftPaper,
        DraftQuestion,
        ExcludedQuestion,
        ExcludedReason,
        dump_clean_draft,
    )

_STATUS_TO_REASON: dict[str, ExcludedReason] = {
    "mta": "mta",
    "dropped": "dropped",
}

PROVENANCE_RANK: dict[str, int] = {
    "derived": 0,
    "official_provisional": 1,
    "official_final": 2,
}

_RESOLVED_KEY_REVIEW_FLAGS: frozenset[str] = frozenset(
    {"missing_answer_key", "unverified_derived_answer"}
)


def _dedupe_preserve_order(items: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for item in items:
        if item not in seen:
            seen.add(item)
            result.append(item)
    return result


def _first_diagram_page(question: DraftQuestion) -> int | None:
    if question.diagrams:
        return question.diagrams[0].page
    for option in question.options:
        if option.diagrams:
            return option.diagrams[0].page
    return None


def _build_excluded(
    question: DraftQuestion,
    reason: ExcludedReason,
    notes: str,
) -> ExcludedQuestion:
    return ExcludedQuestion(
        sourceQuestionNumber=question.sourceQuestionNumber,
        reason=reason,
        questionType=question.questionType,
        prompt=question.prompt,
        notes=notes,
        page=_first_diagram_page(question),
    )


def _parse_finite_float(raw: object) -> float | None:
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
    elif isinstance(raw, str):
        trimmed = raw.strip()
        if not trimmed:
            return None
        try:
            val = float(trimmed)
        except ValueError:
            return None
    else:
        return None
    return val if math.isfinite(val) else None


def _resolve_nat_entry(
    question: DraftQuestion,
    entry: AnswerKeyEntry,
    answer_source: str,
) -> tuple[float | None, float | None, str | None]:
    """Return (natMin, natMax, error_note) for a NAT answer-key entry."""
    if question.options:
        return (
            None,
            None,
            f"Draft has {len(question.options)} option(s) conflicting with {answer_source} NAT key",
        )
    if entry.correctOptionId is not None or entry.correctOptionIds:
        return (
            None,
            None,
            f"NAT key must not specify correctOptionId or correctOptionIds in {answer_source} key",
        )
    has_min = entry.minValue is not None
    has_max = entry.maxValue is not None
    if has_min or has_max:
        if not (has_min and has_max):
            return (
                None,
                None,
                f"NAT key must provide both minValue and maxValue in {answer_source} key",
            )
        nat_min = _parse_finite_float(entry.minValue)
        nat_max = _parse_finite_float(entry.maxValue)
        if nat_min is None or nat_max is None:
            return (
                None,
                None,
                f"NAT key minValue/maxValue must be finite numbers in {answer_source} key "
                f"(got minValue={entry.minValue!r}, maxValue={entry.maxValue!r})",
            )
        if nat_min > nat_max:
            return (
                None,
                None,
                f"NAT key minValue ({nat_min}) exceeds maxValue ({nat_max}) in {answer_source} key",
            )
        return nat_min, nat_max, None

    if entry.value is not None:
        parsed = _parse_finite_float(entry.value)
        if parsed is None:
            return (
                None,
                None,
                f"NAT key value must be a finite number in {answer_source} key "
                f"(got {entry.value!r})",
            )
        return parsed, parsed, None

    return (
        None,
        None,
        f"NAT key missing minValue/maxValue and value in {answer_source} key",
    )


def _resolve_valid_entry(
    question: DraftQuestion,
    entry: AnswerKeyEntry,
    answer_source: str,
) -> tuple[str | None, list[str] | None, str | None]:
    """Return (correctOptionId, correctOptionIds, error_note)."""
    if question.questionType == "nat":
        return (
            None,
            None,
            f"Expected NAT key entry (status='nat') for NAT question in {answer_source} key, "
            f"got status='{entry.status}'",
        )
    valid_ids = {option.id for option in question.options}

    if question.questionType == "single-choice":
        if (
            entry.correctOptionId is not None
            and entry.correctOptionIds is not None
            and entry.correctOptionIds != [entry.correctOptionId]
        ):
            return (
                None,
                None,
                f"Conflicting correctOptionId='{entry.correctOptionId}' and "
                f"correctOptionIds={entry.correctOptionIds} in {answer_source} key",
            )
        if entry.correctOptionIds is not None and len(entry.correctOptionIds) != 1:
            return (
                None,
                None,
                f"Expected single option ID in {answer_source} key, got {entry.correctOptionIds}",
            )
        chosen = entry.correctOptionId
        if chosen is None and entry.correctOptionIds:
            chosen = entry.correctOptionIds[0]
        if not chosen or chosen not in valid_ids:
            return (
                None,
                None,
                f"Answer key option '{chosen}' not found in question options {sorted(valid_ids)}",
            )
        return chosen, None, None

    # multi-select
    if entry.correctOptionId is not None and entry.correctOptionIds is not None:
        return (
            None,
            None,
            f"Conflicting fields: both correctOptionId='{entry.correctOptionId}' and "
            f"correctOptionIds={entry.correctOptionIds} set for multi-select question "
            f"in {answer_source} key",
        )
    raw_ids: list[str] = []
    if entry.correctOptionIds is not None:
        raw_ids = list(entry.correctOptionIds)
    elif entry.correctOptionId is not None:
        raw_ids = [entry.correctOptionId]

    unique_ids = _dedupe_preserve_order(raw_ids)
    if not unique_ids:
        return None, None, f"Empty multi-select answer in {answer_source} key"
    missing = [opt_id for opt_id in unique_ids if opt_id not in valid_ids]
    if missing:
        return (
            None,
            None,
            f"Answer key option(s) {missing} not found in question options {sorted(valid_ids)}",
        )
    return None, unique_ids, None


def _resolve_or_entry(
    question: DraftQuestion,
    entry: AnswerKeyEntry,
    answer_source: str,
) -> tuple[list[str] | None, str | None]:
    """Return (unique_option_ids, error_note) for an OR answer-key entry."""
    if question.questionType != "single-choice":
        return (
            None,
            f"OR key is only supported for single-choice questions, got "
            f"questionType='{question.questionType}' in {answer_source} key",
        )
    if entry.correctOptionId is not None:
        return (
            None,
            f"OR key must use correctOptionIds without correctOptionId "
            f"(got correctOptionId='{entry.correctOptionId}') in {answer_source} key",
        )
    if not entry.correctOptionIds:
        return (
            None,
            f"OR key missing correctOptionIds in {answer_source} key",
        )
    unique_ids = _dedupe_preserve_order(list(entry.correctOptionIds))
    valid_ids = {option.id for option in question.options}
    missing = [opt_id for opt_id in unique_ids if opt_id not in valid_ids]
    if missing:
        return (
            None,
            f"OR key option(s) {missing} not found in question options {sorted(valid_ids)}",
        )
    if len(unique_ids) < 2:
        return (
            None,
            f"OR key requires at least 2 unique valid options, got {unique_ids} "
            f"in {answer_source} key",
        )
    return unique_ids, None


def merge_answer_key(draft: DraftPaper, key_doc: AnswerKeyDocument) -> DraftPaper:
    """Merge an official AnswerKeyDocument into a DraftPaper without mutating inputs."""
    if key_doc.sourcePaperId != draft.sourcePaper.sourcePaperId:
        raise ValueError(
            f"sourcePaperId mismatch: draft='{draft.sourcePaper.sourcePaperId}', "
            f"answerKey='{key_doc.sourcePaperId}'"
        )

    entries_by_num = {entry.sourceQuestionNumber: entry for entry in key_doc.entries}
    merged_questions: list[DraftQuestion] = []
    merged_excluded: list[ExcludedQuestion] = list(draft.excludedQuestions)
    warnings: list[str] = list(draft.warnings)

    incoming_rank = PROVENANCE_RANK[key_doc.answerSource]
    for question in draft.questions:
        entry = entries_by_num.get(question.sourceQuestionNumber)
        if entry is None:
            if question.answerSource == "derived":
                needs_review = _dedupe_preserve_order(
                    [*question.needsReview, "missing_answer_key"]
                )
                merged_questions.append(
                    question.model_copy(
                        update={
                            "needsReview": needs_review,
                        }
                    )
                )
                warnings.append(
                    f"Q{question.sourceQuestionNumber}: no matching entry in {key_doc.answerSource} answer key"
                )
            else:
                merged_questions.append(question)
                warnings.append(
                    f"Q{question.sourceQuestionNumber}: not present in partial {key_doc.answerSource} key"
                )
            continue

        existing_rank = PROVENANCE_RANK[question.answerSource]
        if incoming_rank < existing_rank:
            merged_questions.append(question)
            warnings.append(
                f"Q{question.sourceQuestionNumber}: skipped downgrade from "
                f"{question.answerSource} to {key_doc.answerSource}"
            )
            continue

        if entry.status == "nat":
            nat_min, nat_max, nat_error = _resolve_nat_entry(
                question, entry, key_doc.answerSource
            )
            if nat_error is not None or nat_min is None or nat_max is None:
                parts = [
                    f"Excluded by {key_doc.answerSource} answer key (status=nat)",
                    nat_error or "invalid NAT key entry",
                ]
                if entry.value is not None and str(entry.value):
                    parts.append(f"value={entry.value}")
                if entry.notes:
                    parts.append(entry.notes)
                merged_excluded.append(
                    _build_excluded(question, "nat", "; ".join(parts))
                )
                warnings.append(
                    f"Q{question.sourceQuestionNumber}: {nat_error or 'invalid NAT key entry'}"
                )
                continue

            filtered_review = [
                flag
                for flag in question.needsReview
                if flag not in _RESOLVED_KEY_REVIEW_FLAGS
            ]
            merged_questions.append(
                question.model_copy(
                    update={
                        "questionType": "nat",
                        "options": [],
                        "correctOptionId": None,
                        "correctOptionIds": None,
                        "answerMatchMode": "exact",
                        "natMin": nat_min,
                        "natMax": nat_max,
                        "answerSource": key_doc.answerSource,
                        "needsReview": filtered_review,
                    }
                )
            )
            continue

        if entry.status == "or":
            or_ids, or_error = _resolve_or_entry(question, entry, key_doc.answerSource)
            if or_error is not None or or_ids is None:
                parts = [
                    f"Excluded by {key_doc.answerSource} answer key (status=or)",
                    or_error or "invalid OR key entry",
                ]
                if entry.value is not None and str(entry.value):
                    parts.append(f"value={entry.value}")
                if entry.notes:
                    parts.append(entry.notes)
                merged_excluded.append(
                    _build_excluded(question, "or_key", "; ".join(parts))
                )
                continue

            filtered_review = [
                flag
                for flag in question.needsReview
                if flag not in _RESOLVED_KEY_REVIEW_FLAGS
            ]
            merged_questions.append(
                question.model_copy(
                    update={
                        "answerMatchMode": "any",
                        "correctOptionId": None,
                        "correctOptionIds": or_ids,
                        "natMin": None,
                        "natMax": None,
                        "answerSource": key_doc.answerSource,
                        "needsReview": filtered_review,
                    }
                )
            )
            continue

        if entry.status in _STATUS_TO_REASON:
            reason = _STATUS_TO_REASON[entry.status]
            parts = [f"Excluded by {key_doc.answerSource} answer key (status={entry.status})"]
            if entry.value is not None and str(entry.value):
                parts.append(f"value={entry.value}")
            if entry.notes:
                parts.append(entry.notes)
            merged_excluded.append(_build_excluded(question, reason, "; ".join(parts)))
            continue

        correct_id, correct_ids, error_note = _resolve_valid_entry(
            question, entry, key_doc.answerSource
        )
        if error_note is not None:
            extra = f"; {entry.notes}" if entry.notes else ""
            merged_excluded.append(
                _build_excluded(question, "key_mismatch", f"{error_note}{extra}")
            )
            warnings.append(f"Q{question.sourceQuestionNumber}: {error_note}")
            continue

        filtered_review = [
            flag
            for flag in question.needsReview
            if flag not in _RESOLVED_KEY_REVIEW_FLAGS
        ]
        merged_questions.append(
            question.model_copy(
                update={
                    "answerMatchMode": "exact",
                    "correctOptionId": correct_id,
                    "correctOptionIds": correct_ids,
                    "natMin": None,
                    "natMax": None,
                    "answerSource": key_doc.answerSource,
                    "needsReview": filtered_review,
                }
            )
        )

    known_numbers = {q.sourceQuestionNumber for q in draft.questions} | {
        e.sourceQuestionNumber for e in draft.excludedQuestions
    }
    for entry_num in sorted(entries_by_num):
        if entry_num not in known_numbers:
            warnings.append(
                f"Answer key entry Q{entry_num} does not match any question in draft"
            )

    original_total = len(draft.questions) + len(draft.excludedQuestions)
    final_total = len(merged_questions) + len(merged_excluded)
    if final_total != original_total:
        raise RuntimeError(
            f"Question count reconciliation failed: before={original_total}, after={final_total}"
        )

    return draft.model_copy(
        update={
            "questions": merged_questions,
            "excludedQuestions": merged_excluded,
            "warnings": warnings,
        }
    )


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Merge an official answer key JSON into a DraftPaper JSON."
    )
    parser.add_argument("--draft", required=True, type=Path, help="Input DraftPaper JSON path.")
    parser.add_argument(
        "--key", required=True, type=Path, help="Input AnswerKeyDocument JSON path."
    )
    parser.add_argument("--out", required=True, type=Path, help="Output merged JSON path.")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    draft = DraftPaper.model_validate_json(args.draft.read_text(encoding="utf-8"))
    key_doc = AnswerKeyDocument.model_validate_json(args.key.read_text(encoding="utf-8"))
    merged = merge_answer_key(draft, key_doc)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(
        json.dumps(dump_clean_draft(merged), indent=2) + "\n",
        encoding="utf-8",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
