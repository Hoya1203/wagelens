// WageLens — tamper-evident receipt hashing (Web Crypto SHA-256, works in browsers and Node 20+).

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

export async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Receipt over the audited numbers + audit summary. */
export async function auditReceipt(payslip, audit) {
  const payload = {
    v: 1,
    policyYear: 2026,
    payslip,
    verdict: audit?.verdict,
    summary: audit?.summary,
    findings: (audit?.findings || []).map((f) => ({ id: f.id, severity: f.severity, amount: f.amount ?? null })),
  };
  const canonical = canonicalJson(payload);
  const hash = await sha256Hex(canonical);
  return { canonical, hash };
}
