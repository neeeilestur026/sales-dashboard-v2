"""A440 — the Salary Adjustment Notice PDF, drawn to Neil's design (22 Dec 2026).

One US Letter page. Every position below is a measure from his finished notice (points from the top of the page), so
a notice made by the portal lies exactly over the ones he made by hand. Three left edges carry the page: 63 (logo,
title, letter, table labels, signatures), 228 (second detail, table values) and 441 (date, department, last line).
Navy is the only colour; there are no boxes, fills or shadows. Fonts are the vendored Archivo Bold and Lato.

build_salary_notice_pdf_bytes(notice) takes a dict with:
  date                                   — the letter's date, 'December 22, 2026' ('' prints the fill-in line)
  name, position, department, greeting   — 'Gerald Lucena', …, 'Mr. Lucena'
  previous, new                          — '575.00 per day', '600.00 per day' (the unit is Neil's answer of 22 Dec)
  effective                              — 'December 26, 2026 – January 10, 2027 cutoff'
  type, other                            — merit | market | promotion | other, and what other is
  signer: {name, dept, png, lines}       — who signs for the company; lines = when and the Ref (small, at the right)
  received: {name, date, png, lines}     — the employee's acknowledgement; empty prints the three blank lines
notice_from_record(rec, images) turns a Code.gs record into that dict.
"""
import base64
import io
import logging
import os
from datetime import date as _date, datetime as _datetime, timedelta as _timedelta

from PIL import Image
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas as _canvas

from pdf_generators import flow_quotation_pdf as _q      # registers Archivo + Lato (with Helvetica fallbacks)
from pdf_generators.dtr_pdf import _proper, _text, _w, _wrap, _ymd

logger = logging.getLogger(__name__)

PAGE_W, PAGE_H = 612.0, 792.0
L, V, R3, RIGHT = 63.0, 228.0, 441.0, 549.0              # the three left edges, and the right margin
NAVY = HexColor("#1E2266")
INK = HexColor("#1D2033")
SLATE = HexColor("#565B73")
FILL = HexColor("#7C8199")
ROW = HexColor("#C6CAD8")

ARCH = _q._FACE["Archivo-Bold"]
LATO = _q._FACE["Lato"]
BOLD = _q._FACE["Lato-Bold"]
BODY, SMALL = 11.25, 9.375

COMPANY = "H.O. Estur Corporation"
ADDRESS = ["Blk 90 Lot 2 & 4 Ph 1 University Heights", "Brgy Kaypian, San Jose del Monte, Bulacan", "www.hiescorp.com"]
TYPES = [("merit", "Merit Increase"), ("market", "Market Adjustment"),
         ("promotion", "Promotion-Related Increase"), ("other", "Other:")]
_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
           "November", "December"]


_LOGO = None


def _letterhead():
    """The wide logo of the design (taken from Neil's finished notice, white ground, cropped to what is drawn)."""
    global _LOGO
    if _LOGO is None:
        try:
            _LOGO = Image.open(os.path.join(os.path.dirname(_q._LOGO_PATH), "logo-letterhead.png")).convert("RGB")
        except Exception:
            logger.warning("salary_notice_pdf: letterhead logo unavailable")
            _LOGO = False
    return _LOGO


def _put(c, x, top, text, font=LATO, size=BODY, color=INK, cs=0.0, align="left"):
    """One line whose baseline is `top` points below the top of the page."""
    _text(c, x, PAGE_H - top, str(text or ""), font, size, color, cs, align)


def _fit(c, x, top, text, font, size, width, color=INK, least=7.0):
    """The same line, made smaller only when it would run past its column; cut with … when even that is not enough."""
    text = str(text or "")
    w = _w(text, font, size)
    if w > width:
        size = max(least, size * width / w)
        if _w(text, font, size) > width + 0.1:
            while text and _w(text + "…", font, size) > width:
                text = text[:-1]
            text = text.rstrip() + "…"
    _put(c, x, top, text, font, size, color)


