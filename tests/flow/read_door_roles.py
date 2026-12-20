"""A432 — the read door (/flow/read) and who may make money changes (/flow/secure).

Run:  ./venv/bin/python tests/flow/read_door_roles.py

Pinned against stand-ins for Code.gs (sessions) and FlowAPI (the forward):

  1. /flow/read needs a signed-in session; without one: 401, nothing forwarded
  2. it forwards only plain reads (a mutation or a secured action is refused with 400)
  3. it stamps the session's role and the server's secret, and drops any role or secret the page sent
  4. Google's error page is asked once more; a minute's timeout is not asked again (504)
  5. /flow/secure refuses money and books changes from logins outside SECURE_ROLES (403, nothing forwarded),
     and still forwards them for the roles that do the work today
"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))
os.environ.setdefault("FLASK_SECRET_KEY", "test")

import requests                                                    # noqa: E402
from flask import Flask                                            # noqa: E402

import blueprints.session_auth as sa                               # noqa: E402
import blueprints.flow as fl                                       # noqa: E402

FAIL = 0
N = 0


def ok(label, cond, extra=None):
    global FAIL, N
    N += 1
    if cond:
        print("  ok   " + label)
    else:
        FAIL += 1
        print("  FAIL " + label + ("" if extra is None else "\n     " + repr(extra)[:300]))


ROLES = {"t-acct": "accounting", "t-admin": "admin", "t-dir": "director", "t-mgmt": "management",
         "t-sales": "sales", "t-hr": "hr", "t-lg": "leadgen"}


def fake_gs_post(payload, timeout=30):
    role = ROLES.get(payload.get("token"))
    if payload.get("action") == "validateSession" and role:
        return {"success": True, "valid": True, "username": role + "-user", "role": role}
    return {"success": True, "valid": False}


forwarded = []
script = {"mode": "ok"}


class _Resp:
    def __init__(self, text, status=200):
        self.text = text
        self.status_code = status


def fake_gs_call(url, json=None, timeout=60):                       # noqa: A002 — the real signature
    forwarded.append(dict(json))
    m = script["mode"]
    if m == "html-once" and len(forwarded) == 1:
        return _Resp("<html>Google error</html>", 200)
    if m == "html":
        return _Resp("<html>Google error</html>", 200)
    if m == "timeout":
        raise requests.exceptions.Timeout()
    return _Resp('{"success": true, "data": [1, 2]}')


sa.gs_post = fake_gs_post
sa.DASHBOARD_APPS_SCRIPT_URL = "https://example.invalid/codegs"
fl.gs_call = fake_gs_call
fl.FLOW_APPS_SCRIPT_URL = "https://example.invalid/flowapi"
fl.INTERNAL_SHARED_SECRET = "test-secret"

app = Flask(__name__)
app.register_blueprint(fl.flow_bp)
client = app.test_client()

READ = sorted(fl.READ_ACTIONS)[0]


def read(token, action, params=None, mode="ok"):
    forwarded.clear()
    script["mode"] = mode
    h = {"X-Session-Token": token} if token else {}
    r = client.post("/flow/read", headers=h, json={"action": action, "params": params or {}})
    return r.status_code, (r.get_json(silent=True) or {}), list(forwarded)


print("\n== 1 · a session is needed ==")
st, body, fw = read(None, READ)
ok("no session → 401", st == 401, (st, body))
ok("  and nothing reaches FlowAPI", fw == [])
st, body, fw = read("t-nobody", READ)
ok("an unknown session → 401", st == 401, (st, body))

print("\n== 2 · only plain reads pass ==")
st, body, fw = read("t-acct", READ)
ok("a plain read is forwarded and answered", st == 200 and body.get("success") is True and len(fw) == 1, (st, body))
st, body, fw = read("t-acct", "createInvoice")
ok("a write is refused at the read door (400)", st == 400 and fw == [], (st, body))
st, body, fw = read("t-acct", "getMonthCheck")
ok("a secured read is refused at the read door (400; it goes through /flow/secure)", st == 400 and fw == [], (st, body))
ok("no mutation and no secured action is in READ_ACTIONS",
   not (fl.READ_ACTIONS & set(fl.SECURED_ACTIONS)))

print("\n== 3 · the server stamps who is asking ==")
st, body, fw = read("t-sales", READ, {"actorRole": "director", "flowSecret": "guess", "customer": "ACME"})
p = fw[0] if fw else {}
ok("actorRole comes from the session, not the page", p.get("actorRole") == "sales", p.get("actorRole"))
ok("the secret is the server's, not the page's", p.get("flowSecret") == "test-secret")
ok("other parameters pass through as sent", p.get("customer") == "ACME" and p.get("action") == READ, p)
r = client.get("/flow/read?action=" + READ + "&customer=ACME", headers={"X-Session-Token": "t-acct"})
ok("GET with the parameters in the address works the same", r.status_code == 200)

print("\n== 4 · retries ==")
st, body, fw = read("t-acct", READ, mode="html-once")
ok("Google's error page once → asked again, answered", st == 200 and len(fw) == 2, (st, len(fw)))
st, body, fw = read("t-acct", READ, mode="html")
ok("Google's error page every time → 502 with a plain message", st == 502 and "Try again" in (body.get("message") or ""), (st, body))
st, body, fw = read("t-acct", READ, mode="timeout")
ok("a 60 s timeout is not asked again → 504", st == 504 and len(fw) == 1, (st, len(fw)))


def secure(token, action):
    forwarded.clear()
    script["mode"] = "ok"
    r = client.post("/flow/secure", headers={"X-Session-Token": token}, json={"action": action, "params": {}})
    return r.status_code, (r.get_json(silent=True) or {}), list(forwarded)


print("\n== 5 · who may make money and books changes ==")
ok("every action in SECURE_ROLES is a secured action", all(a in fl.SECURED_ACTIONS for a in fl.SECURE_ROLES),
   [a for a in fl.SECURE_ROLES if a not in fl.SECURED_ACTIONS])
for tok, act in [("t-sales", "createInvoice"), ("t-hr", "saveSupplier"), ("t-lg", "addExpense"),
                 ("t-mgmt", "createInvoice"), ("t-mgmt", "updateARAging"), ("t-sales", "setOpeningBalance"),
                 ("t-acct", "deleteMigratedRecords"), ("t-hr", "createPaymentRequest"),
                 ("t-sales", "saveSOCostDetails"), ("t-mgmt", "importSOCostDetails"), ("t-hr", "deleteClient")]:
    st, body, fw = secure(tok, act)
    ok(f"{ROLES[tok]} → {act}: refused (403), never forwarded", st == 403 and fw == [] and body.get("refused"), (st, body))
for tok, act in [("t-acct", "createInvoice"), ("t-admin", "saveSupplier"), ("t-dir", "updateARAging"),
                 ("t-mgmt", "createPaymentRequest"), ("t-mgmt", "setMgmtPricing"), ("t-mgmt", "importExpenses"),
                 ("t-sales", "updateInventoryItem"), ("t-admin", "deleteMigratedRecords"),
                 ("t-mgmt", "saveSOCostDetails"), ("t-acct", "importSOCostDetails")]:
    st, body, fw = secure(tok, act)
    ok(f"{ROLES[tok]} → {act}: forwarded as today", st == 200 and len(fw) == 1, (st, body))
st, body, fw = secure("t-sales", "createQuotation")
ok("an action outside the map is untouched (sales → createQuotation forwarded)", st == 200 and len(fw) == 1, (st, body))

print(f"\n{N - FAIL} of {N} ok" + ("" if not FAIL else f" — {FAIL} FAILED"))
sys.exit(1 if FAIL else 0)
