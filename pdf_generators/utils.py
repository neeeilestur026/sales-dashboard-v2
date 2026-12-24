"""Shared PDF utility functions used across all blueprint PDF generators."""

import os
import re
import shutil
import errno
import time
import html
import logging
from datetime import date, datetime, timedelta, timezone
from dateutil.parser import parse as dateutil_parse
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from reportlab.lib import colors

logger = logging.getLogger(__name__)


def sanitize_filename(s):
    """Sanitize filename by removing invalid characters and replacing spaces."""
    if not s:
        return "Unknown"
    # Sheets returns numeric-looking cells (doc numbers, supplier names) as numbers — coerce first.
    s = re.sub(r"[^\w\s-]", "", str(s).strip()).replace(" ", "_")
    return s if s else "Unknown"


# ── Manila-correct dates (A179) ───────────────────────────────────────────────
# Dates in this system are Manila CALENDAR dates. Sheets stores them as datetimes at Manila
# midnight, so getValues serialises them as '…T16:00:00.000Z' — the day BEFORE in UTC. So a
# naive str()[:10] is one day early, and strptime('%Y-%m-%d') on such a value raises (which is
# how a supplier PO came to print today's date instead of its own: see po_pdf).
#
# These are the Python twin of flowDate() in dashboard/js/flow-api.js. The two must agree to the
# day, because the A123 PDF-freshness stamp is compared against the record on the client AND
# again inside FlowAPI.gs, where a mismatch is a hard refusal to approve.
try:
    from zoneinfo import ZoneInfo          # stdlib on 3.11 (runtime.txt)
    PH_TZ = ZoneInfo("Asia/Manila")
except Exception:                          # a container without tzdata
    PH_TZ = timezone(timedelta(hours=8))   # exact, not an approximation — PH has had no DST since 1978

_YMD_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")


def ph_date(value):
    """Any incoming date value -> a Manila-correct ``datetime.date``, or None.

    Handles a bare 'YYYY-MM-DD' (taken verbatim — it is already a Manila calendar date, and
    re-parsing it could only shift it), an ISO timestamp with a zone, a long-form 'July 30, 2026',
    and date/datetime objects. A naive timestamp is read as Manila local, which is this system's
    storage convention and the only thing our own date inputs produce.

    Returns None for empty, unparseable, or numeric input — never a guess, and never today. A
    document that invents a date is worse than one showing a blank. Numbers are deliberately not
    read as spreadsheet serials: guessing the epoch would print a confidently wrong date.
    """
    if value is None:
        return None
    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, date):
        return value                       # a plain date carries no zone to convert
    else:
        s = str(value).strip()
        if not s:
            return None
        m = _YMD_RE.match(s)
        if m:
            try:
                return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
            except ValueError:
                return None                # e.g. '2026-13-45'
        try:
            dt = dateutil_parse(s, dayfirst=False)
        except (ValueError, OverflowError, TypeError):
            return None
    return dt.date() if dt.tzinfo is None else dt.astimezone(PH_TZ).date()


def ph_date_ymd(value, default=""):
    """Machine form: Manila-correct 'YYYY-MM-DD' — for payloads and strict parsers."""
    d = ph_date(value)
    return d.isoformat() if d else default


def ph_date_long(value, default=""):
    """Document form: Manila-correct 'July 30, 2026' — what prints on a PDF.

    Idempotent: feeding it its own output round-trips, so formatting twice cannot corrupt a date.
    """
    d = ph_date(value)
    return d.strftime("%B %d, %Y") if d else default


def ph_date_slash(value, default=""):
    """Form field: Manila-correct '07/30/2026' — the travel-allowance forms are laid out for it.

    NOT idempotent in the way ph_date_long is: its own output re-parses as MONTH/day/year, which is
    what it wrote, so a double format is harmless here — but a European 'dd/mm/yyyy' string fed in
    would be read the American way round. Everything upstream stores ISO, so that path does not exist
    today; do not start feeding it slash dates from a user field without deciding the order first.
    """
    d = ph_date(value)
    return d.strftime("%m/%d/%Y") if d else default


