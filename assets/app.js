/* shelf-life-stability-study-logbook — the UI layer. All arithmetic lives in stability.js and
 * the report layout in data.js; this file only moves values between the DOM and those two.
 * Everything is kept in this browser's local storage. No network call is made from anywhere.
 */
(function () {
  "use strict";

  var S = window.Stability, D = window.StabilityData;
  var KEY = "omsme-shelf-life-v1";
  var MAX_PULLS = 60;   /* shortcut: pull points per study capped so a typo cannot hang the browser; raise if a real protocol needs more */
  var MAX_PARAMS = 40;

  /* ---- clock: the only place a time is read ----------------------------------------- */

  function p2(n) { return String(n).padStart(2, "0"); }
  /* Local-time ISO stamp with offset, so the first ten characters are the local date. */
  function stamp() {
    var d = new Date(), off = -d.getTimezoneOffset(), a = Math.abs(off);
    return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + "T" +
      p2(d.getHours()) + ":" + p2(d.getMinutes()) + ":" + p2(d.getSeconds()) +
      (off >= 0 ? "+" : "-") + p2(Math.floor(a / 60)) + ":" + p2(a % 60);
  }
  function todayIso() { return stamp().slice(0, 10); }
  function todayDay() { var r = S.parseDate(todayIso()); return r.ok ? r.day : null; }

  /* ---- state ------------------------------------------------------------------------ */

  function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function blankStudy() {
    return {
      id: uid("s"), product: "", batch: "", pack: "", type: "realtime", condition: "", start: "",
      sources: [], params: [], pulls: [], entries: [], nextSeq: 1,
      accel: { model: "", factor: "", sourceId: "" },
      instrument: { ids: [], ref: "", dated: "", authority: "" }
    };
  }

  function normalise(g) {
    g.studies.forEach(function (s) {
      ["sources", "params", "pulls", "entries"].forEach(function (k) { if (!Array.isArray(s[k])) s[k] = []; });
      s.accel = s.accel || { model: "", factor: "", sourceId: "" };
      s.instrument = s.instrument || { ids: [], ref: "", dated: "", authority: "" };
      if (!Array.isArray(s.instrument.ids)) s.instrument.ids = [];
      if (typeof s.nextSeq !== "number") s.nextSeq = s.entries.length + 1;
      if (s.type !== "accelerated") s.type = "realtime";
    });
    if (!g.studies.some(function (s) { return s.id === g.current; })) g.current = g.studies[0].id;
    return g;
  }

  var ST = (function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var g = JSON.parse(raw);
        if (g && g.v === 1 && Array.isArray(g.studies) && g.studies.length) return normalise(g);
      }
    } catch (e) { /* unreadable storage: start clean rather than half-loaded */ }
    var s = blankStudy();
    return { v: 1, studies: [s], current: s.id };
  })();

  var saveFailed = false;
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(ST)); saveFailed = false; }
    catch (e) { saveFailed = true; }
  }
  function cur() {
    var found = null;
    ST.studies.forEach(function (s) { if (s.id === ST.current) found = s; });
    return found || ST.studies[0];
  }

  /* ---- DOM helpers ------------------------------------------------------------------- */

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function $(sel) { return document.querySelector(sel); }
  function clear(n) { while (n && n.firstChild) n.removeChild(n.firstChild); }
  /* Every option element gets an explicit value, placeholder included: an option without one
     submits its own label text, so a label like "— pick a parameter —" becomes the value. */
  function option(value, label) { var o = el("option", null, label); o.value = value; return o; }
  function chip(kind, text) { return el("span", "chip " + kind, text); }
  function cell(child) { var td = el("td"); td.appendChild(child); return td; }
  function tcell(text, cls) { var td = el("td", cls); td.textContent = text == null ? "" : String(text); return td; }

  function bindInput(node, obj, key, after) {
    node.value = obj[key] == null ? "" : obj[key];
    node.addEventListener("input", function () { obj[key] = node.value; save(); (after || refresh)(); });
    return node;
  }
  function textInput(obj, key, attrs) {
    var i = el("input");
    i.type = (attrs && attrs.type) || "text";
    Object.keys(attrs || {}).forEach(function (k) { if (k !== "type" && k !== "after") i.setAttribute(k, attrs[k]); });
    return bindInput(i, obj, key, attrs && attrs.after);
  }
  function pickInput(obj, key, opts, after) {
    var sel = el("select");
    opts.forEach(function (o) { sel.appendChild(option(o[0], o[1])); });
    sel.value = obj[key] == null ? "" : obj[key];
    sel.addEventListener("change", function () { obj[key] = sel.value; save(); (after || renderAll)(); });
    return sel;
  }
  var autoId = 0;
  function field(labelText, control, hint) {
    var f = el("div", "field");
    if (!control.id) control.id = "f" + (++autoId);   /* label/control pairing for screen readers */
    var l = el("label", null, labelText);
    l.setAttribute("for", control.id);
    if (hint) { var h = el("span", "hint", " " + hint); l.appendChild(h); }
    f.appendChild(l); f.appendChild(control);
    return f;
  }
  function headRow(table, labels) {
    var thead = el("thead"), tr = el("tr");
    labels.forEach(function (t) { tr.appendChild(el("th", null, t)); });
    thead.appendChild(tr); table.appendChild(thead);
    var tb = el("tbody"); table.appendChild(tb); return tb;
  }
  function emptyRow(tb, cols, text) {
    var tr = el("tr"), td = el("td", "empty", text);
    td.colSpan = cols; tr.appendChild(td); tb.appendChild(tr);
  }
  /* A row that the log references is not removable: deleting it would orphan evidence. */
  function removeBtn(arr, item, usedWhy) {
    var b = el("button", "del", "✕");
    b.type = "button";
    if (usedWhy) {
      b.disabled = true;
      b.title = usedWhy;
      return b;
    }
    b.title = "Remove";
    b.addEventListener("click", function () {
      var i = arr.indexOf(item);
      if (i >= 0) { arr.splice(i, 1); save(); renderAll(); }
    });
    return b;
  }
  function usedInLog(study, key, id) {
    return study.entries.some(function (e) { return e[key] === id; });
  }

  /* ---- 1. study ---------------------------------------------------------------------- */

  function renderStudyPick() {
    var sel = $("#study-pick");
    clear(sel);
    ST.studies.forEach(function (s) {
      sel.appendChild(option(s.id, (s.product || "(unnamed product)") + (s.batch ? " · " + s.batch : "")));
    });
    sel.value = cur().id;
    var drop = $("#study-drop");
    var st = cur();
    drop.disabled = st.entries.length > 0 || ST.studies.length < 2;
    drop.title = st.entries.length > 0
      ? "This study has " + st.entries.length + " log entries. The log is the evidence — it is not deleted from here."
      : (ST.studies.length < 2 ? "The last study is not removed." : "Remove this empty study");
  }

  function renderStudyFields() {
    var host = $("#study-fields");
    clear(host);
    var s = cur();
    var r1 = el("div", "row3");
    r1.appendChild(field("Product", textInput(s, "product", { placeholder: "as it appears on the label" })));
    r1.appendChild(field("Batch / lot code", textInput(s, "batch", { placeholder: "the batch on study" })));
    r1.appendChild(field("Pack", textInput(s, "pack", { placeholder: "material, size, closure" })));
    host.appendChild(r1);

    var r2 = el("div", "row3");
    r2.appendChild(field("Study type", pickInput(s, "type", [
      ["realtime", "Real-time (held at the storage condition on the label)"],
      ["accelerated", "Accelerated (held hotter / wetter than the label condition)"]
    ])));
    r2.appendChild(field("Storage condition held at", textInput(s, "condition", { placeholder: "e.g. 30 °C / 65 % RH, dark" }), "yours, as actually held"));
    r2.appendChild(field("Start date (day 0)", textInput(s, "start", { type: "date", max: todayIso() }), "manufacture date of the study batch"));
    host.appendChild(r2);

    if (s.type === "accelerated") {
      var box = el("div", "plan-block");
      box.appendChild(el("h3", null, "Accelerated extrapolation — yours to supply"));
      box.appendChild(el("p", "why", "To read a real-time shelf life off this study the tool needs the kinetic model and the acceleration factor you are relying on, and the document they come from. Without all three it reports the observed result at each pull point and extrapolates nothing."));
      var r3 = el("div", "row3");
      r3.appendChild(field("Kinetic model", textInput(s.accel, "model", { placeholder: "e.g. first-order, Q10 = 3 between 30 °C and 40 °C" })));
      r3.appendChild(field("Acceleration factor", textInput(s.accel, "factor", { placeholder: "e.g. 3", inputmode: "decimal" }), "× observed days"));
      r3.appendChild(field("Source of the model and factor", sourcePick(s.accel, "sourceId")));
      box.appendChild(r3);
      host.appendChild(box);
    }
  }

  function sourcePick(obj, key) {
    var s = cur();
    var opts = [["", "— no source recorded —"]];
    s.sources.forEach(function (src) { opts.push([src.id, src.name || "(unnamed source)"]); });
    return pickInput(obj, key, opts, refresh);
  }

  function renderInstruments() {
    $("#inst-caveat").textContent = D.LAYOUT_CAVEAT;
    var host = $("#instruments");
    clear(host);
    var s = cur();
    D.INSTRUMENTS.forEach(function (ins) {
      var row = el("label", "checkline");
      var cb = el("input");
      cb.type = "checkbox";
      cb.checked = s.instrument.ids.indexOf(ins.id) >= 0;
      cb.addEventListener("change", function () {
        var i = s.instrument.ids.indexOf(ins.id);
        if (cb.checked && i < 0) s.instrument.ids.push(ins.id);
        if (!cb.checked && i >= 0) s.instrument.ids.splice(i, 1);
        save(); refresh();
      });
      row.appendChild(cb);
      var txt = el("span");
      txt.appendChild(el("b", null, ins.name));
      txt.appendChild(el("span", "hint", " · " + ins.market + " · made under " + ins.madeUnder));
      txt.appendChild(el("p", "why", ins.what));
      row.appendChild(txt);
      host.appendChild(row);
    });
    var r = el("div", "row3");
    D.INSTRUMENT_FIELDS.forEach(function (f) {
      r.appendChild(field(f.label, textInput(s.instrument, f.id, { placeholder: f.hint }), ""));
    });
    host.appendChild(r);
    host.appendChild(el("p", "src", "These three are blank on purpose — fill them in from the copy of the text you are working from. This tool states no regulation number, clause, interval, limit, fee, deadline or penalty of its own. Check current rules."));
  }

  /* ---- 2. sources --------------------------------------------------------------------- */

  function renderSources() {
    var table = $("#src-table");
    clear(table);
    var tb = headRow(table, ["Document", "Clause / table / page", "Dated or version", "Held by", ""]);
    var s = cur();
    if (!s.sources.length) {
      emptyRow(tb, 5, "No sources yet. Add the specification or lab report your limits come from — until then no limit can judge anything.");
      return;
    }
    s.sources.forEach(function (src) {
      var tr = el("tr");
      tr.appendChild(cell(textInput(src, "name", { placeholder: "e.g. finished-product specification FPS-07", "aria-label": "Document" })));
      tr.appendChild(cell(textInput(src, "clause", { placeholder: "e.g. Table 2", "aria-label": "Clause" })));
      tr.appendChild(cell(textInput(src, "dated", { placeholder: "e.g. 2026-04-01 / rev 3", "aria-label": "Dated" })));
      tr.appendChild(cell(textInput(src, "holder", { placeholder: "e.g. QA / the lab", "aria-label": "Held by" })));
      tr.appendChild(cell(removeBtn(s.sources, src, null)));
      tb.appendChild(tr);
    });
  }

  /* ---- 3. parameters and their limits -------------------------------------------------- */

  function renderParams() {
    var table = $("#param-table");
    clear(table);
    var tb = headRow(table, ["Parameter", "Limit shape", "Unit", "Limit / criterion from your source", "Source", "Status", ""]);
    var s = cur();
    if (!s.params.length) {
      emptyRow(tb, 7, "No parameters yet. Add the ones your specification actually sets a limit for — micro, pH, water activity, moisture, organoleptic.");
      return;
    }
    s.params.forEach(function (p) {
      var tr = el("tr");
      tr.appendChild(cell(textInput(p, "name", { placeholder: "e.g. yeast and mould count", "aria-label": "Parameter name" })));
      tr.appendChild(cell(pickInput(p, "kind", D.PARAM_KINDS.map(function (k) { return [k.id, k.label]; }))));
      tr.appendChild(cell(textInput(p, "unit", { placeholder: "cfu/g, pH, aw, %", "aria-label": "Unit" })));

      var lim = el("td");
      if (p.kind === "observation") {
        lim.appendChild(textInput(p, "criterion", { placeholder: "your written criterion for “conforms”", "aria-label": "Criterion" }));
      } else {
        var box = el("div", "limpair");
        if (p.kind === "min" || p.kind === "range") box.appendChild(textInput(p, "lo", { placeholder: "min", inputmode: "decimal", "class": "num", "aria-label": "Lower limit" }));
        if (p.kind === "max" || p.kind === "range") box.appendChild(textInput(p, "hi", { placeholder: "max", inputmode: "decimal", "class": "num", "aria-label": "Upper limit" }));
        lim.appendChild(box);
      }
      tr.appendChild(lim);
      tr.appendChild(cell(sourcePick(p, "sourceId")));

      var st = el("td", "state");
      st.setAttribute("data-param-state", p.id);
      tr.appendChild(st);
      tr.appendChild(cell(removeBtn(s.params, p, usedInLog(s, "paramId", p.id)
        ? "Results have been logged against this parameter. Removing it would orphan evidence." : null)));
      tb.appendChild(tr);
    });
  }

  function refreshParamStates(a) {
    a.limits.forEach(function (L) {
      var td = document.querySelector("[data-param-state=\"" + L.paramId + "\"]");
      if (!td) return;
      clear(td);
      if (L.usable) {
        td.appendChild(chip("ok", (L.kind === "observation" ? "criterion set" : L.text)));
        td.appendChild(el("div", "why", "source: " + L.source.name + (L.source.clause ? " · " + L.source.clause : "") + (L.source.dated ? " · " + L.source.dated : "")));
      } else {
        td.appendChild(chip("bad", "UNVERIFIED"));
        td.appendChild(el("div", "why", L.errors.join("; ")));
      }
    });
  }

  /* ---- 4. pull points ------------------------------------------------------------------ */

  function renderPulls() {
    var table = $("#pull-table");
    clear(table);
    var tb = headRow(table, ["Day from day 0", "Scheduled date", "State", ""]);
    var s = cur();
    if (!s.pulls.length) {
      emptyRow(tb, 4, "No pull points yet. Add the days your protocol pulls a sample on — day 0, and every interval after it.");
      return;
    }
    s.pulls.forEach(function (p) {
      var tr = el("tr");
      tr.appendChild(cell(textInput(p, "day", { inputmode: "numeric", "class": "num", placeholder: "e.g. 30", "aria-label": "Day from day 0" })));
      var due = el("td", "state"); due.setAttribute("data-pull-due", p.id); tr.appendChild(due);
      var st = el("td", "state"); st.setAttribute("data-pull-state", p.id); tr.appendChild(st);
      tr.appendChild(cell(removeBtn(s.pulls, p, usedInLog(s, "pullId", p.id)
        ? "Results have been logged at this pull point. Removing it would orphan evidence." : null)));
      tb.appendChild(tr);
    });
  }

  function refreshPullStates(a) {
    a.grid.forEach(function (row) {
      var due = document.querySelector("[data-pull-due=\"" + row.pull.id + "\"]");
      if (due) { clear(due); due.textContent = row.pull.error ? "—" : (row.pull.dueIso || "set the start date"); }
      var td = document.querySelector("[data-pull-state=\"" + row.pull.id + "\"]");
      if (!td) return;
      clear(td);
      if (row.pull.error) { td.appendChild(chip("bad", row.pull.error)); return; }
      var counts = {};
      row.cells.forEach(function (c) { counts[c.state] = (counts[c.state] || 0) + 1; });
      Object.keys(counts).forEach(function (st) {
        td.appendChild(chip(D.STATES[st].chip, counts[st] + " × " + D.STATES[st].label));
      });
      if (!row.cells.length) td.appendChild(chip("bad", "no parameters set up"));
    });
  }

  /* ---- 5. record a result (append-only) ------------------------------------------------ */

  var draft = { pullId: "", paramId: "", testedOn: "", value: "", obs: "", labRef: "", analyst: "", note: "", reason: "" };
  var lastAppended = "";

  function liveEntryFor(s, pullId, paramId) {
    if (!pullId || !paramId) return null;
    var rp = S.replay(s.entries);
    var live = rp.live[pullId + "\u0000" + paramId] || [];
    return live.length ? live[live.length - 1] : null;
  }

  function renderRecord() {
    var host = $("#record-form");
    clear(host);
    var s = cur();
    var a = lastAssess;

    if (!s.pulls.length || !s.params.length) {
      host.appendChild(el("p", "empty", "Set up at least one pull point and one parameter first — a result has to belong to a scheduled cell."));
      return;
    }

    var r1 = el("div", "row3");
    var pullOpts = [["", "— pick a pull point —"]];
    a.design.pulls.forEach(function (pr) {
      pullOpts.push([pr.id, "Day " + (pr.raw || "?") + (pr.dueIso ? " · due " + pr.dueIso : "")]);
    });
    r1.appendChild(field("Pull point", pickInput(draft, "pullId", pullOpts, renderRecord)));

    var paramOpts = [["", "— pick a parameter —"]];
    s.params.forEach(function (p) { paramOpts.push([p.id, p.name || "(unnamed parameter)"]); });
    r1.appendChild(field("Parameter", pickInput(draft, "paramId", paramOpts, renderRecord)));
    r1.appendChild(field("Date tested", textInput(draft, "testedOn", { type: "date", max: todayIso(), after: function () { refreshRecordErrors(); } }), "what you assert"));
    host.appendChild(r1);

    var param = null;
    s.params.forEach(function (p) { if (p.id === draft.paramId) param = p; });
    var limit = null;
    a.limits.forEach(function (L) { if (L.paramId === draft.paramId) limit = L; });

    var r2 = el("div", "row3");
    if (param && param.kind === "observation") {
      r2.appendChild(field("Judgement against your criterion", pickInput(draft, "obs", [
        ["", "— not judged —"],
        ["conforms", "Conforms to the written criterion"],
        ["deviates", "Deviates from it"]
      ], refreshRecordErrors), limit && limit.usable ? "“" + limit.text + "”" : "no criterion loaded"));
    } else {
      r2.appendChild(field("Result", textInput(draft, "value", {
        placeholder: param ? "e.g. 40, <10, 1.5x10^4" : "pick a parameter first",
        inputmode: "decimal", after: refreshRecordErrors
      }), param && param.unit ? param.unit : ""));
    }
    r2.appendChild(field("Lab report reference", textInput(draft, "labRef", { placeholder: "report no.", after: refreshRecordErrors })));
    r2.appendChild(field("Tested by / analyst", textInput(draft, "analyst", { placeholder: "name or initials", after: refreshRecordErrors })));
    host.appendChild(r2);
    host.appendChild(field("Note (optional)", textInput(draft, "note", { placeholder: "anything the report should carry", after: refreshRecordErrors })));

    var existing = liveEntryFor(s, draft.pullId, draft.paramId);
    if (existing) {
      var corr = el("div", "plan-block blocked");
      corr.appendChild(el("h3", null, "A result already stands for this cell"));
      corr.appendChild(el("p", "why", "Entry #" + existing.seq + " recorded " + existing.recordedAt +
        " reads “" + (existing.obs || existing.value || "—") + "”. It cannot be edited or deleted. " +
        "What you append now will be a correction that supersedes it; both stay on the report."));
      corr.appendChild(field("Reason for the correction", textInput(draft, "reason", { placeholder: "e.g. transcription error — lab report LAB-118 reads 50 cfu/g", after: refreshRecordErrors })));
      host.appendChild(corr);
    }

    var errs = el("div", "errs");
    errs.id = "record-errors";
    host.appendChild(errs);

    var row = el("div", "btnrow");
    var b = el("button", "btn primary", "Append to log");
    b.type = "button";
    b.addEventListener("click", append);
    row.appendChild(b);
    if (lastAppended) row.appendChild(el("span", "ok-note", lastAppended));
    host.appendChild(row);
    host.appendChild(el("p", "src", "The recording time is taken from this device's clock when you press the button and is never editable. It is printed beside the date you assert above, and a result recorded after its scheduled date is marked late on the report."));
    refreshRecordErrors();
  }

  function draftEntry(s) {
    var existing = liveEntryFor(s, draft.pullId, draft.paramId);
    return {
      pullId: draft.pullId, paramId: draft.paramId, testedOn: draft.testedOn,
      value: draft.value, obs: draft.obs, labRef: draft.labRef, analyst: draft.analyst,
      note: draft.note, supersedes: existing ? existing.id : null, reason: draft.reason
    };
  }

  function refreshRecordErrors() {
    var host = $("#record-errors");
    if (!host) return;
    clear(host);
    var s = cur();
    if (!draft.pullId || !draft.paramId) return;
    var errs = S.validateEntry(s, draftEntry(s), stamp());
    errs.forEach(function (e) { host.appendChild(el("p", "err", e)); });
  }

  function append() {
    var s = cur(), at = stamp();
    var d = draftEntry(s);
    var errs = S.validateEntry(s, d, at);
    if (errs.length) { lastAppended = ""; refreshRecordErrors(); return; }
    var e = {
      id: uid("e"), seq: s.nextSeq++, kind: "result", recordedAt: at,
      pullId: d.pullId, paramId: d.paramId, testedOn: d.testedOn,
      value: d.value, obs: d.obs, labRef: d.labRef, analyst: d.analyst,
      note: d.note, supersedes: d.supersedes, reason: d.reason
    };
    s.entries.push(e);
    lastAppended = "Appended as entry #" + e.seq + (e.supersedes ? " (correction)" : "") + " at " + at + ".";
    draft.value = ""; draft.obs = ""; draft.note = ""; draft.reason = "";
    save();
    renderAll();
  }

  /* ---- 6. the results grid ------------------------------------------------------------- */

  function buildGrid(a) {
    var s = cur();
    if (!a.grid.length || !a.limits.length) {
      return el("p", "empty", "Nothing to show yet — set up the pull points and the parameters first.");
    }
    var wrap = el("div", "tablewrap");
    wrap.tabIndex = 0;   // a scrolling box must be reachable by keyboard
    var table = el("table", "grid matrix");
    var thead = el("thead"), hr = el("tr");
    hr.appendChild(el("th", null, "Pull point"));
    a.limits.forEach(function (L) {
      var th = el("th", null, L.name || "(unnamed)");
      th.appendChild(el("div", "why", L.usable ? L.text : "UNVERIFIED — no usable sourced limit"));
      hr.appendChild(th);
    });
    thead.appendChild(hr); table.appendChild(thead);
    var tb = el("tbody");
    a.grid.forEach(function (row) {
      var tr = el("tr");
      var moot = a.firstFailure && row.pull.day !== null && row.pull.day > a.firstFailure.day;
      if (moot) tr.className = "moot";
      var head = el("td", "pullhead");
      head.appendChild(el("b", null, "Day " + (row.pull.raw || "?")));
      head.appendChild(el("div", "why", row.pull.error ? row.pull.error : (row.pull.dueIso || "start date not set")));
      if (moot) head.appendChild(el("div", "why", "after the failure — not part of the basis"));
      tr.appendChild(head);
      a.limits.forEach(function (L) {
        var c = null;
        row.cells.forEach(function (x) { if (x.paramId === L.paramId) c = x; });
        var td = el("td", "cellstate");
        if (!c) { td.textContent = "—"; tr.appendChild(td); return; }
        td.appendChild(chip(D.STATES[c.state].chip, D.STATES[c.state].label));
        if (c.entry) {
          td.appendChild(el("div", "val", c.entry.obs || c.entry.value || "—"));
          if (c.late && c.late.late) td.appendChild(chip("warn", "logged " + c.late.days + " day(s) late"));
        }
        td.appendChild(el("div", "why", c.why));
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    wrap.appendChild(table);
    if (s.params.length) {
      wrap.appendChild(el("p", "src", "Every parameter is treated as due at every pull point. A cell that is blank is outstanding, not passed."));
    }
    return wrap;
  }

  /* ---- 7. the derivation --------------------------------------------------------------- */

  function buildDerived(a) {
    var host = el("div");
    var s = cur();

    if (a.shelfLife) {
      var ok = el("div", "result-primary");
      ok.appendChild(el("div", "k", "Supportable shelf life at " + (s.condition || "the recorded condition")));
      ok.appendChild(el("div", "v", a.shelfLife.days + (a.shelfLife.days === 1 ? " day" : " days")));
      var sub = el("div", "sub");
      if (a.shelfLife.days === 0) {
        sub.textContent = "The product failed at the first pull point. This study supports no shelf life at all.";
      } else if (a.shelfLife.kind === "extrapolated") {
        sub.textContent = "Extrapolated from " + a.shelfLife.observedDays + " observed days at " + s.condition +
          ", acceleration factor × " + a.extrapolation.factorText + ", rounded " + a.shelfLife.rounding + ". " +
          (a.shelfLife.batchDateIso ? D.DATE_TERM + " for batch " + (s.batch || "—") + ": " + a.shelfLife.batchDateIso + "." : "");
      } else {
        sub.textContent = "Observed. " + (a.shelfLife.batchDateIso ? D.DATE_TERM + " for batch " + (s.batch || "—") + ": " + a.shelfLife.batchDateIso + "." : "");
      }
      ok.appendChild(sub);
      if (a.shelfLife.batchDateIso) ok.appendChild(el("div", "sub", D.DATE_TERM_NOTE));
      host.appendChild(ok);
    } else {
      var no = el("div", "result-primary blocked");
      no.appendChild(el("div", "k", "Supportable shelf life"));
      no.appendChild(el("div", "v", "not derived"));
      no.appendChild(el("div", "sub", a.outstanding.length
        ? a.outstanding.length + " scheduled result(s) outstanding. No date is issued from an incomplete study."
        : "The study does not yet support a date. Every reason is listed below."));
      host.appendChild(no);
      var ul = el("ul", "blocks");
      a.blocks.forEach(function (b) { ul.appendChild(el("li", null, b)); });
      host.appendChild(ul);
      if (a.outstanding.length) {
        var det = el("details", "assumptions");
        det.appendChild(el("summary", null, "What is outstanding (" + a.outstanding.length + ")"));
        var list = el("ul");
        a.outstanding.forEach(function (o) {
          list.appendChild(el("li", null, "Day " + o.day + (o.dueIso ? " (" + o.dueIso + ")" : "") + " · " + o.param + " — " + D.STATES[o.state].label + ": " + o.why));
        });
        det.appendChild(list);
        host.appendChild(det);
      }
    }

    /* The basis, printed whether or not a date came out of it. */
    var basis = el("div", "basis");
    function box(k, v, why) {
      var d = el("div");
      d.appendChild(el("div", "k", k));
      d.appendChild(el("div", "v2", v));
      if (why) d.appendChild(el("div", "why", why));
      return d;
    }
    basis.appendChild(box("Earliest failure",
      a.firstFailure ? "Day " + a.firstFailure.day : (a.limitsLoaded ? "none recorded" : "nothing judged"),
      a.firstFailure ? a.firstFailure.why.join(" · ") : (a.limitsLoaded ? "no parameter has failed at any tested pull point" : "no usable sourced limit")));
    basis.appendChild(box("Rests on",
      a.supportable.days === null ? "—" : (a.supportable.reason === "failed-at-first-pull" ? "no passing pull point" : "day " + a.supportable.basisDay + (a.supportable.basisIso ? " (" + a.supportable.basisIso + ")" : "")),
      a.supportable.reason === "all-pull-points-passed" ? "the longest tested interval — this study is not evidence of a day beyond it"
        : a.supportable.reason === "bounded-by-failure" ? "the last pull point at which every parameter passed, before the failure"
          : a.supportable.reason === "failed-at-first-pull" ? "the earliest pull point already failed" : "not derived"));
    basis.appendChild(box("Outstanding", String(a.outstanding.length),
      "of " + (a.stats.relevant * a.limits.length) + " scheduled results in the governing part of the study"));
    host.appendChild(basis);

    if (a.late.length) {
      host.appendChild(el("p", "src", a.late.length + " result(s) were logged after their scheduled date and are marked late on the report. Late is recorded, not hidden; it does not change the arithmetic."));
    }
    return host;
  }

  function buildExtrapolation(a) {
    var s = cur();
    if (s.type !== "accelerated") return null;
    var box = el("div", a.extrapolation.state === "applied" ? "plan-block" : "plan-block blocked");
    box.appendChild(el("h3", null, "Accelerated extrapolation"));
    if (a.extrapolation.state === "applied") {
      var dl = el("dl", "kv");
      [["Kinetic model", a.extrapolation.model],
       ["Acceleration factor", "× " + a.extrapolation.factorText],
       ["Source of both", a.extrapolation.source.name + (a.extrapolation.source.clause ? " · " + a.extrapolation.source.clause : "") + (a.extrapolation.source.dated ? " · " + a.extrapolation.source.dated : "")],
       ["Arithmetic", a.supportable.days === null ? "not derived — the study is incomplete"
         : a.supportable.days + " observed days × " + a.extrapolation.factorText + " = " + (a.extrapolation.days == null ? "—" : a.extrapolation.days + " days, " + D.ROUNDING)]
      ].forEach(function (kv) {
        dl.appendChild(el("dt", null, kv[0]));
        dl.appendChild(el("dd", null, kv[1]));
      });
      box.appendChild(dl);
      box.appendChild(el("p", "why", "The model and the factor are the operator's, not this tool's. They are printed here because the number above cannot be read without them."));
    } else {
      box.appendChild(el("p", "why", a.extrapolation.why));
      var ul = el("ul", "blocks");
      a.extrapolation.missing.forEach(function (m) { ul.appendChild(el("li", null, m)); });
      box.appendChild(ul);
    }
    return box;
  }

  /* ---- 8. the entry log ----------------------------------------------------------------- */

  function buildLog(a) {
    var s = cur();
    var wrap = el("div", "tablewrap");
    wrap.tabIndex = 0;
    var table = el("table", "grid");
    var tb = headRow(table, ["#", "Recorded (device clock)", "Date tested", "Pull point", "Parameter", "Result", "Status", "Late", "Correction"]);
    if (!a.log.entries.length) { emptyRow(tb, 9, "Log empty — nothing has been recorded for this study."); wrap.appendChild(table); return wrap; }
    var pullName = {}, paramName = {};
    s.pulls.forEach(function (p) { pullName[p.id] = "Day " + (p.day || "?"); });
    s.params.forEach(function (p) { paramName[p.id] = p.name || "(unnamed)"; });
    a.log.entries.forEach(function (e) {
      var tr = el("tr");
      var dead = !!a.log.superseded[e.id];
      if (dead) tr.className = "superseded";
      tr.appendChild(tcell("#" + e.seq));
      tr.appendChild(tcell(e.recordedAt, "mono"));
      tr.appendChild(tcell(e.testedOn, "mono"));
      tr.appendChild(tcell(pullName[e.pullId] || "(removed)"));
      tr.appendChild(tcell(paramName[e.paramId] || "(removed)"));
      var v = el("td");
      v.appendChild(el("span", "val", e.obs || e.value || "—"));
      if (e.labRef) v.appendChild(el("div", "why", "lab ref: " + e.labRef));
      if (e.analyst) v.appendChild(el("div", "why", "by: " + e.analyst));
      if (e.note) v.appendChild(el("div", "why", e.note));
      tr.appendChild(v);
      var stt = el("td");
      if (dead) stt.appendChild(chip("bad", "superseded by #" + (a.log.byId[a.log.superseded[e.id]] || {}).seq));
      else {
        var found = null;
        a.grid.forEach(function (row) { row.cells.forEach(function (c) { if (c.entry && c.entry.id === e.id) found = c; }); });
        stt.appendChild(found ? chip(D.STATES[found.state].chip, D.STATES[found.state].label) : chip("warn", "live"));
      }
      tr.appendChild(stt);
      var dueDay = null;
      a.design.pulls.forEach(function (pr) { if (pr.id === e.pullId) dueDay = pr.dueDay; });
      var lt = S.lateness(e, dueDay);
      tr.appendChild(tcell(lt.late ? lt.days + " day(s) late" : "—"));
      var cor = el("td");
      if (e.supersedes) {
        cor.appendChild(chip("warn", "corrects #" + ((a.log.byId[e.supersedes] || {}).seq || "?")));
        cor.appendChild(el("div", "why", e.reason || ""));
      } else cor.textContent = "—";
      tr.appendChild(cor);
      tb.appendChild(tr);
    });
    wrap.appendChild(table);
    wrap.appendChild(el("p", "src", "Append-only: entries are never edited or deleted, and a superseded entry stays in the log with the correction that replaced it. The recording stamp is this device's clock; the date tested is what the operator asserted."));
    return wrap;
  }

  /* ---- 9. the study report (layout from data.js, nowhere else) --------------------------- */

  function buildReport(a) {
    var s = cur();
    var host = el("div");
    var head = el("div", "rephead");
    head.appendChild(el("h3", null, D.REPORT_LAYOUT.title));
    head.appendChild(el("p", "why", "Generated " + stamp() + " · layout " + D.REPORT_LAYOUT.id + " · " + D.DATA_VERSION));
    head.appendChild(el("p", "why", D.LAYOUT_CAVEAT));
    host.appendChild(head);

    D.REPORT_LAYOUT.sections.forEach(function (sec) {
      var body = reportSection(sec.id, a, s);
      if (!body && !sec.required) return;
      var block = el("section", "repsec");
      block.appendChild(el("h4", null, sec.label));
      if (!body) block.appendChild(el("p", "err", sec.empty || "NOT RECORDED"));
      else block.appendChild(body);
      host.appendChild(block);
    });
    return host;
  }

  function kvList(pairs) {
    /* A blank field is printed as NOT RECORDED, never left out: a gap in the basis has to
       be visible on the report. */
    var dl = el("dl", "kv");
    pairs.forEach(function (kv) {
      dl.appendChild(el("dt", null, kv[0]));
      var v = String(kv[1] == null ? "" : kv[1]).trim();
      dl.appendChild(el("dd", v ? null : "err", v || "NOT RECORDED"));
    });
    return dl;
  }

  function reportSection(id, a, s) {
    if (id === "head") {
      if (!String(s.product || "").trim()) return null;
      return kvList([["Product", s.product], ["Batch / lot", s.batch], ["Pack", s.pack]]);
    }
    if (id === "design") {
      if (!a.design.pulls.length) return null;
      var box = el("div");
      box.appendChild(kvList([
        ["Study type", s.type === "accelerated" ? "Accelerated" : "Real-time"],
        ["Storage condition held at", s.condition],
        ["Start date (day 0)", s.start],
        ["Pull points scheduled", a.design.pulls.map(function (pr) { return "day " + (pr.raw || "?") + (pr.dueIso ? " (" + pr.dueIso + ")" : ""); }).join(", ")]
      ]));
      return box;
    }
    if (id === "limits") {
      if (!a.limits.length) return null;
      var wrap = el("div", "tablewrap"), t = el("table", "grid");
      wrap.tabIndex = 0;
      var tb = headRow(t, ["Parameter", "Limit", "Unit", "Source", "Status"]);
      a.limits.forEach(function (L) {
        var tr = el("tr");
        tr.appendChild(tcell(L.name || "(unnamed)"));
        tr.appendChild(tcell(L.kind === "observation" ? (L.text || "—") : (L.text || "—")));
        tr.appendChild(tcell(L.unit || "—"));
        tr.appendChild(tcell(L.source && L.source.name
          ? L.source.name + (L.source.clause ? " · " + L.source.clause : "") + (L.source.dated ? " · " + L.source.dated : "") + (L.source.holder ? " · held by " + L.source.holder : "")
          : "NO SOURCE RECORDED"));
        tr.appendChild(cell(L.usable ? chip("ok", "sourced") : chip("bad", "UNVERIFIED — " + L.errors.join("; "))));
        tb.appendChild(tr);
      });
      wrap.appendChild(t);
      if (!a.limitsLoaded) wrap.appendChild(el("p", "err", "NO LIMITS LOADED — nothing in this study has been judged against anything."));
      return wrap;
    }
    if (id === "results") return a.grid.length && a.limits.length ? buildGrid(a) : null;
    if (id === "derivation") return buildDerived(a);
    if (id === "extrapolation") return buildExtrapolation(a);
    if (id === "log") return a.log.entries.length ? buildLog(a) : null;
    if (id === "instrument") {
      var named = D.INSTRUMENTS.filter(function (i) { return s.instrument.ids.indexOf(i.id) >= 0; });
      if (!named.length) return null;
      var d = el("div");
      var ul = el("ul");
      named.forEach(function (i) {
        var li = el("li");
        li.appendChild(el("b", null, i.name));
        li.appendChild(el("div", "why", "made under " + i.madeUnder + " · " + i.what));
        ul.appendChild(li);
      });
      d.appendChild(ul);
      d.appendChild(kvList(D.INSTRUMENT_FIELDS.map(function (f) { return [f.label, s.instrument[f.id]]; })));
      d.appendChild(el("p", "why", "Apart from the date-wording clauses quoted above, no regulation number, clause, interval, limit, fee, deadline or penalty is asserted by this tool. The references above are the operator's own."));
      return d;
    }
    return null;
  }

  /* ---- 10. backup in and out ------------------------------------------------------------- */

  function exportJson() {
    var payload = JSON.stringify({ tool: "shelf-life-stability-study-logbook", format: D.DATA_VERSION, exportedAt: stamp(), data: ST }, null, 2);
    var blob = new Blob([payload], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = el("a");
    a.href = url;
    a.download = "shelf-life-logbook-" + todayIso() + ".json";   /* no product or batch in the filename */
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 0);
    note("Downloaded. Keep it with the printed report — this browser's storage is not a backup.");
  }

  function importJson(file) {
    var rd = new FileReader();
    rd.onerror = function () { note("Could not read that file.", true); };
    rd.onload = function () {
      var g;
      try { g = JSON.parse(String(rd.result)); } catch (e) { note("That file is not valid JSON — nothing was changed.", true); return; }
      var data = g && g.data ? g.data : g;
      if (!data || data.v !== 1 || !Array.isArray(data.studies) || !data.studies.length) {
        note("That file is not a logbook export from this tool — nothing was changed.", true);
        return;
      }
      if (!window.confirm("Replace everything in this browser with " + data.studies.length + " study(ies) from the file? The current logbook will be gone.")) {
        note("Restore cancelled. Nothing was changed.");
        return;
      }
      ST = normalise(data);
      save();
      renderAll();
      note("Restored " + ST.studies.length + " study(ies) from the file.");
    };
    rd.readAsText(file);
  }

  function note(text, bad) {
    var n = $("#io-note");
    n.textContent = text;
    n.className = bad ? "src err" : "src";
  }

  /* ---- render ------------------------------------------------------------------------- */

  var lastAssess = null;

  function renderAll() {
    lastAssess = S.assess(cur(), todayDay());
    renderStudyPick();
    renderStudyFields();
    renderInstruments();
    renderSources();
    renderParams();
    renderPulls();
    renderRecord();
    paint();
  }

  /* Repaint only the derived parts: the editors keep their nodes so typing keeps focus. */
  function refresh() {
    lastAssess = S.assess(cur(), todayDay());
    paint();
    refreshRecordErrors();
  }

  function paint() {
    var a = lastAssess;
    refreshParamStates(a);
    refreshPullStates(a);
    var g = $("#grid-out"); clear(g); g.appendChild(buildGrid(a));
    var d = $("#derived-out"); clear(d);
    d.appendChild(buildDerived(a));
    var ex = buildExtrapolation(a);
    if (ex) d.appendChild(ex);
    var r = $("#report-out"); clear(r); r.appendChild(buildReport(a));
    var l = $("#log-out"); clear(l); l.appendChild(buildLog(a));
    var ps = $("#param-status");
    clear(ps);
    if (saveFailed) ps.appendChild(el("p", "err", "This browser refused to save — the logbook may not survive a reload. Download the JSON now."));
  }

  /* ---- boot ----------------------------------------------------------------------------- */

  $("#study-pick").addEventListener("change", function () { ST.current = this.value; save(); renderAll(); });
  $("#study-new").addEventListener("click", function () {
    if (ST.studies.length >= 50) return;
    var s = blankStudy();
    ST.studies.push(s); ST.current = s.id; save(); renderAll();
  });
  $("#study-drop").addEventListener("click", function () {
    var s = cur();
    if (s.entries.length || ST.studies.length < 2) return;
    ST.studies.splice(ST.studies.indexOf(s), 1);
    ST.current = ST.studies[0].id; save(); renderAll();
  });
  $("#src-add").addEventListener("click", function () {
    cur().sources.push({ id: uid("src"), name: "", clause: "", dated: "", holder: "" });
    save(); renderAll();
  });
  $("#param-add").addEventListener("click", function () {
    var s = cur();
    if (s.params.length >= MAX_PARAMS) return;
    s.params.push({ id: uid("pa"), name: "", kind: "max", unit: "", lo: "", hi: "", criterion: "", sourceId: "" });
    save(); renderAll();
  });
  $("#pull-add").addEventListener("click", function () {
    var s = cur();
    if (s.pulls.length >= MAX_PULLS) return;
    s.pulls.push({ id: uid("pu"), day: "" });
    save(); renderAll();
  });
  $("#print").addEventListener("click", function () { window.print(); });
  $("#export").addEventListener("click", exportJson);
  $("#import").addEventListener("click", function () { $("#import-file").click(); });
  $("#import-file").addEventListener("change", function () {
    if (this.files && this.files[0]) importJson(this.files[0]);
    this.value = "";
  });

  renderAll();
})();
