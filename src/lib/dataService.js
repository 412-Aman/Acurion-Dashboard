// Bounded, authenticated reads. Live reads never substitute fictional records.
import { ref, get, query as dbQuery, limitToLast, orderByKey, startAt, endAt, onValue, update, push } from 'firebase/database';
import { collection, getDocs, query, orderBy, limit } from 'firebase/firestore';
import { auth, db, fs, requireSession } from './firebase.js';
import { DEMO_MODE, DATA_PATHS, READ_LIMIT, LEGACY_FIRESTORE_AUDIT } from './config.js';
import { readAuditSources } from './auditSources.js';
import { normalizeAlert, normalizeTransaction, normalizeAuditLog, validateReview, reviewPatch, transactionKeyRange, isoTimestamp, finiteNumber } from './dataContracts.js';
import { setDataStatus, withTimeout, dataErrorCode } from './dataStatus.js';
import { loadWorkspace, saveWorkspace } from './complianceStore.js';
import { assessTransaction } from './amlEngine.js';
import { buildTrail } from './moneyTrail.js';
// Rule assessments for the case workspace's transactions. Saved ones are used as they are; a transaction
// the Rules page has not assessed yet is assessed here (read-only), so its alert is never missing.
function workspaceAssessments(state) {
  const saved=new Map(state.assessments.map(a=>[a.transactionId,a]));
  return state.transactions.map(tx=>saved.get(tx.id)||assessTransaction(tx,state.customers.find(c=>c.id===tx.fromAccount),state.transactions,state.policy,state.findings.filter(f=>[tx.fromAccount,tx.toAccount].includes(f.entityId))));
}
export const USE_FIREBASE = !DEMO_MODE;
const cache = new Map();
const pending = new Map();
const entries = value => Object.entries(value || {}).filter(([,data]) => data && typeof data === 'object');
export function clearDataCache() { cache.clear(); }
async function readPath(path, bounded = true) {
  await withTimeout(requireSession());
  const source = bounded ? dbQuery(ref(db,path),limitToLast(READ_LIMIT)) : ref(db,path);
  const snapshot = await withTimeout(get(source));
  return snapshot.exists() ? snapshot.val() : null;
}
async function load(resource, path, loader) {
  if (cache.has(resource)) return cache.get(resource);
  if (pending.has(resource)) return pending.get(resource);
  setDataStatus(resource,{ state:'loading', path, mode:DEMO_MODE?'demo':'firebase', error:null });
  const promise = loader().then(value => {
    cache.set(resource,value);
    const count = Array.isArray(value) ? value.length : value?.nodes?.length;
    setDataStatus(resource,{ state:count===0?'empty':'ready', count, lastSuccess:new Date().toISOString(), error:null });
    return value;
  }).catch(error => { setDataStatus(resource,{ state:'error', error:dataErrorCode(error) }); throw error; }).finally(()=>pending.delete(resource));
  pending.set(resource,promise);
  return promise;
}
export function getAlerts() {
  return load('alerts',DATA_PATHS.alerts,async()=>{
    if (DEMO_MODE) {
      const state=loadWorkspace(),saved=state.alertReviews;
      const ruleAlerts=workspaceAssessments(state).filter(a=>a.decision!=='pass').map(a=>({id:`RULE-${a.transactionId}`,transactionId:a.transactionId,suspiciousAccount:a.customerId||state.transactions.find(t=>t.id===a.transactionId)?.fromAccount||'Not supplied',riskScore:null,ruleScore:a.score,evidenceTransactionIds:a.evidenceTransactionIds||[],ruleAssessment:a,decision:a.decision,severity:a.decision==='block'?'critical':a.score>=60?'high':'medium',status:'open',timestamp:state.transactions.find(t=>t.id===a.transactionId)?.timestamp||null,reason:a.reasons.map(r=>r.message).join('; '),sourceDataset:'Workspace rules engine',policyVersion:a.policyVersion,ruleIds:a.reasons.map(r=>r.code),modelVersion:'',shapExplanation:null,gnnExplanation:null}));
      // The demo has no model run: Acurion K7's alerts and dataset uploads need a signed-in workspace.
      // The dev-only host preview adds a K7 and an upload alert (never in production builds).
      const preview=import.meta.env.DEV&&import.meta.env.VITE_HOST_PREVIEW==='true'?(await import('./hostPreview.js')).previewAlerts().map(({key,data})=>normalizeAlert(key,data)):[];
      return [...ruleAlerts.map(a=>({...a,firebaseKey:a.id,owner:'',disposition:'',analystNote:''})),...preview].map(a=>({...a,...saved.reviews[a.id]}));
    }
    return entries(await readPath(DATA_PATHS.alerts)).map(([key,data])=>normalizeAlert(key,data));
  });
}
export async function getAlertById(id) { return (await getAlerts()).find(a=>a.id===id) || null; }
export function getTransactions() {
  return load('transactions',DATA_PATHS.transactions,async()=>{
    if(!DEMO_MODE)return entries(await readPath(DATA_PATHS.transactions)).map(([key,data])=>normalizeTransaction(key,data));
    const state=loadWorkspace(),assessments=workspaceAssessments(state);
    return [...state.transactions.map(tx=>{const assessment=assessments.find(a=>a.transactionId===tx.id);return {...tx,riskScore:null,ruleScore:assessment?.score??null,decision:assessment?.decision||'unassessed',dataQuality:[],policyVersion:assessment?.policyVersion,modelVersion:''};})];
  });
}
export async function getOverviewStats() {
  const [alerts,transactions] = await Promise.all([getAlerts(),getTransactions()]);
  return { totalTransactions24h:transactions.length,totalAlerts:alerts.length,openAlerts:alerts.filter(a=>!['closed','resolved'].includes(a.status)).length,
    blockedTransactions:transactions.filter(t=>t.decision==='block').length,flaggedTransactions:transactions.filter(t=>t.decision==='flag').length };
}
export async function getSeverityBreakdown() {
  const alerts=await getAlerts();
  return ['critical','high','medium','low','unknown'].map(severity=>({severity,count:alerts.filter(a=>a.severity===severity).length}));
}
export async function getRiskTimeline() {
  const transactions=await getTransactions();
  const days=new Map();
  for(const tx of transactions) {
    if(tx.riskScore==null || !tx.timestamp) continue;
    const day=tx.timestamp.slice(0,10), bucket=days.get(day)||{sum:0,count:0};
    bucket.sum+=tx.riskScore;bucket.count++;days.set(day,bucket);
  }
  return [...days].sort(([a],[b])=>a.localeCompare(b)).map(([date,b])=>({date,avgRisk:b.sum/b.count,count:b.count}));
}
export function getGraphData() {
  return load('graph',DATA_PATHS.graph,async()=>{
    const transactions=await getTransactions();
    const nodes=new Map(), edges=new Map();
    const addNode=(id,data={})=>{if(!id || id==='Not supplied')return;nodes.set(id,{data:{id,label:id,risk:'unknown',...nodes.get(id)?.data,...data}});};
    for(const tx of transactions) {
      if(tx.fromAccount==='Not supplied'||tx.toAccount==='Not supplied')continue;
      addNode(tx.fromAccount);addNode(tx.toAccount);
      edges.set(tx.id,{data:{id:tx.id,source:tx.fromAccount,target:tx.toAccount,type:'transaction',transactionId:tx.id,amount:tx.amount,currency:tx.currency,timestamp:tx.timestamp,sourceDataset:tx.sourceDataset,flagged:['flag','block'].includes(tx.decision)}});
    }
    // Optional graph/account enrichment has independent diagnostics. A denied path
    // never prevents the transaction-derived graph from being shown.
    if(DEMO_MODE)return {nodes:[...nodes.values()],edges:[...edges.values()]};
    const optional=async(resource,path)=>{
      try { const val=await readPath(path);setDataStatus(resource,{state:val?'ready':'empty',path,lastSuccess:new Date().toISOString(),mode:'firebase',error:null});return val; }
      catch(error){setDataStatus(resource,{state:'error',path,error:dataErrorCode(error),mode:'firebase'});return null;}
    };
    const [accounts, graphEdges, shared] = await Promise.all([
      optional('accounts',DATA_PATHS.accounts),optional('graph edges',`${DATA_PATHS.graph}/edges`),optional('shared relationships',`${DATA_PATHS.graph}/relationships`),
    ]);
    for(const [key,a] of entries(accounts))addNode(String(a.accountId||a.id||key),{bankName:a.bankName||'',entityName:a.entityName||'',cluster:a.communityId||null,sourceDataset:a.sourceDataset||''});
    for(const [key,e] of [...entries(graphEdges),...entries(shared)]) {
      const source=String(e.source||e.from||''), target=String(e.target||e.to||'');
      if(!source||!target)continue;
      const type=['transaction','shared_device','shared_ip','shared_location'].includes(e.type)?e.type:'transaction';
      // Shared links require provenance, not a guessed relationship.
      if(type!=='transaction'&&!e.provenance)continue;
      const edgeId=String(e.transactionId||e.edgeId||key);
      addNode(source);addNode(target);
      edges.set(edgeId,{data:{id:edgeId,source,target,type,transactionId:e.transactionId||null,amount:finiteNumber(e.amount),currency:/^[A-Z]{3}$/.test(e.currency||'')?e.currency:null,timestamp:isoTimestamp(e.timestamp),provenance:e.provenance||null,sourceDataset:e.sourceDataset||'',flagged:e.flagged===true}});
    }
    return {nodes:[...nodes.values()],edges:[...edges.values()]};
  });
}
export function getAuditLogs() {
  return load('audit',DATA_PATHS.audit,async()=>{
    // Demo activity lives in the encrypted workspace's own hash-chained audit trail.
    if(DEMO_MODE)return [];
    // New analyst actions are stored atomically with the alert in RTDB.
    return readAuditSources({
      legacyEnabled:LEGACY_FIRESTORE_AUDIT,
      readRealtime:async()=>entries(await readPath(DATA_PATHS.audit)).map(([key,data])=>normalizeAuditLog(key,data)),
      readLegacy:async()=>{await withTimeout(requireSession());const snap=await withTimeout(getDocs(query(collection(fs,'auditLogs'),orderBy('timestamp','desc'),limit(READ_LIMIT))));return snap.docs.map(doc=>normalizeAuditLog(doc.id,doc.data()));},
      onStatus:(resource,status)=>setDataStatus(resource,{...status,path:resource==='RTDB audit'?DATA_PATHS.audit:'auditLogs',mode:'firebase'}),
    });
  });
}
// The signed-in investigator's role. Every verified account is an analyst unless an administrator
// set roles/{uid} to reviewer, admin or viewer. The demo analyst acts as a reviewer.
export function roleFromRecord(value, emailVerified) {
  if(!emailVerified)return 'viewer';
  return ['analyst','reviewer','admin','viewer'].includes(value)?value:'analyst';
}
let rolePromise;
export function getMyRole() {
  if(DEMO_MODE)return Promise.resolve('reviewer');
  rolePromise ||= (async()=>{
    try{const user=await withTimeout(requireSession());const snapshot=await withTimeout(get(ref(db,`roles/${user.uid}`)));return roleFromRecord(snapshot.val(),user.emailVerified);}
    catch{rolePromise=undefined;return 'viewer';}
  })();
  return rolePromise;
}
// Laundering networks found in uploaded datasets (written by the host bridge to /networkReviews).
export function getNetworkReviews() {
  return load('network reviews',DATA_PATHS.networkReviews,async()=>{
    if(DEMO_MODE)return [];
    return entries(await readPath(DATA_PATHS.networkReviews)).map(([key,data])=>({...data,networkId:data.networkId||key})).sort((a,b)=>(b.risk??0)-(a.risk??0));
  });
}
// Look one transaction up when it is outside the bounded sample: by its own key, then (for K7 and upload alerts)
// among the payments stored with the alert that references it.
export async function getTransactionById(id, { alertKey } = {}) {
  const loaded=(await getTransactions()).find(tx=>tx.id===id);
  if(loaded||DEMO_MODE||!id)return loaded||null;
  if(!/[.#$[\]/]/.test(id)){const data=await readPath(`${DATA_PATHS.transactions}/${id}`,false);if(data)return normalizeTransaction(id,data);}
  const range=transactionKeyRange(alertKey);
  if(!range)return null;
  await withTimeout(requireSession());
  const snapshot=await withTimeout(get(dbQuery(ref(db,DATA_PATHS.transactions),orderByKey(),startAt(range[0]),endAt(range[1]))));
  for(const [key,value] of Object.entries(snapshot.val()||{})){const tx=normalizeTransaction(key,value);if(tx.id===id)return tx;}
  return null;
}
// The money trail around a K7 alert (see moneyTrail.js). K7 keys its records by tier and sequence
// ("k7-h0000123" alerts, "k7-a0000124" worth a look), so the newest of each tier are read by key range and the
// alert's own payments by its key: no database index needed. Found trails are kept for the page's lifetime.
const trails=new Map();
export function getK7Trail(alertId) {
  if(!alertId)return Promise.resolve(null);
  if(trails.has(alertId))return trails.get(alertId);
  const promise=(async()=>{
    if(DEMO_MODE){
      if(!(import.meta.env.DEV&&import.meta.env.VITE_HOST_PREVIEW==='true'))return null;
      const found=(await import('./hostPreview.js')).previewTrail(alertId);
      return found?buildTrail(normalizeAlert(found.key,found.data),found.transactions.map(([key,data])=>normalizeTransaction(key,data))):null;
    }
    await withTimeout(requireSession());
    let entry=null;
    for(const tier of ['h','a']){
      const snapshot=await withTimeout(get(dbQuery(ref(db,DATA_PATHS.alerts),orderByKey(),startAt(`k7-${tier}`),endAt(`k7-${tier}\uf8ff`),limitToLast(40))));
      entry=entries(snapshot.val()).find(([key,data])=>normalizeAlert(key,data).id===alertId);
      if(entry)break;
    }
    if(!entry)return null;
    const range=transactionKeyRange(entry[0]);
    const snapshot=await withTimeout(get(dbQuery(ref(db,DATA_PATHS.transactions),orderByKey(),startAt(range[0]),endAt(range[1]))));
    return buildTrail(normalizeAlert(...entry),entries(snapshot.val()).map(([key,data])=>normalizeTransaction(key,data)));
  })();
  trails.set(alertId,promise);
  // Not found yet (still being copied) or failed: the next call asks again.
  promise.then(trail=>{if(!trail)trails.delete(alertId);},()=>trails.delete(alertId));
  return promise;
}
export async function saveAlertReview(alert, review) {
  const errors=validateReview(review);if(errors.length)throw Object.assign(new Error(errors.join(' ')),{code:'data/invalid-review'});
  const timestamp=new Date().toISOString();
  const actor=DEMO_MODE?'demo:analyst':(await withTimeout(requireSession())).uid;
  const patch=reviewPatch(review,actor,timestamp),saved={...patch,disposition:patch.disposition||''};
  const log={id:crypto.randomUUID(),timestamp,alertId:alert.id,transactionId:alert.transactionId,action:'Analyst review recorded',actor,decision:alert.decision,detail:`${review.status}: ${review.note.trim()}`};
  setDataStatus('alert review write',{state:'loading',path:DATA_PATHS.alerts,mode:DEMO_MODE?'demo':'firebase',error:null});
  try {
  if(DEMO_MODE) {
    // Demo reviews live in the encrypted case workspace and its hash-chained audit trail.
    const state=loadWorkspace();state.alertReviews.reviews[alert.id]=saved;saveWorkspace(state,'Analyst review recorded',`${alert.id}: ${review.status}${review.disposition?` (${review.disposition.replaceAll('_',' ')})`:''}: ${review.note.trim()}`);
  } else {
    const key=push(ref(db,DATA_PATHS.audit)).key;
    const changes={};for(const [field,value]of Object.entries(patch))changes[`${DATA_PATHS.alerts}/${alert.firebaseKey}/${field}`]=value;
    changes[`${DATA_PATHS.audit}/${key}`]={...log,id:key};
    await withTimeout(update(ref(db),changes));
  }
  setDataStatus('alert review write',{state:'ready',lastSuccess:timestamp,error:null});
  } catch(error) { setDataStatus('alert review write',{state:'error',error:dataErrorCode(error,'data/write-failed')});throw error; }
  cache.delete('alerts');cache.delete('audit');
  return {...alert,...saved};
}
export function subscribeToUpdates(resource,callback) {
  if(DEMO_MODE)return()=>{};
  let cancelled=false,unsubscribe=()=>{},initial=true,seen=new Set();
  withTimeout(requireSession()).then(()=>{
    if(cancelled)return;
    unsubscribe=onValue(dbQuery(ref(db,DATA_PATHS[resource]||resource),limitToLast(READ_LIMIT)),snapshot=>{
      const current=entries(snapshot.val());
      const normalize=resource==='alerts'?normalizeAlert:resource==='transactions'?normalizeTransaction:null;
      if(!initial){
        const fresh=current.filter(([key])=>!seen.has(key));
        if(resource==='alerts')for(const[key,data]of fresh)callback({type:'new_alert',item:normalizeAlert(key,data)});
        // The listener already holds the newest records: hand them over instead of reading the path again.
        if(normalize){const items=current.map(([key,data])=>normalize(key,data));cache.set(resource,items);callback({type:'updated',items,newKeys:fresh.map(([key])=>key)});}
        else cache.delete(resource);
      }
      initial=false;seen=new Set(current.map(([key])=>key));
      setDataStatus(`${resource} subscription`,{state:'ready',path:DATA_PATHS[resource]||resource,mode:'firebase',lastSuccess:new Date().toISOString(),error:null});
    },error=>setDataStatus(`${resource} subscription`,{state:'error',error:dataErrorCode(error),mode:'firebase'}));
  }).catch(error=>{if(!cancelled)setDataStatus(`${resource} subscription`,{state:'error',error:dataErrorCode(error,'auth/session-required'),mode:'firebase'});});
  return()=>{cancelled=true;unsubscribe();};
}
export async function checkDataConnection() {
  clearDataCache();
  await Promise.allSettled([getAlerts(),getTransactions(),getAuditLogs()]);
}
