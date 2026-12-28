"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../assets/stability.js");
const D = require("../assets/data.js");

const day = (iso) => S.parseDate(iso).day;
const TODAY = day("2026-06-30");

/* A study fixture. Note what it does NOT contain: no limit value is ever written here
   without the test putting it there, and the tool itself ships none at all. */
let seq = 0;
function study(over) {
  return Object.assign({
    id: "s1", product: "Mango squash", batch: "B-1", pack: "200 ml PET",
    type: "realtime", condition: "ambient 30 °C / 65 % RH", start: "2026-01-01",
    sources: [{ id: "src1", name: "In-house finished-product specification FPS-07", clause: "Table 2", dated: "2025-11-04", holder: "QA" }],
    params: [], pulls: [], entries: [], accel: {}, instrument: {}
  }, over || {});
}
function pulls(days) { return days.map((d) => ({ id: "p" + d, day: String(d) })); }
function entry(o) {
  return Object.assign({
    id: "e" + (++seq), seq: seq, kind: "result",
    recordedAt: "2026-01-01T09:00:00+05:30", testedOn: "2026-01-01",
    value: "", obs: "", labRef: "", analyst: "", note: "", supersedes: null, reason: ""
  }, o);
}
/* Fill a whole pull point with passing results for the given params. */
function allPass(ps, pullDay, vals, recordedAt) {
  return ps.map((p, i) => entry({
    pullId: "p" + pullDay, paramId: p.id, value: vals[i].value || "", obs: vals[i].obs || "",
    testedOn: S.isoFromDay(day("2026-01-01") + pullDay),
    recordedAt: recordedAt || S.isoFromDay(day("2026-01-01") + pullDay) + "T10:00:00+05:30"
  }));
}

/* ===========================================================================
   1. Exact decimals. Never binary floats, and never a flattering reading.
   =========================================================================== */

test("parseResult is exact decimal string surgery", () => {
  assert.deepEqual(S.parseResult("0.85").value, S.rat(17, 20));
  assert.deepEqual(S.parseResult("0.850").value, S.rat(17, 20));   // trailing zero is the same number
  assert.deepEqual(S.parseResult("4.6").value, S.rat(23, 5));
  assert.equal(S.ratCmp(S.parseResult("0.1").value, S.rat(1, 10)), 0);
  assert.deepEqual(S.parseResult("1,00,000").value, S.rat(100000, 1)); // Indian grouping tolerated
});

test("micro counts in exponent form parse exactly", () => {
  assert.deepEqual(S.parseResult("1e5").value, S.rat(100000, 1));
  assert.deepEqual(S.parseResult("1.5x10^4").value, S.rat(15000, 1));
  assert.deepEqual(S.parseResult("2.2×10^3").value, S.rat(2200, 1));
  assert.deepEqual(S.parseResult("5e-2").value, S.rat(1, 20));
});

test("parseResult refuses rubbish instead of defaulting to zero", () => {
  assert.equal(S.parseResult("").empty, true);
  assert.equal(S.parseResult("").ok, false);
  assert.equal(S.parseResult("   ").empty, true);
  assert.equal(S.parseResult("absent").ok, false);
  assert.match(S.parseResult("10 cfu/g").error, /not a number/);
  assert.equal(S.parseResult("0.1234567").ok, false);          // beyond MAX_DP: refused, not truncated
  assert.match(S.parseResult("0.1234567").error, /decimal places/);
});

test("a qualified result keeps its qualifier as an interval of possible true values", () => {
  assert.equal(S.parseResult("<10").bound, "lt");
  assert.equal(S.parseResult("≤10").bound, "le");
  assert.equal(S.parseResult(">100").bound, "gt");
  assert.equal(S.parseResult("≥100").bound, "ge");
  assert.equal(S.parseResult("10").bound, "eq");
  assert.equal(S.parseResult("<10").iv.hiOpen, true);
  assert.equal(S.parseResult("≤10").iv.hiOpen, false);
});

