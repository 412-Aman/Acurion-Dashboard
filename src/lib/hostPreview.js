// Development only (VITE_HOST_PREVIEW=true with `vite`): simulates the Acurion host so the live controls
// can be reviewed without Firebase. Never part of a production build (config.HOST_PREVIEW is false there).
// The K7 alerts follow the shape of K7's demo desk; the upload summary is a real core-model run on one day
// of IBM HI-Small (482,089 transactions), recorded on 15 Nov 2026. The column review is built from the chosen
// file's first rows the way the bridge builds it, with a small alias table standing in for the batch API.
import { packFile, inspectCsv } from './uploadPacking.js';

const ALIASES = { transaction_id: /^(transaction|txn|tx|trans)[ _-]?(id|ref)|^payment_id$|^reference/i, sender: /^(sender|from|origin|payer|source|debtor)([ _-]?(account|acct|id))?$|^nameorig$/i,
  receiver: /^(receiver|to|dest|destination|payee|beneficiary|creditor|target)([ _-]?(account|acct|id))?$|^namedest$/i, amount: /^(amount|amt|value|amount[ _]paid)$/i,
  timestamp: /^(timestamp|date[ _]?time|transaction[ _]?(date|time)|posted|booking[ _]date|date)$/i, payment_currency: /currency$/i, payment_format: /^(payment[ _]?(format|type)|type|channel)$/i,
  sender_bank: /^(from|sender)[ _]bank$/i, receiver_bank: /^(to|receiver)[ _]bank$/i, label: /laundering|fraud|label|suspicious/i };
const kindOf = values => { const v = values.filter(Boolean); if (!v.length) return 'empty'; const share = t => v.filter(t).length / v.length;
  if (share(x => /^[-+]?[\d,]*\.?\d+$/.test(x.replace(/[\s$€£]/g, ''))) >= .9) return 'number'; if (share(x => /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})([ T].*)?$/.test(x)) >= .9) return 'date'; if (share(x => /^\d{1,2}:\d{2}/.test(x)) >= .9) return 'time'; return 'text'; };
function previewReview(text) {
  const { columns: header, delimiter } = inspectCsv(text.slice(0, 65536), text.length);
  const rows = text.split(/\r?\n/).slice(1, 201).filter(l => l.trim()).map(l => l.split(delimiter).map(c => c.trim().replace(/^"|"$/g, '')));
  const orderOf = values => { const parts = values.map(v => v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?=$|[ T])/)).filter(Boolean); if (!parts.length) return null; if (parts.some(p => +p[1] > 12)) return 'day_first'; if (parts.some(p => +p[2] > 12)) return 'month_first'; return 'ambiguous'; };
  const columns = header.map((name, i) => { const values = rows.map(r => r[i] || ''), kept = values.filter(Boolean), kind = kindOf(values); return { name, kind, distinct: kept.length ? Math.round(new Set(kept).size / kept.length * 100) / 100 : 0, samples: [...new Set(kept)].slice(0, 3).map(s => s.slice(0, 40)), dateOrder: kind === 'date' ? orderOf(kept) : null }; });
  const ibm = header.includes('From Bank') && header.includes('To Bank') && header.includes('Amount Paid');
  const suggested = {}, used = new Set();
  if (ibm) Object.assign(suggested, { sender: 'From Bank + Account', receiver: 'To Bank + Account.1', amount: 'Amount Paid', timestamp: 'Timestamp', amount_received: 'Amount Received', payment_currency: 'Payment Currency', receiving_currency: 'Receiving Currency', payment_format: 'Payment Format', sender_bank: 'From Bank', receiver_bank: 'To Bank', label: 'Is Laundering' });
  else for (const [field, test] of Object.entries(ALIASES)) { const hit = header.find(c => !used.has(c) && test.test(c)); if (hit) { suggested[field] = hit; used.add(hit); } }
  const missing = ['sender', 'receiver', 'amount', 'timestamp'].filter(f => !suggested[f]);
  return { datasetType: ibm ? 'ibm_aml' : 'generic', rows: rows.length, rowsEstimated: false, columns, suggested, fixed: ibm ? ['sender', 'receiver', 'amount', 'timestamp'] : [], missing, alternatives: {}, warnings: [], message: '', askedAt: Date.now() };
}

