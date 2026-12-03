import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTrail, shortAccount, estimateSent, TRAIL_SIDE_MAX } from '../src/lib/moneyTrail.js';

const alert = { id: 'al_1', firebaseKey: 'k7-h0000123', transactionId: 'tx-own', suspiciousAccount: 'S', riskScore: 0.96, severity: 'high' };
const pay = (id, fromAccount, toAccount, amount = 100, currency = 'USD') => ({ id, fromAccount, toAccount, amount, currency });

test('the flagged payment sits in the middle, payers of the sender on the left, payees of the receiver on the right', () => {
  const trail = buildTrail(alert, [pay('tx-own', 'S', 'R', 900), pay('a', 'P1', 'S', 300), pay('b', 'P2', 'S', 500), pay('c', 'R', 'Q1', 400)]);
  assert.equal(trail.sender, 'S'); assert.equal(trail.receiver, 'R'); assert.equal(trail.flagged, 'sender');
  assert.deepEqual(trail.payment, { amount: 900, currency: 'USD', timestamp: undefined });
  assert.deepEqual(trail.inflow.map(p => p.account), ['P2', 'P1']);   // largest first
  assert.deepEqual(trail.outflow.map(p => p.account), ['Q1']);
  assert.equal(trail.accounts, 5); assert.equal(trail.payments, 4); assert.equal(trail.loops, 0);
});

test('repeat payers are one account with their payments counted; mixed currencies drop the total', () => {
  const trail = buildTrail(alert, [pay('tx-own', 'S', 'R'), pay('a', 'P1', 'S', 100), pay('b', 'P1', 'S', 50), pay('c', 'P2', 'S', 10, 'USD'), pay('d', 'P2', 'S', 10, 'EUR')]);
  assert.deepEqual(trail.inflow.find(p => p.account === 'P1'), { account: 'P1', amount: 150, currency: 'USD', count: 2 });
  assert.equal(trail.inflow.find(p => p.account === 'P2').amount, null);
});

test('money that comes back is marked as a loop and drawn once', () => {
  const trail = buildTrail(alert, [pay('tx-own', 'S', 'R'), pay('a', 'P1', 'S'), pay('b', 'R', 'P1'), pay('c', 'R', 'S')]);
  assert.equal(trail.inflow.length, 1); assert.equal(trail.inflow[0].loop, true);
  assert.equal(trail.outflow.length, 0); assert.equal(trail.loops, 2);
});

test('each side shows at most four accounts and counts the rest', () => {
  const payers = Array.from({ length: 7 }, (_, i) => pay(`p${i}`, `P${i}`, 'S', 100 + i));
  const trail = buildTrail(alert, [pay('tx-own', 'S', 'R'), ...payers]);
  assert.equal(trail.inflow.length, TRAIL_SIDE_MAX); assert.equal(trail.moreIn, 3);
});

test('without its own payment (stored under an earlier alert) the receiver is found from the payments around it', () => {
  const trail = buildTrail(alert, [pay('a', 'P1', 'S'), pay('b', 'R', 'Q1'), pay('c', 'R', 'Q2')]);
  assert.equal(trail.sender, 'S'); assert.equal(trail.receiver, 'R'); assert.equal(trail.payment, null);
  assert.deepEqual(trail.outflow.map(p => p.account).sort(), ['Q1', 'Q2']);
});

test('payments with missing or identical accounts are ignored, and no alert means no trail', () => {
  const trail = buildTrail(alert, [pay('tx-own', 'S', 'R'), pay('a', 'Not supplied', 'S'), pay('b', 'S', 'S'), null]);
  assert.equal(trail.inflow.length, 0); assert.equal(trail.payments, 1);
  assert.equal(buildTrail(null, []), null);
  assert.equal(buildTrail({ ...alert, suspiciousAccount: 'Not supplied' }, []), null);
});

test('account labels keep the account part and cut long ones from the left', () => {
  assert.equal(shortAccount('16975:80634E1EEF'), '80634E1EEF');
  assert.equal(shortAccount('ACC-1234567890123'), '…567890123');
  assert.equal(shortAccount(''), '');
});

test('the live count runs ahead at K7’s speed for at most 1.5 s and never past the total', () => {
  const k7 = { state: 'running', sent: 1000, total: 1200, speed: 100 };
  assert.equal(estimateSent(k7, 0), 1000);
  assert.equal(estimateSent(k7, 500), 1050);
  assert.equal(estimateSent(k7, 10000), 1150);
  assert.equal(estimateSent({ ...k7, sent: 1190 }, 1000), 1200);
  assert.equal(estimateSent({ ...k7, state: 'paused' }, 1000), 1000);
});
