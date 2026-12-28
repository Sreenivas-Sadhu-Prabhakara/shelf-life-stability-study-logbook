/* shelf-life-stability-study-logbook — THE data file.
 *
 * This is the ONLY file that defines what the study report shows and in what order, the only
 * file that names the instruments behind it, and the only file that lists result states.
 * Change the report here and every report in the tool changes; the UI code holds no second
 * copy of the layout.
 *
 * NOTHING about anybody's product is shipped here. No micro criterion, no pH threshold, no
 * water-activity limit, no pull-point schedule, no acceleration factor, no example study.
 * An expiry / use-by date derived from this tool goes on a label and somebody eats the product on
 * the strength of it. A seeded limit that is too loose, or a seeded Q10 that is too big,
 * produces a confident date for food that has already spoiled. Every acceptance limit here
 * is the operator's, loaded from their own standard or their lab's specification and stamped
 * with that source; where no source is recorded the limit is UNVERIFIED and the tool refuses
 * to issue a shelf life from it. There is no example study, because examples get copied.
 *
 * Loaded as a browser global (window.StabilityData) and as a CommonJS module for node --test.
 */
(function (root) {
  "use strict";

  var DATA_VERSION = "stability-data-v1";

  /* ---- the instruments ---------------------------------------------------------------
     The catalog entry for this tool names two real requirements. This file names them and
     nothing else about them but the date-wording clauses (see DATE_TERM below): no schedule, no prescribed
     study duration, no prescribed pull-point interval, no prescribed limit, no fee, no
     deadline and no penalty. Those are fields the operator fills in from the current text
     of the instrument they are actually filing under. */
  var INSTRUMENTS = [
    {
      id: "fssai-label",
      name: "Food Safety and Standards (Labelling and Display) Regulations, 2020",
      madeUnder: "Food Safety and Standards Act, 2006",
      what: "Requires the date of manufacture or packing AND an “Expiry” or “Use by” date, " +
        "together, on packaged food (regulation 5(10)); “Best before” may only be added as " +
        "optional extra information. " +
        "The regulations require the declaration; they do not tell you what the date is. " +
        "The basis for the number is the manufacturer's own, and that basis is what this " +
        "logbook records.",
      market: "India"
    },
    {
      id: "fda-ph-stability",
      name: "FDA Philippines — product registration: stability / shelf-life substantiation",
      madeUnder: "Food and Drug Administration Act of 2009 (Republic Act No. 9711)",
      what: "A registration dossier for a processed food product is expected to carry data " +
        "substantiating the shelf life claimed on the label. The label date is an expiry, " +
        "use-by or consume-before date (AO 2014-0030, VI.A.8); “best before” is not one of " +
        "the terms the order names. This logbook produces that " +
        "study record; it does not assert what the Agency currently requires.",
      market: "Philippines"
    }
  ];

  /* Operator-editable reference fields, blank on purpose — "check current rules". Shown in
     the UI, printed on the report, and never filled in by this tool. */
  var INSTRUMENT_FIELDS = [
    { id: "ref", label: "Regulation / circular reference, as printed on the text you are working from", hint: "e.g. the regulation or circular number on the copy in front of you" },
    { id: "dated", label: "Date / version of that text", hint: "as printed on it" },
    { id: "authority", label: "Licensing or registering authority you file with", hint: "office name" }
  ];

  /* ---- what the derived date is called — sourced, checked 22 December 2026 ----------
     India: Labelling and Display Regulations 2020, reg. 5(10)(a) — "Expiry" or "Use by" is
     mandatory, with the date of manufacture or packing; "Best before" is optional extra
     wording only. Compendium of 4 December 2026:
     https://www.fssai.gov.in/docs/food-law/regulations/Comp_Labelling_Display_Version_IX_04_12_2026.pdf
     Philippines: AO 2014-0030, VI.A.8 — expiry / use-by / consume-before date; "best before" is
     not among the terms named: https://www.fda.gov.ph/administrative-order-no-2014-0030/
     Neither rule changed in 2026, so no switch date applies. */
  var DATE_TERM = "Expiry / use-by date";
  var DATE_TERM_NOTE = "Print it as an “Expiry” or “Use by” date. In India it goes with the date of " +
    "manufacture or packing, and “Best before” may only be added as optional extra wording " +
    "(Labelling and Display Regulations 2020, reg. 5(10)(a)); in the Philippines use expiry, use-by " +
    "or consume-before — “best before” is not one of the terms AO 2014-0030 (VI.A.8) names. " +
    "The date is shown here as year-month-day; write it on the label in the format the rule sets " +
    "(India: DD/MM/YY, or month and year for a shelf life over 3 months; Philippines: day, month in " +
    "words, year).";

  var LAYOUT_CAVEAT =
    "The study report below is THIS TOOL'S OWN working layout. It is not a reproduction of " +
    "any prescribed form, dossier annexe or laboratory report format, and no prescribed " +
    "section, heading, order or wording of a report is asserted anywhere in this tool. Check it against " +
    "the form your authority or your customer actually asks for, as it reads today, before " +
    "you file or submit it.";

  /* ---- the study report layout — the single source of truth -------------------------
     Rendered in this order. A section marked `required` is printed even when it has nothing
     in it, with its empty state spelled out, so a missing part of the basis is visible on
     the report instead of silently vanishing. The report IS the basis: an auditor's question
     is "what is this date resting on", so every pull point, every limit and every source
     that the derivation touched is printed, not summarised. */
  var REPORT_LAYOUT = {
    id: "study-report-v1",
    title: "Stability study report (this tool's own working layout)",
    sections: [
      { id: "head", label: "Product, batch and pack", required: true, empty: "PRODUCT NOT IDENTIFIED" },
      { id: "design", label: "Study design — type, storage condition, start date, pull points", required: true, empty: "NO PULL POINTS SCHEDULED" },
      { id: "limits", label: "Acceptance limits and the source each one came from", required: true, empty: "NO LIMITS LOADED — nothing can be judged against anything" },
      { id: "results", label: "Results at every scheduled pull point", required: true, empty: "NO RESULTS RECORDED" },
      { id: "derivation", label: "Derived shelf life and the pull point it rests on", required: true, empty: "NOT DERIVED" },
      { id: "extrapolation", label: "Accelerated extrapolation — model, factor and source", required: false },
      { id: "log", label: "Entry log — recording time, asserted test date, corrections", required: true, empty: "LOG EMPTY" },
      { id: "instrument", label: "Instruments named and the operator's references", required: true, empty: "NO REFERENCE RECORDED" }
    ]
  };

  /* ---- parameter kinds ---------------------------------------------------------------
     How a limit is shaped. NOT what the limit is: no value is seeded for any kind. */
  var PARAM_KINDS = [
    { id: "max", label: "Maximum (result must not exceed the limit)", needs: ["hi"] },
    { id: "min", label: "Minimum (result must not fall below the limit)", needs: ["lo"] },
    { id: "range", label: "Range (result must stay between two values)", needs: ["lo", "hi"] },
    { id: "observation", label: "Observation / organoleptic (you judge it against your written criterion)", needs: [] }
  ];

  /* ---- result states ------------------------------------------------------------------
     Distinct on purpose. A missing result is NOT a pass, and an unjudgeable result is NOT a
     pass: `blocks` is what stops a shelf life being issued. `clear` is the only state that
     counts as evidence of survival to that pull point. */
  var STATES = {
    pass:          { label: "Tested — pass",        chip: "ok",   clear: true,  blocks: false, note: "Result recorded and within the loaded limit." },
    fail:          { label: "Tested — FAIL",        chip: "bad",  clear: false, blocks: false, note: "Result recorded and outside the loaded limit. This pull point ends the supportable life." },
    indeterminate: { label: "Tested — cannot judge", chip: "bad", clear: false, blocks: true,  note: "A result was recorded but it cannot be judged against this limit — e.g. “<100” against a limit of 10. Not a pass." },
    unjudged:      { label: "No limit loaded",      chip: "bad",  clear: false, blocks: true,  note: "A result was recorded but no sourced acceptance limit exists for this parameter, so nothing judged it." },
    conflict:      { label: "Conflicting results",  chip: "bad",  clear: false, blocks: true,  note: "Two results stand for this pull point and neither supersedes the other. The tool will not pick one for you." },
    overdue:       { label: "OVERDUE — not tested", chip: "bad",  clear: false, blocks: true,  note: "The scheduled date has passed and no result has been recorded. An incomplete study, not a pass." },
    pending:       { label: "Not yet due",          chip: "warn", clear: false, blocks: true,  note: "Scheduled, not due yet, no result. The study is still running." }
  };

  /* Rounding: a shelf life in days is always rounded DOWN to a whole day. Rounding an
     expiry / use-by date up extends it past what the study tested. */
  var ROUNDING = "down to a whole day (a shelf life is never rounded up)";

  var api = {
    DATA_VERSION: DATA_VERSION,
    INSTRUMENTS: INSTRUMENTS,
    INSTRUMENT_FIELDS: INSTRUMENT_FIELDS,
    LAYOUT_CAVEAT: LAYOUT_CAVEAT,
    DATE_TERM: DATE_TERM,
    DATE_TERM_NOTE: DATE_TERM_NOTE,
    REPORT_LAYOUT: REPORT_LAYOUT,
    PARAM_KINDS: PARAM_KINDS,
    STATES: STATES,
    ROUNDING: ROUNDING
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StabilityData = api;
})(typeof self !== "undefined" ? self : this);
