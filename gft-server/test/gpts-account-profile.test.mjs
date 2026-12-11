import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { installGptsAccountProfile } from '../src/gpts-account-profile.js';

test('GPTS account view and statement are authenticated and scoped to the signed-in customer', async () => {
  const own = '00000000-0000-4000-8000-000000000001';
  const other = '00000000-0000-4000-8000-000000000002';
  const account = { customer_id: own, account_number: 'GPTS-00000000000195', full_name: 'Test Customer', country: 'ZW', financial_verification: 'NOT_STARTED' };
  const seen = [];
  const query = async (sql, args = []) => {
    seen.push({ sql, args });
    if (sql.includes('SELECT frozen')) return { rows: [] };
    if (sql.includes('gpts_money_accounts a JOIN gpts_money_lines')) return { rows: [{ currency: 'USD', available_minor: '12500', reserved_minor: '2500' }] };
    if (sql.includes('FROM gpts_payment_receipts')) return { rows: [{ receipt_id: 'r1', transfer_id: 't1', summary: { reference: 'provider-ref' }, created_at: '2026-12-01T00:00:00.000Z' }] };
    if (sql.includes('FROM gpts_money_journals')) return { rows: [{ journal_id: 'j1', transfer_id: 't1', kind: 'FUNDING', currency: 'USD', balance_bucket: 'AVAILABLE', customer_movement_minor: '-12500' }] };
    throw Error('Unexpected profile query: ' + sql);
  };
  const app = express();
  installGptsAccountProfile(app, { engine: { ensure: async () => {} }, query,
    getCustomer: async req => req.get('x-customer') === 'own' ? account : req.get('x-customer') === 'other' ? { ...account, customer_id: other } : null });
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/gpts-payments/customer/account`;
  try {
    const denied = await fetch(base); assert.equal(denied.status, 401);
    const response = await fetch(base, { headers: { 'x-customer': 'own' } });
    assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const data = await response.json();
    assert.equal(data.account.number, account.account_number);
    assert.equal(data.account.numberType, 'GPTS_INTERNAL_REFERENCE');
    assert.equal(data.account.canReceiveExternalDeposits, false);
    assert.deepEqual(data.card, { design: 'GRAPHITE_CIRCUIT', status: 'AWAITING_ISSUER', issued: false, network: null, lastFour: null, expiry: null, canIssue: false });
    assert.equal(data.balances[0].available_minor, '12500');
    assert.equal(data.receipts[0].summary.reference, 'provider-ref');

    const statement = await fetch(base + '/statement?from=2026-12-01&to=2026-12-10', { headers: { 'x-customer': 'own' } });
    assert.equal(statement.status, 200); assert.equal((await statement.json()).rows.length, 1);
    const statementQuery = seen.findLast(item => item.sql.includes('FROM gpts_money_journals'));
    assert.equal(statementQuery.args[0], own);
    assert.equal(statementQuery.args[1], '2026-12-01');
    assert.equal(statementQuery.args[2], '2026-12-10');
    assert.equal((await fetch(base + '/statement?from=2026-12-11&to=2026-12-10', { headers: { 'x-customer': 'own' } })).status, 400);
    assert.ok(seen.filter(item => item.args[0] === own).length > 0);
    assert.ok(!seen.some(item => item.args.includes(other)), 'profile data is never queried for a different customer');
  } finally { await new Promise(resolve => server.close(resolve)); }
});
