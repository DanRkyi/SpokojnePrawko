"""After an edit, run the checks for that part of the project. Exit 2 reports failures to Claude."""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FRONTEND = ROOT / "frontend"


def main():
    raw = json.load(sys.stdin).get("tool_input", {}).get("file_path")
    if not raw:
        return 0
    path = Path(raw).resolve()
    if not path.is_relative_to(ROOT):
        return 0
    parts = path.relative_to(ROOT).parts
    checks = []
    if parts[0] == "backend" and path.suffix == ".py":
        checks.append(([str(ROOT / ".venv/bin/python"), "-m", "unittest", "discover", "-s", "backend/tests"], ROOT))
    elif (parts[0] == "frontend" and path.suffix in {".ts", ".tsx", ".mjs"}
          and not {"node_modules", ".next"} & set(parts)):
        tools = FRONTEND / "node_modules/.bin"
        checks.append(([str(tools / "tsc"), "--noEmit"], FRONTEND))
        if path.exists():
            checks.append(([str(tools / "eslint"), str(path)], FRONTEND))
    failures = []
    for command, cwd in checks:
        name = Path(command[0]).name if cwd == FRONTEND else "backend tests"
        try:
            result = subprocess.run(command, cwd=cwd, capture_output=True, text=True, timeout=40)
        except (OSError, subprocess.TimeoutExpired) as error:
            failures.append(f"{name} could not run: {error}")
            continue
        if result.returncode:
            failures.append(f"{name} failed:\n{(result.stdout + result.stderr).strip()[-4000:]}")
    if failures:
        print("\n\n".join(failures), file=sys.stderr)
        return 2
    return 0


sys.exit(main())
