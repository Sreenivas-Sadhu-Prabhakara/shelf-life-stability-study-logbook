/* shelf-life-stability-study-logbook — the engine. Pure functions: no DOM, no storage, no
 * network, no clock. Everything here is a function of its arguments; "today" is passed in.
 *
 * What this engine must never do, because a date it produces goes on a label:
 *
 *  1. Invent a limit. Acceptance limits are the operator's, loaded from their own standard
 *     or their lab's specification and carrying that source. A limit with no source is
 *     UNVERIFIED and cannot judge anything; a result against no limit is `unjudged`, not a
 *     pass. A study with no limits at all derives nothing and says so.
 *  2. Treat a missing result as a pass. Every scheduled pull point × parameter has a state,
 *     and `not tested`, `overdue`, `cannot judge` and `conflicting` all BLOCK issuance. A
 *     shelf life is refused while any of them stands, with the outstanding count stated.
 *  3. Extrapolate on an assumed model. An accelerated study with no operator-supplied
 *     kinetic model and acceleration factor reports the OBSERVED result at each pull point
 *     and refuses to extrapolate. Where a factor is supplied, the model, the factor and its
 *     source travel with the number.
 *  4. Average. The EARLIEST failing parameter governs. Once anything has failed at day D,
 *     nothing recorded after day D can extend the life — a parameter that fails and then
 *     appears to recover does not buy back a single day.
 *  5. Go past what was tested. With every pull point passed, the supportable life is the
 *     longest TESTED interval and not one day more.
 *  6. Use binary floats. Limits and results are exact decimals over BigInt, compared as
 *     intervals so that "<100" against a limit of 10 comes out as "cannot judge" rather
 *     than as a pass.
 *
 * Loaded as a browser global (window.Stability) and as a CommonJS module for node --test.
 */