def _rule(c, x0, x1, top, color, weight):
    """A line drawn as the design draws it: a thin filled bar whose upper edge is at `top`."""
    c.setFillColor(color)
    c.rect(x0, PAGE_H - top - weight, x1 - x0, weight, stroke=0, fill=1)


def _tick_box(c, x, top, on):
    """0.16 in, near-black, slightly rounded; the navy check has round ends and leaves the box a little."""
    c.saveState()
    c.setStrokeColor(INK)
    c.setLineWidth(0.75)
    c.roundRect(x + 0.375, PAGE_H - top - 10.88, 10.5, 10.5, 1.12, stroke=1, fill=0)
    if on:
        c.setStrokeColor(NAVY)
        c.setLineWidth(1.6)
        c.setLineCap(1)
        c.setLineJoin(1)
        p = c.beginPath()
        p.moveTo(x + 2.49, PAGE_H - top - 4.84)
        p.lineTo(x + 5.7, PAGE_H - top - 8.04)
        p.lineTo(x + 12.11, PAGE_H - top + 0.51)
        c.drawPath(p, stroke=1, fill=0)
    c.restoreState()


def _signature(c, x, line_top, width, png):
    """The signature picture on its line: at most 34 pt tall (the room the design leaves), crossing the line a little."""
    im = Image.open(io.BytesIO(png)).convert("RGBA")
    h = 34.0
    w = h * im.width / im.height
    if w > width * 0.86:
        w = width * 0.86
        h = w * im.height / im.width
    c.drawImage(ImageReader(im), x + 5, PAGE_H - line_top - 3.5, w, h, mask="auto")


