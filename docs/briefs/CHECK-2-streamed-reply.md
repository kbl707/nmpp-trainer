# CHECK-2 — a long check is not cut off after 60 silent seconds

**For:** an Opus builder. **Repo:** school-sync. **Branch:** `check-2-streamed-reply`.
One PR, stop at PR-open. Follows CHECK-1; decision #17, first amendment.

## Why
First real runs of `scripts/content-check.sh` on 2026-12-17 (a set of 6 items,
four times): OpenAI answered both rounds in 17 to 19 s. Google answered the
blind round in about 14 s; its read round was closed by the other end 60.7 s
after the request, no byte received (`ECONNRESET`, `socket hang up`), every
time. TCP keep-alive probes every 15 s did not help. So something between the
Mac and the model, or the maker's own front, closes a request that is silent for
60 s. Our own limit (10 minutes) is never reached.

## What
1. Ask Google for a **streamed** reply (Interactions API, server-sent events)
   and put the events together into the same reply object that `replyText` and
   `replyUsage` read now. Take the event names and shapes from the maker's
   documentation, not from memory, and name the page in the code.
2. Do the same for OpenAI (Responses API streaming): a set of 20 items can make
   it silent for over 60 s too.
3. `store: false`, the strict schema, the two rounds, the one repeat after a bad
   reply, the 10-minute limit on the whole call, the 32 MB cap, the check of
   everything outgoing, the verdict and the report stay exactly as they are.
4. A stream that ends without its closing event, or with an error event, is not
   a whole reply: an incomplete one is a bad reply (asked once more), an error
   event is an error. Never take a partial text as an answer. Events split
   across chunks, several in one chunk, CRLF, comment lines and letters split
   in the middle of a UTF-8 sequence must all work.
5. A reply with an HTTP error is read as now (`http <status>`, 429 = a limit).
6. If the stream itself stays silent for 60 s while the model thinks and is cut,
   stop and report what you measured; do not switch to a mode that makes the
   maker keep the content (`store: true`, background mode).

Text: SPEC §3.8 (one paragraph), the comments that say "not streamed".

## Tests
`node --test`, both makers injected as now, plus a local http server that sends
events in awkward pieces and one that stops halfway. No test goes to the network.
The known date-dependent `focus.run` test fails on master too.

## Acceptance (in the PR)
From the branch's worktree, with the Keychain keys read by the script itself:
`scripts/content-check.sh --kind set --from <the 6-item set the advisor names> --out <a file in the scratchpad>`
once or twice (about $0.10 each; at most 4 runs in all): both makers `ok`, and
the time to the first byte and the longest silence of each call. Print no key,
no header and no task text in the PR.

## Not in this brief
Other models, effort levels, retries after a network error, the nightly task,
installing.
