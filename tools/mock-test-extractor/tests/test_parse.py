"""Offline unittest suite for parse.py, strict schema extras, and Gemini provider isolation."""

from __future__ import annotations

import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest import mock

from PIL import Image, ImageDraw
from pydantic import ValidationError

EXTRACTOR_DIR = Path(__file__).resolve().parent.parent
if str(EXTRACTOR_DIR) not in sys.path:
    sys.path.insert(0, str(EXTRACTOR_DIR))

import parse  # noqa: E402
import schema  # noqa: E402

SOURCE_PAPER_ID = "gate-ee-2020-parse-test"


def _make_meta(
    *,
    allowed_sections: list[str] | None = None,
    allowed_topics: list[str] | dict[str, list[str]] | None = None,
) -> dict[str, Any]:
    meta: dict[str, Any] = {
        "exam": {
            "groupId": "gate",
            "groupLabel": "GATE",
            "examKey": "gate-ee",
            "examName": "GATE Electrical Engineering",
        },
        "sourcePaper": {
            "sourcePaperId": SOURCE_PAPER_ID,
            "setSlug": "2020-parse-test",
            "title": "GATE EE 2020 Parse Test",
            "examCycleYear": 2020,
            "stageId": "paper-1",
            "stageLabel": "Paper 1",
            "paperTypeId": "official",
            "paperTypeLabel": "Official",
            "sittingDate": None,
            "shift": None,
            "verificationStatus": "pending",
        },
    }
    if allowed_sections is not None:
        meta["allowedSections"] = allowed_sections
    if allowed_topics is not None:
        meta["allowedTopics"] = allowed_topics
    return meta


def _make_work_dir(
    root: Path,
    page_images: dict[int, Image.Image],
    *,
    page_texts: dict[int, str] | None = None,
    image_path_overrides: dict[int, str] | None = None,
) -> Path:
    pages_dir = root / "pages"
    pages_dir.mkdir(parents=True, exist_ok=True)
    pages_meta: list[dict[str, Any]] = []
    for page_num in sorted(page_images):
        img = page_images[page_num]
        rel_img = (image_path_overrides or {}).get(page_num, f"pages/page-{page_num:03d}.png")
        if page_num not in (image_path_overrides or {}):
            img.save(root / rel_img, format="PNG")
        rel_txt = f"pages/page-{page_num:03d}.txt"
        txt_content = (page_texts or {}).get(page_num, f"Sample text for page {page_num}")
        (root / rel_txt).write_text(txt_content, encoding="utf-8")
        pages_meta.append(
            {
                "page": page_num,
                "imagePath": rel_img,
                "textPath": rel_txt,
                "widthPx": img.width,
                "heightPx": img.height,
                "charCount": len(txt_content),
            }
        )
    manifest = {
        "pdfSha256": "0" * 64,
        "dpi": 200,
        "pageCount": len(pages_meta),
        "pages": pages_meta,
    }
    (root / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    return root


class _FakeResponse:
    def __init__(self, status_code: int, payload: dict[str, Any]) -> None:
        self.status_code = status_code
        self._payload = payload

    @property
    def is_success(self) -> bool:
        return 200 <= self.status_code < 300

    def json(self) -> dict[str, Any]:
        return self._payload


class _FakeTransport:
    def __init__(self, responses: list[_FakeResponse]) -> None:
        self._responses = list(responses)
        self.calls: list[dict[str, Any]] = []

    def post(self, url: str, **kwargs: Any) -> _FakeResponse:
        self.calls.append({"url": url, "headers": dict(kwargs.get("headers") or {})})
        return self._responses.pop(0)


class SchemaExtraForbidTests(unittest.TestCase):
    def test_rejects_extra_keys_on_all_contract_models(self) -> None:
        meta = _make_meta()

        with self.assertRaises(ValidationError):
            schema.DiagramBox.model_validate({"page": 1, "box": [10, 10, 100, 100], "extraKey": 1})

        with self.assertRaises(ValidationError):
            schema.DraftOption.model_validate({"id": "a", "text": "10", "extraKey": True})

        with self.assertRaises(ValidationError):
            schema.DraftQuestion.model_validate(
                {
                    "id": f"{SOURCE_PAPER_ID}-q1",
                    "sourcePaperId": SOURCE_PAPER_ID,
                    "sourceQuestionNumber": 1,
                    "sectionId": "ee",
                    "prompt": "Q1",
                    "options": [{"id": "a", "text": "1"}, {"id": "b", "text": "2"}],
                    "extraKey": "nope",
                }
            )

        with self.assertRaises(ValidationError):
            schema.DraftPaper.model_validate(
                {
                    "schemaVersion": "1.0",
                    "exam": meta["exam"],
                    "sourcePaper": meta["sourcePaper"],
                    "questions": [],
                    "unexpected": "value",
                }
            )

        with self.assertRaises(ValidationError):
            schema.AnswerKeyDocument.model_validate(
                {
                    "schemaVersion": "1.0",
                    "sourcePaperId": SOURCE_PAPER_ID,
                    "answerSource": "official_final",
                    "entries": [],
                    "extraKey": "nope",
                }
            )


class GeminiProviderIsolationTests(unittest.TestCase):
    def test_load_gemini_provider_does_not_shadow_extractor_schema(self) -> None:
        original_schema_mod = sys.modules["schema"]
        gemini_mod = parse.load_gemini_provider_module()

        self.assertIs(sys.modules["schema"], original_schema_mod)
        self.assertTrue(hasattr(sys.modules["schema"], "DraftPaper"))
        self.assertIs(sys.modules["schema"].DraftPaper, schema.DraftPaper)
        self.assertTrue(hasattr(gemini_mod, "GeminiProvider"))
        self.assertTrue(hasattr(gemini_mod, "gemini_purpose_model"))

    def test_purpose_model_and_429_rotation_without_key_leak(self) -> None:
        gemini_mod = parse.load_gemini_provider_module()

        # Ignores LLM_MODEL and defaults to gemini-3.8-flash for vision
        default_model = gemini_mod.gemini_purpose_model(
            "vision", env={"LLM_MODEL": "deepseek-chat"}
        )
        self.assertEqual(default_model, "gemini-3.8-flash")

        # Honors GEMINI_VISION_MODEL over LLM_MODEL
        override_model = gemini_mod.gemini_purpose_model(
            "vision",
            env={"LLM_MODEL": "deepseek-chat", "GEMINI_VISION_MODEL": "gemini-3.8-pro"},
        )
        self.assertEqual(override_model, "gemini-3.8-pro")

        secret_1 = "SECRET-KEY-ONE-12345"
        secret_2 = "SECRET-KEY-TWO-67890"
        transport = _FakeTransport(
            [
                _FakeResponse(
                    429,
                    {"error": {"status": "RESOURCE_EXHAUSTED", "message": "quota"}},
                ),
                _FakeResponse(
                    200,
                    {
                        "candidates": [
                            {
                                "finishReason": "STOP",
                                "content": {
                                    "parts": [
                                        {
                                            "text": json.dumps(
                                                {
                                                    "questions": [],
                                                    "excludedQuestions": [],
                                                    "warnings": [],
                                                }
                                            )
                                        }
                                    ]
                                },
                            }
                        ]
                    },
                ),
            ]
        )
        provider = gemini_mod.GeminiProvider(
            keys=[secret_1, secret_2],
            model=default_model,
            client=transport,
        )
        result = provider.request_json(
            system_prompt="Return JSON.",
            parts=[{"text": "hi"}],
            response_schema={"type": "object"},
        )
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["attempt_count"], 2)
        self.assertEqual(result["used_key_index"], 2)
        self.assertEqual(len(transport.calls), 2)
        self.assertEqual(transport.calls[0]["headers"]["x-goog-api-key"], secret_1)
        self.assertEqual(transport.calls[1]["headers"]["x-goog-api-key"], secret_2)
        self.assertIn("gemini-3.8-flash:generateContent", transport.calls[0]["url"])

        serialized = json.dumps(result)
        self.assertNotIn(secret_1, serialized)
        self.assertNotIn(secret_2, serialized)


