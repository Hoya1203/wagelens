# Devpost submission — Nebius AI Builder Hackathon

- **Status:** ✅ SUBMITTED 2026-12-19 14:19 KST (project id 1355087) — editable until 2027-03-11 15:00 EST / 2027-03-12 05:00 KST
- **Project page:** https://devpost.com/software/wagelens-payslip-auditor
- **Hackathon:** https://nebiusaibuilderhackathon.devpost.com/
- **Project name:** WageLens — payslip auditor
- **Elevator pitch:** Read your payslip like a labour inspector. Nemotron 3.5 Super VL reads it, 2026 wage rules are checked in code, Tavily cites live sources, and a correction letter is drafted.
- **Live app:** https://wagelens.pages.dev
- **Repo:** https://github.com/Hoya1203/wagelens (MIT)
- **Demo video:** https://youtu.be/xafoM8KPV9I (public, 1:48, en-US-AriaNeural narration + live app captures)
- **Built with:** nebius-token-factory · nvidia · nemotron · tavily · cloudflare · javascript
- **Sponsor prize selected:** Best Use of NVIDIA (partner tools: NVIDIA + Tavily)
- **Verification:** 31/31 tests; live Tavily; **Nebius Token Factory live vision call pending Builder Program credit approval** (applied 2026-12-19, quoted ≤2 business days) — see docs/FOLLOWUP.md

---

## About the project

## Inspiration

In Korea, one in four workers is a part-timer (알바) — students, parents, first-jobbers. Every month they get a 급여명세서 laid out like a tax form: hourly wage, base pay, 연장/야간/휴일수당, 주휴수당, four insurance lines. Most people glance at the 실수령액 and sign it. If the hourly wage is ₩10,000 when the 2026 minimum is ₩10,320, or the weekly holiday allowance is simply missing, nothing on the payslip tells you.

WageLens started from a simple question: what if you could take a photo of your payslip and get it audited the way a labour inspector would — the numbers, the statute behind each finding, the live sources, and the letter you would send?

## What it does

1. **Read.** Upload a payslip photo or screenshot. The image is sent straight to **Nebius Token Factory** `POST https://api.tokenfactory.nebius.com/v1/chat/completions` with **NVIDIA Nemotron 3.5 Super VL** (`nvidia/Nemotron-3.5-Super-VL`) and a strict JSON schema. The model returns every printed figure — hourly wage, scheduled weekly hours, regular/overtime/night/holiday hours, base pay, allowances, seven deduction lines, gross and net pay — plus a confidence level and notes on anything blurry or cut off.
2. **Check.** A deterministic engine re-checks every line against the 2026 Korean rules: minimum wage ₩10,320/h (고용노동부 고시 제2025-47호), overtime/night/holiday premiums ×1.5 (근로기준법 제56조, with a 5인 미만 toggle), weekly holiday allowance `(주 소정/40) × 8h × 시급` when weekly hours ≥ 15 (근로기준법 제55조 · 시행령 제30조), 2026 employee insurance rates (국민연금 4.75%, 건강보험 3.595%, 장기요양 13.14% of health, 고용보험 0.9%), a 3.3% withholding detector, and gross/net identity checks. Each finding cites the article it comes from.
3. **Source.** The **Tavily Search** API pulls live sources for the 2026 minimum-wage notice and the 2026 insurance rates. Results show the host (official go.kr / or.kr first), the Tavily score, and the sentence that matched (₩10,320, 4.75%).
4. **Act.** A Korean correction-request letter (editable, copy/download) built from the audit, plus a SHA-256 "audit receipt" over the exact numbers that were checked.

## How we built it

- **Frontend:** dependency-free ES modules on Cloudflare Pages (`public/`). The two sample payslips are fictional documents generated with PIL; every field on screen is an editable input that re-runs the audit on change.
- **Backend:** one Cloudflare Pages Function (`functions/api/[[path]].js`): `/api/extract` and `/api/research`, plus `/api/health`. API keys live as Pages secrets and never reach the browser; the image is held in memory for that request only.
- **Nebius Token Factory (core inference):** `POST https://api.tokenfactory.nebius.com/v1/chat/completions`, model `nvidia/Nemotron-3.5-Super-VL`, `response_format: { type: "json_schema", strict: true }` (automatic fallback to `json_object` on HTTP 400). The model's reasoning comes back in `reasoning_content` and is shown under "Model notes & reasoning". No router or third-party inference provider sits in between.
- **NVIDIA Nemotron 3.5 Super VL** is the vision-language reader: Korean payslips are dense tables mixing Korean labels, hours and thousands-separated won figures, so the job is document understanding, not OCR-plus-regex. The schema also asks for `confidence` and `notes` (handwritten, blurred, cut off) so a misread is visible instead of silent.
- **Tavily:** `POST https://api.tavily.com/search` with two live queries (2026 minimum-wage notice; 2026 insurance rates), `search_depth: basic`.
- **Deterministic audit** (`public/src/audit.js`): pure functions, no model output used for arithmetic. The expected figures come from hours × wage, the 2026 premium rates and the contribution formulas.
- **Tests:** 31 `node --test` tests (`npm test`) covering the audit math, extraction schema/normalizer, Korean letter, SHA-256 receipt, and the API handler with mocked Nebius and Tavily upstreams (schema→json_object fallback, 415/400/502/503 paths).
- **Live app:** https://wagelens.pages.dev — code: https://github.com/Hoya1203/wagelens (MIT).

## Challenges we ran into

- A payslip is not a receipt: one Korean payslip can mix 시급, 시간, 기본급, 주휴수당, 연장/야간/휴일 and seven deduction lines. We defined a strict JSON schema for every field and normalize anything the model returns (strings like "₩1,200,000" → integers, blanks → null) before it reaches the audit.
- We never let the model do arithmetic. The audit ignores the model's own figures for expected pay and recomputes from hours × wage and the 2026 rates, then compares against what the payslip actually paid.
- Small gates that change the answer: workplaces with fewer than 5 employees (연장·야간·휴일 가산 미적용 — 근로기준법 제11조), weekly holiday allowance only when weekly scheduled hours ≥ 15, part-time insurance exemptions, and 3.3% withholding wrongly applied to employees. Each is a flag or toggle with a citation instead of a silent assumption.
- Live vision calls wait for the Nebius Builder Program's free Token Factory credits ($25, quoted up to 2 business days). While `NEBIUS_API_KEY` is not yet set, the two sample payslips load hand-checked extraction fixtures clearly labelled "fixture · not a live call" — the audit, the live Tavily lookups, the letter and the receipt on the page are real in the meantime, and the extraction path is implemented and covered by mocked tests.

## What we learned

- A vision-language model is the right tool for Korean payslips when its output is constrained to a schema: the hard part is deciding what each number means and whether the law allows it, which belongs in code.
- Letting a model "calculate" an audit produces confident mistakes; letting it read and having a deterministic engine judge gives answers we can test and cite.
- Showing sources next to findings (Tavily + statute chips) makes the result feel like an audit rather than an opinion.

## What's next

- Switch on the live Nebius Token Factory key and re-verify end-to-end on real payslip photos.
- Automatic detection of 5인 미만 / 15h-week conditions from the employment contract; multi-month history; export a summary for the Ministry of Employment and Labor 1350 helpline.
- A second pass that reads contract photos alongside payslips.
