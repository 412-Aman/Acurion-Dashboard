// K7 Live: the whole screen while K7 checks an uploaded file, every step as it happens with K7's own numbers:
// the file read, its accounts linked (real money moving on from account to account), what is normal, known
// schemes planted, K7 teaching itself, its strongest suspicions, and its alarms as they reach the Alerts page,
// until the file is checked. Everything comes from the host's status (lib/hostDesk.js: k7.work, which the
// Acurion computer sends about once a second). Each mark on the radar stands for real payments, a real account,
// planted schemes or a real alarm; none is invented. openK7Live() opens it over any page; Esc closes it.
import { createRoot, type Root } from 'react-dom/client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { watchHost, watchUpload } from '../lib/hostDesk.js';
import { formatCount } from '../lib/hostStatus.js';
import { shortAccount } from '../lib/moneyTrail.js';

const STEPS = [
  { key: 'reading', title: 'Reading your file', short: 'Read' },
  { key: 'clues', title: 'Linking accounts', short: 'Link' },
  { key: 'normal', title: 'Learning what is normal', short: 'Normal' },
  { key: 'planting', title: 'Planting known schemes', short: 'Plant' },
  { key: 'teaching', title: 'Teaching itself', short: 'Learn' },
  { key: 'second', title: 'Taking a second look', short: 'Look again' },
  { key: 'around', title: 'Checking around each suspicion', short: 'Check' },
  { key: 'sending', title: 'Raising alarms', short: 'Alarms' },
];
const stepIndex = (step: string) => (step === 'done' ? STEPS.length : STEPS.findIndex(s => s.key === step));
const known = (value: any): value is number => typeof value === 'number' && Number.isFinite(value);

// ---------------------------------------------------------------------------------------------------------
// Opening and closing
// ---------------------------------------------------------------------------------------------------------

let open: { root: Root; node: HTMLElement } | null = null;

// jobId: the upload to follow (any upload K7 is checking when null). fullscreen: ask the browser for the whole
// screen too, which it allows only straight after a click.
export function openK7Live(jobId: string | null = null, fullscreen = false) {
  if (!open) {
    const node = document.createElement('div');
    node.className = 'k7l-root';
    document.body.appendChild(node);
    open = { root: createRoot(node), node };
  }
  open.root.render(<K7Live key={jobId || 'any'} jobId={jobId} fullscreen={fullscreen} onClose={closeK7Live} />);
}

export function closeK7Live() {
  if (!open) return;
  const { root, node } = open;
  open = null;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  root.unmount();
  node.remove();
}

// ---------------------------------------------------------------------------------------------------------
// Words and numbers
// ---------------------------------------------------------------------------------------------------------

