"""Scan tracked source and built public text without printing credential values."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys

from detect_secrets import SecretsCollection
from detect_secrets.settings import default_settings

ROOT = Path(__file__).resolve().parents[1]


def safe_reference_route(route):
    relative = PurePosixPath(route)
    return (bool(route) and route != '.' and relative.as_posix() == route and not relative.is_absolute()
            and not any(part in ('..', '.') for part in relative.parts)
            and ':' not in route and '\\' not in route)


def reject_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('Duplicate reference digest path')
        result[key] = value
    return result


def verified_reference_digest(line):
    match = re.fullmatch(r'\s*"([^"\\]+)": "([a-f0-9]{64})",?\s*', line)
    if not match:
        return False
    route, expected = match.groups()
    if not safe_reference_route(route):
        return False
    manifest = ROOT / 'website/reference-sha256.json'
    if not manifest.is_file() or manifest.is_symlink() or not manifest.resolve().is_relative_to(ROOT.resolve()):
        return False
    try:
        entries = json.loads(manifest.read_text(encoding='utf-8'), object_pairs_hook=reject_duplicate_keys)
    except (ValueError, OSError):
        return False
    if not isinstance(entries, dict) or any(
        not safe_reference_route(key) or not isinstance(value, str) or not re.fullmatch(r'[a-f0-9]{64}', value)
        for key, value in entries.items()
    ) or entries.get(route) != expected:
        return False
    output = ROOT / 'public-build'
    target = output.joinpath(*PurePosixPath(route).parts)
    if not (output / '.kaz-website-build').is_file() or output.is_symlink():
        return False
    if not target.is_file() or target.is_symlink() or not target.resolve().is_relative_to(output.resolve()):
        return False
    # The value must actually be the digest of this built public file.
    # A hex-shaped token placed in the reference is still a finding.
    try:
        with target.open('rb') as stream:
            return hashlib.file_digest(stream, 'sha256').hexdigest() == expected
    except OSError:
        return False


def intentional_fixture(path, finding, line):
    if finding['type'] == 'Hex High Entropy String' and path == 'website/reference-sha256.json':
        return verified_reference_digest(line)
    if finding['type'] == 'Hex High Entropy String' and path == 'docs/validation-report.json':
        return bool(re.fullmatch(r'\s*"source_digest": "[a-f0-9]{64}"\s*', line))
    if finding['type'] == 'Basic Auth Credentials' and path in ('successor/test_successor.py', 'tests/test_security_audit.py'):
        return bool(re.search(r'https?://user:(secret|pass)@(127\.0\.0\.1|api\.myanimelist\.net)', line))
    return False


def main():
    tracked = subprocess.check_output(['git', 'ls-files', '-z'], cwd=ROOT).decode().split('\0')
    paths = [ROOT / name for name in tracked if name]
    # Include new candidate files before their first commit as well.
    paths += [ROOT / name for name in subprocess.check_output(['git', 'ls-files', '--others', '--exclude-standard', '-z'], cwd=ROOT).decode().split('\0') if name]
    for directory in ('build', 'dist', 'public-build'):
        tree = ROOT / directory
        if not tree.is_symlink():
            paths += [p for p in tree.rglob('*') if p.is_file()]
    findings = []
    with default_settings():
        for path in sorted(set(paths)):
            if not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(ROOT.resolve()):
                continue
            collection = SecretsCollection()
            collection.scan_file(str(path))
            rows = collection.json().get(str(path), [])
            if rows:
                lines = path.read_text(encoding='utf-8', errors='replace').splitlines()
                relative = path.relative_to(ROOT).as_posix()
                for row in rows:
                    if not intentional_fixture(relative, row, lines[row['line_number'] - 1]):
                        findings.append({'path': relative, 'line': row['line_number'], 'type': row['type']})
    print(json.dumps({'files_considered': len(set(paths)), 'findings': findings}, indent=2))
    return bool(findings)


if __name__ == '__main__':
    sys.exit(main())
