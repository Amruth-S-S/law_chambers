"""Word / PDF generation: drafts, invoices, receipts and the daily cause list."""
import io
import re
from datetime import date
from xml.sax.saxutils import escape

from docx import Document as DocxDocument
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle,
)

from ..config import settings as app_settings
from ..utils import amount_in_words, fmt_date, fmt_inr

# --------------------------------------------------------------------------- fonts
FONT, FONT_BOLD, FONT_ITALIC = "Times-Roman", "Times-Bold", "Times-Italic"
SANS, SANS_BOLD = "Helvetica", "Helvetica-Bold"
if app_settings.PDF_FONT_PATH:
    try:
        pdfmetrics.registerFont(TTFont("CustomFont", app_settings.PDF_FONT_PATH))
        pdfmetrics.registerFontFamily("CustomFont", normal="CustomFont", bold="CustomFont",
                                      italic="CustomFont", boldItalic="CustomFont")
        FONT = FONT_BOLD = FONT_ITALIC = SANS = SANS_BOLD = "CustomFont"
    except Exception:  # pragma: no cover - bad font path should not break exports
        pass

INK = colors.HexColor("#1f2937")
MUTED = colors.HexColor("#6b7280")
ACCENT = colors.HexColor("#1e3a5f")
RULE = colors.HexColor("#d1d5db")
SOFT = colors.HexColor("#f3f4f6")

# --------------------------------------------------------------------------- draft text format
# "# Heading"   -> centred bold heading
# "## Heading"  -> bold left heading
# ">> text"     -> right aligned line (signature blocks)
# "---"         -> page break
# blank line    -> new paragraph; single line breaks inside a paragraph are kept
# **bold**      -> inline bold
BOLD = re.compile(r"\*\*(.+?)\*\*")


def parse_blocks(content: str) -> list[tuple[str, str]]:
    blocks: list[tuple[str, str]] = []
    para: list[str] = []

    def flush():
        if para:
            blocks.append(("para", "\n".join(para)))
            para.clear()

    for raw in (content or "").replace("\r\n", "\n").split("\n"):
        line = raw.rstrip()
        stripped = line.strip()
        if not stripped:
            flush()
        elif stripped == "---":
            flush()
            blocks.append(("break", ""))
        elif stripped.startswith("## "):
            flush()
            blocks.append(("h2", stripped[3:].strip()))
        elif stripped.startswith("# "):
            flush()
            blocks.append(("h1", stripped[2:].strip()))
        elif stripped.startswith(">>"):
            flush()
            blocks.append(("right", stripped[2:].strip()))
        else:
            para.append(line)
    flush()
    return blocks


# --------------------------------------------------------------------------- DOCX
def _docx_runs(paragraph, text: str, size: float, bold_all: bool = False):
    lines = text.split("\n")
    for li, line in enumerate(lines):
        pos = 0
        for m in BOLD.finditer(line):
            if m.start() > pos:
                r = paragraph.add_run(line[pos:m.start()])
                r.bold = bold_all
                r.font.size = Pt(size)
            r = paragraph.add_run(m.group(1))
            r.bold = True
            r.font.size = Pt(size)
            pos = m.end()
        if pos < len(line):
            r = paragraph.add_run(line[pos:])
            r.bold = bold_all
            r.font.size = Pt(size)
        if li < len(lines) - 1:
            paragraph.add_run().add_break(WD_BREAK.LINE)


def _add_page_number(paragraph):
    run = paragraph.add_run()
    for tag, text in (("begin", None), (None, "PAGE"), ("end", None)):
        if tag:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), tag)
        else:
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = text
        run._r.append(el)


