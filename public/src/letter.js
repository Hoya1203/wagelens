// WageLens — correction-request letter (Korean) built from the audit result. Deterministic.

const won = (n) => Number(n || 0).toLocaleString('ko-KR');

export function buildLetter(payslip, audit, opts = {}) {
  const p = payslip || {};
  const a = audit || {};
  const today = opts.today || new Date().toISOString().slice(0, 10);
  const to = p.employer_name ? `${p.employer_name} 담당자님` : '사업주님';
  const from = p.employee_name || '(근로자)';
  const period = p.period_year && p.period_month ? `${p.period_year}년 ${p.period_month}월분` : '해당 월';
  const s = a.summary || {};
  const findings = (a.findings || []).filter((f) => f.severity === 'high' || f.severity === 'medium');

  const lines = [];
  lines.push(`제목: ${period} 급여명세서 확인 및 차액 지급 요청`);
  lines.push('');
  lines.push(`${to}, 안녕하세요. ${from}입니다.`);
  lines.push(`${period} 급여명세서를 확인한 결과, 아래와 같이 산정 기준과 차이가 있어 확인을 부탁드립니다.`);
  lines.push('');
  lines.push('1. 확인 요청 사항');
  if (findings.length === 0) {
    lines.push('   - 현재 명세서의 항목과 2026년 기준(최저임금, 주휴수당, 4대보험)은 일치합니다. 다만 기재된 근무시간이 실제와 다르면 알려주세요.');
  } else {
    findings.forEach((f, i) => {
      lines.push(`   ${i + 1}) ${f.title}`);
      lines.push(`      - ${f.detail}`);
    });
  }
  lines.push('');
  lines.push('2. 산정 내역 (2026년 기준)');
  lines.push(`   - 적용 시급: ₩${won(a.effectiveWage)} (2026년 최저임금 ₩${won(a.minimumWage)}/시간)`);
  for (const c of a.components || []) {
    if (c.skipped) continue;
    const paid = c.paid === null || c.paid === undefined ? '-' : `₩${won(c.paid)}`;
    const exp = c.expected === null || c.expected === undefined ? '-' : `₩${won(c.expected)}`;
    const gap = c.gap ? ` (차이 ₩${won(c.gap)})` : '';
    lines.push(`   - ${c.label}: 산정 ₩${won(c.expected)} / 지급 ${paid}${gap}`.replace('산정 ₩-', `산정 ${exp}`));
  }
  if ((s.gap || 0) > 0) {
    lines.push(`   - 예상 차액 합계: ₩${won(s.gap)}`);
  }
  lines.push('');
  lines.push('3. 요청 사항');
  if ((s.gap || 0) > 0) {
    lines.push(`   - 위 차액 ₩${won(s.gap)}의 산정 근거를 확인해 주시고, 다음 급여일까지 정산해 주시기 바랍니다.`);
  } else {
    lines.push('   - 위 내역이 맞는지 확인해 주시고, 다른 기준이 적용되었다면 알려주시기 바랍니다.');
  }
  lines.push('   - 근로기준법 제17조에 따라 임금의 구성항목·계산방법·지급방법이 적힌 임금명세서를 서면으로 교부해 주시기 바랍니다.');
  lines.push('');
  lines.push(`작성일: ${today}`);
  lines.push(`작성자: ${from}`);
  lines.push('');
  lines.push('※ 본 내용은 급여명세서와 공개된 2026년 법령·요율 기준으로 자동 점검한 결과입니다. 최종 판단은 고용노동부 상담(1350) 또는 공인노무사와 확인해 주세요.');

  return lines.join('\n');
}
