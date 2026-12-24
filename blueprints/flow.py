"""Flow blueprint — PDF generation for the new Accounting Process Flow.

Produces quotation and purchase-order PDFs whose layout is IDENTICAL to the legacy
generators, by reusing the legacy renderers (`QuotationDocTemplate` via
`flow_quotation_pdf`, and `PODocTemplate`). No Google Apps Script / Excel dependency:
the flow already holds final prices; Drive-save is handled separately by FlowAPI.gs.
"""

import base64
import json
import logging

import requests
import os
import re
from io import BytesIO
from datetime import datetime

from flask import Blueprint, request, jsonify, make_response
from pypdf import PdfReader, PdfWriter

from pdf_generators.flow_quotation_pdf import (build_quotation_pdf_bytes, build_summary_table, money2,
                                              rate_span, _norm_bullets)
from pdf_generators.quotation_parser import parse_quotation_pdf
from pdf_generators.po_pdf import PODocTemplate
from pdf_generators.flow_pr_pdf import build_pr_pdf_bytes
from pdf_generators.payment_request_pdf import build_payment_request_pdf
from pdf_generators.travel_allowance_pdf import build_travel_allowance_pdf_bytes
from pdf_generators.leadgen_report_pdf import build_leadgen_week_pdf_bytes, build_leadgen_lead_pdf_bytes   # A277
from pdf_generators.sales_plan_xlsx import build_sales_plan_xlsx   # A403
from pdf_generators.utils import sanitize_filename, ph_date_ymd, ph_date_long
from flask import g
from blueprints.session_auth import require_session, display_name_for, INTERNAL_SHARED_SECRET
from blueprints._upstream import gs_call, http as _http

logger = logging.getLogger(__name__)

flow_bp = Blueprint("flow_bp", __name__)

FLOW_APPS_SCRIPT_URL = os.environ.get("FLOW_APPS_SCRIPT_URL", "")

CURRENCY_SYMBOLS = {
    "USD": "$", "PHP": "₱", "EUR": "€", "JPY": "¥", "GBP": "£",
    "AUD": "A$", "CAD": "C$", "SGD": "S$", "AED": "AED ",
}


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def _s(v):
    """Coerce any value to a string (renderers call .strip()/format on text fields)."""
    return "" if v is None else str(v)


def _bullets(v):
    """Scope/Exclusions bullets — A240: DELEGATED, not reimplemented.

    This used to be its own parser and A235 made a second copy of it in the renderer for per-item
    scope. The copy lost A173's fix (a stripper containing '*' eats the opening marker of a
    '**lead-in** rest' line and prints a literal '**'), so the SAME syntax rendered two different
    ways on the SAME page depending on which block it was typed into. One function is the only
    version of "they agree" that cannot rot."""
    return _norm_bullets(v)


def _options(v):
    """Parse Options into [{"text", "price"}] from 'description | price' lines.

    Split on the LAST '|' so a description may contain one."""
    if not v:
        return []
    lines = (v.splitlines() if isinstance(v, str)
             else list(v) if isinstance(v, (list, tuple)) else _s(v).splitlines())
    out = []
    for ln in lines:
        if isinstance(ln, dict):
            text, price = _s(ln.get("text")).strip(), _s(ln.get("price")).strip()
        else:
            raw = _s(ln).strip()
            text, price = (raw.rsplit("|", 1) + [""])[:2] if "|" in raw else (raw, "")
            text, price = text.strip(), price.strip()
        text = re.sub(r"^[•·\-\*–—]+\s*", "", text).strip()
        if text:
            out.append({"text": text, "price": price})
    return out


def _decode_data_url(s):
    """Decode a base64 data URL or bare base64 string into bytes (or None)."""
    if not s:
        return None
    try:
        if "," in s and s.strip().lower().startswith("data:"):
            s = s.split(",", 1)[1]
        return base64.b64decode(s)
    except Exception as e:
        logger.warning("Could not decode image/brochure data: %s", e)
        return None


_MAX_BROCHURES = 10                      # A299: one request can no longer merge an unbounded stack
_MAX_BROCHURE_BYTES = 20 * 1024 * 1024


def _merge_brochures(pdf_bytes, brochures):
    """Append optional brochure PDFs (list of base64 strings) to the generated PDF."""
    blobs = [_decode_data_url(b) for b in (brochures or [])[:_MAX_BROCHURES]]
    blobs = [b for b in blobs if b]
    if sum(len(b) for b in blobs) > _MAX_BROCHURE_BYTES:
        logger.warning("Brochures skipped: %d bytes exceeds the %d cap", sum(len(b) for b in blobs), _MAX_BROCHURE_BYTES)
        return pdf_bytes
    if not blobs:
        return pdf_bytes
    try:
        writer = PdfWriter()
        for pg in PdfReader(BytesIO(pdf_bytes)).pages:
            writer.add_page(pg)
        for blob in blobs:
            try:
                for pg in PdfReader(BytesIO(blob)).pages:
                    writer.add_page(pg)
            except Exception as e:
                logger.warning("Skipping unreadable brochure: %s", e)
        out = BytesIO()
        writer.write(out)
        return out.getvalue()
    except Exception as e:
        logger.warning("Brochure merge failed: %s", e)
        return pdf_bytes


def _pdf_response(pdf_bytes, filename):
    """A325 — a header must be Latin-1: a supplier or customer named "Łódź Supply" or in Japanese made
    gunicorn refuse the header and the download a 500. ASCII name for old clients, the real one as
    RFC 5987 filename*; quotes and control characters never reach the header."""
    import unicodedata
    from urllib.parse import quote
    name = str(filename or "document.pdf").replace('"', "'").replace("\r", " ").replace("\n", " ")
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii") or "document.pdf"
    resp = make_response(pdf_bytes)
    resp.headers["Content-Type"] = "application/pdf"
    resp.headers["Content-Disposition"] = f"inline; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(name)}"
    return resp


def _embed_quo_data(pdf_bytes, payload):
    """Embed the source quotation payload as base64 JSON in the PDF's /QuoData metadata.

    Lets a later import of a system-generated quotation PDF recover the EXACT data
    (customer/date/items/doc) instead of re-parsing the rendered tables. Best-effort:
    on any failure the original bytes are returned unchanged. Per-item images are stripped
    (too large / not needed for the editable re-import)."""
    try:
        items = []
        for it in (payload.get("items") or []):
            items.append({
                "itemNo": it.get("itemNo"),
                "itemName": it.get("itemName"),
                "qty": it.get("qty"),
                "price": it.get("price"),
                "description": it.get("description"),
                # A147: preserve the requested-vs-offered pairing (A86) + unit across a re-import.
                "origItemNo": it.get("origItemNo"),
                "origItemName": it.get("origItemName"),
                "uom": it.get("uom"),
            })
            for k in ("ask", "brand", "model", "clientCode", "specs"):   # A452
                if it.get(k):
                    items[-1][k] = it.get(k)
        data = {
            "customer": payload.get("customer"),
            "date": payload.get("date"),
            "quotationNo": payload.get("quotationNo"),
            "vatOption": payload.get("vatOption", "inclusive"),
            # Without this a re-imported PDF silently loses its discount and re-renders at full price.
            "discountPct": payload.get("discountPct"),
            "items": items,
            "doc": payload.get("doc") or {},
        }
        blob = base64.b64encode(json.dumps(data).encode("utf-8")).decode("ascii")
        reader = PdfReader(BytesIO(pdf_bytes))
        writer = PdfWriter()
        for pg in reader.pages:
            writer.add_page(pg)
        if reader.metadata:
            writer.add_metadata({k: v for k, v in reader.metadata.items()})
        writer.add_metadata({"/QuoData": blob})
        out = BytesIO()
        writer.write(out)
        return out.getvalue()
    except Exception as e:
        logger.warning("Embedding /QuoData failed: %s", e)
        return pdf_bytes


def _read_quo_data(pdf_bytes):
    """Return the embedded /QuoData dict from a system-generated quotation PDF, or None."""
    try:
        meta = PdfReader(BytesIO(pdf_bytes)).metadata or {}
        blob = meta.get("/QuoData")
        if not blob:
            return None
        return json.loads(base64.b64decode(str(blob)).decode("utf-8"))
    except Exception as e:
        logger.warning("Reading /QuoData failed: %s", e)
        return None


