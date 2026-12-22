"""A422 — the Daily Time Record PDF, drawn to Neil's design (9 Dec 2026).

One A4 portrait page per employee. Sizes in the spec are screen pixels on a 794 × 1123 px page, so every
measure here goes through px(): 1 px = 595.28 / 794 pt. Fonts are the vendored Archivo and Lato that the
quotation PDF already registers; colours, bars, the info box, the two-tier table, rest-day rows, the total
row, the signatures and the footer follow the spec top to bottom.

build_dtr_pdf_bytes(pages) takes a list of page dicts (or one), each:
  name, position, covered, year, pill            — the header and info box words (already in capitals)
  days: [{weekday, date, type, in1, out1, in2, out2, hours, remark}]   — type 'rest' merges its row
  present (int), hours (text)                    — the total row
  signatures: {employee, prepared, checked, approved}
  confirmed: '' | 'Confirmed in the portal, 12 Oct 2026'   — the one addition to the design (8 px grey)
  signs: {employee: {png, lines}, prepared: {…}}           — A437: the signature picture over the line, and what is
                                                             printed under the name (who signed is the name itself)
dtr_page_from_record(rec, settings, images) turns a Code.gs DTR record into that dict.
"""
import base64
import io
import logging
from datetime import date as _date, datetime as _datetime, timedelta as _timedelta

from PIL import Image
from reportlab.lib.colors import Color, HexColor, white, black
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas as _canvas

from pdf_generators import flow_quotation_pdf as _q   # registers Archivo + Lato (with Helvetica fallbacks)

logger = logging.getLogger(__name__)

PAGE_W, PAGE_H = 595.2756, 841.8898
_PX = PAGE_W / 794.0


def px(v):
    return v * _PX


NAVY = HexColor("#1F3A63")
RED = HexColor("#C0392B")
FILL = HexColor("#EDEFF3")
FILL_ROW = HexColor("#EEF0F4")
LINE = HexColor("#C9CED6")
LINE_SOFT = HexColor("#D5D9E0")
PILL_LINE = HexColor("#C0C8D3")
GREY_TXT = HexColor("#6B7280")

ARCH_B = _q._FACE["Archivo-Bold"]
ARCH_XB = _q._FACE["Archivo-ExtraBold"]
ARCH_SB = _q._FACE["Archivo-SemiBold"]
LATO = _q._FACE["Lato"]
LATO_B = _q._FACE["Lato-Bold"]

MARGIN = px(44)
CONTENT_W = PAGE_W - 2 * MARGIN

_LOGO = None


def _logo():
    """The logo cropped to what is actually drawn (the file carries a wide transparent border)."""
    global _LOGO
    if _LOGO is None:
        try:
            im = Image.open(_q._LOGO_PATH).convert("RGBA")
            box = im.getbbox()
            _LOGO = im.crop(box) if box else im
        except Exception:
            logger.warning("dtr_pdf: logo unavailable")
            _LOGO = False
    return _LOGO


def _w(text, font, size, cs=0.0):
    return stringWidth(text, font, size) + cs * max(0, len(text) - 1)


def _text(c, x, y, text, font, size, color=black, cs=0.0, align="left"):
    """One line at baseline y, with letter spacing; align left / right / center on x."""
    if align == "right":
        x -= _w(text, font, size, cs)
    elif align == "center":
        x -= _w(text, font, size, cs) / 2
    t = c.beginText()
    t.setTextOrigin(x, y)
    t.setFont(font, size)
    t.setCharSpace(cs)
    t.setFillColor(color)
    t.textOut(text)
    c.drawText(t)


def _wrap(text, font, size, width, cs=0.0):
    words, lines, cur = str(text or "").split(), [], ""
    for wd in words:
        cand = (cur + " " + wd).strip()
        if cur and _w(cand, font, size, cs) > width:
            lines.append(cur)
            cur = wd
        else:
            cur = cand
    if cur:
        lines.append(cur)
    return lines or [""]


