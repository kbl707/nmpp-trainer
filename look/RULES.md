# The look: rules

These hold on every page that uses this folder.

1. One main button on a screen. Anything else that can be pressed is a second
   button or a link. A list that grows sits behind a small link.
2. The main button is square-cornered with a 3D lower edge. No picture and no
   emoji on a button.
3. Blue is what can be pressed. Orange is what was measured, and is never
   text. Green means right or went up, and always comes with a mark and a
   word. Red is a wrong answer in a task and its mark: soft, and always with
   the word. No count, chart or statistic turns red.
4. Right and wrong are shown by a mark and a word, never by colour alone. A
   wrong task says „neteisingai“.
5. Results are counted in tasks: „teisingai X iš Y užduočių“.
6. No weight above 600 and none below 400. Headings are 500.
7. Two typefaces: Figtree for the interface, Atkinson Hyperlegible Next for
   what is part of a task.
8. No colour is written outside `tokens.css`, except white.
9. One animal and one nickname on a screen.
10. One word for one thing, on every page. Every word a parent meets is
    explained where it first appears.
11. Page text is plain and literal. No metaphors.
12. Help text sits in its own block, not on the main button.
13. One set of marks. A task that ended right or wrong, inside a set or in a
    list of results, uses the same ring and the same word. A wrong try with
    another one left has no ring: the answer itself turns soft red, with one
    line under it.
14. A solution is a soft panel with no border. A border means a field.
15. A place in a set is counted in tasks, like its result: „5 užduotis iš 12“.

`results.js` and `tasks.css` are for a site that runs the task code: they need
`NMPPGames` and `NMPPSvg` on the window.

Change a file here only in the source repo, then run `look.py manifest` and
copy the folder. A copy is never edited by hand.
