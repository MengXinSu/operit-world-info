#!/usr/bin/env python3
"""Build world-info .toolpkg (ZIP with manifest.json at archive root)."""
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(ROOT, "dist")
VERSION = "0.9.1"
ARTIFACT = os.path.join(DIST, "world-info-v%s.toolpkg" % VERSION)

FILES = [
    "manifest.json",
    "main.js",
    "packages/world_state.js",
    "shared/world.js",
    "shared/ops.js",
    "ui/index.ui.js",
    "vendor/chinese-days.min.js",
    "vendor/chinese-days.LICENSE",
    "resources/logo.svg",
    "README.md",
]


def main():
    missing = [f for f in FILES if not os.path.isfile(os.path.join(ROOT, f))]
    if missing:
        print("missing files: %s" % ", ".join(missing), file=sys.stderr)
        return 1
    os.makedirs(DIST, exist_ok=True)
    tmp = ARTIFACT + ".tmp"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zf:
        for rel in FILES:
            zf.write(os.path.join(ROOT, rel), arcname=rel)
    os.replace(tmp, ARTIFACT)
    print("built %s (%d bytes)" % (ARTIFACT, os.path.getsize(ARTIFACT)))
    with zipfile.ZipFile(ARTIFACT) as zf:
        for info in zf.infolist():
            print("  %-34s %6d" % (info.filename, info.file_size))
    return 0


if __name__ == "__main__":
    sys.exit(main())