test("a shelf life in days is floored, never rounded up", () => {
  assert.equal(Number(S.ratFloor(S.rat(175, 10))), 17);   // 17.5 -> 17
  assert.equal(Number(S.ratFloor(S.rat(1799, 100))), 17); // 17.99 -> 17
  assert.equal(Number(S.ratFloor(S.rat(18, 1))), 18);
});

/* ===========================================================================
   2. Judging a result against a limit. "Cannot judge" is not a pass.
   =========================================================================== */

const maxParam = { id: "mi", name: "Yeast and mould count", kind: "max", unit: "cfu/g", hi: "100", sourceId: "src1" };
const rangeParam = { id: "ph", name: "pH", kind: "range", unit: "", lo: "3.2", hi: "4.0", sourceId: "src1" };
const minParam = { id: "ac", name: "Acidity as citric acid", kind: "min", unit: "% w/w", lo: "0.5", sourceId: "src1" };
const obsParam = { id: "ap", name: "Appearance and taste", kind: "observation", criterion: "no off-odour, no separation, no mould growth", sourceId: "src1" };
const SRC = [{ id: "src1", name: "In-house finished-product specification FPS-07" }];

test("a maximum limit passes, fails and refuses to guess", () => {
  const L = S.buildLimit(maxParam, SRC);
  assert.equal(L.usable, true);
  assert.equal(L.text, "≤ 100 cfu/g");
  assert.equal(S.judge(L, { value: "40" }).state, "pass");
  assert.equal(S.judge(L, { value: "100" }).state, "pass");         // the limit itself is inside
  assert.equal(S.judge(L, { value: "101" }).state, "fail");
  assert.equal(S.judge(L, { value: "1e5" }).state, "fail");
  assert.equal(S.judge(L, { value: "<10" }).state, "pass");         // provably inside
  assert.equal(S.judge(L, { value: "<1000" }).state, "indeterminate"); // could be either side
  assert.match(S.judge(L, { value: "<1000" }).why, /Not a pass/);
  assert.equal(S.judge(L, { value: ">1000" }).state, "fail");       // provably outside
  assert.equal(S.judge(L, { value: "" }).state, "indeterminate");
});

test("a minimum limit treats a '<' result as a failure only when it is provably below", () => {
  const L = S.buildLimit(minParam, SRC);
  assert.equal(L.text, "≥ 0.5 % w/w");
  assert.equal(S.judge(L, { value: "0.6" }).state, "pass");
  assert.equal(S.judge(L, { value: "0.4" }).state, "fail");
  assert.equal(S.judge(L, { value: "<0.3" }).state, "fail");         // every possible value is below
  assert.equal(S.judge(L, { value: "<0.9" }).state, "indeterminate");
  assert.equal(S.judge(L, { value: "≥0.5" }).state, "pass");
});

test("a range limit judges both ends", () => {
  const L = S.buildLimit(rangeParam, SRC);
  assert.equal(L.text, "3.2 – 4");
  assert.equal(S.judge(L, { value: "3.6" }).state, "pass");
  assert.equal(S.judge(L, { value: "3.2" }).state, "pass");
  assert.equal(S.judge(L, { value: "4.1" }).state, "fail");
  assert.equal(S.judge(L, { value: "3.19" }).state, "fail");
  assert.equal(S.judge(L, { value: ">4.5" }).state, "fail");
  assert.equal(S.judge(L, { value: "<3.5" }).state, "indeterminate");
});

test("an observation is judged by the operator against their own written criterion", () => {
  const L = S.buildLimit(obsParam, SRC);
  assert.equal(L.usable, true);
  assert.equal(S.judge(L, { obs: "conforms" }).state, "pass");
  assert.equal(S.judge(L, { obs: "deviates" }).state, "fail");
  assert.equal(S.judge(L, { obs: "" }).state, "indeterminate");
  const noCrit = S.buildLimit({ id: "x", name: "Appearance", kind: "observation", sourceId: "src1" }, SRC);
  assert.equal(noCrit.usable, false);
  assert.match(noCrit.errors.join(" "), /written criterion/);
});