function money(amount: number | null, currency: string | null): string {
  if (amount == null) return 'amount not given';
  const digits = amount >= 1000 ? 0 : 2;
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency: currency || 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
  } catch {
    return `${amount.toLocaleString('en-GB', { maximumFractionDigits: digits })} ${currency || ''}`.trim();
  }
}
const when = (ms: number | null) => (ms == null ? '' : new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }));
const day = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
function later(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 90) return `${minutes} min later`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h later` : `${Math.round(hours / 24)} days later`;
}
const days = (value: any) => (known(value) ? `${value.toLocaleString('en-GB', { maximumFractionDigits: 1 })} day${value === 1 ? '' : 's'}` : 'days');
const clock = (seconds: number) => { const s = Math.max(0, Math.round(seconds)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const duration = (seconds: number) => { const s = Math.max(0, Math.round(seconds)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function explain(step: string, work: any): string {
  const n = work?.numbers || {};
  switch (step) {
    case 'reading': return 'K7 reads every payment: who paid whom, how much, when and in which currency. Every amount is turned into US dollars.';
    case 'clues': return 'K7 links each account to the accounts it paid and was paid by, so that it can follow money from one account to the next.';
    case 'normal': return `The first ${days(n.history_days)} of your file are K7’s history. From them it learns how much, how often and to whom each account usually pays.`;
    case 'planting': return 'To learn what laundering looks like in your bank’s own data, K7 plants copies of known laundering schemes among your accounts, in a practice copy. Your file itself is not changed.';
    case 'teaching': return 'K7 teaches itself to tell the planted schemes apart from your normal payments. It needs no answers from investigators.';
    case 'second': return 'K7 has scored every payment. It studies its strongest suspicions again, together with the accounts around them.';
    case 'around': return 'For each suspicion, K7 checks the same accounts’ payments in the week before and after it.';
    case 'sending': return 'K7’s alarms are reaching the Alerts page in the order the payments happened. Each red dot on the radar is one alarm.';
    case 'done': return `K7 checked every payment after its ${days(n.history_days)} of history. Its alarms are on the Alerts page for your investigators.`;
    case 'failed': return work?.text || 'K7 could not check this file.';
    default: return '';
  }
}

type Figure = { value: number; label: string; of?: number; ofText?: string };
function figure(step: string, work: any, k7: any): Figure | null {
  const n = work?.numbers || {};
  switch (step) {
    case 'reading': return known(n.payments) ? { value: n.payments, label: 'payments read' } : known(k7?.total) && k7.total > 0 ? { value: k7.total, label: 'payments to read' } : null;
    case 'clues': return known(n.accounts) ? { value: n.accounts, label: 'accounts linked by their payments' } : null;
    case 'normal': return known(n.history_payments) ? { value: n.history_payments, label: `payments in the first ${days(n.history_days)}: K7’s history` } : null;
    case 'planting': {
      const value = known(n.schemes) ? n.schemes : 0, aimed = known(n.aimed) && value < n.aimed ? n.aimed : undefined;
      return { value, label: 'known schemes planted', of: aimed, ofText: aimed ? `about ${formatCount(aimed)}` : undefined };
    }
    case 'teaching': return known(n.to_teach) ? { value: n.to_teach, label: 'planted payments to learn from' } : null;
    case 'second': return known(n.suspicions) ? { value: n.suspicions, label: `strongest suspicions${known(n.pool) ? `, from ${formatCount(n.pool)} looked at again` : ''}` }
      : known(n.judged) ? { value: n.judged, label: 'payments scored' } : null;
    case 'around': return known(n.suspicions) ? { value: n.suspicions, label: 'suspicions checked with the payments around them' } : null;
    case 'sending': return { value: known(n.sent) ? n.sent : 0, label: 'alarms sent to the Alerts page', of: known(n.alarms) ? n.alarms : undefined };
    case 'done': return known(n.alarms) ? { value: n.alarms, label: `alarms from ${formatCount(n.judged ?? n.payments)} payments checked` } : null;
    default: return null;
  }
}

// ---------------------------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------------------------

const EXPAND = 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', SHRINK = 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5', CROSS = 'M6 6l12 12M18 6L6 18', TICK = 'M5 12.5l4.2 4.2L19 7';
function Glyph({ d, size = 18 }: { d: string; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

function K7Live({ jobId, fullscreen, onClose }: { jobId: string | null; fullscreen: boolean; onClose: () => void }) {
  const [status, setStatus] = useState<any>(null);
  const [job, setJob] = useState<any>(null);
  const [full, setFull] = useState(false);
  const [featured, setFeatured] = useState(0);
  const shell = useRef<HTMLDivElement>(null), closer = useRef<HTMLButtonElement>(null);
  useEffect(() => { const stop = watchHost((next: any) => setStatus(next)); return () => { stop(); }; }, []);
  useEffect(() => (jobId ? watchUpload(jobId, (next: any) => setJob(next)) : undefined), [jobId]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.fullscreenElement) onClose(); };
    const change = () => setFull(!!shell.current && document.fullscreenElement === shell.current);
    document.addEventListener('keydown', key);
    document.addEventListener('fullscreenchange', change);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closer.current?.focus({ preventScroll: true });
    if (fullscreen) shell.current?.requestFullscreen().catch(() => {});
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('fullscreenchange', change); document.body.style.overflow = overflow; };
  }, [fullscreen, onClose]);
  // The money path in the spotlight changes every few seconds.
  useEffect(() => { const timer = window.setInterval(() => setFeatured(n => n + 1), 7000); return () => window.clearInterval(timer); }, []);

  const k7 = status?.connection === 'online' ? status.k7 : null;
  const work = k7?.work && (!jobId || k7.work.id === jobId) ? k7.work : null;
  const failed = work?.step === 'failed' || (!work && ['failed', 'cancelled'].includes(job?.status));
  const step: string = failed ? 'failed' : work?.step || 'waiting';
  const n = work?.numbers || {};
  const file = work?.file || job?.fileName || 'Your file';
  const toggleFull = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else shell.current?.requestFullscreen().catch(() => {}); };
  return <div ref={shell} className="k7l" role="dialog" aria-modal="true" aria-label="K7 Live" data-step={step}>
    <header className="k7l-top">
      <div className="k7l-brand"><i className="k7l-dot" data-on={(!!work && step !== 'done' && step !== 'failed') || undefined} aria-hidden="true" />K7 Live</div>
      <div className="k7l-file"><strong title={file}>{file}</strong><span>{known(n.payments) ? `${formatCount(n.payments)} payments${known(n.days) ? ` over ${days(n.days)}` : ''}` : 'Checked for laundering by Acurion K7'}</span></div>
      <div className="k7l-actions">
        {work ? <span className="k7l-clock" title="Time so far">{clock(work.seconds)}</span> : null}
        <button type="button" className="k7l-icon" onClick={toggleFull} aria-label={full ? 'Leave full screen' : 'Full screen'}><Glyph d={full ? SHRINK : EXPAND} /></button>
        <button ref={closer} type="button" className="k7l-icon" onClick={onClose} aria-label="Close K7 Live"><Glyph d={CROSS} /></button>
      </div>
    </header>
    <Rail step={step} work={work} />
    <main className="k7l-main">
      <section className="k7l-stage" aria-label="K7’s radar">
        <div className="k7l-radar-box"><Radar work={work} k7={k7} step={step} featured={featured} /></div>
        <Legend step={step} work={work} />
      </section>
      <aside className="k7l-side">
        <Now step={step} work={work} k7={k7} job={job} jobId={jobId} />
        <Context step={step} work={work} k7={k7} featured={featured} />
      </aside>
    </main>
    <Numbers work={work} step={step} />
  </div>;
}

function Rail({ step, work }: { step: string; work: any }) {
  const at = stepIndex(step);
  return <ol className="k7l-rail" aria-label="K7’s steps">{STEPS.map((s, i) => {
    const seconds = work?.steps?.[s.key];
    const state = step === 'failed' ? (known(seconds) ? 'done' : 'next') : i < at ? 'done' : i === at ? 'now' : 'next';
    return <li key={s.key} data-state={state} aria-current={state === 'now' ? 'step' : undefined}>
      <span className="k7l-node">{state === 'done' ? <Glyph d={TICK} size={13} /> : i + 1}</span>
      <span className="k7l-rail-text"><b>{s.short}</b><small>{state === 'done' && known(seconds) ? duration(seconds) : state === 'now' ? clock(work?.stepSeconds ?? 0) : ' '}</small></span>
    </li>;
  })}</ol>;
}

// A number that counts up to its new value.
function CountUp({ value, decimals = 0 }: { value: number; decimals?: number }) {
  const ref = useRef<HTMLSpanElement>(null), shown = useRef(0);
  const format = (v: number) => v.toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  useEffect(() => {
    const from = shown.current, began = performance.now();
    let frame = 0;
    const tick = () => {                              // one clock for start and now: performance.now()
      const t = Math.min(1, Math.max(0, (performance.now() - began) / 900));
      shown.current = from + (value - from) * (1 - Math.pow(1 - t, 3));
      if (ref.current) ref.current.textContent = format(shown.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span ref={ref}>{format(shown.current)}</span>;
}

function Now({ step, work, k7, job, jobId }: { step: string; work: any; k7: any; job: any; jobId: string | null }) {
  const at = stepIndex(step), n = work?.numbers || {};
  const title = step === 'waiting' ? 'Getting your file to K7' : step === 'done' ? 'Your file is checked' : step === 'failed' ? 'This file was not checked' : STEPS[at].title;
  const kicker = step === 'waiting' ? 'Starting' : step === 'done' ? `Finished in ${duration(work?.seconds ?? 0)}` : step === 'failed' ? 'Stopped' : `Step ${at + 1} of ${STEPS.length}`;
  const words = step === 'waiting' ? (job?.progress?.note || (k7 ? 'K7 is ready for your file.' : 'Connecting to the Acurion computer…')) : explain(step, work);
  const fig = figure(step, work, k7);
  return <section className="k7l-now" key={step}>
    <span className="k7l-kicker">{kicker}</span>
    <h2>{title}</h2>
    <p className="k7l-explain">{words}</p>
    {fig ? <div className="k7l-figure"><strong><CountUp value={fig.value} /></strong><span>{fig.of ? `of ${fig.ofText || formatCount(fig.of)} ` : ''}{fig.label}</span></div> : null}
    {fig?.of ? <div className="k7l-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, (100 * fig.value) / fig.of)}%` }} /></div> : null}
    {work?.text && step !== 'done' && step !== 'failed' ? <p className="k7l-words"><span>K7 says</span>{work.text}</p> : null}
    {step === 'done' ? <div className="k7l-buttons">
      <a className="k7l-button is-primary" href={jobId ? `alerts.html?source=${encodeURIComponent(jobId)}` : 'alerts.html'}>See the {known(n.alarms) ? `${formatCount(n.alarms)} ` : ''}alerts</a>
      <button type="button" className="k7l-button" onClick={closeK7Live}>Close</button>
    </div> : null}
  </section>;
}

