// The "money trail" around one K7 alert, from the payments K7 stores with it (transactions/k7-<alert key>-N):
// the flagged payment itself, payments into its sender before it and payments out of its receiver after it.
// Pure, so it is unit tested; the Overview card and the header pill draw it (islands/k7-visuals.tsx).

export const TRAIL_SIDE_MAX = 4;
const real = account => !!account && account !== 'Not supplied';

// Keeps one entry per counterparty: payments are counted, amounts added while the currency stays the same.
function addParty(map, account, tx) {
  const party = map.get(account) || { account, amount: 0, currency: tx.currency || null, count: 0 };
  party.count++;
  if (party.amount != null && tx.amount != null && (tx.currency || null) === party.currency) party.amount += tx.amount;
  else party.amount = null;
  map.set(account, party);
}

// alert: a normalized alert (dataContracts.normalizeAlert); transactions: normalized payments stored with it.
export function buildTrail(alert, transactions) {
  if (!alert) return null;
  const payments = (transactions || []).filter(tx => tx && real(tx.fromAccount) && real(tx.toAccount) && tx.fromAccount !== tx.toAccount);
  const own = payments.find(tx => alert.transactionId && tx.id === alert.transactionId) || null;
  const flaggedAccount = real(alert.suspiciousAccount) ? alert.suspiciousAccount : own?.fromAccount || null;
  let sender = own?.fromAccount || flaggedAccount, receiver = own?.toAccount || null;
  if (!sender) return null;
  const others = payments.filter(tx => tx !== own);
  // K7 stored the flagged payment under an earlier alert: its receiver is the account the other payments leave from.
  if (!receiver) {
    const away = new Map();
    for (const tx of others) if (tx.fromAccount !== sender && tx.toAccount !== sender) away.set(tx.fromAccount, (away.get(tx.fromAccount) || 0) + 1);
    receiver = [...away.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }
  const inflow = new Map(), outflow = new Map();
  let used = own ? 1 : 0, loops = 0;
  for (const tx of others) {
    if (tx.toAccount === sender && tx.fromAccount !== receiver) { addParty(inflow, tx.fromAccount, tx); used++; }
    else if (receiver && tx.fromAccount === receiver && tx.toAccount !== sender) { addParty(outflow, tx.toAccount, tx); used++; }
    else if (receiver && tx.fromAccount === receiver && tx.toAccount === sender) { loops++; used++; }
    else if (!receiver && tx.fromAccount === sender) { addParty(outflow, tx.toAccount, tx); used++; }
  }
  // An account that paid the sender and was then paid by the receiver closes a loop: drawn once, on the left.
  const back = new Set([...outflow.keys()].filter(account => inflow.has(account)));
  for (const account of back) { inflow.get(account).loop = true; outflow.delete(account); }
  const rank = (a, b) => (b.amount ?? -1) - (a.amount ?? -1) || b.count - a.count || a.account.localeCompare(b.account);
  const ins = [...inflow.values()].sort(rank), outs = [...outflow.values()].sort(rank);
  const accounts = new Set([sender, receiver, ...inflow.keys(), ...outflow.keys()].filter(Boolean));
  return {
    alertId: alert.id, firebaseKey: alert.firebaseKey || '', score: alert.riskScore ?? null, severity: alert.severity || 'high',
    flagged: flaggedAccount === receiver ? 'receiver' : 'sender', sender, receiver,
    payment: own ? { amount: own.amount, currency: own.currency, timestamp: own.timestamp } : null,
    inflow: ins.slice(0, TRAIL_SIDE_MAX), outflow: outs.slice(0, TRAIL_SIDE_MAX),
    moreIn: Math.max(0, ins.length - TRAIL_SIDE_MAX), moreOut: Math.max(0, outs.length - TRAIL_SIDE_MAX),
    loops: loops + back.size, accounts: accounts.size, payments: used,
  };
}

// "16975:80634E1EEF" → "80634E1EEF": the account part of an IBM bank:account ID, cut to fit a small label.
export function shortAccount(account, max = 10) {
  const text = String(account || '');
  const part = text.includes(':') ? text.slice(text.indexOf(':') + 1) : text;
  return part.length > max ? `…${part.slice(-(max - 1))}` : part;
}

// Payments checked, estimated between the host's once-a-second updates so the count ticks smoothly.
// k7: the normalized K7 status; elapsedMs: time since that status arrived. Never runs more than 1.5 s ahead.
export function estimateSent(k7, elapsedMs) {
  if (!k7 || k7.state !== 'running' || !k7.speed) return k7?.sent || 0;
  const ahead = Math.min(1.5, Math.max(0, elapsedMs / 1000)) * k7.speed;
  return Math.min(k7.total || Infinity, Math.floor(k7.sent + ahead));
}
