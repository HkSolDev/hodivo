"""Crop diagram regions to lossless PNG/WebP images and generate a self-contained review.html."""

from __future__ import annotations

import argparse
import hashlib
import html
import io
import json
import math
import os
import re
import sys
from pathlib import Path, PurePosixPath
from typing import Any, Literal
from urllib.parse import unquote, urlsplit

from PIL import Image, ImageChops

try:
    from .render import flatten_to_white_rgb
    from .schema import DiagramBox, DraftPaper, dump_clean_draft
except ImportError:
    _THIS_DIR = str(Path(__file__).resolve().parent)
    if _THIS_DIR not in sys.path:
        sys.path.insert(0, _THIS_DIR)
    from render import flatten_to_white_rgb
    from schema import DiagramBox, DraftPaper, dump_clean_draft

MIN_CROP_DIM_PX = 8
DEFAULT_QUIET_MARGIN_PX = 8
DEFAULT_WHITE_THRESHOLD = 245
DEFAULT_STITCH_GAP_PX = 12
QUESTION_MAX_WIDTH_PX = 1040
OPTION_MAX_WIDTH_PX = 640

DiagramFormat = Literal["png", "webp", "auto"]
DiagramExt = Literal["png", "webp"]
_VALID_DIAGRAM_FORMATS: frozenset[str] = frozenset({"png", "webp", "auto"})


def sanitize_slug(value: str) -> str:
    """Sanitize an identifier for safe use in crop filenames."""
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", value).strip("-_")
    return slug or "opt"


def _add_flag(flags: list[str], flag: str) -> list[str]:
    if flag in flags:
        return flags
    return [*flags, flag]


def crop_box(
    page_image: Image.Image,
    diagram: DiagramBox,
    quiet_margin_px: int = DEFAULT_QUIET_MARGIN_PX,
    white_threshold: int = DEFAULT_WHITE_THRESHOLD,
) -> tuple[Image.Image, bool]:
    """Crop a single normalized DiagramBox from page_image.

    Returns (cropped_rgb_image, is_blank_white).
    """
    rgb = flatten_to_white_rgb(page_image)
    width, height = rgb.size
    ymin, xmin, ymax, xmax = diagram.box

    left = math.floor(xmin * width / 1000.0) - diagram.paddingPx
    top = math.floor(ymin * height / 1000.0) - diagram.paddingPx
    right = math.ceil(xmax * width / 1000.0) + diagram.paddingPx
    bottom = math.ceil(ymax * height / 1000.0) + diagram.paddingPx

    left = max(0, min(width, left))
    top = max(0, min(height, top))
    right = max(0, min(width, right))
    bottom = max(0, min(height, bottom))

    if right - left < MIN_CROP_DIM_PX or bottom - top < MIN_CROP_DIM_PX:
        raise ValueError(
            f"Degenerate crop on page {diagram.page} box={diagram.box}: "
            f"{right - left}x{bottom - top}px (minimum {MIN_CROP_DIM_PX}px)"
        )

    region = rgb.crop((left, top, right, bottom))
    if not diagram.autoTrim:
        return region, False

    white_bg = Image.new("RGB", region.size, (255, 255, 255))
    diff = ImageChops.difference(region, white_bg)
    red, green, blue = diff.split()
    max_diff = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    cutoff = max(0, 255 - white_threshold)
    mask = max_diff.point(lambda value: 255 if value > cutoff else 0)
    bbox = mask.getbbox()
    if bbox is None:
        return region, True

    trimmed = region.crop(bbox)
    canvas = Image.new(
        "RGB",
        (trimmed.width + 2 * quiet_margin_px, trimmed.height + 2 * quiet_margin_px),
        (255, 255, 255),
    )
    canvas.paste(trimmed, (quiet_margin_px, quiet_margin_px))
    return canvas, False


def stitch_vertical(
    images: list[Image.Image],
    gap_px: int = DEFAULT_STITCH_GAP_PX,
) -> Image.Image:
    """Vertically stitch RGB images centered on a pure white canvas."""
    if not images:
        raise ValueError("Cannot stitch an empty list of images")
    if len(images) == 1:
        return flatten_to_white_rgb(images[0])

    rgb_images = [flatten_to_white_rgb(img) for img in images]
    canvas_width = max(img.width for img in rgb_images)
    canvas_height = sum(img.height for img in rgb_images) + gap_px * (len(rgb_images) - 1)
    canvas = Image.new("RGB", (canvas_width, canvas_height), (255, 255, 255))

    y_offset = 0
    for img in rgb_images:
        x_offset = (canvas_width - img.width) // 2
        canvas.paste(img, (x_offset, y_offset))
        y_offset += img.height + gap_px
    return canvas