function Card({ kicker, aside, children }: { kicker: string; aside?: ReactNode; children: ReactNode }) {
  return <section className="k7l-card"><header><span className="k7l-kicker">{kicker}</span>{aside}</header>{children}</section>;
}

function Context({ step, work, k7, featured }: { step: string; work: any; k7: any; featured: number }) {
  if (!work) return null;
  if (step === 'reading') return <Facts work={work} />;
  if (step === 'clues' || step === 'normal') return <FollowMoney paths={work.paths} featured={featured} />;
  if (step === 'planting' || step === 'teaching') return <Schemes work={work} />;
  if (step === 'second' || step === 'around') return work.suspects.length ? <Suspects work={work} /> : <FollowMoney paths={work.paths} featured={featured} />;
  if (step === 'sending' || step === 'done') return work.spotlight
    ? <Spotlight key={`${work.spotlight.alarm.from}|${work.spotlight.alarm.time}`} spot={work.spotlight} />
    : <Newest recent={k7?.recent || []} />;
  return null;
}

function Facts({ work }: { work: any }) {
  const n = work.numbers || {};
  const rows: [string, string][] = [];
  if (known(n.payments)) rows.push(['Payments', formatCount(n.payments)]);
  if (known(n.days)) rows.push(['Time covered', days(n.days)]);
  if (known(n.currencies)) rows.push(['Currencies', `${formatCount(n.currencies)}, all turned into US dollars`]);
  if (known(n.history_days)) rows.push(['K7’s history', `the first ${days(n.history_days)}`]);
  return <Card kicker="Your file">{rows.length ? <dl className="k7l-facts">{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    : <p className="k7l-muted">Reading the columns you confirmed…</p>}</Card>;
}

// ---------------------------------------------------------------------------------------------------------
// Follow the money: a real path of money through the file, account to account, left to right
// ---------------------------------------------------------------------------------------------------------

function FollowMoney({ paths, featured }: { paths: any[]; featured: number }) {
  if (!paths?.length) return <Card kicker="Follow the money"><p className="k7l-muted">Looking for money that moves on from account to account…</p></Card>;
  const at = featured % paths.length, path = paths[at];
  return <Card kicker="Follow the money" aside={paths.length > 1 ? <span className="k7l-pager" aria-label={`Path ${at + 1} of ${paths.length}`}>{paths.map((_: any, i: number) => <i key={i} data-on={i === at || undefined} />)}</span> : null}>
    <MoneyChain key={`${at}|${path[0].time}`} path={path} />
    <p className="k7l-caption">Real payments from your file. Each account passed a similar amount on within three days: the coin shows where the money went.</p>
  </Card>;
}

function MoneyChain({ path }: { path: any[] }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const accounts: string[] = [path[0].from, ...path.map((hop: any) => hop.to)];
  // Three rows: the accounts' names, the accounts with the money's arrows (the amount on each), when it moved.
  const W = 560, H = 118, left = 34, right = W - 34, y = 66;
  const x = (i: number) => (accounts.length === 1 ? W / 2 : left + ((right - left) * i) / (accounts.length - 1));
  const segment = (i: number, gap = 15) => `M${x(i) + gap} ${y}L${x(i + 1) - gap} ${y}`;
  const through = `M${x(0)} ${y}L${x(accounts.length - 1)} ${y}`;
  return <svg className="k7l-chain" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${path.length} payments: ${accounts.map(a => shortAccount(a, 10)).join(', then ')}`}>
    <defs><marker id={`${id}-arrow`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1L10 5L0 9z" className="k7l-arrowhead" /></marker></defs>
    {path.map((hop: any, i: number) => {
      const mx = (x(i) + x(i + 1)) / 2;
      return <g key={`hop${i}`}>
        <path d={segment(i)} className="k7l-flow" markerEnd={`url(#${id}-arrow)`} style={{ animationDelay: `${0.2 + i * 0.35}s` }} />
        <text x={mx} y={y - 10} textAnchor="middle" className="k7l-amount">{money(hop.amount, hop.currency)}</text>
        <text x={mx} y={y + 24} textAnchor="middle" className="k7l-when">{i === 0 ? when(hop.time) : known(hop.time) && known(path[i - 1].time) ? later(hop.time - path[i - 1].time) : ''}</text>
      </g>;
    })}
    {accounts.map((account, i) => <g key={`acc${i}`} className="k7l-account" style={{ animationDelay: `${i * 0.35}s` }}>
      <circle cx={x(i)} cy={y} r={11} />
      <text x={x(i)} y={y - 30} textAnchor="middle" className="k7l-account-name pii">{shortAccount(account, 10)}</text>
    </g>)}
    <circle r={5} className="k7l-coin" opacity="0">
      <animate attributeName="opacity" from="0" to="1" dur="0.3s" begin={`${0.4 + path.length * 0.35}s`} fill="freeze" />
      <animateMotion dur={`${path.length * 1.4}s`} begin={`${0.4 + path.length * 0.35}s`} repeatCount="indefinite" path={through} calcMode="linear" />
    </circle>
  </svg>;
}