@flow_bp.route("/flow/quotation-pdf", methods=["POST"])
@require_session()
def quotation_pdf():
    """Render a flow quotation as a branded PDF (identical layout to the legacy generator)."""
    data = request.get_json(force=True, silent=True) or {}
    raw_items = data.get("items") or []
    if not raw_items:
        return jsonify({"success": False, "message": "No items to generate."}), 400

    doc = data.get("doc") or {}
    desc_mode = (data.get("descMode") or doc.get("descMode") or "short").strip().lower()

    # A179: normalise the date ONCE, before it is used twice — printed on the document (long form,
    # below) and embedded in the /QuoData metadata that a re-import reads back. The stored value is a
    # Manila-midnight timestamp, so the embedded copy has to be a plain Manila-correct date rather
    # than an ISO string, or admin-import-quotation cannot populate its date field from it.
    data["date"] = ph_date_ymd(data.get("date"), default=_s(data.get("date")))

    # A205 — alternative offers. A blank option_no is an ordinary charged line; lines sharing a
    # non-blank one are mutually exclusive, so only the recommended group counts toward the total.
    # This is the THIRD total engine (after FlowAPI.gs and flow-api.js) and the only one whose output
    # is printed on the document the client receives — so getting it wrong here is the version of
    # this bug that actually reaches them.
    # A282 — needed ABOVE the item loop; the full _doc_type resolution is below, beside the terms.
    # Only a HIRE document spans a line by a duration. A rep who builds a hire and then switches the
    # type back to Supply leaves a rate basis on the rows, and without this gate the totals would go
    # on multiplying on a document that no longer has a duration column to show for it.
    _is_svc = _s(data.get("docType")).strip().lower() == "service"
    _v3 = _num(data.get("designVersion")) >= 3   # A452
    items, images, total_ex_vat = [], {}, 0.0
    for idx, it in enumerate(raw_items, start=1):
        # A173: a non-dict entry used to raise AttributeError HERE, outside the try that wraps the
        # build — so the caller got Flask's HTML 500 page instead of this route's JSON envelope.
        if not isinstance(it, dict):
            logger.warning("quotation_pdf: skipping non-dict item at position %s", idx)
            continue
        qty, price = _num(it.get("qty")), _num(it.get("price"))
        # A282 — A HIRE HAS TWO MULTIPLIERS: how many tools (qty) and for how long (duration). The
        # span is 1 on anything whose rate is not per unit of TIME — a supply line, a mobilization
        # per LOT, a refundable deposit — so every existing document computes qty * price exactly as
        # it did. `rate_span` is the renderer's own function, shared so the "/ DAY" suffix and the
        # arithmetic can never disagree about which rates are spanned.
        # THE RATE BASIS, never the UOM: they carry the same word on a hire line, but a supply line
        # has a UOM and no basis, and one whose unit read "DAYS" would otherwise be spanned.
        _span = rate_span(it.get("rateBasis"), it.get("duration")) if _is_svc else 1.0
        items.append({
            "item_no": idx,
            "product_name": _s(it.get("itemName") or it.get("itemNo")),
            "product_code": _s(it.get("itemNo")),
            "quantity": qty,
            "total_amount": price,
            "total_unit_price": money2(qty * price * _span) if _v3 else qty * price * _span,
            # A282 — printed as its own DURATION column on a hire document.
            "duration": _span,
            "description": _s(it.get("description")),
            "uom": _s(it.get("uom")),   # A147: carry the real unit (from the PR) so it isn't forced to "pc(s)"
            # requested-vs-offered (A86): the client's ORIGINAL code/description when admin
            # replaced them with the supplier's own during sourcing
            "orig_code": _s(it.get("origItemNo")),
            "orig_name": _s(it.get("origItemName")),
            "option_no": _s(it.get("optionNo")).strip(),   # A205
            # A281 — what this line CHARGES for. The renderer never reads it; the VAT base above
            # does, to keep a refundable deposit out of the tax the same way createInvoice does.
            "charge_kind": _s(it.get("chargeKind")).strip(),
            # A235 — THIS item's own scope of supply, printed under its description. Passed RAW:
            # flow_quotation_pdf._norm_bullets does the splitting and the **bold** detection, because
            # the renderer is the only consumer and normalising per item here would put a loop over
            # items into a request handler that has no other reason to know their shape. The
            # document-level `scope` below still goes through _bullets — that path is unchanged and
            # ~100 live quotations depend on its bytes.
            "scope": it.get("scope"),
            # A240 — DISPLAY ONLY. The price is still stored, still summed into total_ex_vat below,
            # still what the sales order and the commission base read. Only the two money cells on
            # the page are suppressed. A zero-priced line would have been the other way to do this
            # and it is wrong: on the ACIC quotation it would understate the offer by PHP 7.25M.
            "hide_price": bool(it.get("hidePrice")),
            "blocks": it.get("blocks"),
            # A241 — the section band this line joins. Consecutive lines sharing it print under one
            # group header. Like scope and blocks it rides the item rather than a QuotationItems
            # column, so the 13-column width trap is untouched.
            "group": _s(it.get("group")),
            # A452 — design 3: each fact of the item in its own place
            "ask": _s(it.get("ask")), "brand": _s(it.get("brand")), "model": _s(it.get("model")),
            "client_code": _s(it.get("clientCode")),
            "specs": [_s(x) for x in (it.get("specs") or [])[:60]] if isinstance(it.get("specs"), list) else [],
        })
        img = _decode_data_url(it.get("imageDataUrl"))
        if img:
            images[idx] = img

    client_details = {
        "client_name": _s(data.get("customer")),
        "client_address": _s(doc.get("address")),
        "attention": _s(doc.get("attention")),
        "designation": _s(doc.get("designation")),
        "email": _s(doc.get("email")),
        "subject": _s(doc.get("subject")),
        "reference_no": _s(data.get("quotationNo")),
        "reference_rfq_no": _s(doc.get("rfqNo")),
        "plant_site": _s(doc.get("plantSite")),   # A145: plant-site destination carried from the PR
        # A179: the renderer draws this exactly as given, so the long form is produced here.
        # Manila-correct: the stored value is a Manila-midnight timestamp, a day earlier in UTC.
        "quotation_date": ph_date_long(data.get("date"), default=_s(data.get("date"))),
        "signature_name": _s(doc.get("sigName")),
        "signature_designation": _s(doc.get("sigDesignation")),
        "signature_viber": _s(doc.get("sigViber")),
        "signature_mobile": _s(doc.get("sigMobile")),
        "signature_email": _s(doc.get("sigEmail")),
        "came_by": _s(doc.get("cameBy")),   # A452
    }
    # A452 — the version of a quotation stands beside its number ("2026-663-GL Rev 1"), so nobody holds two papers
    # with the same number. The number itself never changes.
    _rev = int(_num(data.get("rev")))
    if _rev > 0:
        client_details["reference_no"] = f"{client_details['reference_no']} Rev {_rev}"
    # A281 — SUPPLY OR SERVICE. The renderer has carried both documents since A276 and nothing ever
    # told it which: doc_type defaulted to "supply", so a service quotation printed as an ordinary
    # QUOTATION with Qty and Unit Price columns. One field, read here, switches the title, the two
    # column headings, the per-rate suffix and the terms strip.
    _doc_type = "service" if _s(data.get("docType")).strip().lower() == "service" else "supply"
    _is_service = _doc_type == "service"
    # A hire has no delivery lead time and no factory warranty; it has an availability window and
    # the support that comes with the tool. The builder picks its OWN four keys off this dict by
    # doc_type — ("validity", "availability", "payment", "support") for a hire — so both pairs are
    # supplied and it reads whichever belongs to the document it is drawing. Mapping the hire's two
    # into the supply names instead left both cells printing an em-dash.
    terms = {
        "validity": _s(doc.get("validity")),
        "payment": _s(doc.get("payment")),
        "delivery": _s(doc.get("delivery")),
        "warranty": _s(doc.get("warranty")) or "1 year warranty against factory defect",
        "availability": _s(doc.get("availability")) or _s(doc.get("delivery")),
        "support": _s(doc.get("support")) or _s(doc.get("warranty")),
    }
    # A205: resolve the recommendation the same way both other engines do — an explicit choice when
    # it names a real group, otherwise the CHEAPEST. Never the sum.
    _groups: dict[str, float] = {}
    for _it in items:
        _k = _it.get("option_no") or ""
        if _k:
            _groups[_k] = _groups.get(_k, 0.0) + _num(_it.get("total_unit_price"))
    _rec = _s(data.get("recommendedOption")).strip()
    if _groups and _rec not in _groups:
        _rec = min(_groups, key=lambda k: _groups[k])
    if not _groups:
        _rec = ""
    total_ex_vat = sum(_num(i.get("total_unit_price")) for i in items
                       if not i.get("option_no") or i.get("option_no") == _rec)

    # A281 — a refundable deposit is in the subtotal (the client remits it) but NOT in the VAT base.
    # The same rule createInvoice applies, so the quotation and the invoice agree on what is owed.
    _vat_base = sum(_num(i.get("total_unit_price")) for i in items
                    if (not i.get("option_no") or i.get("option_no") == _rec)
                    and _s(i.get("charge_kind")).strip().lower() != "deposit")
    summary = build_summary_table(total_ex_vat, data.get("vatOption", "inclusive"),
                                  _num(data.get("discountPct")),
                                  vat_base=_vat_base if _is_service else None, exact=_v3)

    try:
        pdf_bytes = build_quotation_pdf_bytes(items, images, client_details, terms,
                                              summary, desc_mode=desc_mode, note=_s(doc.get("note")),
                                              scope=_bullets(doc.get("scope")),
                                              exclusions=_bullets(doc.get("exclusions")),
                                              options=_options(doc.get("options")),
                                              recommended_option=_rec,
                                              # A281 — the hire document, and the rental terms that
                                              # only it prints. _bullets is the same splitter the
                                              # scope and exclusions blocks use, so the rep types a
                                              # line per term exactly as they do there.
                                              doc_type=_doc_type,
                                              service_terms=_bullets(doc.get("serviceTerms")),
                                              # A241 — which design this record renders in. Absent
                                              # means 1: a quotation that predates the redesign keeps
                                              # the look the client already has until it is edited.
                                              design_version=_num(data.get("designVersion")) or 1,
                                              budget=bool(data.get("budget")))
        pdf_bytes = _merge_brochures(pdf_bytes, data.get("brochures"))
        pdf_bytes = _embed_quo_data(pdf_bytes, data)
    except Exception as e:
        logger.exception("Flow quotation PDF failed")
        return jsonify({"success": False, "message": f"PDF error: {e}"}), 500

    fname = f"Quotation_{sanitize_filename(data.get('quotationNo', 'NoRef'))}{f'_Rev{_rev}' if _rev > 0 else ''}.pdf"
    return _pdf_response(pdf_bytes, fname)


