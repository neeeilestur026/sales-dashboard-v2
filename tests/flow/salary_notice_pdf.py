"""A440 — the Salary Adjustment Notice PDF (pdf_generators/salary_notice_pdf.py): one Letter page, the words of Neil's
design, the unit on both salaries, the cutoff instead of a date, and nothing filled in before it is signed. The letter on
the screen (dashboard/js/salary-notice.js) must say the same sentences and the same cutoff.
"""
import base64
import io
import json
import os
import re
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, ROOT)

from PIL import Image, ImageDraw  # noqa: E402
from pypdf import PdfReader  # noqa: E402
from pdf_generators.salary_notice_pdf import build_salary_notice_pdf_bytes, cutoff_text, money_text, notice_from_record  # noqa: E402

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


def make(rec, images=None):
    r = PdfReader(io.BytesIO(build_salary_notice_pdf_bytes(notice_from_record(rec, images))))
    return r, re.sub(r"\s+", " ", " ".join(p.extract_text() for p in r.pages))


def picture():
    im = Image.new("RGBA", (300, 100), (0, 0, 0, 0))
    ImageDraw.Draw(im).line([(10, 80), (120, 20), (280, 70)], fill=(20, 40, 90, 255), width=6)
    b = io.BytesIO()
    im.save(b, "PNG")
    return base64.b64encode(b.getvalue()).decode()


SAME = ["This is to formally inform you that effective with the ", "your salary will be adjusted as follows:",
        "This adjustment is based on performance evaluation, company policy, and/or business considerations. All other terms and conditions of your employment remain unchanged.",
        "We appreciate your continued contribution to the company and encourage you to maintain a high level of performance.",
        "I acknowledge receipt of this Salary Adjustment Notice.", "Merit Increase", "Market Adjustment", "Promotion-Related Increase", "Sincerely,",
        "Employee signature", "Printed name", "Blk 90 Lot 2", "Brgy Kaypian, San Jose del Monte, Bulacan", "www.hiescorp.com", "H.O. Estur Corporation"]
REC = {"employee": "DELA CRUZ, MAE", "title": "Ms.", "position": "Accounting Associate", "department": "Accounting", "prevAmount": 575, "prevUnit": "day",
       "newAmount": 16250.5, "newUnit": "cutoff", "cutoff": "2027-01-A", "type": "merit", "typeOther": "", "letterDate": "2026-12-28", "signerRole": "hr", "signerName": "", "sig": {}}

pdf, text = make(REC)
ok("one Letter page", len(pdf.pages) == 1 and [round(float(x)) for x in pdf.pages[0].mediabox[2:]] == [612, 792], pdf.pages[0].mediabox)
ok("the words of the design", all(re.sub(r"\s+", "", w) in re.sub(r"\s+", "", text) for w in SAME), [w for w in SAME if re.sub(r"\s+", "", w) not in re.sub(r"\s+", "", text)])
js = open(os.path.join(ROOT, "dashboard/js/salary-notice.js"), encoding="utf-8").read()
ok("the letter on the screen says the same sentences", all(w in js for w in SAME), [w for w in SAME if w not in js])
ok("greeting, name, position, department, date", all(w in text for w in ["Dear Ms. Dela Cruz,", "Mae Dela Cruz", "Accounting Associate", "December 28, 2026"]), text)
ok("the unit is on both salaries", "575.00 per day" in text and "16,250.50 per cutoff" in text, text)
ok("effective is the cutoff, twice", text.count("December 26, 2026 – January 10, 2027 cutoff") == 2, text)
ok("unsigned: no printed name, no signing words", text.count("Mae Dela Cruz") == 1 and "Signed electronically" not in text)
sig = {"state": "valid", "at": "2027-01-05T06:14:00.000Z", "ref": "K7AB-C2D3", "imageId": "a"}
pic = picture()
_, text = make(dict(REC, signerName="Hana Lopez", sig={"issued": sig, "received": sig}), {"a": pic})
ok("signed: both marks with their Ref, the name and the day", text.count("Signed electronically January 5, 2027, 2:14 PM") == 2 and text.count("K7AB-C2D3") == 2 and text.count("Mae Dela Cruz") == 2 and "Hana Lopez" in text, text[-500:])
_, text = make(dict(REC, sig={"received": sig}), {})
ok("a signature without its picture is never shown as signed", "Signed electronically" not in text and text.count("Mae Dela Cruz") == 1, text[-300:])
_, text = make(dict(REC, sig={"issued": dict(sig, state="changed")}), {"a": pic})
ok("changed after signing: no picture and no 'Signed'", "Signed electronically" not in text, text[-300:])
_, text = make(dict(REC, signerRole="director", signerName="Paolo Lim", type="other", typeOther="Regularization"))
ok("the director's line, and the other type", "Director, Hi-Escorp" in text and "Regularization" in text)
_, text = make(dict(REC, position="<b>&amp; & Co", employee="PEÑAFLOR, ANA MARIE", department="A very long department name that would not fit in its place at all"))
ok("odd typing and a long department still make one page", "Peñaflor" in text and "<b>&amp; & Co" in text, text[:400])
node = subprocess.run(["node", "-e", """
const fs=require('fs'),vm=require('vm');const c={document:{addEventListener(){}}};c.window=c;vm.createContext(c);
['dtr-model','salary-notice'].forEach(f=>vm.runInContext(fs.readFileSync('dashboard/js/'+f+'.js','utf8'),c));
const p=[];for(let y=2026;y<2029;y++)for(let m=1;m<13;m++)['A','B'].forEach(k=>p.push(y+'-'+String(m).padStart(2,'0')+'-'+k));
console.log(JSON.stringify([p.map(x=>[x,c.snCutoffText(x)]),[575,1234567.5,0.1].map(v=>[c.snMoney(v,'day'),c.snMoney(v,'cutoff')])]));"""], cwd=ROOT, capture_output=True, text=True)
cuts, money = json.loads(node.stdout)
ok("the screen and the PDF write 72 cutoffs the same", all(cutoff_text(k) == v for k, v in cuts), [(k, v, cutoff_text(k)) for k, v in cuts if cutoff_text(k) != v][:3])
ok("and the amounts", money == [[money_text(v, "day"), money_text(v, "cutoff")] for v in (575, 1234567.5, 0.1)], money)
print("\n%s" % ("all %d passed" % N if not FAIL else "%d of %d FAILED" % (FAIL, N)))
sys.exit(1 if FAIL else 0)
