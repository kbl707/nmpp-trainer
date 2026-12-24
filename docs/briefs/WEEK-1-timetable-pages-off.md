# WEEK-1 — the weekly timetable pages go; their addresses lead to the day plan

Decision #24 (operator, 2026-12-24). One branch, one PR. Read `CLAUDE.md` first.

## Why

A child's day is shown in two places: the old weekly timetable (`/h/`, `/l/`)
and the day plan (`/planas/`). The operator wants one. The weekly pages are
removed; whoever opens their address (a bookmark, a home-screen icon, an old
link) lands on the day plan of the same child.

## What to build

1. `h/index.html` and `l/index.html` stop being timetables. Each becomes a small
   page that sends the visitor on to the day plan of that child:
   - `/h/` → `../planas/?who=h`
   - `/l/` → `../planas/?who=l`
   - a `?date=YYYY-MM-DD` on the old address is carried over when it is a real
     calendar date (`/h/?date=2026-12-29` → `../planas/?who=h&date=2026-12-29`);
     any other parameter, a broken date and the `#…` part are dropped;
   - `location.replace`, so the old address does not stay in the history and
     „Atgal“ does not bounce;
   - without scripts: a `<meta http-equiv="refresh">` to the plain address of
     that child, and one visible link „Atidaryti dienos planą“.
   No timetable markup, data, styles or Supabase call is left in the two files.
2. The page policy of the site applies to the two new pages as to every other
   page (see the `Content-Security-Policy` meta of `index.html` and
   `planas/index.html`): `default-src 'none'`, scripts only from the site
   itself, so no inline script. Put the few lines of code in one small file
   that both pages load, list it in `FILES` of `scripts/build-site.py`, and
   keep the date check a pure function that a test can call.
3. `l/uzduotys/` (L's trainer) is not touched: same files, same address.
4. Nothing on the site links to `/h/` or `/l/` today (check again; fix any link
   you find so it points at the day plan).
5. Docs in this repo that describe the weekly pages are brought in line:
   `SPEC.md` (the sentence about the timetable pages' „Atidaryti užduotis →“
   link, and any other passage about `/h`, `/l` as timetables), `README.md`,
   the comment over `FILES`. Do not edit `docs/BRIEF.md` or `docs/decisions.md`.

## Not in this brief

- The day plan itself (`planas/*`): no change.
- The sibling repo's `config/timetable.json` was generated once from the `DATA`
  constants of the two pages. Nothing in that repo is changed here; say in the
  PR that its generator script must read the new data files (see the addition
  below), so the advisor files a brief there.
- No database change.

## Tests and proof for the PR

- A test of the date check and of the address built for each child, with and
  without a date, with a broken date, with extra parameters.
- `node --test tests/*.test.js` and the Python tests pass; `scripts/build-site.py`
  into a scratch folder lists both pages and the new script, and nothing of the
  old timetables is in the output.
- From a local build served on a local address: `/h/` ends on the plan of H,
  `/l/` on the plan of L, `/h/?date=<a real date>` on that date; the browser
  console shows no policy refusal on the two pages; `l/uzduotys/` still opens
  the trainer. Put the observed final addresses and the console output in the
  PR text. (The preview launcher cannot read folders under the documents
  directory: serve the build from the scratch folder.)

## Rules

- The repo is public: children are H and L only; no names, no places.
- Page text in Lithuanian, plain and literal.
- Never commit `.claude/launch.json`.
- Stop and report if the repo contradicts this brief.
- Stop at PR-open. (While the first commit was built, pushes were blocked by a
  system pop-up on the Mac; it has been answered. If a push does not finish
  within a minute, stop and report; do not retry and do not push another way.)


## Addition, 2026-12-24 — the week's lesson times are kept as data

Operator, the same day, on hearing that the lesson times would leave the repo:
the weekly plan with its times must be kept somewhere. Chosen: the page goes,
the times stay as data.

6. Add `timetable/h.json` and `timetable/l.json`: for each child the two
   constants of the old page, unchanged in content and order, as
   `{ "days": <the old DAYS>, "slots": <the old DATA> }` (times are Vilnius
   times, as on the old page; say so in a `"note"` field of the file). Take
   them from the pages as they are on `master`, not retyped.
7. The files are data, not part of the published site: they are not listed in
   `FILES`, and the build test says so.
8. A test: both files parse, hold seven day entries and a slot list for each
   day the old page had, and equal the old constants (compare with the pages at
   the commit before this branch, read through `git show`, or with a fixture
   made from them in the same commit).
9. `README.md` says what the files are and that the sibling repo's
   `config/timetable.json` is made from them. `SPEC.md` §8.1 names them.
10. Two small things found in the first round, in the same PR: add `to-plan.js`
    to the `node --check` list of `.github/workflows/deploy.yml`; correct the
    one comment in `planas/plan.js` that still says the timetables read the
    device token (a comment only, no code change in `planas/*`).