class ParseHelpersTests(unittest.TestCase):
    def test_normalize_option_id(self) -> None:
        self.assertEqual(parse.normalize_option_id("(A)"), "a")
        self.assertEqual(parse.normalize_option_id("B."), "b")
        self.assertEqual(parse.normalize_option_id(" c) "), "c")
        self.assertEqual(parse.normalize_option_id("[D]"), "d")
        self.assertEqual(parse.normalize_option_id("a"), "a")
        for bad in ("", "  ", "()"):
            with self.assertRaises(ValueError):
                parse.normalize_option_id(bad)

    def test_detect_latex(self) -> None:
        for expr in (
            "Solve $$x^2$$ now",
            r"Value is $\frac{1}{2}$",
            r"Compute \sqrt{x}",
            r"Simplify \(a+b\)",
            r"Angle \alpha is acute",
            r"Matrix \begin{matrix}1&0\end{matrix}",
        ):
            self.assertTrue(parse.detect_latex(expr), f"Expected LaTeX hit for: {expr}")

        for clean in (
            "Plain algebra question with no markup.",
            "Unicode math: x² + √2 ≤ 5 Ω",
            "The fee is Rs. 50 for applicants.",
            "Win a $50 prize today.",
        ):
            self.assertEqual(parse.detect_latex(clean), [], f"Unexpected hit for: {clean}")

    def test_parse_page_selection(self) -> None:
        self.assertEqual(parse.parse_page_selection(None, 5), [1, 2, 3, 4, 5])
        self.assertEqual(parse.parse_page_selection("1-3,5,3", 6), [1, 2, 3, 5])
        for bad in ("0", "7", "1-7", "4-2", "", "   ", "abc"):
            with self.assertRaises(ValueError):
                parse.parse_page_selection(bad, 6)

    def test_snap_box_to_whitespace(self) -> None:
        # 200x200 image, box (250, 100, 750, 900) => px y in [50, 150), x in [20, 180)
        img = Image.new("RGB", (200, 200), (255, 255, 255))
        draw = ImageDraw.Draw(img)
        # Draw dark bands overlapping top border (y=46..54) and bottom border (y=146..154)
        draw.rectangle((20, 46, 180, 54), fill=(20, 20, 20))
        draw.rectangle((20, 146, 180, 154), fill=(20, 20, 20))

        snapped = parse.snap_box_to_whitespace(img, (250, 100, 750, 900), search_px=24)
        self.assertLess(snapped[0], 250)
        self.assertGreater(snapped[2], 750)
        self.assertTrue(0 <= snapped[0] < snapped[2] <= 1000)
        self.assertEqual((snapped[1], snapped[3]), (100, 900))

        # Already clean white border stays unchanged
        clean = Image.new("RGB", (200, 200), (255, 255, 255))
        self.assertEqual(
            parse.snap_box_to_whitespace(clean, (250, 100, 750, 900), search_px=24),
            (250, 100, 750, 900),
        )

        # Solid dark image with no white row inside search_px stays unchanged
        dark = Image.new("RGB", (200, 200), (30, 30, 30))
        self.assertEqual(
            parse.snap_box_to_whitespace(dark, (250, 100, 750, 900), search_px=24),
            (250, 100, 750, 900),
        )

    def test_looks_like_missing_diagram(self) -> None:
        self.assertTrue(
            parse.looks_like_missing_diagram(
                "Find the current in the circuit shown below.", has_diagrams=False
            )
        )
        self.assertFalse(
            parse.looks_like_missing_diagram(
                "Find the current in the circuit shown below.", has_diagrams=True
            )
        )
        self.assertFalse(
            parse.looks_like_missing_diagram("If 2x + 3 = 7, find x.", has_diagrams=False)
        )

    def test_encode_page_for_vision(self) -> None:
        # Landscape image larger than max_edge is downscaled preserving aspect ratio
        large = Image.new("RGB", (2000, 1000), (255, 255, 255))
        data, mime = parse.encode_page_for_vision(large, max_edge=1000, jpeg_quality=80)
        self.assertEqual(mime, "image/jpeg")
        self.assertTrue(data.startswith(b"\xff\xd8\xff"))
        with Image.open(io.BytesIO(data)) as decoded:
            self.assertEqual(decoded.size, (1000, 500))

        # Smaller image is never upscaled
        small = Image.new("RGB", (300, 200), (255, 255, 255))
        small_data, small_mime = parse.encode_page_for_vision(small, max_edge=1600, jpeg_quality=85)
        self.assertEqual(small_mime, "image/jpeg")
        with Image.open(io.BytesIO(small_data)) as decoded:
            self.assertEqual(decoded.size, (300, 200))

        for bad_edge in (0, -5, True):
            with self.assertRaises(ValueError):
                parse.encode_page_for_vision(small, max_edge=bad_edge)
        for bad_q in (0, 96, False):
            with self.assertRaises(ValueError):
                parse.encode_page_for_vision(small, jpeg_quality=bad_q)


