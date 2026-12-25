#!/usr/bin/env python3
"""Serve one course locally the way its artifact is served: the course folder at /,
and interactive/engine/ at /engine/ (each course's index.html loads engine/app.js, engine/lib.js, engine/course.css).

Usage:  python interactive/engine/serve.py <topic> [port]     (binds 127.0.0.1 only)
"""
import functools
import http.server
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if clean.startswith("/engine/"):
            return str(HERE / clean[len("/engine/"):])
        return super().translate_path(path)


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    course = HERE.parent / sys.argv[1]
    if not (course / "index.html").exists():
        raise SystemExit(f"no course at {course}")
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 8765
    handler = functools.partial(Handler, directory=str(course))
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as httpd:
        print(f"serving {course.name} on http://127.0.0.1:{port}/")
        httpd.serve_forever()


if __name__ == "__main__":
    main()
