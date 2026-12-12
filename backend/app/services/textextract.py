"""Best-effort text extraction so document contents are searchable."""
import logging
from pathlib import Path

log = logging.getLogger(__name__)
MAX_CHARS = 2_000_000
MAX_PDF_PAGES = 300


def extract_text(path: Path, ext: str) -> str | None:
    try:
        if ext == ".pdf":
            from pypdf import PdfReader

            reader = PdfReader(str(path))
            parts = []
            for page in reader.pages[:MAX_PDF_PAGES]:
                parts.append(page.extract_text() or "")
                if sum(len(p) for p in parts) > MAX_CHARS:
                    break
            text = "\n".join(parts)
        elif ext == ".docx":
            import docx

            d = docx.Document(str(path))
            text = "\n".join(p.text for p in d.paragraphs)
            for table in d.tables:
                for row in table.rows:
                    text += "\n" + " | ".join(c.text for c in row.cells)
        elif ext in (".txt", ".csv"):
            text = path.read_text(encoding="utf-8", errors="ignore")
        else:
            return None
    except Exception as exc:  # corrupted / encrypted files must not break uploads
        log.warning("Text extraction failed for %s: %s", path.name, exc)
        return None
    text = " ".join(text.split())
    return text[:MAX_CHARS] or None
