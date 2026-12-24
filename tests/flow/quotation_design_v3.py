"""A452 — the quotation PDF of the new page (design 3), through the real Flask route.

Run:  ./venv/bin/python tests/flow/quotation_design_v3.py

Neil, 24 Dec 2026: "but will it change the output pdf or no?" The answer given: the same paper the clients know, with small
repairs. So this pins both halves. Designs 1 and 2 keep every one of their old habits (a PDF made again is the one the client
has), and design 3 prints the details as a list, a whole quantity without ".0", the client's own code, the client's words for
an item, "BUDGET QUOTATION" only when asked, "Rev 1" beside the number, and totals that are the page's own to the centavo.
"""
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))
os.environ.setdefault("FLASK_SECRET_KEY", "test")

from io import BytesIO                                           # noqa: E402
from pdfminer.high_level import extract_text                     # noqa: E402

from app import app                                              # noqa: E402
import blueprints.session_auth as _sa                            # noqa: E402
from pdf_generators.flow_quotation_pdf import money2, build_summary_table   # noqa: E402
_sa.validate_session = lambda token: {"username": "tester", "role": "admin"} if token else None
_HDRS = {"X-Session-Token": "test"}
FAIL = 0


def ok(label, cond, extra=None):
    global FAIL
    if cond:
        print("  ok   " + label)
    else:
        FAIL += 1
        print("  FAIL " + label + ("" if extra is None else "\n         " + repr(extra)[:500]))


def item(**k):
    return dict({"itemNo": "N/A", "itemName": "Pressure gauge, 100 mm", "description": "Pressure gauge, 100 mm", "qty": 8, "price": 4850,
                 "uom": "pc", "scope": "", "blocks": [], "hidePrice": False, "group": "", "optionNo": "", "imageDataUrl": "",
                 "brand": "Meriva", "model": "PG-100", "clientCode": "MAT-7781", "ask": "Gauge 4 inch dial", "specs": ["Dial: 100 mm", "Filling: Glycerine"]}, **k)


def body(**k):
    b = {"quotationNo": "2026-663-AR", "customer": "Northfield Power", "date": "2026-12-24", "vatOption": "inclusive", "discountPct": 0,
         "descMode": "long", "photos": False, "designVersion": 3, "items": [item()],
         "doc": {"address": "Batangas", "attention": "Maria Lopez", "designation": "Buyer", "email": "m@example.com", "subject": "Gauge", "rfqNo": "RFQ-1",
                 "validity": "30 days", "delivery": "6 weeks", "payment": "30 days", "warranty": "1 year", "sigName": "Ana Reyes"}}
    b.update(k)
    return b


client = app.test_client()


def make(**k):
    r = client.post("/flow/quotation-pdf", json=body(**k), headers=_HDRS)
    raw = extract_text(BytesIO(r.data)) if r.status_code == 200 else r.get_data(as_text=True)
    return r, re.sub(r"\s+", " ", raw)


print("== 1. what design 3 prints ==")
r, t = make()
ok("the PDF is made", r.status_code == 200, t)
ok("a whole quantity has no decimal", re.search(r"(^| )8( |$)", t) and "8.0" not in t, t)
ok("each detail is there, as its own line", "Dial: 100 mm" in t and "Filling: Glycerine" in t, t)
ok("brand and model", "Meriva" in t and "PG-100" in t)
ok("the client's own item code", "MAT-7781" in t, t)
ok("what the client asked for", "Gauge 4 inch dial" in t, t)
ok("the title stays QUOTATION", "BUDGET" not in t.upper())
_, half = make(items=[item(qty=2.5, uom="m")])
ok("a half quantity keeps its decimal", "2.5" in half, half)

print("== 2. budget and Rev ==")
_, t = make(budget=True)
ok("budget is said in the title", "BUDGET QUOTATION" in t.upper(), t)
r, t = make(rev=2)
ok("Rev 2 is beside the number", "2026-663-AR Rev 2" in t, t)
ok("and in the file name", "_Rev2.pdf" in r.headers.get("Content-Disposition", ""), r.headers.get("Content-Disposition"))

print("== 3. the page's totals, to the centavo ==")
ok("half a centavo goes up, both ways", (money2(0.125), money2(-0.125), money2(1.005)) == (0.13, -0.13, 1.01), (money2(0.125), money2(-0.125), money2(1.005)))
gross = money2(100.125)
new, old = build_summary_table(gross, "inclusive", 2.5, exact=True), build_summary_table(100.125, "inclusive", 2.5)
nums = lambda d: re.findall(r"\d+\.\d+", re.sub(r",", "", str(d)))   # noqa: E731
ok("design 3 totals like the page and the server", any(abs(float(x) - 109.35) < 1e-6 for x in nums(new)) and not any(abs(float(x) - 109.35) < 1e-6 for x in nums(old)), (new, old))
_, t = make(items=[item(qty=1, price=100.125)], discountPct=2.5)
ok("and so on the paper", "109.35" in t, t)

print("== 4. designs 1 and 2 are as they were ==")
for v in (1, 2):
    _, t = make(designVersion=v)
    ok("design %d still writes 8.0 and knows none of the new details" % v, "8.0" in t and not re.search("MAT-7781|Filling|Gauge 4 inch", t), t)

print("== 5. bank details are never alone on a last page ==")
from pdfminer.high_level import extract_pages                    # noqa: E402
from pdfminer.layout import LTTextContainer                      # noqa: E402
seen = []
for n in range(1, 11):
    r, _ = make(items=[item(itemName="Item %d, a plain name" % i, specs=["Detail %d" % j for j in range(4)]) for i in range(n)])
    pages = [re.sub(r"\s+", "", " ".join(e.get_text() for e in p if isinstance(e, LTTextContainer))).upper() for p in extract_pages(BytesIO(r.data))]
    at = [i for i, p in enumerate(pages) if "BANKDETAILS" in p]
    seen.append((n, len(pages), at))
    if at and at[0] > 0:
        ok("%d items, %d pages: the terms are on the page of the bank details" % (n, len(pages)), "VALIDITY" in pages[at[0]], pages[at[0]])
ok("the bank details were found on every one", all(len(a) == 1 for _, _, a in seen), seen)
ok("and some of them ran to a second page", any(c > 1 for _, c, _ in seen), seen)

print("\n%s — %d failure(s)" % ("FAIL" if FAIL else "PASS", FAIL))
sys.exit(1 if FAIL else 0)