def _gradient(c, x, y, w, h):
    """The 135° navy-to-red fade, clipped to a rectangle (PDF y points up: start at the top-left)."""
    c.saveState()
    p = c.beginPath()
    p.rect(x, y, w, h)
    c.clipPath(p, stroke=0, fill=0)
    c.linearGradient(x, y + h, x + w, y, [NAVY, RED], extend=True)
    c.restoreState()


def _alpha(color, a):
    return Color(color.red, color.green, color.blue, alpha=a)


def _draw_page(c, d):
    top = PAGE_H

    # 1. top bar — 8 px, full width
    _gradient(c, 0, top - px(8), PAGE_W, px(8))

    # 2. header, 22 px below the bar
    hy = top - px(8) - px(22)
    lg = _logo()
    logo_h = px(52)
    if lg:
        lw = logo_h * lg.size[0] / lg.size[1]
        c.drawImage(ImageReader(lg), MARGIN, hy - logo_h, width=lw, height=logo_h, mask="auto")
    y = hy - logo_h - px(8) - px(13) * 0.8
    _text(c, MARGIN, y, "H.O. ESTUR CORPORATION", ARCH_B, px(13))
    y -= px(10.5) * 1.55
    _text(c, MARGIN, y, "Blk 90 Lot 2 & 4 Ph 1 University Heights, Brgy Kaypian,", LATO, px(10.5))
    y -= px(10.5) * 1.55
    _text(c, MARGIN, y, "San Jose Del Monte, Bulacan, Philippines 3023", LATO, px(10.5))
    left_bottom = y - px(4)

    rx = PAGE_W - MARGIN
    ty = hy - px(34) * 0.78
    _text(c, rx, ty, "DAILY TIME", ARCH_XB, px(34), NAVY, cs=-px(0.6), align="right")
    ty -= px(34) * 0.92
    _text(c, rx, ty, "RECORD", ARCH_XB, px(34), NAVY, cs=-px(0.6), align="right")
    # the pill, 10 px below the title
    pill = d.get("pill", "")
    p_size, p_cs = px(10.5), px(1.4)
    p_h = px(26)
    p_w = px(14) + px(6) + px(8) + _w(pill, LATO_B, p_size, p_cs) + px(14)
    p_top = ty - px(34) * 0.22 - px(10)
    p_x = rx - p_w
    c.setFillColor(FILL)
    c.setStrokeColor(PILL_LINE)
    c.setLineWidth(px(1))
    c.roundRect(p_x, p_top - p_h, p_w, p_h, p_h / 2, stroke=1, fill=1)
    c.setFillColor(RED)
    c.circle(p_x + px(14) + px(3), p_top - p_h / 2, px(3), stroke=0, fill=1)
    _text(c, p_x + px(14) + px(6) + px(8), p_top - p_h / 2 - p_size * 0.35, pill, LATO_B, p_size, RED, cs=p_cs)
    header_bottom = min(left_bottom, p_top - p_h)

    # 3. employee info box, 18 px below the header
    box_top = header_bottom - px(18)
    ratios = [1.35, 1.1, 1.25, 0.6]
    widths = [CONTENT_W * r / sum(ratios) for r in ratios]
    cells = [("NAME", d.get("name", "")), ("POSITION", d.get("position", "")),
             ("MONTH COVERED", d.get("covered", "")), ("YEAR", d.get("year", ""))]
    pad_x, pad_top, v_size, l_size = px(16), px(16), px(13.5), px(9)
    wrapped = [_wrap(v.upper(), ARCH_B, v_size, w - 2 * pad_x) for (_, v), w in zip(cells, widths)]
    lines = max(len(wl) for wl in wrapped)
    box_h = pad_top + l_size + px(3) + v_size * 1.25 * lines + px(14)
    c.setStrokeColor(LINE_SOFT)
    c.setFillColor(white)
    c.setLineWidth(px(1))
    c.roundRect(MARGIN, box_top - box_h, CONTENT_W, box_h, px(6), stroke=1, fill=1)
    # the 3 px navy stripe on the left edge, inside the rounded corner
    c.saveState()
    p = c.beginPath()
    p.roundRect(MARGIN, box_top - box_h, CONTENT_W, box_h, px(6))
    c.clipPath(p, stroke=0, fill=0)
    c.setFillColor(NAVY)
    c.rect(MARGIN, box_top - box_h, px(3), box_h, stroke=0, fill=1)
    c.restoreState()
    x = MARGIN
    for i, ((label, _), w, wl) in enumerate(zip(cells, widths, wrapped)):
        if i:
            c.setStrokeColor(LINE_SOFT)
            c.line(x, box_top - box_h, x, box_top)
        ly = box_top - pad_top - l_size * 0.8
        _text(c, x + pad_x, ly, label, LATO_B, l_size, RED, cs=px(1.8))
        vy = ly - px(3) - v_size
        for ln in wl:
            _text(c, x + pad_x, vy, ln, ARCH_B, v_size)
            vy -= v_size * 1.25
        x += w

    # 4. the attendance table, 16 px below the box
    t_top = box_top - box_h - px(16)
    col_w = [px(150), px(62), px(62), px(62), px(62), px(58)]
    col_w.append(CONTENT_W - sum(col_w))
    col_x = [MARGIN]
    for w in col_w[:-1]:
        col_x.append(col_x[-1] + w)
    head_h = px(52)
    tier = px(26)
    _gradient(c, MARGIN, t_top - head_h, CONTENT_W, head_h)
    soft = _alpha(white, 0.30)
    c.setStrokeColor(soft)
    c.setLineWidth(px(1))
    for i in range(1, 7):                       # column dividers
        if i in (2, 4):                          # inside MORNING / AFTERNOON only the lower tier divides
            c.line(col_x[i], t_top - head_h, col_x[i], t_top - tier)
        else:
            c.line(col_x[i], t_top - head_h, col_x[i], t_top)
    c.line(col_x[1], t_top - tier, col_x[5], t_top - tier)   # the line between the two tiers
    hs = px(9.5)
    _text(c, col_x[0] + px(12), t_top - head_h / 2 - hs * 0.35, "DATE", ARCH_B, hs, white, cs=px(0.6))
    _text(c, col_x[1] + col_w[1], t_top - tier / 2 - hs * 0.35, "MORNING", ARCH_B, hs, white, cs=px(0.6), align="center")
    _text(c, col_x[3] + col_w[3], t_top - tier / 2 - hs * 0.35, "AFTERNOON", ARCH_B, hs, white, cs=px(0.6), align="center")
    ss = px(9)
    for i, lab in zip((1, 2, 3, 4), ("TIME IN", "TIME OUT", "TIME IN", "TIME OUT")):
        _text(c, col_x[i] + col_w[i] / 2, t_top - tier - (head_h - tier) / 2 - ss * 0.35, lab, ARCH_SB, ss, white, cs=px(0.3), align="center")
    _text(c, col_x[5] + col_w[5] / 2, t_top - head_h / 2 + hs * 0.25, "TOTAL", ARCH_B, hs, white, cs=px(0.6), align="center")
    _text(c, col_x[5] + col_w[5] / 2, t_top - head_h / 2 - hs * 1.0, "HOURS", ARCH_B, hs, white, cs=px(0.6), align="center")
    _text(c, col_x[6] + px(12), t_top - head_h / 2 - hs * 0.35, "REMARKS", ARCH_B, hs, white, cs=px(0.6))

    # rows: at least 38 px each, shrunk only when a long cutoff would otherwise leave the page
    days = d.get("days", [])
    total_h = px(44)
    footer_h = px(44)
    sig_block = px(22) + px(9) + px(40) + px(1.5) + px(6) + px(12) + px(12) + px(22)
    room = (t_top - head_h) - (footer_h + sig_block + total_h + px(18))
    # at least 38 px (the spec); up to 42 px when there is room, as in Neil's sample; under 38 only to stay on one page
    row_h = max(px(30), min(px(42), room / len(days))) if days else px(38)
    y = t_top - head_h
    c.setLineWidth(px(1))
    for day in days:
        rest = day.get("type") == "rest"
        if rest:
            c.setFillColor(FILL_ROW)
            c.rect(MARGIN, y - row_h, CONTENT_W, row_h, stroke=0, fill=1)
        c.setStrokeColor(LINE)
        c.rect(MARGIN, y - row_h, CONTENT_W, row_h, stroke=1, fill=0)
        dividers = (1, 6) if rest else (1, 2, 3, 4, 5, 6)
        for i in dividers:
            c.line(col_x[i], y - row_h, col_x[i], y)
        mid = y - row_h / 2
        _text(c, col_x[0] + px(12), mid + px(2), day.get("weekday", ""), LATO_B, px(12))
        _text(c, col_x[0] + px(12), mid - px(12), day.get("date", ""), LATO, px(10.5))
        if rest:
            span_x = col_x[1] + (col_x[6] - col_x[1]) / 2
            _text(c, span_x, mid - px(9.5) * 0.35, "REST DAY", LATO_B, px(9.5), NAVY, cs=px(4.5), align="center")
        else:
            for i, k in zip((1, 2, 3, 4), ("in1", "out1", "in2", "out2")):
                _text(c, col_x[i] + col_w[i] / 2, mid - px(12) * 0.35, str(day.get(k) or ""), LATO, px(12), align="center")
            hrs = str(day.get("hours", ""))
            _text(c, col_x[5] + col_w[5] / 2, mid - px(12) * 0.35, hrs, LATO_B, px(12), align="center")
            rem = str(day.get("remark") or "")
            if rem:
                rl = _wrap(rem.upper(), LATO_B, px(10.5), col_w[6] - px(24), px(0.4))
                ry = mid + (len(rl) - 1) * px(10.5) * 0.6 - px(10.5) * 0.35
                for ln in rl[:2]:
                    _text(c, col_x[6] + px(12), ry, ln, LATO_B, px(10.5), RED, cs=px(0.4))
                    ry -= px(10.5) * 1.2
        y -= row_h

    # the total row, solid navy
    c.setFillColor(NAVY)
    c.rect(MARGIN, y - total_h, CONTENT_W, total_h, stroke=0, fill=1)
    c.setStrokeColor(_alpha(white, 0.25))
    for i in (5, 6):
        c.line(col_x[i], y - total_h, col_x[i], y)
    mid = y - total_h / 2
    lab = "TOTAL OF PRESENT"
    _text(c, col_x[0] + px(12), mid - px(11) * 0.35, lab, ARCH_B, px(11), white, cs=px(0.8))
    present = d.get("present", 0)
    _text(c, col_x[0] + px(12) + _w(lab, ARCH_B, px(11), px(0.8)) + px(10), mid - px(11) * 0.35,
          "%s day%s" % (present, "" if present == 1 else "s"), LATO, px(11), white)
    _text(c, col_x[5] + col_w[5] / 2, mid - px(15) * 0.35, str(d.get("hours", "")), ARCH_XB, px(15), white, align="center")
    _text(c, col_x[6] + px(12), mid - px(10.5) * 0.35, "hours rendered", LATO, px(10.5), white)

    # 7. footer bar
    _gradient(c, 0, 0, PAGE_W, footer_h)
    _text(c, MARGIN, footer_h / 2 - px(11) * 0.35, "H.O. ESTUR CORPORATION", ARCH_XB, px(11), white, cs=px(0.5))
    _text(c, PAGE_W - MARGIN, footer_h / 2 - px(11) * 0.35, "hi-escorp@hiescorp.com  ·  www.hiescorp.com", LATO, px(11), white, align="right")

    # 6. signatures, 22 px above the footer (5. the open space between is whatever is left)
    sig = d.get("signatures") or {}
    gap = px(22)
    col = (CONTENT_W - 3 * gap) / 4
    base = footer_h + px(22)
    name_y = base + px(12) + px(4)
    line_y = name_y + px(12) + px(6) - px(4)
    label_y = line_y + px(40)
    items = [("SIGNATURE OF EMPLOYEE", sig.get("employee", "")), ("PREPARED BY", sig.get("prepared", "")),
             ("CHECKED BY", sig.get("checked", "")), ("APPROVED BY", sig.get("approved", ""))]
    for i, (lab, nm) in enumerate(items):
        x = MARGIN + i * (col + gap)
        _text(c, x, label_y, lab, LATO_B, px(9), RED, cs=px(1.8))
        c.setStrokeColor(black)
        c.setLineWidth(px(1.5))
        c.line(x, line_y, x + col, line_y)
        _text(c, x, line_y - px(6) - px(12) * 0.8, nm, ARCH_B, px(12))
        mark = (d.get("signs") or {}).get(("employee", "prepared", "", "")[i])
        if mark:
            if mark.get("png"):
                _draw_signature(c, x, line_y, col, mark["png"])
            for k, line in enumerate(mark.get("lines") or []):
                size = px(8) * min(1, col / max(1, _w(line, LATO, px(8))))
                _text(c, x, line_y - px(6) - px(12) * 0.8 - px(12) - k * px(10.5), line, LATO, size, GREY_TXT)
        elif i == 0 and d.get("confirmed"):
            _text(c, x, line_y - px(6) - px(12) * 0.8 - px(12), d["confirmed"], LATO, px(8), GREY_TXT)


