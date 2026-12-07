"""Run the distribution workstation or build its offline ZIP with --package PATH."""
import argparse
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import webbrowser
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent
ASSETS = (
    "index.html", "document.css", "document.js", "distribution.js", "korean-font.js",
    "redaction-review.js", "vendor/mupdf/mupdf.js", "vendor/mupdf/mupdf-wasm.js",
    "vendor/mupdf/mupdf-wasm.wasm", "vendor/mupdf/LICENSE",
)


class Workstation(SimpleHTTPRequestHandler):
    def send_head(self):
        if urlsplit(self.path).path not in {"/", *("/" + name for name in ASSETS)}:
            self.send_error(404)
            return None
        return super().send_head()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package", type=Path)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    if args.package:
        with ZipFile(args.package, "w", ZIP_DEFLATED) as archive:
            for name in ASSETS:
                archive.write(ROOT / "dist" / name, "dist/" + name)
            archive.write(__file__, Path(__file__).name)
            archive.writestr("start.cmd", '@echo off\r\ncd /d "%~dp0"\r\npy -3 local_workstation.py\r\nif errorlevel 1 pause\r\n')
        return
    handler = functools.partial(Workstation, directory=str(ROOT / "dist"))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(url, flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
