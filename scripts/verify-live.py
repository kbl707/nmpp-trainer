#!/usr/bin/env python3
"""Check the live site against the files just published (run by deploy.yml).

    verify-live.py --base <page url> [--root DIR] [--ignore PATH ...]
                   [--tries N] [--wait SECONDS]

Walks the same files the Pages artifact holds (the stamped site folder,
scripts/build-site.py; .git and .github never count), asks the live site for each one with a
cache-defeating query and compares the bytes with the local file. A file
that comes back empty, different or not at all is a failure. Failed files
are asked again a few times (about two minutes in all by default), because
the site needs a moment after a deployment.

Prints one line per failed file and a one-line total, never a file's
content (config.js holds the site's keys). Exits non-zero on any failure.
Python standard library only.
"""
import argparse
import fnmatch
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

# What actions/upload-pages-artifact leaves out of the artifact
# (tar --exclude=.git --exclude=.github: any path part with that name).
EXCLUDED_PARTS = {".git", ".github"}


def is_ignored(rel: str, ignore) -> bool:
    """rel is a posix path relative to the root; ignore entries are exact
    paths, folders (everything under them) or fnmatch patterns."""
    for pat in ignore:
        pat = pat.strip().strip("/")
        if not pat:
            continue
        if rel == pat or rel.startswith(pat + "/") or fnmatch.fnmatchcase(rel, pat):
            return True
    return False


def list_files(root, ignore=()):
    """Sorted posix paths (relative to root) of every file that is published
    and not ignored."""
    root = pathlib.Path(root)
    out = []
    for p in root.rglob("*"):
        rel = p.relative_to(root)
        if EXCLUDED_PARTS & set(rel.parts):
            continue
        if not p.is_file():
            continue
        posix = rel.as_posix()
        if is_ignored(posix, ignore):
            continue
        out.append(posix)
    return sorted(out)


def judge(local: bytes, status, body):
    """None when the live reply equals the local file, else a short reason.
    status is the HTTP status (None when there was no reply), body the bytes
    received (None when there was no reply)."""
    if status is None:
        return "no reply"
    if status != 200:
        return f"HTTP {status}"
    if body is None or len(body) == 0:
        return f"empty (local {len(local)} bytes)" if local else None
    if len(body) != len(local):
        return f"different size (live {len(body)}, local {len(local)} bytes)"
    if body != local:
        return f"different content (same size, {len(local)} bytes)"
    return None


def file_url(base: str, rel: str, token: str) -> str:
    base = base if base.endswith("/") else base + "/"
    return f"{base}{urllib.parse.quote(rel)}?verify={token}"


def http_fetch(url: str, timeout: float = 30.0):
    """(status, body) for a GET; (None, None) when no reply came."""
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "verify-live", "Cache-Control": "no-cache", "Pragma": "no-cache"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, None
    except (urllib.error.URLError, OSError):
        return None, None


def verify(root, base, files, fetch=http_fetch, tries=7, wait=20.0, sleep=time.sleep, clock=time.time):
    """Check every file; ask failed ones again, up to `tries` rounds with
    `wait` seconds between rounds. Returns {path: reason} of the files that
    still fail after the last round."""
    root = pathlib.Path(root)
    pending = list(files)
    failed = {}
    for attempt in range(1, tries + 1):
        token = f"{int(clock() * 1000)}-{attempt}"
        failed = {}
        for rel in pending:
            local = (root / rel).read_bytes()
            status, body = fetch(file_url(base, rel, token))
            reason = judge(local, status, body)
            if reason:
                failed[rel] = reason
        if not failed:
            return {}
        pending = sorted(failed)
        if attempt < tries:
            print(f"verify-live: try {attempt}/{tries}: {len(failed)} file(s) not yet right, asking again in {wait:g}s", flush=True)
            sleep(wait)
    return failed


def main(argv=None):
    ap = argparse.ArgumentParser(description="Compare the live site with the published files.")
    ap.add_argument("--base", required=True, help="the site's base address, e.g. the deploy step's page_url")
    ap.add_argument("--root", default=".", help="folder that was published (default: .)")
    ap.add_argument("--ignore", action="append", default=[], help="path, folder or pattern to leave out (repeatable)")
    ap.add_argument("--tries", type=int, default=7, help="rounds before giving up (default 7)")
    ap.add_argument("--wait", type=float, default=20.0, help="seconds between rounds (default 20)")
    args = ap.parse_args(argv)

    files = list_files(args.root, args.ignore)
    if not files:
        print(f"verify-live: FAILED — no files found under {args.root}")
        return 1
    failed = verify(args.root, args.base, files, tries=max(1, args.tries), wait=args.wait)
    for rel, reason in sorted(failed.items()):
        print(f"verify-live: FAIL {rel}: {reason}")
    if failed:
        print(f"verify-live: FAILED — {len(failed)} of {len(files)} file(s) differ from the build at {args.base}")
        return 1
    print(f"verify-live: OK — {len(files)} file(s) equal to the build at {args.base}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
