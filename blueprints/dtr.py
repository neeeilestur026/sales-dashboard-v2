"""A422 — the Daily Time Record PDF.

    POST /payroll/dtr-pdf   {dtrNo}   — one employee's record (its owner, or HR / admin / management / director)
    POST /payroll/dtr-pdf   {period}  — every record of a cutoff, one page each (HR / admin / management / director)

The record is read from Code.gs (getDtrForPdf) AS THE SIGNED-IN PERSON: gs_json forwards their session token, so
Code.gs decides who may see what, exactly as it does for the page. The PDF is drawn fresh on every request, so it
always shows the latest edit and no stored copy can go stale.
"""
import logging
import re

from flask import Blueprint, jsonify, request, Response

from blueprints import _config
from blueprints._upstream import gs_json
from blueprints.session_auth import require_session
from pdf_generators.dtr_pdf import build_dtr_pdf_bytes, dtr_page_from_record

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
        pdf = build_dtr_pdf_bytes([dtr_page_from_record(r, sign) for r in recs])
    except Exception:
        logger.exception("dtr_pdf: build failed")
        return jsonify({"success": False, "message": "The PDF could not be made."}), 500
    first = recs[0]
    name = ("DTR_%s_%s" % (_safe(first.get("employee")), _safe(first.get("period")))) if dtr_no else ("DTR_%s_all" % _safe(period))
    return Response(pdf, mimetype="application/pdf",
                    headers={"Content-Disposition": 'inline; filename="%s.pdf"' % name, "Cache-Control": "no-store"})