const reasons = [
  'First payment from this sender to this receiver; Receiver has been paid by 7 different accounts so far',
  'Receiver passed almost the same amount on within 72 hours; First payment from this sender to this receiver',
  'Sender made 41 more payments within 6 hours (fan-out continues); Sender has paid 30 different accounts so far',
  'Receiver received 6 transfers that investigators confirmed as laundering; Amount far above this sender’s usual payment',
];
const status = { updatedAt: Date.now(), bridge: 'preview', uploads: { state: 'ready' },
  k7: { state: 'getting ready', sent: 0, total: 213995, alerts: 0, watch: 0, speed: null, model: 'Acurion K7 (real-time laundering model, rt/core)', dataset: 'HI-Large', recent: [] } };
const statusListeners = new Set(), uploadListeners = new Set(), jobs = new Map();
const push = () => { status.updatedAt = Date.now(); for (const l of statusListeners) l(structuredClone(status)); };
let clock = Date.parse('2022-10-26T21:00:00Z'), nextAlertAt = 0, alertNumber = 0;
setTimeout(() => { status.k7.state = 'ready'; push(); }, 2500);
setInterval(() => {
  const k7 = status.k7;
  if (k7.state === 'running' && !k7.work) {   // the recording; an upload's live run (previewLive) counts for itself
    k7.speed = 110.8; k7.sent = Math.min(k7.total, k7.sent + 111); clock += 34000; k7.payment_time = new Date(clock).toISOString().replace('.000', '');
    k7.watch += Math.random() < .35 ? 1 : 0;
    if (Date.now() >= nextAlertAt) {
      alertNumber++; nextAlertAt = Date.now() + 9000 + Math.random() * 6000; k7.alerts++;
      k7.recent.unshift({ alertId: `al_preview${String(alertNumber).padStart(4, '0')}`, accountId: `${16938 + alertNumber * 37}:80634E${(alertNumber * 7919).toString(16).toUpperCase().padStart(3, '0')}`,
        riskScore: Math.round((.9 + Math.random() * .09) * 10000) / 10000, severity: 'high', timestamp: new Date(clock - 60000).toISOString().replace('.000', ''),
        reason: `K7's alert list: ${reasons[alertNumber % reasons.length]}` });
      k7.recent = k7.recent.slice(0, 20);
    }
    if (k7.sent >= k7.total) { k7.state = 'finished'; k7.speed = null; }
  }
  push();
}, 1000);

export function watchPreviewStatus(listener) { statusListeners.add(listener); listener(structuredClone(status)); return () => statusListeners.delete(listener); }
export async function previewCommand(action) {
  await new Promise(r => setTimeout(r, 700));
  if (action === 'start') { status.k7.state = 'running'; delete status.k7.work; nextAlertAt = Date.now() + 5000; } else { status.k7.state = 'paused'; status.k7.speed = null; }
  push();
  return { ok: true, message: action === 'start' ? 'K7 is running.' : 'K7 is paused.' };
}

