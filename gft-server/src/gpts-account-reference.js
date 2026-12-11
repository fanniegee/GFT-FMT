import {randomInt,randomUUID} from 'node:crypto';
export function makeGptsAccountNumber(){
  const digits=Array.from({length:12},()=>String(randomInt(10))).join('');
  // Pick two check digits so the 14-digit numeric body passes mod-97 == 1.
  // The numeric suffix is an internal GPTS reference, not an IBAN.
  const remainder=(BigInt(digits)*100n)%97n;
  const check=(1n+97n-remainder)%97n;
  return 'GPTS-'+digits+String(check).padStart(2,'0');
}
export function validGptsAccountNumber(value){return /^GPTS-\d{14}$/.test(value)&&BigInt(value.slice(5))%97n===1n;}
export const gptsAccountSchema=`
 CREATE TABLE IF NOT EXISTS gpts_client_accounts(
  customer_id UUID PRIMARY KEY REFERENCES gpts_customers(customer_id),
  account_number TEXT NOT NULL UNIQUE CHECK(account_number ~ '^GPTS-[0-9]{14}$' AND MOD(SUBSTRING(account_number FROM 6)::numeric,97)=1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
 );
 CREATE OR REPLACE FUNCTION gpts_account_reference_guard() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN RAISE EXCEPTION 'GPTS account references are permanent'; END $$;
 DROP TRIGGER IF EXISTS gpts_account_reference_immutable ON gpts_client_accounts;
 CREATE TRIGGER gpts_account_reference_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON gpts_client_accounts
 FOR EACH STATEMENT EXECUTE FUNCTION gpts_account_reference_guard();`;
export async function openGptsAccount(client,customerId,generate=makeGptsAccountNumber){
 for(let attempt=0;attempt<8;attempt++){
  const candidate=generate();if(!validGptsAccountNumber(candidate))throw Error('Invalid GPTS account generator');
  const inserted=await client.query('INSERT INTO gpts_client_accounts(customer_id,account_number) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING account_number',[customerId,candidate]);
  if(inserted.rows.length){
   await client.query('INSERT INTO gpts_customer_events(event_id,customer_id,action) VALUES($1,$2,$3)',[randomUUID(),customerId,'ACCOUNT_REFERENCE_ASSIGNED']);
   return inserted.rows[0].account_number;
  }
  const existing=await client.query('SELECT account_number FROM gpts_client_accounts WHERE customer_id=$1',[customerId]);
  if(existing.rows.length)return existing.rows[0].account_number;
 }
 throw Error('Unable to allocate a unique GPTS account reference');
}