/* ===========================================================================
   3. An unsourced limit is unverified and judges nothing.
   =========================================================================== */

test("a limit with no source cannot judge a result — the result is 'no limit loaded', not a pass", () => {
  const L = S.buildLimit(Object.assign({}, maxParam, { sourceId: "" }), SRC);
  assert.equal(L.usable, false);
  assert.equal(L.sourced, false);
  assert.match(L.errors.join(" "), /no source recorded/);
  const j = S.judge(L, { value: "40" });                 // a result that would otherwise pass
  assert.equal(j.state, "unjudged");
  assert.equal(D.STATES.unjudged.clear, false);
  assert.equal(D.STATES.unjudged.blocks, true);
});

test("a limit written as a qualifier, or inverted, is refused rather than interpreted", () => {
  assert.match(S.buildLimit(Object.assign({}, maxParam, { hi: "<100" }), SRC).errors.join(" "), /not a qualifier/);
  assert.match(S.buildLimit({ id: "r", name: "pH", kind: "range", lo: "4.0", hi: "3.2", sourceId: "src1" }, SRC).errors.join(" "), /above the upper limit/);
  assert.match(S.buildLimit(Object.assign({}, maxParam, { hi: "" }), SRC).errors.join(" "), /not loaded/);
});

/* ===========================================================================
   4. A study with no limits loaded derives nothing and says so.
   =========================================================================== */

test("no limits loaded: results are recorded, nothing is judged, nothing is derived", () => {
  const ps = [Object.assign({}, maxParam, { sourceId: "" })];
  const s = study({
    params: ps, sources: [], pulls: pulls([0, 30]),
    entries: [].concat(allPass(ps, 0, [{ value: "20" }]), allPass(ps, 30, [{ value: "30" }]))
  });
  const a = S.assess(s, TODAY);
  assert.equal(a.limitsLoaded, 0);
  assert.equal(a.shelfLife, null);
  assert.equal(a.supportable.days, null);
  assert.match(a.blocks.join(" | "), /No limits loaded/);
  const states = a.grid.flatMap((r) => r.cells.map((c) => c.state));
  assert.deepEqual(states, ["unjudged", "unjudged"]);   // NOT "pass"
});

test("a study with no parameters and no pull points is not an empty pass", () => {
  const a = S.assess(study({}), TODAY);
  assert.equal(a.shelfLife, null);
  assert.match(a.blocks.join(" | "), /no pull points scheduled/);
  assert.match(a.blocks.join(" | "), /no parameters set up/);
});

/* ===========================================================================
   5. A missing pull-point result is not a pass. It is an incomplete study.
   =========================================================================== */

const PS = [maxParam, rangeParam, obsParam];
const PASS = [{ value: "20" }, { value: "3.6" }, { obs: "conforms" }];

test("an untested pull point whose date has passed is OVERDUE and blocks the shelf life", () => {
  const s = study({
    params: PS, pulls: pulls([0, 30, 60]),
    entries: [].concat(allPass(PS, 0, PASS), allPass(PS, 30, PASS))   // day 60 never tested
  });
  const a = S.assess(s, TODAY);                                       // 2026-06-30 is past day 60
  assert.equal(a.shelfLife, null);
  assert.equal(a.supportable.days, null);
  assert.equal(a.stats.outstanding, 3);
  assert.deepEqual(a.outstanding.map((o) => o.state), ["overdue", "overdue", "overdue"]);
  assert.match(a.blocks.join(" | "), /Incomplete study: 3 of 9 scheduled result\(s\)/);
  assert.match(a.blocks.join(" | "), /refused until every one of them is tested/);
});

test("a pull point not yet due also blocks — the study is still running, not finished", () => {
  const s = study({
    params: PS, pulls: pulls([0, 30, 60]),
    entries: [].concat(allPass(PS, 0, PASS), allPass(PS, 30, PASS))
  });
  const a = S.assess(s, day("2026-02-20"));                           // day 60 is 2026-03-02
  assert.equal(a.shelfLife, null);
  assert.deepEqual(a.outstanding.map((o) => o.state), ["pending", "pending", "pending"]);
  assert.equal(D.STATES.pending.blocks, true);
});

