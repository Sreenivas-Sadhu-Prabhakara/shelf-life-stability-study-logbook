# Shelf-life &amp; stability study logbook

Schedule the pull points, log every result against **your** acceptance limits from **your**
standard, and get an expiry / use-by date that prints the whole basis it rests on — or a plain
refusal and a count of what is still untested. Runs entirely in your browser: no account,
no server, no network call of any kind. Part of the **Open MSME** family of free tools for
micro and small businesses in **India and the Philippines**.

Live tool: <https://sreenivas-sadhu-prabhakara.github.io/shelf-life-stability-study-logbook/>

## Read this first

**This tool ships no limit, no threshold and no example study — not one.** No micro
criterion, no pH band, no water-activity cut-off, no pull-point schedule, no acceleration
factor, no worked example. An expiry / use-by date derived here goes on a label and somebody
eats the product on the strength of it. A seeded limit that is too loose, or a borrowed
Q<sub>10</sub>, produces a confident date for food that has already spoiled — and an
example is worse than useless, because users copy the numbers out of it. So **every
acceptance limit is yours**, loaded from your own finished-product specification, your
customer's specification or your lab's report, and stamped with that source. A limit with
no source recorded is **unverified**, and the tool refuses to derive anything from it.

**A missing result is never a pass.** While any scheduled pull point in the governing part
of the study is untested, overdue, unjudgeable or conflicting, no shelf life is issued and
the count of what is outstanding is printed instead.

**An accelerated study is not extrapolated on an assumed model.** Without a kinetic model
and an acceleration factor that *you* supply and source, the tool reports the observed
result at each pull point and nothing more.

**The study report is this tool's own working layout**, not a reproduction of any
prescribed form, dossier annexe or laboratory report format. The layout lives in exactly
one file, [`assets/data.js`](assets/data.js) — change it there and every report changes.
**Check it against the form your authority or your customer actually asks for, as it reads
today, before you file or submit it.**

## What it does

**Set up a study.** One product, one batch, one pack, one storage condition, a start date
that is day 0, and the pull points your own protocol pulls a sample on — whole days from
day 0. Real-time or accelerated.

**Load your limits.** List the documents your acceptance limits come from, then add the
parameters you test: a maximum (micro counts, moisture), a minimum (acidity), a range (pH,
water activity), or an observation judged against your own written criterion (appearance,
odour, taste). Each limit names the source it came from. One without a source shows as
**UNVERIFIED** and judges nothing.

**Log results.** Every entry is appended; nothing is edited or deleted. The recording time
is taken from the device clock and is never editable; the date you assert the test was done
on is a separate, clearly-labelled field, and the two are printed side by side. A result
recorded after its scheduled date is marked **late** — recorded, not hidden. A mistake is
fixed by a new entry that **supersedes** the original, with a reason; both stay on the
report.

**Get the derivation, or the refusal.** Every pull point × every parameter is in exactly
one state — tested-pass, tested-FAIL, cannot-judge, no-limit-loaded, conflicting, overdue,
or not-yet-due — and only a tested pass counts as evidence. The tool then derives the
supportable shelf life, or refuses and tells you exactly how many results are outstanding
and which.

**Print the report.** The report *is* the basis: product and pack, the study design, every
limit with its source, every pull point with every result, the derivation and what it rests
on, the extrapolation with its model and factor, the full entry log with every correction,
and the instruments you named. Print it for the dossier, or download the whole logbook as
JSON for your own backup.

## How the derivation works

* **The earliest failure governs, and nothing after it counts.** If any parameter fails at
  day D, the product had failed by day D. The supportable life is the last pull point
  before D at which *everything* passed — not D itself, not the average of the failures,
  and not a later pull point where a parameter appears to recover. A reading that climbs
  back inside the limit after a failure does not buy back a single day.
* **While anything is outstanding, nothing is issued.** Any untested, overdue, unjudgeable
  or conflicting cell at or before the governing pull point blocks the derivation. Pull
  points *after* a failure are moot — the product had already failed — so they are not
  counted against you.
* **With every pull point passed, the answer is the longest tested interval and not one day
  more.** A study that ran to day 90 is evidence for 90 days. It is not evidence for 100,
  for "about four months", or for anything the marketing would prefer.
* **Accelerated: the operator's model or nothing.** With a kinetic model, an acceleration
  factor and a source for both, the extrapolated days are the observed days × the factor,
  rounded **down** to a whole day; all three are printed on the face of the report beside
  the number. Without them, the observed result at each pull point is reported and nothing
  is extrapolated.
* **Exact decimals, and qualifiers kept as qualifiers.** Limits and results are parsed as
  exact decimals over big integers and compared as intervals — never as binary floats.
  `<10` against a limit of ≤100 is a **pass** because every possible value is inside;
  `<1000` against a limit of ≤100 is **cannot judge**, because the true value may be either
  side. Counts written `1e5`, `1.5x10^4` or `2.2×10³` are accepted. A result that cannot be
  parsed is refused at entry rather than stored as zero.

## Who it's for

Packaged-food, bakery, beverage and sauce/pickle manufacturers who must put a defensible
expiry or use-by date on a label, and who need a study to stand behind the number when
a product spoils early or an auditor, a buyer or a registration officer asks what the date
was based on.

## The named rules it implements

It names two real requirements. The only thing it asserts about them is what the derived date
is called on a label (row 3, sourced). No prescribed study design, limit, fee, deadline or
penalty is asserted.