@flow_bp.route("/flow/po-pdf", methods=["POST"])
@require_session()
def po_pdf():
    """Render a flow purchase order as a branded PDF (identical layout to the legacy generator)."""
    data = request.get_json(force=True, silent=True) or {}
    raw_items = data.get("items") or []
    if not raw_items:
        return jsonify({"success": False, "message": "No items to generate."}), 400

    doc = data.get("doc") or {}
    currency = (data.get("currency") or "PHP").strip()
    currency_symbol = CURRENCY_SYMBOLS.get(currency, currency + " ")
    description_type = (doc.get("descriptionType") or "short").strip().lower()

    items = []
    for idx, it in enumerate(raw_items, start=1):
        qty, price = _num(it.get("qty")), _num(it.get("price"))
        items.append({
            "item_no": idx,
            "item_code": _s(it.get("itemNo")),
            "item_description": _s(it.get("itemName")),
            "quantity": qty,
            "unit_price": price,
            "total_amount": qty * price,
        })

    # A147: pass the raw YYYY-MM-DD through so po_pdf does the single, correct formatting. The old code
    # pre-formatted to "January 15, 2026", then po_pdf re-parsed it with strict "%Y-%m-%d" → ValueError →
    # datetime.now(), which printed TODAY's date on every back-dated / later-regenerated PO.
    raw_date = _s(data.get("date"))

    client_details = {
        "vendor_name": _s(data.get("supplier")),
        "vendor_address": _s(doc.get("vendorAddress")),
        "vendor_contact_person": _s(doc.get("vendorContact")),
        "vendor_email": _s(doc.get("vendorEmail")),
        "vendor_tin": _s(doc.get("vendorTin")),
        "payment_terms": _s(doc.get("paymentTerms")),
        # A179: po_pdf prints this one raw, directly under a long-form PO Date — match it.
        "date_needed": ph_date_long(doc.get("dateNeeded"), default=_s(doc.get("dateNeeded"))),
        "po_number": _s(data.get("poNo")),
        # A179: normalised but kept as YYYY-MM-DD — po_pdf parses this one strictly.
        "po_date": ph_date_ymd(raw_date, default=raw_date),
        "invoice_contact_person": _s(doc.get("invoiceContact")),
        "invoice_email": _s(doc.get("invoiceEmail")),
        "reference_no": _s(doc.get("referenceNo")) or _s(data.get("soNo")),
        "currency": currency,
        "currency_symbol": currency_symbol,
        "description_type": description_type,
    }

    try:
        buffer = BytesIO()
        po_doc = PODocTemplate(
            buffer, client_details=client_details, items=items,
            items_per_page=10 if description_type == "short" else 3,
            currency_symbol=currency_symbol,
        )
        if description_type == "long":
            po_doc.repeat_vendor_terms = True
        po_doc.build_pdf()
        pdf_bytes = _merge_brochures(buffer.getvalue(), data.get("brochures"))
    except Exception as e:
        logger.exception("Flow PO PDF failed")
        return jsonify({"success": False, "message": f"PDF error: {e}"}), 500

    fname = (f"Purchase_Order_{sanitize_filename(data.get('supplier', 'Vendor'))}_"
             f"{sanitize_filename(data.get('poNo', 'NoPO'))}.pdf")
    return _pdf_response(pdf_bytes, fname)


@flow_bp.route("/flow/pr-pdf", methods=["POST"])
@require_session()
def pr_pdf():
    """Render a flow pricing/purchase request as a branded PDF (identical layout to the legacy PR generator)."""
    data = request.get_json(force=True, silent=True) or {}
    raw_items = data.get("items") or []
    if not raw_items:
        return jsonify({"success": False, "message": "No items to generate."}), 400

    doc = data.get("doc") or {}
    desc_mode = (data.get("descMode") or doc.get("descMode") or "short").strip().lower()

    items = []
    for idx, it in enumerate(raw_items, start=1):
        items.append({
            # Item No. is the SEQUENCE (1, 2, 3…) like the reference form + the quotation;
            # the inventory item number belongs in Model / Part No.
            "item_no": str(idx),
            "item_description": _s(it.get("itemName")),
            "model_no": _s(it.get("modelNo") or it.get("itemNo")),
            "quantity": _s(it.get("qty")),
            "unit_of_measure": _s(it.get("uom")),
            "item_remarks": _s(it.get("remarks")),
        })

    pr_details = {
        "company_name": _s(doc.get("companyName") or data.get("customer")),
        "company_address": _s(doc.get("companyAddress")),
        "contact_person": _s(doc.get("contactPerson")),
        "contact_email": _s(doc.get("contactEmail")),
        "contact_phone": _s(doc.get("contactPhone")),
        "designation": _s(doc.get("designation")),
        # A179: pr_pdf formats these itself — give it a Manila-correct plain date so it
        # cannot render the day before off an ISO timestamp.
        "pr_date": ph_date_ymd(data.get("date"), default=_s(data.get("date"))),
        "date_needed": ph_date_ymd(doc.get("dateNeeded"), default=_s(doc.get("dateNeeded"))),
        "urgency": _s(doc.get("urgency")),
        "reference_number": _s(doc.get("referenceNumber") or data.get("prNo")),
        "pr_number_client": _s(doc.get("prNumberClient")),
        "prepared_by_name": _s(doc.get("preparedByName") or data.get("requestedBy")),
        "prepared_by_position": _s(doc.get("preparedByPosition")),
    }

    try:
        pdf_bytes = build_pr_pdf_bytes(pr_details, items, desc_mode=desc_mode)
    except Exception as e:
        logger.exception("Flow PR PDF failed")
        return jsonify({"success": False, "message": f"PDF error: {e}"}), 500

    fname = f"Purchase_Request_{sanitize_filename(data.get('prNo', 'NoRef'))}.pdf"
    return _pdf_response(pdf_bytes, fname)


@flow_bp.route("/flow/bolting-survey-pdf", methods=["GET", "POST"])
@require_session()
def bolting_survey_pdf():
    """A177 — the Bolting Application Survey, from ONE generator in two modes.

    GET  ?blank=1  → the printable empty hard copy (a plain link/window.open is enough).
    POST           → the filled survey + its recommendation block.

    Sharing the generator is deliberate: the sheet a rep fills by hand and the sheet the system
    prints are described in one place, so they cannot drift apart.
    """
    from pdf_generators.bolting_survey_pdf import build_bolting_survey_pdf_bytes

    blank = request.method == "GET" or _s(request.args.get("blank")) in ("1", "true", "yes")
    data = request.get_json(silent=True) or {}
    answers = data.get("answers") if isinstance(data.get("answers"), dict) else {}
    rec = data.get("recommendation") if isinstance(data.get("recommendation"), dict) else {}
    prepared_by = _s(data.get("preparedBy"))

    try:
        pdf_bytes = build_bolting_survey_pdf_bytes(answers=answers, recommendation=rec,
                                                   blank=blank, prepared_by=prepared_by)
    except Exception as e:
        logger.exception("Bolting survey PDF failed")
        return jsonify({"success": False, "message": f"PDF error: {e}"}), 500

    who = answers.get("customer") if not blank else ""
    stem = "Bolting_Survey_BLANK" if blank else f"Bolting_Survey_{sanitize_filename(who or 'Survey')}"
    return _pdf_response(pdf_bytes, f"{stem}.pdf")


