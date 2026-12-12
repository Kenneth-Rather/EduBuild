"""Edubuild, and outside source Tests for reading lesson files (PDF, scanned PDF, Word, PowerPoint, text)."""

import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import database
from accounts import services
from games.extract import ExtractError, extract_text
from main import app
from games.tests import QUESTIONS, TEACHER_EMAIL, TEACHER_PASSWORD


def make_text_pdf(text: str) -> bytes:
    """A tiny one-page PDF with real (selectable) text."""
    stream = f"BT /F1 18 Tf 72 720 Td ({text}) Tj ET".encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
        b"/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % number + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % o for o in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (
        len(objects) + 1,
        xref,
    )
    return bytes(out)


def make_scanned_pdf(lines: list[str]) -> bytes:
    """A PDF that is only a picture of text, like a scanned page."""
    from PIL import Image, ImageDraw, ImageFont

    image = Image.new("RGB", (1240, 120 + 90 * len(lines)), "white")
    draw = ImageDraw.Draw(image)
    try:
        font = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 44)
    except OSError:
        font = ImageFont.load_default(size=44)
    for i, line in enumerate(lines):
        draw.text((60, 60 + i * 90), line, fill="black", font=font)
    buffer = io.BytesIO()
    image.save(buffer, "PDF")
    return buffer.getvalue()


def make_docx(paragraphs: list[str]) -> bytes:
    from docx import Document

    document = Document()
    for paragraph in paragraphs:
        document.add_paragraph(paragraph)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def make_pptx(slides: list[tuple[str, str]], notes: str = "") -> bytes:
    from pptx import Presentation

    presentation = Presentation()
    for title, body in slides:
        slide = presentation.slides.add_slide(presentation.slide_layouts[1])
        slide.shapes.title.text = title
        slide.placeholders[1].text = body
        if notes:
            slide.notes_slide.notes_text_frame.text = notes
    buffer = io.BytesIO()
    presentation.save(buffer)
    return buffer.getvalue()


def make_blank_pptx() -> bytes:
    from pptx import Presentation

    presentation = Presentation()
    presentation.slides.add_slide(presentation.slide_layouts[6])  # blank layout
    buffer = io.BytesIO()
    presentation.save(buffer)
    return buffer.getvalue()


class ExtractTextTests(unittest.TestCase):
    def test_txt(self):
        self.assertEqual(extract_text("a.txt", b"Plants need sunlight."), "Plants need sunlight.")

    def test_pdf_with_real_text(self):
        text = extract_text("a.pdf", make_text_pdf("Plants need sunlight to grow."))
        self.assertIn("Plants need sunlight to grow.", text)

    def test_scanned_pdf_is_read_with_ocr(self):
        data = make_scanned_pdf(["The water cycle moves water around Earth."])
        text = extract_text("scan.pdf", data).lower().replace(" ", "")
        # OCR can drop spaces, so compare without them.
        self.assertIn("watercycle", text)
        self.assertIn("earth", text)

    def test_scanned_pdf_without_ocr_dependency_has_actionable_error(self):
        data = make_scanned_pdf(["The water cycle moves water around Earth."])
        original_import = __import__

        def import_without_rapidocr(name, *args, **kwargs):
            if name == "rapidocr_onnxruntime":
                raise ModuleNotFoundError("No module named 'rapidocr_onnxruntime'")
            return original_import(name, *args, **kwargs)

        with patch("builtins.__import__", side_effect=import_without_rapidocr):
            with self.assertRaisesRegex(ExtractError, "OCR isn't installed"):
                extract_text("scan.pdf", data)

    def test_docx(self):
        text = extract_text("a.docx", make_docx(["Frogs are amphibians.", "They lay eggs."]))
        self.assertIn("Frogs are amphibians.", text)
        self.assertIn("They lay eggs.", text)

    def test_pptx_includes_slide_text_and_notes(self):
        data = make_pptx([("Volcanoes", "Lava is melted rock.")], notes="Magma cools into rock.")
        text = extract_text("a.pptx", data)
        self.assertIn("Lava is melted rock.", text)
        self.assertIn("Magma cools into rock.", text)

    def test_blank_slides_have_no_text(self):
        with self.assertRaisesRegex(ExtractError, "couldn't find any text"):
            extract_text("blank.pptx", make_blank_pptx())

    def test_damaged_file(self):
        with self.assertRaisesRegex(ExtractError, "couldn't open"):
            extract_text("broken.pdf", b"not really a pdf")

    def test_old_office_formats_are_rejected(self):
        for name in ("old.doc", "old.ppt"):
            with self.assertRaisesRegex(ExtractError, "isn't a supported file type"):
                extract_text(name, b"...")


class MultiFileUploadTests(unittest.TestCase):
    """The endpoint combines up to 3 files into one lesson."""

    @classmethod
    def setUpClass(cls):
        # Making a game requires login, so use a throwaway database
        # with a verified teacher, and log in as them.
        cls.temp_directory = tempfile.TemporaryDirectory()
        cls.database_path_patcher = patch.object(
            database, "DATABASE_PATH", Path(cls.temp_directory.name) / "test.sqlite3"
        )
        cls.database_path_patcher.start()
        database.initialize_database()
        cls.client_context = TestClient(app)
        cls.client = cls.client_context.__enter__()
        teacher_id = services.register_teacher("Test Teacher", TEACHER_EMAIL, TEACHER_PASSWORD)
        services.verify_email_token(services.create_verification_token(teacher_id))
        cls.client.post(
            "/api/auth/login/",
            json={"email": TEACHER_EMAIL, "password": TEACHER_PASSWORD},
        )

    @classmethod
    def tearDownClass(cls):
        cls.client_context.__exit__(None, None, None)
        cls.database_path_patcher.stop()
        cls.temp_directory.cleanup()

    def post(self, files):
        with patch("games.store.save_game", return_value="game123"), patch(
            "games.routes.generate_trivia_questions", return_value=(QUESTIONS, None)
        ) as generate, patch(
            "games.routes.run_playtest",
            return_value={"playtest_id": "test-playtest-id", "status": "PASS"},
        ):
            response = self.client.post("/api/generate-game/", files=files)
        return response, generate

    def test_three_files_are_combined(self):
        response, generate = self.post(
            [
                ("files", ("notes.txt", b"Bees make honey.", "text/plain")),
                ("files", ("reading.docx", make_docx(["Bees live in hives."]), "application/octet-stream")),
                ("files", ("slides.pptx", make_pptx([("Bees", "Bees pollinate flowers.")]), "application/octet-stream")),
            ]
        )
        self.assertEqual(response.status_code, 200)
        lesson = generate.call_args.args[0]
        for expected in ("Bees make honey.", "Bees live in hives.", "Bees pollinate flowers."):
            self.assertIn(expected, lesson)

    def test_more_than_three_files_are_rejected(self):
        response, generate = self.post(
            [("files", (f"n{i}.txt", b"Some lesson.", "text/plain")) for i in range(4)]
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["message"], "Please upload at most 3 files.")
        generate.assert_not_called()


if __name__ == "__main__":
    unittest.main()
