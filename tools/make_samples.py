#!/usr/bin/env python3
"""Generate the two fictional Korean payslip sample images for WageLens.

All names and numbers are fictional (가상). Sample A is deliberately underpaid
against the 2026 minimum wage / weekly-holiday rules; Sample B is compliant.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "samples"
FONT_DIR = Path("/workspace/work/dacon-hitl/fonts")
REG = FONT_DIR / "NanumGothic-Regular.ttf"
BOLD = FONT_DIR / "NanumGothic-Bold.ttf"

W, H = 900, 1240
INK = (24, 28, 38)
MUTED = (98, 106, 122)
LINE = (196, 202, 212)
ACCENT = (32, 82, 196)
BG_HEAD = (238, 242, 250)
BG_TOTAL = (246, 248, 252)


def f(size, bold=False):
    return ImageFont.truetype(str(BOLD if bold else REG), size)


def text(d, xy, s, size=22, bold=False, fill=INK, anchor="la"):
    d.text(xy, s, font=f(size, bold), fill=fill, anchor=anchor)


def hline(d, x0, x1, y, fill=LINE, w=1):
    d.line([(x0, y), (x1, y)], fill=fill, width=w)


def vline(d, x, y0, y1, fill=LINE, w=1):
    d.line([(x, y0), (x, y1)], fill=fill, width=w)


def money(n):
    return f"{n:,}"


def draw_payslip(path, data):
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    L, R = 56, W - 56

    # Header
    text(d, (L, 48), "급여명세서", 40, True, INK)
    text(d, (R, 60), f"{data['period_year']}년 {data['period_month']}월분", 24, True, ACCENT, anchor="ra")
    hline(d, L, R, 104, INK, 2)

    # Employer / employee block
    y = 122
    text(d, (L, y), "사업장", 18, True, MUTED)
    text(d, (L + 76, y), data["employer_name"], 22, True)
    text(d, (480, y), "근로자", 18, True, MUTED)
    text(d, (548, y), data["employee_name"], 22, True)
    y += 40
    text(d, (L, y), "지급일", 18, True, MUTED)
    text(d, (L + 76, y), data["pay_date"], 20)
    text(d, (480, y), "고용형태", 18, True, MUTED)
    text(d, (566, y), "단시간근로 (시급제)", 20)
    y += 46
    hline(d, L, R, y, LINE, 1)

    # Work summary
    y += 20
    text(d, (L, y), "근무·임금 요약", 22, True, INK)
    y += 40
    cols = [("시급", f"₩{money(data['hourly_wage'])}"), ("주 소정근로", f"{data['scheduled_weekly_hours']}시간"),
            ("기본 근로", f"{data['worked_hours']}시간"), ("연장", f"{data['overtime_hours']}시간"),
            ("야간", f"{data['night_hours']}시간"), ("휴일", f"{data['holiday_work_hours']}시간")]
    x = L
    for label, val in cols:
        text(d, (x, y), label, 16, True, MUTED)
        text(d, (x, y + 24), val, 22, True)
        x += 131
    y += 78
    hline(d, L, R, y, LINE, 1)

    # Payment table
    y += 22
    text(d, (L, y), "임금 지급 내역", 22, True, INK)
    y += 36
    d.rectangle([L, y, R, y + 36], fill=BG_HEAD)
    text(d, (L + 14, y + 7), "항목", 18, True, MUTED)
    text(d, (R - 240, y + 7), "산정", 18, True, MUTED, anchor="ra")
    text(d, (R - 14, y + 7), "금액 (원)", 18, True, MUTED, anchor="ra")
    y += 36

    for row in data["pay_rows"]:
        text(d, (L + 14, y + 9), row["label"], 21, row.get("bold", False))
        text(d, (R - 240, y + 11), row["calc"], 17, False, MUTED, anchor="ra")
        text(d, (R - 14, y + 8), money(row["amount"]), 21, row.get("bold", False), anchor="ra")
        y += 38
        hline(d, L, R, y, LINE, 1)

    d.rectangle([L, y, R, y + 42], fill=BG_TOTAL)
    text(d, (L + 14, y + 9), "지급 합계", 21, True)
    text(d, (R - 14, y + 8), money(data["gross_pay"]), 22, True, anchor="ra")
    y += 42
    hline(d, L, R, y, LINE, 1)

    # Deduction table
    y += 26
    text(d, (L, y), "공제 내역", 22, True, INK)
    y += 36
    d.rectangle([L, y, R, y + 36], fill=BG_HEAD)
    text(d, (L + 14, y + 7), "항목", 18, True, MUTED)
    text(d, (R - 14, y + 7), "금액 (원)", 18, True, MUTED, anchor="ra")
    y += 36
    for row in data["ded_rows"]:
        text(d, (L + 14, y + 9), row["label"], 20)
        text(d, (R - 14, y + 8), money(row["amount"]), 20, anchor="ra")
        y += 36
        hline(d, L, R, y, LINE, 1)

    d.rectangle([L, y, R, y + 42], fill=BG_TOTAL)
    text(d, (L + 14, y + 9), "공제 합계", 20, True)
    text(d, (R - 14, y + 8), money(data["ded_total"]), 21, True, anchor="ra")
    y += 42
    hline(d, L, R, y, LINE, 1)

    # Net pay box
    y += 22
    d.rectangle([L, y, R, y + 64], outline=INK, width=2)
    text(d, (L + 18, y + 16), "실수령액", 24, True)
    text(d, (R - 18, y + 12), f"₩{money(data['net_pay'])}", 30, True, ACCENT, anchor="ra")
    y += 84

    text(d, (L, y), "* 본 명세서는 WageLens 데모용 가상(예시) 자료입니다. 실제 급여명세서가 아닙니다.", 16, False, MUTED)
    text(d, (R, y), "1 / 1", 15, False, MUTED, anchor="ra")

    img.save(path, "PNG", optimize=True)
    print("wrote", path)


SAMPLE_A = {
    "period_year": 2026, "period_month": 11, "pay_date": "2026-12-10",
    "employer_name": "행복분식 화명점 (가상)", "employee_name": "김민준",
    "hourly_wage": 10000, "scheduled_weekly_hours": 25, "worked_hours": 100,
    "overtime_hours": 6, "night_hours": 0, "holiday_work_hours": 4,
    "pay_rows": [
        {"label": "기본급", "calc": "100h × 10,000", "amount": 1000000},
        {"label": "연장근로수당", "calc": "6h × 10,000 × 1.5", "amount": 90000},
        {"label": "야간근로수당", "calc": "-", "amount": 0},
        {"label": "휴일근로수당", "calc": "4h × 10,000 × 1.5", "amount": 60000},
        {"label": "주휴수당", "calc": "-", "amount": 0},
        {"label": "식대", "calc": "월 정액", "amount": 50000},
    ],
    "gross_pay": 1200000,
    "ded_rows": [
        {"label": "국민연금 (4.5%)", "amount": 45000},
        {"label": "건강보험 (3.3%)", "amount": 40000},
        {"label": "장기요양보험", "amount": 5000},
        {"label": "고용보험 (0.9%)", "amount": 10800},
        {"label": "소득세", "amount": 0},
        {"label": "지방소득세", "amount": 0},
        {"label": "기타공제", "amount": 0},
    ],
    "ded_total": 100800, "net_pay": 1099200,
}

SAMPLE_B = {
    "period_year": 2026, "period_month": 11, "pay_date": "2026-12-10",
    "employer_name": "화명커피 (가상)", "employee_name": "박서연",
    "hourly_wage": 10320, "scheduled_weekly_hours": 20, "worked_hours": 80,
    "overtime_hours": 0, "night_hours": 0, "holiday_work_hours": 0,
    "pay_rows": [
        {"label": "기본급", "calc": "80h × 10,320", "amount": 825600},
        {"label": "연장근로수당", "calc": "-", "amount": 0},
        {"label": "야간근로수당", "calc": "-", "amount": 0},
        {"label": "휴일근로수당", "calc": "-", "amount": 0},
        {"label": "주휴수당", "calc": "4주 × 8h × 20/40 × 10,320", "amount": 165120},
        {"label": "식대", "calc": "-", "amount": 0},
    ],
    "gross_pay": 990720,
    "ded_rows": [
        {"label": "국민연금 (4.75%)", "amount": 47059},
        {"label": "건강보험 (3.595%)", "amount": 35616},
        {"label": "장기요양보험", "amount": 4680},
        {"label": "고용보험 (0.9%)", "amount": 8916},
        {"label": "소득세", "amount": 0},
        {"label": "지방소득세", "amount": 0},
        {"label": "기타공제", "amount": 0},
    ],
    "ded_total": 96271, "net_pay": 894449,
}

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    draw_payslip(OUT / "sample-underpaid.png", SAMPLE_A)
    draw_payslip(OUT / "sample-clean.png", SAMPLE_B)