def draft_docx(title: str, content: str, approved: bool) -> bytes:
    doc = DocxDocument()
    section = doc.sections[0]
    section.page_width, section.page_height = Inches(8.27), Inches(11.69)  # A4
    section.left_margin = Inches(1.5)
    section.right_margin = Inches(1)
    section.top_margin = section.bottom_margin = Inches(1)

    normal = doc.styles["Normal"]
    normal.font.name = "Times New Roman"
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), "Times New Roman")
    normal.font.size = Pt(12)
    normal.paragraph_format.line_spacing = 1.5
    normal.paragraph_format.space_after = Pt(6)

    if not approved:
        hp = section.header.paragraphs[0]
        hp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = hp.add_run("DRAFT - PENDING ADVOCATE REVIEW - NOT FOR FILING")
        r.bold = True
        r.font.size = Pt(9)
        r.font.color.rgb = RGBColor(0xB9, 0x1C, 0x1C)
    fp = section.footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _add_page_number(fp)

    for kind, text in parse_blocks(content):
        if kind == "break":
            doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
            continue
        p = doc.add_paragraph()
        if kind == "h1":
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            _docx_runs(p, text, 13, bold_all=True)
        elif kind == "h2":
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            _docx_runs(p, text, 12, bold_all=True)
        elif kind == "right":
            p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
            _docx_runs(p, text, 12)
        else:
            p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
            _docx_runs(p, text, 12)
    doc.core_properties.title = title
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


# --------------------------------------------------------------------------- PDF helpers
def _p(text: str) -> str:
    """Escape for reportlab and convert **bold** + newlines."""
    out = escape(text or "")
    out = BOLD.sub(lambda m: f"<b>{m.group(1)}</b>", out)
    return out.replace("\n", "<br/>")


def _styles(base_font=FONT):
    return {
        "body": ParagraphStyle("body", fontName=base_font, fontSize=12, leading=18, alignment=TA_JUSTIFY,
                               spaceAfter=8, textColor=INK),
        "h1": ParagraphStyle("h1", fontName=FONT_BOLD, fontSize=13, leading=18, alignment=TA_CENTER,
                             spaceAfter=8, spaceBefore=4, textColor=INK),
        "h2": ParagraphStyle("h2", fontName=FONT_BOLD, fontSize=12, leading=18, alignment=TA_LEFT,
                             spaceAfter=6, spaceBefore=4, textColor=INK),
        "right": ParagraphStyle("right", fontName=base_font, fontSize=12, leading=18, alignment=TA_RIGHT,
                                spaceAfter=4, textColor=INK),
    }


def draft_pdf(title: str, content: str, approved: bool) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=38 * mm, rightMargin=25 * mm,
                            topMargin=25 * mm, bottomMargin=22 * mm, title=title)
    st = _styles()
    flow = []
    for kind, text in parse_blocks(content):
        if kind == "break":
            flow.append(PageBreak())
        else:
            flow.append(Paragraph(_p(text), st[kind if kind != "para" else "body"]))

    def on_page(canvas, d):
        canvas.saveState()
        canvas.setFont(SANS, 8)
        canvas.setFillColor(MUTED)
        canvas.drawCentredString(A4[0] / 2, 12 * mm, f"Page {d.page}")
        if not approved:
            canvas.setFont(SANS_BOLD, 8)
            canvas.setFillColor(colors.HexColor("#b91c1c"))
            canvas.drawCentredString(A4[0] / 2, A4[1] - 12 * mm, "DRAFT - PENDING ADVOCATE REVIEW - NOT FOR FILING")
            canvas.setFillColor(colors.Color(0.85, 0.85, 0.85, alpha=0.35))
            canvas.setFont(SANS_BOLD, 90)
            canvas.translate(A4[0] / 2, A4[1] / 2)
            canvas.rotate(45)
            canvas.drawCentredString(0, 0, "DRAFT")
        canvas.restoreState()

    doc.build(flow or [Paragraph("(empty)", st["body"])], onFirstPage=on_page, onLaterPages=on_page)
    return buf.getvalue()


# --------------------------------------------------------------------------- letterhead
def _letterhead(s: dict) -> list:
    name = ParagraphStyle("firm", fontName=SANS_BOLD, fontSize=16, leading=20, textColor=ACCENT)
    small = ParagraphStyle("small", fontName=SANS, fontSize=8.5, leading=11.5, textColor=MUTED)
    lines = []
    if s.get("advocate_name"):
        adv = s["advocate_name"] + (f"  |  Enrl. No. {s['enrollment_no']}" if s.get("enrollment_no") else "")
        lines.append(adv)
    addr = ", ".join(x for x in (s.get("address"), s.get("city")) if x)
    if addr:
        lines.append(addr)
    contact = "  |  ".join(x for x in (s.get("phone"), s.get("email")) if x)
    if contact:
        lines.append(contact)
    tax = "  |  ".join(x for x in ((f"GSTIN: {s['gstin']}" if s.get("gstin") else ""),
                                   (f"PAN: {s['pan']}" if s.get("pan") else "")) if x)
    if tax:
        lines.append(tax)
    head = [Paragraph(escape(s.get("firm_name") or "Law Chambers"), name)]
    head += [Paragraph(escape(x), small) for x in lines]
    t = Table([[head]], colWidths=[None])
    t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 1.2, ACCENT), ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                           ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
    return [t, Spacer(1, 10)]


