"""Echo a text file into one check-run annotation (for facts CI can see and the
sandbox cannot, such as `aapt dump badging` on the built APK)."""
import sys

path = sys.argv[1]
title = sys.argv[2] if len(sys.argv) > 2 else "note"

try:
    with open(path, "r", errors="replace") as handle:
        text = handle.read()
except OSError:
    text = "missing: " + path

escaped = text[:8000].replace("%", "%25").replace("\r", "").replace("\n", "%0A")
print("::error title={}::{}".format(title, escaped))
