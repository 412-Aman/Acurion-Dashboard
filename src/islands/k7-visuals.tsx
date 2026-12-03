// Acurion K7 at work, drawn live: payments stream past K7's scan line and light up as they are checked (red when
// K7 raises an alert, amber when it marks one worth a look), the count ticks payment by payment, and each alert's
// money trail grows out from the flagged payment to the accounts that paid in and were paid on.
// Everything comes from the host's status (lib/hostDesk.js) and the payments K7 stores with each alert
// (dataService.getK7Trail); the marks in the lane stand for batches of real payments, never invented ones.
import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { watchHost } from '../lib/hostDesk.js';
import { formatCount } from '../lib/hostStatus.js';
import { estimateSent, shortAccount } from '../lib/moneyTrail.js';
import { getK7Trail } from '../lib/dataService.js';
import { formatRisk } from '../lib/utils.js';
import { openK7Live } from './k7-live';

const TEAL = [63, 179, 168], RED = [232, 106, 106], AMBER = [227, 166, 74], FAINT = [140, 157, 176];
const rgba = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const EASE = [0.23, 1, 0.32, 1] as const;

export type Flag = { id: string; kind: 'alert' | 'watch'; label?: string };
type Mark = { x: number; row: number; kind: 'pay' | Flag['kind']; checked: boolean; at: number; born: number; flag?: Flag };

// Flags for the lane: K7's new alerts (from its newest-alerts list) and new "worth a look" counts.
export function useK7Feed() {
  const [status, setStatus] = useState<any>(null);
  const [at, setAt] = useState(0);
  const [flags, setFlags] = useState<Flag[]>([]);
  const seen = useRef<{ ids: Set<string>; alerts: number; watch: number; sent: number } | null>(null);
  useEffect(() => { const stop = watchHost((next: any) => {
    setStatus(next);
    if (next.connection !== 'online') return;
    const k7 = next.k7, before = seen.current;
    if (k7.sent !== before?.sent) setAt(performance.now());
    seen.current = { ids: new Set(k7.recent.map((a: any) => a.alertId)), alerts: k7.alerts, watch: k7.watch, sent: k7.sent };
    if (!before) return;
    const fresh = k7.recent.filter((a: any) => !before.ids.has(a.alertId)).reverse();
    const extra: Flag[] = fresh.map((a: any) => ({ id: a.alertId, kind: 'alert' as const, label: `${shortAccount(a.accountId, 11)} · ${formatRisk(a.riskScore)}` }));
    for (let i = fresh.length; i < Math.min(3, k7.alerts - before.alerts); i++) extra.push({ id: `alert-${k7.alerts}-${i}`, kind: 'alert' });
    for (let i = 0; i < Math.min(4, Math.max(0, k7.watch - before.watch)); i++) extra.push({ id: `watch-${k7.watch}-${i}`, kind: 'watch' });
    if (extra.length) setFlags(list => [...list, ...extra].slice(-24));
  }); return () => { stop(); }; }, []);
  return { status, at, flags };
}

