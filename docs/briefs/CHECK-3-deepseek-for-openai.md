# CHECK-3 — DeepSeek's model takes OpenAI's place in the check

**For:** an Opus builder. **Repo:** school-sync. **Branch:** `check-3-deepseek`.
One PR, stop at PR-open. Follows CHECK-1 and CHECK-2; decision #17, third
amendment.

## Why
The operator, 2026-12-21: drop GPT from the check. The verdict needs two readers
who each read alone, so DeepSeek's model takes OpenAI's place (the advisor's
reading); Google's stays.

## What
1. The two checking makers are `deepseek` and `google`. Everything of OpenAI's
   goes: its entry in `config/content-check.json`, its address, request body,
   stream reading, usage reading and key name. No dead code is left behind.
2. DeepSeek's request, taken from the maker's own documentation
   (api-docs.deepseek.com), not from memory, with the pages named in the code
   and in the config's `sources`: the address, the model ids, how a streamed
   reply's events look, how it reports tokens, what it offers for a reply in a
   fixed shape, the reasoning setting, the prices.
   - Model: the strongest one the documentation lists. A private trial on
     2026-12-21 used `deepseek-v4-pro` at the highest reasoning setting: one call
     took 361 s and about 42,000 output tokens. Choose the setting so that one
     round of a 6-item set stays under about 3 minutes, and say what you
     measured. The 10-minute limit on a call stays.
   - If the maker has no strict schema like the other two, use what it has
     (JSON mode) and let `parseReply` stay the guard: a reply that does not fit
     is a bad reply, asked once more, as now.
   - If the documentation offers a setting that keeps the content from being
     stored or used for training, set it. If there is none, say so in the PR and
     in SPEC §3.8; do not hide it.
   - Prices differ by hour. The cost line uses the higher one; say so in the
     config's `_about`.
3. Unchanged: the two rounds (blind, then read), each maker alone, the check of
   everything outgoing for the readers' mask words and for addresses before any
   request, the rules of CHECK-2 for streams, the one repeat after a bad reply,
   the verdict rules and exit codes, the report's shape, with `makers.deepseek`
   where `makers.openai` was.
4. Old reports name `openai`. Find everything that reads a stored report
   (the lesson queue, `nextCheck`, anything else) and make sure an old report
   does not break it; say in the PR what reads them and what happens.
5. Scripts: `scripts/content-check.sh` reads `DEEPSEEK_API_KEY` and
   `GEMINI_API_KEY` from the Keychain. `scripts/keychain-check.sh` and
   `scripts/keychain-set.sh`: `DEEPSEEK_API_KEY` joins the optional names,
   `OPENAI_API_KEY` leaves the lists. The stored OpenAI key itself is not
   touched; the operator removes it himself.
6. Text: SPEC §3.8, README, the config's `_about`, comments.

## Tests
`node --test`, both makers injected as now, the local http server for awkward
streams; no test goes to the network. The known date-dependent `focus.run` test
fails on master too.

## Acceptance (in the PR)
From the branch's worktree, with the keys read by the script itself, on two set
files the advisor names (one of H's maths sets, one of L's), at most 6 runs in
all:
- each set once: both makers `ok`, the verdict, seconds per call and the longest
  silence, the cost;
- one of the sets once more with one right answer changed to a wrong one in a
  scratch copy: the verdict must be `disagree` and DeepSeek's side must point at
  that item. If it does not, report it plainly; it is the result that matters
  most.
Print no key, no header and no task text in the PR.

## Not in this brief
Writing sets through the chain (decision #21), the nightly task and its
instructions, installing, removing the OpenAI key from the Keychain.