@flow_bp.route("/flow/puller-survey-pdf", methods=["GET", "POST"])
@require_session()
def puller_survey_pdf():
    """A185 — the Hydraulic Puller Application Survey, same two modes from one generator.

    GET  ?blank=1  → the printable empty hard copy.
    POST           → the filled survey + its recommendation block.
    """
    from pdf_generators.puller_survey_pdf import build_puller_survey_pdf_bytes

    blank = request.method == "GET" or _s(request.args.get("blank")) in ("1", "true", "yes")
    data = request.get_json(silent=True) or {}
    answers = data.get("answers") if isinstance(data.get("answers"), dict) else {}
    rec = data.get("recommendation") if isinstance(data.get("recommendation"), dict) else {}
    prepared_by = _s(data.get("preparedBy"))

    try:
        pdf_bytes = build_puller_survey_pdf_bytes(answers=answers, recommendation=rec,
                                                  blank=blank, prepared_by=prepared_by)
    except Exception as e:
        logger.exception("Puller survey PDF failed")
        return jsonify({"success": False, "message": f"PDF error: {e}"}), 500

    who = answers.get("customer") if not blank else ""
    stem = "Puller_Survey_BLANK" if blank else f"Puller_Survey_{sanitize_filename(who or 'Survey')}"
    return _pdf_response(pdf_bytes, f"{stem}.pdf")


BANK_FULL_ROLES = {"accounting", "admin", "director"}   # A432 — mirrors FlowAPI _BANK_FULL_ROLES


def _full_account(pr_no, session):
    """A432 — the whole account number of one payment request, for the paying roles; '' otherwise or on any error."""
    role = str(session.get("role") or "").strip().lower()
    if role not in BANK_FULL_ROLES or not FLOW_APPS_SCRIPT_URL or not INTERNAL_SHARED_SECRET:
        return ""
    try:
        resp = gs_call(FLOW_APPS_SCRIPT_URL, json={
            "action": "getBankDetails", "prNo": pr_no, "actorRole": role,
            "actorName": display_name_for(session.get("username", "")), "actorUsername": session.get("username", ""),
            "flowSecret": INTERNAL_SHARED_SECRET}, timeout=30)
        body = json.loads(resp.text or "{}")
        return str(body.get("accountNumber") or "") if body.get("success") else ""
    except Exception:   # never the number in a log line
        logger.warning("payment request PDF: could not read the whole account number of %s", pr_no)
        return ""


@flow_bp.route("/flow/payment-request-pdf", methods=["POST"])
@require_session()
def payment_request_pdf():
    """Render a flow Payment Request (PRF) using the legacy generator — identical output."""
    data = request.get_json(silent=True) or {}
    details = {
        # A179: payment_request_pdf formats these — hand it Manila-correct plain dates.
        "request_date": ph_date_ymd(data.get("requestDate") or data.get("date"),
                                    default=_s(data.get("requestDate") or data.get("date"))),
        "pr_number": _s(data.get("prNo")),
        "requested_by": _s(data.get("requestedBy")),
        "department": _s(data.get("department")),
        "purpose": _s(data.get("purpose")),
        "priority": _s(data.get("priority")),
        "payee_name": _s(data.get("payee") or data.get("payeeName") or data.get("supplier")),
        "payee_type": _s(data.get("payeeType")),
        "bank_name": _s(data.get("bankName")),
        "bank_branch": _s(data.get("bankBranch")),
        "account_name": _s(data.get("accountName")),
        "account_number": _s(data.get("accountNumber")),
        "payment_method": _s(data.get("paymentMethod")),
        "currency": _s(data.get("currency")) or "PHP",
        "amount": _s(data.get("amount")),
        # A222 — the peso estimate beneath a foreign obligation. Blank on a PHP request, which the
        # renderer then leaves out entirely, so the legacy output is unchanged byte for byte.
        "amount_php_est": _s(data.get("amountPHPEst")),
        "due_date": ph_date_ymd(data.get("dueDate"), default=_s(data.get("dueDate"))),
        "remarks": _s(data.get("remarks")),
        # A180: which slice of the PO this is, plus the payable snapshot it was measured against.
        # The renderer prints nothing unless po_total > 0, so the legacy /payment-request/ route —
        # which builds its details from a fixed key list and never sends these — is unaffected.
        "payment_portion": _s(data.get("paymentPortion")),
        "po_total": _s(data.get("poTotal")),
        "po_paid_before": _s(data.get("poPaidBefore")),
    }
    # A432 — lists carry only the last 4 digits of an account. The printed request needs the whole number, so for
    # the roles that raise and pay it is read here, server to server (never through the page); anyone else prints
    # the last 4.
    if "\u2022" in details["account_number"] and details["pr_number"]:
        details["account_number"] = _full_account(details["pr_number"], g.session) or details["account_number"]
    try:
        buffer = BytesIO()
        build_payment_request_pdf(buffer, details, supporting_docs=None)
        buffer.seek(0)
        pdf_bytes = buffer.getvalue()
    except Exception as e:
        logger.exception("Flow payment-request PDF failed")
        return jsonify({"success": False, "message": f"PDF error: {e}"}), 500

    fname = f"Payment_Request_{sanitize_filename(data.get('prNo', 'NoRef'))}.pdf"
    return _pdf_response(pdf_bytes, fname)


# ══════════════════════════════════════════════════════════════════════════════
#  SECURED MUTATIONS  (A158)
# ══════════════════════════════════════════════════════════════════════════════
# Approvals, payments, deletions and pricing used to be enforced by a role string the
# browser supplied — anyone with the /exec URL could post actorRole:'director' and
# approve or pay anything. Those actions now come through here instead: the session
# token is validated against Code.gs, the caller's REAL role is read from the Users
# sheet, and only then is the request forwarded to FlowAPI with a shared secret it
# checks. The role and actor name the browser sent are discarded, not trusted.
#
# A432 — plain reads now come through /flow/read below (they used to go straight to /exec).