def _draw_signature(c, x, line_y, col, png):
    """A437 — the signature picture (transparent PNG) sitting on the line, crossing it a little, as a pen does."""
    im = Image.open(io.BytesIO(png)).convert("RGBA")
    h = px(42)
    w = h * im.width / im.height
    if w > col * 0.86:
        w = col * 0.86
        h = w * im.height / im.width
    c.drawImage(ImageReader(im), x + px(6), line_y - px(5), w, h, mask="auto")


def build_dtr_pdf_bytes(pages):
    """One page per DTR. `pages` is a dict or a list of dicts (see the module docstring)."""
    if isinstance(pages, dict):
        pages = [pages]
    buf = io.BytesIO()
    c = _canvas.Canvas(buf, pagesize=(PAGE_W, PAGE_H))
    c.setTitle("Daily Time Record")
    c.setAuthor("H.O. Estur Corporation")
    for d in pages:
        _draw_page(c, d)
        c.showPage()
    c.save()
    return buf.getvalue()


# ── a Code.gs DTR record → a page ─────────────────────────────────────────────────────────────────
_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
           "November", "December"]
_DOW = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def _ymd(s):
    try:
        y, m, d = (int(x) for x in str(s)[:10].split("-"))
        return _date(y, m, d)
    except Exception:
        return None


