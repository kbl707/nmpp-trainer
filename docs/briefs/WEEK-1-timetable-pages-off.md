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
  constants of the two pages. It stays as it is and is from now on the only
  copy of the lesson slots. Nothing in that repo is changed here; say in the PR
  that its generator script has lost its source, so the advisor files a note
  there.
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
- This time stop at the commit on the branch: do not push and do not open the
  PR. The Mac's push to GitHub is waiting on a system pop-up that only the
  operator can answer; the advisor pushes and opens the PR afterwards. Write
  the PR text into your final report instead.