def _footer(canvas, doc):
    canvas.saveState()
    canvas.setFont(SANS, 7.5)
    canvas.setFillColor(MUTED)
    canvas.drawCentredString(doc.pagesize[0] / 2, 10 * mm, f"Page {doc.page}  -  computer generated document")
    canvas.restoreState()


def _base_styles():
    return {
        "label": ParagraphStyle("label", fontName=SANS_BOLD, fontSize=7.5, leading=10, textColor=MUTED),
        "val": ParagraphStyle("val", fontName=SANS, fontSize=9.5, leading=13, textColor=INK),
        "valb": ParagraphStyle("valb", fontName=SANS_BOLD, fontSize=9.5, leading=13, textColor=INK),
        "title": ParagraphStyle("title", fontName=SANS_BOLD, fontSize=15, leading=18, textColor=INK,
                                alignment=TA_RIGHT),
        "cell": ParagraphStyle("cell", fontName=SANS, fontSize=9, leading=12, textColor=INK),
        "cellr": ParagraphStyle("cellr", fontName=SANS, fontSize=9, leading=12, textColor=INK, alignment=TA_RIGHT),
        "small": ParagraphStyle("small2", fontName=SANS, fontSize=8.5, leading=12, textColor=MUTED),
    }


# --------------------------------------------------------------------------- invoice
def invoice_pdf(inv, s: dict) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm,
                            bottomMargin=18 * mm, title=f"Invoice {inv.invoice_number}")
    st = _base_styles()
    width = A4[0] - 36 * mm
    flow = _letterhead(s)

    client = inv.client
    bill_to = [Paragraph("BILL TO", st["label"]), Paragraph(escape(client.name), st["valb"])]
    addr = ", ".join(x for x in (client.address, client.city, client.state, client.pincode) if x)
    if addr:
        bill_to.append(Paragraph(escape(addr), st["val"]))
    if client.phone:
        bill_to.append(Paragraph(escape(client.phone), st["val"]))
    if client.gstin:
        bill_to.append(Paragraph(f"GSTIN: {escape(client.gstin)}", st["val"]))
    if inv.case:
        bill_to += [Spacer(1, 6), Paragraph("MATTER", st["label"]),
                    Paragraph(escape(f"{inv.case.case_number} - {inv.case.title}"), st["val"]),
                    Paragraph(escape(inv.case.court_name), st["val"])]

    status = {"draft": "DRAFT", "cancelled": "CANCELLED"}.get(inv.status, "")
    meta = [Paragraph("TAX INVOICE" if inv.tax_percent and float(inv.tax_percent) > 0 else "INVOICE", st["title"]),
            Spacer(1, 6)]
    for label, value in (("Invoice No.", inv.invoice_number), ("Invoice Date", fmt_date(inv.issue_date)),
                         ("Due Date", fmt_date(inv.due_date) or "-")):
        meta.append(Paragraph(f"<font color='#6b7280'>{label}:</font> <b>{escape(value)}</b>",
                              ParagraphStyle("m", parent=st["val"], alignment=TA_RIGHT)))
    if status:
        meta.append(Paragraph(f"<font color='#b91c1c'><b>{status}</b></font>",
                              ParagraphStyle("m2", parent=st["val"], alignment=TA_RIGHT)))
    top = Table([[bill_to, meta]], colWidths=[width * 0.58, width * 0.42])
    top.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                             ("RIGHTPADDING", (0, 0), (-1, -1), 0)]))
    flow += [top, Spacer(1, 14)]

    rows = [["#", "Description", "Qty", "Rate (Rs.)", "Amount (Rs.)"]]
    for i, item in enumerate(inv.items, 1):
        qty = float(item.quantity)
        rows.append([str(i), Paragraph(escape(item.description), st["cell"]),
                     f"{qty:g}", fmt_inr(item.rate), fmt_inr(item.amount)])
    items = Table(rows, colWidths=[width * 0.06, width * 0.52, width * 0.1, width * 0.16, width * 0.16],
                  repeatRows=1)
    items.setStyle(TableStyle([
        ("FONT", (0, 0), (-1, 0), SANS_BOLD, 8.5), ("FONT", (0, 1), (-1, -1), SANS, 9),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white), ("BACKGROUND", (0, 0), (-1, 0), ACCENT),
        ("ALIGN", (2, 0), (-1, -1), "RIGHT"), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, SOFT]),
        ("LINEBELOW", (0, -1), (-1, -1), 0.6, RULE),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    flow += [items, Spacer(1, 8)]

    totals = [["Subtotal", fmt_inr(inv.subtotal)]]
    if float(inv.discount or 0):
        totals.append(["Discount", "- " + fmt_inr(inv.discount)])
    if float(inv.tax_percent or 0):
        totals.append([f"GST @ {float(inv.tax_percent):g}%", fmt_inr(inv.tax_amount)])
    totals.append(["Total", fmt_inr(inv.total)])
    if float(inv.amount_paid or 0):
        totals.append(["Paid", "- " + fmt_inr(inv.amount_paid)])
    totals.append(["Balance Due (Rs.)", fmt_inr(float(inv.total) - float(inv.amount_paid))])
    tt = Table(totals, colWidths=[width * 0.24, width * 0.16], hAlign="RIGHT")
    tt.setStyle(TableStyle([
        ("FONT", (0, 0), (-1, -1), SANS, 9.5), ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("FONT", (0, -1), (-1, -1), SANS_BOLD, 10.5), ("LINEABOVE", (0, -1), (-1, -1), 1, ACCENT),
        ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    flow += [tt, Spacer(1, 6),
             Paragraph(f"<b>Amount in words:</b> {escape(amount_in_words(inv.total))}", st["val"]),
             Spacer(1, 14)]

    extra = []
    if s.get("bank_details"):
        extra += [Paragraph("BANK DETAILS", st["label"]), Paragraph(_p(s["bank_details"]), st["val"]), Spacer(1, 8)]
    if inv.notes:
        extra += [Paragraph("NOTES", st["label"]), Paragraph(_p(inv.notes), st["val"]), Spacer(1, 8)]
    if s.get("invoice_terms"):
        extra += [Paragraph("TERMS", st["label"]), Paragraph(_p(s["invoice_terms"]), st["small"])]
    sign = [Spacer(1, 30), Paragraph(f"For <b>{escape(s.get('firm_name') or '')}</b>",
                                     ParagraphStyle("sg", parent=st["val"], alignment=TA_RIGHT)),
            Spacer(1, 26), Paragraph("Authorised Signatory", ParagraphStyle("sg2", parent=st["small"],
                                                                            alignment=TA_RIGHT))]
    bottom = Table([[extra or [Spacer(1, 1)], sign]], colWidths=[width * 0.6, width * 0.4])
    bottom.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
    flow.append(KeepTogether(bottom))
    doc.build(flow, onFirstPage=_footer, onLaterPages=_footer)
    return buf.getvalue()


# --------------------------------------------------------------------------- receipt
def receipt_pdf(payment, s: dict) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm,
                            bottomMargin=18 * mm, title=f"Receipt {payment.receipt_number}")
    st = _base_styles()
    width = A4[0] - 36 * mm
    flow = _letterhead(s)
    flow += [Paragraph("PAYMENT RECEIPT", ParagraphStyle("t", parent=st["title"], alignment=TA_CENTER)),
             Spacer(1, 14)]
    against = ", ".join(f"{a.invoice.invoice_number} (Rs. {fmt_inr(a.amount)})" for a in payment.allocations)
    unalloc = float(payment.amount) - sum(float(a.amount) for a in payment.allocations)
    if unalloc > 0.004:
        against = (against + "; " if against else "") + f"Advance Rs. {fmt_inr(unalloc)}"
    rows = [
        ("Receipt No.", payment.receipt_number), ("Date", fmt_date(payment.payment_date)),
        ("Received from", payment.client.name),
        ("Amount", f"Rs. {fmt_inr(payment.amount)}"),
        ("Amount in words", amount_in_words(payment.amount)),
        ("Payment mode", payment.mode.replace("_", " ").title() + (f"  (Ref: {payment.reference})"
                                                                     if payment.reference else "")),
        ("Towards", against or "-"),
    ]
    if payment.case:
        rows.append(("Matter", f"{payment.case.case_number} - {payment.case.title}"))
    if payment.notes:
        rows.append(("Notes", payment.notes))
    t = Table([[Paragraph(k, st["label"]), Paragraph(escape(v), st["val"])] for k, v in rows],
              colWidths=[width * 0.25, width * 0.75])
    t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, RULE), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                           ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 7)]))
    flow += [t, Spacer(1, 40),
             Paragraph(f"For <b>{escape(s.get('firm_name') or '')}</b>",
                       ParagraphStyle("sg", parent=st["val"], alignment=TA_RIGHT)),
             Spacer(1, 26),
             Paragraph("Authorised Signatory", ParagraphStyle("sg2", parent=st["small"], alignment=TA_RIGHT))]
    doc.build(flow, onFirstPage=_footer, onLaterPages=_footer)
    return buf.getvalue()