def optimize_lossless_mode(image: Image.Image) -> Image.Image:
    """Convert near-monochrome RGB image (max channel diff <= 2) to 8-bit grayscale L."""
    rgb = flatten_to_white_rgb(image)
    red, green, blue = rgb.split()
    rg_max = ImageChops.difference(red, green).getextrema()[1]
    rb_max = ImageChops.difference(red, blue).getextrema()[1]
    gb_max = ImageChops.difference(green, blue).getextrema()[1]
    if max(rg_max, rb_max, gb_max) <= 2:
        return rgb.convert("L")
    return rgb


def _validate_max_width(max_width: int, label: str = "max_width") -> None:
    if isinstance(max_width, bool) or not isinstance(max_width, int) or max_width < 0:
        raise ValueError(f"{label} must be a non-negative integer, got {max_width!r}")


def cap_image_width(image: Image.Image, max_width: int) -> Image.Image:
    """Downscale image proportionally to max_width using LANCZOS (never upscales)."""
    _validate_max_width(max_width, "max_width")
    rgb = flatten_to_white_rgb(image)
    if max_width == 0 or rgb.width <= max_width:
        return rgb
    new_height = max(1, round(rgb.height * (max_width / rgb.width)))
    return rgb.resize((max_width, new_height), Image.Resampling.LANCZOS)


def encode_lossless_diagram(
    image: Image.Image,
    image_format: DiagramFormat = "auto",
) -> tuple[bytes, DiagramExt]:
    """Encode an image as lossless PNG, lossless WebP, or the strictly smaller of both."""
    if image_format not in _VALID_DIAGRAM_FORMATS:
        raise ValueError(
            f"Unsupported image format '{image_format}'. Expected one of: auto, png, webp."
        )

    optimized = optimize_lossless_mode(image)

    def _encode_png() -> bytes:
        buf = io.BytesIO()
        optimized.save(buf, format="PNG", optimize=True, compress_level=9)
        return buf.getvalue()

    def _encode_webp() -> bytes:
        webp_image = optimized.convert("RGB") if optimized.mode == "L" else optimized
        buf = io.BytesIO()
        webp_image.save(buf, format="WEBP", lossless=True, method=6)
        return buf.getvalue()

    if image_format == "png":
        return _encode_png(), "png"
    if image_format == "webp":
        return _encode_webp(), "webp"

    png_bytes = _encode_png()
    webp_bytes = _encode_webp()
    if len(webp_bytes) < len(png_bytes):
        return webp_bytes, "webp"
    return png_bytes, "png"


def save_lossless_png(image: Image.Image, path: Path) -> Image.Image:
    """Optimize mode safely and write a maximum-compression lossless PNG."""
    path.parent.mkdir(parents=True, exist_ok=True)
    optimized = optimize_lossless_mode(image)
    optimized.save(path, format="PNG", optimize=True, compress_level=9)
    return optimized


def _resolve_confined_path(base_dir: Path, raw_rel_path: str) -> Path:
    """Resolve a relative path and verify it stays strictly inside base_dir."""
    trimmed = raw_rel_path.strip()
    if not trimmed:
        raise ValueError("Relative path must not be empty")
    if "\x00" in trimmed:
        raise ValueError("Relative path must not contain null bytes")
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


def _safe_diagram_url(raw_url: str | None) -> str | None:
    """Return a sanitized https:// (credential-free) or root-relative / URL, else None."""
    if not raw_url:
        return None
    trimmed = raw_url.strip()
    if not trimmed or any(ch.isspace() or ord(ch) < 32 for ch in trimmed):
        return None

    parsed = urlsplit(trimmed)
    decoded_path = parsed.path
    while True:
        next_decoded = unquote(decoded_path)
        if next_decoded == decoded_path:
            break
        decoded_path = next_decoded
    normalized_decoded_path = decoded_path.replace("\\", "/")

    if trimmed.startswith("/"):
        if trimmed.startswith("//") or "\\" in trimmed or parsed.scheme or parsed.netloc:
            return None
        if ".." in PurePosixPath(normalized_decoded_path).parts:
            return None
        return trimmed

    if (
        parsed.scheme.lower() == "https"
        and parsed.hostname
        and parsed.username is None
        and parsed.password is None
    ):
        if ".." in PurePosixPath(normalized_decoded_path).parts:
            return None
        return trimmed
    return None


