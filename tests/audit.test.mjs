import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { auditPayslip, num } from '../public/src/audit.js';
import { normalizeExtraction } from '../public/src/schema.js';

const load = (name) => normalizeExtraction(JSON.parse(fs.readFileSync(new URL(`../public/samples/${name}.extraction.json`, import.meta.url), 'utf8')));

test('num() parses formatted KRW strings and blanks', () => {
  assert.equal(num('₩1,200,000'), 1200000);
  assert.equal(num('10,320원'), 10320);
  assert.equal(num(''), null);
  assert.equal(num('  '), null);
  assert.equal(num(null), null);
  assert.equal(num(undefined), null);
  assert.equal(num('abc'), null);
  assert.equal(num(0), 0);
});

test('underpaid sample: ₩243,200 short across wage, premiums and weekly holiday pay', () => {
  const a = auditPayslip(load('sample-underpaid'));
  assert.equal(a.verdict, 'underpaid');
  assert.equal(a.summary.expectedGross, 1443200);
  assert.equal(a.summary.paidGross, 1200000);
  assert.equal(a.summary.gap, 243200);
  assert.equal(a.weeks, 4);

  const byKey = Object.fromEntries(a.components.map((c) => [c.key, c]));
  assert.equal(byKey.base.expected, 1032000);
  assert.equal(byKey.base.gap, 32000);
  assert.equal(byKey.overtime.expected, 92880);
  assert.equal(byKey.holiday_work.expected, 61920);
  assert.equal(byKey.weekly_holiday.expected, 206400);
  assert.equal(byKey.weekly_holiday.paid, 0);

  const ids = a.findings.map((f) => f.id);
  for (const id of ['min-wage', 'base-gap', 'overtime-gap', 'holiday-gap', 'weekly-holiday-gap']) {
    assert.ok(ids.includes(id), `missing finding ${id}`);
  }
  assert.equal(a.findings.find((f) => f.id === 'min-wage').severity, 'high');
  assert.equal(a.findings.find((f) => f.id === 'weekly-holiday-gap').amount, 206400);
  assert.ok(a.findings.every((f) => f.law && f.law.length > 0), 'every finding cites a law');
});

test('clean sample: no gap, no findings, verdict ok', () => {
  const a = auditPayslip(load('sample-clean'));
  assert.equal(a.verdict, 'ok');
  assert.equal(a.summary.gap, 0);
  assert.equal(a.findings.length, 0);
  assert.equal(a.summary.expectedNet, 894449);
});

test('weekly holiday allowance is based on scheduled hours and is zero under 15h/week', () => {
  const p = normalizeExtraction({
    hourly_wage: 10320, scheduled_weekly_hours: 14, worked_hours: 56,
    base_pay: 56 * 10320, gross_pay: 56 * 10320, net_pay: 56 * 10320, deductions: {},
  });
  const a = auditPayslip(p);
  const wh = a.components.find((c) => c.key === 'weekly_holiday');
  assert.equal(wh.expected, 0);
  assert.ok(a.findings.some((f) => f.id === 'under-15h' && f.severity === 'info'));
  assert.equal(a.verdict, 'ok');
});

test('under-15h but missing nothing else still ok; 20h/week gets 8×20/40×wage per week', () => {
  const p = normalizeExtraction({ hourly_wage: 10320, scheduled_weekly_hours: 20, worked_hours: 80 });
  const a = auditPayslip(p);
  // 8 × (20/40) × 10,320 = 41,280 per week × 4 weeks
  assert.equal(a.components.find((c) => c.key === 'weekly_holiday').expected, 165120);
});

test('five-or-fewer employees: no overtime premium, only info finding', () => {
  const p = normalizeExtraction({
    hourly_wage: 10320, scheduled_weekly_hours: 25, worked_hours: 100, overtime_hours: 10,
    base_pay: 1032000, overtime_pay: 103200, weekly_holiday_allowance: 206400, gross_pay: 1341600, net_pay: 1341600,
    deductions: {},
  });
  const a = auditPayslip(p, { hasFiveOrMore: false });
  const ot = a.components.find((c) => c.key === 'overtime');
  assert.equal(ot.expected, 103200); // ×1.0, not ×1.5
  assert.equal(a.premiumApplied, false);
  assert.ok(a.findings.some((f) => f.id === 'under-5'));
});

test('five-or-more: overtime premium applies (×1.5)', () => {
  const p = normalizeExtraction({ hourly_wage: 10320, scheduled_weekly_hours: 25, worked_hours: 100, overtime_hours: 10 });
  const a = auditPayslip(p, { hasFiveOrMore: true });
  assert.equal(a.components.find((c) => c.key === 'overtime').expected, Math.round(10 * 10320 * 1.5));
});

test('gross and net mismatch findings', () => {
  const base = JSON.parse(fs.readFileSync(new URL('../public/samples/sample-clean.extraction.json', import.meta.url), 'utf8'));
  base.gross_pay = 1090720;
  base.net_pay = 1000000;
  const a = auditPayslip(normalizeExtraction(base));
  const ids = a.findings.map((f) => f.id);
  assert.ok(ids.includes('gross-mismatch'));
  assert.ok(ids.includes('net-mismatch'));
});

test('3.3% business withholding on an employee payslip is flagged', () => {
  const p = normalizeExtraction({
    hourly_wage: 10320, scheduled_weekly_hours: 20, worked_hours: 80,
    base_pay: 825600, weekly_holiday_allowance: 165120, gross_pay: 990720,
    deductions: { income_tax: 29722, local_income_tax: 2972 }, net_pay: 990720 - 32694,
  });
  const a = auditPayslip(p);
  assert.ok(a.findings.some((f) => f.id === 'withholding-33' && f.severity === 'medium'));
});

test('over-deducted pension is flagged as medium', () => {
  const p = normalizeExtraction({
    hourly_wage: 10320, scheduled_weekly_hours: 20, worked_hours: 80,
    base_pay: 825600, weekly_holiday_allowance: 165120, gross_pay: 990720,
    deductions: { national_pension: 60000 }, net_pay: 990720 - 60000,
  });
  const a = auditPayslip(p);
  const f = a.findings.find((x) => x.id === 'over-deduct-national_pension');
  assert.ok(f && f.severity === 'medium');
  assert.equal(f.amount, 60000 - Math.round(990720 * 0.0475));
});

test('weeksInPeriod override is respected', () => {
  const p = normalizeExtraction({ hourly_wage: 10320, scheduled_weekly_hours: 25, worked_hours: 100 });
  const a = auditPayslip(p, { weeksInPeriod: 5 });
  assert.equal(a.weeks, 5);
  assert.equal(a.components.find((c) => c.key === 'weekly_holiday').expected, 51600 * 5);
});
