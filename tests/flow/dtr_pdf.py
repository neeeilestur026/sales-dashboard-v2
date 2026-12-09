"""A422 — the Daily Time Record PDF (pdf_generators/dtr_pdf.py) against Neil's design.

Neil's own sample (~/Downloads/DTR Daily Time Record.pdf) is the reference: when it is on this machine, every line
of its text must appear in ours (spaces ignored — his letter-spaced labels extract as "N A M E"). The fixed copy of
those lines below keeps the check running where the file is not.
"""
import io
import json
import os
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, ROOT)

import pdfplumber  # noqa: E402
from pypdf import PdfReader  # noqa: E402
from pdf_generators.dtr_pdf import build_dtr_pdf_bytes, dtr_page_from_record, period_labels  # noqa: E402

FAIL = 0
N = 0


def ok(label, cond, extra=None):
    global FAIL, N
    N += 1
    if cond:
        print("  ok   " + label)
    else:
        FAIL += 1
        print("  FAIL " + label + ("" if extra is None else "\n     " + str(extra)[:600]))


def squash(s):
    return "".join(str(s).split())


def gayle_record():
    import datetime
    days, d0 = [], datetime.date(2026, 9, 26)
    for i in range(15):
        d = d0 + datetime.timedelta(days=i)
        if d.weekday() == 6:
            days.append({"date": d.isoformat(), "type": "rest", "hours": 0})
        else:
            days.append({"date": d.isoformat(), "type": "work", "in1": "8:00", "out1": "12:00", "in2": "13:00", "out2": "17:00",
                         "hours": 8, "remark": "SERVICE INCENTIVE LEAVE" if d.isoformat() == "2026-09-28" else ""})
    return {"period": "2026-10-A", "employee": "DANDAN, CRYSTAL GAYLE", "position": "Purchasing Officer", "days": days,
            "daysPresent": 13, "totalHours": 104, "preparedBy": "Angelica Simeon", "employeeAnswer": "", "answeredAt": ""}


def text_of(pdf_bytes):
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        return len(pdf.pages), "\n".join(p.extract_text() or "" for p in pdf.pages)


# Neil's sample, line by line (pdfplumber's reading of ~/Downloads/DTR Daily Time Record.pdf, 9 Dec 2026)
NEIL_LINES = [
    "H.O. ESTUR CORPORATION", "Blk 90 Lot 2 & 4 Ph 1 University Heights, Brgy Kaypian,", "San Jose Del Monte, Bulacan, Philippines 3023",
    "DAILY TIME", "RECORD", "ATTENDANCE · SEP 26 – OCT 10, 2026", "NAME", "CRYSTAL GAYLE DANDAN", "POSITION", "PURCHASING", "OFFICER",
    "MONTH COVERED", "SEPTEMBER 26 –", "OCTOBER 10", "YEAR", "2026", "DATE", "MORNING", "AFTERNOON", "TOTAL", "HOURS", "REMARKS",
    "TIME IN", "TIME OUT", "Saturday", "26 September 2026", "8:00", "12:00", "13:00", "17:00", "Sunday", "27 September 2026", "REST DAY",
    "Monday", "28 September 2026", "SERVICE INCENTIVE LEAVE", "10 October 2026", "TOTAL OF PRESENT", "13 days", "104", "hours rendered",
    "SIGNATURE OF EMPLOYEE", "Crystal Gayle Dandan", "PREPARED BY", "Angelica Simeon", "CHECKED BY", "Neil Estur", "APPROVED BY",
    "Hilario Estur", "hi-escorp@hiescorp.com", "www.hiescorp.com",
]

print("\n== 1 · Neil's sample, redrawn ==")
page = dtr_page_from_record(gayle_record(), {})
pdf = build_dtr_pdf_bytes(page)
pages, txt = text_of(pdf)
ok("one A4 page", pages == 1, pages)
flat = squash(txt)
missing = [ln for ln in NEIL_LINES if squash(ln) not in flat]
ok("every line of Neil's sample is on ours", not missing, missing)
neil_pdf = os.path.expanduser("~/Downloads/DTR Daily Time Record.pdf")
if os.path.exists(neil_pdf):
    with open(neil_pdf, "rb") as f:
        _, ntxt = text_of(f.read())
    # word by word: the two PDFs group header words into lines differently ("TOTAL / HOURS" sits on another text line)
    miss2 = sorted({w for ln in ntxt.splitlines() for w in ln.split() if squash(w) not in flat})
    ok("  checked against the file itself: every word of his is on ours", not miss2, miss2)
