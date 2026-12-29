"""Run from the host after docker compose up -d --build."""
import json
import sys
import time
from urllib.request import urlopen


def check(base):
    with urlopen(base + "/", timeout=10) as page:
        assert b"CampusSentinel" in page.read()
    for path in ("health", "ready"):
        with urlopen(base + "/api/v1/" + path, timeout=10) as response:
            assert response.status == 200 and response.headers.get("X-Request-Id")
            assert json.load(response) == {"status": "ok"}


if __name__ == "__main__":
    base_url = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else "http://127.0.0.1:5173"
    deadline = time.monotonic() + 90
    while True:
        try:
            check(base_url)
            print("Web, API and records path ready")
            break
        except (OSError, ValueError, AssertionError):
            if time.monotonic() >= deadline:
                raise
            time.sleep(2)