const listJobs = () => [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt).map(j => structuredClone(j));
const pushJobs = () => { for (const l of uploadListeners) l(listJobs()); };
export function watchPreviewUploads(listener) { uploadListeners.add(listener); listener(listJobs()); return () => uploadListeners.delete(listener); }
export function watchPreviewUpload(id, listener) {
  const relay = list => { const job = list.find(j => j.id === id); if (job) listener(job); };
  uploadListeners.add(relay); relay(listJobs()); return () => uploadListeners.delete(relay);
}
const step = (job, ms, change) => new Promise(r => setTimeout(() => { if (job.status !== 'cancelled') { Object.assign(job, change); pushJobs(); } r(); }, ms));
export async function previewUpload(file, { checkWith = null, onProgress, signal }) {
  onProgress({ phase: 'packing', done: 0, total: 1 });
  const bytes = new Uint8Array(await file.arrayBuffer()), packed = await packFile(bytes);
  const id = `-Opreview${Date.now()}`;
  jobs.set(id, { id, fileName: file.name, bytes: packed.bytes, byName: 'Demo analyst', mine: true, createdAt: Date.now(), checkWith, status: 'uploading', progress: null, summary: null, error: null, finishedAt: null, columns: null, mapping: null });
  pushJobs();
  for (let i = 1; i <= packed.chunks.length; i++) {
    if (signal?.aborted) { jobs.get(id).status = 'cancelled'; pushJobs(); throw Object.assign(new Error('Upload cancelled.'), { code: 'upload/cancelled' }); }
    await new Promise(r => setTimeout(r, 120));
    onProgress({ phase: 'sending', done: i, total: packed.chunks.length });
  }
  const job = jobs.get(id);
  job.status = 'queued'; pushJobs();
  (async () => {
    await step(job, 1500, { status: 'received', progress: { note: 'Received by the Acurion host' } });
    await step(job, 1400, { status: 'columns', columns: previewReview(new TextDecoder().decode(bytes.subarray(0, 1 << 20))), progress: { note: 'Waiting for the uploader to confirm the columns' } });
  })();
  return id;
}
export async function previewConfirm(id, mapping) {
  const job = jobs.get(id);
  if (!job || job.status !== 'columns') return;
  await new Promise(r => setTimeout(r, 300));
  Object.assign(job, { status: 'queued', mapping: Object.keys(mapping || {}).length ? mapping : null }); pushJobs();
  (async () => {
    await step(job, 1500, { status: 'received', progress: { note: 'Received by the Acurion host' } });
    await step(job, 800, { status: 'analysing', progress: { note: 'K7 is reading the file' } });
    const alarms = await previewLive(job);
    await step(job, 500, { status: 'succeeded', finishedAt: Date.now(), progress: { note: 'Finished' }, summary: {
      transactions: 300000, checked: 206217, historyTransactions: 93783, highRisk: alarms, alertsWritten: alarms, networksWritten: 0,
      model: 'Acurion K7 (the laundering-smart model, net3)', start: '2025-01-01T00:00:00Z', end: '2025-02-02T19:38:10Z' } });
  })();
}

