import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGptsAccountNumber, validGptsAccountNumber, openGptsAccount } from '../src/gpts-account-reference.js';

test('generated GPTS internal references have a valid 14-digit mod-97 body', () => {
  for (let index = 0; index < 500; index++) {
    const value = makeGptsAccountNumber();
    assert.match(value, /^GPTS-\d{14}$/);
    assert.equal(validGptsAccountNumber(value), true);
  }
  assert.equal(validGptsAccountNumber('GPTS-00000000000000'), false);
  assert.equal(validGptsAccountNumber('GB29NWBK60161331926819'), false);
});

test('account assignment retries collisions and returns an existing permanent reference', async () => {
  const customerId = '00000000-0000-4000-8000-000000000001';
  const occupied = 'GPTS-00000000000195';
  const existing = 'GPTS-00000000000292';
  const accounts = [{ customer_id: 'another-customer', account_number: occupied }];
  const events = [];
  const candidates = [occupied, existing, 'GPTS-00000000000389'];
  const query = async (sql, args) => {
    if (sql.startsWith('INSERT INTO gpts_client_accounts')) {
      if (accounts.some(row => row.customer_id === args[0] || row.account_number === args[1])) return { rows: [] };
      accounts.push({ customer_id: args[0], account_number: args[1] });
      return { rows: [{ account_number: args[1] }] };
    }
    if (sql.startsWith('SELECT account_number')) return { rows: accounts.filter(row => row.customer_id === args[0]) };
    if (sql.startsWith('INSERT INTO gpts_customer_events')) { events.push(args); return { rows: [] }; }
    throw Error('Unexpected account reference SQL: ' + sql);
  };
  let index = 0;
  const generate = () => candidates[index++];
  assert.equal(await openGptsAccount({ query }, customerId, generate), existing);
  assert.equal(await openGptsAccount({ query }, customerId, generate), existing);
  assert.equal(accounts.filter(row => row.customer_id === customerId).length, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0][2], 'ACCOUNT_REFERENCE_ASSIGNED');
});