// One alarm with its money trail: who paid its sender before it, the flagged payment, who its receiver paid after.
function Spotlight({ spot }: { spot: any }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const alarm = spot.alarm, before: any[] = spot.before.slice(0, 3), after: any[] = spot.after.slice(0, 3);
  const W = 560, H = 214, lx = 54, sx = 208, rx = 352, ox = 506, cy = 112;
  const column = (count: number) => Array.from({ length: count }, (_, i) => cy + (i - (count - 1) / 2) * 60);
  const ins = column(before.length), outs = column(after.length);
  const curve = (x1: number, y1: number, x2: number, y2: number) => { const mx = (x1 + x2) / 2; return `M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`; };
  const edges = [
    ...before.map((p, i) => ({ key: `in${i}`, d: curve(lx + 11, ins[i], sx - 15, cy), kind: 'in', p, mx: (lx + sx) / 2, my: (ins[i] + cy) / 2, delay: i * 0.3 })),
    { key: 'flagged', d: curve(sx + 15, cy, rx - 15, cy), kind: 'flagged', p: alarm, mx: (sx + rx) / 2, my: cy, delay: before.length * 0.3 + 0.2 },
    ...after.map((p, i) => ({ key: `out${i}`, d: curve(rx + 15, cy, ox - 11, outs[i]), kind: 'out', p, mx: (rx + ox) / 2, my: (outs[i] + cy) / 2, delay: before.length * 0.3 + 0.7 + i * 0.3 })),
  ];
  // K7's reasons, without how rare each one is in the file (the alert itself keeps that).
  const reasons = String(alarm.reason || '').split(/;\s*/).map(reason => reason.replace(/\s*\(about 1 in [\d,]+ payments of this file\)\s*/g, '').trim()).filter(Boolean).slice(0, 3);
  const name = (account: string, x: number, y: number, flagged = false) => <text x={x} y={y + 27} textAnchor="middle" className={`k7l-account-name pii${flagged ? ' is-flagged' : ''}`}>{shortAccount(account, 11)}</text>;
  return <Card kicker={alarm.rank === 1 ? 'K7’s strongest alarm, with its money trail' : 'An alarm, with its money trail'}>
    <svg className="k7l-trail" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Flagged payment of ${money(alarm.amount, alarm.currency)}: ${before.length} payments into the sender before it, ${after.length} out of the receiver after it`}>
      <defs>
        <marker id={`${id}-in`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 1L10 5L0 9z" className="k7l-arrowhead" /></marker>
        <marker id={`${id}-red`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 1L10 5L0 9z" className="k7l-arrowhead is-flagged" /></marker>
      </defs>
      <text x={lx} y={16} textAnchor="middle" className="k7l-col">Paid in before</text>
      <text x={(sx + rx) / 2} y={16} textAnchor="middle" className="k7l-col is-flagged">Flagged payment</text>
      <text x={ox} y={16} textAnchor="middle" className="k7l-col">Paid on after</text>
      {edges.map(e => <path key={e.key} d={e.d} className={`k7l-edge is-${e.kind}`} markerEnd={`url(#${id}-${e.kind === 'flagged' ? 'red' : 'in'})`} />)}
      {edges.map(e => e.kind === 'flagged'
        ? <g key={`${e.key}-label`}><text x={e.mx} y={cy - 28} textAnchor="middle" className="k7l-flag-amount">{money(alarm.amount, alarm.currency)}</text><text x={e.mx} y={cy - 12} textAnchor="middle" className="k7l-when">{when(alarm.time)}</text></g>
        : <text key={`${e.key}-label`} x={e.mx} y={e.my - 7} textAnchor="middle" className="k7l-amount is-small">{money(e.p.amount, e.p.currency)}</text>)}
      {edges.map(e => <circle key={`${e.key}-coin`} r={e.kind === 'flagged' ? 4.5 : 3.5} className={`k7l-coin${e.kind === 'flagged' ? ' is-flagged' : ''}`} opacity="0">
        <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.1;0.85;1" dur="1.2s" begin={`${e.delay}s`} repeatCount="indefinite" />
        <animateMotion dur="1.2s" begin={`${e.delay}s`} repeatCount="indefinite" path={e.d} calcMode="linear" />
      </circle>)}
      {before.map((p, i) => <g key={`in-node${i}`} className="k7l-account" style={{ animationDelay: `${i * 0.12}s` }}><circle cx={lx} cy={ins[i]} r={10} />{name(p.from, lx, ins[i])}</g>)}
      {before.length ? null : <text x={lx} y={cy + 4} textAnchor="middle" className="k7l-when">nothing before</text>}
      <g className="k7l-account is-flagged"><circle cx={sx} cy={cy} r={14} />{name(alarm.from, sx, cy, true)}</g>
      <g className="k7l-account" style={{ animationDelay: '0.15s' }}><circle cx={rx} cy={cy} r={14} />{name(alarm.to, rx, cy)}</g>
      {after.map((p, i) => <g key={`out-node${i}`} className="k7l-account" style={{ animationDelay: `${0.3 + i * 0.12}s` }}><circle cx={ox} cy={outs[i]} r={10} />{name(p.to, ox, outs[i])}</g>)}
      {after.length ? null : <text x={ox} y={cy + 4} textAnchor="middle" className="k7l-when">nothing after</text>}
    </svg>
    <p className="k7l-why"><b>Why K7 raised it:</b> {reasons.length ? reasons.join(' · ') : 'several signals together'}</p>
  </Card>;
}

function Suspects({ work }: { work: any }) {
  return <Card kicker={work.look === 'second' ? 'Strongest suspicions after the second look' : 'Strongest suspicions so far'}>
    <ol className="k7l-suspects">{work.suspects.slice(0, 6).map((p: any, i: number) => <li key={`${p.from}|${p.to}|${p.time}`} style={{ animationDelay: `${i * 0.06}s` }}>
      <b>{i + 1}</b>
      <span className="k7l-pair"><span className="pii">{shortAccount(p.from, 10)}</span> → <span className="pii">{shortAccount(p.to, 10)}</span></span>
      <em>{money(p.amount, p.currency)}</em>
      <small>{when(p.time)}</small>
    </li>)}</ol>
    <p className="k7l-caption">Real payments from your file that K7 finds most unusual so far. On the radar, the nearer the centre, the stronger the suspicion.</p>
  </Card>;
}

const SCHEME_WORDS: Record<string, string> = {
  chain: 'passed along a line of accounts', circle: 'comes back to where it started', 'fan-out': 'one account pays many', 'fan-in': 'many accounts pay one',
  'scatter-gather': 'split up, then gathered again', 'gather-scatter': 'gathered, then split up', 'stacked layers': 'layer upon layer of accounts',
  structuring: 'kept just under a limit', 'pass-through': 'in and straight out again', 'out of profile': 'unlike the account’s usual payments',
  'ping-pong': 'sent back and forth', 'collect and forward': 'collected, then forwarded', series: 'a run of similar payments',
};
const SCHEME_ICON: Record<string, string> = {
  chain: 'M4 14h8M16 14h8M28 14h8', circle: 'M20 5L33 22H7Z', 'fan-in': 'M5 5L20 14M5 14H20M5 23L20 14', 'fan-out': 'M20 14L35 5M20 14H35M20 14L35 23',
  'pass-through': 'M4 14H36', 'ping-pong': 'M6 10H34M34 18H6',
};
function SchemeIcon({ kind }: { kind: string }) {
  return <svg viewBox="0 0 40 28" aria-hidden="true"><path d={SCHEME_ICON[kind] || 'M4 14H36'} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    {kind === 'chain' ? [4, 14, 26, 36].map(x => <circle key={x} cx={x} cy={14} r={2.6} fill="currentColor" />) : null}
    {kind === 'circle' ? [[20, 5], [33, 22], [7, 22]].map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} r={2.6} fill="currentColor" />) : null}
    {kind === 'fan-in' ? [[5, 5], [5, 14], [5, 23]].map(([cx, cy]) => <circle key={cy} cx={cx} cy={cy} r={2.4} fill="currentColor" />).concat(<circle key="hub" cx={21} cy={14} r={3.4} fill="currentColor" />) : null}
    {kind === 'fan-out' ? [[35, 5], [35, 14], [35, 23]].map(([cx, cy]) => <circle key={cy} cx={cx} cy={cy} r={2.4} fill="currentColor" />).concat(<circle key="hub" cx={19} cy={14} r={3.4} fill="currentColor" />) : null}
    {kind === 'pass-through' ? <circle cx={20} cy={14} r={3.4} fill="currentColor" /> : null}
    {kind === 'ping-pong' ? [[6, 14], [34, 14]].map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} r={3} fill="currentColor" />) : null}
  </svg>;
}

