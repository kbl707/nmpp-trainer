# CREDIT-1 — the stickers' credit names the authors

**For:** an Opus builder. **Branch:** `credit-1-sticker-authors` (worktree
`../nmpp-credit1`, from `origin/master`). One PR, stop at PR-open. No
database change, nothing live. Never edit `docs/BRIEF.md` or
`docs/decisions.md`.

## Why
The stickers come from Flaticon under its free licence (decision #14's
sticker note). The licence asks for a visible credit to Flaticon and to each
author. The line „Lipdukai: Flaticon.com“ names no author. The operator
keeps the free licence (2026-12-22), so the line is completed.

## The packs and their authors
Matched by look by the advisor against the pictures in `planas/stickers/`:

| Pictures | Pack | Author | Author's page |
| --- | --- | --- | --- |
| `h-hello`, `h-end`, `h-stars`, `h-back` | Alien (`stickers-pack/alien-5`) | Surfsup.Vector | `https://www.flaticon.com/authors/surfsupvector` |
| `l-hello`, `l-end`, `l-stars`, `l-back` | Fox (`stickers-pack/fox`) | stickerfolio | `https://www.flaticon.com/authors/stickerfolio` |
| `s-*` | Yellow Cat Profession (`stickers-pack/yellow-cat-profession`) | MEDZ | `https://www.flaticon.com/authors/medz` |
| `*-rew-*` (round, bright; fruit) | Lol (`stickers-pack/lol`), Food (`stickers-pack/food-289`) | Stickers | `https://www.flaticon.com/authors/stickers` |
| `*-rew-*` (comic words) | Chat (`stickers-pack/chat-98`) | DinosoftLabs | `https://www.flaticon.com/authors/dinosoftlabs` |
| `*-rew-*` (the cats) | Funny cat stickers (`stickers-pack/funny-cat-stickers`) | Valueinvestor | `https://www.flaticon.com/authors/valueinvestor` |

## What changes
1. The credit line, in both places that draw it (`stickerCredit()` in
   `app.js`, the stars screen in `planas/plan.js`), becomes exactly:
   „Lipdukų autoriai: Surfsup.Vector, stickerfolio, MEDZ, Stickers,
   DinosoftLabs ir Valueinvestor, www.flaticon.com“. Each author's name
   links to the author's page above; „www.flaticon.com“ links to
   `https://www.flaticon.com/`. All open in a new tab with
   `rel="noopener"`. Same place, same quiet style as today; it may wrap to
   two or three lines and must not push anything sideways at 768×1024, at
   1280×800 or on the iPad's width.
2. `SPEC.md`: every place that quotes „Lipdukai: Flaticon.com“ says the new
   line.
3. `planas/stickers/CREDITS.md`: the table above.
4. Tests that look for the old line look for the new one; one test holds
   the six author links.

## Not in this brief
A footer, any other text, the pictures themselves, the plan page's layout.

## Acceptance, pasted into the PR
- `node --test tests/*.test.js` passes; CI green.
- Screenshots from a local copy in mock mode: the trainer's end screen and
  the plan page's stars screen, with the new line, at 768×1024. Say where
  they are.