def period_labels(period):
    """Mirrors dtrLabels() in dashboard/js/dtr-model.js (tests/flow/dtr_pdf.py holds them equal)."""
    try:
        y, m, half = str(period).split("-")
        y, m = int(y), int(m)
    except Exception:
        return {"pill": "", "covered": "", "year": ""}
    if half == "A":
        py, pm = (y - 1, 12) if m == 1 else (y, m - 1)
        a, b = _date(py, pm, 26), _date(y, m, 10)
    else:
        a, b = _date(y, m, 11), _date(y, m, 25)
    A, B = _MONTHS[a.month - 1], _MONTHS[b.month - 1]
    cross = a.year != b.year
    pill = "ATTENDANCE · %s %d%s – %s %d, %d" % (A[:3], a.day, (", %d" % a.year) if cross else "", B[:3], b.day, b.year)
    return {"pill": pill.upper(), "covered": ("%s %d – %s %d" % (A, a.day, B, b.day)).upper(),
            "year": ("%d–%d" % (a.year, b.year)) if cross else str(b.year)}


def _proper(s):
    out = []
    for word in str(s or "").lower().split():
        out.append("-".join(p[:1].upper() + p[1:] for p in word.split("-")))
    return " ".join(out)


def hours_text(v):
    try:
        f = round(float(v or 0), 2)
    except Exception:
        return ""
    return str(int(round(f))) if f == round(f) else "%.2f" % f