def _disambiguate_option_slug(option_id: str, used_lower_slugs: set[str]) -> str:
    """Build a collision-free filename slug per question (case-insensitive)."""
    base_slug = sanitize_slug(option_id)
    slug = base_slug
    if slug.lower() in used_lower_slugs:
        suffix = hashlib.sha256(option_id.encode("utf-8")).hexdigest()[:8]
        slug = f"{base_slug}-{suffix}"
    used_lower_slugs.add(slug.lower())
    return slug


def _load_page_map(work_dir: Path) -> dict[int, Path]:
    raw_manifest = work_dir / "manifest.json"
    page_map: dict[int, Path] = {}
    if raw_manifest.exists() or raw_manifest.is_symlink():
        manifest_path = _resolve_confined_path(work_dir, "manifest.json")
        if not manifest_path.is_file():
            return page_map
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        for entry in manifest.get("pages", []):
            page_num = entry.get("page")
            image_path = entry.get("imagePath")
            if (
                isinstance(page_num, int)
                and not isinstance(page_num, bool)
                and isinstance(image_path, str)
            ):
                page_map[page_num] = _resolve_confined_path(work_dir, image_path)
    return page_map


def _resolve_page_path(page_num: int, work_dir: Path, page_map: dict[int, Path]) -> Path:
    if page_num in page_map:
        return page_map[page_num]
    return _resolve_confined_path(work_dir, f"pages/page-{page_num:03d}.png")


def _relative_posix(target: Path, base_dir: Path) -> str:
    return os.path.relpath(target.resolve(), base_dir.resolve()).replace(os.sep, "/")


def _build_diagram_bytes(
    diagrams: list[DiagramBox],
    work_dir: Path,
    page_map: dict[int, Path],
    page_cache: dict[int, Image.Image],
    max_width: int,
    image_format: DiagramFormat,
) -> tuple[bytes, DiagramExt, list[str]]:
    """Crop, stitch, cap width, and losslessly encode one or more DiagramBox entries."""
    flags: list[str] = []
    cropped_parts: list[Image.Image] = []
    for diagram in diagrams:
        if diagram.page not in page_cache:
            page_path = _resolve_page_path(diagram.page, work_dir, page_map)
            if not page_path.is_file():
                raise FileNotFoundError(
                    f"Page image not found for page {diagram.page}: {page_path}"
                )
            with Image.open(page_path) as loaded:
                page_cache[diagram.page] = flatten_to_white_rgb(loaded)
        part, is_blank = crop_box(page_cache[diagram.page], diagram)
        if is_blank:
            flags = _add_flag(flags, "blank_diagram_crop")
        cropped_parts.append(part)

    if len(cropped_parts) > 1:
        combined = stitch_vertical(cropped_parts, gap_px=DEFAULT_STITCH_GAP_PX)
        flags = _add_flag(flags, "multi_figure_stitched")
    else:
        combined = cropped_parts[0]

    capped = cap_image_width(combined, max_width)
    payload, ext = encode_lossless_diagram(capped, image_format=image_format)
    return payload, ext, flags