test("one untested parameter at an otherwise complete pull point still blocks", () => {
  const s = study({
    params: PS, pulls: pulls([0, 30]),
    entries: [].concat(allPass(PS, 0, PASS), allPass(PS, 30, PASS).slice(0, 2))
  });
  const a = S.assess(s, TODAY);
  assert.equal(a.shelfLife, null);
  assert.equal(a.stats.outstanding, 1);
  assert.equal(a.outstanding[0].param, "Appearance and taste");
});

test("a result that cannot be judged blocks exactly like a missing one", () => {
  const e = allPass(PS, 30, PASS);
  e[0].value = "<1000";                                               // against a limit of 100
  const s = study({ params: PS, pulls: pulls([0, 30]), entries: [].concat(allPass(PS, 0, PASS), e) });
  const a = S.assess(s, TODAY);
  assert.equal(a.shelfLife, null);
  assert.equal(a.outstanding[0].state, "indeterminate");
  assert.match(a.blocks.join(" | "), /Incomplete study: 1 of 6/);
});

/* ===========================================================================
   6. A complete, all-passing study: bounded by the longest TESTED interval.
   =========================================================================== */

test("every pull point passed: the supportable life is the longest tested interval and not a day more", () => {
  const s = study({
    params: PS, pulls: pulls([0, 30, 60]),
    entries: [].concat(allPass(PS, 0, PASS), allPass(PS, 30, PASS), allPass(PS, 60, PASS))
  });
  const a = S.assess(s, TODAY);
  assert.deepEqual(a.blocks, []);
  assert.equal(a.supportable.days, 60);
  assert.equal(a.supportable.reason, "all-pull-points-passed");
  assert.equal(a.shelfLife.days, 60);
  assert.equal(a.shelfLife.kind, "observed");
  assert.equal(a.shelfLife.batchDateIso, "2026-03-02");               // 2026-01-01 + 60 days
  assert.equal(a.firstFailure, null);
  /* The study tested to day 60. It is evidence for 60 days, not for 61, 90 or "about three
     months" — there is no pull point beyond 60 to rest a longer claim on. */
  assert.ok(a.supportable.days === Math.max(...a.grid.map((r) => r.pull.day)));
});

test("the derivation names the pull point it rests on, and the report carries every cell", () => {
  const s = study({
    params: PS, pulls: pulls([0, 30]),
    entries: [].concat(allPass(PS, 0, PASS), allPass(PS, 30, PASS))
  });
  const a = S.assess(s, TODAY);
  assert.equal(a.supportable.basisDay, 30);
  assert.equal(a.supportable.basisIso, "2026-01-31");
  assert.equal(a.grid.length, 2);
  assert.equal(a.stats.cells, 6);
  a.grid.forEach((row) => row.cells.forEach((c) => {
    assert.ok(c.why.length > 0);                                      // every cell states its reason
    assert.ok(c.limit.source.name.length > 0);                        // and the source it was judged against
  }));
});

/* ===========================================================================
   7. The earliest failing parameter governs. Not the average.
   =========================================================================== */

test("the earliest failing parameter governs — not the average of the failures", () => {
  const fail60 = allPass(PS, 60, PASS); fail60[1].value = "4.4";       // pH out at day 60
  const fail90 = allPass(PS, 90, PASS); fail90[0].value = "5e3";       // micro out at day 90
  const s = study({
    params: PS, pulls: pulls([0, 30, 60, 90]),
    entries: [].concat(allPass(PS, 0, PASS), allPass(PS, 30, PASS), fail60, fail90)
  });
  const a = S.assess(s, TODAY);
  assert.equal(a.firstFailure.day, 60);
  assert.deepEqual(a.firstFailure.params, ["pH"]);
  assert.equal(a.supportable.days, 30);                                // the last all-clear pull point
  assert.equal(a.supportable.reason, "bounded-by-failure");
  assert.notEqual(a.supportable.days, 75);                             // the average of 60 and 90
  assert.notEqual(a.supportable.days, 60);                             // the day it failed is not supported
});

