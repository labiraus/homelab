#!/usr/bin/env python3
"""Check relative inline link paths against Git spelling, even on Windows."""
import posixpath
import re
import subprocess
from pathlib import Path
from urllib.parse import unquote, urlsplit

paths = set(subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0"))
directories = {str(parent) for path in paths for parent in Path(path).parents}
errors = []
for name in sorted(paths):
    if not name.endswith(".md"):
        continue
    for line, text in enumerate(Path(name).read_text().splitlines(), 1):
        for href in re.findall(r"\]\(([^\s()]+)\)", text):
            url = urlsplit(href)
            if url.scheme or url.netloc or not url.path:
                continue
            target = posixpath.normpath(posixpath.join(posixpath.dirname(name), unquote(url.path)))
            if target not in paths and target not in directories:
                errors.append(f"{name}:{line}: missing or wrong-case link to {target}")
if errors:
    raise SystemExit("\n".join(errors))
