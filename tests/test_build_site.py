"""Unit tests for scripts/build-site.py (run: python3 -m unittest discover -s tests)."""
import contextlib
import importlib.util
import io
import pathlib
import re
import shutil
import tempfile
import unittest

REPO = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("build_site", REPO / "scripts" / "build-site.py")
bs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bs)


class BuildSite(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = pathlib.Path(tmp.name) / "repo"
        self.out = pathlib.Path(tmp.name) / "site"
        shutil.copytree(REPO, self.root, ignore=shutil.ignore_patterns(".git", "_site"))
        shutil.copyfile(REPO / "config.example.js", self.root / "config.js")

    def run_build(self):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = bs.main([str(self.out), str(self.root)])
        return code, buf.getvalue()

    def test_only_the_sites_files(self):
        code, text = self.run_build()
        self.assertEqual(code, 0, text)
        files = {p.relative_to(self.out).as_posix() for p in self.out.rglob("*") if p.is_file()}
        self.assertEqual({f.split("/")[0] for f in files if "/" in f}, {"h", "l", "look", "planas", "printables"})
        self.assertEqual(
            {f for f in files if "/" not in f},
            {"index.html", "app.js", "games.js", "test-mode.js", "svg.js", "links.js", "to-plan.js", "styles.css", "config.js"},
        )
        # of the shared look: what the pages load and the licence, not its papers
        look = {f for f in files if f.startswith("look/") and not re.fullmatch(r"look/animals/[a-z-]+\.svg", f)}
        self.assertEqual(look, {"look/tokens.css", "look/base.css", "look/tasks.css", "look/results.js", "look/animals.js", "look/animals/LICENSE.txt"})
        pictures = {p.name for p in (REPO / "look" / "animals").glob("*.svg")}
        self.assertEqual({f[len("look/animals/"):] for f in files if f.startswith("look/animals/") and f.endswith(".svg")}, pictures)
        # the week's lesson times are data in the repo, not part of the site
        self.assertTrue((self.root / "timetable" / "h.json").is_file())
        self.assertFalse([f for f in files if f.startswith("timetable/") or f.endswith(".json")])
        self.assertFalse([f for f in files if f.endswith((".md", ".sql", ".py", ".yml"))])

    def test_the_old_timetable_addresses_only_lead_to_the_plan(self):
        code, text = self.run_build()
        self.assertEqual(code, 0, text)
        for who in ("h", "l"):
            html = (self.out / who / "index.html").read_text(encoding="utf-8")
            self.assertEqual(list(bs.local_addresses(html)), ["../to-plan.js", f"../planas/?who={who}"])
            self.assertIn(f'data-who="{who}"', html)
            self.assertIn(f'content="0; url=../planas/?who={who}"', html)
            self.assertIn("default-src 'none'; script-src 'self';", html)
            for old in ("<style", "style=", "DATA", "config.js", "supabase", "tvarkaraštis"):
                self.assertNotIn(old, html)

    def test_an_unpublished_address_fails(self):
        page = self.root / "index.html"
        page.write_text(page.read_text(encoding="utf-8").replace("</body>", '<script src="new.js"></script></body>'), encoding="utf-8")
        code, text = self.run_build()
        self.assertEqual(code, 1)
        self.assertIn("index.html: new.js is not published", text)

    def test_a_missing_file_fails(self):
        (self.root / "config.js").unlink()
        code, text = self.run_build()
        self.assertEqual(code, 1)
        self.assertIn("config.js: no such file", text)

    def test_addresses(self):
        html = '<a href="../h/">x</a><a href="#top"></a><img src=\'a.png?v=1\'><script src="b.js">var s = \'<a href="no.html">\';</script><link href="https://a.example/x.css">'
        self.assertEqual(list(bs.local_addresses(html)), ["../h/", "a.png?v=1", "b.js"])


if __name__ == "__main__":
    unittest.main()
