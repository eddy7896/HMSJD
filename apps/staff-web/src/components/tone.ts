export type Tone = 'ok' | 'wait' | 'bad' | 'plain';

/** Which tone a status word gets; a rejection always wins over a word like "paid" in the same status. */
export function toneForStatus(status: string): Tone {
  if (/reject|attention|failed/.test(status)) return 'bad';
  if (/approved|synced|paid|executed|completed|confirmed/.test(status)) return 'ok';
  if (/await|waiting|pending/.test(status)) return 'wait';
  return 'plain';
}