def safe_replace(src, dst, retries=3, delay=0.25):
    """Replace src -> dst robustly: try os.replace, then fallback to copy+unlink with retries."""
    last_exc = None
    for attempt in range(1, retries + 1):
        try:
            os.replace(src, dst)
            return
        except OSError as e:
            last_exc = e
            try:
                os.rename(src, dst)
                return
            except Exception:
                pass
            try:
                shutil.copyfile(src, dst)
                os.unlink(src)
                return
            except OSError as e2:
                last_exc = e2
                if getattr(e2, 'errno', None) in (errno.ESTALE, errno.EIO, errno.EBUSY):
                    time.sleep(delay)
                    continue
                raise
    raise last_exc or OSError(f"Failed to move {src} to {dst}")


def safe_remove(path, retries=3, delay=0.25):
    """Remove a file with retries to mitigate transient errors."""
    if not path:
        return
    last_exc = None
    for attempt in range(1, retries + 1):
        try:
            if os.path.exists(path):
                os.remove(path)
            return
        except OSError as e:
            last_exc = e
            if getattr(e, 'errno', None) in (errno.ESTALE, errno.EIO, errno.EBUSY, errno.EACCES):
                time.sleep(delay)
                continue
            logger.error(f"safe_remove error for {path}: {e}")
            break
    try:
        if os.path.exists(path):
            os.remove(path)
    except Exception as e:
        logger.error(f"safe_remove final attempt failed for {path}: {e}")


def format_bullet_description(description, description_style):
    """Format description as plain text with support for markdown-like bullets.
       Returns a ReportLab Paragraph."""
    if not description or not description.strip():
        return Paragraph("", description_style)
    lines = description.splitlines()
    out_lines = []
    for raw in lines:
        line = raw.rstrip()
        if not line.strip():
            out_lines.append("<br/>")
            continue
        stripped = line.lstrip()
        if stripped.startswith("- ") or stripped.startswith("* "):
            content = stripped[2:].strip()
            escaped = html.escape(content)
            out_lines.append(f"&bull; {escaped}")
        elif re.match(r"^\d+\.\s+", stripped):
            m = re.match(r"^(\d+\.)\s+(.*)$", stripped)
            if m:
                num, rest = m.groups()
                out_lines.append(f"{num} {html.escape(rest.strip())}")
            else:
                out_lines.append(html.escape(stripped))
        else:
            leading_spaces = len(line) - len(stripped)
            prefix = "&nbsp;" * leading_spaces if leading_spaces > 0 else ""
            out_lines.append(f"{prefix}{html.escape(stripped)}")
    text = "<br/>".join(out_lines)
    return Paragraph(text, description_style)


def get_static_path(*parts):
    """Get the absolute path to a file in the static directory."""
    base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, "static", *parts)


# ── A213: the scope-of-supply heading, printed INSIDE the items table ─────────
# It lives here because two modules need the same string and must not drift: flow_quotation_pdf.py
# prints it, and quotation_parser.py has to recognise it to know that the rows below belong to no
# item. Before this constant the renderer's headings and the parser's terminators were two
# independent copies of the same knowledge — which is the bug class, not just the bug.
#
# CAREFUL if you rename it. quotation_parser._ITEM_STOP holds prefixes that END the item table
# ("SCOPEOFSUPPLY", "EXCLUSIONS", …). This heading must NOT start with any of them, or the importer
# will stop reading items at the first one. The parser asserts exactly that next to _ITEM_STOP.
# A276 — the document titles. "QUOTATION" is what ~102 existing records render and must not move;
# a SERVICE QUOTATION is the same document quoting work or the hire of a tool rather than the sale
# of one. Held here beside the headings for the same reason they are: the renderer draws them and
# quotation_parser has to recognise them coming back.
QUO_DOC_TITLE = "QUOTATION"
QUO_SERVICE_DOC_TITLE = "SERVICE QUOTATION"
QUO_BUDGET_DOC_TITLE = "BUDGET QUOTATION"   # A452 — a price for planning only; the page says it is not for order

# A276 — a service item's inclusions carry no item number. A240 put one on the supply heading so five
# repetitions stopped reading as a repeated title; a service quotation has a handful of lines, each
# visually its own block under its own photo, so the number is noise there.
QUO_SERVICE_ITEM_HEADING = "INCLUSIONS"

# A276 — the prose conditions of a hire, which the four-up strip below it has no room for.
QUO_SERVICE_TERMS_HEADING = "RENTAL TERMS & CONDITIONS"

QUO_SCOPE_INTABLE_HEADING = "INCLUSIONS — SCOPE OF SUPPLY"