# Mirrors _SECURED in FlowAPI.gs. Kept as a list the client also fetches (/flow/secured-actions)
# so the two can't silently drift apart.
SECURED_ACTIONS = [
    # AS-2 — every FlowAPI mutation plus the identity-scoped reads. Generated from FlowAPI.gs
    # MUTATIONS ∪ _SECURED; tests/audit/registration.js fails if the three copies drift.
    "addDocument", "addExpense", "addInventoryItem", "adjustCommissionRequest", "advanceShipmentStage",
    "applyInvoiceVatRepair", "approveCommissionRequest", "approvePO", "approvePaymentRequest", "approveQuotation",
    "approveTravelReplenishment", "approveWeeklyItinerary", "attachOrphanToSO", "backfillItemIds", "backfillMigratedRecords",
    "backfillMissingAR", "backfillPdfDocuments", "backfillShipments", "buildDriveSkeleton", "buildDriveSkeletonAll",
    "classifyInventory", "cleanupLegacyFolders", "cleanupLegacyFoldersApply", "clearCommissionDemo", "closeHire",
    "closeQuotation", "correctCollection", "createCommissionRequest", "createHire", "createInvoice",
    "createPaymentRequest", "createPricingRequest", "createPurchaseOrder", "createQuotation", "createQuotationFromPR",
    "createReceiving", "createSalesOrder", "deleteAPEntry", "deleteClient", "deleteClientVisit",
    "deleteCommissionRate", "deleteCommissionRequest", "deleteDocument", "deleteExpense", "deleteInventoryItem",
    "deleteLeadgenRecord", "deleteMarketingRecord", "deleteMigratedRecords", "deletePaymentRequest", "deletePurchaseOrder",
    "deleteQuotation", "deleteSalesCall", "deleteSalesOrder", "deleteSupplier", "deleteTravelReplenishment",
    "deleteWeeklyItinerary", "dismissQuotationEmail", "dispatchHireUnit", "getCommissionClaimable", "getCommissionRequests",
    "getProofReports", "saveProofReport", "submitProofReport",   # A347 / A348 — the private sales daily report (a trial)
    "archiveClientBookClient", "getClientBook", "saveClientBookClient", "setClientBookStatus",   # A350 — the Client Book trial
    "linkClientBookRecords", "unlinkClientBookRecord",   # A360 — connecting old PRs and quotations to a client
    "saveClientBookNames", "getOrderQuotationLinks", "linkOrderQuotations",   # A407 — other spellings; orders to their quotations
    "cancelVisitPlan", "decideVisitPlans", "getVisitPlans", "markVisitPlanDone", "saveVisitPlan", "submitVisitPlans",   # A369 — client visits
    "getTravelFloats", "getTravelReceipts", "getTravelReplenishments", "importCollections", "importExpenses",
    "importInventory", "importPricingSubmissions", "importSOCostDetails", "importSalesOrders", "linkQuotationEmail",
    "logClientVisit", "logSalesCall", "markCommissionReleased", "markPaymentRequestPaid", "matchSupplierTypes",
    "reclassifyExpenses", "recordCollection", "rejectCommissionRequest", "rejectMgmtPricing", "rejectPO",
    "rejectPaymentRequest", "rejectQuotation", "rejectTravelReplenishment", "rejectWeeklyItinerary", "renameInvoice",
    "renameSalesOrder", "reopenQuotation", "reorderQuotationItems", "requestTravelFloatCash", "resetSequenceCounters",
    "returnHireUnit", "reverseReceiving", "reviewDailyReport", "reviseCommissionRequest", "revisePaymentRequest",
    "reviseQuotation", "reviseTravelReplenishment", "reviseWeeklyItinerary", "runDriveMigration", "runDriveMigrationAll",
    "runPricingRequestOwnerBackfill", "runQuotationOwnerBackfill", "runQuotationSentAtBackfill", "saveClient", "saveDailyNote",
    "saveLeadgenRecord", "saveMarketingRecord", "savePOPDF", "savePRPDF", "savePaymentRequestPDF",
    "savePfInquiry", "saveQuotationPDF", "saveSOCostDetails", "saveSONotes", "saveSupplier",
    "saveTravelPDF", "saveTravelReplenishment", "saveWeeklyItinerary", "seedClientAliases", "seedCommissionDemo",
    "sendQuotation", "setCollectionMeta", "setCommissionRate", "setFlowDriveFolder", "setFlowSettings",
    "setMgmtPricing", "setOpeningBalance", "setPricingRequestSalesperson", "restorePricingRequest", "setQuotationEmailReply", "setQuotationFollowUp",
    "setQuotationSalesperson", "setSOSupplierType", "setTravelFloat", "setupFlowDrive", "snoozeQuotation",
    "setQuotationResult",   # A382 — quotation status
    "getCollectionBook", "saveCollectionDetails",   # A384 — collection details
    "getItemBook", "getItemCard", "getItemHistory", "getItemPhotos", "saveItemDetails",   # A387 — the Item Book
    "getBulletin", "getBulletinFile", "saveBulletin", "archiveBulletin", "ackBulletin", "previewBulletinMemos", "importBulletinMemos",   # A390
    "getShutdowns", "saveShutdown", "archiveShutdown",   # A391 — the shutdown calendar
    "getDirectorDay",   # A447 — the director's home in small reads
    "getQuotationVersions", "getQuoteForm", "saveQuotationChange", "takeBackQuotation", "saveBrandWarranty",   # A452 — the quotation page
    "getAdminDay",   # A451 — admin's home in small reads
    "getClientDay", "checkClientDay", "saveClientDay", "logClientDay", "undoClientDay",   # A438 — clients for today
    "getCalendar",   # A434 — the calendar (every rep's visits and the shutdowns)
    "getFollowUpGuide", "setFollowUpPlan",   # A393 — the follow-up guide
    "getSalesPlan", "getSalesActivity", "saveSalesPlanTarget", "saveSalesPlanAccount", "saveSalesOpp", "archiveSalesOpp",   # A403 — the Sales plan
    "getClientHubSales", "saveClientHubTier",   # A404 — the client hub's sales view
    "getClientHub", "getClientHubFile", "saveClientAccred", "saveClientAccredFile", "archiveClientAccredFile",   # A396 — the client information hub
    "getCandidateEvals", "getCandidateEvalFile", "saveCandidateEval", "archiveCandidateEval",   # A400 — recruitment evaluation forms
    "submitCommissionRequest", "submitDailyReport", "submitForPricing", "submitPOApproval", "submitPaymentRequest",
    "submitQuotationApproval", "submitTravelReplenishment", "submitWeeklyItinerary", "unlinkQuotationEmail", "updateAPAging",
    "updateARAging", "updateCommissionRequest", "updateExpense", "updateInventoryItem", "updatePRSourcing",
    "updatePaymentRequest", "updatePurchaseOrder", "updateQuotation", "updateSalesOrder", "updateShipment",
    "verifyReturnToSales", "voidCollection", "voidInvoice", "retireDuplicateReceivables",
    "removeReceivable",   # A342
    "restateAPPaid",   # A372 — a director correction
    "setOrderMode", "setPeriodLock",   # A426 — the director: an order's way, the month lock
    "createShipment", "voidShipment", "deleteShipment", "createDelivery", "voidDelivery",   # A426 B
    "setInvoiceReceived", "previewDueDates",   # A426 D4
    "getBankDetails",   # A432 — whole account numbers, paying roles only
    "getClientReview", "previewClientMerge", "getReviewLists",   # A432 — secured reads (the client master, the review lists)
    "mergeClientNames", "undoClientMerge",   # A432 — accounting, admin or the director
    "previewInvoiceCost",   # A427 F2 — a read, secured
    "recordCashPurchase",   # A426 F3
    "recordCollectionBatch", "recordCustomerAdvance", "applyCustomerAdvance", "voidCustomerAdvance",   # A426 G
    "previewCleanup", "applyCleanup", "undoCleanup", "getCleanups",   # A426 section 6
    "archiveSupplierBookSupplier", "getSupplierBook", "importSupplierBookHistory", "importSupplierBookList", "mergeSupplierBookSupplier", "saveSupplierBookSupplier",   # A374 — the supplier list
    # A316 — the warehouse scanner (dashboard/scan.html)
    "dispatchByScan", "linkBarcode", "receiveByScan", "saveScanCount", "uploadScanPhoto", "setItemTracking", "registerAssets", "returnByScan", "ensureItemLabels", "logLabelPrint", "getScanContext", "getScanLookup", "getLabels", "getStockInOptions", "getScanPhotos", "createItemByScan", "saveAccount", "saveAccountRule", "resolveBooksInboxItem", "getBooksCoverage", "syncBooks", "ingestBookEvents", "getBooksStatus", "getAccounts", "getAccountRules", "getTaxCodes", "getGLEntries", "getGLTrialBalance", "getBooksInbox", "recordFieldCollection", "recordNotCollected", "acknowledgeFieldCollection", "undoFieldCollection", "uploadCollectionPhoto", "getCollectorQueue", "getFieldCollectionNotices",
    # A325 — the commission reads that carried every rep's pay to an unsigned GET
    "getCommissionPayoutReport", "getCommissionPreview", "auditCommissionIntegrity", "getCommissionRates", "previewCommissionAttribution",
    # A331 — the Month check (orders, invoices, receivables, payments and the overrides used)
    "getMonthCheck", "getPaymentGuide",
    # A338 — website requests: visitors' personal data, admin / director only
    "getWebRequests", "collectWebsiteRequestsNow", "convertWebRequest", "setWebRequestStatus", "eraseWebRequest",
    # A340 — the director's pricing engine
    "peGetTables", "peSaveTables", "peSetApprovalCode", "peSaveRecord", "peListRecords", "peGetRecord",
]

# A432 — THE READ DOOR. Until FlowAPI 210 every plain read went from the browser straight to the /exec address, which
# answered anyone: bank account numbers, clients, invoices and daily reports were one URL away. Now the browser asks
# here; the login session is checked, the caller's real role and name are stamped, and the shared secret goes with the
# read, so FlowAPI 210 can refuse a bare read. This is the list of FlowAPI's plain reads (HANDLERS minus MUTATIONS minus
# _SECURED); tests/audit/registration.js fails if it drifts. A write can never come through this door: anything not on
# the list is refused before FlowAPI is asked.
READ_ACTIONS = frozenset([
    "findDuplicateInventory", "getAPAging", "getARAging", "getActivityLog", "getChartOfAccounts", "getClientVisits",
    "getClients", "getCollections", "getCustomerAdvances", "getDailyNote", "getDailyReports", "getDeliveries",
    "getDispatchSummary", "getDocComplianceReport", "getDocRules", "getDocuments", "getDocumentsForSO",
    "getExpenses", "getFlowSettings", "getHires", "getInventory", "getInvoices", "getJournal", "getLeadgen",
    "getLeadgenCounts", "getLeadgenDay", "getLeadgenFollowups", "getMarketing", "getO2COrder", "getOpeningBalances",
    "getPaymentRequests", "getPeriodLocks", "getPfInquiries", "getPricingRequests", "getPurchaseOrders",
    "getQuotationEmails", "getQuotationPhotos", "getQuotations", "getReceiving", "getSOBankCharges",
    "getSOCostDetails", "getSODocCompliance", "getSOLifecycle", "getSONotes", "getSalesCalls", "getSalesOrders",
    "getScanDocs", "getShipmentTimeline", "getShipments", "getSuppliers", "getTrialBalance", "getVersion",
    "getVisitPhotos", "getWeeklyItineraries", "previewAPAgingAnomalies", "previewCommissionOwnerShift",
    "previewDriveMigration", "previewDriveMigrationReport", "previewInvoiceVatRepair",
    "previewOtherPaymentExpenses", "previewPricingRequestOwners", "previewQuotationOwners",
    "previewQuotationSentAt", "previewReceivingReversal", "suggestQuotationNo", "verifyDriveIntegrity",
])
READ_RETRIES = 1   # a read changes nothing, so Google's error page is simply asked once more