def crop_paper(
    draft: DraftPaper,
    work_dir: Path,
    out_dir: Path,
    *,
    image_format: DiagramFormat = "auto",
    max_question_width: int = QUESTION_MAX_WIDTH_PX,
    max_option_width: int = OPTION_MAX_WIDTH_PX,
) -> DraftPaper:
    """Crop all question and option diagrams into out_dir/crops and return updated DraftPaper."""
    if image_format not in _VALID_DIAGRAM_FORMATS:
        raise ValueError(
            f"Unsupported image format '{image_format}'. Expected one of: auto, png, webp."
        )
    _validate_max_width(max_question_width, "max_question_width")
    _validate_max_width(max_option_width, "max_option_width")

    page_map = _load_page_map(work_dir)
    page_cache: dict[int, Image.Image] = {}
    updated_questions = []
    warnings = list(draft.warnings)

    for question in draft.questions:
        q_flags = list(question.needsReview)
        q_crop_rel = question.diagramCropPath
        q_alt = question.diagramAlt

        if question.diagrams:
            try:
                payload, ext, new_flags = _build_diagram_bytes(
                    question.diagrams,
                    work_dir,
                    page_map,
                    page_cache,
                    max_width=max_question_width,
                    image_format=image_format,
                )
                q_rel = f"crops/q{question.sourceQuestionNumber}-diagram.{ext}"
                _resolve_confined_path(out_dir, "crops")
                q_out_path = _resolve_confined_path(out_dir, q_rel)
                q_out_path.parent.mkdir(parents=True, exist_ok=True)
                q_out_path.write_bytes(payload)
                q_crop_rel = q_rel
                if not q_alt and question.diagrams[0].alt:
                    q_alt = question.diagrams[0].alt
                for flag in new_flags:
                    q_flags = _add_flag(q_flags, flag)
            except (FileNotFoundError, ValueError) as exc:
                q_crop_rel = None
                q_flags = _add_flag(q_flags, "diagram_crop_failed")
                warnings.append(f"Q{question.sourceQuestionNumber}: {exc}")

        used_option_slugs: set[str] = set()
        updated_options = []
        for option in question.options:
            if not option.diagrams:
                updated_options.append(option)
                continue

            opt_slug = _disambiguate_option_slug(option.id, used_option_slugs)
            opt_crop_rel = option.diagramCropPath
            opt_alt = option.diagramAlt
            try:
                payload, ext, new_flags = _build_diagram_bytes(
                    option.diagrams,
                    work_dir,
                    page_map,
                    page_cache,
                    max_width=max_option_width,
                    image_format=image_format,
                )
                opt_rel = f"crops/q{question.sourceQuestionNumber}-opt-{opt_slug}.{ext}"
                _resolve_confined_path(out_dir, "crops")
                opt_out_path = _resolve_confined_path(out_dir, opt_rel)
                opt_out_path.parent.mkdir(parents=True, exist_ok=True)
                opt_out_path.write_bytes(payload)
                opt_crop_rel = opt_rel
                if not opt_alt and option.diagrams[0].alt:
                    opt_alt = option.diagrams[0].alt
                for flag in new_flags:
                    q_flags = _add_flag(q_flags, flag)
            except (FileNotFoundError, ValueError) as exc:
                opt_crop_rel = None
                q_flags = _add_flag(q_flags, "diagram_crop_failed")
                warnings.append(
                    f"Q{question.sourceQuestionNumber} option {option.id}: {exc}"
                )

            updated_options.append(
                option.model_copy(
                    update={
                        "diagramCropPath": opt_crop_rel,
                        "diagramAlt": opt_alt,
                    }
                )
            )

        updated_questions.append(
            question.model_copy(
                update={
                    "diagramCropPath": q_crop_rel,
                    "diagramAlt": q_alt,
                    "options": updated_options,
                    "needsReview": q_flags,
                }
            )
        )

    return draft.model_copy(update={"questions": updated_questions, "warnings": warnings})


def _escape(value: Any) -> str:
    return html.escape("" if value is None else str(value), quote=True)


def _format_nat_number(value: float) -> str:
    if float(value).is_integer():
        return str(int(value))
    return str(value)


def _format_answer_label(question: Any) -> str:
    if question.questionType == "nat":
        nat_min = getattr(question, "natMin", None)
        nat_max = getattr(question, "natMax", None)
        if nat_min is not None and nat_max is not None:
            if nat_min == nat_max:
                return _format_nat_number(nat_min)
            return f"{_format_nat_number(nat_min)} to {_format_nat_number(nat_max)}"
        return "Unset"
    if question.questionType == "multi-select":
        if question.correctOptionIds:
            return ", ".join(question.correctOptionIds)
        return "Unset"
    if getattr(question, "answerMatchMode", "exact") == "any":
        if question.correctOptionIds:
            return " OR ".join(opt.upper() for opt in question.correctOptionIds)
        return "Unset"
    return question.correctOptionId or "Unset"


def _format_kb(size_bytes: int) -> str:
    return f"{size_bytes / 1024.0:.1f} KB"


def _format_size_badge(size_bytes: int | None, ext_label: str | None) -> str:
    if size_bytes is None:
        return ""
    text = f"{_format_kb(size_bytes)} · {ext_label}" if ext_label else _format_kb(size_bytes)
    return f' <span class="badge badge-size">{_escape(text)}</span>'


def _resolve_render_asset(
    diagram_crop_path: str | None,
    diagram_url: str | None,
    out_dir: Path,
    review_dir: Path,
) -> tuple[str | None, int | None, str | None]:
    if diagram_crop_path:
        confined = _resolve_confined_path(out_dir, diagram_crop_path)
        size_bytes = confined.stat().st_size if confined.is_file() else None
        ext_label = confined.suffix.lstrip(".").upper() or None
        return _relative_posix(confined, review_dir), size_bytes, ext_label
    return _safe_diagram_url(diagram_url), None, None


