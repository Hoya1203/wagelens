// WageLens — payslip extraction schema, normalisation and field definitions.

import { num } from './audit.js';

export const NUMERIC_FIELDS = [
  'hourly_wage',
  'scheduled_weekly_hours',
  'worked_hours',
  'overtime_hours',
  'night_hours',
  'holiday_work_hours',
  'base_pay',
  'overtime_pay',
  'night_pay',
  'holiday_work_pay',
  'weekly_holiday_allowance',
  'allowances_total',
  'gross_pay',
  'net_pay',
];

export const DEDUCTION_FIELDS = [
  'national_pension',
  'health_insurance',
  'long_term_care',
  'employment_insurance',
  'income_tax',
  'local_income_tax',
  'other',
];

/** Fields the reviewer can edit before the audit re-runs. */
export const EDIT_FIELDS = [
  { key: 'hourly_wage', label: '시급 Hourly wage', step: 10 },
  { key: 'scheduled_weekly_hours', label: '주 소정근로시간 Weekly scheduled hours', step: 1 },
  { key: 'worked_hours', label: '기본 근로시간 Regular hours', step: 1 },
  { key: 'overtime_hours', label: '연장 hours', step: 1 },
  { key: 'night_hours', label: '야간 hours', step: 1 },
  { key: 'holiday_work_hours', label: '휴일 hours', step: 1 },
  { key: 'base_pay', label: '기본급 Base pay', step: 100 },
  { key: 'overtime_pay', label: '연장수당 Overtime pay', step: 100 },
  { key: 'night_pay', label: '야간수당 Night pay', step: 100 },
  { key: 'holiday_work_pay', label: '휴일수당 Holiday pay', step: 100 },
  { key: 'weekly_holiday_allowance', label: '주휴수당 Weekly holiday allowance', step: 100 },
  { key: 'allowances_total', label: '기타 수당 Allowances', step: 100 },
  { key: 'gross_pay', label: '급여 총액 Gross pay', step: 100 },
  { key: 'net_pay', label: '실수령액 Net pay', step: 100 },
];

export const DEDUCTION_LABELS = {
  national_pension: '국민연금',
  health_insurance: '건강보험',
  long_term_care: '장기요양',
  employment_insurance: '고용보험',
  income_tax: '소득세',
  local_income_tax: '지방소득세',
  other: '기타공제',
};

function str(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

/** Turn any extraction result into the canonical payslip shape. Never throws. */
export function normalizeExtraction(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {
    is_payslip: src.is_payslip !== false,
    employer_name: str(src.employer_name),
    employee_name: str(src.employee_name),
    period_year: num(src.period_year),
    period_month: num(src.period_month),
    confidence: ['high', 'medium', 'low'].includes(src.confidence) ? src.confidence : null,
    notes: Array.isArray(src.notes) ? src.notes.map(String).slice(0, 12) : [],
    deductions: {},
  };
  for (const f of NUMERIC_FIELDS) out[f] = num(src[f]);
  const d = src.deductions && typeof src.deductions === 'object' ? src.deductions : {};
  for (const f of DEDUCTION_FIELDS) out.deductions[f] = num(d[f]);
  return out;
}

/** Basic sanity checks on an extraction before showing it. Returns a list of problems (empty = fine). */
export function validateExtraction(p) {
  const problems = [];
  if (!p || typeof p !== 'object') return ['not an object'];
  if (p.is_payslip === false) problems.push('not a payslip');
  if (p.hourly_wage === null || p.worked_hours === null) problems.push('hourly wage or hours missing');
  if (p.gross_pay === null && (p.base_pay === null || p.base_pay === undefined)) problems.push('no pay figures');
  for (const f of NUMERIC_FIELDS) {
    if (p[f] !== null && p[f] < 0) problems.push(`negative ${f}`);
  }
  return problems;
}

/** The JSON schema sent to Nebius Token Factory with response_format: json_schema (strict). */
export const PAYSLIP_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'is_payslip',
    'employer_name',
    'employee_name',
    'period_year',
    'period_month',
    'hourly_wage',
    'scheduled_weekly_hours',
    'worked_hours',
    'overtime_hours',
    'night_hours',
    'holiday_work_hours',
    'base_pay',
    'overtime_pay',
    'night_pay',
    'holiday_work_pay',
    'weekly_holiday_allowance',
    'allowances_total',
    'gross_pay',
    'deductions',
    'net_pay',
    'confidence',
    'notes',
  ],
  properties: {
    is_payslip: { type: 'boolean' },
    employer_name: { type: ['string', 'null'] },
    employee_name: { type: ['string', 'null'] },
    period_year: { type: ['number', 'null'] },
    period_month: { type: ['number', 'null'] },
    hourly_wage: { type: ['number', 'null'] },
    scheduled_weekly_hours: { type: ['number', 'null'] },
    worked_hours: { type: ['number', 'null'] },
    overtime_hours: { type: ['number', 'null'] },
    night_hours: { type: ['number', 'null'] },
    holiday_work_hours: { type: ['number', 'null'] },
    base_pay: { type: ['number', 'null'] },
    overtime_pay: { type: ['number', 'null'] },
    night_pay: { type: ['number', 'null'] },
    holiday_work_pay: { type: ['number', 'null'] },
    weekly_holiday_allowance: { type: ['number', 'null'] },
    allowances_total: { type: ['number', 'null'] },
    gross_pay: { type: ['number', 'null'] },
    deductions: {
      type: 'object',
      additionalProperties: false,
      required: DEDUCTION_FIELDS,
      properties: Object.fromEntries(DEDUCTION_FIELDS.map((k) => [k, { type: ['number', 'null'] }])),
    },
    net_pay: { type: ['number', 'null'] },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    notes: { type: 'array', items: { type: 'string' } },
  },
};