# A324 — the books jobs that walk a whole year. FlowAPI stops starting new work 35-40 s into its own run and
# says what is left; the longer wait covers the script lock and a cold start. Under gunicorn's 120 s.
LONG_ACTIONS = {"syncBooks": 90, "getBooksCoverage": 90}
LONG_ACTIONS["recordCollectionBatch"] = 90   # A426 G1 — one recordCollection per invoice in the payment

# A399 — accounting may not delete any record (Neil, 14 Nov 2026). Every FlowAPI delete is a secured action, so
# this one check covers them all; Code.gs 7 refuses its own deletes the same way, and api.js says it first.
# Voids, cancels and archives keep the record, so they are not deletes.
NO_DELETE_ROLES = {"accounting"}
_DELETE_ACTION = re.compile(r"^(delete|remove|purge|erase|clear)[A-Z]")


def delete_refused(role: str, action: str) -> bool:
    return str(role or "").strip().lower() in NO_DELETE_ROLES and bool(_DELETE_ACTION.match(str(action or "")))


# A432 — WHO MAY DO IT, checked here. FlowAPI trusts the role this route stamps, but 105 of its writes never ask what
# that role is: the pages hide the buttons, and nothing else stopped a sales, HR or lead-gen login (or management on a
# page it only views) from creating an invoice, editing an expense or changing a supplier's bank account. These are the
# money and books writes with no role check of their own (the review of 20 Dec 2026 and the code agree on the list).
# Writes that already check their caller inside FlowAPI (approvals, mark paid, collections, voids, receiving, period
# locks, settings…) are not repeated here. OPS = the roles that work the process pages; management only views those.
_OPS = frozenset({"admin", "accounting", "director"})
_OFFICE = frozenset({"admin", "accounting", "management", "director"})
SECURE_ROLES = {
    # invoices and receivables
    "createInvoice": _OPS, "renameInvoice": _OPS, "applyInvoiceVatRepair": _OPS, "backfillMissingAR": _OPS,
    "updateARAging": _OPS, "setCollectionMeta": _OPS, "attachOrphanToSO": _OPS,
    # sales orders and shipments
    "createSalesOrder": _OPS, "updateSalesOrder": _OPS, "renameSalesOrder": _OPS, "importSalesOrders": _OPS,
    # an old-way order's cost sheet: it is the COGS and the profit of that order (management edits it from its
    # income report; the migration pages import it)
    "saveSOCostDetails": _OFFICE, "importSOCostDetails": _OPS,
    "updateShipment": _OPS, "advanceShipmentStage": _OPS,
    # stock
    "reverseReceiving": _OPS, "importInventory": _OPS, "deleteInventoryItem": _OPS,
    "updateInventoryItem": _OPS | {"sales"},   # the inventory page lets sales add and edit items (never delete)
    # purchases, payables and payment requests (management approves through its own checked actions)
    "updatePurchaseOrder": _OPS, "deletePurchaseOrder": _OPS, "submitPOApproval": _OPS, "deleteAPEntry": _OPS,
    "createPaymentRequest": _OFFICE, "submitPaymentRequest": _OFFICE, "revisePaymentRequest": _OFFICE,
    "deletePaymentRequest": _OFFICE,
    "saveSupplier": _OPS, "deleteSupplier": _OPS,   # the supplier's bank account pre-fills every payment request
    # expenses and the books
    "addExpense": _OPS, "updateExpense": _OPS, "deleteExpense": _OPS, "reclassifyExpenses": _OPS,
    "importExpenses": _OFFICE,   # management-home files payroll as expenses
    "setOpeningBalance": _OPS, "deleteMigratedRecords": frozenset({"admin", "director"}),
    # A452 — quotations are made and changed by sales, lead-gen (A280, from their own requests) and the office. FlowAPI checks
    # WHOSE quotation it is; an HR, marketing or warehouse login has none (it could rewrite, re-file or delete any of them)
    **{a: _OFFICE | {"sales", "leadgen"} for a in ("createQuotation", "createQuotationFromPR", "updateQuotation", "deleteQuotation",
                                        "saveQuotationPDF", "submitQuotationApproval", "sendQuotation", "reviseQuotation",
                                        "saveQuotationChange", "takeBackQuotation", "closeQuotation", "reopenQuotation")},
    "saveBrandWarranty": frozenset({"admin", "director"}),
    # management's selling prices
    "setMgmtPricing": _OFFICE, "rejectMgmtPricing": _OFFICE,
    # A432 — the client master: one name read as another client (no record is rewritten)
    "mergeClientNames": _OPS, "undoClientMerge": _OPS,
    # the client master sets each order's VAT type, terms and EWT: a client row is removed only from the office pages
    # (saveClient stays open: sales fill in contact details from a pricing request)
    "deleteClient": _OFFICE,
}


def role_refused(role: str, action: str) -> bool:
    need = SECURE_ROLES.get(str(action or ""))
    return bool(need) and str(role or "").strip().lower() not in need


@flow_bp.route("/flow/secure", methods=["POST"])
@require_session()
def secure_mutation():
    """Validate the caller, stamp their real identity, and forward to FlowAPI."""
    if not FLOW_APPS_SCRIPT_URL:
        return jsonify({"success": False, "message":
                        "Secured actions are not configured on the server: FLOW_APPS_SCRIPT_URL "
                        "is not set. Add it to the deployment's Environment."}), 503
    if not INTERNAL_SHARED_SECRET:
        return jsonify({"success": False, "message":
                        "Secured actions are not configured on the server: INTERNAL_SHARED_SECRET "
                        "is not set."}), 503

    body = request.get_json(silent=True) or {}
    session = g.session

    action = str(body.get("action") or "").strip()
    if action not in SECURED_ACTIONS:
        return jsonify({"success": False, "message": f"'{action}' is not a secured action."}), 400
    if delete_refused(session.get("role"), action):   # A399
        return jsonify({"success": False, "refused": True, "message":
                        "Your role cannot delete records. Ask the director or an admin to delete it."}), 403
    if role_refused(session.get("role"), action):   # A432
        return jsonify({"success": False, "refused": True, "message":
                        "Your login cannot make this change. Ask accounting, an admin or the director."}), 403

    params = body.get("params")
    if not isinstance(params, dict):
        params = {}

    # The caller's claimed identity is replaced, never merged: whatever the browser said about
    # who it is stops mattering here.
    params = dict(params)
    params.pop("flowSecret", None)
    params["action"] = action
    params["actorRole"] = str(session.get("role") or "").strip().lower()
    params["actorName"] = display_name_for(session.get("username", ""))
    params["actorUsername"] = session.get("username", "")
    params["flowSecret"] = INTERNAL_SHARED_SECRET

    try:
        resp = gs_call(FLOW_APPS_SCRIPT_URL, json=params, timeout=LONG_ACTIONS.get(action, 60))
        text = resp.text or ""
        if text.lstrip().startswith("<"):
            # The known Apps Script flake: an HTML error page returned with HTTP 200. Mutations
            # are NOT retried here — the first attempt may well have committed.
            logger.warning("secure_mutation: HTML response for %s", action)
            return jsonify({"success": False, "message":
                            "The backend returned an error page. Refresh and check the record "
                            "before retrying — the action may have gone through."}), 502
        return jsonify(json.loads(text))
    except requests.exceptions.Timeout:
        # A324 — Apps Script carries on after we stop waiting, so this is "not answered yet", not "failed".
        logger.warning("secure_mutation: %s did not answer within %ss", action, LONG_ACTIONS.get(action, 60))
        return jsonify({"success": False, "timedOut": True, "message":
                        "Google took longer than expected to answer, so this may still be finishing in the background. "
                        "Wait a minute and check before trying again."}), 504
    except Exception as exc:
        logger.exception("secure_mutation failed for %s", action)
        return jsonify({"success": False, "message": str(exc)}), 502