function Schemes({ work }: { work: any }) {
  const entries = Object.entries(work.shapes || {}).map(([name, count]) => [name, Number(count)] as [string, number]).filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]);
  const top = entries.slice(0, 7), most = Math.max(1, ...top.map(([, count]) => count));
  return <Card kicker={entries.length ? 'The schemes K7 planted, by kind' : 'Some of the schemes K7 plants'}>
    {entries.length ? <ul className="k7l-schemes">{top.map(([name, count], i) => <li key={name}>
      <span className="k7l-scheme-name"><b>{capital(name)}</b><small>{SCHEME_WORDS[name] || ''}</small></span>
      <span className="k7l-scheme-bar"><i style={{ width: `${(100 * count) / most}%`, animationDelay: `${i * 0.08}s` }} /></span>
      <em>{formatCount(count)}</em>
    </li>)}</ul>
      : <ul className="k7l-kinds">{['chain', 'circle', 'fan-in', 'fan-out', 'pass-through', 'ping-pong'].map(name => <li key={name}><SchemeIcon kind={name} /><span><b>{capital(name)}</b><small>{SCHEME_WORDS[name]}</small></span></li>)}</ul>}
    {entries.length > top.length ? <p className="k7l-caption">and {entries.length - top.length} more kinds.</p> : null}
  </Card>;
}

function Newest({ recent }: { recent: any[] }) {
  if (!recent.length) return null;
  return <Card kicker="Newest alarms"><ul className="k7l-newest">{recent.slice(0, 4).map((alarm: any) => <li key={alarm.alertId}>
    <span className="pii">{shortAccount(alarm.accountId, 11)}</span>
    <small>{alarm.timestamp ? when(Date.parse(alarm.timestamp)) : ''}</small>
    <em>{alarm.reason || 'several signals together'}</em>
  </li>)}</ul></Card>;
}

const TILES: [string, string, number][] = [['payments', 'Payments', 0], ['accounts', 'Accounts', 0], ['days', 'Days', 1], ['currencies', 'Currencies', 0],
  ['schemes', 'Schemes planted', 0], ['suspicions', 'Top suspicions', 0], ['alarms', 'Alarms', 0]];
function Numbers({ work, step }: { work: any; step: string }) {
  const n = work?.numbers || {};
  const value = (key: string) => (key === 'alarms' ? (step === 'sending' ? n.sent : step === 'done' ? n.alarms : undefined) : n[key]);
  return <dl className="k7l-numbers">{TILES.map(([key, label, decimals]) => {
    const v = value(key);
    return <div key={key} data-kind={key} data-known={known(v) || undefined}><dt>{label}</dt><dd>{known(v) ? <CountUp value={v} decimals={decimals} /> : '–'}</dd></div>;
  })}</dl>;
}

function Legend({ step, work }: { step: string; work: any }) {
  const at = stepIndex(step), n = work?.numbers || {}, all = step === 'done';
  const items: [string, string][] = [['pay', 'payments']];
  if (at >= 1 || all) items.push(['path', 'money moving on']);
  if (at >= 2 || all) items.push(['history', 'history']);
  if (at >= 3 || all) items.push(['scheme', 'planted schemes']);
  if (at >= 5 || all) items.push(['suspect', 'suspicions']);
  if (at >= 7 || all) items.push(['alarm', 'alarms']);
  return <div className="k7l-legend">
    <p>Clockwise from the top: your file’s time{known(n.first) && known(n.last) ? `, ${day(n.first)} to ${day(n.last)}` : ''}.</p>
    <ul>{items.map(([kind, label]) => <li key={kind}><i data-kind={kind} />{label}</li>)}</ul>
  </div>;
}

// ---------------------------------------------------------------------------------------------------------
// The radar: the file's time around the dial, clockwise from the top. Dust: batches of the file's payments.
// Lines: the real money paths. Diamonds: planted schemes (one for every 20). Amber: K7's strongest suspicions,
// nearer the centre when stronger. Red: K7's alarms at the time of their payment, nearer the centre when stronger.
// ---------------------------------------------------------------------------------------------------------

const TAU = Math.PI * 2, SWEEP_MS = 4200, DUST = 480, PER_MARK = 20;
type Dot = { a: number; r: number };
type Mark = { a: number; r: number; kind: number; turn: number; born: number };
type Blip = { key: string; a: number; r: number; to: number; born: number; gone: number; kind: 'suspect' | 'alarm'; label: string; ring: boolean };