test("a parameter that fails and then appears to recover does not buy back a single day", () => {
  const fail60 = allPass(PS, 60, PASS); fail60[0].value = "5e3";       // micro out at day 60
  const s = study({
    params: PS, pulls: pulls([0, 30, 60, 90]),
    entries: [].concat(allPass(PS, 0, PASS), allPass(PS, 30, PASS), fail60, allPass(PS, 90, PASS))
  });                                                                  // day 90: everything "passes" again
  const a = S.assess(s, TODAY);
  assert.equal(a.firstFailure.day, 60);
  assert.equal(a.supportable.days, 30);
  assert.notEqual(a.supportable.days, 90);
  assert.equal(a.shelfLife.days, 30);
});

test("pull points after the failure are moot, but every one at or before it must be tested", () => {
  const fail60 = allPass(PS, 60, PASS); fail60[0].value = "5e3";
  const base = { params: PS, pulls: pulls([0, 30, 60, 90]) };
  /* day 90 never tested: the product had already failed at 60, so 90 is not outstanding */
  const done = S.assess(study(Object.assign({}, base, {
    entries: [].concat(allPass(PS, 0, PASS), allPass(PS, 30, PASS), fail60)
  })), TODAY);
  assert.deepEqual(done.blocks, []);
  assert.equal(done.supportable.days, 30);
  /* day 30 never tested: it is part of the basis for a 30-day claim, so the claim is refused */
  const gap = S.assess(study(Object.assign({}, base, {
    entries: [].concat(allPass(PS, 0, PASS), fail60)
  })), TODAY);
  assert.equal(gap.shelfLife, null);
  assert.match(gap.blocks.join(" | "), /Incomplete study: 3 of 9/);
});

test("a failure at the first pull point supports no shelf life at all", () => {
  const fail0 = allPass(PS, 0, PASS); fail0[2].obs = "deviates";
  const s = study({ params: PS, pulls: pulls([0, 30]), entries: fail0 });
  const a = S.assess(s, TODAY);
  assert.equal(a.firstFailure.day, 0);
  assert.equal(a.supportable.days, 0);
  assert.equal(a.supportable.reason, "failed-at-first-pull");
  assert.equal(a.shelfLife.days, 0);
});

/* ===========================================================================
   8. Accelerated studies: the operator's model, or no extrapolation at all.
   =========================================================================== */

function accelStudy(accel, extraSources) {
  return study({
    type: "accelerated", condition: "40 °C / 75 % RH",
    params: PS, pulls: pulls([0, 30]), accel: accel || {},
    sources: (extraSources || []).concat([{ id: "src1", name: "In-house finished-product specification FPS-07" }]),
    entries: [].concat(allPass(PS, 0, PASS), allPass(PS, 30, PASS))
  });
}

test("accelerated with no model and no factor: the observed result is reported, nothing is extrapolated", () => {
  const a = S.assess(accelStudy({}), TODAY);
  assert.equal(a.extrapolation.state, "refused");
  assert.equal(a.shelfLife, null);                                     // no number goes on a label
  assert.equal(a.supportable.days, 30);                                // the OBSERVED result still stands
  assert.match(a.extrapolation.why, /kinetic model and an acceleration factor that are yours to supply/);
  assert.match(a.extrapolation.missing.join(" | "), /no kinetic model stated/);
  assert.match(a.extrapolation.missing.join(" | "), /no acceleration factor/);
  assert.match(a.extrapolation.missing.join(" | "), /no source recorded/);
});

test("accelerated with a model but no source for it is still refused", () => {
  const a = S.assess(accelStudy({ model: "Q10 = 3 between 30 °C and 40 °C", factor: "3", sourceId: "" }), TODAY);
  assert.equal(a.extrapolation.state, "refused");
  assert.equal(a.shelfLife, null);
  assert.deepEqual(a.extrapolation.missing, ["no source recorded for the model or the factor"]);
});

