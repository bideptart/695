import logging
import io
from typing import Optional

logger = logging.getLogger(__name__)


def extract_text_from_pdf_bytes(pdf_bytes: bytes) -> Optional[str]:
    try:
        import pdfplumber
        with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
            pages = []
            for page in pdf.pages:
                text = page.extract_text()
                if text:
                    pages.append(text.strip())
            return "\n\n".join(pages)[:200_000]
    except Exception as e:
        logger.error(f"pdfplumber failed: {e}, trying PyPDF2")
        return _extract_with_pypdf2(pdf_bytes)


def _extract_with_pypdf2(pdf_bytes: bytes) -> Optional[str]:
    try:
        import PyPDF2
        reader = PyPDF2.PdfReader(io.BytesIO(pdf_bytes))
        pages = []
        for page in reader.pages:
            text = page.extract_text()
            if text:
                pages.append(text.strip())
        return "\n\n".join(pages)[:200_000]
    except Exception as e:
        logger.error(f"PyPDF2 also failed: {e}")
        return None