# A240 — the heading over ONE item's own scope block, e.g. "ITEM 01 — SCOPE OF SUPPLY". This reverses
# A235's decision to leave per-item blocks unheaded: once several items each carry inclusions, a
# reader needs to be told which item's they are, and the client's own mock-up asks for it.
#
# THE ITEM NUMBER COMES FIRST, AND THAT IS NOT A STYLE CHOICE. _ITEM_STOP holds "SCOPEOFSUPPLY" as a
# prefix that ENDS the item table, so "SCOPE OF SUPPLY — ITEM 01" would have stopped the importer at
# item 01 and silently dropped every item after it — a poisoned re-import that looks like a clean one.
# Leading with "ITEM %s" keeps the flattened form clear of every terminator. The parser asserts it.
QUO_SCOPE_ITEM_HEADING_FMT = "ITEM %s — SCOPE OF SUPPLY"

# A240 — the line that reconciles hidden prices to the total: "Items 03 to 12 are supplied within the
# package price above." Held here, not in the renderer, for the same reason as the two headings above:
# the parser has to recognise it, and a second copy of the wording is a second thing to keep in step.
# Its three slots are the plural 's', the item-number span, and the verb.
QUO_HIDDEN_PRICE_NOTE_FMT = "Item%s %s %s supplied within the package price above."

# The letterhead every page carries. Shared for the same reason as the headings: the parser has to
# recognise it to skip it. A240 found it doing real damage — on a quotation whose item table spans a
# page, the page-2 letterhead lands between two item rows and is concatenated onto the name of the
# item above it ("PACKAGE LINE 8 H.O ESTUR CORPORATION"). The repeated TABLE header was already
# handled; the page header was not.
QUO_LETTERHEAD_NAME = "H.O ESTUR CORPORATION"

# A241 — the group band's right-hand range tag, and the word that replaces a suppressed price.
# Here for the same reason as everything above it: the renderer prints them and the importer has to
# recognise them, and two copies of a string that must agree is the bug class, not just the bug.
#
# A band row carries the rep's own free-text group title and NO item index and NO figures, so on
# re-import it falls into the branch that concatenates an unclaimed line onto the previous item's
# product name — the exact failure A213 and A240 each had to fix. The tag is the generated, matchable
# part, which is what lets the parser skip the row. The en dash and its spaces are load-bearing.
QUO_GROUP_TAG_RANGE_FMT = "ITEMS %s – %s"
QUO_GROUP_TAG_ONE_FMT = "ITEM %s"
QUO_INCLUDED_WORD = "INCLUDED"


# ── A243 — CLIPPING A VALUE SO THE DOCUMENT STILL EXISTS ─────────────────────────────────────────
#
# A ReportLab table row cannot split across a page, and ReportLab does NOT clip an overlong cell —
# it grows the row until the row is taller than the frame, then raises LayoutError. The route turns
# that into a 500, so the document a person needs simply does not exist. The claim, meanwhile, saved
# fine, which is what makes it a trap rather than an inconvenience: nothing looks wrong until someone
# tries to print it.
#
# A238 fixed this once, for travel_allowance_pdf, with a private _clip_text. A243's scan found the
# identical bug still live in the three payment documents — payment request, payment slip and cash
# voucher — where a 1,600-character Purpose (a paragraph somebody pastes) raised LayoutError in all
# three. So the helper is shared now rather than copied a fourth time.
#
# The cut is VISIBLE: an ellipsis is appended. Silently shortening a line on a document somebody
# signs is worse than the crash it replaces, because nobody can tell it happened.
def clip_to_lines(text, style, width, max_lines=2):
    """Hard-truncate `text` so it occupies at most `max_lines` at `width` in `style`.

    Binary search on the cut point: a linear walk over a 4,000-character field is thousands of
    wrap() calls, and this runs per cell. Returns '' for empty input and never raises."""
    try:
        s = str(text or "").strip()
        if not s:
            return ""
        esc = html.escape(s, quote=False)
        if len(Paragraph(esc, style).breakLines(width).lines) <= max_lines:
            return s
        lo, hi = 0, len(s)
        while lo < hi:
            mid = (lo + hi + 1) // 2
            cand = html.escape(s[:mid].rstrip(), quote=False) + "…"
            if len(Paragraph(cand, style).breakLines(width).lines) <= max_lines:
                lo = mid
            else:
                hi = mid - 1
        return (s[:lo].rstrip() + "…") if lo else "…"
    except Exception:                       # never be the reason a document fails to build
        s = str(text or "")
        return s[:200] + "…" if len(s) > 200 else s
