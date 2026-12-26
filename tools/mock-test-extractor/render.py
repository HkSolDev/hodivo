"""Render PDF pages to pure-white RGB PNGs and extract selectable page text."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

import pdfplumber
import pypdfium2 as pdfium
from PIL import Image


def compute_sha256(path: Path) -> str:
    """Return lowercase hexadecimal SHA-256 digest of a file."""
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def flatten_to_white_rgb(image: Image.Image) -> Image.Image:
    """Composite any PIL image mode onto a pure white RGB background."""
    if image.mode == "RGB":
        return image.copy()
    if image.mode in ("RGBA", "LA", "PA") or (
        image.mode == "P" and "transparency" in image.info
    ):
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.getchannel("A"))
        return background
    return image.convert("RGB")


def render_pdf(pdf_path: Path, out_dir: Path, dpi: int = 200) -> dict[str, Any]:
    """Render every PDF page to PNG + text and write manifest.json into out_dir."""
    if not pdf_path.is_file():
        raise FileNotFoundError(f"PDF file not found: {pdf_path}")
    if dpi <= 0:
        raise ValueError(f"dpi must be positive, got {dpi}")

    pages_dir = out_dir / "pages"
    pages_dir.mkdir(parents=True, exist_ok=True)

    pdf_sha256 = compute_sha256(pdf_path)
    scale = dpi / 72.0
    page_records: list[dict[str, Any]] = []

    pdf_doc = pdfium.PdfDocument(str(pdf_path))
    try:
        with pdfplumber.open(str(pdf_path)) as plumber_doc:
            page_count = len(pdf_doc)
            if len(plumber_doc.pages) != page_count:
                raise ValueError(
                    f"page count mismatch: pypdfium2={page_count}, pdfplumber={len(plumber_doc.pages)}"
                )

            for index in range(page_count):
                page_num = index + 1
                pdf_page = pdf_doc[index]
                bitmap = None
                try:
                    bitmap = pdf_page.render(scale=scale)
                    pil_image = bitmap.to_pil()
                    rgb_image = flatten_to_white_rgb(pil_image)
                finally:
                    if bitmap is not None and hasattr(bitmap, "close"):
                        bitmap.close()
                    if hasattr(pdf_page, "close"):
                        pdf_page.close()

                text = plumber_doc.pages[index].extract_text() or ""

                image_rel = f"pages/page-{page_num:03d}.png"
                text_rel = f"pages/page-{page_num:03d}.txt"
                image_path = out_dir / image_rel
                text_path = out_dir / text_rel

                rgb_image.save(image_path, format="PNG", optimize=True)
                text_path.write_text(text, encoding="utf-8")

                width_px, height_px = rgb_image.size
                page_records.append(
                    {
                        "page": page_num,
                        "imagePath": image_rel,
                        "textPath": text_rel,
                        "widthPx": width_px,
                        "heightPx": height_px,
                        "charCount": len(text),
                    }
                )
    finally:
        if hasattr(pdf_doc, "close"):
            pdf_doc.close()

    manifest: dict[str, Any] = {
        "pdfSha256": pdf_sha256,
        "dpi": dpi,
        "pageCount": len(page_records),
        "pages": page_records,
    }
    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Render a PDF into white-background PNG pages, extracted text, and manifest.json."
    )
    parser.add_argument("--pdf", required=True, type=Path, help="Input question paper PDF path.")
    parser.add_argument("--out", required=True, type=Path, help="Output working directory.")
    parser.add_argument("--dpi", default=200, type=int, help="Render DPI (default: 200).")
    parser.add_argument(
        "--answer-key-pdf",
        default=None,
        type=Path,
        help="Optional official answer key PDF rendered into <out>/answer-key/.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    render_pdf(args.pdf, args.out, dpi=args.dpi)
    if args.answer_key_pdf is not None:
        render_pdf(args.answer_key_pdf, args.out / "answer-key", dpi=args.dpi)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