// The K7 Live page without a host: model B checking an uploaded file, step by step (k7.work), about ten times
// faster than the Acurion computer. Simulated accounts and payments, seeded, so every run looks the same.
async function previewLive(job) {
  let seed = 7;
  const random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const first = Date.parse('2025-01-01T00:00:00Z'), last = first + 32.8 * 864e5, judgedFrom = first + 10.9 * 864e5;
  const account = () => `${1000000 + Math.floor(random() * 4000000)}:A${String(Math.floor(random() * 30000)).padStart(6, '0')}`;
  const at = (from = judgedFrom) => Math.round(from + random() * (last - from));
  const pay = (from, to, amount, time) => ({ from, to, amount: Math.round(amount * 100) / 100, currency: 'USD', time });
  const chain = () => { let from = account(), amount = 200 + random() * 4000, time = at(first); return Array.from({ length: 5 }, () => {
    const hop = pay(from, account(), amount, time); from = hop.to; amount *= .7 + random() * .5; time += (2 + random() * 60) * 36e5; return hop; }); };
  const suspects = () => Array.from({ length: 24 }, () => pay(account(), account(), 50 + random() * 9000, at()));
  const work = { id: job.id, file: job.fileName, step: 'reading', text: 'reading the file: 300,000 payments', numbers: {}, steps: {}, seconds: 0, step_seconds: 0 };
  const k7 = status.k7, began = Date.now();
  let stepAt = began;
  Object.assign(k7, { state: 'running', total: 300000, sent: 0, alerts: 0, speed: null, recent: [], work, model: 'Acurion K7 (the laundering-smart model, net3)' });
  const tick = setInterval(() => { work.seconds = Math.round((Date.now() - began) / 1000); work.step_seconds = Math.round((Date.now() - stepAt) / 1000); }, 1000);
  const go = async (key, text, ms, share, facts = {}) => {
    if (key !== work.step) { work.steps[work.step] = Math.round((Date.now() - stepAt) / 1000); stepAt = Date.now(); }
    Object.assign(work, { step: key, text }); Object.assign(work.numbers, facts); k7.sent = Math.round(300000 * share);
    job.progress = { note: `K7 is ${text}` }; pushJobs(); push();
    await new Promise(r => setTimeout(r, ms));
  };
  await new Promise(r => setTimeout(r, 4000));
  Object.assign(work.numbers, { payments: 300000, accounts: 13508, days: 32.8, currencies: 8, history_days: 10.9, history_payments: 93783, judged: 206217,
    first, judged_from: judgedFrom, last, aimed: 3000 });
  work.paths = [chain(), chain(), chain()];
  await go('clues', 'connecting accounts: 13,508 accounts, 300,000 payments', 7000, .22);
  await go('normal', 'learning what is normal', 2500, .27);
  for (let schemes = 0; schemes <= 2864; schemes += 358) await go('planting', `planting known schemes: ${schemes.toLocaleString('en-GB')} so far`, 2200, .28 + .42 * schemes / 3000, { schemes });
  work.shapes = { chain: 227, circle: 222, 'fan-out': 269, 'fan-in': 270, 'scatter-gather': 263, 'gather-scatter': 263, 'stacked layers': 268, structuring: 149, 'pass-through': 211, 'out of profile': 285, 'ping-pong': 201, 'collect and forward': 236 };
  await go('teaching', 'teaching itself on the planted schemes', 5000, .7, { schemes: 2864, planted: 25127, to_teach: 20839 });
  Object.assign(work, { suspects: suspects(), look: 'first' });
  await go('second', 'taking a second look at its strongest suspicions', 4000, .78);
  Object.assign(work, { suspects: [...work.suspects.slice(0, 12), ...suspects().slice(0, 12)], look: 'second' });
  await go('second', 'taking a second look at its 206 strongest suspicions', 4000, .9, { suspicions: 206, pool: 4124 });
  await go('around', 'checking the payments around each suspicion', 3000, .98);
  const total = 2788, times = Array.from({ length: total }, () => at()).sort((a, b) => a - b);
  for (let sent = 0; sent < total;) {
    const next = Math.min(total, sent + 233);
    for (let k = sent; k < next; k++) k7.recent.unshift({ alertId: `al_live${k}`, accountId: account(), riskScore: Math.round((.95 + random() * .05) * 1e4) / 1e4, severity: 'high',
      timestamp: new Date(times[k]).toISOString().replace('.000', ''), reason: `K7's alert list (the model without answers): ${reasons[k % reasons.length].split('; ')[0]}` });
    k7.recent = k7.recent.slice(0, 20); k7.alerts = sent = next; k7.sent = 300000;
    const flagged = pay(account(), account(), 80 + random() * 4000, times[next - 1]);
    work.spotlight = { alarm: { ...flagged, reason: reasons[next % reasons.length], score: .99, rank: next === total ? 1 : 40 },
      before: [0, 1, 2].map(i => pay(account(), flagged.from, flagged.amount * (.3 + random() * .5), flagged.time - (i + 1) * 36e5)),
      after: [0, 1].map(i => pay(flagged.to, account(), flagged.amount * (.4 + random() * .4), flagged.time + (i + 1) * 54e5)) };
    await go('sending', `sending the alarms: ${next.toLocaleString('en-GB')} of ${total.toLocaleString('en-GB')}`, 1000, 1, { alarms: total, sent: next });
  }
  await go('done', `every payment checked: ${total.toLocaleString('en-GB')} alarms`, 0, 1, { sent: total });
  clearInterval(tick); Object.assign(k7, { state: 'finished', speed: null }); push();
  return total;
}
export function previewCancel(id) { const job = jobs.get(id); if (job && ['uploading', 'queued', 'columns'].includes(job.status)) { job.status = 'cancelled'; pushJobs(); } }

