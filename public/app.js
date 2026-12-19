import { auditPayslip, num } from './src/audit.js';
import { normalizeExtraction, EDIT_FIELDS, DEDUCTION_FIELDS, DEDUCTION_LABELS } from './src/schema.js';
import { buildLetter } from './src/letter.js';
import { auditReceipt } from './src/receipt.js';

const $ = (id) => document.getElementById(id);
const fmtWon = (n) => (n === null || n === undefined ? '—' : '₩' + Math.round(n).toLocaleString('en-US'));
const fmtNum = (n) => (n === null || n === undefined ? '—' : Math.round(n).toLocaleString('en-US'));

const state = {
  health: null,
  payslip: null,
  audit: null,
  meta: null,
  sampleName: null,
  file: null,
  extractionMode: null, // live | fixture | manual
  options: { hasFiveOrMore: true, weeksInPeriod: null },
  researchDone: false,
};

const RESERVE_QUERIES = [
  '2026년 최저임금 시간급 고용노동부 고시',
  '2026년 4대보험 요율 근로자 부담 국민연금 4.75% 건강보험 3.595% 장기요양 13.14% 고용보험 0.9%',
];

function banner(text, kind = 'warn') {
  const el = $('global-banner');
  el.hidden = !text;
  el.innerHTML = text || '';
  el.style.borderColor = kind === 'error' ? '#e4b5a9' : '';
  el.style.background = kind === 'error' ? 'var(--flag-soft)' : '';
  el.style.color = kind === 'error' ? '#7a2414' : '';
}

async function init() {
  bind();
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    state.health = await res.json();
  } catch {
    state.health = { ok: false, nebius: false, tavily: false };
  }
  const n = $('chip-nebius');
  const t = $('chip-tavily');
  if (state.health.nebius) {
    n.textContent = 'Nebius Token Factory · live';
    n.dataset.state = 'on';
  } else {
    n.textContent = 'Nebius Token Factory · credits pending';
    n.dataset.state = 'off';
  }
  if (state.health.tavily) {
    t.textContent = 'Tavily · live';
    t.dataset.state = 'on';
  } else {
    t.textContent = 'Tavily · off';
    t.dataset.state = 'off';
  }
  if (!state.health.nebius) {
    banner('<b>Live vision extraction is not switched on yet.</b> The Nebius Builder Program is still approving the $25 Token Factory credits (they said up to 2 business days). Until then this page runs on the hand-checked extraction fixtures for the two sample payslips — every audit, source and letter below is real.');
  }
}

function bind() {
  const fileInput = $('file-input');
  const drop = $('dropzone');
  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files[0]) onFile(fileInput.files[0]);
  });
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('drag'); }));
  drop.addEventListener('drop', (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (f) onFile(f);
  });
  document.querySelectorAll('.sample-btn').forEach((btn) => {
    btn.addEventListener('click', () => setSample(btn.dataset.sample));
  });
  $('btn-extract').addEventListener('click', runExtraction);
  $('opt-five').addEventListener('change', (e) => { state.options.hasFiveOrMore = e.target.checked; runAudit(); });
  $('opt-weeks').addEventListener('input', (e) => {
    const v = e.target.value.trim();
    state.options.weeksInPeriod = v === '' ? null : Number(v);
    runAudit();
  });
  $('btn-research').addEventListener('click', runResearch);
  $('btn-copy').addEventListener('click', async () => {
    const text = $('letter').value;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      $('letter').select();
      document.execCommand('copy');
    }
    $('copy-ok').hidden = false;
    setTimeout(() => { $('copy-ok').hidden = true; }, 1800);
  });
  $('btn-download').addEventListener('click', () => {
    const blob = new Blob([$('letter').value], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'wagelens-correction-request.txt';
    a.click();
    URL.revokeObjectURL(a.href);
  });
}

function setSample(name) {
  state.sampleName = name;
  state.file = null;
  const img = $('preview-img');
  img.src = `samples/sample-${name}.png`;
  img.alt = name === 'underpaid' ? 'Sample underpaid payslip (fictional)' : 'Sample compliant payslip (fictional)';
  $('preview').hidden = false;
  document.querySelectorAll('.sample-btn').forEach((b) => b.classList.toggle('selected', b.dataset.sample === name));
  $('btn-extract').disabled = false;
}

