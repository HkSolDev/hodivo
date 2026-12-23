"""Offline unittest suite for schema, render, answer_key, and crop modules."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageDraw
from pydantic import ValidationError

EXTRACTOR_DIR = Path(__file__).resolve().parent.parent
if str(EXTRACTOR_DIR) not in sys.path:
    sys.path.insert(0, str(EXTRACTOR_DIR))

import answer_key  # noqa: E402
import crop  # noqa: E402
import render  # noqa: E402
import schema  # noqa: E402


def _make_base_draft(
    questions: list[dict[str, object]] | None = None,
    source_paper_id: str = "gate-ee-2020-extractor-test",
) -> schema.DraftPaper:
    if questions is None:
        questions = [
            {
                "id": f"{source_paper_id}-q1",
                "sourcePaperId": source_paper_id,
                "sourceQuestionNumber": 1,
                "sectionId": "ee-core",
                "topicId": "circuits",
                "prompt": "Find x when x < 5 & y > 2 <script>alert(1)</script>",
                "options": [
                    {"id": "A", "text": "1"},
                    {"id": "B", "text": "2"},
                    {"id": "C", "text": "3"},
                    {"id": "D", "text": "4"},
                ],
                "answerSource": "derived",
            }
        ]
    return schema.DraftPaper.model_validate(
        {
            "schemaVersion": "1.0",
            "exam": {
                "groupId": "gate",
                "groupLabel": "GATE",
                "examKey": "gate-ee",
                "examName": "GATE Electrical Engineering",
            },
            "sourcePaper": {
                "sourcePaperId": source_paper_id,
                "setSlug": "2020-extractor-test",
                "title": "GATE EE 2020 Extractor Test",
                "examCycleYear": 2020,
                "stageId": "paper-1",
                "stageLabel": "Paper 1",
                "paperTypeId": "official",
                "paperTypeLabel": "Official",
                "sittingDate": None,
                "shift": None,
                "verificationStatus": "pending",
            },
            "questions": questions,
        }
    )


def _make_synthetic_pdf(pdf_path: Path) -> None:
    page1 = Image.new("RGB", (612, 792), (255, 255, 255))
    draw1 = ImageDraw.Draw(page1)
    draw1.rectangle((60, 80, 550, 260), outline=(0, 0, 0), width=3)
    draw1.line((60, 170, 550, 170), fill=(10, 10, 10), width=2)

    page2 = Image.new("RGB", (612, 792), (255, 255, 255))
    draw2 = ImageDraw.Draw(page2)
    draw2.ellipse((200, 200, 400, 400), outline=(220, 30, 30), width=4)

    page1.save(pdf_path, format="PDF", save_all=True, append_images=[page2])


class SchemaTests(unittest.TestCase):
    def test_valid_draft_paper(self) -> None:
        draft = _make_base_draft()
        self.assertEqual(draft.schemaVersion, "1.0")
        self.assertEqual(len(draft.questions), 1)
        self.assertEqual(draft.questions[0].answerSource, "derived")

    def test_rejects_duplicate_source_question_number(self) -> None:
        q1 = {
            "id": "q-1",
            "sourcePaperId": "gate-ee-2020-extractor-test",
            "sourceQuestionNumber": 1,
            "sectionId": "ee",
            "prompt": "Q1",
            "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}],
        }
        q2 = {
            "id": "q-2",
            "sourcePaperId": "gate-ee-2020-extractor-test",
            "sourceQuestionNumber": 1,
            "sectionId": "ee",
            "prompt": "Q1 duplicate",
            "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}],
        }
        with self.assertRaises(ValidationError):
            _make_base_draft(questions=[q1, q2])

    def test_rejects_out_of_range_and_inverted_bbox(self) -> None:
        with self.assertRaises(ValidationError):
            schema.DiagramBox(page=1, box=(500, 100, 200, 300))
        with self.assertRaises(ValidationError):
            schema.DiagramBox(page=1, box=(0, 100, 1001, 300))
        with self.assertRaises(ValidationError):
            schema.DiagramBox(page=1, box=(-1, 100, 200, 300))
        with self.assertRaises(ValidationError):
            schema.DiagramBox(page=1, box=(10, 400, 200, 400))

    def test_rejects_empty_option_without_diagram(self) -> None:
        with self.assertRaises(ValidationError):
            schema.DraftOption(id="A", text="   ")

    def test_allows_diagram_only_option(self) -> None:
        opt = schema.DraftOption(
            id="A",
            text="",
            diagrams=[schema.DiagramBox(page=1, box=(100, 100, 300, 300))],
        )
        self.assertEqual(opt.id, "A")

    def test_rejects_derived_in_answer_key_document(self) -> None:
        with self.assertRaises(ValidationError):
            schema.AnswerKeyDocument.model_validate(
                {
                    "sourcePaperId": "gate-ee-2020-extractor-test",
                    "answerSource": "derived",
                    "entries": [{"sourceQuestionNumber": 1, "correctOptionId": "A"}],
                }
            )

    def test_rejects_blank_prompt(self) -> None:
        with self.assertRaises(ValidationError):
            _make_base_draft(
                questions=[
                    {
                        "id": "q-blank",
                        "sourcePaperId": "gate-ee-2020-extractor-test",
                        "sourceQuestionNumber": 1,
                        "sectionId": "ee",
                        "prompt": "   \n\t  ",
                        "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}],
                    }
                ]
            )

    def test_rejects_duplicate_excluded_source_question_number(self) -> None:
        draft = _make_base_draft()
        data = draft.model_dump()
        data["excludedQuestions"] = [
            {"sourceQuestionNumber": 2, "reason": "nat"},
            {"sourceQuestionNumber": 2, "reason": "mta"},
        ]
        with self.assertRaises(ValidationError):
            schema.DraftPaper.model_validate(data)

    def test_rejects_overlapping_question_and_excluded_number(self) -> None:
        draft = _make_base_draft()
        data = draft.model_dump()
        data["excludedQuestions"] = [
            {"sourceQuestionNumber": 1, "reason": "dropped"},
        ]
        with self.assertRaises(ValidationError):
            schema.DraftPaper.model_validate(data)

    def test_answer_match_mode_any_validation_and_clean_dump(self) -> None:
        sid = "gate-ee-2020-extractor-test"
        base_q = {
            "id": f"{sid}-q1",
            "sourcePaperId": sid,
            "sourceQuestionNumber": 1,
            "sectionId": "ee",
            "prompt": "OR question",
            "options": [
                {"id": "a", "text": "Opt A"},
                {"id": "b", "text": "Opt B"},
                {"id": "d", "text": "Opt D"},
            ],
            "answerMatchMode": "any",
        }

        # Valid pre-merge draft with correctOptionIds=None
        pre_merge = _make_base_draft(source_paper_id=sid, questions=[base_q])
        self.assertEqual(pre_merge.questions[0].answerMatchMode, "any")
        self.assertIsNone(pre_merge.questions[0].correctOptionIds)

        # Valid merged draft with >= 2 unique valid IDs
        valid = _make_base_draft(
            source_paper_id=sid,
            questions=[{**base_q, "correctOptionIds": ["a", "d"]}],
        )
        dumped_any = schema.dump_clean_draft(valid)
        self.assertEqual(dumped_any["questions"][0]["answerMatchMode"], "any")
        self.assertEqual(dumped_any["questions"][0]["correctOptionIds"], ["a", "d"])
        self.assertNotIn("correctOptionId", dumped_any["questions"][0])

        # Standard exact MCQ omits answerMatchMode in dump_clean_draft
        exact = _make_base_draft()
        dumped_exact = schema.dump_clean_draft(exact)
        self.assertNotIn("answerMatchMode", dumped_exact["questions"][0])

        # Rejects multi-select
        with self.assertRaises(ValidationError):
            _make_base_draft(
                source_paper_id=sid,
                questions=[
                    {
                        **base_q,
                        "questionType": "multi-select",
                        "correctOptionIds": ["a", "d"],
                    }
                ],
            )

        # Rejects correctOptionId set
        with self.assertRaises(ValidationError):
            _make_base_draft(
                source_paper_id=sid,
                questions=[
                    {
                        **base_q,
                        "correctOptionId": "a",
                        "correctOptionIds": ["a", "d"],
                    }
                ],
            )

        # Rejects < 2 unique correctOptionIds
        with self.assertRaises(ValidationError):
            _make_base_draft(
                source_paper_id=sid,
                questions=[{**base_q, "correctOptionIds": ["a"]}],
            )
        with self.assertRaises(ValidationError):
            _make_base_draft(
                source_paper_id=sid,
                questions=[{**base_q, "correctOptionIds": ["a", "a"]}],
            )

        # Rejects duplicate correctOptionIds
        with self.assertRaises(ValidationError):
            _make_base_draft(
                source_paper_id=sid,
                questions=[{**base_q, "correctOptionIds": ["a", "d", "a"]}],
            )

        # Rejects unknown option ID
        with self.assertRaises(ValidationError):
            _make_base_draft(
                source_paper_id=sid,
                questions=[{**base_q, "correctOptionIds": ["a", "z"]}],
            )

    def test_nat_draft_validation_and_clean_dump(self) -> None:
        sid = "gate-ee-2020-extractor-test"
        base_nat = {
            "id": f"{sid}-q1",
            "sourcePaperId": sid,
            "sourceQuestionNumber": 1,
            "sectionId": "ee",
            "questionType": "nat",
            "prompt": "Compute the steady-state current in amperes.",
            "options": [],
            "answerSource": "official_final",
        }

        # Valid range
        ranged = _make_base_draft(
            source_paper_id=sid,
            questions=[{**base_nat, "natMin": 13.8, "natMax": 14.2}],
        )
        dumped_ranged = schema.dump_clean_draft(ranged)
        self.assertEqual(dumped_ranged["questions"][0]["questionType"], "nat")
        self.assertEqual(dumped_ranged["questions"][0]["options"], [])
        self.assertEqual(dumped_ranged["questions"][0]["natMin"], 13.8)
        self.assertEqual(dumped_ranged["questions"][0]["natMax"], 14.2)
        self.assertNotIn("correctOptionId", dumped_ranged["questions"][0])
        self.assertNotIn("correctOptionIds", dumped_ranged["questions"][0])
        self.assertNotIn("answerMatchMode", dumped_ranged["questions"][0])

        # Valid exact point & negative bounds
        exact_neg = _make_base_draft(
            source_paper_id=sid,
            questions=[{**base_nat, "natMin": -5.25, "natMax": -5.25}],
        )
        self.assertEqual(exact_neg.questions[0].natMin, -5.25)
        self.assertEqual(exact_neg.questions[0].natMax, -5.25)

        # Valid pre-merge NAT omits natMin/natMax in clean dump
        pre_merge = _make_base_draft(
            source_paper_id=sid,
            questions=[{**base_nat, "correctOptionIds": []}],
        )
        dumped_pre = schema.dump_clean_draft(pre_merge)
        self.assertNotIn("natMin", dumped_pre["questions"][0])
        self.assertNotIn("natMax", dumped_pre["questions"][0])
        self.assertNotIn("correctOptionIds", dumped_pre["questions"][0])

        # Rejects options on NAT
        with self.assertRaises(ValidationError):
            _make_base_draft(
                source_paper_id=sid,
                questions=[{**base_nat, "options": [{"id": "a", "text": "1"}]}],
            )

        # Rejects correctOptionId / non-empty correctOptionIds / answerMatchMode='any' on NAT
        with self.assertRaises(ValidationError):
            _make_base_draft(
                source_paper_id=sid,
                questions=[{**base_nat, "correctOptionId": "a"}],
            )
        with self.assertRaises(ValidationError):
            _make_base_draft(
                source_paper_id=sid,
                questions=[{**base_nat, "correctOptionIds": ["a"]}],
            )
        with self.assertRaises(ValidationError):
            _make_base_draft(
                source_paper_id=sid,
                questions=[{**base_nat, "answerMatchMode": "any"}],
            )

        # Rejects single-bound, inverted, NaN, Inf, bool bounds on NAT
        for bad_bounds in (
            {"natMin": 1.0},
            {"natMax": 2.0},
            {"natMin": 5.0, "natMax": 4.0},
            {"natMin": float("nan"), "natMax": 2.0},
            {"natMin": 1.0, "natMax": float("inf")},
            {"natMin": float("-inf"), "natMax": 1.0},
            {"natMin": True, "natMax": 2.0},
        ):
            with self.assertRaises(ValidationError):
                _make_base_draft(
                    source_paper_id=sid,
                    questions=[{**base_nat, **bad_bounds}],
                )

        # Rejects natMin/natMax on non-NAT question
        with self.assertRaises(ValidationError):
            _make_base_draft(
                source_paper_id=sid,
                questions=[
                    {
                        "id": f"{sid}-q2",
                        "sourcePaperId": sid,
                        "sourceQuestionNumber": 2,
                        "sectionId": "ee",
                        "prompt": "MCQ with nat bounds",
                        "options": [
                            {"id": "a", "text": "1"},
                            {"id": "b", "text": "2"},
                        ],
                        "natMin": 1.0,
                        "natMax": 2.0,
                    }
                ],
            )

    def test_source_paper_meta_optional_seo_title(self) -> None:
        base_meta = {
            "sourcePaperId": "gate-ee-2020-extractor-test",
            "setSlug": "2020-extractor-test",
            "title": "GATE EE 2020 Extractor Test",
            "examCycleYear": 2020,
            "stageId": "paper-1",
            "stageLabel": "Paper 1",
            "paperTypeId": "official",
            "paperTypeLabel": "Official",
            "sittingDate": None,
            "shift": None,
            "verificationStatus": "pending",
        }
        without_seo = schema.SourcePaperMeta.model_validate(base_meta)
        self.assertIsNone(without_seo.seoTitle)

        with_seo = schema.SourcePaperMeta.model_validate(
            {**base_meta, "seoTitle": "GATE EE 2020 Paper 1 Mock Test"}
        )
        self.assertEqual(with_seo.seoTitle, "GATE EE 2020 Paper 1 Mock Test")

        with_null_seo = schema.SourcePaperMeta.model_validate(
            {**base_meta, "seoTitle": None}
        )
        self.assertIsNone(with_null_seo.seoTitle)


class RenderTests(unittest.TestCase):
    def test_render_synthetic_two_page_pdf(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            pdf_path = tmp_path / "synthetic.pdf"
            out_dir = tmp_path / "work"
            _make_synthetic_pdf(pdf_path)

            manifest = render.render_pdf(pdf_path, out_dir, dpi=150)
            self.assertEqual(manifest["pageCount"], 2)
            self.assertEqual(manifest["dpi"], 150)
            self.assertEqual(len(manifest["pdfSha256"]), 64)

            manifest_file = out_dir / "manifest.json"
            self.assertTrue(manifest_file.is_file())
            loaded = json.loads(manifest_file.read_text(encoding="utf-8"))
            self.assertEqual(len(loaded["pages"]), 2)

            for page_meta in loaded["pages"]:
                img_path = out_dir / page_meta["imagePath"]
                txt_path = out_dir / page_meta["textPath"]
                self.assertTrue(img_path.is_file())
                self.assertTrue(txt_path.is_file())
                with Image.open(img_path) as img:
                    self.assertEqual(img.mode, "RGB")
                    self.assertEqual(img.size, (page_meta["widthPx"], page_meta["heightPx"]))
                    # Corner pixel must be pure white RGB.
                    self.assertEqual(img.getpixel((0, 0)), (255, 255, 255))

    def test_flatten_pa_mode_image_to_white_rgb(self) -> None:
        pa_img = Image.new("PA", (20, 20), (0, 0))
        pa_img.putpixel((10, 10), (0, 255))
        rgb = render.flatten_to_white_rgb(pa_img)
        self.assertEqual(rgb.mode, "RGB")
        self.assertEqual(rgb.getpixel((0, 0)), (255, 255, 255))
        self.assertEqual(rgb.getpixel((10, 10)), (0, 0, 0))


class AnswerKeyTests(unittest.TestCase):
    def _build_multi_question_draft(self) -> schema.DraftPaper:
        sid = "gate-ee-2020-extractor-test"
        questions = [
            {
                "id": f"{sid}-q{num}",
                "sourcePaperId": sid,
                "sourceQuestionNumber": num,
                "sectionId": "ee",
                "prompt": f"Prompt {num}",
                "options": [
                    {"id": "A", "text": "Opt A"},
                    {"id": "B", "text": "Opt B"},
                    {"id": "C", "text": "Opt C"},
                    {"id": "D", "text": "Opt D"},
                ],
            }
            for num in range(1, 8)
        ]
        return _make_base_draft(questions=questions, source_paper_id=sid)

    def test_merge_official_final_and_exclusions(self) -> None:
        draft = self._build_multi_question_draft()
        key_doc = schema.AnswerKeyDocument.model_validate(
            {
                "sourcePaperId": draft.sourcePaper.sourcePaperId,
                "answerSource": "official_final",
                "entries": [
                    {"sourceQuestionNumber": 1, "status": "ok", "correctOptionId": "B"},
                    {"sourceQuestionNumber": 2, "status": "mta", "notes": "Marks to all"},
                    {"sourceQuestionNumber": 3, "status": "nat", "value": "42.5"},
                    {"sourceQuestionNumber": 4, "status": "or", "notes": "A or C"},
                    {"sourceQuestionNumber": 5, "status": "ok", "correctOptionId": "Z"},
                    {"sourceQuestionNumber": 6, "status": "dropped", "notes": "Ambiguous"},
                    # Q7 intentionally missing
                ],
            }
        )

        merged = answer_key.merge_answer_key(draft, key_doc)
        self.assertEqual(
            len(merged.questions) + len(merged.excludedQuestions),
            len(draft.questions) + len(draft.excludedQuestions),
        )

        q_by_num = {q.sourceQuestionNumber: q for q in merged.questions}
        self.assertEqual(set(q_by_num.keys()), {1, 7})
        self.assertEqual(q_by_num[1].correctOptionId, "B")
        self.assertEqual(q_by_num[1].answerSource, "official_final")
        self.assertEqual(q_by_num[7].answerSource, "derived")
        self.assertIn("missing_answer_key", q_by_num[7].needsReview)

        ex_by_num = {e.sourceQuestionNumber: e for e in merged.excludedQuestions}
        self.assertEqual(ex_by_num[2].reason, "mta")
        self.assertEqual(ex_by_num[3].reason, "nat")
        self.assertIn("42.5", ex_by_num[3].notes)
        self.assertEqual(ex_by_num[4].reason, "or_key")
        self.assertEqual(ex_by_num[5].reason, "key_mismatch")
        self.assertEqual(ex_by_num[6].reason, "dropped")
        self.assertTrue(any("Q7" in msg for msg in merged.warnings))

    def test_merge_official_provisional(self) -> None:
        draft = _make_base_draft()
        key_doc = schema.AnswerKeyDocument.model_validate(
            {
                "sourcePaperId": draft.sourcePaper.sourcePaperId,
                "answerSource": "official_provisional",
                "entries": [{"sourceQuestionNumber": 1, "status": "ok", "correctOptionId": "C"}],
            }
        )
        merged = answer_key.merge_answer_key(draft, key_doc)
        self.assertEqual(merged.questions[0].answerSource, "official_provisional")
        self.assertEqual(merged.questions[0].correctOptionId, "C")

    def test_merge_official_key_strips_unverified_derived_answer_flag(self) -> None:
        sid = "gate-ee-2020-extractor-test"
        draft = _make_base_draft(
            source_paper_id=sid,
            questions=[
                {
                    "id": f"{sid}-q1",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 1,
                    "sectionId": "ee",
                    "prompt": "Single-choice with derived review flag",
                    "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}],
                    "correctOptionId": None,
                    "answerSource": "derived",
                    "needsReview": ["unverified_derived_answer", "contains_latex"],
                },
                {
                    "id": f"{sid}-q2",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 2,
                    "sectionId": "ee",
                    "prompt": "OR question with derived review flag",
                    "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}],
                    "correctOptionId": None,
                    "answerSource": "derived",
                    "needsReview": ["unverified_derived_answer", "missing_answer_key", "contains_latex"],
                },
                {
                    "id": f"{sid}-q3",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 3,
                    "sectionId": "ee",
                    "questionType": "nat",
                    "prompt": "NAT question with derived review flag",
                    "options": [],
                    "answerSource": "derived",
                    "needsReview": ["unverified_derived_answer", "contains_latex"],
                },
            ],
        )
        key_doc = schema.AnswerKeyDocument.model_validate(
            {
                "sourcePaperId": sid,
                "answerSource": "official_final",
                "entries": [
                    {"sourceQuestionNumber": 1, "status": "ok", "correctOptionId": "A"},
                    {"sourceQuestionNumber": 2, "status": "or", "correctOptionIds": ["A", "B"]},
                    {"sourceQuestionNumber": 3, "status": "nat", "value": 4.2},
                ],
            }
        )
        merged = answer_key.merge_answer_key(draft, key_doc)
        q_by_num = {q.sourceQuestionNumber: q for q in merged.questions}
        for num in (1, 2, 3):
            self.assertEqual(q_by_num[num].answerSource, "official_final")
            self.assertEqual(q_by_num[num].needsReview, ["contains_latex"])

    def test_conflicting_correct_option_fields_excluded_as_key_mismatch(self) -> None:
        sid = "gate-ee-2020-extractor-test"
        draft = _make_base_draft(
            source_paper_id=sid,
            questions=[
                {
                    "id": f"{sid}-q1",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 1,
                    "sectionId": "ee",
                    "questionType": "single-choice",
                    "prompt": "Single choice conflict",
                    "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}],
                },
                {
                    "id": f"{sid}-q2",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 2,
                    "sectionId": "ee",
                    "questionType": "multi-select",
                    "prompt": "Multi select conflict",
                    "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}],
                },
            ],
        )
        key_doc = schema.AnswerKeyDocument.model_validate(
            {
                "sourcePaperId": sid,
                "answerSource": "official_final",
                "entries": [
                    {
                        "sourceQuestionNumber": 1,
                        "status": "ok",
                        "correctOptionId": "A",
                        "correctOptionIds": ["B"],
                    },
                    {
                        "sourceQuestionNumber": 2,
                        "status": "ok",
                        "correctOptionId": "A",
                        "correctOptionIds": ["A", "B"],
                    },
                ],
            }
        )
        merged = answer_key.merge_answer_key(draft, key_doc)
        self.assertEqual(merged.questions, [])
        ex_by_num = {e.sourceQuestionNumber: e for e in merged.excludedQuestions}
        self.assertEqual(ex_by_num[1].reason, "key_mismatch")
        self.assertEqual(ex_by_num[2].reason, "key_mismatch")

    def test_answer_key_cli_omits_empty_option_diagrams(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            draft_path = tmp_path / "draft.json"
            key_path = tmp_path / "key.json"
            out_path = tmp_path / "merged.json"
            draft = _make_base_draft()
            draft_path.write_text(draft.model_dump_json(), encoding="utf-8")
            key_path.write_text(
                json.dumps(
                    {
                        "sourcePaperId": draft.sourcePaper.sourcePaperId,
                        "answerSource": "official_final",
                        "entries": [
                            {"sourceQuestionNumber": 1, "status": "ok", "correctOptionId": "A"}
                        ],
                    }
                ),
                encoding="utf-8",
            )
            exit_code = answer_key.main(
                ["--draft", str(draft_path), "--key", str(key_path), "--out", str(out_path)]
            )
            self.assertEqual(exit_code, 0)
            payload = json.loads(out_path.read_text(encoding="utf-8"))
            for opt in payload["questions"][0]["options"]:
                self.assertNotIn("diagrams", opt)

    def test_partial_key_preserves_existing_provenance(self) -> None:
        sid = "gate-ee-2020-extractor-test"
        draft = _make_base_draft(
            source_paper_id=sid,
            questions=[
                {
                    "id": f"{sid}-q1",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 1,
                    "sectionId": "ee",
                    "prompt": "Q1",
                    "options": [{"id": "a", "text": "1"}, {"id": "b", "text": "2"}],
                    "answerSource": "derived",
                },
                {
                    "id": f"{sid}-q2",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 2,
                    "sectionId": "ee",
                    "prompt": "Q2",
                    "options": [{"id": "a", "text": "1"}, {"id": "b", "text": "2"}],
                    "correctOptionId": "b",
                    "answerSource": "official_provisional",
                },
            ],
        )
        key_doc = schema.AnswerKeyDocument.model_validate(
            {
                "sourcePaperId": sid,
                "answerSource": "official_final",
                "entries": [
                    {"sourceQuestionNumber": 1, "status": "ok", "correctOptionId": "a"}
                ],
            }
        )
        merged = answer_key.merge_answer_key(draft, key_doc)
        q_by_num = {q.sourceQuestionNumber: q for q in merged.questions}
        self.assertEqual(q_by_num[1].answerSource, "official_final")
        self.assertEqual(q_by_num[1].correctOptionId, "a")
        self.assertEqual(q_by_num[2].answerSource, "official_provisional")
        self.assertEqual(q_by_num[2].correctOptionId, "b")
        self.assertNotIn("missing_answer_key", q_by_num[2].needsReview)
        self.assertTrue(any("Q2" in msg and "partial" in msg for msg in merged.warnings))

    def test_provisional_key_does_not_downgrade_official_final(self) -> None:
        sid = "gate-ee-2020-extractor-test"
        draft = _make_base_draft(
            source_paper_id=sid,
            questions=[
                {
                    "id": f"{sid}-q1",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 1,
                    "sectionId": "ee",
                    "prompt": "Already finalized question",
                    "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}],
                    "correctOptionId": "A",
                    "answerSource": "official_final",
                },
                {
                    "id": f"{sid}-q2",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 2,
                    "sectionId": "ee",
                    "prompt": "Derived question gets upgraded",
                    "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}],
                    "answerSource": "derived",
                },
            ],
        )
        key_doc = schema.AnswerKeyDocument.model_validate(
            {
                "sourcePaperId": sid,
                "answerSource": "official_provisional",
                "entries": [
                    {"sourceQuestionNumber": 1, "status": "dropped", "notes": "Old provisional"},
                    {"sourceQuestionNumber": 2, "status": "ok", "correctOptionId": "B"},
                ],
            }
        )
        merged = answer_key.merge_answer_key(draft, key_doc)
        self.assertEqual(merged.excludedQuestions, [])
        q_by_num = {q.sourceQuestionNumber: q for q in merged.questions}
        self.assertEqual(q_by_num[1].answerSource, "official_final")
        self.assertEqual(q_by_num[1].correctOptionId, "A")
        self.assertEqual(q_by_num[2].answerSource, "official_provisional")
        self.assertEqual(q_by_num[2].correctOptionId, "B")
        self.assertTrue(any("Q1" in msg and "downgrade" in msg for msg in merged.warnings))

    def test_or_key_importable_exclusions_and_provenance(self) -> None:
        sid = "gate-ee-2020-extractor-test"
        opts = [
            {"id": "a", "text": "Opt A"},
            {"id": "b", "text": "Opt B"},
            {"id": "c", "text": "Opt C"},
            {"id": "d", "text": "Opt D"},
        ]
        draft = _make_base_draft(
            source_paper_id=sid,
            questions=[
                {
                    "id": f"{sid}-q1",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 1,
                    "sectionId": "ee",
                    "prompt": "Valid OR single-choice",
                    "options": opts,
                },
                {
                    "id": f"{sid}-q2",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 2,
                    "sectionId": "ee",
                    "prompt": "Only 1 option in OR",
                    "options": opts,
                },
                {
                    "id": f"{sid}-q3",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 3,
                    "sectionId": "ee",
                    "prompt": "Duplicate single option in OR",
                    "options": opts,
                },
                {
                    "id": f"{sid}-q4",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 4,
                    "sectionId": "ee",
                    "prompt": "Invalid option in OR",
                    "options": opts,
                },
                {
                    "id": f"{sid}-q5",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 5,
                    "sectionId": "ee",
                    "questionType": "multi-select",
                    "prompt": "MSQ conflict with OR",
                    "options": opts,
                },
                {
                    "id": f"{sid}-q6",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 6,
                    "sectionId": "ee",
                    "prompt": "OR with both correctOptionId and correctOptionIds",
                    "options": opts,
                },
                {
                    "id": f"{sid}-q7",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 7,
                    "sectionId": "ee",
                    "prompt": "Already finalized OR question",
                    "options": opts,
                    "answerMatchMode": "any",
                    "correctOptionId": None,
                    "correctOptionIds": ["a", "d"],
                    "answerSource": "official_final",
                },
                {
                    "id": f"{sid}-q8",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 8,
                    "sectionId": "ee",
                    "prompt": "Provisional OR upgraded to exact final",
                    "options": opts,
                    "answerMatchMode": "any",
                    "correctOptionId": None,
                    "correctOptionIds": ["a", "b"],
                    "answerSource": "official_provisional",
                },
            ],
        )

        # Merge official_final key with OR entries + upgrade Q8
        final_key = schema.AnswerKeyDocument.model_validate(
            {
                "sourcePaperId": sid,
                "answerSource": "official_final",
                "entries": [
                    {
                        "sourceQuestionNumber": 1,
                        "status": "or",
                        "correctOptionIds": ["a", "d", "a"],
                    },
                    {
                        "sourceQuestionNumber": 2,
                        "status": "or",
                        "correctOptionIds": ["a"],
                    },
                    {
                        "sourceQuestionNumber": 3,
                        "status": "or",
                        "correctOptionIds": ["b", "b"],
                    },
                    {
                        "sourceQuestionNumber": 4,
                        "status": "or",
                        "correctOptionIds": ["a", "z"],
                    },
                    {
                        "sourceQuestionNumber": 5,
                        "status": "or",
                        "correctOptionIds": ["a", "b"],
                    },
                    {
                        "sourceQuestionNumber": 6,
                        "status": "or",
                        "correctOptionId": "a",
                        "correctOptionIds": ["a", "b"],
                    },
                    {
                        "sourceQuestionNumber": 8,
                        "status": "ok",
                        "correctOptionId": "c",
                    },
                ],
            }
        )
        merged = answer_key.merge_answer_key(draft, final_key)
        q_by_num = {q.sourceQuestionNumber: q for q in merged.questions}
        self.assertEqual(set(q_by_num.keys()), {1, 7, 8})
        self.assertEqual(q_by_num[1].answerMatchMode, "any")
        self.assertEqual(q_by_num[1].correctOptionIds, ["a", "d"])
        self.assertIsNone(q_by_num[1].correctOptionId)
        self.assertEqual(q_by_num[1].answerSource, "official_final")

        self.assertEqual(q_by_num[8].answerMatchMode, "exact")
        self.assertEqual(q_by_num[8].correctOptionId, "c")
        self.assertIsNone(q_by_num[8].correctOptionIds)
        self.assertEqual(q_by_num[8].answerSource, "official_final")

        ex_by_num = {e.sourceQuestionNumber: e for e in merged.excludedQuestions}
        self.assertEqual(set(ex_by_num.keys()), {2, 3, 4, 5, 6})
        for num in (2, 3, 4, 5, 6):
            self.assertEqual(ex_by_num[num].reason, "or_key")

        # Weaker provisional key must NOT downgrade official_final OR-key
        prov_key = schema.AnswerKeyDocument.model_validate(
            {
                "sourcePaperId": sid,
                "answerSource": "official_provisional",
                "entries": [
                    {
                        "sourceQuestionNumber": 1,
                        "status": "ok",
                        "correctOptionId": "b",
                    },
                    {
                        "sourceQuestionNumber": 7,
                        "status": "dropped",
                        "notes": "Old provisional",
                    },
                ],
            }
        )
        after_prov = answer_key.merge_answer_key(merged, prov_key)
        ap_by_num = {q.sourceQuestionNumber: q for q in after_prov.questions}
        self.assertEqual(ap_by_num[1].answerMatchMode, "any")
        self.assertEqual(ap_by_num[1].correctOptionIds, ["a", "d"])
        self.assertEqual(ap_by_num[1].answerSource, "official_final")
        self.assertEqual(ap_by_num[7].answerMatchMode, "any")
        self.assertEqual(ap_by_num[7].correctOptionIds, ["a", "d"])
        self.assertEqual(ap_by_num[7].answerSource, "official_final")
        self.assertTrue(any("Q1" in msg and "downgrade" in msg for msg in after_prov.warnings))
        self.assertTrue(any("Q7" in msg and "downgrade" in msg for msg in after_prov.warnings))

    def test_nat_answer_key_merge_and_reset(self) -> None:
        sid = "gate-ee-2020-extractor-test"

        def _nat_q(num: int, **extra: object) -> dict[str, object]:
            return {
                "id": f"{sid}-q{num}",
                "sourcePaperId": sid,
                "sourceQuestionNumber": num,
                "sectionId": "ee",
                "questionType": "nat",
                "prompt": f"NAT Q{num}",
                "options": [],
                **extra,
            }

        draft = _make_base_draft(
            source_paper_id=sid,
            questions=[
                _nat_q(1),
                _nat_q(2),
                _nat_q(3),
                _nat_q(4),
                _nat_q(5),
                _nat_q(6),
                {
                    "id": f"{sid}-q7",
                    "sourcePaperId": sid,
                    "sourceQuestionNumber": 7,
                    "sectionId": "ee",
                    "prompt": "MCQ conflicting with NAT key",
                    "options": [{"id": "a", "text": "1"}, {"id": "b", "text": "2"}],
                },
                _nat_q(
                    8,
                    natMin=1.0,
                    natMax=2.0,
                    answerSource="official_provisional",
                ),
            ],
        )

        final_key = schema.AnswerKeyDocument.model_validate(
            {
                "sourcePaperId": sid,
                "answerSource": "official_final",
                "entries": [
                    {
                        "sourceQuestionNumber": 1,
                        "status": "nat",
                        "minValue": "13.80",
                        "maxValue": 14.2,
                    },
                    {
                        "sourceQuestionNumber": 2,
                        "status": "nat",
                        "value": "-7.5",
                    },
                    {
                        "sourceQuestionNumber": 3,
                        "status": "nat",
                    },
                    {
                        "sourceQuestionNumber": 4,
                        "status": "nat",
                        "minValue": 10,
                        "maxValue": 5,
                    },
                    {
                        "sourceQuestionNumber": 5,
                        "status": "nat",
                        "value": "NaN",
                    },
                    {
                        "sourceQuestionNumber": 6,
                        "status": "nat",
                        "minValue": "inf",
                        "maxValue": 20,
                    },
                    {
                        "sourceQuestionNumber": 7,
                        "status": "nat",
                        "minValue": 1,
                        "maxValue": 2,
                    },
                    {
                        "sourceQuestionNumber": 8,
                        "status": "nat",
                        "minValue": 3.0,
                        "maxValue": 3.5,
                    },
                ],
            }
        )

        merged = answer_key.merge_answer_key(draft, final_key)
        q_by_num = {q.sourceQuestionNumber: q for q in merged.questions}
        self.assertEqual(set(q_by_num.keys()), {1, 2, 8})
        self.assertEqual(q_by_num[1].natMin, 13.8)
        self.assertEqual(q_by_num[1].natMax, 14.2)
        self.assertEqual(q_by_num[1].options, [])
        self.assertEqual(q_by_num[1].answerSource, "official_final")

        self.assertEqual(q_by_num[2].natMin, -7.5)
        self.assertEqual(q_by_num[2].natMax, -7.5)

        self.assertEqual(q_by_num[8].natMin, 3.0)
        self.assertEqual(q_by_num[8].natMax, 3.5)
        self.assertEqual(q_by_num[8].answerSource, "official_final")

        ex_by_num = {e.sourceQuestionNumber: e for e in merged.excludedQuestions}
        self.assertEqual(set(ex_by_num.keys()), {3, 4, 5, 6, 7})
        for num in (3, 4, 5, 6, 7):
            self.assertEqual(ex_by_num[num].reason, "nat")
        self.assertIn("option(s) conflicting", ex_by_num[7].notes)

        # ok key on a NAT question with no options is excluded as key_mismatch
        ok_on_nat = answer_key.merge_answer_key(
            merged,
            schema.AnswerKeyDocument.model_validate(
                {
                    "sourcePaperId": sid,
                    "answerSource": "official_final",
                    "entries": [
                        {"sourceQuestionNumber": 1, "status": "ok", "correctOptionId": "a"}
                    ],
                }
            ),
        )
        ok_ex = {e.sourceQuestionNumber: e for e in ok_on_nat.excludedQuestions}
        self.assertEqual(ok_ex[1].reason, "key_mismatch")

        # ok key clears stale natMin/natMax if present on a question with options
        stale_q = schema.DraftQuestion.model_construct(
            id=f"{sid}-q9",
            sourcePaperId=sid,
            sourceQuestionNumber=9,
            sectionId="ee",
            topicId=None,
            language="en",
            questionType="single-choice",
            prompt="Stale NAT bounds",
            diagrams=[],
            diagramCropPath=None,
            diagramUrl=None,
            diagramAlt=None,
            options=[
                schema.DraftOption(id="a", text="1"),
                schema.DraftOption(id="b", text="2"),
            ],
            correctOptionId=None,
            correctOptionIds=None,
            answerMatchMode="exact",
            natMin=5.0,
            natMax=6.0,
            answerSource="derived",
            explanation="",
            needsReview=[],
        )
        stale_draft = draft.model_copy(update={"questions": [stale_q], "excludedQuestions": []})
        cleared = answer_key.merge_answer_key(
            stale_draft,
            schema.AnswerKeyDocument.model_validate(
                {
                    "sourcePaperId": sid,
                    "answerSource": "official_final",
                    "entries": [
                        {"sourceQuestionNumber": 9, "status": "ok", "correctOptionId": "b"}
                    ],
                }
            ),
        )
        self.assertEqual(cleared.questions[0].correctOptionId, "b")
        self.assertIsNone(cleared.questions[0].natMin)
        self.assertIsNone(cleared.questions[0].natMax)


class CropTests(unittest.TestCase):
    def _create_work_dir(self, work_dir: Path) -> None:
        pages_dir = work_dir / "pages"
        pages_dir.mkdir(parents=True, exist_ok=True)
        img = Image.new("RGBA", (1000, 1000), (255, 255, 255, 255))
        draw = ImageDraw.Draw(img)
        # Diagram 1: thin dark lines surrounded by generous white margin
        draw.line((200, 200, 360, 200), fill=(0, 0, 0, 255), width=2)
        draw.line((360, 200, 360, 280), fill=(0, 0, 0, 255), width=2)
        # Diagram 2: second box for multi-figure vertical stitch
        draw.rectangle((220, 420, 380, 520), outline=(0, 0, 0, 255), width=2)
        # Option A diagram (colored trace to test RGB lossless retention)
        draw.line((600, 200, 720, 260), fill=(220, 20, 20, 255), width=3)

        page_path = pages_dir / "page-001.png"
        render.flatten_to_white_rgb(img).save(page_path, format="PNG")
        manifest = {
            "pdfSha256": "0" * 64,
            "dpi": 200,
            "pageCount": 1,
            "pages": [
                {
                    "page": 1,
                    "imagePath": "pages/page-001.png",
                    "textPath": "pages/page-001.txt",
                    "widthPx": 1000,
                    "heightPx": 1000,
                    "charCount": 0,
                }
            ],
        }
        (work_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    def test_crop_autotrim_stitch_option_clean_json_and_review_html(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            work_dir = tmp_path / "work"
            out_dir = tmp_path / "out"
            self._create_work_dir(work_dir)

            sid = "gate-ee-2020-extractor-test"
            draft = schema.DraftPaper.model_validate(
                {
                    "schemaVersion": "1.0",
                    "exam": {
                        "groupId": "gate",
                        "groupLabel": "GATE",
                        "examKey": "gate-ee",
                        "examName": "GATE EE",
                    },
                    "sourcePaper": {
                        "sourcePaperId": sid,
                        "setSlug": "2020-extractor-test",
                        "title": "GATE EE 2020 <Test & Review>",
                        "examCycleYear": 2020,
                        "stageId": "p1",
                        "stageLabel": "Paper 1",
                        "paperTypeId": "official",
                        "paperTypeLabel": "Official",
                    },
                    "questions": [
                        {
                            "id": f"{sid}-q1",
                            "sourcePaperId": sid,
                            "sourceQuestionNumber": 1,
                            "sectionId": "ee",
                            "prompt": "Check x < 5 & y > 2 <script>alert(1)</script>",
                            "diagrams": [
                                {"page": 1, "box": [150, 150, 330, 410], "alt": "Fig 1"},
                                {"page": 1, "box": [390, 180, 560, 420], "alt": "Fig 2"},
                            ],
                            "options": [
                                {
                                    "id": "A",
                                    "text": "",
                                    "diagrams": [
                                        {
                                            "page": 1,
                                            "box": [160, 560, 300, 760],
                                            "alt": "Red curve",
                                        }
                                    ],
                                },
                                {"id": "B", "text": "Plain text option B"},
                            ],
                            "correctOptionId": "A",
                            "answerSource": "official_final",
                        }
                    ],
                    "excludedQuestions": [
                        {
                            "sourceQuestionNumber": 2,
                            "reason": "nat",
                            "questionType": "nat",
                            "prompt": "NAT prompt with <b>tags</b>",
                            "notes": "Excluded NAT",
                            "page": 1,
                        }
                    ],
                }
            )

            cropped = crop.crop_paper(
                draft, work_dir=work_dir, out_dir=out_dir, image_format="png"
            )
            q1 = cropped.questions[0]
            self.assertEqual(q1.diagramCropPath, "crops/q1-diagram.png")
            self.assertIn("multi_figure_stitched", q1.needsReview)

            q1_path = out_dir / "crops" / "q1-diagram.png"
            self.assertTrue(q1_path.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"))
            with Image.open(q1_path) as q_img:
                self.assertIn(q_img.mode, ("L", "RGB"))
                self.assertNotIn("A", q_img.mode)
                # Auto-trimmed + 8px quiet white margin yields tighter bounds than raw stitched boxes.
                self.assertLess(q_img.width, 260)
                self.assertEqual(q_img.getpixel((0, 0)), 255 if q_img.mode == "L" else (255, 255, 255))

            opt_a_path = out_dir / "crops" / "q1-opt-A.png"
            self.assertTrue(opt_a_path.is_file())
            with Image.open(opt_a_path) as opt_img:
                # Colored option diagram stays RGB without alpha channel.
                self.assertEqual(opt_img.mode, "RGB")

            cleaned = schema.dump_clean_draft(cropped)
            opt_b_json = cleaned["questions"][0]["options"][1]
            for forbidden_key in ("diagramCropPath", "diagramUrl", "diagramAlt", "diagrams"):
                self.assertNotIn(forbidden_key, opt_b_json)

            review_path = out_dir / "review.html"
            html_text = crop.render_review_html(
                cropped, work_dir=work_dir, out_dir=out_dir, review_html_path=review_path
            )
            self.assertNotIn("<script>alert(1)</script>", html_text)
            self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", html_text)
            self.assertIn("x &lt; 5 &amp; y &gt; 2", html_text)
            self.assertIn("Excluded Questions (1)", html_text)
            self.assertIn("&lt;b&gt;tags&lt;/b&gt;", html_text)
            self.assertIn("KB · PNG", html_text)
            self.assertIn('<div class="stat-label">Diagram Size</div>', html_text)
            for label in ("All", "Needs Review", "With Diagrams", "Excluded"):
                self.assertIn(label, html_text)

    def test_option_slug_case_and_punctuation_disambiguation(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            work_dir = tmp_path / "work"
            out_dir = tmp_path / "out"
            self._create_work_dir(work_dir)
            sid = "gate-ee-2020-extractor-test"
            box = {"page": 1, "box": [160, 560, 300, 760]}
            draft = _make_base_draft(
                source_paper_id=sid,
                questions=[
                    {
                        "id": f"{sid}-q1",
                        "sourcePaperId": sid,
                        "sourceQuestionNumber": 1,
                        "sectionId": "ee",
                        "prompt": "Colliding option IDs",
                        "options": [
                            {"id": "A", "diagrams": [box]},
                            {"id": "a", "diagrams": [box]},
                            {"id": "A!", "diagrams": [box]},
                            {"id": "A?", "diagrams": [box]},
                            {"id": "opt 1", "diagrams": [box]},
                            {"id": "opt-1", "diagrams": [box]},
                        ],
                    }
                ],
            )
            cropped = crop.crop_paper(draft, work_dir=work_dir, out_dir=out_dir)
            paths = [opt.diagramCropPath for opt in cropped.questions[0].options]
            self.assertTrue(all(paths))
            self.assertEqual(len({p.lower() for p in paths if p}), len(paths))
            for rel_path in paths:
                self.assertTrue((out_dir / str(rel_path)).is_file())

    def test_manifest_and_review_html_reject_path_traversal(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            work_dir = tmp_path / "work"
            out_dir = tmp_path / "out"
            work_dir.mkdir(parents=True)
            out_dir.mkdir(parents=True)
            outside = tmp_path / "secret.png"
            Image.new("RGB", (20, 20), (255, 255, 255)).save(outside, format="PNG")

            (work_dir / "manifest.json").write_text(
                json.dumps(
                    {
                        "pdfSha256": "0" * 64,
                        "dpi": 200,
                        "pageCount": 1,
                        "pages": [
                            {
                                "page": 1,
                                "imagePath": "../secret.png",
                                "textPath": "pages/page-001.txt",
                                "widthPx": 20,
                                "heightPx": 20,
                                "charCount": 0,
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )
            with self.assertRaises(ValueError):
                crop._load_page_map(work_dir)

            # Reset manifest to valid entry and verify diagramCropPath traversal is rejected.
            self._create_work_dir(work_dir)
            draft = _make_base_draft(
                questions=[
                    {
                        "id": "q1",
                        "sourcePaperId": "gate-ee-2020-extractor-test",
                        "sourceQuestionNumber": 1,
                        "sectionId": "ee",
                        "prompt": "Traversal check",
                        "diagramCropPath": "../secret.png",
                        "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}],
                    }
                ]
            )
            with self.assertRaises(ValueError):
                crop.render_review_html(
                    draft, work_dir=work_dir, out_dir=out_dir, review_html_path=out_dir / "review.html"
                )

    def test_stale_diagram_crop_path_cleared_on_failure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            work_dir = tmp_path / "work"
            out_dir = tmp_path / "out"
            self._create_work_dir(work_dir)
            draft = _make_base_draft(
                questions=[
                    {
                        "id": "q1",
                        "sourcePaperId": "gate-ee-2020-extractor-test",
                        "sourceQuestionNumber": 1,
                        "sectionId": "ee",
                        "prompt": "Missing page re-crop",
                        "diagramCropPath": "crops/stale-q1.png",
                        "diagrams": [{"page": 99, "box": [100, 100, 300, 300]}],
                        "options": [
                            {
                                "id": "A",
                                "text": "opt A",
                                "diagramCropPath": "crops/stale-opt-A.png",
                                "diagrams": [{"page": 99, "box": [100, 100, 300, 300]}],
                            },
                            {"id": "B", "text": "opt B"},
                        ],
                    }
                ]
            )
            cropped = crop.crop_paper(draft, work_dir=work_dir, out_dir=out_dir)
            q1 = cropped.questions[0]
            self.assertIsNone(q1.diagramCropPath)
            self.assertIsNone(q1.options[0].diagramCropPath)
            self.assertIn("diagram_crop_failed", q1.needsReview)

    def test_review_html_renders_safe_https_diagram_url_and_ignores_unsafe(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            work_dir = tmp_path / "work"
            out_dir = tmp_path / "out"
            self._create_work_dir(work_dir)
            draft = _make_base_draft(
                questions=[
                    {
                        "id": "q1",
                        "sourcePaperId": "gate-ee-2020-extractor-test",
                        "sourceQuestionNumber": 1,
                        "sectionId": "ee",
                        "prompt": "Safe HTTPS diagram",
                        "diagramUrl": "https://files.hodivo.app/q1.png?a=1&b=2",
                        "options": [
                            {
                                "id": "A",
                                "text": "Unsafe JS",
                                "diagramUrl": "javascript:alert(1)",
                            },
                            {
                                "id": "B",
                                "text": "Safe root relative",
                                "diagramUrl": "/assets/q1-b.png",
                            },
                        ],
                    },
                    {
                        "id": "q2",
                        "sourcePaperId": "gate-ee-2020-extractor-test",
                        "sourceQuestionNumber": 2,
                        "sectionId": "ee",
                        "prompt": "Only unsafe URL",
                        "diagramUrl": "javascript:alert(2)",
                        "options": [
                            {"id": "A", "text": "A"},
                            {"id": "B", "text": "B"},
                        ],
                    },
                ]
            )
            html_text = crop.render_review_html(
                draft, work_dir=work_dir, out_dir=out_dir, review_html_path=out_dir / "review.html"
            )
            self.assertIn('src="https://files.hodivo.app/q1.png?a=1&amp;b=2"', html_text)
            self.assertIn('src="/assets/q1-b.png"', html_text)
            self.assertNotIn("javascript:alert", html_text)
            self.assertNotIn('<div class="opt-meta"></div>', html_text)
            self.assertIn(
                '<div class="stat-label">With Diagrams</div><div class="stat-val">1</div>',
                html_text,
            )

    def test_fallback_page_path_rejects_escaping_symlink(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            work_dir = tmp_path / "work"
            out_dir = tmp_path / "out"
            pages_dir = work_dir / "pages"
            pages_dir.mkdir(parents=True)
            out_dir.mkdir(parents=True)
            outside_img = tmp_path / "outside.png"
            Image.new("RGB", (400, 400), (255, 0, 0)).save(outside_img, format="PNG")
            # No manifest.json: fallback path is pages/page-001.png symlinked outside work_dir.
            (pages_dir / "page-001.png").symlink_to(outside_img)

            draft = _make_base_draft(
                questions=[
                    {
                        "id": "q1",
                        "sourcePaperId": "gate-ee-2020-extractor-test",
                        "sourceQuestionNumber": 1,
                        "sectionId": "ee",
                        "prompt": "Symlink escape check",
                        "diagrams": [{"page": 1, "box": [100, 100, 500, 500]}],
                        "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}],
                    }
                ]
            )
            cropped = crop.crop_paper(draft, work_dir=work_dir, out_dir=out_dir)
            q1 = cropped.questions[0]
            self.assertIsNone(q1.diagramCropPath)
            self.assertIn("diagram_crop_failed", q1.needsReview)
            self.assertFalse((out_dir / "crops" / "q1-diagram.png").exists())
            self.assertTrue(any("escapes" in w for w in cropped.warnings))

    def test_crop_output_and_manifest_reject_escaping_symlinks(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            work_dir = tmp_path / "work"
            out_dir = tmp_path / "out"
            self._create_work_dir(work_dir)
            crops_dir = out_dir / "crops"
            crops_dir.mkdir(parents=True)

            # Pre-existing escaping symlink at crop output target must never be overwritten.
            outside_target = tmp_path / "victim.png"
            sentinel = b"KEEP-ME-UNTOUCHED"
            outside_target.write_bytes(sentinel)
            (crops_dir / "q1-diagram.png").symlink_to(outside_target)

            draft = _make_base_draft(
                questions=[
                    {
                        "id": "q1",
                        "sourcePaperId": "gate-ee-2020-extractor-test",
                        "sourceQuestionNumber": 1,
                        "sectionId": "ee",
                        "prompt": "Crop output symlink check",
                        "diagrams": [{"page": 1, "box": [150, 150, 330, 410]}],
                        "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}],
                    }
                ]
            )
            cropped = crop.crop_paper(
                draft, work_dir=work_dir, out_dir=out_dir, image_format="png"
            )
            self.assertIsNone(cropped.questions[0].diagramCropPath)
            self.assertIn("diagram_crop_failed", cropped.questions[0].needsReview)
            self.assertEqual(outside_target.read_bytes(), sentinel)

            # Escaping manifest.json symlink must be rejected before reading.
            outside_manifest = tmp_path / "outside-manifest.json"
            outside_manifest.write_text('{"pages": []}', encoding="utf-8")
            manifest_link = work_dir / "manifest.json"
            manifest_link.unlink()
            manifest_link.symlink_to(outside_manifest)
            with self.assertRaises(ValueError):
                crop._load_page_map(work_dir)

    def test_safe_diagram_url_rejects_encoded_traversal_and_whitespace(self) -> None:
        self.assertIsNone(crop._safe_diagram_url("/%2e%2e/secret"))
        self.assertIsNone(crop._safe_diagram_url("/%252e%252e/secret"))
        self.assertIsNone(crop._safe_diagram_url("https://files.hodivo.app/a b.png"))
        self.assertIsNone(crop._safe_diagram_url("https://files.hodivo.app/%2e%2e/secret.png"))
        self.assertEqual(
            crop._safe_diagram_url("https://files.hodivo.app/q1.png"),
            "https://files.hodivo.app/q1.png",
        )
        self.assertEqual(crop._safe_diagram_url("/assets/q1.png"), "/assets/q1.png")

    def test_load_page_map_ignores_boolean_page_number(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            work_dir = Path(tmp)
            self._create_work_dir(work_dir)
            manifest = json.loads((work_dir / "manifest.json").read_text(encoding="utf-8"))
            manifest["pages"].append(
                {
                    "page": True,
                    "imagePath": "pages/page-001.png",
                    "textPath": "pages/page-001.txt",
                    "widthPx": 1000,
                    "heightPx": 1000,
                    "charCount": 0,
                }
            )
            (work_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
            page_map = crop._load_page_map(work_dir)
            self.assertEqual(list(page_map.keys()), [1])

    def test_cap_image_width_downscales_without_upscaling(self) -> None:
        wide = Image.new("RGB", (2000, 1000), (255, 255, 255))
        capped = crop.cap_image_width(wide, crop.QUESTION_MAX_WIDTH_PX)
        self.assertEqual(capped.size, (1040, 520))
        self.assertEqual(capped.mode, "RGB")

        small = Image.new("RGB", (300, 200), (255, 255, 255))
        unchanged = crop.cap_image_width(small, crop.QUESTION_MAX_WIDTH_PX)
        self.assertEqual(unchanged.size, (300, 200))

        disabled = crop.cap_image_width(wide, 0)
        self.assertEqual(disabled.size, (2000, 1000))

        with self.assertRaises(ValueError):
            crop.cap_image_width(wide, -1)
        with self.assertRaises(ValueError):
            crop.cap_image_width(wide, True)

    def test_encode_lossless_diagram_formats_and_auto(self) -> None:
        img = Image.new("RGB", (240, 180), (255, 255, 255))
        draw = ImageDraw.Draw(img)
        draw.rectangle((20, 20, 220, 160), outline=(0, 0, 0), width=3)
        draw.line((20, 20, 220, 160), fill=(20, 80, 200), width=2)

        png_bytes, png_ext = crop.encode_lossless_diagram(img, "png")
        self.assertEqual(png_ext, "png")
        self.assertTrue(png_bytes.startswith(b"\x89PNG\r\n\x1a\n"))

        webp_bytes, webp_ext = crop.encode_lossless_diagram(img, "webp")
        self.assertEqual(webp_ext, "webp")
        self.assertEqual(webp_bytes[:4], b"RIFF")
        self.assertEqual(webp_bytes[8:12], b"WEBP")

        auto_bytes, auto_ext = crop.encode_lossless_diagram(img, "auto")
        if len(webp_bytes) < len(png_bytes):
            self.assertEqual(auto_ext, "webp")
            self.assertEqual(auto_bytes, webp_bytes)
        else:
            self.assertEqual(auto_ext, "png")
            self.assertEqual(auto_bytes, png_bytes)

        # Near-monochrome (L mode) image encodes cleanly to lossless WebP.
        mono = Image.new("RGB", (120, 80), (255, 255, 255))
        ImageDraw.Draw(mono).line((10, 40, 110, 40), fill=(0, 0, 0), width=2)
        mono_webp, mono_ext = crop.encode_lossless_diagram(mono, "webp")
        self.assertEqual(mono_ext, "webp")
        self.assertEqual(mono_webp[:4], b"RIFF")
        self.assertEqual(mono_webp[8:12], b"WEBP")

    def test_crop_paper_webp_width_caps_review_kb_and_symlink_guard(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            work_dir = tmp_path / "work"
            out_dir = tmp_path / "out"
            pages_dir = work_dir / "pages"
            pages_dir.mkdir(parents=True)

            # High-res synthetic page (2400x1200) to verify width caps for question & option crops.
            big = Image.new("RGB", (2400, 1200), (255, 255, 255))
            draw = ImageDraw.Draw(big)
            draw.rectangle((100, 100, 2200, 500), outline=(0, 0, 0), width=4)
            draw.rectangle((100, 650, 1600, 1050), outline=(220, 30, 30), width=4)
            big.save(pages_dir / "page-001.png", format="PNG")

            sid = "gate-ee-2020-extractor-test"
            draft = _make_base_draft(
                source_paper_id=sid,
                questions=[
                    {
                        "id": f"{sid}-q1",
                        "sourcePaperId": sid,
                        "sourceQuestionNumber": 1,
                        "sectionId": "ee",
                        "prompt": "HiDPI width cap and WebP test",
                        "diagrams": [{"page": 1, "box": [50, 20, 460, 960], "alt": "Wide fig"}],
                        "options": [
                            {
                                "id": "A",
                                "text": "",
                                "diagrams": [{"page": 1, "box": [520, 20, 900, 700]}],
                            },
                            {"id": "B", "text": "Plain"},
                        ],
                    }
                ],
            )

            with self.assertRaises(ValueError):
                crop.crop_paper(draft, work_dir=work_dir, out_dir=out_dir, max_question_width=-1)
            with self.assertRaises(ValueError):
                crop.crop_paper(draft, work_dir=work_dir, out_dir=out_dir, max_option_width=-1)
            with self.assertRaises(ValueError):
                crop.crop_paper(draft, work_dir=work_dir, out_dir=out_dir, max_question_width=True)

            cropped = crop.crop_paper(
                draft,
                work_dir=work_dir,
                out_dir=out_dir,
                image_format="webp",
            )
            q1 = cropped.questions[0]
            self.assertEqual(q1.diagramCropPath, "crops/q1-diagram.webp")
            self.assertEqual(q1.options[0].diagramCropPath, "crops/q1-opt-A.webp")

            q_bytes = (out_dir / "crops" / "q1-diagram.webp").read_bytes()
            self.assertEqual(q_bytes[:4], b"RIFF")
            self.assertEqual(q_bytes[8:12], b"WEBP")
            with Image.open(out_dir / "crops" / "q1-diagram.webp") as q_img:
                self.assertEqual(q_img.width, crop.QUESTION_MAX_WIDTH_PX)
            with Image.open(out_dir / "crops" / "q1-opt-A.webp") as opt_img:
                self.assertEqual(opt_img.width, crop.OPTION_MAX_WIDTH_PX)

            html_text = crop.render_review_html(
                cropped, work_dir=work_dir, out_dir=out_dir, review_html_path=out_dir / "review.html"
            )
            self.assertIn("KB · WEBP", html_text)
            total_bytes = (
                (out_dir / "crops" / "q1-diagram.webp").stat().st_size
                + (out_dir / "crops" / "q1-opt-A.webp").stat().st_size
            )
            self.assertIn(f"{total_bytes / 1024.0:.1f} KB", html_text)

            # Auto mode writes matching valid extension in cropped.json.
            auto_out = tmp_path / "auto-out"
            auto_cropped = crop.crop_paper(
                draft, work_dir=work_dir, out_dir=auto_out, image_format="auto"
            )
            auto_rel = auto_cropped.questions[0].diagramCropPath
            self.assertIsNotNone(auto_rel)
            assert auto_rel is not None
            self.assertTrue(auto_rel.endswith((".png", ".webp")))
            self.assertTrue((auto_out / auto_rel).is_file())

            # Escaping symlink at .webp target must be rejected without writing outside.
            sym_out = tmp_path / "sym-out"
            (sym_out / "crops").mkdir(parents=True)
            victim = tmp_path / "victim.webp"
            sentinel = b"UNTOUCHED-WEBP"
            victim.write_bytes(sentinel)
            (sym_out / "crops" / "q1-diagram.webp").symlink_to(victim)
            sym_cropped = crop.crop_paper(
                draft, work_dir=work_dir, out_dir=sym_out, image_format="webp"
            )
            self.assertIsNone(sym_cropped.questions[0].diagramCropPath)
            self.assertIn("diagram_crop_failed", sym_cropped.questions[0].needsReview)
            self.assertEqual(victim.read_bytes(), sentinel)

    def test_review_html_formats_or_answer_label(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            work_dir = tmp_path / "work"
            out_dir = tmp_path / "out"
            self._create_work_dir(work_dir)
            sid = "gate-ee-2020-extractor-test"
            draft = _make_base_draft(
                source_paper_id=sid,
                questions=[
                    {
                        "id": f"{sid}-q1",
                        "sourcePaperId": sid,
                        "sourceQuestionNumber": 1,
                        "sectionId": "ee",
                        "questionType": "single-choice",
                        "prompt": "OR answer label check",
                        "options": [
                            {"id": "a", "text": "Opt A"},
                            {"id": "b", "text": "Opt B"},
                            {"id": "d", "text": "Opt D"},
                        ],
                        "answerMatchMode": "any",
                        "correctOptionId": None,
                        "correctOptionIds": ["a", "d"],
                        "answerSource": "official_final",
                    }
                ],
            )
            html_text = crop.render_review_html(
                draft,
                work_dir=work_dir,
                out_dir=out_dir,
                review_html_path=out_dir / "review.html",
            )
            self.assertIn("Answer: A OR D", html_text)
            self.assertNotIn("Answer: Unset", html_text)

    def test_review_html_renders_nat_badge_without_empty_options_grid(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            work_dir = tmp_path / "work"
            out_dir = tmp_path / "out"
            self._create_work_dir(work_dir)
            sid = "gate-ee-2020-extractor-test"
            draft = _make_base_draft(
                source_paper_id=sid,
                questions=[
                    {
                        "id": f"{sid}-q1",
                        "sourcePaperId": sid,
                        "sourceQuestionNumber": 1,
                        "sectionId": "ee",
                        "questionType": "nat",
                        "prompt": "Find the voltage <V>.",
                        "options": [],
                        "natMin": 13.8,
                        "natMax": 14.2,
                        "answerSource": "official_final",
                    },
                    {
                        "id": f"{sid}-q2",
                        "sourcePaperId": sid,
                        "sourceQuestionNumber": 2,
                        "sectionId": "ee",
                        "questionType": "nat",
                        "prompt": "Exact integer answer.",
                        "options": [],
                        "natMin": 42.0,
                        "natMax": 42.0,
                        "answerSource": "official_final",
                    },
                ],
            )
            html_text = crop.render_review_html(
                draft,
                work_dir=work_dir,
                out_dir=out_dir,
                review_html_path=out_dir / "review.html",
            )
            self.assertIn("Accepted range: 13.8 to 14.2", html_text)
            self.assertIn("Accepted value: 42", html_text)
            self.assertIn("Find the voltage &lt;V&gt;.", html_text)
            self.assertNotIn('<div class="options-grid"></div>', html_text)


if __name__ == "__main__":
    unittest.main()