// The number of payments checked, ticking payment by payment between the host's once-a-second updates.
export function LiveCount({ k7, at, format = formatCount }: { k7: any; at: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null), shown = useRef(0);
  useEffect(() => {
    let frame = 0;
    if (k7.sent < shown.current - 5000 || k7.state !== 'running') shown.current = k7.sent;
    const tick = () => {
      shown.current = Math.max(shown.current, estimateSent(k7, performance.now() - at));
      const text = format(shown.current);
      if (ref.current && ref.current.textContent !== text) ref.current.textContent = text;
      if (k7.state === 'running') frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [k7, at, format]);
  return <span ref={ref} className="k7-live-count">{format(k7.sent)}</span>;
}

// The lane: payments arrive from the left, cross K7's scan line and leave checked. One mark is a batch of payments
// (about speed / marks-per-second); the marks K7 flags are the real alerts and "worth a look" counts, as they arrive.
export function ScanLane({ k7, flags, compact = false, onCatch }: { k7: any; flags: Flag[]; compact?: boolean; onCatch?: (flag: Flag, x: number, y: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), reduced = useReducedMotion();
  const live = useRef({ k7, onCatch, reduced, compact });
  live.current = { k7, onCatch, reduced, compact };
  const sim = useRef({ marks: [] as Mark[], rings: [] as { x: number; y: number; at: number; kind: string }[], hits: [] as number[], pending: [] as { flag: Flag; at: number }[],
    seen: new Set<string>(), debt: 0, last: 0, w: 0, h: 0, rows: 0, visible: true, frame: 0, filled: false });
  const wake = useRef<() => void>(() => {});

  // New flags wait for the next unchecked mark near the line; a few already seen on mount are skipped.
  const firstFlags = useRef(true);
  useEffect(() => {
    const s = sim.current;
    for (const flag of flags) if (!s.seen.has(flag.id)) { s.seen.add(flag.id); if (!firstFlags.current) s.pending.push({ flag, at: performance.now() }); }
    firstFlags.current = false;
    wake.current();
  }, [flags]);
  useEffect(() => { wake.current(); }, [k7.state, k7.speed, reduced]);

  useEffect(() => {
    const node = canvas.current!, ctx = node.getContext('2d')!, s = sim.current;
    const geometry = () => {
      // One row every 24 px or so: the Overview lane grows with its panel and stays full.
      const { compact } = live.current, pad = compact ? 11 : 22, rows = compact ? 3 : Math.max(4, Math.min(9, Math.floor((s.h - pad * 2) / 24) + 1));
      return { beam: s.w * (compact ? 0.56 : 0.6), rows, rowY: (row: number) => pad + row * (s.h - pad * 2) / (rows - 1), v: compact ? 62 : 104, mw: compact ? 10 : 15, mh: compact ? 4 : 5 };
    };
    const rate = () => { const { compact, k7 } = live.current, rows = geometry().rows; return compact ? Math.min(6, Math.max(3, (k7.speed || 60) / 12)) : Math.min(rows * 2.4, Math.max(rows * 1.2, (k7.speed || 60) / 8)); };
    const spawn = (x: number, now: number, checked = false) => {
      const { rows } = geometry(), taken = new Set(s.marks.filter(m => Math.abs(m.x - x) < 26).map(m => m.row));
      const free = [...Array(rows).keys()].filter(r => !taken.has(r));
      if (!free.length) return null;
      const mark: Mark = { x, row: free[Math.floor(Math.random() * free.length)], kind: 'pay', checked, at: checked ? -1e9 : 0, born: now };
      s.marks.push(mark);
      return mark;
    };
    // Fill the lane when it first shows a running K7, so it never starts empty.
    const fill = (now: number) => {
      const { v } = geometry(), gap = v / rate();
      for (let x = s.w - Math.random() * gap; x > -10; x -= gap * (0.6 + Math.random() * 0.8)) spawn(x, now - 1000, x > geometry().beam);
      s.filled = true;
    };
    const resize = () => {
      const box = node.getBoundingClientRect(), ratio = Math.min(2, window.devicePixelRatio || 1);
      s.w = box.width; s.h = box.height;
      // The panel can grow (the money trail beside it loads): new rows start already full, like the others.
      const { rows, beam, v } = geometry(), before = s.rows;
      s.marks = s.marks.filter(m => m.row < rows);
      if (s.filled && before && rows > before) {
        const gap = v * rows / rate();
        for (let row = before; row < rows; row++)
          for (let x = s.w - Math.random() * gap; x > -10; x -= gap * (0.6 + Math.random() * 0.8)) s.marks.push({ x, row, kind: 'pay', checked: x > beam, at: -1e9, born: 0 });
      }
      s.rows = rows;
      node.width = Math.round(box.width * ratio); node.height = Math.round(box.height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw(performance.now());
    };
    const roundRect = (x: number, y: number, w: number, h: number) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fill(); };

    function draw(now: number) {
      const { beam, rows, rowY, mw, mh } = geometry(), { k7 } = live.current, running = k7.state === 'running';
      ctx.clearRect(0, 0, s.w, s.h);
      ctx.fillStyle = 'rgba(63,179,168,.035)'; ctx.fillRect(beam, 0, s.w - beam, s.h);
      ctx.fillStyle = 'rgba(255,255,255,.045)';
      for (let r = 0; r < rows; r++) ctx.fillRect(0, Math.round(rowY(r)), s.w, 1);
      const pulse = running ? 0.8 + 0.2 * Math.sin(now / 420) : 0.45;
      const glow = ctx.createLinearGradient(beam - 30, 0, beam + 30, 0);
      glow.addColorStop(0, rgba(TEAL, 0)); glow.addColorStop(0.5, rgba(TEAL, 0.16 * pulse)); glow.addColorStop(1, rgba(TEAL, 0));
      ctx.fillStyle = glow; ctx.fillRect(beam - 30, 0, 60, s.h);
      for (const m of s.marks) {
        const y = rowY(m.row), age = now - m.at;
        let colour = FAINT, alpha = 0.5, scale = 1;
        if (m.checked) {
          const away = Math.max(0, Math.min(1, (m.x - beam) / Math.max(1, s.w - beam)));
          if (m.kind === 'alert') { colour = RED; alpha = 1 - away * 0.35; scale = age < 600 ? 1.7 - 0.5 * (age / 600) : 1.2; }
          else if (m.kind === 'watch') { colour = AMBER; alpha = 0.95 - away * 0.45; scale = age < 400 ? 1.4 - 0.3 * (age / 400) : 1.1; }
          else { colour = age < 320 ? [Math.round(220 - 157 * age / 320), Math.round(245 - 66 * age / 320), Math.round(240 - 72 * age / 320)] : TEAL; alpha = (age < 320 ? 1 : 0.6) * (1 - away * 0.85); }
        } else alpha *= Math.max(0, Math.min(1, (m.x + mw) / 50));
        if (m.kind !== 'pay' && m.checked) { ctx.shadowColor = rgba(colour, 0.8); ctx.shadowBlur = 10; }
        ctx.fillStyle = rgba(colour, alpha);
        roundRect(m.x - mw * scale / 2, y - mh * scale / 2, mw * scale, mh * scale);
        ctx.shadowBlur = 0;
      }
      s.hits.forEach((t, row) => { const a = 1 - (now - t) / 280; if (a > 0) { ctx.fillStyle = rgba(TEAL, a); ctx.beginPath(); ctx.arc(beam, rowY(row), 3.2, 0, Math.PI * 2); ctx.fill(); } });
      const line = ctx.createLinearGradient(0, 0, 0, s.h);
      line.addColorStop(0, rgba(TEAL, 0)); line.addColorStop(0.18, rgba(TEAL, 0.9 * pulse)); line.addColorStop(0.82, rgba(TEAL, 0.9 * pulse)); line.addColorStop(1, rgba(TEAL, 0));
      ctx.fillStyle = line; ctx.fillRect(beam - 0.75, 0, 1.5, s.h);
      s.rings = s.rings.filter(ring => now - ring.at < 900);
      for (const ring of s.rings) {
        const t = (now - ring.at) / 900, eased = 1 - Math.pow(1 - t, 3);
        ctx.strokeStyle = rgba(ring.kind === 'alert' ? RED : AMBER, 0.75 * (1 - t)); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(ring.x, ring.y, 4 + (ring.kind === 'alert' ? 26 : 16) * eased, 0, Math.PI * 2); ctx.stroke();
      }
    }

    function step(now: number) {
      s.frame = 0;
      const { k7, reduced } = live.current, { beam, rowY, v } = geometry();
      const dt = s.last ? Math.min(0.05, (now - s.last) / 1000) : 0;
      s.last = now;
      const running = k7.state === 'running', moving = !reduced && (running || k7.state === 'finished');
      if (running && !s.filled && s.w) fill(now);
      if (running && !reduced) {
        s.debt += dt * rate() * (0.55 + Math.random() * 0.9);
        while (s.debt >= 1) { spawn(-20 - Math.random() * 14, now); s.debt -= 1; }
      }
      // Give each waiting flag to the unchecked mark closest to the line, or bring one in if none is near.
      s.pending = s.pending.filter(({ flag, at }) => {
        const near = s.marks.filter(m => !m.checked && m.kind === 'pay' && m.x < beam - 8 && beam - m.x < v * 1.3).sort((a, b) => b.x - a.x)[0];
        if (near) { near.kind = flag.kind; near.flag = flag; return false; }
        // Lane standing still (paused, reduced motion): the mark just past the line takes the flag in place.
        if (!moving) {
          const mark = s.marks.filter(m => m.kind === 'pay' && m.x >= beam - 8).sort((a, b) => a.x - b.x)[0] || spawn(beam + 2, now);
          if (mark) { mark.kind = flag.kind; mark.flag = flag; mark.checked = false; cross(mark, now); }
          return false;
        }
        if (now - at > 1800) { const mark = spawn(beam - v * 0.8, now); if (mark) { mark.kind = flag.kind; mark.flag = flag; } return !mark; }
        return true;
      });
      for (const m of s.marks) {
        if (moving) m.x += v * dt;
        if (!m.checked && m.x >= beam) cross(m, now);
      }
      s.marks = s.marks.filter(m => m.x < s.w + 24);
      draw(now);
      const busy = s.rings.length || s.pending.length || s.hits.some(t => now - t < 300) || s.marks.some(m => m.checked && now - m.at < 650);
      if (s.visible && !document.hidden && (moving && (running || s.marks.length) || busy)) s.frame = requestAnimationFrame(step);
      else s.last = 0;

      function cross(m: Mark, at: number) {
        m.checked = true; m.at = at; s.hits[m.row] = at;
        if (m.kind !== 'pay') {
          if (!live.current.reduced) s.rings.push({ x: Math.max(m.x, beam), y: rowY(m.row), at, kind: m.kind });
          if (m.flag && m.kind === 'alert') live.current.onCatch?.(m.flag, beam, rowY(m.row));
        }
      }
    }
    wake.current = () => { if (!s.frame && s.w) s.frame = requestAnimationFrame(step); };
    const sizeObserver = new ResizeObserver(resize);
    sizeObserver.observe(node);
    const seenObserver = new IntersectionObserver(([entry]) => { s.visible = entry.isIntersecting; wake.current(); });
    seenObserver.observe(node);
    const onVisible = () => wake.current();
    document.addEventListener('visibilitychange', onVisible);
    resize(); wake.current();
    return () => { cancelAnimationFrame(s.frame); s.frame = 0; sizeObserver.disconnect(); seenObserver.disconnect(); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  useEffect(() => { if (k7.state !== 'running' && k7.state !== 'finished' && k7.state !== 'paused') { sim.current.marks = []; sim.current.filled = false; } }, [k7.state]);

  return <canvas ref={canvas} className="k7-lane-canvas" aria-hidden="true" />;
}

// ---------------------------------------------------------------------------------------------------------
// Money trail
// ---------------------------------------------------------------------------------------------------------

const money = (amount: number | null, currency: string | null) => {
  if (amount == null) return '';
  try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: currency || 'USD', maximumFractionDigits: 0 }).format(amount); }
  catch { return Math.round(amount).toLocaleString('en-GB'); }
};
const curve = (x1: number, y1: number, x2: number, y2: number) => { const mx = (x1 + x2) / 2; return `M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`; };

type Node = { id: string; x: number; y: number; r: number; role: 'flagged' | 'centre' | 'side'; loop?: boolean; delay: number; title: string };
type Edge = { id: string; d: string; kind: 'flagged' | 'in' | 'out' | 'loop'; width: number; delay: number; reverse?: boolean; title: string };

function layout(trail: any, compact: boolean) {
  const W = compact ? 132 : 360, H = compact ? 72 : 212, cy = compact ? 36 : 96;
  const hasReceiver = !!trail.receiver;
  const xs = compact ? (hasReceiver ? [16, 52, 84, 118] : [18, 66, 0, 114]) : (hasReceiver ? [52, 142, 222, 310] : [60, 180, 0, 300]);
  const gap = compact ? 15 : 44;
  const column = (n: number) => Array.from({ length: n }, (_, i) => cy + (i - (n - 1) / 2) * Math.min(gap, (compact ? 60 : 150) / Math.max(1, n - 1)));
  const sx = xs[1], rx = hasReceiver ? xs[2] : xs[1];
  const nodes: Node[] = [], edges: Edge[] = [];
  const big = Math.max(1, ...[...trail.inflow, ...trail.outflow].map((p: any) => p.amount || 0));
  const width = (p: any) => (compact ? 1 : 1.1) + (p.amount ? (compact ? 0.8 : 1.6) * p.amount / big : 0);
  nodes.push({ id: trail.sender, x: sx, y: cy, r: compact ? (trail.flagged === 'sender' ? 6 : 4.5) : (trail.flagged === 'sender' ? 10 : 8), role: trail.flagged === 'sender' ? 'flagged' : 'centre', delay: 0, title: trail.sender });
  if (hasReceiver) {
    nodes.push({ id: trail.receiver, x: rx, y: cy, r: compact ? (trail.flagged === 'receiver' ? 6 : 4.5) : (trail.flagged === 'receiver' ? 10 : 8), role: trail.flagged === 'receiver' ? 'flagged' : 'centre', delay: 0.5, title: trail.receiver });
    edges.push({ id: 'flagged', d: curve(sx, cy, rx, cy), kind: 'flagged', width: compact ? 1.8 : 2.2, delay: 0.12, title: `Flagged payment ${money(trail.payment?.amount ?? null, trail.payment?.currency ?? null)}` });
  }
  const start = 0.75, every = compact ? 0.1 : 0.13;
  column(trail.inflow.length).forEach((y, i) => {
    const p = trail.inflow[i], delay = start + i * every;
    edges.push({ id: `in-${p.account}`, d: curve(sx, cy, xs[0], y), kind: 'in', width: width(p), delay, reverse: true, title: `${p.account} paid in ${money(p.amount, p.currency)}` });
    nodes.push({ id: p.account, x: xs[0], y, r: compact ? 3 : 5.5, role: 'side', loop: p.loop, delay: delay + 0.32, title: `${p.account}: paid in ${p.count} time${p.count === 1 ? '' : 's'}` });
    if (p.loop && hasReceiver) edges.push({ id: `loop-${p.account}`, d: `M${rx} ${cy}C${rx} ${cy - (compact ? 40 : 110)} ${xs[0]} ${y - (compact ? 40 : 110)} ${xs[0]} ${y}`, kind: 'loop', width: 1.2, delay: delay + 0.9, title: `${p.account} was paid back by the receiver` });
  });
  const outStart = start + trail.inflow.length * every + 0.1;
  column(trail.outflow.length).forEach((y, i) => {
    const p = trail.outflow[i], delay = outStart + i * every;
    edges.push({ id: `out-${p.account}`, d: curve(rx, cy, xs[3], y), kind: 'out', width: width(p), delay, title: `${p.account} was paid ${money(p.amount, p.currency)}` });
    nodes.push({ id: p.account, x: xs[3], y, r: compact ? 3 : 5.5, role: 'side', delay: delay + 0.32, title: `${p.account}: paid ${p.count} time${p.count === 1 ? '' : 's'}` });
  });
  const end = Math.max(0.9, ...nodes.map(n => n.delay), ...edges.map(e => e.delay + 0.45));
  return { W, H, cy, xs, nodes, edges, end, rx, sx };
}

export function TrailGraph({ trail, compact = false }: { trail: any; compact?: boolean }) {
  const reduced = useReducedMotion();
  const { W, H, cy, xs, nodes, edges, end, rx, sx } = layout(trail, compact);
  const [flowing, setFlowing] = useState(false);
  useEffect(() => { if (reduced) return; const timer = window.setTimeout(() => setFlowing(true), end * 1000); return () => window.clearTimeout(timer); }, [end, reduced]);
  const label = (n: Node) => !compact && <text x={n.x} y={n.y + n.r + 13} textAnchor="middle" className={`k7-node-label pii${n.role === 'flagged' ? ' is-flagged' : ''}`}>{shortAccount(n.id)}</text>;
  return <svg className="k7-trail-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Money trail: ${trail.inflow.length + trail.moreIn} accounts paid in, ${trail.outflow.length + trail.moreOut} were paid on`}>
    {edges.map(e => <motion.path key={e.id} d={e.d} className={`k7-edge is-${e.kind}`} strokeWidth={e.width} fill="none"
      initial={reduced ? { opacity: 0 } : { pathLength: 0, opacity: 0 }} animate={reduced ? { opacity: 1 } : { pathLength: 1, opacity: 1 }}
      transition={reduced ? { duration: 0.2 } : { duration: e.kind === 'loop' ? 0.7 : 0.45, delay: e.delay, ease: EASE }}><title>{e.title}</title></motion.path>)}
    {flowing && edges.map((e, i) => <circle key={`dot-${e.id}`} r={e.kind === 'flagged' ? (compact ? 1.6 : 2.2) : compact ? 1.2 : 1.7} className={`k7-flow is-${e.kind}`} opacity="0">
      <animate attributeName="opacity" from="0" to="1" dur="0.2s" begin={`${(i % 5) * 0.37}s`} fill="freeze" />
      <animateMotion dur={e.kind === 'flagged' ? '1.6s' : '2.4s'} begin={`${(i % 5) * 0.37}s`} repeatCount="indefinite" path={e.d} calcMode="linear" {...(e.reverse ? { keyPoints: '1;0', keyTimes: '0;1' } : {})} />
    </circle>)}
    {!compact && trail.payment?.amount != null && trail.receiver && <motion.text x={(sx + rx) / 2} y={cy - 12} textAnchor="middle" className="k7-edge-label"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: reduced ? 0 : 0.55, duration: 0.25 }}>{money(trail.payment.amount, trail.payment.currency)}</motion.text>}
    {nodes.map(n => <motion.g key={n.id} style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
      initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.6 }} animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
      transition={reduced ? { duration: 0.2 } : { type: 'spring', bounce: 0.35, duration: 0.5, delay: n.delay }}>
      {n.role === 'flagged' && !reduced && <circle cx={n.x} cy={n.y} r={n.r} className="k7-node-ping" />}
      <circle cx={n.x} cy={n.y} r={n.r} className={`k7-node is-${n.role}${n.loop ? ' is-loop' : ''}`}><title>{n.title}</title></circle>
      {label(n)}
    </motion.g>)}
    {!compact && trail.moreIn > 0 && <text x={xs[0]} y={H - 4} textAnchor="middle" className="k7-more">+{trail.moreIn} more</text>}
    {!compact && trail.moreOut > 0 && <text x={xs[3]} y={H - 4} textAnchor="middle" className="k7-more">+{trail.moreOut} more</text>}
  </svg>;
}