class NormalizationAndDraftTests(unittest.TestCase):
    def test_normalize_page_payload_rules(self) -> None:
        payload = {
            "questions": [
                {
                    "sourceQuestionNumber": 1,
                    "sectionId": "ee-core",
                    "topicId": "circuits",
                    "questionType": "single-choice",
                    "prompt": "Standard MCQ with forced answerSource.",
                    "options": [{"id": "(A)", "text": "1"}, {"id": "B.", "text": "2"}],
                    "correctOptionId": "B",
                    "answerSource": "official_final",
                },
                {
                    "sourceQuestionNumber": 2,
                    "sectionId": "unknown-sec",
                    "topicId": "unknown-top",
                    "questionType": "single-choice",
                    "prompt": "Valid OR-MCQ",
                    "options": [
                        {"id": "A", "text": "1"},
                        {"id": "B", "text": "2"},
                        {"id": "D", "text": "4"},
                    ],
                    "answerMatchMode": "any",
                    "correctOptionId": "A",
                    "correctOptionIds": ["A", "D"],
                    "answerSource": "official_provisional",
                },
                {
                    "sourceQuestionNumber": 3,
                    "sectionId": "ee-core",
                    "topicId": "circuits",
                    "questionType": "single-choice",
                    "prompt": "Invalid OR-MCQ",
                    "options": [{"id": "a", "text": "1"}, {"id": "b", "text": "2"}],
                    "answerMatchMode": "any",
                    "correctOptionIds": ["A"],
                },
                {
                    "sourceQuestionNumber": 4,
                    "sectionId": "ee-core",
                    "topicId": "signals",
                    "questionType": "nat",
                    "prompt": "Find the current in the circuit shown below.",
                    "options": [{"id": "a", "text": "should be dropped"}],
                    "correctOptionId": "a",
                    "correctOptionIds": ["a"],
                    "answerMatchMode": "any",
                    "natMin": 2.5,
                    "natMax": 3.5,
                },
                {
                    "sourceQuestionNumber": 5,
                    "sectionId": "ee-core",
                    "topicId": "circuits",
                    "questionType": "multi-select",
                    "prompt": r"Compute \frac{1}{2} V",
                    "options": [
                        {"id": "A", "text": "x = $a$"},
                        {"id": "B", "text": "plain"},
                    ],
                    "correctOptionIds": ["A", "B"],
                    "explanation": r"Use \alpha constant",
                },
            ],
            "excludedQuestions": [{"sourceQuestionNumber": 9, "reason": "dropped"}],
            "warnings": ["Vision note"],
        }

        qs, excluded, warnings = parse.normalize_and_validate_page_payload(
            payload,
            page_num=2,
            source_paper_id=SOURCE_PAPER_ID,
            allowed_sections=["ee-core"],
            allowed_topics={"ee-core": ["circuits", "signals"]},
        )
        by_num = {q["sourceQuestionNumber"]: q for q in qs}

        self.assertEqual(by_num[1]["answerSource"], "derived")
        self.assertEqual([o["id"] for o in by_num[1]["options"]], ["a", "b"])
        self.assertEqual(by_num[1]["correctOptionId"], "b")

        self.assertEqual(by_num[2]["answerSource"], "derived")
        self.assertEqual(by_num[2]["answerMatchMode"], "any")
        self.assertIsNone(by_num[2]["correctOptionId"])
        self.assertEqual(by_num[2]["correctOptionIds"], ["a", "d"])
        self.assertIn("unknown_section", by_num[2]["needsReview"])
        self.assertIn("unknown_topic", by_num[2]["needsReview"])

        self.assertEqual(by_num[3]["answerMatchMode"], "exact")
        self.assertIsNone(by_num[3]["correctOptionIds"])
        self.assertIn("invalid_or_key", by_num[3]["needsReview"])
        self.assertTrue(any("Q3" in w and "invalid_or_key" in w for w in warnings))

        self.assertEqual(by_num[4]["options"], [])
        self.assertIsNone(by_num[4]["correctOptionId"])
        self.assertIsNone(by_num[4]["correctOptionIds"])
        self.assertEqual(by_num[4]["answerMatchMode"], "exact")
        self.assertEqual((by_num[4]["natMin"], by_num[4]["natMax"]), (2.5, 3.5))
        self.assertIn("possible_missing_box", by_num[4]["needsReview"])

        self.assertEqual(by_num[5]["correctOptionIds"], ["a", "b"])
        self.assertIn("contains_latex", by_num[5]["needsReview"])
        self.assertTrue(any("Q5" in w and "LaTeX" in w for w in warnings))

        self.assertEqual(excluded[0]["page"], 2)

        # Flat list allowed_topics also flags unknown topics
        qs_flat, _, _ = parse.normalize_and_validate_page_payload(
            {
                "questions": [
                    {
                        "sourceQuestionNumber": 6,
                        "sectionId": "ee-core",
                        "topicId": "power",
                        "questionType": "single-choice",
                        "prompt": "Flat topic check",
                        "options": [{"id": "a", "text": "1"}, {"id": "b", "text": "2"}],
                        "correctOptionId": "a",
                    }
                ],
                "excludedQuestions": [],
                "warnings": [],
            },
            page_num=1,
            source_paper_id=SOURCE_PAPER_ID,
            allowed_topics=["circuits", "signals"],
        )
        self.assertIn("unknown_topic", qs_flat[0]["needsReview"])

    def test_extract_only_schema_and_normalization(self) -> None:
        full_props = parse.VISION_PAGE_RESPONSE_SCHEMA["properties"]["questions"]["items"]["properties"]
        slim_props = parse.VISION_EXTRACT_ONLY_PAGE_RESPONSE_SCHEMA["properties"]["questions"]["items"]["properties"]
        omitted = (
            "correctOptionId",
            "correctOptionIds",
            "answerMatchMode",
            "natMin",
            "natMax",
            "answerSource",
            "explanation",
        )
        for field in omitted:
            self.assertIn(field, full_props)
            self.assertNotIn(field, slim_props)
        self.assertIn("diagrams", slim_props)
        self.assertIn("options", slim_props)

        payload = {
            "questions": [
                {
                    "sourceQuestionNumber": 1,
                    "sectionId": "ee-core",
                    "questionType": "single-choice",
                    "prompt": "Find value.",
                    "options": [{"id": "(A)", "text": "1"}, {"id": "B.", "text": "2"}],
                    # Even if a model emits extra answer/explanation fields, extract_only clears them
                    "correctOptionId": "a",
                    "explanation": "should be cleared",
                    "answerSource": "official_final",
                },
                {
                    "sourceQuestionNumber": 2,
                    "sectionId": "ee-core",
                    "questionType": "multi-select",
                    "prompt": "Select all.",
                    "options": [{"id": "a", "text": "x"}, {"id": "b", "text": "y"}],
                },
                {
                    "sourceQuestionNumber": 3,
                    "sectionId": "unknown-sec",
                    "questionType": "nat",
                    "prompt": r"Find current in the circuit shown below: \frac{1}{2}",
                    "natMin": 1.0,
                    "natMax": 2.0,
                },
            ],
            "excludedQuestions": [],
            "warnings": [],
        }

        qs, _, warnings = parse.normalize_and_validate_page_payload(
            payload,
            page_num=1,
            source_paper_id=SOURCE_PAPER_ID,
            allowed_sections=["ee-core"],
            extract_only=True,
        )
        by_num = {q["sourceQuestionNumber"]: q for q in qs}
        for q in qs:
            self.assertEqual(q["answerSource"], "derived")
            self.assertIsNone(q["correctOptionId"])
            self.assertIsNone(q["correctOptionIds"])
            self.assertEqual(q["answerMatchMode"], "exact")
            self.assertIsNone(q["natMin"])
            self.assertIsNone(q["natMax"])
            self.assertEqual(q["explanation"], "")
            self.assertNotIn("unverified_derived_answer", q["needsReview"])
            self.assertNotIn("invalid_or_key", q["needsReview"])

        self.assertEqual([o["id"] for o in by_num[1]["options"]], ["a", "b"])
        self.assertIn("unknown_section", by_num[3]["needsReview"])
        self.assertIn("contains_latex", by_num[3]["needsReview"])
        self.assertIn("possible_missing_box", by_num[3]["needsReview"])
        self.assertTrue(any("Q3" in w and "LaTeX" in w for w in warnings))

    def test_build_draft_paper_dedups_and_resolves_excluded_overlap(self) -> None:
        meta = _make_meta()
        paper = parse.build_draft_paper(
            questions=[
                {
                    "sourceQuestionNumber": 1,
                    "sectionId": "ee-core",
                    "questionType": "single-choice",
                    "prompt": "Short",
                    "options": [{"id": "a", "text": "1"}, {"id": "b", "text": "2"}],
                },
                {
                    "sourceQuestionNumber": 1,
                    "sectionId": "ee-core",
                    "questionType": "single-choice",
                    "prompt": "Richer prompt across page break",
                    "options": [
                        {"id": "a", "text": "1"},
                        {"id": "b", "text": "2"},
                        {"id": "c", "text": "3"},
                    ],
                    "correctOptionId": "c",
                },
            ],
            excluded_questions=[
                {"sourceQuestionNumber": 1, "reason": "dropped", "page": 1},
                {"sourceQuestionNumber": 2, "reason": "mta", "page": 2},
            ],
            warnings=[],
            exam=meta["exam"],
            source_paper=meta["sourcePaper"],
        )
        self.assertEqual(len(paper.questions), 1)
        self.assertEqual(paper.questions[0].prompt, "Richer prompt across page break")
        self.assertEqual([e.sourceQuestionNumber for e in paper.excludedQuestions], [2])
        self.assertTrue(any("Duplicate sourceQuestionNumber 1" in w for w in paper.warnings))
        self.assertTrue(any("both questions and excludedQuestions" in w for w in paper.warnings))


