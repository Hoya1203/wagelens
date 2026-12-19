#!/usr/bin/env python3
"""Compose the two non-screenshot video plates (1728x700 = the video's screen box)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
SHOTS = ROOT / "shots"
SAMPLE = ROOT.parent / "public" / "samples" / "sample-underpaid.png"
W, H = 1728, 700
INK = (20, 22, 28)
PAPER = (244, 241, 234)
MUTED = (150, 158, 176)
ACCENT = (255, 212, 59)
BLUE = (130, 160, 255)
RED = (255, 130, 100)
FONT_DIR = Path("/workspace/work/dacon-hitl/fonts")
MONO_DIR = Path("/usr/local/lib/python3.12/site-packages/matplotlib/mpl-data/fonts/ttf")


def font(name, size):
    if name.startswith("DejaVuSansMono"):
        return ImageFont.truetype(str(MONO_DIR / name), size)
    bold = "Bold" in name
    return ImageFont.truetype(str(FONT_DIR / ("NanumGothic-Bold.ttf" if bold else "NanumGothic-Regular.ttf")), size)


def plate_payslip():
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img)
    # left: the payslip document
    doc = Image.open(SAMPLE).convert("RGB")
    dh = 660
    dw = int(doc.width * dh / doc.height)
    doc = doc.resize((dw, dh), Image.LANCZOS)
    x0, y0 = 64, 20
    img.paste(doc, (x0, y0))
    d.rectangle([x0, y0, x0 + dw, y0 + dh], outline=(90, 96, 112), width=2)

    # right: key facts
    x = x0 + dw + 54
    d.text((x, 40), "SAMPLE PAYSLIP · FICTIONAL", font=font("DejaVuSans-Bold.ttf", 22), fill=ACCENT)
    d.text((x, 78), "₩10,000/h · 100h · no 주휴수당", font=font("DejaVuSans-Bold.ttf", 40), fill=PAPER)
    d.line([(x, 140), (W - 48, 140)], fill=(70, 76, 92), width=2)

    rows = [
        ("시급", "₩10,000 — below the 2026 minimum of ₩10,320", RED),
        ("주 소정근로", "25 h/week → eligible for 주휴수당 (15h+)", PAPER),
        ("연장 / 휴일", "6 h overtime · 4 h holiday work", PAPER),
        ("지급 합계", "₩1,200,000  (기본 + 연장 + 휴일 + 식대)", PAPER),
        ("주휴수당", "₩0  — nothing paid", RED),
        ("공제 / 실수령", "₩100,800 → ₩1,099,200", PAPER),
    ]
    y = 168
    for label, value, color in rows:
        d.text((x, y), label, font=font("DejaVuSans-Bold.ttf", 22), fill=MUTED)
        d.text((x + 190, y - 2), value, font=font("DejaVuSans.ttf", 24), fill=color)
        y += 62

    d.text((x, H - 66), "Fictional document generated for the WageLens demo — not a real payslip.", font=font("DejaVuSans.ttf", 20), fill=MUTED)
    out = SHOTS / "02-payslip-plate.png"
    img.save(out)
    print("wrote", out)


def plate_tests():
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img)
    mono = font("DejaVuSansMono.ttf", 24)
    mono_b = font("DejaVuSansMono-Bold.ttf", 26)
    d.text((64, 40), "$ npm test", font=mono_b, fill=ACCENT)
    lines = [
        ("[ok] audit  · 2026 minimum wage, overtime / night / holiday premiums, weekly holiday pay", PAPER),
        ("[ok] schema · strict JSON schema, normalizer, editable fields", PAPER),
        ("[ok] letter · Korean correction-request letter from the audit", PAPER),
        ("[ok] receipt · canonical JSON + SHA-256", PAPER),
        ("[ok] handler · mocked Nebius Token Factory + Tavily (fallback, errors)", PAPER),
        ("", PAPER),
        ("tests 31   ·   pass 31   ·   fail 0", ACCENT),
    ]
    y = 96
    for text, color in lines:
        d.text((64, y), text, font=mono, fill=color)
        y += 42
    d.line([(64, y + 6), (W - 64, y + 6)], fill=(70, 76, 92), width=2)
    y += 30
    d.text((64, y), "live   https://wagelens.pages.dev", font=mono_b, fill=BLUE)
    y += 44
    d.text((64, y), "code   https://github.com/Hoya1203/wagelens  (MIT)", font=mono_b, fill=BLUE)
    y += 50
    d.text((64, y), "Nemotron 3.5 Super VL on Nebius Token Factory · Tavily · Cloudflare Pages", font=mono, fill=MUTED)
    out = SHOTS / "07-tests-plate.png"
    img.save(out)
    print("wrote", out)


if __name__ == "__main__":
    plate_payslip()
    plate_tests()