// The pill's alert notice: the flagged account pulses until its trail has loaded, then the trail grows.
export function MiniTrail({ alertId }: { alertId: string }) {
  const [trail, setTrail] = useState<any>(undefined);
  useEffect(() => {
    let live = true;
    getK7Trail(alertId).then((found: any) => live && setTrail(found || null), () => live && setTrail(null));
    return () => { live = false; };
  }, [alertId]);
  return <span className="island-catch-graph" aria-hidden="true">
    {trail ? <TrailGraph trail={trail} compact /> : <span className="island-catch-dot" data-loading={trail === undefined || undefined} />}
  </span>;
}

// ---------------------------------------------------------------------------------------------------------
// The Overview stage: the lane beside the newest alert's money trail.
// ---------------------------------------------------------------------------------------------------------

const IDLE: Record<string, string> = { ready: 'Press Start to watch K7 check each payment', paused: 'Paused', finished: 'Every payment checked', 'getting ready': 'Loading payment history' };

function K7Stage() {
  const { status, at, flags } = useK7Feed();
  const [tags, setTags] = useState<{ key: string; label: string; x: number; y: number }[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  const [trail, setTrail] = useState<any>(undefined);
  const onCatch = useCallback((flag: Flag, x: number, y: number) => {
    const key = `${flag.id}-${Date.now()}`;
    setTags(list => [...list.slice(-2), { key, label: flag.label || 'Alert', x, y }]);
    window.setTimeout(() => setTags(list => list.filter(tag => tag.key !== key)), 2600);
    if (!flag.id.startsWith('alert-')) setFocus(flag.id);
  }, []);
  const k7 = status?.k7;
  const newest = k7?.recent?.[0]?.alertId || null;
  // Before anything is caught on this page, show the newest alert's trail.
  useEffect(() => { if (!focus && newest) setFocus(newest); }, [newest, focus]);
  useEffect(() => {
    if (!focus) return;
    let live = true, retry = 0;
    const load = () => getK7Trail(focus).then((found: any) => {
      if (!live) return;
      if (found) setTrail(found);
      else if (retry++ < 2) window.setTimeout(load, 2500);
      else setTrail((current: any) => current ?? null);
    }, () => live && setTrail((current: any) => current ?? null));
    load();
    return () => { live = false; };
  }, [focus]);
  if (!status || status.connection !== 'online' || !k7 || k7.total <= 0) return null;
  const idle = IDLE[k7.state];
  const linked = trail ? trail.inflow.length + trail.moreIn + trail.outflow.length + trail.moreOut : 0;
  return <div className="k7-stage">
    <section className="k7-panel k7-scan" aria-label="K7 checking payments">
      <header className="k7-panel-head">
        <span className="k7-kicker"><i className="k7-live-dot" data-state={k7.state} aria-hidden="true" />Live scan</span>
        {k7.work ? <button type="button" className="k7-live-open" onClick={() => openK7Live(k7.work.id || null, true)}>Open K7 Live</button> : null}
        <span className="k7-checked"><LiveCount k7={k7} at={at} /> <small>of {formatCount(k7.total)} checked</small></span>
      </header>
      <div className="k7-lane">
        <ScanLane k7={k7} flags={flags} onCatch={onCatch} />
        <span className="k7-beam-label" aria-hidden="true">K7</span>
        <AnimatePresence>{tags.map(tag => <motion.span key={tag.key} className="k7-catch-tag pii" style={{ left: tag.x, top: tag.y }}
          initial={{ opacity: 0, y: 6, scale: 0.9 }} animate={{ opacity: 1, y: -14, scale: 1 }} exit={{ opacity: 0, y: -22, transition: { duration: 0.25 } }}
          transition={{ type: 'spring', bounce: 0.3, duration: 0.45 }}>{tag.label}</motion.span>)}</AnimatePresence>
        {idle && <p className="k7-lane-idle">{idle}</p>}
      </div>
      <footer className="k7-legend" aria-hidden="true"><span><i data-kind="pay" />Checked</span><span><i data-kind="watch" />Worth a look</span><span><i data-kind="alert" />Alert</span></footer>
    </section>
    <section className="k7-panel k7-trail" aria-label="Money trail of the newest K7 alert">
      <header className="k7-panel-head">
        <span className="k7-kicker">Money trail</span>
        {trail && <a className="k7-trail-id font-mono" href={`alerts.html?alert=${encodeURIComponent(trail.alertId)}`}>{trail.alertId}</a>}
      </header>
      <div className="k7-graph">
        <AnimatePresence mode="popLayout" initial={false}>
          {trail ? <motion.div key={trail.alertId} className="k7-graph-frame" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.18 } }}><TrailGraph trail={trail} /></motion.div>
            : <motion.p key="empty" className="k7-graph-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>{trail === null ? 'This alert’s payments are not available yet.' : 'When K7 flags a payment, the accounts around it appear here.'}</motion.p>}
        </AnimatePresence>
      </div>
      <footer className="k7-trail-foot">
        {trail ? <><span><strong>{formatCount(linked)}</strong> linked account{linked === 1 ? '' : 's'} · <strong>{formatCount(trail.payments)}</strong> payment{trail.payments === 1 ? '' : 's'}{trail.loops ? <> · <strong className="is-loop">money came back</strong></> : null}</span>
          <a href={`graph.html?account=${encodeURIComponent(trail.flagged === 'receiver' ? trail.receiver : trail.sender)}`}>Account map</a></>
          : <span>Paid in on the left, paid on to the right.</span>}
      </footer>
    </section>
  </div>;
}

export function mountK7Stage(element: HTMLElement) { const root = createRoot(element); root.render(<K7Stage />); return () => root.unmount(); }