// The payments K7 stores with each preview alert: the flagged one, payments into its sender before it and
// payments out of its receiver after it, the way K7's Firebase copy writes them. Seeded by the alert's number,
// so the same alert always shows the same trail.
export function previewTrail(alertId) {
  const number = Number(String(alertId).match(/^al_preview(\d+)$/)?.[1]);
  if (!number) return null;
  let seed = number * 2654435761 % 4294967296;
  const random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const account = n => `${16938 + n * 37}:80634E${(n * 7919).toString(16).toUpperCase().padStart(3, '0')}`;
  const other = () => `${10000 + Math.floor(random() * 90000)}:${Math.floor(random() * 0xfffffff).toString(16).toUpperCase().padStart(7, '0')}0`;
  const sender = account(number), receiver = other(), at = Date.parse('2022-10-26T21:00:00Z') + number * 300000;
  const key = `k7-h${String(number * 41).padStart(7, '0')}`, base = Math.round(2000 + random() * 18000);
  const tx = (place, from, to, amount, minutes) => [`${key}-${place}`, { transactionId: `tx-preview-${number}-${place}`, fromAccount: from, toAccount: to, amountPaid: amount, paymentCurrency: 'US Dollar', timestamp: new Date(at + minutes * 60000).toISOString(), paymentFormat: 'ACH', sourceDataset: 'Acurion K7 live (HI-Large, simulated IBM AML data)' }];
  const payments = [tx(0, sender, receiver, base, 0)];
  const ins = 2 + Math.floor(random() * 4), outs = 1 + Math.floor(random() * 4);
  for (let i = 0; i < ins; i++) payments.push(tx(payments.length, other(), sender, Math.round(base * (.15 + random() * .5)), -60 * (i + 1)));
  for (let i = 0; i < outs; i++) payments.push(tx(payments.length, receiver, other(), Math.round(base * (.6 + random() * .35) / outs), 90 * (i + 1)));
  if (number % 3 === 0) payments.push(tx(payments.length, receiver, payments[1][1].fromAccount, Math.round(base * .4), 300));
  return { key, data: { alertId, accountId: sender, transactionId: `tx-preview-${number}-0`, riskScore: .9 + random() * .09, severity: 'high', status: 'open', timestamp: new Date(at).toISOString() }, transactions: payments };
}

// Two model alerts as K7 and an upload would write them, so the alert drawer can be checked without a host.
export function previewAlerts() {
  const now = Date.now();
  return [
    { key: 'k7-al_preview0001', data: { alertId: 'al_preview0001', accountId: '16975:80634E1EEF', riskScore: 0.962, severity: 'critical', status: 'open', transactionId: 'tx-preview-1', timestamp: new Date(now - 3600e3).toISOString(),
      modelVersion: 'Acurion K7 (real-time laundering model, rt/core)', sourceDataset: 'Acurion K7 live (HI-Large, simulated IBM AML data)', decision: 'flag', featureWindow: 'the 14 days before the transfer',
      reason: 'Receiver passed almost the same amount on within 72 hours; First payment from this sender to this receiver',
      shapExplanation: { method: 'K7 ensemble', topFeatures: [{ feature: 'Receiver passed almost the same amount on within 72 hours', impact: 1.42 }, { feature: 'First payment from this sender to this receiver', impact: 0.88 }, { feature: 'Amount far above the sender’s usual payments', impact: 0.61 }, { feature: 'Sender’s account is a long-standing customer', impact: -0.35 }] } } },
    { key: 'up-NkPreviewJob1-001', data: { alertId: 'UP-ewJob1-001', accountId: 'ACC-10293', riskScore: 0.874, severity: 'high', status: 'investigating', owner: 'A. Reddy', transactionId: 'P-1004', timestamp: new Date(now - 7200e3).toISOString(),
      modelVersion: 'acurion-risk-core', sourceDataset: 'Upload · bank_export.csv', uploadId: 'NkPreviewJob1', networkId: 'up-NkPreviewJob1-net-01', decision: 'flag',
      reasons: ['Money passed through within a day', 'Part of a fan-in network', 'Round amount just under a reporting limit'] } },
  ];
}
