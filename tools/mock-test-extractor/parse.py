"""Extract structured DraftPaper JSON from rendered PDF pages via Gemini Vision."""

from __future__ import annotations

import argparse
import copy
import hashlib
import importlib.util
import io
import json
import math
import os
import re
import sys
import tempfile
from pathlib import Path, PurePosixPath
from types import ModuleType
from typing import Any, Callable

from PIL import Image

try:
    from .render import flatten_to_white_rgb
    from .schema import (
        DiagramBox,
        DraftOption,
        DraftPaper,
        DraftQuestion,
        ExamMeta,
        ExcludedQuestion,
        SourcePaperMeta,
        dump_clean_draft,
    )
except ImportError:
    _THIS_DIR = str(Path(__file__).resolve().parent)
    if _THIS_DIR not in sys.path:
        sys.path.insert(0, _THIS_DIR)
    from render import flatten_to_white_rgb
    from schema import (
        DiagramBox,
        DraftOption,
        DraftPaper,
        DraftQuestion,
        ExamMeta,
        ExcludedQuestion,
        SourcePaperMeta,
        dump_clean_draft,
    )

_GEMINI_MODULE_NAME = "_hodivo_gemini_provider"
_DEFAULT_GEMINI_PATH = (
    Path(__file__).resolve().parents[2] / "services" / "ai" / "providers" / "gemini.py"
)

_LATEX_BLOCK_MATH_RE = re.compile(r"(?<!\\)\$\$[\s\S]+?(?<!\\)\$\$")
_LATEX_INLINE_MATH_RE = re.compile(r"(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)")
_LATEX_DELIM_RE = re.compile(r"\\[\(\)\[\]]")
_LATEX_CMD_RE = re.compile(
    r"\\(?:frac|sqrt|alpha|beta|gamma|theta|pi|sigma|omega|sum|int|lim|"
    r"begin\{|end\{|mathrm|text\{|cdot|times|leq|geq|neq|infty|left|right)\b"
)

_VISUAL_REF_RE = re.compile(
    r"\b(figure|fig\.?|circuit\s+shown|shown\s+below|shown\s+in\s+the|"
    r"diagram|graph\s+shown|waveform|following\s+table)\b",
    re.IGNORECASE,
)

VISION_SYSTEM_PROMPT = """You are an expert exam-paper digitization assistant.
Extract every complete question visible on this rendered exam page into structured JSON.

Rules:
1. Question types:
   - "single-choice": standard MCQ with 2+ options. Usually answerMatchMode="exact" and one lowercase correctOptionId. If the official paper/solution explicitly allows either of two options (OR-key), set answerMatchMode="any" and correctOptionIds=["a", "c"] (with correctOptionId=null).
   - "multi-select": MSQ with 2+ options where multiple options are required; set answerMatchMode="exact", correctOptionId=null, and correctOptionIds=[...].
   - "nat": Numerical Answer Type with NO options (options=[]), correctOptionId=null, correctOptionIds=null, answerMatchMode="exact". Set natMin/natMax if you derive a numerical answer, otherwise null.
2. Answer provenance:
   - ALWAYS set "answerSource": "derived" on every question. NEVER output "official_final" or "official_provisional".
   - If you are unsure of the answer, set correctOptionId=null (or correctOptionIds=null) and add "unverified_derived_answer" to needsReview.
3. Formatting & math:
   - Emit plain text + Unicode math symbols (², ³, √, Ω, π, θ, α, β, γ, σ, ω, ≤, ≥, ≠, ×, ·, ÷, ±, ∞, ∫, ∑, →) ONLY.
   - NEVER use LaTeX delimiters or commands ($...$, $$...$$, \\(...\\), \\frac, \\sqrt, \\alpha, etc.).
4. Option IDs:
   - Use lowercase single letters/tokens ("a", "b", "c", "d").
5. Diagrams & tables:
   - If a question or option has a figure, circuit, graph, waveform, or table, include a DiagramBox in "diagrams" with 1-indexed "page" and normalized [ymin, xmin, ymax, xmax] integer coordinates in 0..1000 (0 <= ymin < ymax <= 1000, 0 <= xmin < xmax <= 1000), "role" ("figure" or "table"), and concise "alt" text.
   - Leave a small margin around labels and axis ticks so nothing is clipped.
6. Excluded questions:
   - Only place a question in "excludedQuestions" if it is explicitly marked dropped/cancelled or completely unreadable on this page.
7. Output ONLY valid JSON matching the provided responseJsonSchema."""

VISION_PAGE_RESPONSE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "questions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "sourceQuestionNumber": {"type": "integer", "minimum": 1},
                    "sectionId": {"type": "string"},
                    "topicId": {"type": ["string", "null"]},
                    "language": {"type": "string"},
                    "questionType": {
                        "type": "string",
                        "enum": ["single-choice", "multi-select", "nat"],
                    },
                    "prompt": {"type": "string"},
                    "diagrams": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "page": {"type": "integer", "minimum": 1},
                                "box": {
                                    "type": "array",
                                    "items": {"type": "integer", "minimum": 0, "maximum": 1000},
                                    "minItems": 4,
                                    "maxItems": 4,
                                },
                                "alt": {"type": ["string", "null"]},
                                "role": {"type": "string", "enum": ["figure", "table"]},
                            },
                            "required": ["page", "box"],
                        },
                    },
                    "options": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "id": {"type": "string"},
                                "text": {"type": "string"},
                                "diagrams": {
                                    "type": "array",
                                    "items": {
                                        "type": "object",
                                        "properties": {
                                            "page": {"type": "integer", "minimum": 1},
                                            "box": {
                                                "type": "array",
                                                "items": {
                                                    "type": "integer",
                                                    "minimum": 0,
                                                    "maximum": 1000,
                                                },
                                                "minItems": 4,
                                                "maxItems": 4,
                                            },
                                            "alt": {"type": ["string", "null"]},
                                            "role": {
                                                "type": "string",
                                                "enum": ["figure", "table"],
                                            },
                                        },
                                        "required": ["page", "box"],
                                    },
                                },
                            },
                            "required": ["id"],
                        },
                    },
                    "correctOptionId": {"type": ["string", "null"]},
                    "correctOptionIds": {
                        "type": ["array", "null"],
                        "items": {"type": "string"},
                    },
                    "answerMatchMode": {"type": "string", "enum": ["exact", "any"]},
                    "natMin": {"type": ["number", "null"]},
                    "natMax": {"type": ["number", "null"]},
                    "answerSource": {"type": "string", "enum": ["derived"]},
                    "explanation": {"type": "string"},
                    "needsReview": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["sourceQuestionNumber", "sectionId", "questionType", "prompt"],
            },
        },
        "excludedQuestions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "sourceQuestionNumber": {"type": "integer", "minimum": 1},
                    "reason": {
                        "type": "string",
                        "enum": [
                            "nat",
                            "mta",
                            "dropped",
                            "missing_box",
                            "multi_figure",
                            "or_key",
                            "key_mismatch",
                            "invalid_option",
                            "manual",
                        ],
                    },
                    "questionType": {"type": ["string", "null"]},
                    "prompt": {"type": "string"},
                    "notes": {"type": "string"},
                    "page": {"type": ["integer", "null"], "minimum": 1},
                },
                "required": ["sourceQuestionNumber", "reason"],
            },
        },
        "warnings": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["questions", "excludedQuestions", "warnings"],
}


