"""EduBuild and outside source, turns uploaded lesson files into plain text for the AI pipeline.

Supports .txt, .pdf (including scanned pages, read with OCR), .docx and .pptx.
Uses open-source libraries: pypdf (PDF text), pypdfium2 + RapidOCR (scanned
PDF pages), python-docx (Word) and python-pptx (PowerPoint).
"""

import io
from pathlib import Path

ALLOWED_EXTENSIONS = (".txt", ".pdf", ".docx", ".pptx")
MAX_FILES = 3
MAX_FILE_SIZE_MB = 20

# A PDF page with less real text than this is treated as scanned and read with OCR.
MIN_TEXT_CHARS_PER_PAGE = 20
# OCR takes about half a second a page; this keeps one upload from taking minutes.
MAX_OCR_PAGES = 30


class ExtractError(Exception):
    """A problem with an uploaded file, with a message that's safe to show the
    teacher and a suggestion for what to do next."""

    def __init__(self, message: str, suggestion: str):
        super().__init__(message)
        self.suggestion = suggestion


def extract_text(filename: str, data: bytes) -> str:
    """Return the readable text in one uploaded file, or raise ExtractError."""
    extension = Path(filename).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        raise ExtractError(
            f"{filename} isn't a supported file type. "
            "Please upload a PDF, Word (.docx), PowerPoint (.pptx) or .txt file.",
            "Open the file and use Save As (or Download as) to save it as a PDF, "
            ".docx or .pptx, then upload that copy.",
        )
    if len(data) > MAX_FILE_SIZE_MB * 1024 * 1024:
        raise ExtractError(
            f"{filename} is larger than {MAX_FILE_SIZE_MB} MB.",
            "Upload only the pages for this lesson, or split the file into smaller parts.",
        )

    try:
        if extension == ".txt":
            text = _text_from_txt(filename, data)
        elif extension == ".pdf":
            text = _text_from_pdf(data)
        elif extension == ".docx":
            text = _text_from_docx(data)
        else:
            text = _text_from_pptx(data)
    except ExtractError:
        raise
    except Exception as error:  # a corrupt or password-protected file
        print(f"Could not read {filename}: {error!r}")  # real reason, for the terminal
        raise ExtractError(
            f"We couldn't open {filename}. Is it damaged or password-protected?",
            "Check that the file opens on your computer. If it has a password, "
            "save a copy without one and upload that.",
        )

    if not text.strip():
        raise ExtractError(
            f"We couldn't find any text in {filename}.",
            "If it's mostly pictures, add the lesson text to the slides or speaker "
            "notes, or upload a file that has the lesson written out.",
        )
    return text.strip()


def _text_from_txt(filename: str, data: bytes) -> str:
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        raise ExtractError(
            f"{filename} must be saved as UTF-8 text.",
            "Open it in a text editor and save it with UTF-8 encoding, or upload "
            "the lesson as a Word or PDF file instead.",
        )


def _text_from_pdf(data: bytes) -> str:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    pages = [page.extract_text() or "" for page in reader.pages]

    # Pages with (almost) no real text are probably scanned images: OCR them.
    scanned = [i for i, text in enumerate(pages) if len(text.strip()) < MIN_TEXT_CHARS_PER_PAGE]
    for i in scanned[:MAX_OCR_PAGES]:
        pages[i] = _ocr_pdf_page(data, i)
    return "\n\n".join(pages)


_ocr_engine = None


def _ocr_pdf_page(data: bytes, page_index: int) -> str:
    """Render one PDF page to an image and read its text with OCR."""
    global _ocr_engine
    import pypdfium2 as pdfium

    try:
        from rapidocr_onnxruntime import RapidOCR
    except ImportError as error:
        raise ExtractError(
            "Scanned-PDF OCR isn't installed for this Python environment.",
            "Use Python 3.12 and install the backend requirements, or upload a PDF with selectable text.",
        ) from error

    if _ocr_engine is None:  # loading the OCR models once is enough
        _ocr_engine = RapidOCR()
    image = pdfium.PdfDocument(data)[page_index].render(scale=2).to_pil()
    result, _ = _ocr_engine(image)
    return "\n".join(line[1] for line in (result or []))


def _text_from_docx(data: bytes) -> str:
    from docx import Document

    document = Document(io.BytesIO(data))
    parts = [paragraph.text for paragraph in document.paragraphs]
    for table in document.tables:
        for row in table.rows:
            parts.append(" | ".join(cell.text for cell in row.cells))
    return "\n".join(parts)


def _text_from_pptx(data: bytes) -> str:
    from pptx import Presentation

    presentation = Presentation(io.BytesIO(data))
    parts = []
    for number, slide in enumerate(presentation.slides, start=1):
        slide_parts = []
        for shape in slide.shapes:
            if shape.has_text_frame:
                slide_parts.append(shape.text_frame.text)
            if getattr(shape, "has_table", False) and shape.has_table:
                for row in shape.table.rows:
                    slide_parts.append(" | ".join(cell.text for cell in row.cells))
        # Speaker notes often hold the actual lesson content.
        if slide.has_notes_slide:
            slide_parts.append(slide.notes_slide.notes_text_frame.text)
        slide_text = "\n".join(p for p in slide_parts if p.strip())
        if slide_text:
            parts.append(f"Slide {number}:\n{slide_text}")
    return "\n\n".join(parts)
