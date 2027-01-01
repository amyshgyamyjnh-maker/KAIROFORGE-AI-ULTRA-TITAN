#!/usr/bin/env python3
import os
import re
import subprocess
import sys
import zipfile
from pathlib import Path, PurePosixPath

root = Path(__file__).resolve().parents[1]
secret_patterns = (
    re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
    re.compile(rb"\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b"),
    re.compile(rb"\bAIza[0-9A-Za-z_-]{30,}\b"),
    re.compile(rb"\bgh[pousr]_[A-Za-z0-9_]{30,}\b"),
    re.compile(rb"\bgithub_pat_[A-Za-z0-9_]{30,}\b"),
    re.compile(rb"\bAKIA[0-9A-Z]{16}\b"),
)
max_file_size = 30 * 1024 * 1024
max_archive_size = 128 * 1024 * 1024
blocked = False


def protected_path(value):
    normalized = value.replace("\\", "/")
    path = PurePosixPath(normalized)
    name = path.name.lower()
    if name == ".env.example":
        return False
    if name == ".env" or name.startswith(".env."):
        return True
    if name in {"key.properties", "keystore.properties"}:
        return True
    if any(part.lower() in {"data", "sessions", "uploads", "backups", "logs"} for part in path.parts):
        return True
    return name.endswith((
        ".db", ".db-wal", ".db-shm", ".sqlite", ".sqlite3",
        ".jks", ".keystore", ".p12", ".pfx", ".pem", ".key",
        ".log", ".session",
    )) or ".sqlite-" in name


def has_secret(data):
    return any(pattern.search(data) for pattern in secret_patterns)


def inspect_archive(archive_path):
    try:
        with zipfile.ZipFile(archive_path) as archive:
            total = 0
            for entry in archive.infolist():
                if protected_path(entry.filename):
                    return True
                total += entry.file_size
                if total > max_archive_size:
                    return True
                if not entry.is_dir() and entry.file_size <= max_file_size:
                    if has_secret(archive.read(entry)):
                        return True
    except (OSError, zipfile.BadZipFile):
        return True
    return False


try:
    tracked = subprocess.run(
        ["git", "ls-files", "-z"],
        cwd=root,
        check=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    ).stdout.split(b"\0")
except (OSError, subprocess.CalledProcessError):
    print("Build security check could not inspect repository tracking.", file=sys.stderr)
    sys.exit(2)

for item in tracked:
    if item and protected_path(os.fsdecode(item)):
        blocked = True
        break

if not blocked:
    for current, directories, files in os.walk(root, followlinks=False):
        current_path = Path(current)
        relative = current_path.relative_to(root)
        directories[:] = [
            directory for directory in directories
            if directory not in {".git", "node_modules", ".gradle"}
            and not (directory == "build" and "android" in relative.parts)
        ]
        for filename in files:
            candidate = current_path / filename
            relative_name = candidate.relative_to(root).as_posix()
            if protected_path(relative_name):
                blocked = True
                break
            try:
                if candidate.is_symlink():
                    candidate.resolve(strict=True).relative_to(root)
                size = candidate.stat().st_size
                if size > max_file_size:
                    continue
                if candidate.suffix.lower() == ".zip":
                    if inspect_archive(candidate):
                        blocked = True
                        break
                elif has_secret(candidate.read_bytes()):
                    blocked = True
                    break
            except (OSError, ValueError):
                blocked = True
                break
        if blocked:
            break

if blocked:
    print("Build security check failed: protected data or a secret pattern was detected.", file=sys.stderr)
    sys.exit(1)

print("Build security check passed.")