@flow_bp.route("/flow/read", methods=["GET", "POST"])
@require_session()
def secure_read():
    """A432 — a plain FlowAPI read, made as the signed-in person. The answer is passed through as it came.
    The page POSTs {action, params} (a long list of parameters would not fit in a URL); a GET with the
    parameters in the query string works the same."""
    if not FLOW_APPS_SCRIPT_URL or not INTERNAL_SHARED_SECRET:
        return jsonify({"success": False, "message":
                        "Reads are not configured on the server: FLOW_APPS_SCRIPT_URL / INTERNAL_SHARED_SECRET is not set."}), 503
    if request.method == "POST":
        body = request.get_json(silent=True) or {}
        action = str(body.get("action") or "").strip()
        given = body.get("params") if isinstance(body.get("params"), dict) else {}
    else:
        action = str(request.args.get("action") or "").strip()
        given = dict(request.args.items())
    if action not in READ_ACTIONS:
        return jsonify({"success": False, "message": f"'{action}' is not a read."}), 400
    session = g.session
    params = {k: v for k, v in given.items()
              if k not in ("action", "flowSecret", "actorRole", "actorName", "actorUsername", "sessionToken", "token", "sharedSecret")}
    params["action"] = action
    params["actorRole"] = str(session.get("role") or "").strip().lower()
    params["actorName"] = display_name_for(session.get("username", ""))
    params["actorUsername"] = session.get("username", "")
    params["flowSecret"] = INTERNAL_SHARED_SECRET
    last = "the backend did not answer"
    for attempt in range(READ_RETRIES + 1):
        try:
            resp = gs_call(FLOW_APPS_SCRIPT_URL, json=params, timeout=60)
            text = resp.text or ""
            if resp.status_code == 200 and text.lstrip()[:1] in ("{", "["):
                out = make_response(text)
                out.headers["Content-Type"] = "application/json; charset=utf-8"
                out.headers["Cache-Control"] = "no-store"   # the browser keeps its own short copy; nothing in between
                return out
            last = "the backend returned an error page" if text.lstrip().startswith("<") else f"HTTP {resp.status_code}"
        except requests.exceptions.Timeout:
            # the page gives up at 60 s too, so a second wait would only hold a thread for nobody
            logger.warning("secure_read: %s did not answer within 60 s", action)
            return jsonify({"success": False, "timedOut": True, "message":
                            f"Google took longer than a minute to answer {action}. Try again in a minute."}), 504
        except Exception as exc:   # transport failure: ask once more
            last = type(exc).__name__
        logger.warning("secure_read: %s attempt %s: %s", action, attempt + 1, last)
    return jsonify({"success": False, "message": f"Could not read {action}: {last}. Try again in a minute."}), 502


# ── Google Sheet CSV proxy (for the reconcile-2026-costs tool) ─────────────────
# Browsers can't fetch the docs.google.com CSV export cross-origin. This is NOT an
# open proxy: the URL is constructed server-side from two validated params only.
@flow_bp.route("/flow/sheet-csv", methods=["GET"])
@require_session()
def sheet_csv():
    import re as _re
    sheet_id = (request.args.get("id") or "").strip()
    gid = (request.args.get("gid") or "0").strip()
    if not _re.fullmatch(r"[A-Za-z0-9_-]{10,80}", sheet_id):
        return jsonify({"success": False, "message": "Invalid sheet id."}), 400
    if not _re.fullmatch(r"\d{1,12}", gid):
        return jsonify({"success": False, "message": "Invalid gid."}), 400
    url = f"https://docs.google.com/spreadsheets/d/{sheet_id}/export?format=csv&gid={gid}"
    try:
        resp = _http.get(url, timeout=(5, 30), allow_redirects=True)
        if resp.status_code != 200:
            return jsonify({"success": False, "message": f"Sheet fetch failed (HTTP {resp.status_code}). Is the sheet link-accessible?"}), 502
        out = make_response(resp.content)
        out.headers["Content-Type"] = "text/csv; charset=utf-8"
        return out
    except Exception as e:
        logger.exception("sheet-csv proxy failed")
        return jsonify({"success": False, "message": f"Sheet fetch failed: {e}"}), 502


def _pp_num(v):
    """Parse a currency/number string like '₱1,250.00' or '16' → float (0.0 on failure)."""
    if v is None:
        return 0.0
    s = re.sub(r"[^0-9.\-]", "", str(v))
    try:
        return float(s) if s not in ("", "-", ".") else 0.0
    except ValueError:
        return 0.0


# A206 — the old text-scraping parser lived here. It targeted a different, older layout: it hunted
# for 'Date:' / 'Subject:' / 'Ref No:' WITH colons and a table headed 'Item No. | Description |
# Model No.', none of which this document has. Measured against the embedded payload of four real
# quotations it scored 0/4 on customer, quotation no, date, subject and attention — and reported no
# warnings while returning the address line ('City 1550') as the customer name. Replaced by
# pdf_generators/quotation_parser.py, which reads the page geometry instead.

@flow_bp.route("/flow/import-quotation-pdf", methods=["POST"])
@require_session()
def import_quotation_pdf():
    """Read an uploaded quotation PDF → return editable draft data.

    Prefers the exact embedded /QuoData (system-generated PDFs); otherwise falls back
    to a best-effort pdfplumber parse. Read-only: never writes to the flow."""
    f = request.files.get("pdf")
    if not f:
        return jsonify({"success": False, "message": "No PDF uploaded."}), 400
    try:
        pdf_bytes = f.read()
    except Exception as e:
        return jsonify({"success": False, "message": f"Could not read upload: {e}"}), 400
    if not pdf_bytes:
        return jsonify({"success": False, "message": "Empty file."}), 400

    exact = _read_quo_data(pdf_bytes)
    if exact:
        exact.setdefault("doc", {})
        return jsonify({"success": True, "source": "exact", "warnings": [], **exact})

    # A206 — this PDF carries no embedded payload, so it is reconstructed from the page layout.
    # `confidence` maps field -> bool: a field the parser could not read comes back EMPTY and is
    # named in `warnings`, so the admin fills a blank box rather than trusting a wrong value.
    data, warnings, confidence = parse_quotation_pdf(pdf_bytes)
    if data is None:
        return jsonify({"success": False, "message": (warnings or ["Could not parse PDF."])[0]}), 422
    return jsonify({"success": True, "source": "parsed", "warnings": warnings,
                    "confidence": confidence, **data})


@flow_bp.app_errorhandler(413)   # A325 — app-wide, as the comment says: a blueprint errorhandler only covered /flow/*
def _upload_too_large(_e):
    """A186 — an oversized upload must answer in JSON, not Flask's HTML error page.

    The stamping UI reads `message` off the response; without this the rep sees a bare browser
    error and has no idea the file was simply too big.

    A214 — the wording is now route-aware. This handler is app-wide, and the PO-stamp copy ("attach
    the original unstamped") is nonsense under a travel preview where the rep has attached four
    receipts. The limit is on the WHOLE request, and base64 inflates by a third, so the advice that
    actually helps differs by what they were doing.
    """
    path = str(getattr(request, "path", "") or "")
    if "travel" in path:
        msg = ("Those receipts come to more than 16 MB in total. Remove one and attach it "
               "separately, or retake it at a lower resolution.")
    elif "quotation" in path:
        msg = ("That upload is larger than 16 MB. Attach fewer brochures, or a smaller copy.")
    else:
        msg = ("That file is larger than 16 MB. Attach the original unstamped, or "
               "ask the client for a smaller copy.")
    return jsonify({"success": False, "reason": "too-large", "message": msg}), 413


