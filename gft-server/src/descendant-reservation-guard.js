// Enforce reserved identity ownership without publishing child IDs to anonymous callers.
const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toUpperCase();
export async function lockDescendantReservations(run) {
  await run('SELECT pg_advisory_xact_lock(hashtext($1))', ['gft-descendant-reservations']);
}
export async function requireDescendantClaim(record, run, { claimedSystemId = null, lock = false } = {}) {
  if (lock) await lockDescendantReservations(run);
  const name = normalize(record.fullName), parentName = normalize(record.parentName);
  const parentId = String(record.parentId || '').trim();
  if (!name || (!parentName && !parentId)) return;
  const result = await run(`SELECT child.member_id, child.system_id
    FROM beneficiary_family_members child
    LEFT JOIN family_people parent ON parent.system_id=child.parent_system_id
    LEFT JOIN beneficiary_family_members personal ON personal.member_id=child.parent_member_id
    WHERE child.member_type='DESCENDANT'
      AND REGEXP_REPLACE(UPPER(TRIM(child.full_name)), '[[:space:]]+', ' ', 'g')=$1
      AND (($2<>'' AND REGEXP_REPLACE(UPPER(TRIM(COALESCE(personal.full_name,parent.full_name,''))), '[[:space:]]+', ' ', 'g')=$2)
        OR ($3<>'' AND child.parent_member_id IS NULL AND child.parent_system_id=$3))
      AND NOT EXISTS(SELECT 1 FROM family_people f WHERE f.system_id=child.system_id)
    ORDER BY child.system_id ${lock ? 'FOR UPDATE OF child' : ''}`, [name,parentName,parentId]);
  if (!result.rows.length) return;
  if (result.rows.length === 1 && claimedSystemId && result.rows[0].system_id === claimedSystemId) return;
  const error = new Error('A reserved child record matches these family details. Registration must use the reserved GFT ID and a valid private code issued by the verified parent. Ask your parent to open My Direct Lineage and issue a code. If details conflict, contact Trust Admin; do not apply for another ID.');
  error.code = 'REGISTRATION_RESERVATION_CLAIM_REQUIRED'; error.httpStatus = 409;
  throw error;
}