test("accelerated with model, factor and source: the number carries all three", () => {
  const src = [{ id: "acc1", name: "Q10 determination, Report LAB-2025-118", dated: "2025-09-30" }];
  const a = S.assess(accelStudy({ model: "First-order, Q10 = 3 (30 °C vs 40 °C)", factor: "3", sourceId: "acc1" }, src), TODAY);
  assert.equal(a.extrapolation.state, "applied");
  assert.equal(a.extrapolation.model, "First-order, Q10 = 3 (30 °C vs 40 °C)");
  assert.equal(a.extrapolation.factorText, "3");
  assert.equal(a.extrapolation.source.name, "Q10 determination, Report LAB-2025-118");
  assert.equal(a.shelfLife.kind, "extrapolated");
  assert.equal(a.shelfLife.observedDays, 30);
  assert.equal(a.shelfLife.days, 90);
  assert.equal(a.shelfLife.batchDateIso, "2026-04-01");
});

test("an extrapolated shelf life is floored, and a zero or negative factor is refused", () => {
  const src = [{ id: "acc1", name: "Q10 determination, Report LAB-2025-118" }];
  const a = S.assess(accelStudy({ model: "First-order", factor: "1.75", sourceId: "acc1" }, src), TODAY);
  assert.equal(a.shelfLife.days, 52);                                   // 30 × 1.75 = 52.5 -> 52
  assert.match(a.shelfLife.rounding, /never rounded up/);
  const bad = S.assess(accelStudy({ model: "First-order", factor: "0", sourceId: "acc1" }, src), TODAY);
  assert.equal(bad.extrapolation.state, "refused");
  assert.match(bad.extrapolation.missing.join(" "), /greater than zero/);
});

test("an incomplete accelerated study is refused even with a sourced factor", () => {
  const src = [{ id: "acc1", name: "Q10 determination, Report LAB-2025-118" }];
  const s = accelStudy({ model: "First-order", factor: "3", sourceId: "acc1" }, src);
  s.pulls = pulls([0, 30, 60]);                                        // day 60 added, never tested
  const a = S.assess(s, TODAY);
  assert.equal(a.shelfLife, null);
  assert.equal(a.extrapolation.state, "applied");                       // the model is fine; the study is not
  assert.match(a.blocks.join(" | "), /Incomplete study/);
});

/* ===========================================================================
   9. The log is the evidence: append-only, superseding corrections, late marks.
   =========================================================================== */

test("a correction is a new entry; the original stays in the log, untouched and visible", () => {
  const first = entry({ pullId: "p30", paramId: "mi", value: "5e3", testedOn: "2026-01-31", recordedAt: "2026-01-31T18:00:00+05:30" });
  const frozen = JSON.parse(JSON.stringify(first));
  const fix = entry({
    pullId: "p30", paramId: "mi", value: "50", testedOn: "2026-01-31",
    recordedAt: "2026-02-02T11:00:00+05:30", supersedes: first.id, reason: "transcription error: lab report LAB-118 reads 50 cfu/g"
  });
  const s = study({
    params: PS, pulls: pulls([0, 30]),
    entries: [].concat(allPass(PS, 0, PASS), [first], allPass(PS, 30, PASS).slice(1), [fix])
  });
  const a = S.assess(s, TODAY);
  assert.deepEqual(first, frozen);                                      // replay mutates nothing
  assert.equal(a.log.entries.length, 7);                                // 6 results + the correction
  assert.equal(a.log.superseded[first.id], fix.id);
  const cell = a.grid[1].cells.find((c) => c.paramId === "mi");
  assert.equal(cell.entry.id, fix.id);                                  // the live value is the correction
  assert.equal(cell.state, "pass");
  assert.equal(a.supportable.days, 30);
});

test("two live results for one cell conflict — the tool will not pick one", () => {
  const a = S.assess(study({
    params: PS, pulls: pulls([0]),
    entries: [].concat(allPass(PS, 0, PASS), [entry({ pullId: "p0", paramId: "mi", value: "5e3", testedOn: "2026-01-01" })])
  }), TODAY);
  const cell = a.grid[0].cells.find((c) => c.paramId === "mi");
  assert.equal(cell.state, "conflict");
  assert.equal(a.shelfLife, null);
  assert.match(a.blocks.join(" | "), /Incomplete study/);
});