def _manila(iso):
    """'2027-01-26T06:14:00.000Z' → '26 Jan 2027, 2:14 PM' (Manila is UTC+8 all year)."""
    try:
        t = _datetime.strptime(str(iso)[:19], "%Y-%m-%dT%H:%M:%S") + _timedelta(hours=8)
    except Exception:
        return ""
    return "%d %s %d, %d:%02d %s" % (t.day, _MONTHS[t.month - 1][:3], t.year, t.hour % 12 or 12, t.minute, "AM" if t.hour < 12 else "PM")


def _signs(sig, images):
    """A437 — Code.gs says which signatures stand ('valid'), and gives the picture of those only."""
    out = {}
    for role in ("employee", "prepared"):
        s = (sig or {}).get(role)
        if not s:
            continue
        png = None
        if s.get("state") == "valid":
            try:
                png = base64.b64decode((images or {}).get(s.get("imageId")) or "", validate=True) or None
                if png:
                    Image.open(io.BytesIO(png), formats=("PNG",)).verify()
            except Exception:
                png = None
        if png:
            out[role] = {"png": png, "lines": ["Signed electronically · " + _manila(s.get("at")), "Ref " + str(s.get("ref") or "")]}
        elif s.get("state") == "changed":
            out[role] = {"png": None, "lines": ["Changed after signing", "Waiting for a new signature"]}
        else:                                                    # the row or the picture was altered by hand
            out[role] = {"png": None, "lines": ["The signature could not be verified"]}
    return out


