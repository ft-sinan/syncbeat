"""Turn a Gradle/Kotlin build log into GitHub annotations.

The sandbox that drives this repository cannot download Actions logs, but it can
read check-run annotations through the API, so compiler errors are mirrored into
annotations where they stay visible.
"""
import re
import sys

ANNOTATE = re.compile(
    r"^\s*(?:e|error|w|warning):\s*(?:file://)?(?P<path>[^\s:][^:]*?\.(?:kt|java|xml|kts))"
    r":(?P<line>\d+):(?P<col>\d+)\s*:?\s*(?P<msg>.*)$"
)
FAIL = re.compile(r"^\s*(?:e|error):\s*(?P<msg>.+)$")


def escape(text: str) -> str:
    return (
        text.replace("%", "%25")
        .replace("\r", "%0D")
        .replace("\n", "%0A")
    )


def normalize(path: str, module: str) -> str:
    if "/" + module + "/" in path:
        tail = path.split("/" + module + "/", 1)[1]
        return module + "/" + tail
    return path.lstrip("/")


def main() -> int:
    log_path = sys.argv[1] if len(sys.argv) > 1 else "/tmp/gradle.log"
    module = sys.argv[2] if len(sys.argv) > 2 else "live"
    try:
        with open(log_path, "r", errors="replace") as handle:
            lines = handle.read().splitlines()
    except OSError:
        print(f"::error::build log {log_path} missing")
        return 0

    errors = 0
    for line in lines:
        match = ANNOTATE.match(line)
        if not match:
            continue
        path = normalize(match.group("path"), module)
        print(
            "::error file={file},line={line},col={col}::{msg}".format(
                file=path,
                line=match.group("line"),
                col=match.group("col"),
                msg=escape(match.group("msg")[:900]),
            )
        )
        errors += 1
        if errors >= 60:
            break

    if errors == 0:
        for line in lines:
            match = FAIL.match(line)
            if match:
                print("::error::" + escape(match.group("msg")[:900]))

    tail = "\n".join(lines[-80:])[-7000:]
    print("::error title=build log tail::" + escape(tail))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
