"""Check the public forecast catalog and current model images."""

from datetime import datetime, timedelta, timezone
import json
from urllib.request import Request, urlopen


BASE = "https://dusklineweather.pages.dev/api/map-tiles/v1/"
HOUR_KEY = "%Y%m%d%H"


def public_asset(path):
    request = Request(BASE + path, headers={"User-Agent": "duskline-map-health/1.0"})
    return urlopen(request, timeout=12)


def check():
    with public_asset("manifest.json") as response:
        manifest = json.load(response)
    run = datetime.strptime(manifest["run"], HOUR_KEY).replace(tzinfo=timezone.utc)
    frames = [(run + timedelta(hours=hour)).strftime(HOUR_KEY) for hour in range(1, 25)]
    current = datetime.now(timezone.utc).strftime(HOUR_KEY)
    if (manifest.get("version") != 1 or manifest.get("model") != "DWD ICON"
            or manifest.get("frames") != frames or current not in frames):
        raise ValueError("Public ICON catalog does not cover the current hour")

    future = len(frames) - frames.index(current) - 1
    print(f"Public ICON run {manifest['run']} UTC · current frame {current} UTC · {future} future hours")
    for layer in ("temperature", "precipitation", "wind"):
        with public_asset(f"{manifest['run']}/{current}/{layer}/0/0/0.webp") as response:
            header = response.read(12)
            if (response.headers.get_content_type() != "image/webp"
                    or header[:4] != b"RIFF" or header[8:12] != b"WEBP"):
                raise ValueError(f"Public {layer} tile is not a WebP image")
        print(f"Current {layer} tile is available")
    if future < 12:
        print("::warning::The public weather map has fewer than 12 future hours")


if __name__ == "__main__":
    check()
