#!/usr/bin/python3 -I
"""Moves one finished download into its site folder.

Firefox starts this for each download, sends one message and lets it exit:
    {"path": "/home/me/Downloads/a.zip", "folder": "github.com"}
It only ever moves a file that sits directly in the Downloads folder into a
subfolder of it, and it never overwrites.
"""

import itertools
import json
import os
import re
import struct
import sys
from pathlib import Path


def downloads_folder():
    """The desktop's Downloads folder, which is also Firefox's default."""
    home = Path.home()
    config = Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config") / "user-dirs.dirs"
    try:
        found = re.search(r'^\s*XDG_DOWNLOAD_DIR="(.+)"', config.read_text(), re.MULTILINE)
    except OSError:
        found = None
    return Path(found[1].replace("$HOME", str(home))) if found else home / "Downloads"


def move(path, folder):
    source = Path(path)
    downloads = downloads_folder().resolve()
    if source.parent.resolve() != downloads:
        raise ValueError("not saved directly in the Downloads folder")
    if folder in ("", ".", "..") or "/" in folder or "\0" in folder:
        raise ValueError("invalid folder name")
    if source.is_symlink() or not source.is_file():
        raise ValueError("file not found")

    target = downloads / folder
    target.mkdir(exist_ok=True)

    # "a.tar.gz" becomes "a (1).tar.gz"
    stem, extension = re.fullmatch(r"(.+?)((?:\.tar)?\.[^.]+)?", source.name, re.DOTALL).groups("")
    for n in itertools.count():
        destination = target / (f"{stem} ({n}){extension}" if n else source.name)
        try:
            # Claims the name, or fails if it is taken. Nothing can be overwritten.
            os.close(os.open(destination, os.O_CREAT | os.O_EXCL, 0o600))
        except FileExistsError:
            continue
        try:
            source.rename(destination)
        except OSError:
            destination.unlink()
            raise
        return str(destination)


def main():
    size = struct.unpack("=I", sys.stdin.buffer.read(4))[0]
    message = json.loads(sys.stdin.buffer.read(size))
    try:
        reply = {"moved": move(message["path"], message["folder"])}
    except (OSError, ValueError) as error:
        reply = {"error": str(error)}
    data = json.dumps(reply).encode()
    sys.stdout.buffer.write(struct.pack("=I", len(data)) + data)


if __name__ == "__main__":
    main()
