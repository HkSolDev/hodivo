"""Pydantic v2 schema contract for offline mock-test extraction drafts."""

from __future__ import annotations

import math
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

ExcludedReason = Literal[
    "nat",
    "mta",
    "dropped",
    "missing_box",
    "multi_figure",
    "or_key",
    "key_mismatch",
    "invalid_option",
    "manual",
]

AnswerSource = Literal["derived", "official_provisional", "official_final"]
OfficialAnswerSource = Literal["official_final", "official_provisional"]
AnswerMatchMode = Literal["exact", "any"]
QuestionType = Literal["single-choice", "multi-select", "nat"]


class DiagramBox(BaseModel):
    """Normalized diagram bounding box on a 1-indexed PDF page."""

    model_config = ConfigDict(extra="forbid")

    page: int = Field(ge=1)
    box: tuple[int, int, int, int]
    alt: str | None = None
    role: Literal["figure", "table"] = "figure"
    paddingPx: int = Field(default=14, ge=0, le=120)
    autoTrim: bool = True

    @field_validator("box")
    @classmethod
    def validate_box(cls, value: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
        ymin, xmin, ymax, xmax = value
        if any(isinstance(coord, bool) for coord in value):
            raise ValueError("box coordinates must be integers, not booleans")
        if not (0 <= ymin < ymax <= 1000):
            raise ValueError(
                f"box vertical bounds must satisfy 0 <= ymin < ymax <= 1000, got ({ymin}, {ymax})"
            )
        if not (0 <= xmin < xmax <= 1000):
            raise ValueError(
                f"box horizontal bounds must satisfy 0 <= xmin < xmax <= 1000, got ({xmin}, {xmax})"
            )
        return value


class DraftOption(BaseModel):
    """Single answer option supporting text, diagram crops, or both."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1)
    text: str = ""
    diagrams: list[DiagramBox] = Field(default_factory=list)
    diagramCropPath: str | None = None
    diagramUrl: str | None = None
    diagramAlt: str | None = None

    @field_validator("id")
    @classmethod
    def validate_id(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("option id must not be blank")
        return value

    @model_validator(mode="after")
    def validate_content_present(self) -> DraftOption:
        has_text = bool(self.text.strip())
        has_diagrams = bool(self.diagrams)
        has_crop = bool(self.diagramCropPath and self.diagramCropPath.strip())
        has_url = bool(self.diagramUrl and self.diagramUrl.strip())
        if not (has_text or has_diagrams or has_crop or has_url):
            raise ValueError(
                f"option '{self.id}' must have non-empty text, diagrams, diagramCropPath, or diagramUrl"
            )
        return self


class DraftQuestion(BaseModel):
    """Extracted question entry before or after answer-key merge and cropping."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1)
    sourcePaperId: str = Field(min_length=1)
    sourceQuestionNumber: int = Field(ge=1)
    sectionId: str = Field(min_length=1)
    topicId: str | None = None
    language: str = "en"
    questionType: QuestionType = "single-choice"
    prompt: str
    diagrams: list[DiagramBox] = Field(default_factory=list)
    diagramCropPath: str | None = None
    diagramUrl: str | None = None
    diagramAlt: str | None = None
    options: list[DraftOption] = Field(default_factory=list)
    correctOptionId: str | None = None
    correctOptionIds: list[str] | None = None
    answerMatchMode: AnswerMatchMode = "exact"
    natMin: float | None = None
    natMax: float | None = None
    answerSource: AnswerSource = "derived"
    explanation: str = ""
    needsReview: list[str] = Field(default_factory=list)

    @field_validator("natMin", "natMax", mode="before")
    @classmethod
    def reject_bool_nat_bounds(cls, value: Any) -> Any:
        if isinstance(value, bool):
            raise ValueError("natMin/natMax must be finite numbers, not booleans")
        return value

    @field_validator("prompt")
    @classmethod
    def validate_prompt(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("prompt must not be blank")
        return value

    @model_validator(mode="after")
    def validate_question_type_fields(self) -> DraftQuestion:
        if self.questionType == "nat":
            if self.options:
                raise ValueError(
                    f"question {self.sourceQuestionNumber}: NAT questions must have empty options"
                )
            if self.correctOptionId is not None:
                raise ValueError(
                    f"question {self.sourceQuestionNumber}: NAT questions forbid correctOptionId"
                )
            if self.correctOptionIds:
                raise ValueError(
                    f"question {self.sourceQuestionNumber}: NAT questions forbid non-empty correctOptionIds"
                )
            if self.answerMatchMode != "exact":
                raise ValueError(
                    f"question {self.sourceQuestionNumber}: NAT questions require answerMatchMode='exact'"
                )
            if self.natMin is not None or self.natMax is not None:
                if self.natMin is None or self.natMax is None:
                    raise ValueError(
                        f"question {self.sourceQuestionNumber}: NAT requires both natMin and natMax when either is set"
                    )
                if not (math.isfinite(self.natMin) and math.isfinite(self.natMax)):
                    raise ValueError(
                        f"question {self.sourceQuestionNumber}: natMin and natMax must be finite numbers"
                    )
                if self.natMin > self.natMax:
                    raise ValueError(
                        f"question {self.sourceQuestionNumber}: natMin ({self.natMin}) must be <= natMax ({self.natMax})"
                    )
        else:
            if len(self.options) < 2:
                raise ValueError(
                    f"question {self.sourceQuestionNumber}: non-NAT questions must have at least 2 options"
                )
            if self.natMin is not None or self.natMax is not None:
                raise ValueError(
                    f"question {self.sourceQuestionNumber}: natMin and natMax are only allowed on NAT questions"
                )
        return self

    @model_validator(mode="after")
    def validate_unique_option_ids(self) -> DraftQuestion:
        seen: set[str] = set()
        for option in self.options:
            if option.id in seen:
                raise ValueError(
                    f"question {self.sourceQuestionNumber} has duplicate option id '{option.id}'"
                )
            seen.add(option.id)
        return self

    @model_validator(mode="after")
    def validate_answer_match_mode(self) -> DraftQuestion:
        if self.answerMatchMode == "any":
            if self.questionType != "single-choice":
                raise ValueError(
                    f"question {self.sourceQuestionNumber}: answerMatchMode='any' requires questionType='single-choice'"
                )
            if self.correctOptionId is not None:
                raise ValueError(
                    f"question {self.sourceQuestionNumber}: answerMatchMode='any' forbids correctOptionId"
                )
            if self.correctOptionIds is not None:
                valid_ids = {option.id for option in self.options}
                missing = [
                    opt_id for opt_id in self.correctOptionIds if opt_id not in valid_ids
                ]
                if missing:
                    raise ValueError(
                        f"question {self.sourceQuestionNumber}: answerMatchMode='any' "
                        f"correctOptionIds {missing} not in options {sorted(valid_ids)}"
                    )
                if len(set(self.correctOptionIds)) != len(self.correctOptionIds):
                    raise ValueError(
                        f"question {self.sourceQuestionNumber}: answerMatchMode='any' "
                        "correctOptionIds must not contain duplicates"
                    )
                if len(self.correctOptionIds) < 2:
                    raise ValueError(
                        f"question {self.sourceQuestionNumber}: answerMatchMode='any' "
                        "requires at least 2 unique correctOptionIds"
                    )
        return self


class ExcludedQuestion(BaseModel):
    """Question excluded from the importable set with an explicit reason."""

    model_config = ConfigDict(extra="forbid")

    sourceQuestionNumber: int = Field(ge=1)
    reason: ExcludedReason
    questionType: str | None = None
    prompt: str = ""
    notes: str = ""
    page: int | None = Field(default=None, ge=1)


class ExamMeta(BaseModel):
    """Catalogue metadata for the target exam family."""

    model_config = ConfigDict(extra="forbid")

    groupId: str = Field(min_length=1)
    groupLabel: str = Field(min_length=1)
    examKey: str = Field(min_length=1)
    examName: str = Field(min_length=1)


class SourcePaperMeta(BaseModel):
    """Stable source paper identity and sitting metadata."""

    model_config = ConfigDict(extra="forbid")

    sourcePaperId: str = Field(min_length=1)
    setSlug: str = Field(min_length=1)
    title: str = Field(min_length=1)
    seoTitle: str | None = None
    examCycleYear: int = Field(ge=1900, le=2100)
    stageId: str = Field(min_length=1)
    stageLabel: str = Field(min_length=1)
    paperTypeId: str = Field(min_length=1)
    paperTypeLabel: str = Field(min_length=1)
    sittingDate: str | None = None
    shift: str | None = None
    verificationStatus: Literal["pending", "verified"] = "pending"


class DraftPaper(BaseModel):
    """Top-level draft paper JSON contract (schema v1.0)."""

    model_config = ConfigDict(extra="forbid")

    schemaVersion: Literal["1.0"] = "1.0"
    exam: ExamMeta
    sourcePaper: SourcePaperMeta
    questions: list[DraftQuestion]
    excludedQuestions: list[ExcludedQuestion] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_unique_questions(self) -> DraftPaper:
        seen_ids: set[str] = set()
        seen_numbers: set[int] = set()
        for question in self.questions:
            if question.id in seen_ids:
                raise ValueError(f"duplicate question id '{question.id}'")
            if question.sourceQuestionNumber in seen_numbers:
                raise ValueError(
                    f"duplicate sourceQuestionNumber {question.sourceQuestionNumber}"
                )
            seen_ids.add(question.id)
            seen_numbers.add(question.sourceQuestionNumber)
        seen_excluded: set[int] = set()
        for excluded in self.excludedQuestions:
            num = excluded.sourceQuestionNumber
            if num in seen_excluded:
                raise ValueError(
                    f"duplicate excludedQuestions sourceQuestionNumber {num}"
                )
            if num in seen_numbers:
                raise ValueError(
                    f"sourceQuestionNumber {num} appears in both questions and excludedQuestions"
                )
            seen_excluded.add(num)
        return self


class AnswerKeyEntry(BaseModel):
    """Single row from an official answer key document."""

    model_config = ConfigDict(extra="forbid")

    sourceQuestionNumber: int = Field(ge=1)
    status: Literal["ok", "mta", "or", "nat", "dropped"] = "ok"
    correctOptionId: str | None = None
    correctOptionIds: list[str] | None = None
    value: str | float | None = None
    minValue: float | str | None = None
    maxValue: float | str | None = None
    notes: str = ""

    @field_validator("value", "minValue", "maxValue", mode="before")
    @classmethod
    def reject_bool_numeric_key_fields(cls, value: Any) -> Any:
        if isinstance(value, bool):
            raise ValueError("answer key numeric fields must not be booleans")
        return value


class AnswerKeyDocument(BaseModel):
    """Official answer key document (never permits derived answers)."""

    model_config = ConfigDict(extra="forbid")

    schemaVersion: Literal["1.0"] = "1.0"
    sourcePaperId: str = Field(min_length=1)
    answerSource: OfficialAnswerSource
    sourceUrl: str | None = None
    entries: list[AnswerKeyEntry]

    @model_validator(mode="after")
    def validate_unique_entry_numbers(self) -> AnswerKeyDocument:
        seen: set[int] = set()
        for entry in self.entries:
            if entry.sourceQuestionNumber in seen:
                raise ValueError(
                    f"duplicate answer key entry for sourceQuestionNumber {entry.sourceQuestionNumber}"
                )
            seen.add(entry.sourceQuestionNumber)
        return self


def dump_clean_draft(paper: DraftPaper) -> dict[str, Any]:
    """Serialize DraftPaper omitting None values, default answerMatchMode, and empty option diagram lists."""
    payload = paper.model_dump(mode="json", exclude_none=True)
    for question in payload.get("questions", []):
        if question.get("answerMatchMode") == "exact":
            question.pop("answerMatchMode", None)
        if question.get("questionType") == "nat" and not question.get("correctOptionIds"):
            question.pop("correctOptionIds", None)
        for option in question.get("options", []):
            if not option.get("diagrams"):
                option.pop("diagrams", None)
    return payload