def dtr_page_from_record(rec, settings=None, images=None):
    """rec: one DTR from Code.gs (getDtrForPdf). settings: {checkedBy, approvedBy}. images: {imageId: base64 PNG}."""
    rec = rec or {}
    settings = settings or {}
    labels = period_labels(rec.get("period"))
    last, _, first = str(rec.get("employee") or "").partition(",")
    full = _proper(first.strip() + " " + last.strip())
    days = []
    for d in rec.get("days") or []:
        dt = _ymd(d.get("date"))
        rest = d.get("type") == "rest"
        days.append({
            "weekday": _DOW[dt.weekday()] if dt else "",
            "date": ("%d %s %d" % (dt.day, _MONTHS[dt.month - 1], dt.year)) if dt else str(d.get("date") or ""),
            "type": d.get("type") or "work",
            "in1": "" if rest else d.get("in1") or "", "out1": "" if rest else d.get("out1") or "",
            "in2": "" if rest else d.get("in2") or "", "out2": "" if rest else d.get("out2") or "",
            "hours": "" if rest else hours_text(d.get("hours")),
            "remark": "" if rest else ("LATE" if d.get("late") and not d.get("remark") else d.get("remark") or ""),
        })
    confirmed = ""
    if str(rec.get("employeeAnswer") or "") == "confirmed":
        at = _ymd(rec.get("answeredAt"))
        if at:
            confirmed = "Confirmed in the portal, %d %s %d" % (at.day, _MONTHS[at.month - 1][:3], at.year)
    return {
        "name": full.upper(), "position": str(rec.get("position") or "").upper(),
        "covered": labels["covered"], "year": labels["year"], "pill": labels["pill"],
        "days": days, "present": int(rec.get("daysPresent") or 0), "hours": hours_text(rec.get("totalHours")),
        "signs": _signs(rec.get("sig"), images),
        "signatures": {"employee": full, "prepared": str(rec.get("preparedBy") or ""),
                       "checked": str(settings.get("checkedBy") or "Neil Estur"),
                       "approved": str(settings.get("approvedBy") or "Hilario Estur")},
        "confirmed": confirmed,
    }
