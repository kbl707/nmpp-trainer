"""Unit tests for scripts/verify-live.py (run: python3 -m unittest discover -s tests)."""
import importlib.util
import pathlib
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).resolve().parent.parent / "scripts" / "verify-live.py"
spec = importlib.util.spec_from_file_location("verify_live", SCRIPT)
vl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vl)

BASE = "https://example.test/site/"


class FakeFetcher:
    """Answers from a table {path: [(status, body), ...]}, one entry per ask;
    the last entry repeats. Records every path asked for."""

    def __init__(self, replies):
        self.replies = replies
        self.asked = []

    def __call__(self, url):
        assert url.startswith(BASE), url
        rel, _, query = url[len(BASE):].partition("?")
        assert query.startswith("verify="), url
        self.asked.append(rel)
        seq = self.replies[rel]
        n = self.asked.count(rel)
        return seq[min(n, len(seq)) - 1]


class Site(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.tmp.name)
        self.write("index.html", b"<html>hello</html>")
        self.write("planas/plan.css", b"body{color:red}")
        self.write("config.js", b"window.NMPP_CONFIG={}")
        self.write(".gitignore", b"config.js\n")
        self.write(".git/HEAD", b"ref: refs/heads/master\n")
        self.write(".github/workflows/deploy.yml", b"name: x\n")
        self.sleeps = []

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, rel, data):
        p = self.root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)

    def local(self, rel):
        return (self.root / rel).read_bytes()

    def run_verify(self, replies, files=None, tries=3):
        fetch = FakeFetcher(replies)
        files = files if files is not None else ["index.html"]
        failed = vl.verify(self.root, BASE, files, fetch=fetch, tries=tries, wait=1, sleep=self.sleeps.append)
        return failed, fetch


class ListFiles(Site):
    def test_walks_published_files_without_git_and_github(self):
        self.assertEqual(vl.list_files(self.root), [".gitignore", "config.js", "index.html", "planas/plan.css"])

    def test_ignored_path_folder_and_pattern(self):
        self.assertEqual(vl.list_files(self.root, ["config.js"]), [".gitignore", "index.html", "planas/plan.css"])
        self.assertEqual(vl.list_files(self.root, ["planas"]), [".gitignore", "config.js", "index.html"])
        self.assertEqual(vl.list_files(self.root, ["*.css", ".gitignore"]), ["config.js", "index.html"])


class Judge(unittest.TestCase):
    def test_reasons(self):
        local = b"abcdef"
        self.assertIsNone(vl.judge(local, 200, b"abcdef"))
        self.assertEqual(vl.judge(local, 200, b""), "empty (local 6 bytes)")
        self.assertEqual(vl.judge(local, 200, b"abc"), "different size (live 3, local 6 bytes)")
        self.assertEqual(vl.judge(local, 200, b"abcdeX"), "different content (same size, 6 bytes)")
        self.assertEqual(vl.judge(local, 404, None), "HTTP 404")
        self.assertEqual(vl.judge(local, None, None), "no reply")

    def test_reason_never_holds_content(self):
        secret = b"SECRET-KEY-123"
        for status, body in ((200, b""), (200, b"x"), (200, b"SECRET-KEY-124"), (500, None)):
            self.assertNotIn("SECRET", vl.judge(secret, status, body) or "")


class Verify(Site):
    def test_whole_file_passes(self):
        failed, fetch = self.run_verify({"index.html": [(200, self.local("index.html"))]})
        self.assertEqual(failed, {})
        self.assertEqual(fetch.asked, ["index.html"])
        self.assertEqual(self.sleeps, [])

    def test_empty_reply_fails(self):
        failed, fetch = self.run_verify({"index.html": [(200, b"")]})
        self.assertEqual(failed, {"index.html": "empty (local 18 bytes)"})
        self.assertEqual(len(fetch.asked), 3)  # asked again on every round

    def test_shorter_reply_fails(self):
        failed, _ = self.run_verify({"index.html": [(200, self.local("index.html")[:-1])]})
        self.assertEqual(failed, {"index.html": "different size (live 17, local 18 bytes)"})

    def test_same_length_other_bytes_fails(self):
        body = bytearray(self.local("index.html"))
        body[3] ^= 1
        failed, _ = self.run_verify({"index.html": [(200, bytes(body))]})
        self.assertEqual(failed, {"index.html": "different content (same size, 18 bytes)"})

    def test_404_fails(self):
        failed, _ = self.run_verify({"index.html": [(404, None)]})
        self.assertEqual(failed, {"index.html": "HTTP 404"})

    def test_right_on_third_try_passes(self):
        good = self.local("index.html")
        failed, fetch = self.run_verify({"index.html": [(200, b""), (404, None), (200, good)]}, tries=3)
        self.assertEqual(failed, {})
        self.assertEqual(len(fetch.asked), 3)
        self.assertEqual(self.sleeps, [1, 1])

    def test_only_failed_files_are_asked_again(self):
        replies = {
            "index.html": [(200, self.local("index.html"))],
            "planas/plan.css": [(200, b""), (200, self.local("planas/plan.css"))],
        }
        failed, fetch = self.run_verify(replies, files=["index.html", "planas/plan.css"])
        self.assertEqual(failed, {})
        self.assertEqual(fetch.asked, ["index.html", "planas/plan.css", "planas/plan.css"])

    def test_ignored_path_is_not_asked_for(self):
        files = vl.list_files(self.root, ["config.js"])
        replies = {f: [(200, self.local(f))] for f in files}  # no entry for config.js: asking it would KeyError
        failed, fetch = self.run_verify(replies, files=files)
        self.assertEqual(failed, {})
        self.assertNotIn("config.js", fetch.asked)
        self.assertEqual(sorted(fetch.asked), files)

    def test_url_is_quoted_and_cache_defeating(self):
        url = vl.file_url("https://example.test/site", "a b/č.html", "123-1")
        self.assertEqual(url, "https://example.test/site/a%20b/%C4%8D.html?verify=123-1")


if __name__ == "__main__":
    unittest.main()
