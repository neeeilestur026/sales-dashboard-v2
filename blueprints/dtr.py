"""A422 — the Daily Time Record PDF.

    POST /payroll/dtr-pdf   {dtrNo}   — one employee's record (its owner, or HR / admin / management / director)
    POST /payroll/dtr-pdf   {period}  — every record of a cutoff, one page each (HR / admin / management / director)

The record is read from Code.gs (getDtrForPdf) AS THE SIGNED-IN PERSON: gs_json forwards their session token, so
Code.gs decides who may see what, exactly as it does for the page. The PDF is drawn fresh on every request, so it
always shows the latest edit and no stored copy can go stale.

A437 — the signature on it:

    POST /payroll/signature-clean   picture=<file>      → {image}: only the ink, for the preview. Nothing is stored.
    POST /payroll/signature-save    {image, consent}    → checked, made again here, and saved to the person's own login

A440 — the Salary Adjustment Notice:

    POST /payroll/salary-notice-pdf {no}                → the letter, for the director, HR or its employee

Code.gs takes a signature picture from this server only (the shared secret), for the person whose token it carries.
"""
import base64
import logging
import re

from flask import Blueprint, jsonify, request, Response

from blueprints import _config
from blueprints._upstream import gs_json
from blueprints.session_auth import require_session
from pdf_generators.dtr_pdf import build_dtr_pdf_bytes, dtr_page_from_record
from pdf_generators.salary_notice_pdf import build_salary_notice_pdf_bytes, notice_from_record
from pdf_generators.dtr_sign_image import SignatureError, check_signature_png, clean_signature

logger = logging.getLogger(__name__)
dtr_bp = Blueprint("dtr_bp", __name__)


def _safe(s):
    return re.sub(r"[^A-Za-z0-9_-]+", "_", str(s or "")).strip("_")[:60] or "DTR"


@dtr_bp.route("/payroll/dtr-pdf", methods=["POST"])
@require_session()
def dtr_pdf():
    data = request.get_json(silent=True) or {}
    dtr_no = str(data.get("dtrNo") or "").strip()
    period = str(data.get("period") or "").strip()
    if not dtr_no and not re.match(r"^\d{4}-\d{2}-[AB]$", period):
        return jsonify({"success": False, "message": "Name a daily time record or a cutoff."}), 400
    body = {"action": "getDtrForPdf"}
    if dtr_no:
        body["dtrNo"] = dtr_no
    else:
        body["period"] = period
    res = gs_json(_config.DASHBOARD_APPS_SCRIPT_URL, json=body, timeout=60)
    if not isinstance(res, dict) or not res.get("success"):
        msg = str((res or {}).get("message") or "Could not read the record.") if isinstance(res, dict) else "Could not read the record."
        return jsonify({"success": False, "message": msg}), 403 if "not your" in msg.lower() or "only hr" in msg.lower() else 502
    recs = res.get("data") or []
    if not recs:
        return jsonify({"success": False, "message": "There is no daily time record for that cutoff yet."}), 404
    sign = res.get("signOffs") or {}
    try:
        images = res.get("images") or {}
        pdf = build_dtr_pdf_bytes([dtr_page_from_record(r, sign, images) for r in recs])
    except Exception:
        logger.exception("dtr_pdf: build failed")
        return jsonify({"success": False, "message": "The PDF could not be made."}), 500
    first = recs[0]
    name = ("DTR_%s_%s" % (_safe(first.get("employee")), _safe(first.get("period")))) if dtr_no else ("DTR_%s_all" % _safe(period))
    return Response(pdf, mimetype="application/pdf",
                    headers={"Content-Disposition": 'inline; filename="%s.pdf"' % name, "Cache-Control": "no-store"})


@dtr_bp.route("/payroll/salary-notice-pdf", methods=["POST"])
@require_session()
def salary_notice_pdf():
    no = str((request.get_json(silent=True) or {}).get("no") or "").strip()
    if not re.match(r"^SAN-\d{4}-\d{1,6}$", no):
        return jsonify({"success": False, "message": "Name a salary notice."}), 400
    res = gs_json(_config.DASHBOARD_APPS_SCRIPT_URL, json={"action": "getSalaryNoticeForPdf", "no": no}, timeout=60)
    if not isinstance(res, dict) or not res.get("success"):
        msg = str((res or {}).get("message") or "Could not read the notice.") if isinstance(res, dict) else "Could not read the notice."
        return jsonify({"success": False, "message": msg}), 403 if "not your" in msg.lower() or "HR keeps" in msg else 502
    try:
        rec = res.get("data") or {}
        pdf = build_salary_notice_pdf_bytes(notice_from_record(rec, res.get("images") or {}))
    except Exception:
        logger.exception("salary_notice_pdf: build failed")
        return jsonify({"success": False, "message": "The PDF could not be made."}), 500
    return Response(pdf, mimetype="application/pdf",
                    headers={"Content-Disposition": 'inline; filename="Salary_Adjustment_Notice_%s_%s.pdf"' % (_safe(rec.get("employee")), _safe(no)),
                             "Cache-Control": "no-store"})


_MAX_PICTURE = 8 * 1024 * 1024


@dtr_bp.route("/payroll/signature-clean", methods=["POST"])
@require_session()
def signature_clean():
    f = request.files.get("picture")
    raw = f.read(_MAX_PICTURE + 1) if f else b""
    if not raw:
        return jsonify({"success": False, "message": "Choose a picture of your signature."}), 400
    if len(raw) > _MAX_PICTURE:
        return jsonify({"success": False, "message": "That picture is too large. Take a normal photo of the signature."}), 413
    try:
        png = clean_signature(raw)
    except SignatureError as e:
        return jsonify({"success": False, "message": str(e)}), 422
    except Exception:
        logger.exception("signature_clean failed")
        return jsonify({"success": False, "message": "That picture could not be read. Try another photo."}), 422
    out = jsonify({"success": True, "image": base64.b64encode(png).decode("ascii")})
    out.headers["Cache-Control"] = "no-store"
    return out


@dtr_bp.route("/payroll/signature-save", methods=["POST"])
@require_session()
def signature_save():
    data = request.get_json(silent=True) or {}
    if data.get("consent") is not True:
        return jsonify({"success": False, "message": "Agree to the use of your signature first."}), 400
    try:
        png = check_signature_png(base64.b64decode(str(data.get("image") or "")[:100000], validate=True))
    except SignatureError as e:
        return jsonify({"success": False, "message": str(e)}), 422
    except Exception:
        return jsonify({"success": False, "message": "That is not a signature picture."}), 422
    res = gs_json(_config.DASHBOARD_APPS_SCRIPT_URL, timeout=45,
                  json={"action": "saveMySignature", "image": base64.b64encode(png).decode("ascii"), "consent": "1",
                        "use": "notice" if data.get("use") == "notice" else ""})
    if not isinstance(res, dict) or not res.get("success"):
        return jsonify({"success": False, "message": str((res or {}).get("message") or "Your signature could not be saved. Try again.")}), 502
    return jsonify({"success": True, "message": "Your signature is saved."})
