// WageLens — 2026 Korean labour-law constants.
// Every number carries the source it was read from so the audit can show its receipts.

export const YEAR = 2026;

// 고용노동부 고시 제2025-47호 (2025-08-05): 2026.1.1 ~ 2026.12.31 적용
export const MIN_WAGE = {
  hourly: 10320,
  monthly: 2156880, // 주 소정근로 40시간, 월 환산 기준시간 209시간
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
  source: '고용노동부 고시 제2025-47호',
  url: 'https://www.law.go.kr/행정규칙/2026년적용최저임금고시/(2025-47,20250805)',
};

// 2026년 4대보험 근로자 부담률
// 국민연금 9.5% 중 근로자 4.75% (연금개혁 2026년 인상분)
// 건강보험 7.19% 중 근로자 3.595% (50%)
// 장기요양 = 건강보험료 × 0.9448% / 7.19% (= 13.14%)
// 고용보험 실업급여 근로자 0.9%
export const INSURANCE = {
  nationalPension: { label: '국민연금', rate: 0.0475, total: 0.095 },
  healthInsurance: { label: '건강보험', rate: 0.03595, total: 0.0719 },
  longTermCare: { label: '장기요양보험', rateOfHealth: 0.1314, total: 0.009448 },
  employmentInsurance: { label: '고용보험', rate: 0.009, total: 0.009 },
  source: '4대사회보험 정보연계센터 2026년 기준 · 국민연금공단',
  url: 'https://www.4insure.or.kr/pbiz/feii/inscIntroView.do',
};

// 근로기준법 제55조① · 시행령 제30조: 1주 소정근로 15시간 이상 + 개근 → 주휴일 1일 유급
// 40시간 미만 근로자는 (주 소정근로시간 / 40) × 8시간 × 시급
export const WEEKLY_HOLIDAY = {
  minWeeklyHours: 15,
  fullWeekHours: 40,
  paidHoursForFullWeek: 8,
};

// 근로기준법 제56조 가산율 (상시 5인 이상 사업장 — 제11조)
export const PREMIUM = {
  overtime: 0.5, // 연장근로: 통상임금 50% 가산
  night: 0.5, // 야간(22:00~06:00): 50% 가산
  holidayUnder8: 0.5, // 휴일근로 8시간 이내: 50% 가산
  holidayOver8: 1.0, // 휴일근로 8시간 초과: 100% 가산
  minEmployeesForPremium: 5, // 5인 미만은 연장·야간·휴일 가산 미적용
};

export const LAW = {
  minWage: { name: '최저임금법', article: '제6조 제1항' },
  minWageNotice: { name: '고용노동부 고시', article: '제2025-47호 (2026년 적용 최저임금)' },
  weeklyHoliday: { name: '근로기준법', article: '제55조 제1항' },
  weeklyHolidayDecree: { name: '근로기준법 시행령', article: '제30조' },
  overtime: { name: '근로기준법', article: '제56조 제1항' },
  night: { name: '근로기준법', article: '제56조 제1항' },
  holidayWork: { name: '근로기준법', article: '제56조 제2항' },
  fiveEmployees: { name: '근로기준법', article: '제11조 제1항' },
  wageStatement: { name: '근로기준법', article: '제17조 (임금명세서 교부 의무)' },
  insurance: { name: '국민건강보험법·국민연금법·고용보험법', article: '2026년 보험료율' },
};
