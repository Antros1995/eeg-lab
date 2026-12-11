"""Serves the eeg-iphone/web folder on http://127.0.0.1:5057 and opens the browser.

Used to try the shared interface in Chrome on the PC: the browser Bluetooth (Web Bluetooth) only works
from localhost/127.0.0.1 or from https, not by opening the file with a double click.

It also serves the sessions of the PC tiles (<repository>/data/sessioni, read-only) on /recordings/sessioni/,
the same address where the iPhone app finds its own: so the Analysis section in the PC browser shows them.

Usage:  python tools/web_server.py [--port 5057] [--no-browser] [--sessions FOLDER]
Ctrl+C (or closing the window) stops it.
"""

import argparse
import functools
import http.server
import pathlib
import posixpath
import urllib.parse
import webbrowser

WEB = pathlib.Path(__file__).resolve().parent.parent / "web"
PC_SESSIONS = pathlib.Path(__file__).resolve().parents[2] / "data" / "sessioni"
SESSIONS_PREFIX = "/recordings/sessioni/"


class Handler(http.server.SimpleHTTPRequestHandler):
    sessions = PC_SESSIONS

    # On Windows the registry may say that .js is "text/plain": the JavaScript modules would not start.
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json",
        ".csv": "text/csv; charset=utf-8",
        ".svg": "image/svg+xml",
    }

    def translate_path(self, path):
        # /recordings/sessioni/<...> → <sessions folder>/<...> (no "..": it stays inside)
        route = urllib.parse.unquote(urllib.parse.urlsplit(path).path)
        if route.startswith(SESSIONS_PREFIX):
            rest = posixpath.normpath(route[len(SESSIONS_PREFIX):])
            parts = [p for p in rest.split("/") if p and p != "."]
            if any(p == ".." or p.startswith(".") for p in parts):
                return str(self.sessions / "__does_not_exist__")
            return str(self.sessions.joinpath(*parts))
        return super().translate_path(path)

    def list_directory(self, path):
        self.send_error(404, "Folder listing not available")
        return None

    def end_headers(self):
        # No cache: after a change it is enough to reload the page.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, default=5057)
    parser.add_argument("--no-browser", action="store_true", help="do not open the browser")
    parser.add_argument("--sessions", type=pathlib.Path, default=PC_SESSIONS,
                        help="folder with the sessions of the PC tiles (default: data/sessioni next to this repository)")
    args = parser.parse_args()

    Handler.sessions = args.sessions.resolve()
    address = f"http://127.0.0.1:{args.port}/"
    server = http.server.ThreadingHTTPServer(
        ("127.0.0.1", args.port), functools.partial(Handler, directory=str(WEB))
    )
    print(f"EEG Lab interface on {address}  (Ctrl+C to stop)")
    if not args.no_browser:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
