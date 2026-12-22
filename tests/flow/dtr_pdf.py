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

print("\n== 4 · A437: signatures ==")
import base64  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402
from pdf_generators.dtr_sign_image import clean_signature  # noqa: E402


def made_up(n):
    im = Image.new("RGB", (900, 420), (250, 250, 248))
    ImageDraw.Draw(im).line([(100 + i * 7, 210 + int(120 * __import__("math").sin(i / (4.0 + n)))) for i in range(100)], fill=(20, 20, 30), width=9)
    b = io.BytesIO()
    im.save(b, "PNG")
    return base64.b64encode(clean_signature(b.getvalue())).decode()


def signed(emp="valid", prep="valid"):
    r = gayle_record()
    r.update(employeeAnswer="confirmed", answeredAt="2026-10-12T02:14:00.000Z",
             sig={"employee": {"state": emp, "at": "2026-10-12T06:14:09.000Z", "ref": "K7AB-C2D3", "imageId": "IMG-1"},
                  "prepared": {"state": prep, "at": "2026-10-11T16:05:00.000Z", "ref": "M4XY-P9QR", "imageId": "IMG-2"}})
    return r


IMGS = {"IMG-1": made_up(1), "IMG-2": made_up(4)}
SO = {"checkedBy": "Neil Estur", "approvedBy": "Hilario Estur"}


def page_of(rec, images):
    data = build_dtr_pdf_bytes(dtr_page_from_record(rec, SO, images))
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        p = pdf.pages[0]
        return data, squash(p.extract_text() or ""), [i for i in p.images if i["top"] > p.height * 0.8], p.height, len(pdf.pages)


base_data, base_txt, base_imgs, H, _ = page_of(gayle_record(), {})
ok("no signature: no picture near the foot, no extra line", not base_imgs and "Signed" not in base_txt and "Ref" not in base_txt)
data, txt, imgs, H, pages = page_of(signed(), IMGS)
ok("signed by both: two pictures, still one page", len(imgs) == 2 and pages == 1, imgs)
ok("  the employee's is over their line, HR's over Prepared by", imgs[0]["x0"] < 60 and 150 < imgs[1]["x0"] < 200, [i["x0"] for i in imgs])
ok("  when (Manila time) and the Ref, under each name", all(w in txt for w in ("Signedelectronically·12Oct2026,2:14PM", "RefK7AB-C2D3", "Signedelectronically·12Oct2026,12:05AM", "RefM4XY-P9QR")), txt[-400:])
ok("  in place of the older line", "Confirmedintheportal" not in txt)
lines_ok = all(w["bottom"] < H - 30 for w in pdfplumber.open(io.BytesIO(data)).pages[0].extract_words() if w["text"].startswith(("K7AB", "M4XY")))
ok("  clear of the footer bar", lines_ok)
_, txt, imgs, _, _ = page_of(signed(emp="changed"), {"IMG-2": IMGS["IMG-2"]})
ok("changed after signing: the employee's picture is gone and it says why; HR's stands", len(imgs) == 1 and "Changedaftersigning" in txt and "Waitingforanewsignature" in txt and "RefM4XY-P9QR" in txt and "K7AB" not in txt)
_, txt, imgs, _, _ = page_of(signed(emp="broken"), IMGS)
ok("a row altered by hand draws nothing, even with a picture", len(imgs) == 1 and "couldnotbeverified" in txt)
for bad in ("", "not base64!", base64.b64encode(b"%PDF-1.4").decode()):
    _, txt, imgs, _, _ = page_of(signed(), {"IMG-1": bad, "IMG-2": IMGS["IMG-2"]})
    ok("a picture that is missing or not a PNG (%r) never breaks the PDF" % bad[:8], len(imgs) == 1 and "couldnotbeverified" in txt)
old = gayle_record()
old.update(employeeAnswer="confirmed", answeredAt="2026-10-12T02:14:00.000Z", sig={})
ok("a record confirmed before signatures keeps its line", "Confirmedintheportal,12Oct2026" in page_of(old, {})[1])
if os.environ.get("SHOW"):
    open(os.environ["SHOW"], "wb").write(build_dtr_pdf_bytes([dtr_page_from_record(signed(), SO, IMGS), dtr_page_from_record(signed(emp="changed"), SO, IMGS)]))

print("\n%s" % ("all %d passed" % N if not FAIL else "%d of %d FAILED" % (FAIL, N)))
sys.exit(1 if FAIL else 0)
