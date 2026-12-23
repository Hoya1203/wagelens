# Follow-up runbook — switch on live Nebius Token Factory extraction

> **DONE — 2026-12-23 KST.** Builder Program promo code arrived 2026-12-22 13:06 KST.
> - Token Factory `$25` code `vdhBqFWFdEfUd3gm` redeemed in the Token Factory billing screen (billing details form, South Korea, postal 46526; **no card added**). Organization `Dong-A University-xjh`: Billing **Active**, balance **$25.00** — transaction `Adjustment: Token Factory $25 Single Use - AI Builder Program` +$25.00 (23 Dec 00:23 UTC).
> - API key `wagelens-pages` created (project `default-project`, expires 2031-12-22) and captured straight into the vault as `NEBIUS_API_KEY`; uploaded as a Pages secret for `wagelens`; redeployed (`635561db.wagelens.pages.dev`); `/api/health` → `nebius:true`.
> - `node scripts/live_check.mjs` → **LIVE VERIFICATION PASSED**, 8/8 on `underpaid` (5.4 s, 3601 tok) and 8/8 on `clean` (7.7 s, 4431 tok), model `nvidia/Nemotron-3.5-Super-VL`, mode `schema`. Responses: `docs/live/extract-sample-{underpaid,clean}.json`. Live badge screenshot: `docs/screenshots/02-extracted-fields-live.png`. Credits screenshots: `docs/screenshots/08-live-nebius-credits.png`, `09-live-nebius-promo-applied.png`.
> - Devpost: project story + Additional info updated 2026-12-23 (screenshot `docs/screenshots/10-devpost-live-updated.png`); status still **Submitted** (5/5 steps done).
> - Not done (optional): demo video re-render, FOLLOWUP step 8 (scheduled-action notes / hackathon memory topic / `글로벌 해커톤 현황판` mini-app), AI Cloud `$25` code `WcdvR8G7xmZ4qnk2` (unused, expires 2027-06-30), 「Tavily $25 / Toloka $50」 partner credits.

Status at 2026-12-19 14:20 KST:

- Devpost project **submitted** (editable until 2027-03-12 05:00 KST): https://devpost.com/software/wagelens-payslip-auditor
- Live app: https://wagelens.pages.dev (`/api/health` → `nebius:false, tavily:true`)
- Builder Program application submitted 13:48 KST → email "We're reviewing your AI Builder Program application"
  ("within two business days"). Token Factory account created (Google OAuth leejh12031203@gmail.com), email verified.
- What is blocked: the Token Factory billing screen needs a card OR a promo code. Codes arrive with the
  Builder Program approval email.

## When the approval email arrives (Gmail leejh12031203@gmail.com, from nebius.com)

1. Read the email — it should carry the promo codes for **$25 Token Factory** (+ $25 Tavily credits, $25 AI Cloud).
2. Redeem the Token Factory code: https://tokenfactory.nebius.com → billing details form
   (First name `Juho`, Last name `Lee`, Country of residence `Republic of Korea`, Street `화명신도시로 70 106-1504`,
   City `Busan`, postal code — look up the real one via maps; the vault address has no postal code) →
   **Add promo code** → paste code → confirm (no card needed).
3. Create an API key in the Token Factory console (API keys → create). Keep it in the vault:
   `vault add-secret NEBIUS_API_KEY` (or `vault capture-secret NEBIUS_API_KEY --click <ref>`).
4. Put the key on the Pages project and redeploy (secrets apply on next deployment):
   ```bash
   cd /workspace/work/wagelens
   set -a; . /workspace/.config/fitcheck/cloudflare.env; set +a
   export PATH=/workspace/.local/node-v24.24.0-linux-x64/bin:$PATH
   printf '%s' "$NEBIUS_API_KEY" | node /workspace/work/fitcheck-ai/node_modules/wrangler/bin/wrangler.js pages secret put NEBIUS_API_KEY --project-name wagelens
   node /workspace/work/fitcheck-ai/node_modules/wrangler/bin/wrangler.js pages deploy public --project-name wagelens --branch main --commit-dirty=true
   ```
5. Verify live:
   ```bash
   node scripts/live_check.mjs          # health.nebius true → POST sample payslip → compares 8 figures → docs/live/extract-sample-underpaid.json
   ```
   Expected: `LIVE VERIFICATION PASSED` (8/8 fields match the fixture) or inspect the saved JSON and
   adjust the fixture/prompt if the model read a field differently.
6. Optional polish after live works:
   - Re-capture `docs/screenshots/02-extracted-fields.png` with the live badge (browser open
     https://wagelens.pages.dev → Sample A → Read payslip → screenshot) — current screenshot is the
     labelled fixture state.
   - Re-render the demo video: `python3 video/make_plates.py` (not needed), copy new screenshot to
     `video/shots/02-extracted-fields.png` (if you add a scene), `python3 video/build_video.py frames && render`.
     The current YouTube video (https://youtu.be/xafoM8KPV9I) was rendered from screens without the fixture badge.
7. Update the Devpost submission (Edit hackathon submission → Project details / Additional info):
   - Story: replace the "Live vision calls wait for the Nebius Builder Program's free Token Factory credits…"
     bullet with the verified live result (e.g. "Live: /api/extract returned hourly_wage 10000 … with usage …").
   - Additional info → Feedback Q2 change "Not enough usage to evaluate" to your real rating;
     Testing instructions remove the "fixture" caveat sentence.
   - The Devpost page: https://devpost.com/submit-to/32197-nebius-ai-builder-hackathon/manage/submissions/1355087-wagelens-payslip-auditor/project_details/edit
8. Update `scheduled-actions/💻-글로벌-해커톤-발굴-및-제출-지원/notes.md`, `memory/topics/hackathon-work/TOPIC.md`
   and the `글로벌 해커톤 현황판` mini-app (c0c4fd8d) with the submitted entry + live status.

## If the Builder Program declines / never answers

- Request additional credits on the Nebius Discord (per hackathon Resources/Rules).
- Tokens: Nebius Token Factory free API key only comes after billing setup; no card is on file (vault cards: 0).
  Do not add a card without the user's say-so.
- Even without live extraction the entry is submitted; the app stays honest (fixture label) and all
  other features (deterministic audit, Tavily live sources, letter, SHA-256 receipt, 31 tests) work.