def _draw(c, d):
    # the letterhead
    logo = _letterhead()
    if logo:
        c.drawImage(ImageReader(logo), 63.32, PAGE_H - 38.5 - 48.88, 226.24, 48.88)
    _put(c, RIGHT, 46.5, COMPANY, BOLD, SMALL, INK, align="right")
    for top, line in zip((60.0, 74.25, 88.5), ADDRESS):
        _put(c, RIGHT, top, line, LATO, SMALL, SLATE, align="right")
    _rule(c, L, RIGHT, 106.5, NAVY, 1.5)

    # the title and the date
    _put(c, L, 152.25, "Salary Adjustment Notice", ARCH, 21.75, NAVY, cs=-0.015 * 21.75)
    _put(c, R3, 138.75, "Date", LATO, SMALL, SLATE)
    if d.get("date"):
        _fit(c, R3, 153.75, d["date"], BOLD, BODY, RIGHT - R3)
    else:
        _rule(c, R3, RIGHT, 157.5, FILL, 0.75)

    # who it is for
    for x, lab, val, width in ((L, "Employee name", d.get("name"), V - L - 14), (V, "Position", d.get("position"), R3 - V - 14),
                               (R3, "Department", d.get("department"), RIGHT - R3)):
        _put(c, x, 183.0, lab, LATO, SMALL, SLATE)
        _fit(c, x, 198.0, val, BOLD, BODY, width)

    # the letter
    _put(c, L, 234.75, "Dear %s," % (d.get("greeting") or d.get("name") or ""))
    eff = d.get("effective") or ""
    if eff:
        for i, line in enumerate(_wrap("This is to formally inform you that effective with the %s, your salary will be adjusted as follows:" % eff,
                                       LATO, BODY, RIGHT - L)[:2]):
            _put(c, L, 261.75 + 18.75 * i, line)
    else:
        _put(c, L, 261.75, "This is to formally inform you that effective")
        _rule(c, 275.25, 365.25, 266.25, FILL, 0.75)
        _put(c, 365.25, 261.75, ", your salary will be adjusted as")
        _put(c, L, 280.5, "follows:")

    # the salary table
    _rule(c, L, RIGHT, 297.0, NAVY, 0.75)
    _put(c, L, 316.5, "Previous salary")
    _put(c, V, 316.5, d.get("previous"))
    _rule(c, L, RIGHT, 327.75, ROW, 0.75)
    _put(c, L, 349.5, "New salary", BOLD)
    _put(c, V, 350.25, d.get("new"), ARCH, 15.75, NAVY)
    _rule(c, L, RIGHT, 362.25, ROW, 0.75)
    _put(c, L, 381.75, "Effective")
    _fit(c, V, 381.75, eff[:1].upper() + eff[1:], LATO, BODY, RIGHT - V)
    _rule(c, L, RIGHT, 393.0, ROW, 0.75)
    _put(c, L, 412.5, "Type of adjustment")
    for i, (key, label) in enumerate(TYPES):
        x, top, on = (V, 408.0)[i % 2], 402.75 + 21.75 * (i // 2), d.get("type") == key
        _tick_box(c, x, top, on)
        _put(c, x + 18, top + 9.75, label, BOLD if on else LATO)
    if d.get("type") == "other" and d.get("other"):
        _fit(c, 465.0, 434.25, d["other"], BOLD, BODY, RIGHT - 465.0, least=6.5)
    else:
        _rule(c, 465.0, 543.0, 435.75, FILL, 0.75)
    _rule(c, L, RIGHT, 444.75, NAVY, 0.75)

    # the close
    _put(c, L, 474.0, "This adjustment is based on performance evaluation, company policy, and/or business")
    _put(c, L, 492.0, "considerations. All other terms and conditions of your employment remain unchanged.")
    _put(c, L, 519.0, "We appreciate your continued contribution to the company and encourage you to maintain a high")
    _put(c, L, 537.0, "level of performance.")
    _put(c, L, 564.0, "Sincerely,")
    s = d.get("signer") or {}
    if s.get("png"):
        _signature(c, L, 602.25, 180.0, s["png"])
    _rule(c, L, 243.0, 602.25, INK, 0.75)
    _fit(c, L, 619.5, s.get("name"), BOLD, BODY, 240)
    _put(c, L, 633.75, s.get("dept") or "HR Department, Hi-Escorp", LATO, 10.125, SLATE)
    for i, line in enumerate((s.get("lines") or [])[:2]):
        _put(c, RIGHT, 624.0 + 9.75 * i, line, LATO, 7.0, SLATE, align="right")

    # the acknowledgement
    _rule(c, L, RIGHT, 653.25, NAVY, 1.5)
    _put(c, L, 678.75, "Acknowledgment", ARCH, 12.75, NAVY)
    _put(c, L, 699.0, "I acknowledge receipt of this Salary Adjustment Notice.")
    e = d.get("received") or {}
    for i, line in enumerate((e.get("lines") or [])[:2]):
        _put(c, RIGHT, 689.25 + 9.75 * i, line, LATO, 7.0, SLATE, align="right")
    if e.get("png"):
        _signature(c, L, 737.25, 177.0, e["png"])
    if e.get("name"):
        _fit(c, 258.0, 731.25, e["name"], BOLD, BODY, 165)
    if e.get("date"):
        _fit(c, R3, 731.25, e["date"], BOLD, BODY, RIGHT - R3)
    for x0, x1, lab in ((L, 240.0, "Employee signature"), (258.0, 423.0, "Printed name"), (R3, RIGHT, "Date")):
        _rule(c, x0, x1, 737.25, INK, 0.75)
        _put(c, x0, 751.5, lab, LATO, SMALL, SLATE)


def build_salary_notice_pdf_bytes(notice):
    buf = io.BytesIO()
    c = _canvas.Canvas(buf, pagesize=(PAGE_W, PAGE_H))
    c.setTitle("Salary Adjustment Notice")
    c.setAuthor(COMPANY)
    _draw(c, notice or {})
    c.showPage()
    c.save()
    return buf.getvalue()


# ── a Code.gs record → the letter ─────────────────────────────────────────────────────────────────
def long_date(v):
    """'2026-12-22' → 'December 22, 2026'."""
    d = _ymd(v)
    return "%s %d, %d" % (_MONTHS[d.month - 1], d.day, d.year) if d else ""


def cutoff_text(period):
    """'2027-01-A' → 'December 26, 2026 – January 10, 2027 cutoff' (mirrors snCutoffText in js/salary-notice.js)."""
    try:
        y, m, half = str(period).split("-")
        y, m = int(y), int(m)
        if half == "A":
            a, b = _date(y - 1, 12, 26) if m == 1 else _date(y, m - 1, 26), _date(y, m, 10)
        elif half == "B":
            a, b = _date(y, m, 11), _date(y, m, 25)
        else:
            return ""
    except Exception:
        return ""
    A, B = _MONTHS[a.month - 1], _MONTHS[b.month - 1]
    if a.year != b.year:
        return "%s %d, %d – %s %d, %d cutoff" % (A, a.day, a.year, B, b.day, b.year)
    return "%s %d – %s%d, %d cutoff" % (A, a.day, "" if A == B else B + " ", b.day, b.year)


def money_text(amount, unit):
    try:
        v = "{:,.2f}".format(float(amount or 0))
    except Exception:
        v = "0.00"
    return v + (" per cutoff" if unit == "cutoff" else " per day")


def _stamp(iso):
    """'2026-12-22T06:14:00.000Z' → 'December 22, 2026, 2:14 PM' (Manila is UTC+8 all year), and the date alone."""
    try:
        t = _datetime.strptime(str(iso)[:19], "%Y-%m-%dT%H:%M:%S") + _timedelta(hours=8)
    except Exception:
        return "", ""
    day = "%s %d, %d" % (_MONTHS[t.month - 1], t.day, t.year)
    return "%s, %d:%02d %s" % (day, t.hour % 12 or 12, t.minute, "AM" if t.hour < 12 else "PM"), day


def _mark(sig, images):
    """The picture and the two small lines of a signature that stands; a sentence instead when it does not."""
    if not sig:
        return None, []
    if sig.get("state") != "valid":
        return None, ["The signature could not be verified" if sig.get("state") == "broken" else "Changed after signing"]
    try:
        png = base64.b64decode((images or {}).get(sig.get("imageId")) or "", validate=True) or None
        if png:
            Image.open(io.BytesIO(png), formats=("PNG",)).verify()
    except Exception:
        png = None
    if not png:
        return None, ["The signature could not be verified"]
    return png, ["Signed electronically " + _stamp(sig.get("at"))[0], "Ref " + str(sig.get("ref") or "")]


def notice_from_record(rec, images=None):
    rec = rec or {}
    last, _, first = str(rec.get("employee") or "").partition(",")
    full = _proper(first.strip() + " " + last.strip())
    sigs = rec.get("sig") or {}
    spng, slines = _mark(sigs.get("issued"), images)
    epng, elines = _mark(sigs.get("received"), images)
    by_director = rec.get("signerRole") == "director"
    title = str(rec.get("title") or "").strip()
    return {
        "date": long_date(rec.get("letterDate")), "name": full, "position": str(rec.get("position") or ""),
        "department": str(rec.get("department") or ""), "greeting": (title + " " + _proper(last)).strip() if title else full,
        "previous": money_text(rec.get("prevAmount"), rec.get("prevUnit")), "new": money_text(rec.get("newAmount"), rec.get("newUnit")),
        "effective": cutoff_text(rec.get("cutoff")), "type": rec.get("type"), "other": str(rec.get("typeOther") or ""),
        "signer": {"name": str(rec.get("signerName") or ""), "dept": "Director, Hi-Escorp" if by_director else "HR Department, Hi-Escorp",
                   "png": spng, "lines": slines},
        "received": {"name": full if epng else "", "date": _stamp((sigs.get("received") or {}).get("at"))[1] if epng else "",
                     "png": epng, "lines": elines},
    }