function onFile(file) {
  const okTypes = ['image/png', 'image/jpeg', 'image/webp'];
  if (!okTypes.includes(file.type)) {
    banner('Use a PNG, JPEG or WebP image of the payslip.', 'error');
    return;
  }
  if (file.size > 3.5 * 1024 * 1024) {
    banner('That image is larger than 3.5 MB — please choose a smaller one.', 'error');
    return;
  }
  banner('');
  state.file = file;
  state.sampleName = null;
  document.querySelectorAll('.sample-btn').forEach((b) => b.classList.remove('selected'));
  const img = $('preview-img');
  img.src = URL.createObjectURL(file);
  img.alt = 'Selected payslip preview';
  $('preview').hidden = false;
  $('btn-extract').disabled = false;
}

async function runExtraction() {
  if (!state.file && !state.sampleName) return;
  const btn = $('btn-extract');
  btn.disabled = true;
  $('step-read').hidden = false;
  $('extract-badge').textContent = 'reading…';
  $('extract-badge').className = 'badge';
  $('extract-status').className = 'status-line';
  $('extract-status').textContent = 'NVIDIA Nemotron 3.5 Super VL on Nebius Token Factory is reading the payslip…';
  $('extract-meta').hidden = true;
  $('extract-fields').innerHTML = '';
  $('raw-details').hidden = true;
  $('step-read').scrollIntoView({ behavior: 'smooth', block: 'start' });

  try {
    if (state.health?.nebius && state.file) {
      const body = new FormData();
      body.append('image', state.file);
      const res = await fetch('/api/extract', { method: 'POST', body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `Extraction failed (${res.status})`);
      applyExtraction(data.extraction, 'live', data);
      return;
    }
    if (state.health?.nebius && state.sampleName) {
      // A sample is a URL image: fetch it and send it to the live model too.
      const imgRes = await fetch(`samples/sample-${state.sampleName}.png`);
      const blob = await imgRes.blob();
      const body = new FormData();
      body.append('image', new File([blob], `sample-${state.sampleName}.png`, { type: 'image/png' }));
      const res = await fetch('/api/extract', { method: 'POST', body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `Extraction failed (${res.status})`);
      applyExtraction(data.extraction, 'live', data);
      return;
    }
    if (state.sampleName) {
      const fixture = await (await fetch(`samples/sample-${state.sampleName}.extraction.json`)).json();
      applyExtraction(fixture, 'fixture', null);
      return;
    }
    // Uploaded image but no live credentials: let the user type the numbers in.
    applyExtraction({ is_payslip: true, confidence: null, notes: [] }, 'manual', null);
  } catch (err) {
    $('extract-status').className = 'status-line error';
    $('extract-status').textContent = `Could not read the payslip: ${err.message}`;
    if (state.sampleName) {
      try {
        const fixture = await (await fetch(`samples/sample-${state.sampleName}.extraction.json`)).json();
        applyExtraction(fixture, 'fixture', null);
        banner('Live extraction failed just now — fell back to the sample fixture. Try again in a moment.');
      } catch { /* nothing else to do */ }
    }
  } finally {
    btn.disabled = false;
  }
}

function applyExtraction(raw, mode, meta) {
  state.payslip = normalizeExtraction(raw);
  state.extractionMode = mode;
  state.meta = meta || null;
  renderExtraction();
  runAudit();
  if (!state.researchDone) runResearch();
}

function renderExtraction() {
  const p = state.payslip;
  const badge = $('extract-badge');
  const status = $('extract-status');
  const metaLine = $('extract-meta');

  if (state.extractionMode === 'live') {
    badge.textContent = 'live · Nemotron 3.5 Super VL';
    badge.className = 'badge live';
    status.className = 'status-line';
    status.textContent = `Read from the image by Nebius Token Factory${p.confidence ? ` · confidence ${p.confidence}` : ''}.`;
    const u = state.meta?.usage || {};
    const cost = u.prompt_tokens || u.completion_tokens
      ? ((u.prompt_tokens || 0) * 0.3 + (u.completion_tokens || 0) * 0.9) / 1e6
      : null;
    metaLine.textContent = [
      state.meta?.model || 'nvidia/Nemotron-3.5-Super-VL',
      u.prompt_tokens ? `${u.prompt_tokens.toLocaleString()} in / ${(u.completion_tokens || 0).toLocaleString()} out tok` : null,
      state.meta?.ms ? `${(state.meta.ms / 1000).toFixed(1)}s` : null,
      cost !== null ? `≈ $${cost.toFixed(4)}` : null,
      state.meta?.mode === 'json' ? 'json_object mode' : 'strict json_schema',
    ].filter(Boolean).join(' · ');
    metaLine.hidden = false;
  } else if (state.extractionMode === 'fixture') {
    badge.textContent = 'fixture · not a live call';
    badge.className = 'badge fixture';
    status.className = 'status-line';
    status.textContent = 'Hand-checked extraction fixture for this sample — the live Nemotron read switches on once the Nebius Token Factory credits are active.';
    metaLine.hidden = true;
  } else {
    badge.textContent = 'manual entry';
    badge.className = 'badge';
    status.className = 'status-line';
    status.textContent = 'Live extraction is not configured, so type the figures from your payslip below. The audit, sources and letter still work.';
    metaLine.hidden = true;
  }

  const who = [p.employer_name, p.employee_name, p.period_year && p.period_month ? `${p.period_year}년 ${p.period_month}월` : null].filter(Boolean).join(' · ');
  if (who) status.textContent += `  —  ${who}`;

  const grid = $('extract-fields');
  grid.innerHTML = '';
  const addField = (key, label, step) => {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    const lab = document.createElement('label');
    lab.textContent = label;
    lab.htmlFor = `f-${key}`;
    const input = document.createElement('input');
    input.type = 'number';
    input.id = `f-${key}`;
    input.step = String(step);
    input.inputMode = 'numeric';
    input.value = state.payslip[key] ?? '';
    input.addEventListener('input', () => {
      state.payslip[key] = num(input.value);
      input.classList.add('changed');
      scheduleAudit();
    });
    wrap.append(lab, input);
    grid.append(wrap);
  };
  for (const f of EDIT_FIELDS) addField(f.key, f.label, f.step);

  const sub = document.createElement('div');
  sub.className = 'fields-subtitle';
  sub.textContent = 'Deductions (공제)';
  grid.append(sub);
  for (const key of DEDUCTION_FIELDS) addField(`ded-${key}`, `${DEDUCTION_LABELS[key]}`, 10);

  // deduction inputs write into payslip.deductions
  DEDUCTION_FIELDS.forEach((key) => {
    const input = $(`f-ded-${key}`);
    input.value = state.payslip.deductions?.[key] ?? '';
    input.addEventListener('input', () => {
      state.payslip.deductions = state.payslip.deductions || {};
      state.payslip.deductions[key] = num(input.value);
      input.classList.add('changed');
      scheduleAudit();
    });
  });

  const details = $('raw-details');
  const notesEl = $('extract-notes');
  notesEl.innerHTML = '';
  if (p.notes && p.notes.length) {
    const ul = document.createElement('ul');
    ul.className = 'note-list';
    p.notes.forEach((t) => {
      const li = document.createElement('li');
      li.textContent = t;
      ul.append(li);
    });
    notesEl.append(ul);
  }
  const reasoning = $('extract-reasoning');
  if (state.meta?.reasoning) {
    reasoning.hidden = false;
    reasoning.textContent = state.meta.reasoning;
  } else {
    reasoning.hidden = true;
    reasoning.textContent = '';
  }
  details.hidden = !(p.notes?.length || state.meta?.reasoning);
}

let auditTimer = null;
function scheduleAudit() {
  clearTimeout(auditTimer);
  auditTimer = setTimeout(runAudit, 120);
}

function runAudit() {
  if (!state.payslip) return;
  state.audit = auditPayslip(state.payslip, state.options);
  $('step-audit').hidden = false;
  $('step-letter').hidden = false;
  renderAudit();
  renderLetter();
  updateReceipt();
}

function renderAudit() {
  const a = state.audit;
  const badge = $('verdict-badge');
  const box = $('verdict-box');
  const s = a.summary;

  if (a.verdict === 'underpaid') {
    badge.textContent = `underpaid · ${fmtWon(s.gap)}`;
    badge.className = 'badge high';
    box.className = 'verdict underpaid';
    box.innerHTML = `<div class="verdict-main">Underpaid by ${fmtWon(s.gap)} (estimated)</div>
      <div class="kpi"><span class="k-label">Expected gross</span><span class="k-val">${fmtWon(s.expectedGross)}</span></div>
      <div class="kpi"><span class="k-label">Paid gross</span><span class="k-val">${fmtWon(s.paidGross)}</span></div>
      <div class="kpi"><span class="k-label">Gap</span><span class="k-val" style="color:var(--flag)">${fmtWon(s.gap)}</span></div>
      <div class="verdict-sub">Checked against the 2026 minimum wage of ₩10,320/h, weekly holiday allowance, premium rates${a.premiumApplied ? '' : ' (5인 미만: no premium)'} and 2026 employee insurance rates. Every finding cites the rule it comes from.</div>`;
  } else if (a.verdict === 'review') {
    badge.textContent = 'needs a closer look';
    badge.className = 'badge medium';
    box.className = 'verdict review';
    box.innerHTML = `<div class="verdict-main">No shortfall in the totals — but some lines need a closer look</div>
      <div class="kpi"><span class="k-label">Expected gross</span><span class="k-val">${fmtWon(s.expectedGross)}</span></div>
      <div class="kpi"><span class="k-label">Paid gross</span><span class="k-val">${fmtWon(s.paidGross)}</span></div>
      <div class="kpi"><span class="k-label">Gap</span><span class="k-val">${fmtWon(s.gap)}</span></div>`;
  } else {
    badge.textContent = 'ok · no shortfall found';
    badge.className = 'badge ok';
    box.className = 'verdict ok';
    box.innerHTML = `<div class="verdict-main">No shortfall found on these checks</div>
      <div class="kpi"><span class="k-label">Expected gross</span><span class="k-val">${fmtWon(s.expectedGross)}</span></div>
      <div class="kpi"><span class="k-label">Paid gross</span><span class="k-val">${fmtWon(s.paidGross)}</span></div>
      <div class="kpi"><span class="k-label">Gap</span><span class="k-val">${fmtWon(s.gap)}</span></div>
      <div class="verdict-sub">Base pay, premium hours, weekly holiday allowance and deduction rates match the 2026 rules for the hours shown.</div>`;
  }

  const tbody = $('components-body');
  tbody.innerHTML = '';
  for (const c of a.components) {
    const tr = document.createElement('tr');
    if (c.skipped) tr.className = 'skipped';
    if (c.gap && c.gap > 0) tr.className += ' gap';
    tr.innerHTML = `<td><strong>${c.label}</strong></td><td class="detail">${c.detail}</td>
      <td class="num">${c.expected === null ? '—' : fmtWon(c.expected)}</td>
      <td class="num">${c.paid === null || c.paid === undefined ? '—' : fmtWon(c.paid)}</td>
      <td class="num gap">${c.gap === null || c.gap === undefined ? '—' : (c.gap > 0 ? '+' + fmtWon(c.gap) : fmtWon(c.gap))}</td>`;
    tbody.append(tr);
  }
  const trTotal = document.createElement('tr');
  trTotal.className = 'total';
  trTotal.innerHTML = `<td colspan="2">Total — expected vs paid</td><td class="num">${fmtWon(s.expectedGross)}</td><td class="num">${fmtWon(s.paidGross)}</td><td class="num gap" style="color:${s.gap > 0 ? 'var(--flag)' : 'inherit'}">${s.gap > 0 ? '+' + fmtWon(s.gap) : fmtWon(s.gap)}</td>`;
  tbody.append(trTotal);

  const findingsEl = $('findings');
  findingsEl.innerHTML = '';
  if (!a.findings.length) {
    findingsEl.innerHTML = '<div class="finding info"><div class="finding-title">No findings. The payslip matches every check.</div></div>';
  }
  for (const f of a.findings) {
    const el = document.createElement('div');
    el.className = `finding ${f.severity}`;
    const laws = (f.law || []).map((l) => `<span class="law-chip">${l.name} ${l.article}</span>`).join('');
    el.innerHTML = `<div class="finding-head">
        <span class="sev ${f.severity}">${f.severity}</span>
        <span class="finding-title">${f.title}</span>
        <span class="finding-en">${f.titleEn || ''}</span>
        ${f.amount ? `<span class="finding-amount">${fmtWon(f.amount)}</span>` : ''}
      </div>
      <div class="finding-detail">${f.detail || ''}</div>
      ${laws ? `<div class="finding-law">${laws}</div>` : ''}`;
    findingsEl.append(el);
  }

  const basis = $('basis-list');
  basis.innerHTML = '';
  for (const b of a.basis) {
    const li = document.createElement('li');
    li.innerHTML = `<strong>${b.label}</strong> — ${b.value} <span style="color:var(--muted)">(${b.source}${b.url ? ` · <a href="${b.url}" target="_blank" rel="noopener">source</a>` : ''})</span>`;
    basis.append(li);
  }
  const assumptions = $('assumption-list');
  assumptions.innerHTML = '';
  for (const t of a.assumptions) {
    const li = document.createElement('li');
    li.textContent = t;
    assumptions.append(li);
  }
}

let receiptSeq = 0;
async function updateReceipt() {
  const seq = ++receiptSeq;
  try {
    const r = await auditReceipt(state.payslip, state.audit);
    if (seq === receiptSeq) $('receipt-hash').textContent = r.hash;
  } catch {
    $('receipt-hash').textContent = 'unavailable in this browser';
  }
}

function renderLetter() {
  $('letter').value = buildLetter(state.payslip, state.audit, { today: new Date().toISOString().slice(0, 10) });
}

async function runResearch() {
  const box = $('research-results');
  $('step-research').hidden = false;
  if (!state.health?.tavily) {
    box.innerHTML = '<p class="research-status">Tavily is not configured for this deployment.</p>';
    return;
  }
  const btn = $('btn-research');
  btn.disabled = true;
  btn.textContent = 'Searching…';
  box.innerHTML = '<p class="research-status">Asking Tavily for the 2026 minimum-wage notice and insurance rates…</p>';
  try {
    const responses = await Promise.all(RESERVE_QUERIES.map(async (query) => {
      const res = await fetch('/api/research', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `Tavily request failed (${res.status})`);
      return data.results || [];
    }));
    state.researchDone = true;
    const seen = new Set();
    const merged = [];
    for (const r of responses.flat()) {
      if (!r.url || seen.has(r.url)) continue;
      seen.add(r.url);
      merged.push(r);
    }
    merged.sort((a, b) => {
      const official = (u) => /\.(go\.kr|or\.kr)$/.test((() => { try { return new URL(u).hostname; } catch { return ''; } })()) ? 1 : 0;
      return official(b.url) - official(a.url) || (b.score || 0) - (a.score || 0);
    });
    box.innerHTML = '';
    for (const r of merged.slice(0, 6)) {
      const el = document.createElement('div');
      el.className = 'source';
      const hay = `${r.title} ${r.content}`;
      const tag = hay.includes('10,320') || hay.includes('10320') ? 'mentions ₩10,320' : hay.includes('4.75') ? 'mentions 4.75%' : '';
      const host = (() => { try { return new URL(r.url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
      const isOfficial = /\.(go\.kr|or\.kr)$/.test(host);
      el.innerHTML = `<a href="${r.url}" target="_blank" rel="noopener">${r.title || host || r.url}</a>
        <span class="url">${host}${isOfficial ? ' · official' : ''}${r.score !== null && r.score !== undefined ? ` · Tavily score ${Number(r.score).toFixed(2)}` : ''}</span>
        ${tag ? `<span class="match">${tag}</span>` : ''}
        <div class="snippet">${(r.content || '').replace(/[<>]/g, '')}</div>`;
      box.append(el);
    }
    if (!merged.length) box.innerHTML = '<p class="research-status">Tavily returned no results for these queries.</p>';
  } catch (err) {
    box.innerHTML = `<p class="research-status">Could not fetch live sources: ${err.message}</p>`;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Search live sources';
  }
}

init();