| Rule | What this tool does with it | Status |
|---|---|---|
| **Food Safety and Standards (Labelling and Display) Regulations, 2020** (made under the Food Safety and Standards Act, 2006) | Named as the instrument requiring a date declaration on packaged food. The regulations require the declaration; they do not tell you what the date is — the basis for the number is the manufacturer's own, and this logbook records that basis | Named. Only the date wording of reg. 5(10)(a) is asserted (next rows but one); **no date format or penalty is asserted.** The reference, version and authority are fields you fill in from your own copy |
| **FDA Philippines — product registration: stability / shelf-life substantiation** (Agency constituted under the Food and Drug Administration Act of 2009, Republic Act No. 9711) | Produces the study record that substantiates a shelf life claimed on the label | Named only. **No circular number, prescribed study duration, pull-point interval or acceptance limit is asserted.** **Check current rules** |
| **What the derived date is called** — India: Labelling and Display Regulations 2020, reg. 5(10)(a) ([compendium of 4 December 2026](https://www.fssai.gov.in/docs/food-law/regulations/Comp_Labelling_Display_Version_IX_04_12_2026.pdf)); Philippines: AO 2014-0030, VI.A.8 ([FDA Philippines](https://www.fda.gov.ph/administrative-order-no-2014-0030/)) | The derived date is shown as an **“Expiry / use-by date”**. In India it goes with the date of manufacture or packing and “Best before” may only be optional extra wording; in the Philippines the terms are expiry, use-by or consume-before, and “best before” is not one of them | Checked 22 December 2026. Neither rule changed in 2026. The date format each country prescribes is **not** applied by this tool — check it on the label |
| Micro criteria, pH, water activity, moisture, organoleptic criteria | Yours, loaded from your own standard or your lab's specification and stamped with that source | **Nothing is seeded.** No default, no example, no table. An unsourced limit is unverified and judges nothing |
| Pull-point schedule and study duration | Yours, from your own protocol | **Nothing is seeded.** No interval is suggested |
| Kinetic model and acceleration factor | Yours, with a source | **Nothing is seeded.** Without all three the tool refuses to extrapolate |
| Study report layout | **This tool's own working layout**, in one file ([`assets/data.js`](assets/data.js)) | Disclosed as this tool's own in the UI, in the printed report and here. Not a prescribed form |

Every figure a regulator, a buyer or a customer could rely on is one you entered. The tool
states no rate, threshold, slab, interval, deadline or penalty of its own anywhere.

## Install and run

There is nothing to install. Open the live link above, or run it locally:

```sh
git clone https://github.com/Sreenivas-Sadhu-Prabhakara/shelf-life-stability-study-logbook.git
cd shelf-life-stability-study-logbook
python3 -m http.server 8000     # then open http://127.0.0.1:8000/
```

You can also open `index.html` straight from disk.

Tests (Node 18 or newer, no dependencies):

```sh
node --test
```

The suite covers the exact-decimal arithmetic, the interval comparison that produces
"cannot judge", the unsourced-limit refusal, the no-limits-loaded case, every blocking
state, the earliest-failure rule, the fail-then-recover case, the longest-tested-interval
bound, accelerated refusal and extrapolation, the append-only log with superseding
corrections and late marks, and the entry validation that refuses back-dating.

## Scope and accuracy — what it does NOT do

* **It does not tell you what your limits are.** It has none, it will never suggest one,
  and it cannot tell you whether the limits you loaded are the right ones for your product.
  That is your specification, your lab and your food-safety plan.
* **It does not make you compliant, registered or certified**, and it does not replace a
  laboratory, a HACCP study, a challenge study or a predictive-microbiology model.
* **It decides nothing your own limits and results do not already say.** A derived number
  is arithmetic over what you logged, not an opinion about your product.
* **It has no per-pull-point test plan.** Every parameter you set up is treated as due at
  every pull point, so a parameter you did not test at a pull point shows as outstanding.
  That is the conservative reading, on purpose.
* **It applies no statistical model**, no regression, no confidence interval and no safety
  margin of its own. If you want a margin on the derived life, apply it yourself and record
  why.
* **Append-only, not tamper-evident.** There is no edit path and no delete path for an
  entry, corrections supersede rather than overwrite, the recording stamp is never editable,
  and every total is replayed from the log rather than stored. That is an append-only
  register — it is *not* cryptographically tamper-evident, and anyone who can reach this
  browser's local storage can alter the stored file directly without this tool detecting it.
  Keep the printed report and the JSON export as your record.
* **Nothing syncs.** The logbook is in this browser's local storage on this device only.
  There is no account and no server, so a study logged on the shop computer is not on the
  phone. Anyone with access to this browser profile can read it. Use the JSON download for
  backup.
* **Dates are whole days on the civil calendar.** Months are not used, because "three
  months" is a different number of days depending on where it starts.

## Alongside this tool

* [Mithai tray-date &amp; festival production planner](https://sreenivas-sadhu-prabhakara.github.io/mithai-tray-date-festival-production/) — prints a dated best-before card per tray and deliberately refuses to seed any shelf life. **This logbook is where that number is supposed to come from.**
* [Nutrition panel builder](https://sreenivas-sadhu-prabhakara.github.io/nutrition-panel-builder/) — the rest of the label the date goes on.
* [FSSAI annual return D1/D2 filer](https://sreenivas-sadhu-prabhakara.github.io/fssai-annual-return-d1-d2-filer/) — the annual return for the licence under which you sell it.

MIT licensed. Part of [Open MSME](https://sreenivas-sadhu-prabhakara.github.io/openmsme/).
