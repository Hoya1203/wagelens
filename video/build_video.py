"""Build the Gieok demo video: narration (TTS) + real screen captures.

    python3 build_video.py tts        # generate audio per scene, print durations
    python3 build_video.py frames     # make 1920x1080 frames with title plates + captions
    python3 build_video.py render     # concat into submission/demo.mp4

Screens live in `shots/` and must be captured from the running app (1440x900 or
larger); anything missing falls back to a title-only plate so the build never
breaks. Captions and titles are drawn with DejaVu Sans (bundled with matplotlib).
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
SHOTS = ROOT / "shots"
AUDIO = ROOT / "audio"
FRAMES = ROOT / "frames"
OUT = ROOT / "out"
W, H = 1920, 1080
BG = (18, 20, 26)
PAPER = (244, 241, 234)
ACCENT = (255, 212, 59)
INK = (20, 22, 28)

FONT_DIR = Path("/usr/local/lib/python3.12/site-packages/matplotlib/mpl-data/fonts/ttf")
F_DATE = "2026-12-18"


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    for candidate in (FONT_DIR / name, Path("/usr/share/fonts/truetype/dejavu") / name):
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default()


def fonts() -> dict:
    return {
        "kicker": font("DejaVuSans-Bold.ttf", 30),
        "title": font("DejaVuSans-Bold.ttf", 58),
        "caption": font("DejaVuSans.ttf", 34),
        "small": font("DejaVuSans.ttf", 26),
        "mono": font("DejaVuSansMono.ttf", 26),
    }


def load_scenes() -> list[dict]:
    return json.loads((ROOT / "scenes.json").read_text())["scenes"]


def cmd_tts() -> None:
    AUDIO.mkdir(exist_ok=True)
    cfg = json.loads((ROOT / "scenes.json").read_text())
    total = 0.0
    for scene in cfg["scenes"]:
        wav = AUDIO / f"{scene['id']}.mp3"
        subprocess.run(
            [
                "edge-tts",
                "--voice",
                cfg["voice"],
                "--rate",
                cfg.get("rate", "+0%"),
                "--text",
                scene["text"],
                "--write-media",
                str(wav),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
        )
        dur = float(
            subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(wav)],
                capture_output=True,
                text=True,
            ).stdout.strip()
        )
        total += dur
        print(f"{scene['id']}: {dur:5.1f}s  {scene['title']}")
    print(f"total narration: {total:.1f}s ({total / 60:.2f} min)")


def fit(img: Image.Image, box: tuple[int, int, int, int]) -> Image.Image:
    """Cover-fit an image into a box (crop, never stretch)."""
    x, y, w, h = box
    ratio = max(w / img.width, h / img.height)
    resized = img.resize((max(1, int(img.width * ratio)), max(1, int(img.height * ratio))), Image.LANCZOS)
    left = (resized.width - w) // 2
    top = (resized.height - h) // 2
    return resized.crop((left, top, left + w, top + h))


def rounded_paste(canvas: Image.Image, img: Image.Image, box: tuple[int, int, int, int], radius: int = 18) -> None:
    x, y, w, h = box
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), radius=radius, fill=255)
    canvas.paste(img, (x, y), mask)


def make_frame(scene: dict, f: dict, dist: int) -> Path:
    canvas = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(canvas)

    # background wash
    draw.rectangle((0, 0, W, 150), fill=(26, 29, 38))

    # kicker + title
    draw.text((96, 44), scene["kicker"].upper(), font=f["kicker"], fill=ACCENT)
    draw.text((96, 88), scene["title"], font=f["title"], fill=PAPER)

    # screen area
    shot = SHOTS / Path(scene["image"]).name
    box = (96, 196, W - 192, 700)
    if shot.exists():
        img = Image.open(shot).convert("RGB")
        rounded_paste(canvas, fit(img, box), box)
        draw.rounded_rectangle(box, radius=18, outline=(70, 76, 92), width=2)
    else:
        draw.rounded_rectangle(box, radius=18, fill=(26, 29, 38), outline=(70, 76, 92), width=2)
        draw.text((box[0] + 40, box[1] + 40), "(screen capture pending)", font=f["small"], fill=(120, 140, 130))

    # caption bar
    draw.rectangle((0, H - 190, W, H), fill=BG)
    draw.line((96, H - 190, W - 96, H - 190), fill=(70, 76, 92), width=1)
    draw.text((96, H - 150), scene["caption"], font=f["caption"], fill=PAPER)
    draw.text((96, H - 92), "WageLens · Nebius AI Builder Hackathon 2026–27 · fictional sample data, not legal advice", font=f["small"], fill=(130, 140, 160))
    draw.text((W - 240, H - 92), f"{dist:02d}", font=f["mono"], fill=(130, 140, 160))

    FRAMES.mkdir(exist_ok=True)
    path = FRAMES / f"{scene['id']}.png"
    canvas.save(path)
    return path


def cmd_frames() -> None:
    f = fonts()
    for i, scene in enumerate(load_scenes(), start=1):
        print(make_frame(scene, f, i))


def probe(path: Path) -> float:
    return float(
        subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
            capture_output=True,
            text=True,
        ).stdout.strip()
    )


def cmd_render() -> None:
    OUT.mkdir(exist_ok=True)
    parts = []
    for scene in load_scenes():
        frame = FRAMES / f"{scene['id']}.png"
        audio = AUDIO / f"{scene['id']}.mp3"
        if not frame.exists() or not audio.exists():
            raise SystemExit(f"missing frame or audio for {scene['id']}")
        dur = probe(audio) + 0.55
        clip = OUT / f"{scene['id']}.mp4"
        zoom = scene.get("zoom", "in")
        if zoom == "in":
            zexpr = "min(zoom+0.00035,1.09)"
        else:
            zexpr = "if(lte(zoom,1.0),1.09,max(1.001,zoom-0.00035))"
        vf = (
            f"scale={W * 2}:{H * 2},"
            f"zoompan=z='{zexpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"
            f":d=1:s={W}x{H}:fps=30,"
            "format=yuv420p"
        )
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-loop",
                "1",
                "-framerate",
                "30",
                "-i",
                str(frame),
                "-i",
                str(audio),
                "-t",
                f"{dur:.2f}",
                "-vf",
                vf,
                "-c:v",
                "libx264",
                "-preset",
                "medium",
                "-crf",
                "22",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-shortest",
                str(clip),
            ],
            check=True,
        )
        parts.append(clip)
        print(f"{clip.name}: {probe(clip):.1f}s")

    listing = OUT / "concat.txt"
    listing.write_text("\n".join(f"file '{p.name}'" for p in parts))
    final = ROOT.parent / "submission" / "demo.mp4"
    final.parent.mkdir(exist_ok=True)
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(listing),
            "-c",
            "copy",
            str(final),
        ],
        check=True,
        cwd=OUT,
    )
    print(f"final: {final} ({probe(final):.1f}s, {final.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "tts"
    {"tts": cmd_tts, "frames": cmd_frames, "render": cmd_render}[mode]()