(function (root) {
  "use strict";

  var D = (typeof module === "object" && module.exports)
    ? require("./data.js")
    : root.StabilityData;

  /* ===== exact decimals ============================================================== */

  function gcd(a, b) { while (b) { var t = a % b; a = b; b = t; } return a < 0n ? -a : a; }

  /* n/d exactly, d > 0, always reduced. Never a float. */
  function rat(n, d) {
    n = BigInt(n); d = BigInt(d === undefined ? 1 : d);
    if (d === 0n) throw new Error("rational with zero denominator");
    if (d < 0n) { n = -n; d = -d; }
    var g = gcd(n, d) || 1n;
    return { n: n / g, d: d / g };
  }
  function ratCmp(a, b) { var l = a.n * b.d, r = b.n * a.d; return l < r ? -1 : (l > r ? 1 : 0); }
  function ratMul(a, b) { return rat(a.n * b.n, a.d * b.d); }
  /* Floor to an integer. Used for the shelf life in days: never rounded up. */
  function ratFloor(a) {
    var q = a.n / a.d;
    if (a.n < 0n && q * a.d !== a.n) q -= 1n;
    return q;
  }
  function ratText(a, dp) {
    if (dp === undefined) dp = 4;
    var neg = a.n < 0n, n = neg ? -a.n : a.n;
    var scale = 10n ** BigInt(dp);
    var scaled = (n * scale) / a.d;
    var exact = (n * scale) % a.d === 0n;
    var s = scaled.toString().padStart(dp + 1, "0");
    var out = dp ? s.slice(0, s.length - dp) + "." + s.slice(s.length - dp) : s;
    if (dp) out = out.replace(/\.?0+$/, "");
    return (neg ? "-" : "") + (out === "" ? "0" : out) + (exact ? "" : "…");
  }

  var MAX_DP = 6; /* typed decimals beyond this are refused, never quietly truncated */

  /* Text -> an exact interval of possible true values.
     Accepts a plain decimal, a qualifier (< <= ≤ > >= ≥), and an exponent (1.5e5,
     1.5x10^5, 1.5×10^5) because micro counts are written that way.
     Returns {ok, iv} | {ok:false, empty:true} | {ok:false, error}. */
  function parseResult(text) {
    var raw = String(text == null ? "" : text).trim();
    if (raw === "") return { ok: false, empty: true };
    var s = raw.replace(/\s+/g, "").replace(/,/g, "");
    var bound = "eq";
    var m = /^(<=|>=|≤|≥|<|>)/.exec(s);
    if (m) {
      bound = { "<": "lt", "≤": "le", "<=": "le", ">": "gt", "≥": "ge", ">=": "ge" }[m[1]];
      s = s.slice(m[1].length);
    }
    var exp = 0n;
    var em = /([eE]|[x×X]10\^?)([+-]?\d+)$/.exec(s);
    if (em) { exp = BigInt(em[2]); s = s.slice(0, s.length - em[0].length); }
    var dm = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s);
    if (!dm || (dm[2] === "" && !dm[3])) return { ok: false, error: "not a number: “" + raw + "”" };
    var frac = dm[3] || "";
    if (frac.length > MAX_DP) return { ok: false, error: "more than " + MAX_DP + " decimal places: “" + raw + "”" };
    var num = BigInt((dm[2] || "0") + frac);
    if (dm[1] === "-") num = -num;
    var den = 10n ** BigInt(frac.length);
    if (exp >= 0n) num = num * 10n ** exp; else den = den * 10n ** (-exp);
    var v = rat(num, den);
    return { ok: true, bound: bound, value: v, iv: intervalFor(bound, v), text: raw };
  }

  /* An interval of possible true values. null bound = unbounded on that side. */
  function iv(lo, loOpen, hi, hiOpen) { return { lo: lo, loOpen: !!loOpen, hi: hi, hiOpen: !!hiOpen }; }
  function intervalFor(bound, v) {
    if (bound === "lt") return iv(null, false, v, true);
    if (bound === "le") return iv(null, false, v, false);
    if (bound === "gt") return iv(v, true, null, false);
    if (bound === "ge") return iv(v, false, null, false);
    return iv(v, false, v, false);
  }

  /* Is `a` wholly inside `b`? `b` (the allowed set) is always closed where it is bounded. */
  function within(a, b) {
    if (b.lo !== null) {
      if (a.lo === null) return false;
      if (ratCmp(a.lo, b.lo) < 0) return false;
    }
    if (b.hi !== null) {
      if (a.hi === null) return false;
      if (ratCmp(a.hi, b.hi) > 0) return false;
    }
    return true;
  }
  /* Do `a` and `b` share no possible value at all? */
  function disjoint(a, b) {
    if (a.hi !== null && b.lo !== null) {
      var c = ratCmp(a.hi, b.lo);
      if (c < 0) return true;
      if (c === 0 && (a.hiOpen || b.loOpen)) return true;
    }
    if (b.hi !== null && a.lo !== null) {
      var d2 = ratCmp(b.hi, a.lo);
      if (d2 < 0) return true;
      if (d2 === 0 && (b.hiOpen || a.loOpen)) return true;
    }
    return false;
  }

  /* ===== dates (civil calendar, no Date object, no timezone) ========================= */

  function daysFromCivil(y, m, d) {
    y -= m <= 2 ? 1 : 0;
    var era = Math.floor((y >= 0 ? y : y - 399) / 400);
    var yoe = y - era * 400;
    var doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    var doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }
  function civilFromDays(z) {
    z += 719468;
    var era = Math.floor((z >= 0 ? z : z - 146096) / 146097);
    var doe = z - era * 146097;
    var yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
    var y = yoe + era * 400;
    var doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    var mp = Math.floor((5 * doy + 2) / 153);
    var d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    var m = mp + (mp < 10 ? 3 : -9);
    return { y: y + (m <= 2 ? 1 : 0), m: m, d: d };
  }
  /* "YYYY-MM-DD" -> {ok, day} with a real calendar check (2026-02-30 is refused). */
  function parseDate(text) {
    var raw = String(text == null ? "" : text).trim();
    if (raw === "") return { ok: false, empty: true };
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (!m) return { ok: false, error: "date must be YYYY-MM-DD: “" + raw + "”" };
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return { ok: false, error: "not a real date: “" + raw + "”" };
    var day = daysFromCivil(y, mo, d), back = civilFromDays(day);
    if (back.y !== y || back.m !== mo || back.d !== d) return { ok: false, error: "not a real date: “" + raw + "”" };
    return { ok: true, day: day };
  }
  function isoFromDay(day) {
    var c = civilFromDays(day);
    return c.y + "-" + String(c.m).padStart(2, "0") + "-" + String(c.d).padStart(2, "0");
  }
  /* The calendar date part of a recording stamp written in local time with an offset. */
  function dayOfStamp(stamp) { return parseDate(String(stamp || "").slice(0, 10)); }
  /* A whole, non-negative number of days from day 0. */
  function parseDay(text) {
    var raw = String(text == null ? "" : text).trim();
    if (raw === "") return { ok: false, empty: true };
    if (!/^\d+$/.test(raw)) return { ok: false, error: "pull point must be a whole number of days from day 0: “" + raw + "”" };
    return { ok: true, day: +raw };
  }

  /* ===== limits ====================================================================== */

  /* A parameter's acceptance limit, as loaded by the operator. Returns the allowed set, the
     source it came from, and whether it can judge anything at all. A limit with no named
     source is UNVERIFIED: it does not judge, by design. */
  function buildLimit(param, sources) {
    var src = null;
    (sources || []).forEach(function (s) { if (s.id === param.sourceId) src = s; });
    var sourced = !!(src && String(src.name || "").trim());
    var out = {
      paramId: param.id,
      name: String(param.name || "").trim(),
      kind: param.kind,
      unit: String(param.unit || "").trim(),
      source: src,
      sourced: sourced,
      usable: false,
      errors: [],
      allowed: null,
      text: ""
    };
    if (!out.name) out.errors.push("parameter has no name");
    if (param.kind === "observation") {
      var crit = String(param.criterion || "").trim();
      if (!crit) out.errors.push("no written criterion — what does “conforms” mean for this parameter?");
      out.text = crit;
    } else {
      var lo = null, hi = null;
      if (param.kind === "min" || param.kind === "range") {
        var rl = parseResult(param.lo);
        if (!rl.ok) out.errors.push("lower limit: " + (rl.empty ? "not loaded" : rl.error));
        else if (rl.bound !== "eq") out.errors.push("a limit is a value, not a qualifier — remove the “" + String(param.lo).trim()[0] + "”");
        else lo = rl.value;
      }
      if (param.kind === "max" || param.kind === "range") {
        var rh = parseResult(param.hi);
        if (!rh.ok) out.errors.push("upper limit: " + (rh.empty ? "not loaded" : rh.error));
        else if (rh.bound !== "eq") out.errors.push("a limit is a value, not a qualifier — remove the “" + String(param.hi).trim()[0] + "”");
        else hi = rh.value;
      }
      if (lo !== null && hi !== null && ratCmp(lo, hi) > 0) out.errors.push("lower limit is above the upper limit");
      if (!out.errors.length) {
        out.allowed = iv(lo, false, hi, false);
        out.text = (param.kind === "max" ? "≤ " + ratText(hi) :
          param.kind === "min" ? "≥ " + ratText(lo) :
            ratText(lo) + " – " + ratText(hi)) + (out.unit ? " " + out.unit : "");
      }
    }
    if (!sourced) out.errors.push("no source recorded — an unsourced limit is unverified and cannot judge a result");
    out.usable = out.errors.length === 0;
    return out;
  }

  /* Judge one recorded result against one limit. Returns a state id from data.js STATES and
     the reason, which is printed. Never returns `pass` on a doubt. */
  function judge(limit, entry) {
    if (!limit || !limit.usable) {
      return { state: "unjudged", why: limit && !limit.sourced
        ? "no sourced acceptance limit for “" + (limit.name || "this parameter") + "”"
        : "no usable acceptance limit for this parameter" };
    }
    if (limit.kind === "observation") {
      if (entry.obs === "conforms") return { state: "pass", why: "observed to conform to: " + limit.text };
      if (entry.obs === "deviates") return { state: "fail", why: "observed to deviate from: " + limit.text };
      return { state: "indeterminate", why: "no judgement recorded against the written criterion" };
    }
    var r = parseResult(entry.value);
    if (!r.ok) return { state: "indeterminate", why: r.empty ? "no value recorded" : r.error };
    if (within(r.iv, limit.allowed)) return { state: "pass", why: r.text + " is within " + limit.text };
    if (disjoint(r.iv, limit.allowed)) return { state: "fail", why: r.text + " is outside " + limit.text };
    return {
      state: "indeterminate",
      why: r.text + " cannot be judged against " + limit.text +
        " — the true value may be either side of the limit. Not a pass."
    };
  }

  /* ===== the append-only log ========================================================= */

  /* Replay the entries. Nothing is mutated, nothing is deleted, no total is stored: the
     live result for a cell is derived every time by walking the log in recorded order.
     A correction is a NEW entry naming the entry it supersedes; the superseded entry stays
     in the log and stays visible. */
  function replay(entries) {
    var list = (entries || []).slice().sort(function (a, b) { return (a.seq || 0) - (b.seq || 0); });
    var superseded = {}, byId = {};
    list.forEach(function (e) {
      byId[e.id] = e;
      if (e.supersedes) superseded[e.supersedes] = e.id;
    });
    var cells = {}, orphans = [];
    list.forEach(function (e) {
      if (e.supersedes && !byId[e.supersedes]) orphans.push(e.id);
      if (superseded[e.id]) return;
      var k = e.pullId + "\u0000" + e.paramId;
      (cells[k] = cells[k] || []).push(e);
    });
    return { entries: list, live: cells, superseded: superseded, byId: byId, orphans: orphans };
  }

  /* Was this entry recorded after the pull point's scheduled date? Lateness is measured on
     the RECORDING time, not on the date the operator asserts for the test. */
  function lateness(entry, dueDay) {
    var st = dayOfStamp(entry.recordedAt);
    if (!st.ok || dueDay == null) return { late: false, days: 0 };
    var n = st.day - dueDay;
    return { late: n > 0, days: n > 0 ? n : 0 };
  }

  /* Checks run before an entry is appended. The log itself is never edited, so this is the
     only place a bad entry can be stopped. */
  function validateEntry(study, draft, recordedAt) {
    var errs = [];
    var pull = null, param = null;
    (study.pulls || []).forEach(function (p) { if (p.id === draft.pullId) pull = p; });
    (study.params || []).forEach(function (p) { if (p.id === draft.paramId) param = p; });
    if (!pull) errs.push("pick a scheduled pull point");
    if (!param) errs.push("pick a parameter");
    var start = parseDate(study.start);
    var rec = dayOfStamp(recordedAt);
    var t = parseDate(draft.testedOn);
    if (!t.ok) errs.push("date tested: " + (t.empty ? "not recorded" : t.error));
    else {
      if (start.ok && t.day < start.day) errs.push("date tested is before the study start date — a sample cannot be tested before it exists");
      if (rec.ok && t.day > rec.day) errs.push("date tested is in the future — a result cannot be recorded before the test happened");
    }
    if (param) {
      if (param.kind === "observation") {
        if (draft.obs !== "conforms" && draft.obs !== "deviates") errs.push("record whether the sample conforms to your written criterion or deviates from it");
      } else {
        var r = parseResult(draft.value);
        if (!r.ok) errs.push("result: " + (r.empty ? "not recorded" : r.error));
      }
    }
    if (draft.supersedes) {
      var orig = null;
      (study.entries || []).forEach(function (e) { if (e.id === draft.supersedes) orig = e; });
      if (!orig) errs.push("the entry being corrected is not in this log");
      else if (orig.pullId !== draft.pullId || orig.paramId !== draft.paramId) errs.push("a correction must be for the same pull point and parameter as the entry it supersedes");
      if (!String(draft.reason || "").trim()) errs.push("a correction needs a reason — it stays in the log beside the entry it supersedes");
    }
    return errs;
  }

  /* ===== the assessment: the whole basis ============================================= */

  /* assess(study, todayDay) derives everything the report prints. `todayDay` is passed in,
     never read from a clock, so the same study always assesses the same way in a test. */
  function assess(study, todayDay) {
    var out = {
      design: { errors: [], startDay: null, pulls: [] },
      limits: [], limitsLoaded: 0, unverified: [],
      grid: [], outstanding: [], late: [],
      firstFailure: null,
      supportable: { days: null, basisDay: null, reason: null },
      extrapolation: { state: "none" },
      shelfLife: null,
      blocks: [],
      stats: { scheduled: 0, relevant: 0, cells: 0, recorded: 0, outstanding: 0 }
    };

    /* -- design -- */
    var start = parseDate(study.start);
    if (!start.ok) out.design.errors.push("study start date (day 0): " + (start.empty ? "not recorded" : start.error));
    else out.design.startDay = start.day;
    if (!String(study.condition || "").trim()) out.design.errors.push("storage condition not recorded — a shelf life means nothing without the condition it was held at");

    var seen = {};
    (study.pulls || []).forEach(function (p) {
      var d = parseDay(p.day);
      var row = { id: p.id, raw: p.day, day: d.ok ? d.day : null, dueDay: null, dueIso: "", error: null };
      if (!d.ok) row.error = d.empty ? "pull point has no day number" : d.error;
      else if (seen[d.day]) row.error = "day " + d.day + " is scheduled twice";
      else { seen[d.day] = true; if (out.design.startDay !== null) { row.dueDay = out.design.startDay + d.day; row.dueIso = isoFromDay(row.dueDay); } }
      if (row.error) out.design.errors.push(row.error);
      out.design.pulls.push(row);
    });
    out.design.pulls.sort(function (a, b) { return (a.day === null ? 1e9 : a.day) - (b.day === null ? 1e9 : b.day); });
    if (!out.design.pulls.length) out.design.errors.push("no pull points scheduled — there is no study to report");
    out.stats.scheduled = out.design.pulls.length;

    /* -- limits -- */
    (study.params || []).forEach(function (p) {
      var L = buildLimit(p, study.sources);
      out.limits.push(L);
      if (L.usable) out.limitsLoaded++; else out.unverified.push(L);
    });
    if (!out.limits.length) out.design.errors.push("no parameters set up — nothing is being measured");

    /* -- replay the log into the grid -- */
    var rp = replay(study.entries);
    var limitById = {};
    out.limits.forEach(function (L) { limitById[L.paramId] = L; });
    out.log = rp;

    out.design.pulls.forEach(function (pr) {
      var row = { pull: pr, cells: [], clear: true };
      out.limits.forEach(function (L) {
        var live = rp.live[pr.id + "\u0000" + L.paramId] || [];
        var cell = { paramId: L.paramId, param: L.name, limit: L, entry: null, state: "pending", why: "", late: null };
        if (live.length > 1) {
          cell.state = "conflict";
          cell.entry = live[live.length - 1];
          cell.why = live.length + " results stand for this cell and none supersedes the others";
        } else if (live.length === 1) {
          cell.entry = live[0];
          var j = judge(L, cell.entry);
          cell.state = j.state; cell.why = j.why;
          cell.late = lateness(cell.entry, pr.dueDay);
          out.stats.recorded++;
          if (cell.late.late) out.late.push({ day: pr.day, param: L.name, days: cell.late.days, entry: cell.entry });
        } else if (pr.dueDay !== null && todayDay != null && pr.dueDay <= todayDay) {
          cell.state = "overdue";
          cell.why = "scheduled for " + pr.dueIso + ", no result recorded";
        } else {
          cell.state = "pending";
          cell.why = pr.dueIso ? "scheduled for " + pr.dueIso : "scheduled";
        }
        if (!D.STATES[cell.state].clear) row.clear = false;
        row.cells.push(cell);
        out.stats.cells++;
      });
      out.grid.push(row);
    });

    /* -- the earliest failure governs. Not the average, and nothing after it counts. -- */
    out.grid.forEach(function (row) {
      if (row.pull.day === null) return;
      var failed = row.cells.filter(function (c) { return c.state === "fail"; });
      if (failed.length && !out.firstFailure) {
        out.firstFailure = {
          day: row.pull.day,
          dueIso: row.pull.dueIso,
          params: failed.map(function (c) { return c.param; }),
          why: failed.map(function (c) { return c.param + ": " + c.why; })
        };
      }
    });

    /* Pull points after a failure are moot: the product had already failed. Pull points at
       or before the failure are still part of the basis and must be tested. */
    var relevant = out.grid.filter(function (r) {
      return r.pull.day !== null && (!out.firstFailure || r.pull.day <= out.firstFailure.day);
    });
    out.stats.relevant = relevant.length;
    relevant.forEach(function (row) {
      row.cells.forEach(function (c) {
        if (D.STATES[c.state].blocks) out.outstanding.push({ day: row.pull.day, dueIso: row.pull.dueIso, param: c.param, state: c.state, why: c.why });
      });
    });
    out.stats.outstanding = out.outstanding.length;

    /* -- blocks: every reason a supportable shelf life is refused -- */
    out.design.errors.forEach(function (e) { out.blocks.push("Study design: " + e); });
    if (rp.orphans.length) out.blocks.push("Log: " + rp.orphans.length + " correction(s) name an entry that is not in this log.");
    if (!out.limitsLoaded) {
      out.blocks.push("No limits loaded: not one parameter has a usable, sourced acceptance limit, so nothing judges any result. Nothing is derived.");
    } else if (out.unverified.length) {
      out.blocks.push(out.unverified.length + " parameter(s) have no usable, sourced limit: " +
        out.unverified.map(function (L) { return "“" + (L.name || "unnamed") + "” (" + L.errors.join("; ") + ")"; }).join(", ") + ".");
    }
    if (out.outstanding.length) {
      var byState = {};
      out.outstanding.forEach(function (o) { byState[o.state] = (byState[o.state] || 0) + 1; });
      out.blocks.push("Incomplete study: " + out.outstanding.length + " of " + (out.stats.relevant * out.limits.length) +
        " scheduled result(s) in the governing part of the study are outstanding (" +
        Object.keys(byState).map(function (s) { return byState[s] + " " + D.STATES[s].label.toLowerCase(); }).join(", ") +
        "). A shelf life is refused until every one of them is tested.");
    }

    /* -- derive, only if nothing blocks -- */
    if (!out.blocks.length) {
      if (out.firstFailure) {
        var lastClear = null;
        relevant.forEach(function (row) {
          if (row.pull.day < out.firstFailure.day && row.clear) lastClear = row.pull;
        });
        if (lastClear) {
          out.supportable = { days: lastClear.day, basisDay: lastClear.day, basisIso: lastClear.dueIso, reason: "bounded-by-failure" };
        } else {
          out.supportable = { days: 0, basisDay: null, reason: "failed-at-first-pull" };
        }
      } else {
        var last = relevant[relevant.length - 1].pull;
        out.supportable = { days: last.day, basisDay: last.day, basisIso: last.dueIso, reason: "all-pull-points-passed" };
      }
    }

    /* -- accelerated extrapolation: the operator's model or nothing -- */
    if (study.type === "accelerated") {
      var a = study.accel || {};
      var asrc = null;
      (study.sources || []).forEach(function (s) { if (s.id === a.sourceId) asrc = s; });
      var f = parseResult(a.factor);
      var missing = [];
      if (!String(a.model || "").trim()) missing.push("no kinetic model stated");
      if (!f.ok) missing.push("no acceleration factor" + (f.ok || f.empty ? "" : " (" + f.error + ")"));
      else if (f.bound !== "eq") missing.push("acceleration factor must be a value, not a qualifier");
      else if (ratCmp(f.value, rat(0)) <= 0) missing.push("acceleration factor must be greater than zero");
      if (!(asrc && String(asrc.name || "").trim())) missing.push("no source recorded for the model or the factor");
      if (missing.length) {
        out.extrapolation = {
          state: "refused", missing: missing,
          why: "This is an accelerated study. Extrapolating to real time rests on a kinetic " +
            "model and an acceleration factor that are yours to supply — " + missing.join("; ") +
            ". The observed result at each pull point is reported below and nothing is extrapolated."
        };
      } else {
        out.extrapolation = {
          state: "applied", model: String(a.model).trim(), factor: f.value,
          factorText: ratText(f.value), source: asrc
        };
      }
    }

    /* -- the shelf life, and what it is -- */
    if (out.supportable.days !== null) {
      if (study.type === "accelerated") {
        if (out.extrapolation.state === "applied") {
          var days = Number(ratFloor(ratMul(rat(out.supportable.days), out.extrapolation.factor)));
          out.extrapolation.days = days;
          out.shelfLife = {
            days: days, kind: "extrapolated",
            observedDays: out.supportable.days,
            rounding: D.ROUNDING
          };
        }
      } else {
        out.shelfLife = { days: out.supportable.days, kind: "observed", rounding: D.ROUNDING };
      }
      if (out.shelfLife && out.design.startDay !== null) {
        out.shelfLife.batchDateIso = isoFromDay(out.design.startDay + out.shelfLife.days);
      }
    }
    return out;
  }

  var api = {
    rat: rat, ratCmp: ratCmp, ratMul: ratMul, ratFloor: ratFloor, ratText: ratText, MAX_DP: MAX_DP,
    parseResult: parseResult, iv: iv, within: within, disjoint: disjoint,
    daysFromCivil: daysFromCivil, civilFromDays: civilFromDays, parseDate: parseDate,
    isoFromDay: isoFromDay, dayOfStamp: dayOfStamp, parseDay: parseDay,
    buildLimit: buildLimit, judge: judge, replay: replay, lateness: lateness,
    validateEntry: validateEntry, assess: assess
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Stability = api;
})(typeof self !== "undefined" ? self : this);