test("a correction naming an entry that is not in the log is reported, not ignored", () => {
  const a = S.assess(study({
    params: PS, pulls: pulls([0]),
    entries: [].concat(allPass(PS, 0, PASS), [entry({ pullId: "p0", paramId: "mi", value: "50", supersedes: "ghost", reason: "x" })])
  }), TODAY);
  assert.deepEqual(a.log.orphans.length, 1);
  assert.match(a.blocks.join(" | "), /name an entry that is not in this log/);
});

test("recording time and asserted test date are separate, and a late entry is marked late", () => {
  const late = allPass(PS, 30, PASS, "2026-02-14T16:30:00+05:30");       // due 2026-01-31
  const s = study({ params: PS, pulls: pulls([0, 30]), entries: [].concat(allPass(PS, 0, PASS), late) });
  const a = S.assess(s, TODAY);
  assert.equal(a.late.length, 3);
  assert.equal(a.late[0].days, 14);
  const cell = a.grid[1].cells[0];
  assert.equal(cell.late.late, true);
  assert.equal(cell.entry.testedOn, "2026-01-31");                        // what the operator asserts
  assert.equal(S.dayOfStamp(cell.entry.recordedAt).day, day("2026-02-14")); // when the tool wrote it
  assert.equal(a.supportable.days, 30);                                   // late, but still evidence
});

test("an entry recorded on or before the scheduled date is not late", () => {
  assert.equal(S.lateness({ recordedAt: "2026-01-31T09:00:00+05:30" }, day("2026-01-31")).late, false);
  assert.equal(S.lateness({ recordedAt: "2026-01-30T09:00:00+05:30" }, day("2026-01-31")).late, false);
  assert.equal(S.lateness({ recordedAt: "2026-02-01T09:00:00+05:30" }, day("2026-01-31")).days, 1);
});

/* ===========================================================================
   10. What cannot be written into the log at all.
   =========================================================================== */

test("validateEntry refuses back-dating before the study, and dates in the future", () => {
  const s = study({ params: PS, pulls: pulls([0, 30]) });
  const now = "2026-02-10T12:00:00+05:30";
  const base = { pullId: "p30", paramId: "mi", value: "50" };
  assert.deepEqual(S.validateEntry(s, Object.assign({}, base, { testedOn: "2026-01-31" }), now), []);
  assert.match(S.validateEntry(s, Object.assign({}, base, { testedOn: "2025-12-31" }), now).join(" "), /before the study start date/);
  assert.match(S.validateEntry(s, Object.assign({}, base, { testedOn: "2026-03-01" }), now).join(" "), /in the future/);
  assert.match(S.validateEntry(s, Object.assign({}, base, { testedOn: "" }), now).join(" "), /not recorded/);
  assert.match(S.validateEntry(s, Object.assign({}, base, { testedOn: "2026-02-30" }), now).join(" "), /not a real date/);
});

test("validateEntry refuses an unparseable result, an unknown cell and a bare correction", () => {
  const first = entry({ pullId: "p30", paramId: "mi", value: "50" });
  const s = study({ params: PS, pulls: pulls([0, 30]), entries: [first] });
  const now = "2026-02-10T12:00:00+05:30";
  assert.match(S.validateEntry(s, { pullId: "p30", paramId: "mi", value: "about 50", testedOn: "2026-01-31" }, now).join(" "), /not a number/);
  assert.match(S.validateEntry(s, { pullId: "p99", paramId: "mi", value: "50", testedOn: "2026-01-31" }, now).join(" "), /scheduled pull point/);
  assert.match(S.validateEntry(s, { pullId: "p30", paramId: "zz", value: "50", testedOn: "2026-01-31" }, now).join(" "), /pick a parameter/);
  assert.match(S.validateEntry(s, { pullId: "p0", paramId: "ap", testedOn: "2026-01-01" }, now).join(" "), /conforms .* or deviates/);
  assert.match(S.validateEntry(s, { pullId: "p30", paramId: "mi", value: "50", testedOn: "2026-01-31", supersedes: first.id }, now).join(" "), /needs a reason/);
  assert.match(S.validateEntry(s, { pullId: "p0", paramId: "mi", value: "50", testedOn: "2026-01-01", supersedes: first.id, reason: "x" }, now).join(" "), /same pull point and parameter/);
});

