# WageLens — read your payslip like a labour inspector

**Live app:** https://wagelens.pages.dev
**Demo video:** https://youtu.be/xafoM8KPV9I (1:48)
**Devpost submission:** https://devpost.com/software/wagelens-payslip-auditor
**Hackathon:** Nebius AI Builder Hackathon (Dec 18, 2026 – Mar 11, 2027)

WageLens is a payslip auditor for Korea's part-time workers. A worker uploads a photo or screenshot of
a Korean payslip (급여명세서). The image goes directly to **Nebius Token Factory** and the open model
**NVIDIA Nemotron 3.5 Super VL** (`nvidia/Nemotron-3.5-Super-VL`) with a strict JSON schema. A
deterministic engine then re-checks every line against the **2026** statutory minimums — minimum
wage, weekly holiday allowance (주휴수당), overtime / night / holiday premiums, and employee
insurance rates — cites the statute behind each finding, pulls live rate sources with **Tavily**,
and drafts a Korean correction-request letter the worker can send.

> Built for the **Nebius AI Builder Hackathon** (Dec 18, 2026 – Mar 11, 2027). Submitted 2026-12-19.
> Informational check against published rules — not legal advice.

---

## What it does

1. **Read.** The payslip image → `POST /api/extract` → Nebius Token Factory
   `POST https://api.tokenfactory.nebius.com/v1/chat/completions`
   (`model: nvidia/Nemotron-3.5-Super-VL`, `response_format: json_schema` strict; automatic fallback
   to `json_object` on 400). The API key is a Cloudflare Pages secret and never reaches the browser.
2. **Check.** `public/src/audit.js` — pure deterministic logic, no model arithmetic:
   - 시급 vs the **2026 minimum wage ₩10,320/h** (고용노동부 고시 제2025-47호)
   - 기본급 = worked hours × hourly wage
   - 연장 / 야간 / 휴일 premiums (근로기준법 제56조, ×1.5; 5인 미만 사업장 option disables premiums)
   - 주휴수당: 1주 15h 이상 → `(주 소정근로 / 40) × 8h × 시급` per week (근로기준법 제55조 · 시행령 제30조)
   - 2026 employee insurance rates: 국민연금 4.75% · 건강보험 3.595% · 장기요양 13.14% of 건강보험료 ·
     고용보험 0.9%; over/under-deduction checks; 3.3% withholding detector
   - gross-line sum check and net-pay identity check
   Every finding carries severity + the law article it comes from.
3. **Source.** `POST /api/research` → **Tavily Search** for the live 2026 minimum-wage notice and
   insurance-rate sources (shown with links, host, Tavily score and what matched).
4. **Act.** A Korean correction-request letter (editable, copy / download) plus a SHA-256
   "audit receipt" over the exact numbers that were checked.

## Why it matters

Part-time workers (알바) in Korea are routinely paid below the minimum wage, miss their weekly
holiday allowance, or are charged the wrong insurance rates. Checking a payslip by hand takes a law
lookup, a payroll formula and a fight. WageLens turns a 30-second photo into the numbers, the law,
the sources and the letter.

## Repo layout

```
public/                    static site (Cloudflare Pages assets)
  index.html, styles.css, app.js
  src/constants.js         2026 rules with sources
  src/audit.js             deterministic audit engine
  src/schema.js            extraction schema + normalizer + editable field list
  src/letter.js            Korean correction-request letter
  src/receipt.js           canonical JSON + SHA-256 receipt
  samples/                 two fictional payslips (PNG) + hand-checked extraction fixtures
functions/api/[[path]].js  Cloudflare Pages Function: /api/health, /api/extract, /api/research
tests/                     node --test (31 tests)
tools/make_samples.py      regenerates the fictional sample payslips (PIL, Nanum Gothic)
```

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | `{ok, nebius, tavily, model, base, policyYear}` |
| POST | `/api/extract` | multipart `image` (PNG/JPEG/WebP ≤ 3.5 MB) → `{ok, extraction, mode, model, usage, reasoning, ms}` |
| POST | `/api/research` | `{query}` → `{ok, query, results:[{title,url,content,score}]}` |

Environment (Cloudflare Pages secrets / env):

- `NEBIUS_API_KEY` — Nebius Token Factory key (required for live extraction)
- `TAVILY_API_KEY` — Tavily key (required for the live source check)
- `NEBIUS_MODEL` — default `nvidia/Nemotron-3.5-Super-VL`
- `NEBIUS_BASE_URL` — default `https://api.tokenfactory.nebius.com/v1`

## Run locally

```bash
npm test                       # 31 tests, no network
python3 tools/make_samples.py  # optional: regenerate sample images
# serve the static site + functions with wrangler:
#   npx wrangler pages dev public --binding NEBIUS_API_KEY=... --binding TAVILY_API_KEY=...
```

Deploy: `wrangler pages deploy public --project-name wagelens --branch main` (functions are picked
up from `functions/` at the project root).

## Verification snapshot

- `node --test tests/*.test.mjs` → **31 pass / 0 fail** (audit math, schema, letter, hash, handler with
  mocked Nebius & Tavily upstreams).
- Live: `/api/health` → `{"ok":true,"nebius":true,"tavily":true,...}`; `/api/extract` calls Nebius
  Token Factory live (`nvidia/Nemotron-3.5-Super-VL`, strict `json_schema`); `/api/research` returns
  live 2026 minimum-wage and insurance sources; sample payslips run end-to-end (audit → sources →
  letter → receipt).
- `node scripts/live_check.mjs` posts each sample payslip to the deployed `/api/extract` and compares
  8 key figures — **both samples pass 8/8** (2026-12-23: underpaid 5.4 s, clean 7.7 s, confidence
  `high`; responses saved in `docs/live/extract-sample-*.json`, live badge screenshot in
  `docs/screenshots/02-extracted-fields-live.png`).
- Nebius Token Factory credits come from the Nebius AI Builder Program ($25 Token Factory promo code,
  redeemed 2026-12-22 with no card on file) and `NEBIUS_API_KEY` is set as a Cloudflare Pages secret.
  If the key is not set (e.g. a local fork), the app falls back to the hand-checked extraction
  fixtures for the two samples and labels them as fixtures; the extraction path is also covered by
  mocked tests (`tests/handler.test.mjs`). `docs/FOLLOWUP.md` keeps the runbook.

## Assumptions (also shown in the app)

- `worked_hours` = regular scheduled hours paid at the hourly rate; overtime / night / holiday hours
  are separate premium buckets.
- Allowances (식대 etc.) are paid as written and not counted toward the minimum-wage comparison.
- Deduction checks use the 2026 employee contribution rates on the gross paid; actual bills can
  differ (pension standard income, part-time exemptions, dependent status).
- The weekly-holiday calculation assumes one week's allowance per `worked_hours / scheduled_weekly_hours`
  full week (the weeks value is editable).

## Honest limits

- A payslip photo is a snapshot; unpaid working hours that never appear on the payslip cannot be
  detected. WageLens checks what the document says against the rules.
- 5인 미만 workplaces are not covered by the overtime / night / holiday premium articles (제56조);
  the app exposes this as a toggle.
- Not legal advice. For a real dispute: Ministry of Employment and Labor **1350** or a labour attorney.

## AI-assisted development

The code, tests, sample artwork and documentation were written with an AI coding assistant and
reviewed line by line; the audit arithmetic is deterministic JavaScript with its own tests, so the
results do not depend on model output.

## License

MIT — see `LICENSE`.