VISION_EXTRACT_ONLY_SYSTEM_PROMPT = """You are a fast, faithful exam-paper transcription assistant.
TRANSCRIBE every complete question visible on this rendered exam page into structured JSON.

Rules:
1. TRANSCRIBE ONLY:
   - Do NOT solve, calculate, evaluate, infer answers, or write explanations.
2. Question types:
   - "single-choice": standard MCQ with 2+ options.
   - "multi-select": MSQ with 2+ options where multiple options can be selected.
   - "nat": Numerical Answer Type with NO options (options=[]).
3. Formatting & math:
   - Emit plain text + Unicode math symbols (², ³, √, Ω, π, θ, α, β, γ, σ, ω, ≤, ≥, ≠, ×, ·, ÷, ±, ∞, ∫, ∑, →) ONLY.
   - NEVER use LaTeX delimiters or commands ($...$, $$...$$, \\(...\\), \\frac, \\sqrt, \\alpha, etc.).
4. Option IDs:
   - Use lowercase single letters/tokens ("a", "b", "c", "d").
5. Diagrams & tables:
   - If a question or option has a figure, circuit, graph, waveform, or table, include a DiagramBox in "diagrams" with 1-indexed "page" and normalized [ymin, xmin, ymax, xmax] integer coordinates in 0..1000 (0 <= ymin < ymax <= 1000, 0 <= xmin < xmax <= 1000), "role" ("figure" or "table"), and concise "alt" text.
   - Leave a small margin around labels and axis ticks so nothing is clipped.
6. Incomplete or split questions:
   - Keep incomplete or split questions (cut off across page boundaries) OUT of "questions" and mention them in "warnings".
7. Excluded questions:
   - Only place a question in "excludedQuestions" if it is explicitly marked dropped/cancelled or completely unreadable on this page.
8. Output ONLY strict valid JSON matching the provided responseJsonSchema."""

_EXTRACT_ONLY_OMITTED_QUESTION_FIELDS = (
    "correctOptionId",
    "correctOptionIds",
    "answerMatchMode",
    "natMin",
    "natMax",
    "answerSource",
    "explanation",
)


def _build_extract_only_page_schema() -> dict[str, Any]:
    schema_copy = copy.deepcopy(VISION_PAGE_RESPONSE_SCHEMA)
    question_schema = schema_copy["properties"]["questions"]["items"]
    props = question_schema.get("properties", {})
    for field in _EXTRACT_ONLY_OMITTED_QUESTION_FIELDS:
        props.pop(field, None)
    if "required" in question_schema:
        question_schema["required"] = [
            f
            for f in question_schema["required"]
            if f not in _EXTRACT_ONLY_OMITTED_QUESTION_FIELDS
        ]
    return schema_copy


VISION_EXTRACT_ONLY_PAGE_RESPONSE_SCHEMA: dict[str, Any] = _build_extract_only_page_schema()