# --------------------------------------------------------------------------- cause list
def cause_list_pdf(data: dict, s: dict) -> bytes:
    buf = io.BytesIO()
    page = landscape(A4)
    doc = SimpleDocTemplate(buf, pagesize=page, leftMargin=12 * mm, rightMargin=12 * mm, topMargin=12 * mm,
                            bottomMargin=14 * mm, title=f"Cause list {data['date']}")
    st = _base_styles()
    width = page[0] - 24 * mm
    day = date.fromisoformat(data["date"])
    flow = [
        Paragraph(escape(s.get("firm_name") or ""), ParagraphStyle("f", fontName=SANS_BOLD, fontSize=11,
                                                                   textColor=ACCENT)),
        Paragraph(f"Daily Cause List - {day.strftime('%A, %d %B %Y')}",
                  ParagraphStyle("t", fontName=SANS_BOLD, fontSize=15, leading=20, textColor=INK)),
        Paragraph(f"{data['total']} matter(s) in {len(data['courts'])} court(s)", st["small"]),
        Spacer(1, 8),
    ]
    if not data["courts"]:
        flow.append(Paragraph("No hearings listed for this date.", st["val"]))
    head = ["#", "Hall / Time", "Case No.", "Parties", "Purpose / Stage", "Client", "Next date / Remarks"]
    cols = [0.04, 0.09, 0.13, 0.27, 0.16, 0.13, 0.18]
    for court in data["courts"]:
        rows = [head]
        for i, h in enumerate(court["hearings"], 1):
            c = h["case"]
            hall = " / ".join(x for x in (c.get("court_hall"), h.get("hearing_time")) if x) or "-"
            purpose = " / ".join(x for x in (h.get("purpose"), c.get("stage")) if x) or "-"
            clients = ", ".join(x["name"] for x in c.get("clients", [])) or "-"
            rows.append([str(i), Paragraph(escape(hall), st["cell"]), Paragraph(escape(c["case_number"]), st["cell"]),
                         Paragraph(escape(c["title"]), st["cell"]), Paragraph(escape(purpose), st["cell"]),
                         Paragraph(escape(clients), st["cell"]), ""])
        t = Table(rows, colWidths=[width * w for w in cols], repeatRows=1)
        t.setStyle(TableStyle([
            ("FONT", (0, 0), (-1, 0), SANS_BOLD, 8), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("BACKGROUND", (0, 0), (-1, 0), ACCENT), ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("GRID", (0, 0), (-1, -1), 0.4, RULE), ("FONT", (0, 1), (0, -1), SANS, 9),
            ("TOPPADDING", (0, 1), (-1, -1), 7), ("BOTTOMPADDING", (0, 1), (-1, -1), 7),
        ]))
        title = Paragraph(f"{escape(court['court_name'])}  <font color='#6b7280' size='9'>"
                          f"({len(court['hearings'])})</font>",
                          ParagraphStyle("c", fontName=SANS_BOLD, fontSize=11, leading=15, textColor=INK,
                                         spaceBefore=8, spaceAfter=4))
        flow += [title, t]
    doc.build(flow, onFirstPage=_footer, onLaterPages=_footer)
    return buf.getvalue()
