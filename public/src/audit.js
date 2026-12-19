// WageLens — deterministic audit engine.
// Same payslip in, same verdict out. No model output is trusted for arithmetic:
// the LLM reads the document, this module decides what the numbers mean.

import { MIN_WAGE, INSURANCE, WEEKLY_HOLIDAY, PREMIUM, LAW } from './constants.js';

/** Coerce anything the extractor (or a human editor) produced into a number or null. */
export function num(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const cleaned = String(v).replace(/[₩원,\s]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === 'null') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

const won = (n) => (n === null || n === undefined ? null : Math.round(n));
const diff = (a, b) => (a === null || b === null ? null : Math.round(a - b));

const SEVERITY_RANK = { high: 0, medium: 1, info: 2 };

export const ASSUMPTIONS = [
  'worked_hours = regular scheduled hours paid at the base hourly rate. overtime_hours, night_hours and holiday_work_hours are separate premium hour buckets (not already inside worked_hours).',
  'Allowances (식대 etc.) are paid as written and are not counted toward the minimum-wage comparison.',
  'Deduction checks use the 2026 employee contribution rates on the gross paid: pension 4.75%, health 3.595%, long-term care 13.14% of the health premium, employment 0.9%. Actual bills can differ (pension standard income, part-time exemptions, dependent status).',
];

/**
 * @param {object} payslip normalized extraction (numbers or null)
 * @param {{ hasFiveOrMore?: boolean, weeksInPeriod?: number|null }} [options]
 */
export function auditPayslip(payslip, options = {}) {
  const p = payslip || {};
  const hasFiveOrMore = options.hasFiveOrMore !== false; // default: 5인 이상
  const wage = num(p.hourly_wage);
  const sched = num(p.scheduled_weekly_hours) ?? 0;
  const workedHours = num(p.worked_hours);
  const overtimeHours = num(p.overtime_hours) ?? 0;
  const nightHours = num(p.night_hours) ?? 0;
  const holidayHours = num(p.holiday_work_hours) ?? 0;

  const minimumWage = MIN_WAGE.hourly;
  const effWage = wage === null ? minimumWage : Math.max(wage, minimumWage);
  const premiumOn = hasFiveOrMore;

  const components = [];
  const pushComp = (c) => {
    c.gap = diff(c.expected, c.paid);
    components.push(c);
  };

  // 1) Base pay
  pushComp({
    key: 'base',
    label: '기본급 Base pay',
    detail: workedHours === null ? 'hours missing' : `${workedHours}h × ₩${effWage.toLocaleString('ko-KR')}`,
    expected: workedHours === null ? null : won(workedHours * effWage),
    paid: won(num(p.base_pay)),
  });

  // 2) Overtime / night / holiday premiums (근로기준법 제56조, 상시 5인 이상)
  const addPremium = (key, label, hours, multiplier, lawRef, note) => {
    if (!hours) {
      pushComp({ key, label, detail: 'no hours', expected: 0, paid: won(num(p[`${key}_pay`])) ?? 0, skipped: true });
      return;
    }
    pushComp({
      key,
      label,
      detail: `${hours}h × ₩${effWage.toLocaleString('ko-KR')} × ${multiplier}${premiumOn ? '' : ' (5인 미만: 가산 미적용)'}`,
      expected: won(hours * effWage * multiplier),
      paid: won(num(p[`${key}_pay`])),
      law: lawRef,
      note,
    });
  };
  addPremium('overtime', '연장수당 Overtime', overtimeHours, premiumOn ? 1 + PREMIUM.overtime : 1, LAW.overtime);
  addPremium('night', '야간수당 Night (22–06)', nightHours, premiumOn ? 1 + PREMIUM.night : 1, LAW.night);
  addPremium('holiday_work', '휴일수당 Holiday work', holidayHours, premiumOn ? 1 + PREMIUM.holidayUnder8 : 1, LAW.holidayWork);

  // 3) Weekly holiday allowance (주휴수당)
  let weeklyHolidayExpected = 0;
  let weeks = num(options.weeksInPeriod);
  if (weeks === null && sched > 0 && workedHours !== null) {
    weeks = Math.round((workedHours / sched) * 100) / 100;
  }
  let weeklyHolidayEligible = sched >= WEEKLY_HOLIDAY.minWeeklyHours;
  if (weeklyHolidayEligible) {
    const perWeek = (Math.min(sched, WEEKLY_HOLIDAY.fullWeekHours) / WEEKLY_HOLIDAY.fullWeekHours) * WEEKLY_HOLIDAY.paidHoursForFullWeek * effWage;
    weeklyHolidayExpected = won(perWeek * (weeks ?? 0));
  }
  pushComp({
    key: 'weekly_holiday',
    label: '주휴수당 Weekly holiday allowance',
    detail: weeklyHolidayEligible
      ? `${sched}h/week → ${won((Math.min(sched, 40) / 40) * 8 * effWage).toLocaleString('ko-KR')}₩ × ${weeks ?? 0} week(s)`
      : `${sched}h/week < 15h — not eligible`,
    expected: weeklyHolidayExpected,
    paid: won(num(p.weekly_holiday_allowance)) ?? 0,
    law: LAW.weeklyHoliday,
  });

  // 4) Other allowances are taken as written
  const allowances = won(num(p.allowances_total)) ?? 0;
  pushComp({ key: 'allowances', label: '기타 수당 Allowances', detail: 'paid as written', expected: allowances, paid: allowances });

  const expectedGross = components.reduce((s, c) => s + (c.expected ?? 0), 0);
  const statedGross = won(num(p.gross_pay));
  const paidGross = statedGross ?? components.reduce((s, c) => s + (c.paid ?? 0), 0);
  const gap = Math.max(0, Math.round(expectedGross - paidGross));

  // 5) Deductions vs 2026 employee rates
  const d = p.deductions || {};
  const paidDed = {
    national_pension: won(num(d.national_pension)) ?? 0,
    health_insurance: won(num(d.health_insurance)) ?? 0,
    long_term_care: won(num(d.long_term_care)) ?? 0,
    employment_insurance: won(num(d.employment_insurance)) ?? 0,
    income_tax: won(num(d.income_tax)) ?? 0,
    local_income_tax: won(num(d.local_income_tax)) ?? 0,
    other: won(num(d.other)) ?? 0,
  };
  const baseForRates = paidGross || expectedGross;
  const expHealth = Math.round(baseForRates * INSURANCE.healthInsurance.rate);
  const expDed = {
    national_pension: Math.round(baseForRates * INSURANCE.nationalPension.rate),
    health_insurance: expHealth,
    long_term_care: Math.round(expHealth * INSURANCE.longTermCare.rateOfHealth),
    employment_insurance: Math.round(baseForRates * INSURANCE.employmentInsurance.rate),
  };
  const paidDedTotal = Object.values(paidDed).reduce((s, v) => s + v, 0);
  const expDedTotal = Object.values(expDed).reduce((s, v) => s + v, 0);
  const paidNet = won(num(p.net_pay));

  // ── Findings ────────────────────────────────────────────────────────────
  const findings = [];
  const add = (f) => findings.push(f);

  if (wage !== null && wage < minimumWage) {
    add({
      id: 'min-wage',
      severity: 'high',
      title: `시급이 2026년 최저임금(₩${minimumWage.toLocaleString('ko-KR')})보다 낮습니다`,
      titleEn: `Hourly wage is below the 2026 statutory minimum`,
      detail: `명시 시급 ₩${wage.toLocaleString('ko-KR')} vs 최저임금 ₩${minimumWage.toLocaleString('ko-KR')} (차이 ₩${(minimumWage - wage).toLocaleString('ko-KR')}/h). 기본급만 다시 계산해도 근무시간 기준 ₩${((minimumWage - wage) * (workedHours ?? 0)).toLocaleString('ko-KR')} 이상 부족합니다.`,
      amount: won((minimumWage - wage) * (workedHours ?? 0)),
      law: [LAW.minWage, LAW.minWageNotice],
    });
  }

  const gapComp = (key, id, severity, titleKo, titleEn, law) => {
    const c = components.find((x) => x.key === key);
    if (!c || c.expected === null || c.gap === null) return;
    if (c.gap > 10) {
      add({
        id,
        severity,
        title: `${titleKo} — ₩${c.gap.toLocaleString('ko-KR')} 부족`,
        titleEn,
        detail: `산정 기대액 ₩${c.expected.toLocaleString('ko-KR')} · 명세서 ₩${(c.paid ?? 0).toLocaleString('ko-KR')} · 차이 ₩${c.gap.toLocaleString('ko-KR')}`,
        amount: c.gap,
        law,
      });
    }
  };
  gapComp('base', 'base-gap', 'high', '기본급 과소지급', 'Base pay short of hours × wage', [LAW.minWage]);
  gapComp('overtime', 'overtime-gap', 'high', '연장근로 가산수당 부족', 'Overtime premium underpaid', [LAW.overtime]);
  gapComp('night', 'night-gap', 'high', '야간근로 가산수당 부족', 'Night premium underpaid', [LAW.night]);
  gapComp('holiday_work', 'holiday-gap', 'high', '휴일근로 가산수당 부족', 'Holiday-work premium underpaid', [LAW.holidayWork]);
  gapComp('weekly_holiday', 'weekly-holiday-gap', 'high', '주휴수당 미지급·과소지급', 'Weekly holiday allowance missing or short', [LAW.weeklyHoliday, LAW.weeklyHolidayDecree]);

  if (statedGross !== null) {
    const lineSum = components.reduce((s, c) => s + (c.paid ?? 0), 0);
    if (Math.abs(lineSum - statedGross) > 10) {
      add({
        id: 'gross-mismatch',
        severity: 'medium',
        title: '명세서 항목 합계와 지급 총액이 다릅니다',
        titleEn: 'Payslip lines do not add up to the stated gross',
        detail: `항목 합계 ₩${lineSum.toLocaleString('ko-KR')} vs 급여 총액 ₩${statedGross.toLocaleString('ko-KR')} (차이 ₩${(statedGross - lineSum).toLocaleString('ko-KR')})`,
        amount: Math.abs(statedGross - lineSum),
        law: [LAW.wageStatement],
      });
    }
  }
  if (paidNet !== null) {
    const calcNet = paidGross - paidDedTotal;
    if (Math.abs(calcNet - paidNet) > 10) {
      add({
        id: 'net-mismatch',
        severity: 'medium',
        title: '공제 후 실수령액이 명세서와 맞지 않습니다',
        titleEn: 'Net pay does not equal gross minus deductions',
        detail: `총액 − 공제 = ₩${calcNet.toLocaleString('ko-KR')} vs 명세서 실수령 ₩${paidNet.toLocaleString('ko-KR')}`,
        amount: Math.abs(calcNet - paidNet),
        law: [LAW.wageStatement],
      });
    }
  }

  // 3.3% withholding on a regular hourly employee
  if (baseForRates > 0) {
    const threeThree = paidDed.income_tax + paidDed.local_income_tax;
    if (threeThree > 0 && Math.abs(threeThree / baseForRates - 0.033) < 0.002) {
      add({
        id: 'withholding-33',
        severity: 'medium',
        title: '근로자에게 3.3% 사업소득 원천징수 적용',
        titleEn: '3.3% business-income withholding applied to an employee payslip',
        detail: `세금 공제 ₩${threeThree.toLocaleString('ko-KR')} = 총액의 약 3.3%. 근로자(아르바이트 포함)는 3.3% 사업소득이 아니라 근로소득세(간이세액표)로 처리되고 4대보험 가입 대상입니다. 고용 형태를 확인하세요.`,
        amount: threeThree,
        law: [LAW.wageStatement],
      });
    }
    // over-deducted insurance lines
    const rateChecks = [
      ['national_pension', expDed.national_pension, '국민연금', 'National pension'],
      ['health_insurance', expDed.health_insurance, '건강보험', 'Health insurance'],
      ['long_term_care', expDed.long_term_care, '장기요양보험', 'Long-term care'],
      ['employment_insurance', expDed.employment_insurance, '고용보험', 'Employment insurance'],
    ];
    for (const [k, exp, ko, en] of rateChecks) {
      const paid = paidDed[k];
      if (paid > exp * 1.05 + 10) {
        add({
          id: `over-deduct-${k}`,
          severity: 'medium',
          title: `${ko} 과다공제 의심`,
          titleEn: `${en} deducted above the 2026 employee rate`,
          detail: `공제 ₩${paid.toLocaleString('ko-KR')} vs 2026 근로자 부담 기준 ₩${exp.toLocaleString('ko-KR')} (초과 ₩${(paid - exp).toLocaleString('ko-KR')})`,
          amount: paid - exp,
          law: [LAW.insurance],
        });
      } else if (paid > 0 && paid < exp * 0.95 - 10) {
        add({
          id: `under-deduct-${k}`,
          severity: 'info',
          title: `${ko} 기준보다 적게 공제됨`,
          titleEn: `${en} deducted below the 2026 employee rate`,
          detail: `공제 ₩${paid.toLocaleString('ko-KR')} vs 기준 ₩${exp.toLocaleString('ko-KR')}. 사업장의 신고 기준(보수월액·가입 여부)에 따라 달라질 수 있으니 공단 고지서로 확인하세요.`,
          amount: exp - paid,
          law: [LAW.insurance],
        });
      }
    }
  }

  if (!hasFiveOrMore) {
    add({
      id: 'under-5',
      severity: 'info',
      title: '상시 5인 미만 사업장 옵션이 켜져 있습니다',
      titleEn: 'Fewer than 5 employees selected',
      detail: '연장·야간·휴일 가산(근로기준법 제56조)은 적용되지 않습니다. 최저임금과 주휴수당은 그대로 적용됩니다.',
      law: [LAW.fiveEmployees],
    });
  }
  if (sched > 0 && sched < WEEKLY_HOLIDAY.minWeeklyHours) {
    add({
      id: 'under-15h',
      severity: 'info',
      title: '주 15시간 미만 소정근로 — 주휴수당 대상 아님',
      titleEn: 'Under 15 scheduled hours a week — weekly holiday allowance does not apply',
      detail: `주 소정근로 ${sched}시간.`,
      law: [LAW.weeklyHolidayDecree],
    });
  }

  findings.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

  const hasActionable = findings.some((f) => f.severity === 'high' || f.severity === 'medium');
  const verdict = gap > 1 ? 'underpaid' : hasActionable ? 'review' : 'ok';

  return {
    verdict,
    currency: 'KRW',
    effectiveWage: effWage,
    minimumWage,
    premiumApplied: premiumOn,
    weeks,
    summary: {
      expectedGross,
      paidGross,
      gap,
      expectedDeductions: expDedTotal,
      paidDeductions: paidDedTotal,
      expectedNet: expectedGross - expDedTotal,
      paidNet,
    },
    components,
    deductions: {
      expected: expDed,
      paid: paidDed,
      paidTotal: paidDedTotal,
      expectedTotal: expDedTotal,
      baseForRates,
    },
    findings,
    assumptions: ASSUMPTIONS,
    basis: [
      { label: '2026 최저임금', value: `₩${MIN_WAGE.hourly.toLocaleString('ko-KR')}/h`, source: MIN_WAGE.source, url: MIN_WAGE.url },
      { label: '4대보험 근로자 부담', value: '연금 4.75% · 건강 3.595% · 장기요양 13.14% of 건강 · 고용 0.9%', source: INSURANCE.source, url: INSURANCE.url },
      { label: '주휴수당', value: '주 15h 이상 · (주 소정/40)×8h×시급', source: '근로기준법 제55조 · 시행령 제30조' },
    ],
  };
}