def load_gemini_provider_module(gemini_path: Path | None = None) -> ModuleType:
    """Load services/ai/providers/gemini.py via file location without shadowing schema.py."""
    target = (gemini_path or _DEFAULT_GEMINI_PATH).resolve()
    cached = sys.modules.get(_GEMINI_MODULE_NAME)
    if cached is not None:
        cached_file = getattr(cached, "__file__", None)
        if cached_file and Path(cached_file).resolve() == target:
            return cached
    if not target.is_file():
        raise FileNotFoundError(f"Gemini provider file not found: {target}")
    spec = importlib.util.spec_from_file_location(_GEMINI_MODULE_NAME, str(target))
    if spec is None or spec.loader is None:
        raise ImportError(f"Unable to load module spec for {target}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[_GEMINI_MODULE_NAME] = module
    try:
        spec.loader.exec_module(module)
    except Exception:
        sys.modules.pop(_GEMINI_MODULE_NAME, None)
        raise
    return module


def normalize_option_id(raw: str) -> str:
    """Normalize an option label like '(A)', 'B.', or ' c) ' to lowercase 'a', 'b', 'c'."""
    if not isinstance(raw, str):
        raise ValueError(f"Option id must be a string, got {type(raw).__name__}")
    cleaned = raw.strip()
    while len(cleaned) >= 2 and (
        (cleaned.startswith("(") and cleaned.endswith(")"))
        or (cleaned.startswith("[") and cleaned.endswith("]"))
    ):
        cleaned = cleaned[1:-1].strip()
    cleaned = cleaned.rstrip(".)]").lstrip("([")
    cleaned = cleaned.strip().lower()
    if not cleaned:
        raise ValueError(f"Option id must not be blank: {raw!r}")
    return cleaned


def detect_latex(text: str) -> list[str]:
    """Detect LaTeX math delimiters or commands in text; return deduplicated matches."""
    if not text:
        return []
    matches: list[str] = []
    for pattern in (
        _LATEX_BLOCK_MATH_RE,
        _LATEX_INLINE_MATH_RE,
        _LATEX_DELIM_RE,
        _LATEX_CMD_RE,
    ):
        for match in pattern.finditer(text):
            matches.append(match.group(0))
    return list(dict.fromkeys(matches))


def parse_page_selection(spec: str | None, total_pages: int) -> list[int]:
    """Parse a 1-indexed page selection like '1-3,5' into a sorted unique list of pages."""
    if isinstance(total_pages, bool) or total_pages < 1:
        raise ValueError(f"total_pages must be >= 1, got {total_pages!r}")
    if spec is None:
        return list(range(1, total_pages + 1))
    stripped = spec.strip()
    if not stripped:
        raise ValueError("Page selection must not be empty")

    selected: set[int] = set()
    for raw_part in stripped.split(","):
        part = raw_part.strip()
        if not part:
            raise ValueError(f"Empty token in page selection: {spec!r}")
        if "-" in part:
            bounds = part.split("-", 1)
            if len(bounds) != 2 or not bounds[0].strip().isdigit() or not bounds[1].strip().isdigit():
                raise ValueError(f"Invalid page range {part!r} in {spec!r}")
            start = int(bounds[0].strip())
            end = int(bounds[1].strip())
            if start > end:
                raise ValueError(f"Inverted page range {part!r}: start > end")
            if start < 1 or end > total_pages:
                raise ValueError(
                    f"Page range {part!r} out of bounds 1..{total_pages}"
                )
            selected.update(range(start, end + 1))
        else:
            if not part.isdigit():
                raise ValueError(f"Invalid page number {part!r} in {spec!r}")
            page = int(part)
            if page < 1 or page > total_pages:
                raise ValueError(f"Page {page} out of bounds 1..{total_pages}")
            selected.add(page)
    return sorted(selected)


def _is_clean_white_row(
    rgb: Image.Image,
    y_px: int,
    xmin_px: int,
    xmax_px: int,
    white_threshold: int,
) -> bool:
    row_bytes = rgb.crop((xmin_px, y_px, xmax_px, y_px + 1)).tobytes()
    return bool(row_bytes) and min(row_bytes) >= white_threshold


def snap_box_to_whitespace(
    page_image: Image.Image,
    box: tuple[int, int, int, int],
    *,
    search_px: int = 24,
    white_threshold: int = 245,
) -> tuple[int, int, int, int]:
    """Nudge ymin upward and ymax downward onto clean near-white horizontal rows."""
    ymin, xmin, ymax, xmax = box
    rgb = flatten_to_white_rgb(page_image)
    width, height = rgb.size
    if width <= 0 or height <= 0:
        return box

    xmin_px = max(0, min(width - 1, math.floor(xmin * width / 1000.0)))
    xmax_px = max(xmin_px + 1, min(width, math.ceil(xmax * width / 1000.0)))
    ymin_px = max(0, min(height - 1, math.floor(ymin * height / 1000.0)))
    ymax_px = max(ymin_px + 1, min(height, math.ceil(ymax * height / 1000.0)))

    new_ymin = ymin
    if not _is_clean_white_row(rgb, ymin_px, xmin_px, xmax_px, white_threshold):
        for delta in range(1, search_px + 1):
            candidate_y = ymin_px - delta
            if candidate_y < 0:
                break
            if _is_clean_white_row(rgb, candidate_y, xmin_px, xmax_px, white_threshold):
                new_ymin = max(0, min(ymin, math.floor(candidate_y * 1000.0 / height)))
                break

    new_ymax = ymax
    bottom_row = min(height - 1, ymax_px - 1)
    if ymax_px < height and not _is_clean_white_row(
        rgb, bottom_row, xmin_px, xmax_px, white_threshold
    ):
        for delta in range(0, search_px + 1):
            candidate_y = ymax_px + delta
            if candidate_y >= height:
                break
            if _is_clean_white_row(rgb, candidate_y, xmin_px, xmax_px, white_threshold):
                new_ymax = min(1000, max(ymax, math.ceil((candidate_y + 1) * 1000.0 / height)))
                break

    new_ymin = max(0, min(999, int(new_ymin)))
    new_ymax = max(new_ymin + 1, min(1000, int(new_ymax)))
    clamped_xmin = max(0, min(999, int(xmin)))
    clamped_xmax = max(clamped_xmin + 1, min(1000, int(xmax)))
    return (new_ymin, clamped_xmin, new_ymax, clamped_xmax)


def looks_like_missing_diagram(prompt: str, has_diagrams: bool) -> bool:
    """Return True if prompt references a figure/circuit/table/graph without diagram boxes."""
    if has_diagrams:
        return False
    return bool(_VISUAL_REF_RE.search(prompt or ""))


def _add_flag(flags: list[str], flag: str) -> list[str]:
    return flags if flag in flags else [*flags, flag]


def _normalize_allowed_sections(
    allowed_sections: set[str] | list[str] | None,
) -> set[str] | None:
    if allowed_sections is None:
        return None
    return {s.strip() for s in allowed_sections if isinstance(s, str) and s.strip()}


def _normalize_allowed_topics(
    allowed_topics: set[str] | list[str] | dict[str, set[str] | list[str]] | None,
) -> set[str] | dict[str, set[str]] | None:
    if allowed_topics is None:
        return None
    if isinstance(allowed_topics, dict):
        return {
            str(sec): {str(t).strip() for t in topics if str(t).strip()}
            for sec, topics in allowed_topics.items()
        }
    return {str(t).strip() for t in allowed_topics if str(t).strip()}


def _topic_is_allowed(
    topic_id: str,
    section_id: str,
    allowed_topics: set[str] | dict[str, set[str]] | None,
) -> bool:
    if allowed_topics is None:
        return True
    if isinstance(allowed_topics, dict):
        section_topics = allowed_topics.get(section_id)
        if section_topics is None:
            return False
        return topic_id in section_topics
    return topic_id in allowed_topics


def _snap_diagram_dicts(
    raw_diagrams: list[dict[str, Any]],
    *,
    default_page: int | None,
    page_images: dict[int, Image.Image] | None,
) -> list[dict[str, Any]]:
    snapped: list[dict[str, Any]] = []
    for raw in raw_diagrams:
        item = dict(raw)
        if "page" not in item and default_page is not None:
            item["page"] = default_page
        page_num = item.get("page")
        raw_box = item.get("box")
        if (
            page_images is not None
            and isinstance(page_num, int)
            and not isinstance(page_num, bool)
            and page_num in page_images
            and isinstance(raw_box, (list, tuple))
            and len(raw_box) == 4
        ):
            box_tuple = (int(raw_box[0]), int(raw_box[1]), int(raw_box[2]), int(raw_box[3]))
            item["box"] = list(snap_box_to_whitespace(page_images[page_num], box_tuple))
        snapped.append(item)
    return snapped


def encode_page_for_vision(
    image: Image.Image,
    *,
    max_edge: int = 1600,
    jpeg_quality: int = 85,
) -> tuple[bytes, str]:
    """Flatten to white RGB, downscale without upscaling, and JPEG-encode for Vision upload."""
    if isinstance(max_edge, bool) or max_edge < 1:
        raise ValueError(f"max_edge must be >= 1, got {max_edge!r}")
    if isinstance(jpeg_quality, bool) or not (1 <= jpeg_quality <= 95):
        raise ValueError(f"jpeg_quality must be in 1..95, got {jpeg_quality!r}")

    rgb = flatten_to_white_rgb(image)
    width, height = rgb.size
    longest = max(width, height)
    if longest > max_edge:
        scale = max_edge / float(longest)
        new_width = max(1, round(width * scale))
        new_height = max(1, round(height * scale))
        rgb = rgb.resize((new_width, new_height), Image.Resampling.LANCZOS)

    buf = io.BytesIO()
    rgb.save(buf, format="JPEG", quality=jpeg_quality, optimize=True)
    return buf.getvalue(), "image/jpeg"


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _sha256_text(text: str) -> str:
    return _sha256_bytes(text.encode("utf-8"))


def _compute_page_cache_key(
    *,
    image_bytes: bytes,
    model: str,
    extract_only: bool,
    temperature: float | None,
    thinking_budget: int | None,
    system_prompt: str,
    response_schema: dict[str, Any],
    user_prompt: str,
) -> str:
    key_payload = {
        "imageSha256": _sha256_bytes(image_bytes),
        "model": model,
        "extractOnly": extract_only,
        "temperature": temperature,
        "thinkingBudget": thinking_budget,
        "systemPromptSha256": _sha256_text(system_prompt),
        "schemaSha256": _sha256_text(
            json.dumps(response_schema, sort_keys=True, separators=(",", ":"))
        ),
        "userPromptSha256": _sha256_text(user_prompt),
    }
    canonical = json.dumps(key_payload, sort_keys=True, separators=(",", ":"))
    return _sha256_text(canonical)


def _normalize_question_dict(
    raw_q: dict[str, Any],
    *,
    source_paper_id: str,
    page_num: int | None,
    allowed_sections: set[str] | None,
    allowed_topics: set[str] | dict[str, set[str]] | None,
    page_images: dict[int, Image.Image] | None,
    extract_only: bool = False,
) -> tuple[dict[str, Any], list[str]]:
    q = dict(raw_q)
    warnings: list[str] = []
    q_num = q.get("sourceQuestionNumber")
    flags: list[str] = [
        str(f).strip() for f in (q.get("needsReview") or []) if isinstance(f, str) and f.strip()
    ]

    q["sourcePaperId"] = source_paper_id
    q["id"] = f"{source_paper_id}-q{q_num}"
    q["answerSource"] = "derived"

    if extract_only:
        q["correctOptionId"] = None
        q["correctOptionIds"] = None
        q["answerMatchMode"] = "exact"
        q["natMin"] = None
        q["natMax"] = None
        q["explanation"] = ""

    q_type = q.get("questionType") or "single-choice"
    q["questionType"] = q_type

    raw_diagrams = list(q.get("diagrams") or [])
    q["diagrams"] = _snap_diagram_dicts(
        raw_diagrams, default_page=page_num, page_images=page_images
    )

    normalized_options: list[dict[str, Any]] = []
    option_ids: list[str] = []
    if q_type == "nat":
        q["options"] = []
        q["correctOptionId"] = None
        q["correctOptionIds"] = None
        q["answerMatchMode"] = "exact"
    else:
        for raw_opt in q.get("options") or []:
            opt = dict(raw_opt)
            opt["id"] = normalize_option_id(str(opt.get("id", "")))
            opt["diagrams"] = _snap_diagram_dicts(
                list(opt.get("diagrams") or []),
                default_page=page_num,
                page_images=page_images,
            )
            normalized_options.append(opt)
            option_ids.append(opt["id"])
        q["options"] = normalized_options
        valid_opt_set = set(option_ids)

        if not extract_only:
            match_mode = q.get("answerMatchMode") or "exact"
            if match_mode == "any" and q_type == "single-choice":
                raw_ids = q.get("correctOptionIds") or []
                norm_ids = list(
                    dict.fromkeys(
                        normalize_option_id(str(oid))
                        for oid in raw_ids
                        if isinstance(oid, str) and oid.strip()
                    )
                )
                valid_ids = [oid for oid in norm_ids if oid in valid_opt_set]
                q["correctOptionId"] = None
                if len(valid_ids) >= 2:
                    q["answerMatchMode"] = "any"
                    q["correctOptionIds"] = valid_ids
                else:
                    q["answerMatchMode"] = "exact"
                    q["correctOptionIds"] = None
                    flags = _add_flag(flags, "invalid_or_key")
                    warnings.append(
                        f"Q{q_num}: answerMatchMode='any' had fewer than 2 valid options; "
                        "reverted to exact and flagged invalid_or_key"
                    )
            elif q_type == "multi-select":
                q["answerMatchMode"] = "exact"
                q["correctOptionId"] = None
                raw_ids = q.get("correctOptionIds") or []
                norm_ids = list(
                    dict.fromkeys(
                        normalize_option_id(str(oid))
                        for oid in raw_ids
                        if isinstance(oid, str) and oid.strip()
                    )
                )
                valid_ids = [oid for oid in norm_ids if oid in valid_opt_set]
                if valid_ids and len(valid_ids) == len(norm_ids):
                    q["correctOptionIds"] = valid_ids
                else:
                    q["correctOptionIds"] = valid_ids or None
                    flags = _add_flag(flags, "unverified_derived_answer")
            else:
                q["answerMatchMode"] = "exact"
                q["correctOptionIds"] = None
                raw_cid = q.get("correctOptionId")
                if isinstance(raw_cid, str) and raw_cid.strip():
                    norm_cid = normalize_option_id(raw_cid)
                    if norm_cid in valid_opt_set:
                        q["correctOptionId"] = norm_cid
                    else:
                        q["correctOptionId"] = None
                        flags = _add_flag(flags, "unverified_derived_answer")
                else:
                    q["correctOptionId"] = None
                    flags = _add_flag(flags, "unverified_derived_answer")

    # LaTeX check across prompt, explanation, and option texts
    latex_hits: list[str] = []
    latex_hits.extend(detect_latex(str(q.get("prompt") or "")))
    latex_hits.extend(detect_latex(str(q.get("explanation") or "")))
    for opt in q.get("options") or []:
        latex_hits.extend(detect_latex(str(opt.get("text") or "")))
    if latex_hits:
        flags = _add_flag(flags, "contains_latex")
        warnings.append(
            f"Q{q_num}: contains LaTeX syntax ({', '.join(list(dict.fromkeys(latex_hits))[:3])})"
        )

    section_id = str(q.get("sectionId") or "").strip()
    if allowed_sections is not None and section_id not in allowed_sections:
        flags = _add_flag(flags, "unknown_section")

    topic_id = q.get("topicId")
    if isinstance(topic_id, str) and topic_id.strip():
        if not _topic_is_allowed(topic_id.strip(), section_id, allowed_topics):
            flags = _add_flag(flags, "unknown_topic")

    has_diagrams = bool(q["diagrams"]) or any(
        bool(opt.get("diagrams") or opt.get("diagramCropPath") or opt.get("diagramUrl"))
        for opt in (q.get("options") or [])
    )
    if looks_like_missing_diagram(str(q.get("prompt") or ""), has_diagrams):
        flags = _add_flag(flags, "possible_missing_box")

    q["needsReview"] = flags
    return q, warnings


def normalize_and_validate_page_payload(
    page_payload: dict[str, Any],
    *,
    page_num: int,
    source_paper_id: str,
    allowed_sections: set[str] | list[str] | None = None,
    allowed_topics: set[str] | list[str] | dict[str, set[str] | list[str]] | None = None,
    page_images: dict[int, Image.Image] | None = None,
    extract_only: bool = False,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[str]]:
    """Normalize one Vision page payload into question dicts, excluded dicts, and warnings."""
    norm_sections = _normalize_allowed_sections(allowed_sections)
    norm_topics = _normalize_allowed_topics(allowed_topics)
    warnings: list[str] = [
        str(w) for w in (page_payload.get("warnings") or []) if isinstance(w, str) and w.strip()
    ]

    normalized_questions: list[dict[str, Any]] = []
    for raw_q in page_payload.get("questions") or []:
        norm_q, q_warnings = _normalize_question_dict(
            raw_q,
            source_paper_id=source_paper_id,
            page_num=page_num,
            allowed_sections=norm_sections,
            allowed_topics=norm_topics,
            page_images=page_images,
            extract_only=extract_only,
        )
        normalized_questions.append(norm_q)
        warnings.extend(q_warnings)

    normalized_excluded: list[dict[str, Any]] = []
    for raw_ex in page_payload.get("excludedQuestions") or []:
        ex = dict(raw_ex)
        if ex.get("page") is None:
            ex["page"] = page_num
        normalized_excluded.append(ex)

    return normalized_questions, normalized_excluded, warnings


def _question_richness_score(q: dict[str, Any]) -> tuple[int, int]:
    return (len(q.get("options") or []), len(str(q.get("prompt") or "").strip()))


def build_draft_paper(
    questions: list[dict[str, Any]],
    excluded_questions: list[dict[str, Any]],
    warnings: list[str],
    *,
    exam: ExamMeta | dict[str, Any],
    source_paper: SourcePaperMeta | dict[str, Any],
    allowed_sections: set[str] | list[str] | None = None,
    allowed_topics: set[str] | list[str] | dict[str, set[str] | list[str]] | None = None,
    page_images: dict[int, Image.Image] | None = None,
    pre_normalized: bool = False,
) -> DraftPaper:
    """Normalize, deduplicate, and strictly validate a DraftPaper from raw question dicts."""
    exam_meta = exam if isinstance(exam, ExamMeta) else ExamMeta.model_validate(exam)
    paper_meta = (
        source_paper
        if isinstance(source_paper, SourcePaperMeta)
        else SourcePaperMeta.model_validate(source_paper)
    )
    norm_sections = _normalize_allowed_sections(allowed_sections)
    norm_topics = _normalize_allowed_topics(allowed_topics)
    all_warnings = list(dict.fromkeys(w for w in warnings if isinstance(w, str) and w.strip()))

    by_num: dict[int, dict[str, Any]] = {}
    for raw_q in questions:
        if pre_normalized:
            norm_q = raw_q
            q_warnings: list[str] = []
        else:
            norm_q, q_warnings = _normalize_question_dict(
                raw_q,
                source_paper_id=paper_meta.sourcePaperId,
                page_num=None,
                allowed_sections=norm_sections,
                allowed_topics=norm_topics,
                page_images=page_images,
            )
        all_warnings.extend(q_warnings)
        q_num = int(norm_q["sourceQuestionNumber"])
        if q_num in by_num:
            all_warnings.append(
                f"Duplicate sourceQuestionNumber {q_num} across pages; kept richest entry"
            )
            if _question_richness_score(norm_q) > _question_richness_score(by_num[q_num]):
                by_num[q_num] = norm_q
        else:
            by_num[q_num] = norm_q

    deduped_excluded: dict[int, dict[str, Any]] = {}
    for raw_ex in excluded_questions:
        ex = dict(raw_ex)
        q_num = int(ex["sourceQuestionNumber"])
        if q_num in by_num:
            all_warnings.append(
                f"Q{q_num} appeared in both questions and excludedQuestions; "
                "dropped duplicate from excludedQuestions"
            )
            continue
        if q_num not in deduped_excluded:
            deduped_excluded[q_num] = ex

    validated_questions = [
        DraftQuestion.model_validate(by_num[num]) for num in sorted(by_num)
    ]
    validated_excluded = [
        ExcludedQuestion.model_validate(deduped_excluded[num])
        for num in sorted(deduped_excluded)
    ]

    return DraftPaper.model_validate(
        {
            "schemaVersion": "1.0",
            "exam": exam_meta.model_dump(mode="python"),
            "sourcePaper": paper_meta.model_dump(mode="python"),
            "questions": [q.model_dump(mode="python") for q in validated_questions],
            "excludedQuestions": [e.model_dump(mode="python") for e in validated_excluded],
            "warnings": all_warnings,
        }
    )


def _resolve_confined_path(base_dir: Path, raw_rel_path: str) -> Path:
    trimmed = raw_rel_path.strip()
    if not trimmed or "\x00" in trimmed:
        raise ValueError(f"Invalid relative path: {raw_rel_path!r}")
    if (
        os.path.isabs(trimmed)
        or Path(trimmed).is_absolute()
        or re.match(r"^[a-zA-Z]:", trimmed)
        or trimmed.startswith("\\\\")
    ):
        raise ValueError(f"Path must be relative to '{base_dir}': {trimmed}")
    if ".." in PurePosixPath(trimmed.replace("\\", "/")).parts:
        raise ValueError(f"Path traversal ('..') is not allowed: {trimmed}")
    resolved_base = base_dir.resolve()
    resolved_target = (resolved_base / trimmed).resolve()
    if resolved_target == resolved_base or not resolved_target.is_relative_to(resolved_base):
        raise ValueError(f"Resolved path escapes '{base_dir}': {trimmed}")
    return resolved_target


def _load_manifest(work_dir: Path) -> dict[str, Any]:
    manifest_path = _resolve_confined_path(work_dir, "manifest.json")
    if not manifest_path.is_file():
        raise FileNotFoundError(f"manifest.json not found in {work_dir}")
    data = json.loads(manifest_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("pages"), list) or not data["pages"]:
        raise ValueError(f"Invalid or empty manifest.json in {work_dir}")
    return data


def _load_meta_file(meta_path: Path) -> dict[str, Any]:
    if not meta_path.is_file():
        raise FileNotFoundError(f"Metadata file not found: {meta_path}")
    data = json.loads(meta_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"Metadata JSON must be an object: {meta_path}")
    return data


def build_page_user_prompt(
    *,
    page_num: int,
    total_pages: int,
    source_paper_id: str,
    page_text: str,
    allowed_sections: list[str] | None = None,
    allowed_topics: list[str] | dict[str, list[str]] | None = None,
) -> str:
    """Build the per-page Vision user prompt including optional taxonomy and page text."""
    lines = [
        f"Source paper ID: {source_paper_id}",
        f"Page: {page_num} of {total_pages}",
    ]
    if allowed_sections:
        lines.append(f"Allowed sectionId values: {', '.join(allowed_sections)}")
    if allowed_topics:
        lines.append(f"Allowed topicId values: {json.dumps(allowed_topics, ensure_ascii=False)}")
    lines.append(
        "Selectable page text (may be incomplete or have column-order artifacts; "
        "trust the rendered page image for layout, math symbols, and diagrams):"
    )
    lines.append(page_text.strip() or "(no selectable text)")
    return "\n".join(lines)


VisionCaller = Callable[[bytes, str, dict[str, Any], str], dict[str, Any]]


def _resolve_vision_model(model: str | None) -> str:
    if model is not None and model.strip():
        return model.strip()
    gemini_mod = load_gemini_provider_module()
    return str(gemini_mod.gemini_purpose_model("vision"))


def _load_work_dir_page_images(work_dir: Path, pages: list[int] | None = None) -> dict[int, Image.Image]:
    manifest = _load_manifest(work_dir)
    page_entries = {
        int(entry["page"]): entry
        for entry in manifest["pages"]
        if isinstance(entry, dict)
        and isinstance(entry.get("page"), int)
        and not isinstance(entry.get("page"), bool)
    }
    target_pages = pages if pages is not None else sorted(page_entries)
    images: dict[int, Image.Image] = {}
    for page_num in target_pages:
        entry = page_entries.get(page_num)
        if not entry or not isinstance(entry.get("imagePath"), str):
            continue
        img_path = _resolve_confined_path(work_dir, entry["imagePath"])
        if img_path.is_file():
            with Image.open(img_path) as loaded:
                images[page_num] = flatten_to_white_rgb(loaded)
    return images


def parse_work_dir(
    work_dir: Path,
    meta: dict[str, Any],
    *,
    model: str | None = None,
    pages_spec: str | None = None,
    max_pages: int = 20,
    dry_run: bool = False,
    extract_only: bool = False,
    timeout: int = 45,
    temperature: float = 0.0,
    thinking_budget: int = 0,
    force_ipv4: bool = False,
    max_edge: int = 1600,
    jpeg_quality: int = 85,
    use_cache: bool = True,
    skip_failed_pages: bool = False,
    vision_caller: VisionCaller | None = None,
) -> DraftPaper | dict[str, Any]:
    """Parse rendered pages from work_dir using Gemini Vision (or dry-run preflight)."""
    if isinstance(max_pages, bool) or max_pages < 1:
        raise ValueError(f"max_pages must be >= 1, got {max_pages!r}")
    if isinstance(timeout, bool) or timeout < 1:
        raise ValueError(f"timeout must be >= 1, got {timeout!r}")
    if isinstance(max_edge, bool) or max_edge < 0:
        raise ValueError(f"max_edge must be >= 0, got {max_edge!r}")
    if isinstance(jpeg_quality, bool) or not (1 <= jpeg_quality <= 95):
        raise ValueError(f"jpeg_quality must be in 1..95, got {jpeg_quality!r}")

    manifest = _load_manifest(work_dir)
    total_pages = int(manifest.get("pageCount") or len(manifest["pages"]))
    selected_pages = parse_page_selection(pages_spec, total_pages)
    if len(selected_pages) > max_pages:
        raise ValueError(
            f"Selected {len(selected_pages)} pages, exceeding --max-pages={max_pages}"
        )

    resolved_model = _resolve_vision_model(model)
    exam_meta = ExamMeta.model_validate(meta["exam"])
    paper_meta = SourcePaperMeta.model_validate(meta["sourcePaper"])
    allowed_sections = meta.get("allowedSections")
    allowed_topics = meta.get("allowedTopics")

    system_prompt = (
        VISION_EXTRACT_ONLY_SYSTEM_PROMPT if extract_only else VISION_SYSTEM_PROMPT
    )
    response_schema = (
        VISION_EXTRACT_ONLY_PAGE_RESPONSE_SCHEMA
        if extract_only
        else VISION_PAGE_RESPONSE_SCHEMA
    )

    preflight = {
        "selectedPages": selected_pages,
        "selectedPageCount": len(selected_pages),
        "model": resolved_model,
        "estimatedRequests": len(selected_pages),
    }
    print(
        f"[parse] pages={preflight['selectedPageCount']} model={resolved_model} "
        f"extract_only={extract_only} estimated_requests={preflight['estimatedRequests']}",
        file=sys.stderr,
    )

    if dry_run:
        return preflight

    caller = vision_caller
    owned_provider: Any = None
    current_mime_type = "image/png"
    if caller is None:
        gemini_mod = load_gemini_provider_module()
        provider = gemini_mod.GeminiProvider(
            model=resolved_model,
            force_ipv4=force_ipv4,
        )
        owned_provider = provider

        def _default_caller(
            image_bytes: bytes,
            prompt: str,
            schema_arg: dict[str, Any],
            sys_prompt_arg: str,
        ) -> dict[str, Any]:
            return provider.recover_pdf_page(
                image_bytes=image_bytes,
                prompt=prompt,
                response_schema=schema_arg,
                system_prompt=sys_prompt_arg,
                mime_type=current_mime_type,
                timeout=timeout,
                temperature=temperature,
                thinking_budget=thinking_budget,
            )

        caller = _default_caller

    page_entries = {int(entry["page"]): entry for entry in manifest["pages"]}
    all_questions: list[dict[str, Any]] = []
    all_excluded: list[dict[str, Any]] = []
    all_warnings: list[str] = []
    page_images: dict[int, Image.Image] = {}
    cache_hits = 0
    skipped_pages = 0

    try:
        for page_num in selected_pages:
            entry = page_entries.get(page_num)
            if not entry:
                raise FileNotFoundError(f"Page {page_num} missing from manifest.json")
            image_path = _resolve_confined_path(work_dir, str(entry["imagePath"]))
            if not image_path.is_file():
                raise FileNotFoundError(f"Rendered page image not found: {image_path}")
            with Image.open(image_path) as loaded:
                full_res_image = flatten_to_white_rgb(loaded)
            page_images[page_num] = full_res_image

            if max_edge == 0:
                upload_bytes = image_path.read_bytes()
                mime_type = "image/png"
            else:
                upload_bytes, mime_type = encode_page_for_vision(
                    full_res_image,
                    max_edge=max_edge,
                    jpeg_quality=jpeg_quality,
                )
            current_mime_type = mime_type

            page_text = ""
            if isinstance(entry.get("textPath"), str):
                text_path = _resolve_confined_path(work_dir, entry["textPath"])
                if text_path.is_file():
                    page_text = text_path.read_text(encoding="utf-8")

            user_prompt = build_page_user_prompt(
                page_num=page_num,
                total_pages=total_pages,
                source_paper_id=paper_meta.sourcePaperId,
                page_text=page_text,
                allowed_sections=allowed_sections,
                allowed_topics=allowed_topics,
            )

            result: dict[str, Any] | None = None
            cache_path: Path | None = None
            if use_cache:
                digest = _compute_page_cache_key(
                    image_bytes=upload_bytes,
                    model=resolved_model,
                    extract_only=extract_only,
                    temperature=temperature,
                    thinking_budget=thinking_budget,
                    system_prompt=system_prompt,
                    response_schema=response_schema,
                    user_prompt=user_prompt,
                )
                cache_path = _resolve_confined_path(
                    work_dir,
                    f"pages-cache/page-{page_num:03d}-{digest[:16]}.json",
                )
                if cache_path.is_file():
                    try:
                        cached = json.loads(cache_path.read_text(encoding="utf-8"))
                        if (
                            isinstance(cached, dict)
                            and cached.get("status") == "ok"
                            and cached.get("data") is not None
                        ):
                            result = cached
                            cache_hits += 1
                        else:
                            print(
                                f"[parse] ignoring invalid cache entry for page {page_num}: {cache_path.name}",
                                file=sys.stderr,
                            )
                    except (OSError, ValueError) as exc:
                        print(
                            f"[parse] failed to read cache for page {page_num} ({exc}); re-fetching",
                            file=sys.stderr,
                        )

            if result is None:
                result = caller(
                    upload_bytes,
                    user_prompt,
                    response_schema,
                    system_prompt,
                )
                if (
                    not isinstance(result, dict)
                    or result.get("status") != "ok"
                    or result.get("data") is None
                ):
                    reason = (
                        result.get("reason")
                        if isinstance(result, dict)
                        else "invalid_response"
                    )
                    finish_reason = (
                        result.get("finish_reason")
                        if isinstance(result, dict)
                        else None
                    )
                    detail = (
                        f"{reason} (finishReason={finish_reason})"
                        if finish_reason
                        else str(reason or "unknown_error")
                    )
                    if skip_failed_pages:
                        all_warnings.append(f"Skipped page {page_num}: {detail}")
                        print(
                            f"[parse] skip page={page_num} reason={detail}",
                            file=sys.stderr,
                        )
                        skipped_pages += 1
                        continue
                    raise RuntimeError(
                        f"Vision extraction failed on page {page_num}: {detail}"
                    )
                if use_cache and cache_path is not None:
                    cache_path.parent.mkdir(parents=True, exist_ok=True)
                    tmp_path: str | None = None
                    try:
                        with tempfile.NamedTemporaryFile(
                            mode="w",
                            encoding="utf-8",
                            dir=cache_path.parent,
                            delete=False,
                            suffix=".tmp",
                        ) as tmp_file:
                            tmp_path = tmp_file.name
                            json.dump(result, tmp_file, ensure_ascii=False)
                        os.replace(tmp_path, cache_path)
                        tmp_path = None
                    finally:
                        if tmp_path is not None and os.path.exists(tmp_path):
                            os.unlink(tmp_path)

            norm_q, norm_ex, p_warn = normalize_and_validate_page_payload(
                result["data"],
                page_num=page_num,
                source_paper_id=paper_meta.sourcePaperId,
                allowed_sections=allowed_sections,
                allowed_topics=allowed_topics,
                page_images=page_images,
                extract_only=extract_only,
            )
            all_questions.extend(norm_q)
            all_excluded.extend(norm_ex)
            all_warnings.extend(p_warn)
    finally:
        if owned_provider is not None and hasattr(owned_provider, "close"):
            owned_provider.close()

    print(
        f"[parse] done pages={len(selected_pages)} cache_hits={cache_hits} "
        f"skipped={skipped_pages} questions={len(all_questions)} excluded={len(all_excluded)}",
        file=sys.stderr,
    )

    return build_draft_paper(
        all_questions,
        all_excluded,
        all_warnings,
        exam=exam_meta,
        source_paper=paper_meta,
        allowed_sections=allowed_sections,
        allowed_topics=allowed_topics,
        page_images=page_images,
        pre_normalized=True,
    )


def validate_draft_file(
    draft_path: Path,
    *,
    meta: dict[str, Any] | None = None,
    work_dir: Path | None = None,
) -> DraftPaper:
    """Normalize and validate an existing draft JSON file without making API calls."""
    if not draft_path.is_file():
        raise FileNotFoundError(f"Draft JSON not found: {draft_path}")
    raw = json.loads(draft_path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError(f"Draft JSON must be an object: {draft_path}")

    exam_data = (meta or {}).get("exam") or raw.get("exam")
    paper_data = (meta or {}).get("sourcePaper") or raw.get("sourcePaper")
    if not exam_data or not paper_data:
        raise ValueError("Both 'exam' and 'sourcePaper' metadata are required")

    page_images: dict[int, Image.Image] | None = None
    if work_dir is not None and (work_dir / "manifest.json").exists():
        page_images = _load_work_dir_page_images(work_dir)

    return build_draft_paper(
        list(raw.get("questions") or []),
        list(raw.get("excludedQuestions") or []),
        list(raw.get("warnings") or []),
        exam=exam_data,
        source_paper=paper_data,
        allowed_sections=(meta or {}).get("allowedSections"),
        allowed_topics=(meta or {}).get("allowedTopics"),
        page_images=page_images,
    )


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Extract DraftPaper JSON from rendered PDF pages via Gemini Vision."
    )
    parser.add_argument("--work-dir", type=Path, default=None, help="Rendered PDF work directory.")
    parser.add_argument("--meta", type=Path, default=None, help="Paper metadata JSON path.")
    parser.add_argument("--out", type=Path, default=None, help="Output DraftPaper JSON path.")
    parser.add_argument("--model", type=str, default=None, help="Override Gemini Vision model.")
    parser.add_argument("--pages", type=str, default=None, help="Page selection (e.g. '1-3,5').")
    parser.add_argument("--max-pages", type=int, default=20, help="Max pages per run (default: 20).")
    parser.add_argument("--dry-run", action="store_true", help="Validate inputs without API calls.")
    parser.add_argument(
        "--extract-only",
        action="store_true",
        help="Transcribe questions only (omit answers/explanations from prompt and schema).",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=45,
        help="Per-page Gemini HTTP timeout in seconds (default: 45, must be >= 1).",
    )
    parser.add_argument(
        "--temperature",
        type=float,
        default=0.0,
        help="Gemini sampling temperature (default: 0.0).",
    )
    parser.add_argument(
        "--thinking-budget",
        type=int,
        default=0,
        help="Gemini thinkingBudget token limit (default: 0; -1 omits thinkingConfig).",
    )
    parser.add_argument(
        "--force-ipv4",
        action="store_true",
        help="Force IPv4 local bind (0.0.0.0) on Gemini HTTP client.",
    )
    parser.add_argument(
        "--max-edge",
        type=int,
        default=1600,
        help="Downscale longest page edge to this size as JPEG before upload (default: 1600; 0 sends original PNG).",
    )
    parser.add_argument(
        "--jpeg-quality",
        type=int,
        default=85,
        help="JPEG encoding quality when --max-edge > 0 (default: 85, range 1..95).",
    )
    parser.add_argument(
        "--no-cache",
        action="store_true",
        help="Disable per-page JSON caching under <work-dir>/pages-cache.",
    )
    parser.add_argument(
        "--skip-failed-pages",
        action="store_true",
        help="Skip pages where Vision extraction fails and record a warning instead of aborting.",
    )
    parser.add_argument(
        "--dump-prompt",
        action="store_true",
        help="Print system prompt, user prompt template, and JSON schema, then exit.",
    )
    parser.add_argument(
        "--validate-draft",
        type=Path,
        default=None,
        help="Normalize and validate an existing draft JSON without API calls.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    if args.dump_prompt:
        sample_user_prompt = build_page_user_prompt(
            page_num=1,
            total_pages=1,
            source_paper_id="<sourcePaperId>",
            page_text="<selectable page text>",
            allowed_sections=["<sectionId>"],
        )
        system_prompt = (
            VISION_EXTRACT_ONLY_SYSTEM_PROMPT
            if args.extract_only
            else VISION_SYSTEM_PROMPT
        )
        response_schema = (
            VISION_EXTRACT_ONLY_PAGE_RESPONSE_SCHEMA
            if args.extract_only
            else VISION_PAGE_RESPONSE_SCHEMA
        )
        print("=== SYSTEM PROMPT ===")
        print(system_prompt)
        print("\n=== USER PROMPT TEMPLATE ===")
        print(sample_user_prompt)
        print("\n=== RESPONSE JSON SCHEMA ===")
        print(json.dumps(response_schema, indent=2))
        return 0

    meta_data = _load_meta_file(args.meta) if args.meta is not None else None

    if args.validate_draft is not None:
        if args.out is None:
            parser.error("--out is required with --validate-draft")
        paper = validate_draft_file(
            args.validate_draft,
            meta=meta_data,
            work_dir=args.work_dir,
        )
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(dump_clean_draft(paper), indent=2) + "\n", encoding="utf-8")
        return 0

    if args.work_dir is None:
        parser.error("--work-dir is required")
    if meta_data is None:
        parser.error("--meta is required")
    if not args.dry_run and args.out is None:
        parser.error("--out is required unless --dry-run or --dump-prompt is set")

    result = parse_work_dir(
        args.work_dir,
        meta_data,
        model=args.model,
        pages_spec=args.pages,
        max_pages=args.max_pages,
        dry_run=args.dry_run,
        extract_only=args.extract_only,
        timeout=args.timeout,
        temperature=args.temperature,
        thinking_budget=args.thinking_budget,
        force_ipv4=args.force_ipv4,
        max_edge=args.max_edge,
        jpeg_quality=args.jpeg_quality,
        use_cache=not args.no_cache,
        skip_failed_pages=args.skip_failed_pages,
    )
    if args.dry_run:
        print(json.dumps(result, indent=2))
        return 0

    assert isinstance(result, DraftPaper)
    assert args.out is not None
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(dump_clean_draft(result), indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