class ParseWorkDirAndCliTests(unittest.TestCase):
    def _make_two_page_images(self) -> dict[int, Image.Image]:
        img1 = Image.new("RGB", (200, 200), (255, 255, 255))
        draw1 = ImageDraw.Draw(img1)
        draw1.rectangle((20, 46, 180, 54), fill=(10, 10, 10))
        draw1.rectangle((20, 146, 180, 154), fill=(10, 10, 10))
        img2 = Image.new("RGB", (200, 200), (255, 255, 255))
        return {1: img1, 2: img2}

    def test_happy_path_two_pages_snaps_diagram_box(self) -> None:
        meta = _make_meta(allowed_sections=["ee-core"])
        responses = [
            {
                "status": "ok",
                "data": {
                    "questions": [
                        {
                            "sourceQuestionNumber": 1,
                            "sectionId": "ee-core",
                            "questionType": "single-choice",
                            "prompt": "Find the voltage in the circuit shown below.",
                            "diagrams": [{"page": 1, "box": [250, 100, 750, 900], "alt": "Circuit"}],
                            "options": [{"id": "A", "text": "5 V"}, {"id": "B", "text": "10 V"}],
                            "correctOptionId": "B",
                            "answerSource": "official_final",
                        }
                    ],
                    "excludedQuestions": [],
                    "warnings": [],
                },
            },
            {
                "status": "ok",
                "data": {
                    "questions": [
                        {
                            "sourceQuestionNumber": 2,
                            "sectionId": "ee-core",
                            "questionType": "single-choice",
                            "prompt": "OR question",
                            "options": [
                                {"id": "A", "text": "1"},
                                {"id": "B", "text": "2"},
                                {"id": "D", "text": "4"},
                            ],
                            "answerMatchMode": "any",
                            "correctOptionIds": ["A", "D"],
                        },
                        {
                            "sourceQuestionNumber": 3,
                            "sectionId": "ee-core",
                            "questionType": "nat",
                            "prompt": "Compute current in A.",
                            "options": [],
                            "natMin": 4.0,
                            "natMax": 4.2,
                        },
                    ],
                    "excludedQuestions": [],
                    "warnings": [],
                },
            },
        ]
        call_idx = 0

        def fake_caller(
            image_bytes: bytes,
            prompt: str,
            response_schema: dict[str, Any],
            system_prompt: str,
        ) -> dict[str, Any]:
            nonlocal call_idx
            self.assertTrue(image_bytes)
            self.assertIn(SOURCE_PAPER_ID, prompt)
            self.assertIn("questions", response_schema["properties"])
            self.assertIn("derived", system_prompt)
            resp = responses[call_idx]
            call_idx += 1
            return resp

        with tempfile.TemporaryDirectory() as tmp:
            work_dir = _make_work_dir(Path(tmp), self._make_two_page_images())
            paper = parse.parse_work_dir(
                work_dir,
                meta,
                model="gemini-3.8-flash",
                vision_caller=fake_caller,
            )

        assert isinstance(paper, schema.DraftPaper)
        self.assertEqual(call_idx, 2)
        q_by_num = {q.sourceQuestionNumber: q for q in paper.questions}
        self.assertEqual(set(q_by_num), {1, 2, 3})
        self.assertEqual(q_by_num[1].answerSource, "derived")
        box = q_by_num[1].diagrams[0].box
        self.assertLess(box[0], 250)
        self.assertGreater(box[2], 750)
        self.assertEqual(q_by_num[2].answerMatchMode, "any")
        self.assertEqual(q_by_num[2].correctOptionIds, ["a", "d"])
        self.assertEqual(q_by_num[3].questionType, "nat")
        self.assertEqual((q_by_num[3].natMin, q_by_num[3].natMax), (4.0, 4.2))

    def test_enforces_max_pages_guard(self) -> None:
        meta = _make_meta()
        with tempfile.TemporaryDirectory() as tmp:
            work_dir = _make_work_dir(Path(tmp), self._make_two_page_images())
            with self.assertRaisesRegex(ValueError, "max-pages"):
                parse.parse_work_dir(
                    work_dir,
                    meta,
                    max_pages=1,
                    vision_caller=lambda *_: {"status": "ok", "data": {}},
                )

    def test_failed_page_raises_without_secret_key(self) -> None:
        meta = _make_meta()
        secret = "ULTRA-SECRET-GEMINI-KEY-999"
        with tempfile.TemporaryDirectory() as tmp:
            work_dir = _make_work_dir(Path(tmp), {1: Image.new("RGB", (64, 64), (255, 255, 255))})
            stderr = io.StringIO()
            with mock.patch.dict(os.environ, {"GEMINI_API_KEYS": secret}, clear=False):
                with contextlib.redirect_stderr(stderr):
                    with self.assertRaises(RuntimeError) as ctx:
                        parse.parse_work_dir(
                            work_dir,
                            meta,
                            vision_caller=lambda *_: {
                                "status": "unresolved",
                                "reason": "gemini_quota_exhausted",
                                "data": None,
                            },
                        )
            self.assertIn("gemini_quota_exhausted", str(ctx.exception))
            self.assertNotIn(secret, str(ctx.exception))
            self.assertNotIn(secret, stderr.getvalue())

    def test_dry_run_preflight_makes_zero_calls_and_never_logs_keys(self) -> None:
        meta = _make_meta()
        called = False

        def fail_if_called(*_args: Any) -> dict[str, Any]:
            nonlocal called
            called = True
            raise AssertionError("vision_caller must not be invoked during dry_run")

        with tempfile.TemporaryDirectory() as tmp:
            work_dir = _make_work_dir(Path(tmp), self._make_two_page_images())
            stderr = io.StringIO()
            clean_env = {
                k: v
                for k, v in os.environ.items()
                if not k.startswith("GEMINI_API_KEY") and k != "LLM_MODEL"
            }
            with mock.patch.dict(os.environ, clean_env, clear=True):
                with contextlib.redirect_stderr(stderr):
                    summary = parse.parse_work_dir(
                        work_dir,
                        meta,
                        dry_run=True,
                        vision_caller=fail_if_called,
                    )
            self.assertFalse(called)
            self.assertEqual(summary["selectedPageCount"], 2)
            self.assertEqual(summary["model"], "gemini-3.8-flash")
            self.assertEqual(summary["estimatedRequests"], 2)

            # Verify gemini_api_keys + stderr never expose env key values
            secret = "DRY-RUN-SECRET-KEY-XYZ"
            stderr_secret = io.StringIO()
            with mock.patch.dict(os.environ, {"GEMINI_API_KEY": secret}, clear=False):
                gemini_mod = parse.load_gemini_provider_module()
                keys = gemini_mod.gemini_api_keys()
                self.assertEqual(keys, [secret])
                with contextlib.redirect_stderr(stderr_secret):
                    parse.parse_work_dir(work_dir, meta, dry_run=True)
            self.assertNotIn(secret, stderr_secret.getvalue())

    def test_dump_prompt_cli(self) -> None:
        stdout = io.StringIO()
        with contextlib.redirect_stdout(stdout):
            code = parse.main(["--dump-prompt"])
        self.assertEqual(code, 0)
        output = stdout.getvalue()
        self.assertIn("SYSTEM PROMPT", output)
        self.assertIn("USER PROMPT TEMPLATE", output)
        self.assertIn("RESPONSE JSON SCHEMA", output)
        self.assertIn("answerSource", output)

        # Extract-only dump omits answer/explanation fields from schema
        stdout_fast = io.StringIO()
        with contextlib.redirect_stdout(stdout_fast):
            code_fast = parse.main(["--dump-prompt", "--extract-only"])
        self.assertEqual(code_fast, 0)
        output_fast = stdout_fast.getvalue()
        self.assertIn("TRANSCRIBE ONLY", output_fast)
        self.assertNotIn('"correctOptionId"', output_fast)
        self.assertNotIn('"answerSource"', output_fast)
        self.assertNotIn('"explanation"', output_fast)

    def test_validate_draft_cli_normalizes_and_cleans_output(self) -> None:
        meta = _make_meta()
        raw_draft = {
            "schemaVersion": "1.0",
            "exam": meta["exam"],
            "sourcePaper": meta["sourcePaper"],
            "questions": [
                {
                    "id": "ignored",
                    "sourcePaperId": SOURCE_PAPER_ID,
                    "sourceQuestionNumber": 1,
                    "sectionId": "ee-core",
                    "questionType": "single-choice",
                    "prompt": r"Find $\frac{1}{2}$",
                    "options": [{"id": "(A)", "text": "0.5"}, {"id": "B.", "text": "1.0"}],
                    "correctOptionId": "A",
                    "answerSource": "official_final",
                }
            ],
            "excludedQuestions": [],
            "warnings": [],
        }
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            draft_path = tmp_path / "raw-draft.json"
            out_path = tmp_path / "clean-draft.json"
            draft_path.write_text(json.dumps(raw_draft), encoding="utf-8")
            code = parse.main(["--validate-draft", str(draft_path), "--out", str(out_path)])
            self.assertEqual(code, 0)
            cleaned = json.loads(out_path.read_text(encoding="utf-8"))
            q = cleaned["questions"][0]
            self.assertEqual(q["answerSource"], "derived")
            self.assertEqual([o["id"] for o in q["options"]], ["a", "b"])
            self.assertEqual(q["correctOptionId"], "a")
            self.assertIn("contains_latex", q["needsReview"])
            self.assertNotIn("answerMatchMode", q)
            for opt in q["options"]:
                self.assertNotIn("diagrams", opt)

    def test_rejects_path_traversal_in_manifest(self) -> None:
        meta = _make_meta()
        with tempfile.TemporaryDirectory() as tmp:
            work_dir = _make_work_dir(
                Path(tmp),
                {1: Image.new("RGB", (64, 64), (255, 255, 255))},
                image_path_overrides={1: "../escape.png"},
            )
            with self.assertRaisesRegex(ValueError, "traversal"):
                parse.parse_work_dir(
                    work_dir,
                    meta,
                    vision_caller=lambda *_: {"status": "ok", "data": {}},
                )

    def test_page_cache_hit_miss_corruption_and_no_cache(self) -> None:
        meta = _make_meta(allowed_sections=["ee-core"])
        calls = 0

        def fake_caller(
            _image_bytes: bytes,
            _prompt: str,
            _schema: dict[str, Any],
            _system_prompt: str,
        ) -> dict[str, Any]:
            nonlocal calls
            calls += 1
            return {
                "status": "ok",
                "data": {
                    "questions": [
                        {
                            "sourceQuestionNumber": 1,
                            "sectionId": "ee-core",
                            "questionType": "single-choice",
                            "prompt": "Cached question",
                            "options": [{"id": "a", "text": "1"}, {"id": "b", "text": "2"}],
                        }
                    ],
                    "excludedQuestions": [],
                    "warnings": [],
                },
            }

        with tempfile.TemporaryDirectory() as tmp:
            work_dir = _make_work_dir(
                Path(tmp),
                {1: Image.new("RGB", (120, 120), (255, 255, 255))},
            )
            # 1) First call populates cache
            paper1 = parse.parse_work_dir(
                work_dir,
                meta,
                model="gemini-3.8-flash",
                extract_only=True,
                vision_caller=fake_caller,
            )
            self.assertEqual(calls, 1)
            self.assertEqual(len(paper1.questions), 1)
            cache_files = list((work_dir / "pages-cache").glob("page-001-*.json"))
            self.assertEqual(len(cache_files), 1)

            # 2) Second identical call hits cache
            stderr_hit = io.StringIO()
            with contextlib.redirect_stderr(stderr_hit):
                paper2 = parse.parse_work_dir(
                    work_dir,
                    meta,
                    model="gemini-3.8-flash",
                    extract_only=True,
                    vision_caller=fake_caller,
                )
            self.assertEqual(calls, 1)
            self.assertIn("cache_hits=1", stderr_hit.getvalue())
            self.assertEqual(paper2.questions[0].prompt, "Cached question")

            # 3) Changing temperature misses cache
            parse.parse_work_dir(
                work_dir,
                meta,
                model="gemini-3.8-flash",
                extract_only=True,
                temperature=0.2,
                vision_caller=fake_caller,
            )
            self.assertEqual(calls, 2)

            # 4) use_cache=False bypasses cache
            parse.parse_work_dir(
                work_dir,
                meta,
                model="gemini-3.8-flash",
                extract_only=True,
                use_cache=False,
                vision_caller=fake_caller,
            )
            self.assertEqual(calls, 3)

            # 5) Corrupted cache file warns to stderr and re-fetches cleanly
            cache_files[0].write_text("{corrupt json", encoding="utf-8")
            stderr_corrupt = io.StringIO()
            with contextlib.redirect_stderr(stderr_corrupt):
                parse.parse_work_dir(
                    work_dir,
                    meta,
                    model="gemini-3.8-flash",
                    extract_only=True,
                    vision_caller=fake_caller,
                )
            self.assertEqual(calls, 4)
            self.assertIn("failed to read cache", stderr_corrupt.getvalue())

            # 6) Failed response is never cached
            with self.assertRaises(RuntimeError):
                parse.parse_work_dir(
                    work_dir,
                    meta,
                    model="gemini-3.8-flash",
                    extract_only=False,
                    vision_caller=lambda *_: {
                        "status": "unresolved",
                        "reason": "gemini_network_failed",
                        "data": None,
                    },
                )
            # Only the two successful keys exist (default temp & temp 0.2)
            self.assertEqual(len(list((work_dir / "pages-cache").glob("page-001-*.json"))), 2)

    def test_max_edge_zero_sends_png_and_nonzero_sends_jpeg_with_full_res_snap(self) -> None:
        meta = _make_meta(allowed_sections=["ee-core"])
        seen_bytes: list[bytes] = []

        def record_caller(
            image_bytes: bytes,
            _prompt: str,
            _schema: dict[str, Any],
            _system_prompt: str,
        ) -> dict[str, Any]:
            seen_bytes.append(image_bytes)
            return {
                "status": "ok",
                "data": {
                    "questions": [
                        {
                            "sourceQuestionNumber": 1,
                            "sectionId": "ee-core",
                            "questionType": "single-choice",
                            "prompt": "Find value in the figure.",
                            "diagrams": [{"page": 1, "box": [100, 100, 500, 500]}],
                            "options": [{"id": "a", "text": "1"}, {"id": "b", "text": "2"}],
                        }
                    ],
                    "excludedQuestions": [],
                    "warnings": [],
                },
            }

        with tempfile.TemporaryDirectory() as tmp:
            work_dir = _make_work_dir(
                Path(tmp),
                {1: Image.new("RGB", (400, 200), (255, 255, 255))},
            )
            parse.parse_work_dir(
                work_dir,
                meta,
                model="gemini-3.8-flash",
                max_edge=0,
                use_cache=False,
                vision_caller=record_caller,
            )
            self.assertTrue(seen_bytes[0].startswith(b"\x89PNG\r\n\x1a\n"))

            with mock.patch.object(
                parse,
                "snap_box_to_whitespace",
                wraps=parse.snap_box_to_whitespace,
            ) as mock_snap:
                parse.parse_work_dir(
                    work_dir,
                    meta,
                    model="gemini-3.8-flash",
                    max_edge=200,
                    jpeg_quality=75,
                    use_cache=False,
                    vision_caller=record_caller,
                )
            self.assertTrue(seen_bytes[1].startswith(b"\xff\xd8\xff"))
            with Image.open(io.BytesIO(seen_bytes[1])) as decoded:
                self.assertEqual(decoded.size, (200, 100))
            mock_snap.assert_called_once()
            self.assertEqual(mock_snap.call_args.args[0].size, (400, 200))

    def test_parse_work_dir_closes_owned_provider_with_force_ipv4_and_forwards_options(self) -> None:
        meta = _make_meta(allowed_sections=["ee-core"])
        fake_provider = mock.Mock()
        fake_provider.recover_pdf_page.return_value = {
            "status": "ok",
            "data": {"questions": [], "excludedQuestions": [], "warnings": []},
        }
        fake_gemini_mod = mock.Mock()
        fake_gemini_mod.GeminiProvider.return_value = fake_provider

        with tempfile.TemporaryDirectory() as tmp:
            work_dir = _make_work_dir(
                Path(tmp),
                {1: Image.new("RGB", (100, 100), (255, 255, 255))},
            )
            with mock.patch.object(parse, "load_gemini_provider_module", return_value=fake_gemini_mod):
                parse.parse_work_dir(
                    work_dir,
                    meta,
                    model="gemini-3.8-flash",
                    extract_only=True,
                    timeout=30,
                    temperature=0.0,
                    thinking_budget=0,
                    force_ipv4=True,
                    max_edge=1600,
                    use_cache=False,
                )

        fake_gemini_mod.GeminiProvider.assert_called_once_with(
            model="gemini-3.8-flash",
            force_ipv4=True,
        )
        call_kwargs = fake_provider.recover_pdf_page.call_args.kwargs
        self.assertEqual(call_kwargs["mime_type"], "image/jpeg")
        self.assertEqual(call_kwargs["timeout"], 30)
        self.assertEqual(call_kwargs["temperature"], 0.0)
        self.assertEqual(call_kwargs["thinking_budget"], 0)
        fake_provider.close.assert_called_once()

    def test_skip_failed_pages_surfaces_finish_reason_and_continues(self) -> None:
        meta = _make_meta(allowed_sections=["ee-core"])
        responses = [
            {
                "status": "ok",
                "data": {
                    "questions": [
                        {
                            "sourceQuestionNumber": 1,
                            "sectionId": "ee-core",
                            "questionType": "single-choice",
                            "prompt": "Question on page 1",
                            "options": [{"id": "a", "text": "1"}, {"id": "b", "text": "2"}],
                        }
                    ],
                    "excludedQuestions": [],
                    "warnings": [],
                },
            },
            {
                "status": "unresolved",
                "reason": "gemini_incomplete_or_refused",
                "finish_reason": "RECITATION",
                "data": None,
            },
            {
                "status": "ok",
                "data": {
                    "questions": [
                        {
                            "sourceQuestionNumber": 3,
                            "sectionId": "ee-core",
                            "questionType": "single-choice",
                            "prompt": "Question on page 3",
                            "options": [{"id": "a", "text": "3"}, {"id": "b", "text": "4"}],
                        }
                    ],
                    "excludedQuestions": [],
                    "warnings": [],
                },
            },
        ]

        def make_caller() -> Any:
            idx = 0

            def caller(*_args: Any) -> dict[str, Any]:
                nonlocal idx
                resp = responses[idx]
                idx += 1
                return resp

            return caller

        images = {
            1: Image.new("RGB", (100, 100), (255, 255, 255)),
            2: Image.new("RGB", (100, 100), (255, 255, 255)),
            3: Image.new("RGB", (100, 100), (255, 255, 255)),
        }
        with tempfile.TemporaryDirectory() as tmp:
            work_dir = _make_work_dir(Path(tmp), images)
            with self.assertRaises(RuntimeError) as ctx:
                parse.parse_work_dir(
                    work_dir,
                    meta,
                    model="gemini-3.8-flash",
                    use_cache=False,
                    skip_failed_pages=False,
                    vision_caller=make_caller(),
                )
            self.assertIn("RECITATION", str(ctx.exception))

            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                paper = parse.parse_work_dir(
                    work_dir,
                    meta,
                    model="gemini-3.8-flash",
                    use_cache=False,
                    skip_failed_pages=True,
                    vision_caller=make_caller(),
                )

        assert isinstance(paper, schema.DraftPaper)
        self.assertEqual([q.sourceQuestionNumber for q in paper.questions], [1, 3])
        self.assertTrue(
            any(
                w.startswith("Skipped page 2:") and "RECITATION" in w
                for w in paper.warnings
            )
        )
        self.assertIn("[parse] skip page=2", stderr.getvalue())
        self.assertIn("skipped=1", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