function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
function hashText(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
// The file's time as an angle on the dial: clockwise from the top, from its first payment to its last.
function angleOf(n: any, ms: any): number | null {
  if (!known(ms) || !known(n?.first) || !known(n?.last) || n.last <= n.first) return null;
  return -Math.PI / 2 + TAU * Math.min(1, Math.max(0, (ms - n.first) / (n.last - n.first)));
}
const within = (a: number, from: number, to: number) => (((a - from) % TAU) + TAU) % TAU <= (((to - from) % TAU) + TAU) % TAU;

function Radar({ work, k7, step, featured }: { work: any; k7: any; step: string; featured: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ work, k7, step, featured });
  live.current = { work, k7, step, featured };
  const scene = useRef({ file: '', dots: [] as Dot[], marks: [] as Mark[], blips: new Map<string, Blip>(), seen: new Set<string>(),
    alerts: 0, newest: 0, look: '', step: '', stepAt: 0 });

  // Planted schemes and suspicions join the dial as K7 reports them.
  useEffect(() => {
    const s = scene.current, now = performance.now(), n = work?.numbers || {};
    if (!work) return;
    if (work.file !== s.file) {                       // another file: a clean dial
      const random = seeded(hashText(work.file || 'file'));
      Object.assign(s, { file: work.file, marks: [], seen: new Set<string>(), alerts: 0, newest: 0, look: '' });
      s.blips.clear();
      s.dots = Array.from({ length: DUST }, () => ({ a: random() * TAU, r: 0.08 + 0.88 * Math.sqrt(random()) }));
    }
    const want = Math.min(160, Math.round((known(n.schemes) ? n.schemes : 0) / PER_MARK)), from = angleOf(n, n.judged_from);
    if (want > s.marks.length && from != null) {
      const random = seeded(hashText(work.file) + s.marks.length), span = TAU - (from + Math.PI / 2);
      for (let i = 0; s.marks.length < want; i++)
        s.marks.push({ a: from + random() * span, r: 0.14 + 0.8 * Math.sqrt(random()), kind: s.marks.length % 4, turn: random() * TAU, born: now + i * 70 });
    }
    if (work.suspects?.length && work.look && work.look !== s.look) {
      s.look = work.look;
      const keep = new Set<string>(), last = Math.max(1, work.suspects.length - 1);
      work.suspects.forEach((p: any, rank: number) => {
        const key = `s|${p.from}|${p.to}|${p.time}`, a = angleOf(n, p.time), to = 0.2 + 0.72 * (rank / last), label = rank < 3 ? String(rank + 1) : '';
        if (a == null) return;
        keep.add(key);
        const old = s.blips.get(key);
        if (old) Object.assign(old, { to, gone: 0, label });
        else s.blips.set(key, { key, a, r: to, to, born: now + rank * 60, gone: 0, kind: 'suspect', label, ring: true });
      });
      for (const blip of s.blips.values()) if (blip.kind === 'suspect' && !keep.has(blip.key) && !blip.gone) blip.gone = now;
    }
  }, [work]);

  // Alarms: each one in the host's newest-alarms list at the time of its payment. The alarms sent between two
  // updates that the list does not show are placed between the times of the alarms around them, as they are
  // sent in the order of their payments.
  useEffect(() => {
    const s = scene.current, n = work?.numbers || {};
    if (!k7 || !work || (step !== 'sending' && step !== 'done')) return;
    const now = performance.now(), fresh = (k7.recent || []).filter((alarm: any) => !s.seen.has(alarm.alertId));
    const times: number[] = fresh.map((alarm: any) => Date.parse(alarm.timestamp)).filter((t: number) => Number.isFinite(t));
    const start = s.newest || n.judged_from, end = times.length ? Math.min(...times) : n.last;
    const unseen = Math.max(0, k7.alerts - s.alerts - fresh.length), random = seeded(k7.alerts * 7919 + 1);
    let placed = 0;
    for (; placed < Math.min(unseen, 900) && s.blips.size < 2600; placed++) {
      const a = angleOf(n, known(start) && known(end) ? start + (end - start) * random() : null), r = 0.2 + 0.74 * random();
      if (a == null) break;
      s.blips.set(`x|${s.alerts}|${placed}`, { key: `x|${s.alerts}|${placed}`, a, r, to: r, born: now + random() * 900, gone: 0, kind: 'alarm', label: '', ring: false });
    }
    for (const alarm of fresh) {
      s.seen.add(alarm.alertId);
      const a = angleOf(n, Date.parse(alarm.timestamp)), score = known(alarm.riskScore) ? alarm.riskScore : 0.95;
      const r = 0.16 + 0.78 * Math.min(1, Math.max(0, (1 - score) / 0.05));
      if (a != null) s.blips.set(alarm.alertId, { key: alarm.alertId, a, r, to: r, born: now + random() * 600, gone: 0, kind: 'alarm', label: '', ring: true });
    }
    if (times.length) s.newest = Math.max(s.newest, ...times);
    s.alerts = Math.min(k7.alerts, s.alerts + fresh.length + placed);
  }, [k7, work, step]);

  useEffect(() => {
    const node = canvas.current!, ctx = node.getContext('2d')!, s = scene.current;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0, w = 0, h = 0;
    const resize = () => {
      const box = node.getBoundingClientRect(), ratio = Math.min(2, window.devicePixelRatio || 1);
      w = box.width; h = box.height;
      node.width = Math.round(w * ratio); node.height = Math.round(h * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    resize();

    const draw = () => {
      frame = requestAnimationFrame(draw);
      if (!w || !h) resize();                         // not laid out yet when it mounted: measure until it is
      if (!w || !h) return;
      const now = performance.now();                  // the clock the marks were born on, not the frame's
      const { work, k7, step, featured } = live.current, n = work?.numbers || {};
      if (step !== s.step) { s.step = step; s.stepAt = now; }
      const at = stepIndex(step), all = step === 'done', since = now - s.stepAt;
      // Room for the date labels at the sides (about 40 px each) on narrow screens.
      const cx = w / 2, cy = h / 2, R = Math.max(20, Math.min(Math.min(w, h) / 2 - 44, (w / 2 - 42) / 1.1));
      const sweep = still ? -Math.PI / 2 : -Math.PI / 2 + ((now % SWEEP_MS) / SWEEP_MS) * TAU;
      const lit = (a: number) => { const behind = (((sweep - a) % TAU) + TAU) % TAU; return Math.pow(1 - behind / TAU, 4); };
      const px = (a: number, r: number): [number, number] => [cx + Math.cos(a) * r * R, cy + Math.sin(a) * r * R];
      ctx.clearRect(0, 0, w, h);

      // The dial.
      const face = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      face.addColorStop(0, 'rgba(63,179,168,0.13)'); face.addColorStop(0.65, 'rgba(63,179,168,0.04)'); face.addColorStop(1, 'rgba(63,179,168,0.015)');
      ctx.fillStyle = face; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
      ctx.lineWidth = 1;
      for (const f of [0.25, 0.5, 0.75]) { ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, TAU); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(63,179,168,0.38)'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.045)';
      for (let i = 0; i < 12; i++) { const a = (i * TAU) / 12; ctx.beginPath(); ctx.moveTo(...px(a, 0.1)); ctx.lineTo(...px(a, 1)); ctx.stroke(); }
      for (let i = 0; i < 72; i++) {
        const a = (i * TAU) / 72, long = i % 6 === 0;
        ctx.strokeStyle = long ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.1)';
        ctx.beginPath(); ctx.moveTo(...px(a, 1.012)); ctx.lineTo(...px(a, long ? 1.05 : 1.028)); ctx.stroke();
      }
      if (known(n.first) && known(n.last)) {                   // dates around the dial
        ctx.font = '500 11px ui-monospace, "SF Mono", Menlo, monospace'; ctx.fillStyle = 'rgba(167,182,197,0.8)'; ctx.textBaseline = 'middle';
        for (const f of [0, 0.25, 0.5, 0.75]) {
          const a = -Math.PI / 2 + f * TAU, [x, y] = px(a, 1.1);
          ctx.textAlign = f === 0.25 ? 'left' : f === 0.75 ? 'right' : 'center';
          ctx.fillText(day(n.first + f * (n.last - n.first)), f === 0.25 ? x - 6 : f === 0.75 ? x + 6 : x, y);
        }
      }

      // History (from "learning what is normal"): the first days, teal; the rest of the file, the part checked.
      const a0 = -Math.PI / 2, aJudged = angleOf(n, n.judged_from);
      const history = aJudged != null && (at >= 2 || all);
      if (history && aJudged != null) {
        const grown = step === 'normal' && !still ? Math.min(1, since / 1600) : 1, aTo = a0 + (aJudged - a0) * grown;
        ctx.fillStyle = 'rgba(63,179,168,0.075)'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a0, aTo); ctx.closePath(); ctx.fill();
        ctx.lineCap = 'round'; ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(63,179,168,0.95)'; ctx.beginPath(); ctx.arc(cx, cy, R + 7, a0, aTo); ctx.stroke();
        if (grown === 1) { ctx.strokeStyle = 'rgba(233,239,244,0.28)'; ctx.beginPath(); ctx.arc(cx, cy, R + 7, aJudged + 0.03, a0 + TAU - 0.03); ctx.stroke(); }
        ctx.lineCap = 'butt';
      }

      // The sweep.
      if (!still) {
        const trail = 1.1, cone = ctx.createConicGradient(sweep - trail, cx, cy);
        cone.addColorStop(0, 'rgba(63,179,168,0)'); cone.addColorStop(trail / TAU, 'rgba(63,179,168,0.26)'); cone.addColorStop(Math.min(1, trail / TAU + 0.002), 'rgba(63,179,168,0)');
        ctx.fillStyle = cone; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, sweep - trail, sweep); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(160,230,222,0.9)'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(...px(sweep, 1)); ctx.stroke();
      }

      // Dust: batches of the file's payments, appearing as K7 reads them.
      const reading = step === 'reading' && known(k7?.total) && k7.total > 0 ? Math.min(1, k7.sent / (0.22 * k7.total)) : 1;
      const dust = at < 0 && !all ? 0 : Math.round(s.dots.length * reading);
      for (let i = 0; i < dust; i++) {
        const d = s.dots[i], [x, y] = px(d.a, d.r), l = lit(d.a);
        ctx.fillStyle = history && aJudged != null && within(d.a, a0, aJudged) ? `rgba(63,179,168,${0.3 + 0.6 * l})` : `rgba(167,182,197,${0.2 + 0.6 * l})`;
        ctx.fillRect(x - 1, y - 1, 2.2, 2.2);
      }

      // Money paths (from "linking accounts"): the path in the side panel bright, with its coin.
      const paths: any[] = work?.paths || [];
      if ((at >= 1 || all) && paths.length) {
        const bright = step === 'clues' || step === 'normal' ? featured % paths.length : -1;
        paths.forEach((path: any[], i: number) => {
          const start = angleOf(n, path[0]?.time);
          if (start == null) return;
          const points = Array.from({ length: path.length + 1 }, (_, k) => px(start + (k % 2 ? 0.07 : -0.07) * (k ? 1 : 0), Math.min(0.94, 0.24 + 0.17 * k)));
          const on = i === bright, grow = on && !still ? Math.min(points.length - 1, since / 450 + 0.001) : points.length - 1;
          ctx.strokeStyle = on ? 'rgba(207,238,234,0.95)' : `rgba(143,216,208,${at >= 3 || all ? 0.18 : 0.35})`; ctx.lineWidth = on ? 2 : 1.2;
          ctx.beginPath(); ctx.moveTo(...points[0]);
          for (let k = 1; k <= Math.ceil(grow); k++) {
            const f = Math.min(1, grow - (k - 1)), [x1, y1] = points[k - 1], [x2, y2] = points[k];
            ctx.lineTo(x1 + (x2 - x1) * f, y1 + (y2 - y1) * f);
          }
          ctx.stroke();
          points.forEach(([x, y], k) => {
            if (k > Math.ceil(grow)) return;
            ctx.fillStyle = on ? '#e9fbf8' : `rgba(143,216,208,${at >= 3 || all ? 0.3 : 0.55})`;
            ctx.beginPath(); ctx.arc(x, y, on ? 4 : 2.6, 0, TAU); ctx.fill();
          });
          if (on && grow >= points.length - 1 && !still) {     // the coin: where the money went
            const hops = points.length - 1, t = ((now / 900) % hops), k = Math.floor(t), f = t - k;
            const [x1, y1] = points[k], [x2, y2] = points[k + 1], x = x1 + (x2 - x1) * f, y = y1 + (y2 - y1) * f;
            const halo = ctx.createRadialGradient(x, y, 0, x, y, 10);
            halo.addColorStop(0, 'rgba(255,210,122,0.9)'); halo.addColorStop(1, 'rgba(255,210,122,0)');
            ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(x, y, 10, 0, TAU); ctx.fill();
            ctx.fillStyle = '#ffd27a'; ctx.beginPath(); ctx.arc(x, y, 3.4, 0, TAU); ctx.fill();
          }
        });
      }

      // Planted schemes (from "planting known schemes"): one diamond for every 20, in the part of the file checked.
      if (at >= 3 || all) {
        const teaching = step === 'teaching';
        for (const m of s.marks) {
          const age = now - m.born;
          if (age < 0) continue;
          const [x, y] = px(m.a, m.r), l = lit(m.a), pop = age < 500 ? 1 + 0.9 * (1 - age / 500) : 1;
          const learnt = teaching && (Math.floor(now / 380) + m.kind) % 5 === 0;
          const alpha = at > 4 || all ? 0.2 + 0.35 * l : 0.5 + 0.5 * l;
          ctx.save(); ctx.translate(x, y); ctx.rotate(m.turn); ctx.scale(pop, pop);
          ctx.strokeStyle = ctx.fillStyle = learnt ? `rgba(143,216,208,${Math.min(1, alpha + 0.3)})` : `rgba(227,166,74,${alpha})`;
          ctx.lineWidth = 1.2;
          if (m.kind === 0) { ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(5, 0); ctx.stroke(); for (const p of [-5, 0, 5]) ctx.fillRect(p - 1.2, -1.2, 2.4, 2.4); }
          else if (m.kind === 1) { ctx.beginPath(); ctx.moveTo(0, -4.5); ctx.lineTo(4, 3); ctx.lineTo(-4, 3); ctx.closePath(); ctx.stroke(); }
          else if (m.kind === 2) { ctx.beginPath(); ctx.moveTo(-5, -4); ctx.lineTo(0, 0); ctx.lineTo(-5, 4); ctx.moveTo(-5, 0); ctx.lineTo(0, 0); ctx.stroke(); ctx.fillRect(-1.5, -1.5, 3, 3); }
          else { ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(4, 0); ctx.lineTo(0, 4); ctx.lineTo(-4, 0); ctx.closePath(); ctx.stroke(); }
          ctx.restore();
          if (learnt) { ctx.strokeStyle = 'rgba(143,216,208,0.16)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(cx, cy); ctx.stroke(); }
        }
      }

      // Suspicions and alarms.
      const fadeSuspects = step === 'sending' || all ? 0.35 : 1;
      for (const [key, b] of s.blips) {
        const age = now - b.born;
        if (b.gone && now - b.gone > 700) { s.blips.delete(key); continue; }
        if (age < 0) continue;
        b.r += (b.to - b.r) * 0.06;
        const fade = (b.gone ? 1 - (now - b.gone) / 700 : 1) * (b.kind === 'suspect' ? fadeSuspects : 1);
        const [x, y] = px(b.a, b.r), l = lit(b.a), pop = age < 500 ? 1 + 1.3 * (1 - age / 500) : 1;
        const alarm = b.kind === 'alarm', rgb = alarm ? '232,106,106' : '227,166,74', size = (alarm ? (b.ring ? 2.3 : 1.7) : 3.6) * pop;
        if (l > 0.6 || (b.ring && age < 500)) { ctx.fillStyle = `rgba(${rgb},${0.16 * fade})`; ctx.beginPath(); ctx.arc(x, y, size * 2.8, 0, TAU); ctx.fill(); }
        ctx.fillStyle = `rgba(${rgb},${((alarm ? 0.38 : 0.55) + (alarm ? 0.62 : 0.45) * l) * fade})`; ctx.beginPath(); ctx.arc(x, y, size, 0, TAU); ctx.fill();
        if (b.ring && age < 900) {
          const t = age / 900;
          ctx.strokeStyle = `rgba(${rgb},${0.75 * (1 - t) * fade})`; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(x, y, 4 + 18 * (1 - Math.pow(1 - t, 3)), 0, TAU); ctx.stroke();
        }
        if (step === 'around' && b.kind === 'suspect') {
          ctx.strokeStyle = `rgba(227,166,74,${0.35 * fade})`; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(x, y, 9 + 2.5 * Math.sin(now / 280 + b.a * 9), 0, TAU); ctx.stroke();
        }
        if (b.label && fade > 0.5) {
          ctx.font = '700 11px ui-monospace, "SF Mono", Menlo, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          ctx.fillStyle = `rgba(255,226,180,${fade})`; ctx.fillText(b.label, x + 8, y - 8);
        }
      }

      // The dial's two parts, named on top of everything.
      if (history && aJudged != null) {
        ctx.font = '650 10px ui-monospace, "SF Mono", Menlo, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(13,26,41,0.9)';
        const name = (text: string, a: number, colour: string) => { const [x, y] = px(a, 0.88); ctx.strokeText(text, x, y); ctx.fillStyle = colour; ctx.fillText(text, x, y); };
        name('HISTORY', (a0 + aJudged) / 2, 'rgba(143,216,208,0.95)');
        if (step !== 'normal' || still || since > 1600) name('CHECKED', (aJudged + a0 + TAU) / 2, 'rgba(233,239,244,0.7)');
      }

      // K7 at the centre; while it teaches itself, rings go out from it.
      if (step === 'teaching' && !still) for (let k = 0; k < 3; k++) {
        const t = ((now / 1500) + k / 3) % 1;
        ctx.strokeStyle = `rgba(143,216,208,${0.5 * (1 - t)})`; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(cx, cy, R * (0.08 + 0.85 * t), 0, TAU); ctx.stroke();
      }
      const core = R * 0.085, breathe = still ? 1 : 0.6 + 0.4 * Math.sin(now / 520);
      const glow = ctx.createRadialGradient(cx, cy, core * 0.5, cx, cy, core * 2.6);
      glow.addColorStop(0, `rgba(63,179,168,${0.35 * breathe})`); glow.addColorStop(1, 'rgba(63,179,168,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, core * 2.6, 0, TAU); ctx.fill();
      ctx.fillStyle = '#12283d'; ctx.beginPath(); ctx.arc(cx, cy, core, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(143,216,208,0.9)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#e9eff4'; ctx.font = `700 ${Math.round(Math.max(11, core * 0.62))}px ui-monospace, "SF Mono", Menlo, monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('K7', cx, cy + 0.5);
    };
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, []);

  return <canvas ref={canvas} className="k7l-radar" aria-hidden="true" />;
}