/* ===========================================================================
   11. Calendar arithmetic.
   =========================================================================== */

test("dates round-trip and impossible dates are refused", () => {
  assert.equal(S.isoFromDay(day("2026-01-01")), "2026-01-01");
  assert.equal(S.isoFromDay(day("2024-02-29")), "2024-02-29");          // leap day exists
  assert.equal(S.parseDate("2026-02-29").ok, false);                    // this one does not
  assert.equal(S.parseDate("2026-02-30").ok, false);
  assert.equal(S.parseDate("01-01-2026").ok, false);
  assert.equal(day("2026-03-02") - day("2026-01-01"), 60);
  assert.equal(S.isoFromDay(day("2026-12-31") + 1), "2027-01-01");
});

test("a duplicated or non-numeric pull point is a design error, not a silent drop", () => {
  const dup = S.assess(study({ params: PS, pulls: [{ id: "a", day: "30" }, { id: "b", day: "30" }] }), TODAY);
  assert.match(dup.blocks.join(" | "), /scheduled twice/);
  const bad = S.assess(study({ params: PS, pulls: [{ id: "a", day: "one month" }] }), TODAY);
  assert.match(bad.blocks.join(" | "), /whole number of days/);
  assert.equal(bad.shelfLife, null);
});

test("a study with no storage condition derives nothing — a shelf life without a condition is meaningless", () => {
  const s = study({
    condition: "", params: PS, pulls: pulls([0, 30]),
    entries: [].concat(allPass(PS, 0, PASS), allPass(PS, 30, PASS))
  });
  const a = S.assess(s, TODAY);
  assert.equal(a.shelfLife, null);
  assert.match(a.blocks.join(" | "), /storage condition not recorded/);
});

/* ---- law update, 22 December 2026 audit: what the derived date is called ---- */
test("the derived date is an expiry / use-by date, never only 'best before'", () => {
  assert.match(D.DATE_TERM, /expiry/i);
  assert.match(D.DATE_TERM, /use-by/i);
  assert.doesNotMatch(D.DATE_TERM, /best before/i);
  assert.match(D.DATE_TERM_NOTE, /5\(10\)\(a\)/);
  assert.match(D.DATE_TERM_NOTE, /AO 2014-0030/);
  const fssai = D.INSTRUMENTS.find((i) => i.id === "fssai-label");
  assert.match(fssai.what, /Expiry.*Use by/);
  assert.match(fssai.what, /optional/);
  const app = require("node:fs").readFileSync(require.resolve("../assets/app.js"), "utf8");
  assert.doesNotMatch(app, /Best before for batch/);
});

/* ---- review, 29 December 2026 ---- */
test("the date note says the shown date is not in the label format either country sets", () => {
  assert.match(D.DATE_TERM_NOTE, /year-month-day/);
  assert.match(D.DATE_TERM_NOTE, /DD\/MM\/YY/);
  assert.match(D.DATE_TERM_NOTE, /month in words/);
});

test("no screen or report still says the tool cites no clause, now that it cites the date-wording ones", () => {
  const fs = require("node:fs");
  for (const f of ["../index.html", "../assets/app.js", "../assets/data.js"]) {
    const t = fs.readFileSync(require.resolve(f), "utf8");
    assert.doesNotMatch(t, /asserts nothing else about either/, f);
    assert.doesNotMatch(t, /"No regulation number, clause/, f);
    assert.doesNotMatch(t, /order or wording is asserted anywhere/, f);
  }
});
