"""Block direct changes to backend/data (database and media, not backed up by Git).

A safety net against accidents, not a sandbox: scripts can still write there.
The import commands (python -m backend.import_*) are allowed.
"""
import json
import os
import re
import shlex
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "backend" / "data"
REMOVERS = {"rm", "rmdir", "unlink", "shred", "mv", "truncate"}
WRITERS = {"cp", "rsync", "install", "ln", "tee", "touch"}
PREFIXES = {"sudo", "command", "env", "time", "nohup", "xargs", "exec"}
SQL_WRITE = re.compile(r"\b(insert|update|delete|drop|alter|replace|create|vacuum)\b", re.I)


def resolve(token, cwd):
    token = os.path.expandvars(os.path.expanduser(token.replace("$CLAUDE_PROJECT_DIR", str(ROOT))))
    token = re.split(r"[*?\[{]", token)[0] or "."
    return Path(os.path.normpath(os.path.join(cwd, token)))


def inside(path):
    return path == DATA or DATA in path.parents


def touches(path):
    """True inside the data folder, or for a parent folder that contains it."""
    return inside(path) or path in DATA.parents


def segments(command):
    lexer = shlex.shlex(command, posix=True, punctuation_chars=";&|()<>\n")
    lexer.whitespace = " \t\r"
    lexer.whitespace_split = True
    lexer.commenters = ""
    current = []
    for token in lexer:
        if token and set(token) <= set(";&|()\n"):
            yield current
            current = []
        else:
            current.append(token)
    yield current


def dangerous(command, cwd):
    for words in segments(command):
        for index, word in enumerate(words[:-1]):
            if word and set(word) <= set("<>&|") and ">" in word and inside(resolve(words[index + 1], cwd)):
                return True
        while words and (Path(words[0]).name in PREFIXES or re.match(r"\w+=", words[0])):
            words = words[1:]
        if not words:
            continue
        name, args = Path(words[0]).name, words[1:]
        paths = [resolve(arg, cwd) for arg in args if not arg.startswith("-")]
        if name == "cd":
            cwd = str(paths[0]) if paths else str(Path.home())
        elif name in REMOVERS and any(touches(path) for path in paths):
            return True
        elif name in WRITERS and paths and (
            any(inside(path) for path in paths) if name in {"tee", "touch"} else inside(paths[-1])
        ):
            return True
        elif name == "dd" and any(arg.startswith("of=") and inside(resolve(arg[3:], cwd)) for arg in args):
            return True
        elif name in {"sed", "perl"} and any(re.match(r"-\w*i", arg) for arg in args) and any(map(inside, paths)):
            return True
        elif name == "find" and {"-delete", "-exec", "-execdir"} & set(args):
            if any(touches(path) for path in paths) and ("-delete" in args or REMOVERS & set(args)):
                return True
        elif name == "git" and "clean" in args and any(re.match(r"-\w*[xX]", arg) for arg in args):
            if not any(re.match(r"-\w*n", arg) or arg == "--dry-run" for arg in args):
                return True
        elif name == "sqlite3" and any(map(inside, paths)) and "-readonly" not in args:
            if any(SQL_WRITE.search(arg) for arg in args):
                return True
    return False


def main():
    event = json.load(sys.stdin)
    data = event.get("tool_input", {})
    cwd = event.get("cwd") or str(ROOT)
    if event.get("tool_name") == "Bash":
        command = data.get("command", "")
        try:
            blocked = dangerous(command, cwd)
        except ValueError:  # Unbalanced quotes: fall back to a plain text check.
            blocked = "backend/data" in command and bool(re.search(r"\b(rm|mv|truncate|shred)\b", command))
    else:
        target = data.get("file_path") or data.get("notebook_path")
        blocked = bool(target) and inside(resolve(target, cwd))
    if blocked:
        print("Blocked: this would change backend/data, which holds the question database and media and is "
              "not backed up by Git. Use the import commands, or ask the user to run this themselves.",
              file=sys.stderr)
        return 2
    return 0


sys.exit(main())