@flow_bp.route("/flow/stamp-po-received", methods=["POST"])
@require_session()
def stamp_po_received():
    """A186 — stamp an uploaded client PO 'RECEIVED <date>' on page 1.

    Read-only with respect to the flow: this returns the stamped copy and nothing else. The
    caller stores the client's original separately and unmodified.

    Answers JSON by default because the stamp carries warnings the rep must see BEFORE filing —
    "this page was a scan so the stamp is on an added strip", "this file was already stamped" —
    and a warning inside a PDF blob reaches nobody. `?inline=1` returns the plain PDF for preview.
    """
    from pdf_generators.po_stamp_pdf import build_stamped_po_bytes

    f = request.files.get("pdf")
    if not f:
        return jsonify({"success": False, "reason": "empty",
                        "message": "No PDF uploaded."}), 400
    try:
        pdf_bytes = f.read()
    except Exception as e:
        return jsonify({"success": False, "reason": "unreadable",
                        "message": f"Could not read upload: {e}"}), 400
    if not pdf_bytes:
        return jsonify({"success": False, "reason": "empty", "message": "Empty file."}), 400

    received_date = _s(request.form.get("receivedDate"))
    if not received_date:
        # Deliberately not defaulted. The whole point of the feature is that this date is the real
        # one someone chose, so inventing it here would quietly defeat it.
        return jsonify({"success": False, "reason": "bad-date",
                        "message": "Pick the date the PO was received before stamping."}), 400

    try:
        stamped, report = build_stamped_po_bytes(
            pdf_bytes, received_date,
            received_by=_s(request.form.get("receivedBy")),
            po_number=_s(request.form.get("poNumber")),
            so_number=_s(request.form.get("soNumber")))
    except Exception as e:                      # the builder swallows its own errors; belt and braces
        logger.exception("PO stamp failed")
        return jsonify({"success": False, "reason": "stamp-failed",
                        "message": f"Stamping error: {e}"}), 500

    if not stamped:
        msg = {
            "bad-date": "That received date could not be read. Pick it again.",
            "unreadable": "That file could not be read as a PDF. Attach the original unstamped.",
            "encrypted": "That PDF is password-protected. Ask the client for an unlocked copy, or "
                         "attach it unstamped.",
            "no-pages": "That PDF has no pages.",
            "empty": "Empty file.",
        }.get(report.get("reason"), "The PO could not be stamped. Attach the original unstamped.")
        code = 400 if report.get("reason") in ("bad-date", "empty") else 422
        return jsonify({"success": False, "reason": report.get("reason"),
                        "message": msg, "report": report}), code

    if _s(request.args.get("inline")) in ("1", "true", "yes"):
        stem = sanitize_filename(_s(request.form.get("soNumber")) or "Client_PO")
        return _pdf_response(stamped, f"{stem}_RECEIVED.pdf")

    return jsonify({"success": True, "report": report,
                    "pdf": base64.b64encode(stamped).decode("ascii")})


# ── A214: the travel-allowance pack ───────────────────────────────────────────
# ── A277 — the two lead-generation documents ─────────────────────────────────
# DELIBERATELY PURE, like the travel pack: the page posts the exact payload it drew from
# (getLeadgenCounts / a getLeadgen lead row), nothing is re-read here, so the document agrees with
# the screen by construction.
@flow_bp.route("/flow/leadgen-report-pdf", methods=["POST"])
@require_session()
def leadgen_report_pdf():
    try:
        data = request.get_json(force=True, silent=True) or {}
        pdf_bytes = build_leadgen_week_pdf_bytes(data)
    except Exception as e:
        logger.exception("Lead-gen weekly report PDF failed")
        return jsonify({"success": False, "message": f"PDF error: {e}"}), 500
    week = (data.get("week") or {}) if isinstance(data, dict) else {}
    stem = sanitize_filename(_s(week.get("start")) or "week")
    return _pdf_response(pdf_bytes, f"LeadGen_Week_{stem}.pdf")


# A403 — the Sales plan as Neil's Individual Sales Strategy Workbook. The two reads go to FlowAPI as the SIGNED-IN person
# (the session's role and name, never the browser's), so a rep gets their own plan and no cost, exactly as on the page.
SALES_PLAN_ROLES = {"sales", "director", "management"}


def _sales_plan_read(action, params, session):
    body = dict(params)
    body["action"] = action
    body["actorRole"] = str(session.get("role") or "").strip().lower()
    body["actorName"] = display_name_for(session.get("username", ""))
    body["actorUsername"] = session.get("username", "")
    body["flowSecret"] = INTERNAL_SHARED_SECRET
    resp = gs_call(FLOW_APPS_SCRIPT_URL, json=body, timeout=90)
    text = resp.text or ""
    if text.lstrip().startswith("<"):
        raise RuntimeError("the backend returned an error page; try again in a minute")
    return json.loads(text)


@flow_bp.route("/flow/sales-plan-xlsx", methods=["POST"])
@require_session()
def sales_plan_xlsx():
    session = g.session
    role = str(session.get("role") or "").strip().lower()
    if role not in SALES_PLAN_ROLES:
        return jsonify({"success": False, "message": "The sales plan is for sales, the director and management."}), 403
    if not FLOW_APPS_SCRIPT_URL or not INTERNAL_SHARED_SECRET:
        return jsonify({"success": False, "message": "The sales plan is not configured on the server."}), 503
    data = request.get_json(silent=True) or {}
    try:
        year = int(data.get("year") or datetime.now().year)
    except (TypeError, ValueError):
        year = datetime.now().year
    user = str(data.get("user") or "").strip()[:80]
    params = {"year": year}
    if user and role != "sales":
        params["user"] = user
    today = datetime.now().strftime("%Y-%m-%d")
    end = min(today, f"{year}-12-31")
    from datetime import timedelta
    start = max(f"{year}-01-01", (datetime.strptime(end, "%Y-%m-%d") - timedelta(days=91)).strftime("%Y-%m-%d"))   # getSalesActivity reads 92 days at most
    try:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=2) as pool:
            f_plan = pool.submit(_sales_plan_read, "getSalesPlan", params, session)
            f_act = pool.submit(_sales_plan_read, "getSalesActivity", dict(params, **{"from": start, "to": end}), session) if start <= end else None
            plan = f_plan.result()
            act = f_act.result() if f_act else {"success": True, "rows": [], "from": "", "to": ""}
    except requests.exceptions.Timeout:
        return jsonify({"success": False, "timedOut": True, "message": "Google took too long to answer. Try the download again in a minute."}), 504
    except Exception as exc:
        logger.exception("sales plan workbook: read failed")
        return jsonify({"success": False, "message": f"The plan could not be read: {exc}"}), 502
    if not (isinstance(plan, dict) and plan.get("success")):
        return jsonify({"success": False, "message": (plan or {}).get("message") or "The plan could not be read."}), 400
    if not (isinstance(act, dict) and act.get("success")):
        act = {"success": True, "rows": [], "from": start, "to": end}
    try:
        xlsx = build_sales_plan_xlsx(plan, act, prepared_by=display_name_for(session.get("username", "")), today=today)
    except Exception as exc:
        logger.exception("sales plan workbook: build failed")
        return jsonify({"success": False, "message": f"The workbook could not be built: {exc}"}), 500
    name = sanitize_filename(f"Sales plan {plan.get('year')} - {plan.get('user')}") + ".xlsx"
    resp = make_response(xlsx)
    resp.headers["Content-Type"] = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    import unicodedata
    from urllib.parse import quote
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii").replace('"', "'") or "Sales plan.xlsx"
    resp.headers["Content-Disposition"] = f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(name)}"
    return resp


@flow_bp.route("/flow/leadgen-lead-pdf", methods=["POST"])
@require_session()
def leadgen_lead_pdf():
    try:
        data = request.get_json(force=True, silent=True) or {}
        pdf_bytes = build_leadgen_lead_pdf_bytes(data)
    except Exception as e:
        logger.exception("Lead sheet PDF failed")
        return jsonify({"success": False, "message": f"PDF error: {e}"}), 500
    lead = (data.get("lead") or {}) if isinstance(data, dict) else {}
    stem = sanitize_filename(_s(lead.get("leadNo")) or "lead")
    return _pdf_response(pdf_bytes, f"Lead_{stem}.pdf")


@flow_bp.route("/flow/travel-allowance-pdf", methods=["POST"])
@require_session()
def travel_allowance_pdf():
    """Render a travel replenishment as its three-page pack (+ receipt annex).

    DELIBERATELY PURE: it reads no sheet, calls no Apps Script and needs no Trav No. That is the
    whole reason the rep's page can show a live preview of a claim that has not been saved yet —
    the same property that makes the Quote Configurator's preview work.

    Two callers, one generator: the rep previewing a draft, and an approver rendering a submitted
    claim with its receipts fetched from Drive. Identical output from identical input.
    """
    try:
        data = request.get_json(force=True, silent=True) or {}

        # Receipts arrive as [{seq, dataUrl}]. A PREVIEW sends the seq with no dataUrl, so the annex
        # still draws the slot and the caption and the page count stays honest, without shipping
        # megabytes on every keystroke.
        receipts = []
        for r in (data.get("receipts") or []):
            if not isinstance(r, dict):
                logger.warning("travel_allowance_pdf: skipping non-dict receipt")
                continue
            raw = _decode_data_url(r.get("dataUrl")) if r.get("dataUrl") else None
            receipts.append({"seq": r.get("seq"), "bytes": raw})

        pdf_bytes = build_travel_allowance_pdf_bytes(data, receipts=receipts)
    except Exception as e:
        # EVERYTHING defensive lives inside this try. A173: a non-dict item raised outside it once
        # and the caller got Flask's HTML 500 page instead of this envelope — and the live preview
        # reads `message` off the JSON, so it would have shown a bare "HTTP 500".
        logger.exception("Travel allowance PDF failed")
        return jsonify({"success": False, "message": f"PDF error: {e}"}), 500

    stem = sanitize_filename(_s(data.get("travNo")) or "Draft")
    return _pdf_response(pdf_bytes, f"Travel_Allowance_{stem}.pdf")