def render_review_html(
    paper: DraftPaper,
    work_dir: Path,
    out_dir: Path,
    review_html_path: Path,
) -> str:
    """Build a self-contained HTML review sheet with escaped content and filters."""
    page_map = _load_page_map(work_dir)
    review_dir = review_html_path.parent

    total_importable = len(paper.questions)
    with_diagrams = 0
    total_diagram_bytes = 0
    question_cards: list[str] = []

    for q in paper.questions:
        q_img_src, q_size_bytes, q_ext_label = _resolve_render_asset(
            q.diagramCropPath, q.diagramUrl, out_dir, review_dir
        )
        if q_size_bytes is not None:
            total_diagram_bytes += q_size_bytes
        q_diag_html = ""
        if q_img_src:
            alt_text = q.diagramAlt or f"Question {q.sourceQuestionNumber} diagram"
            size_badge = _format_size_badge(q_size_bytes, q_ext_label)
            page_link = ""
            if q.diagrams:
                page_path = _resolve_page_path(q.diagrams[0].page, work_dir, page_map)
                page_href = _relative_posix(page_path, review_dir)
                page_link = (
                    f' <a class="page-link" href="{_escape(page_href)}" target="_blank" '
                    f'rel="noopener noreferrer">Open source page {_escape(q.diagrams[0].page)}</a>'
                )
            q_diag_html = (
                f'<figure class="diagram-box">'
                f'<img src="{_escape(q_img_src)}" alt="{_escape(alt_text)}" loading="lazy">'
                f"<figcaption>{_escape(alt_text)}{size_badge}{page_link}</figcaption>"
                f"</figure>"
            )

        correct_ids = set(q.correctOptionIds or [])
        if q.correctOptionId:
            correct_ids.add(q.correctOptionId)

        has_opt_diag = False
        option_items: list[str] = []
        for opt in q.options:
            is_correct = opt.id in correct_ids
            opt_cls = "option option-correct" if is_correct else "option"
            opt_img_src, opt_size_bytes, opt_ext_label = _resolve_render_asset(
                opt.diagramCropPath, opt.diagramUrl, out_dir, review_dir
            )
            if opt_size_bytes is not None:
                total_diagram_bytes += opt_size_bytes
            opt_diag_html = ""
            if opt_img_src:
                has_opt_diag = True
                opt_alt = opt.diagramAlt or f"Q{q.sourceQuestionNumber} option {opt.id}"
                opt_size_badge = _format_size_badge(opt_size_bytes, opt_ext_label)
                opt_page_link = ""
                if opt.diagrams:
                    opt_page = _resolve_page_path(opt.diagrams[0].page, work_dir, page_map)
                    opt_href = _relative_posix(opt_page, review_dir)
                    opt_page_link = (
                        f' <a class="page-link" href="{_escape(opt_href)}" target="_blank" '
                        f'rel="noopener noreferrer">p.{_escape(opt.diagrams[0].page)}</a>'
                    )
                opt_meta_inner = f"{opt_size_badge}{opt_page_link}".strip()
                opt_meta_html = (
                    f'<div class="opt-meta">{opt_meta_inner}</div>' if opt_meta_inner else ""
                )
                opt_diag_html = (
                    f'<div class="opt-diagram">'
                    f'<img src="{_escape(opt_img_src)}" alt="{_escape(opt_alt)}" loading="lazy">'
                    f"{opt_meta_html}</div>"
                )
            opt_text_html = (
                f'<span class="opt-text">{_escape(opt.text)}</span>' if opt.text.strip() else ""
            )
            option_items.append(
                f'<div class="{opt_cls}">'
                f'<span class="opt-id">{_escape(opt.id)}</span>'
                f'<div class="opt-body">{opt_text_html}{opt_diag_html}</div>'
                f"</div>"
            )

        has_diag = bool(q_img_src or has_opt_diag)
        if has_diag:
            with_diagrams += 1
        has_review = bool(q.needsReview)
        source_badge_cls = f"badge-source badge-{_escape(q.answerSource)}"
        review_badges = "".join(
            f'<span class="badge badge-warn">{_escape(flag)}</span>' for flag in q.needsReview
        )

        topic_label = f" / {_escape(q.topicId)}" if q.topicId else ""
        explanation_html = (
            f'<p class="explanation"><strong>Explanation:</strong> {_escape(q.explanation)}</p>'
            if q.explanation.strip()
            else ""
        )

        if q.questionType == "nat":
            nat_min = getattr(q, "natMin", None)
            nat_max = getattr(q, "natMax", None)
            answer_prefix = (
                "Accepted value"
                if nat_min is not None and nat_min == nat_max
                else "Accepted range"
            )
            options_html = ""
        else:
            answer_prefix = "Answer"
            options_html = f'<div class="options-grid">{"".join(option_items)}</div>'

        question_cards.append(
            f'<article class="card" data-needs-review="{"true" if has_review else "false"}" '
            f'data-has-diagram="{"true" if has_diag else "false"}">'
            f'<header class="card-head">'
            f'<div class="card-title">'
            f'<strong>Q{_escape(q.sourceQuestionNumber)}</strong>'
            f'<span class="meta">{_escape(q.sectionId)}{topic_label} · {_escape(q.questionType)}</span>'
            f"</div>"
            f'<div class="card-badges">'
            f'<span class="badge badge-answer">{_escape(answer_prefix)}: {_escape(_format_answer_label(q))}</span>'
            f'<span class="badge {source_badge_cls}">{_escape(q.answerSource)}</span>'
            f"{review_badges}"
            f"</div>"
            f"</header>"
            f'<p class="prompt">{_escape(q.prompt)}</p>'
            f"{q_diag_html}"
            f"{options_html}"
            f"{explanation_html}"
            f"</article>"
        )

    needs_review_count = sum(1 for q in paper.questions if q.needsReview)
    excluded_count = len(paper.excludedQuestions)

    warning_items = "".join(f"<li>{_escape(msg)}</li>" for msg in paper.warnings)
    warnings_html = (
        f'<section class="warnings"><h2>Paper Warnings ({len(paper.warnings)})</h2>'
        f"<ul>{warning_items}</ul></section>"
        if paper.warnings
        else ""
    )

    excluded_rows: list[str] = []
    for ex in paper.excludedQuestions:
        page_cell = f"p.{_escape(ex.page)}" if ex.page is not None else "—"
        qtype_cell = _escape(ex.questionType or "—")
        excluded_rows.append(
            "<tr>"
            f"<td>Q{_escape(ex.sourceQuestionNumber)}</td>"
            f'<td><span class="badge badge-excl">{_escape(ex.reason)}</span></td>'
            f"<td>{qtype_cell}</td>"
            f"<td>{page_cell}</td>"
            f"<td>{_escape(ex.prompt)}</td>"
            f"<td>{_escape(ex.notes)}</td>"
            "</tr>"
        )

    excluded_table_html = (
        '<table class="excluded-table">'
        "<thead><tr><th>Question</th><th>Reason</th><th>Type</th>"
        "<th>Page</th><th>Prompt</th><th>Notes</th></tr></thead>"
        f'<tbody>{"".join(excluded_rows)}</tbody></table>'
        if excluded_rows
        else '<p class="empty-note">No excluded questions.</p>'
    )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Extractor Review — {_escape(paper.sourcePaper.title)}</title>
  <style>
    :root {{
      color-scheme: light;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: #f6f7f9;
      color: #16181d;
    }}
    body {{ margin: 0; padding: 24px; max-width: 1120px; margin-inline: auto; }}
    h1 {{ margin: 0 0 6px; font-size: 1.5rem; }}
    .subtitle {{ color: #4f5664; margin: 0 0 18px; font-size: 0.95rem; }}
    .summary {{
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 12px;
      margin-bottom: 18px;
    }}
    .stat {{ background: #fff; border: 1px solid #dde2e8; border-radius: 10px; padding: 12px 14px; }}
    .stat-label {{ font-size: 0.8rem; color: #5b6372; text-transform: uppercase; letter-spacing: 0.04em; }}
    .stat-val {{ font-size: 1.45rem; font-weight: 700; margin-top: 2px; }}
    .filters {{ display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 18px; }}
    .filter-btn {{
      border: 1px solid #cfd6df;
      background: #fff;
      color: #16181d;
      padding: 8px 14px;
      border-radius: 999px;
      font-weight: 600;
      font-size: 0.88rem;
      cursor: pointer;
    }}
    .filter-btn.active {{ background: #16181d; color: #fff; border-color: #16181d; }}
    .warnings {{
      background: #fff7e6;
      border: 1px solid #f0c36d;
      border-radius: 10px;
      padding: 12px 16px;
      margin-bottom: 18px;
    }}
    .warnings h2 {{ margin: 0 0 8px; font-size: 1rem; }}
    .warnings ul {{ margin: 0; padding-left: 18px; font-size: 0.9rem; }}
    .card {{
      background: #fff;
      border: 1px solid #dde2e8;
      border-radius: 10px;
      padding: 16px;
      margin-bottom: 14px;
    }}
    .card-head {{ display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }}
    .card-title {{ display: flex; align-items: baseline; gap: 10px; }}
    .meta {{ font-size: 0.85rem; color: #5b6372; }}
    .card-badges {{ display: flex; flex-wrap: wrap; gap: 6px; }}
    .badge {{
      display: inline-block;
      font-size: 0.78rem;
      font-weight: 600;
      padding: 3px 8px;
      border-radius: 999px;
      background: #eef1f5;
      color: #27303f;
    }}
    .badge-answer {{ background: #e8f1ff; color: #1648a0; }}
    .badge-official_final {{ background: #e6f6ec; color: #156235; }}
    .badge-official_provisional {{ background: #fff3d6; color: #8a5a00; }}
    .badge-derived {{ background: #eef1f5; color: #475061; }}
    .badge-warn {{ background: #fdecec; color: #a12626; }}
    .badge-excl {{ background: #f2e8ff; color: #5b2499; }}
    .badge-size {{ background: #f1f4f8; color: #364152; border: 1px solid #d7dfe9; }}
    .opt-meta {{ margin-top: 4px; font-size: 0.78rem; color: #5b6372; }}
    .prompt {{ white-space: pre-wrap; margin: 0 0 12px; line-height: 1.5; }}
    .diagram-box {{ margin: 0 0 14px; padding: 10px; background: #fff; border: 1px solid #e5e9ef; border-radius: 8px; }}
    .diagram-box img {{ max-width: 100%; height: auto; display: block; }}
    .diagram-box figcaption {{ margin-top: 6px; font-size: 0.82rem; color: #5b6372; }}
    .page-link {{ color: #1648a0; text-decoration: none; font-weight: 600; margin-left: 6px; }}
    .options-grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }}
    .option {{
      display: flex;
      gap: 10px;
      align-items: flex-start;
      border: 1px solid #dde2e8;
      border-radius: 8px;
      padding: 10px;
      background: #fafbfc;
    }}
    .option-correct {{ border-color: #2f855a; background: #f1faf5; }}
    .opt-id {{ font-weight: 700; min-width: 22px; }}
    .opt-body {{ display: flex; flex-direction: column; gap: 6px; width: 100%; }}
    .opt-text {{ white-space: pre-wrap; line-height: 1.4; }}
    .opt-diagram img {{ max-width: 100%; height: auto; border: 1px solid #e5e9ef; background: #fff; border-radius: 4px; }}
    .explanation {{ margin: 12px 0 0; font-size: 0.9rem; color: #363e4d; white-space: pre-wrap; }}
    #excluded-section {{
      background: #fff;
      border: 1px solid #dde2e8;
      border-radius: 10px;
      padding: 16px;
      margin-top: 18px;
    }}
    #excluded-section h2 {{ margin: 0 0 10px; font-size: 1.1rem; }}
    .excluded-table {{ width: 100%; border-collapse: collapse; font-size: 0.88rem; }}
    .excluded-table th, .excluded-table td {{
      text-align: left;
      border-bottom: 1px solid #e5e9ef;
      padding: 8px;
      vertical-align: top;
    }}
    .empty-note {{ color: #5b6372; margin: 0; }}
    .hidden {{ display: none !important; }}
  </style>
</head>
<body>
  <header>
    <h1>{_escape(paper.sourcePaper.title)}</h1>
    <p class="subtitle">
      {_escape(paper.exam.examName)} · <code>{_escape(paper.sourcePaper.sourcePaperId)}</code> ·
      schema v{_escape(paper.schemaVersion)}
    </p>
  </header>

  <section class="summary" aria-label="Summary counts">
    <div class="stat"><div class="stat-label">Importable</div><div class="stat-val">{total_importable}</div></div>
    <div class="stat"><div class="stat-label">With Diagrams</div><div class="stat-val">{with_diagrams}</div></div>
    <div class="stat"><div class="stat-label">Needs Review</div><div class="stat-val">{needs_review_count}</div></div>
    <div class="stat"><div class="stat-label">Excluded</div><div class="stat-val">{excluded_count}</div></div>
    <div class="stat"><div class="stat-label">Diagram Size</div><div class="stat-val">{_escape(_format_kb(total_diagram_bytes))}</div></div>
  </section>

  <nav class="filters" aria-label="Question filters">
    <button type="button" class="filter-btn active" data-filter="all">All</button>
    <button type="button" class="filter-btn" data-filter="needs-review">Needs Review</button>
    <button type="button" class="filter-btn" data-filter="with-diagrams">With Diagrams</button>
    <button type="button" class="filter-btn" data-filter="excluded">Excluded</button>
  </nav>

  {warnings_html}

  <section id="questions-section">
    {"".join(question_cards) if question_cards else '<p class="empty-note">No importable questions.</p>'}
  </section>

  <section id="excluded-section">
    <h2>Excluded Questions ({excluded_count})</h2>
    {excluded_table_html}
  </section>

  <script>
    (function () {{
      var buttons = document.querySelectorAll('.filter-btn');
      var cards = document.querySelectorAll('#questions-section .card');
      var qSection = document.getElementById('questions-section');
      var exSection = document.getElementById('excluded-section');

      function applyFilter(mode) {{
        buttons.forEach(function (btn) {{
          btn.classList.toggle('active', btn.getAttribute('data-filter') === mode);
        }});
        if (mode === 'excluded') {{
          qSection.classList.add('hidden');
          exSection.classList.remove('hidden');
          return;
        }}
        qSection.classList.remove('hidden');
        exSection.classList.toggle('hidden', mode !== 'all');
        cards.forEach(function (card) {{
          var show = true;
          if (mode === 'needs-review') {{
            show = card.getAttribute('data-needs-review') === 'true';
          }} else if (mode === 'with-diagrams') {{
            show = card.getAttribute('data-has-diagram') === 'true';
          }}
          card.classList.toggle('hidden', !show);
        }});
      }}

      buttons.forEach(function (btn) {{
        btn.addEventListener('click', function () {{
          applyFilter(btn.getAttribute('data-filter'));
        }});
      }});
    }})();
  </script>
</body>
</html>
"""


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Crop diagram boxes into lossless PNG/WebP images and generate review.html."
    )
    parser.add_argument("--draft", required=True, type=Path, help="Input DraftPaper JSON path.")
    parser.add_argument(
        "--work-dir",
        required=True,
        type=Path,
        help="Directory containing manifest.json and pages/page-XXX.png.",
    )
    parser.add_argument(
        "--out",
        default=None,
        type=Path,
        help="Output cropped JSON path (default: <work-dir>/cropped.json).",
    )
    parser.add_argument(
        "--review-html",
        default=None,
        type=Path,
        help="Output review HTML path (default: <out_dir>/review.html).",
    )
    parser.add_argument(
        "--format",
        choices=["auto", "png", "webp"],
        default="auto",
        help="Output diagram format: auto (smaller of lossless PNG/WebP), png, or webp.",
    )
    parser.add_argument(
        "--max-question-width",
        type=int,
        default=QUESTION_MAX_WIDTH_PX,
        help=f"Max width in px for question diagrams (default: {QUESTION_MAX_WIDTH_PX}; 0 disables).",
    )
    parser.add_argument(
        "--max-option-width",
        type=int,
        default=OPTION_MAX_WIDTH_PX,
        help=f"Max width in px for option diagrams (default: {OPTION_MAX_WIDTH_PX}; 0 disables).",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    out_path = args.out if args.out is not None else args.work_dir / "cropped.json"
    out_dir = out_path.parent
    review_html_path = (
        args.review_html if args.review_html is not None else out_dir / "review.html"
    )

    draft = DraftPaper.model_validate_json(args.draft.read_text(encoding="utf-8"))
    cropped = crop_paper(
        draft,
        work_dir=args.work_dir,
        out_dir=out_dir,
        image_format=args.format,
        max_question_width=args.max_question_width,
        max_option_width=args.max_option_width,
    )

    out_dir.mkdir(parents=True, exist_ok=True)
    out_path.write_text(
        json.dumps(dump_clean_draft(cropped), indent=2) + "\n",
        encoding="utf-8",
    )

    review_html_path.parent.mkdir(parents=True, exist_ok=True)
    review_html = render_review_html(
        cropped,
        work_dir=args.work_dir,
        out_dir=out_dir,
        review_html_path=review_html_path,
    )
    review_html_path.write_text(review_html, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