ok("13 work-day rows carry 8 hours and the rest days merge into REST DAY", flat.count(squash("8:00 12:00 13:00 17:00 8")) == 13 and flat.count("RESTDAY") == 2)
mb = PdfReader(io.BytesIO(pdf)).pages[0].mediabox
ok("A4 portrait (595 × 842 pt)", abs(float(mb.width) - 595.28) < 1 and abs(float(mb.height) - 841.89) < 1, (mb.width, mb.height))

print("\n== 2 · fonts, fitting, labels ==")
fonts = set()
for p in PdfReader(io.BytesIO(pdf)).pages:
    res = p["/Resources"]
    for f in (res.get("/Font") or {}).values():
        fonts.add(str(f.get_object().get("/BaseFont")))
ok("Archivo and Lato are embedded", any("Archivo" in f for f in fonts) and any("Lato" in f for f in fonts), fonts)
rec16 = gayle_record()
rec16.update(period="2026-11-A")
import datetime as _dt
rec16["days"] = [{"date": (_dt.date(2026, 10, 26) + _dt.timedelta(days=i)).isoformat(), "type": "work", "in1": "8:00", "out1": "12:00",
                  "in2": "13:00", "out2": "17:00", "hours": 8, "remark": "A LONG REMARK THAT HAS TO WRAP INSIDE ITS CELL"} for i in range(16)]
p16, _ = text_of(build_dtr_pdf_bytes(dtr_page_from_record(rec16, {})))
ok("a 16-day cutoff (Oct 26 – Nov 10) still fits on one page", p16 == 1, p16)
allp, alltxt = text_of(build_dtr_pdf_bytes([dtr_page_from_record(gayle_record(), {}), dtr_page_from_record(rec16, {})]))
ok("Download all: one page per employee", allp == 2, allp)

js = subprocess.run(["node", "-e", "const M=require(%s);console.log(JSON.stringify(['2026-10-A','2026-10-B','2026-11-A','2027-01-A'].map(p=>{const l=M.dtrLabels(p);return [l.pill,l.covered,l.year]})))"
                     % json.dumps(os.path.join(ROOT, "dashboard/js/dtr-model.js"))], capture_output=True, text=True)
py = [[period_labels(p)["pill"], period_labels(p)["covered"], period_labels(p)["year"]] for p in ["2026-10-A", "2026-10-B", "2026-11-A", "2027-01-A"]]
ok("the PDF's cutoff words equal the page's (dtrLabels), the year end included", js.returncode == 0 and json.loads(js.stdout) == py, (js.stdout, py))

print("\n== 3 · a record becomes a page ==")
r = gayle_record()
r.update(employeeAnswer="confirmed", answeredAt="2026-10-12T02:14:00.000Z")
pg = dtr_page_from_record(r, {"checkedBy": "Neil Estur", "approvedBy": "Hilario Estur"})
ok("name in capitals in the box, as a name on the signature line", pg["name"] == "CRYSTAL GAYLE DANDAN" and pg["signatures"]["employee"] == "Crystal Gayle Dandan")
ok("the employee's portal confirmation is printed under their name", pg["confirmed"] == "Confirmed in the portal, 12 Oct 2026")
ok("  and it shows on the PDF", "Confirmedintheportal,12Oct2026" in squash(text_of(build_dtr_pdf_bytes(pg))[1]))
late = gayle_record()
late["days"][0].update(late=True, remark="")
ok("a late day with no remark prints LATE in the remarks", dtr_page_from_record(late, {})["days"][0]["remark"] == "LATE")
ok("hours print like the sample: 8, 104, 6.33", [dtr_page_from_record(dict(gayle_record(), totalHours=x), {})["hours"] for x in (8, 104, 6.333)] == ["8", "104", "6.33"])

print("\n%s" % ("all %d passed" % N if not FAIL else "%d of %d FAILED" % (FAIL, N)))
sys.exit(1 if FAIL else 0)
