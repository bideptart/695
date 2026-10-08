#!/usr/bin/env python3
"""Run member_merge_check.ts against a patched esl-manager source.

    python3 member_merge_check.py <patched app dir> <esbuild binary>

Exits non-zero if any scenario fails, so the apply script stops before install.
"""
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent


def grab(source: str, name: str) -> str:
    start = source.index(f"const {name} = ")
    return source[start:source.index("\n};\n", start) + 4]


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    source = (Path(sys.argv[1]) / "src" / "controllers" / "CallController.ts").read_text()
    functions = "\n".join(
        grab(source, name)
        for name in ("__trustedRequester", "__publishConferenceMergeResult", "__mergeIntoMemberConference")
    )
    harness = (HERE / "member_merge_check.ts").read_text().replace("//FNS", functions)
    with tempfile.TemporaryDirectory() as work:
        ts = Path(work) / "check.ts"
        js = Path(work) / "check.cjs"
        ts.write_text(harness)
        subprocess.run(
            [sys.argv[2], str(ts), "--platform=node", "--format=cjs", f"--outfile={js}", "--log-level=error"],
            check=True,
        )
        result = subprocess.run(["node", str(js)], capture_output=True, text=True)
        print("\n".join(line for line in result.stdout.splitlines() if line.startswith(("ok -", "member merge"))))
        if result.returncode != 0:
            print(result.stdout[-2000:], result.stderr[-2000:])
            raise SystemExit("member merge scenarios FAILED")


if __name__ == "__main__":
    main()
