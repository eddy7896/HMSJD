// Pure checks over the written rules. Each returns a list of problems (empty means the rule holds).
const rows = (md) => md.split('\n').filter((l) => l.startsWith('|')).map((l) => l.slice(1, -1).split('|').map((c) => c.trim()));

// ADR-0003: the role matrix keeps its walls. Columns: Treasurer, President, Vice president, Committee, Platform admin, Public.
export function matrixProblems(adr3) {
  const table = rows(adr3);
  const header = ['Right', 'Treasurer', 'President', 'Vice president', 'Committee', 'Platform admin', 'Public'];
  if (!table.some((r) => r.join() === header.join())) return ['role matrix header not found'];
  const row = (name) => table.find((r) => r[0].startsWith(name))?.slice(1);
  const expect = {
    'Manage households': ['Yes', 'Read', 'Read', 'No', 'No', 'No'],
    'Household payment history': ['Yes', 'Yes', 'Yes', 'No', 'No', 'No'],
    'Record money': ['Yes', 'No', 'No', 'No', 'No', 'No'],
    'See ledger': ['Yes', 'Yes', 'Yes', 'Yes, payer and beneficiary identity removed', 'No', 'No'],
    'Beneficiary names': ['Yes', 'Yes', 'Yes', 'No', 'No', 'No'],
    'Approve vouchers': ['No', 'Yes', 'Yes', 'If granted', 'No', 'No'],
    'Approve and publish reports': ['No', 'Yes', 'Yes', 'No', 'No', 'No'],
    'Manage members': ['No', 'Yes', 'No', 'No', 'No', 'No'],
    'Change mosque settings': ['No', 'Yes', 'No', 'No', 'No', 'No'],
    'Approve corrections': ['No', 'Yes', 'Yes', 'No', 'No', 'No'],
    'Set up a mosque': ['No', 'No', 'No', 'No', 'Yes', 'No'],
    'Read published reports': ['Yes', 'Yes', 'Yes', 'Yes', 'Yes', 'Yes'],
  };
  const problems = [];
  for (const [name, want] of Object.entries(expect)) {
    const got = row(name);
    if (!got) problems.push(`matrix row missing: ${name}`);
    else if (got.join('|') !== want.join('|')) problems.push(`matrix row changed: ${name}`);
  }
  const listed = table.slice(table.findIndex((r) => r.join() === header.join()) + 2).filter((r) => r.length === 7);
  for (const r of listed) if (!Object.keys(expect).some((n) => r[0].startsWith(n))) problems.push(`unreviewed matrix row: ${r[0]}`);
  return problems;
}

// ADR-0007: the fund list and which funds can transfer out are the same in the product rules.
export function fundProblems(adr7, ssot) {
  const funds = 'General, Property income, Capital, Zakat, Sadaqat, Fitr, Imdad';
  const problems = [];
  if (!adr7.includes(`The fund list is fixed: ${funds}.`)) problems.push('ADR-0007 fund list changed');
  if (!adr7.includes('Only General and Property income may transfer money out')) problems.push('ADR-0007 transfer rule changed');
  if (!ssot.includes('The funds are General, Property income, Capital, Zakat, Sadaqat, Fitr and Imdad.')) problems.push('SSOT fund list differs from ADR-0007');
  if (!ssot.includes('Only General and Property income transfer out')) problems.push('SSOT transfer rule differs from ADR-0007');
  return problems;
}

// 05, section 7: every non-negotiable rule has a check that runs now, or says which task will add one.
export function coverageProblems(agents, coverage, liveChecks, taskIds) {
  const section = agents.split(/^## Non-negotiable rules$/m)[1]?.split(/^## /m)[0] ?? '';
  const numbers = [...section.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
  const problems = [];
  if (!numbers.length) problems.push('no non-negotiable rules found');
  for (const n of numbers) {
    const entry = coverage[n];
    if (!entry) { problems.push(`rule ${n} has no coverage entry`); continue; }
    for (const c of entry.now ?? []) if (!liveChecks.includes(c)) problems.push(`rule ${n} names a check that does not exist: ${c}`);
    if (!entry.pending && !entry.reviewOnly && !(entry.now ?? []).length) problems.push(`rule ${n} has no check, task or review item`);
    for (const p of entry.pending ?? []) if (!taskIds.includes(p.task)) problems.push(`rule ${n} waits for an unknown task: ${p.task}`);
  }
  for (const n of Object.keys(coverage)) if (!numbers.includes(Number(n))) problems.push(`coverage entry for a rule that does not exist: ${n}`);
  return problems;
}
