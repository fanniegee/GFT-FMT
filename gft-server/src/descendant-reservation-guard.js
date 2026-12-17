// Enforce reserved identity ownership without publishing child IDs to anonymous callers.
const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toUpperCase();
export async function lockDescendantReservations(run) {
  await run('SELECT pg_advisory_xact_lock(hashtext($1))', ['gft-descendant-reservations']);
}
export async function requireDescendantClaim(record, run, { claimedSystemId = null, lock = false } = {}) {
  if (lock) await lockDescendantReservations(run);
  const name = normalize(record.fullName), parentName = normalize(record.parentName), grandparentName=normalize(record.grandparentName);
  const parentId = String(record.parentId || record.parentSystemId || record.parent_system_id || '').trim();
  const relationship = normalize(record.parentRelationship || record.parent_relationship);
  if (!name || (!parentName && !parentId)) return;
  const result = await run(`SELECT child.member_id, child.system_id
    FROM beneficiary_family_members child
    LEFT JOIN family_people parent ON parent.system_id=child.parent_system_id
    LEFT JOIN beneficiary_family_members personal ON personal.member_id=child.parent_member_id
    LEFT JOIN family_people selected_parent ON selected_parent.system_id=COALESCE(personal.system_id,parent.system_id)
    LEFT JOIN family_people selected_grandparent ON selected_grandparent.system_id=selected_parent.parent_system_id
    WHERE child.member_type='DESCENDANT'
      AND REGEXP_REPLACE(UPPER(TRIM(child.full_name)), '[[:space:]]+', ' ', 'g')=$1
      AND (($3<>'' AND COALESCE(personal.system_id,parent.system_id)= $3)
        OR ($3='' AND $2<>'' AND REGEXP_REPLACE(UPPER(TRIM(COALESCE(personal.full_name,parent.full_name,''))), '[[:space:]]+', ' ', 'g')=$2
          AND ($4='' OR REGEXP_REPLACE(UPPER(TRIM(COALESCE(selected_grandparent.full_name,''))), '[[:space:]]+', ' ', 'g')=$4)
          AND ($5='' OR ($5='FATHER' AND UPPER(TRIM(COALESCE(selected_parent.gender,''))) IN ('M','MALE'))
            OR ($5='MOTHER' AND UPPER(TRIM(COALESCE(selected_parent.gender,''))) IN ('F','FEMALE')))))
      AND NOT EXISTS(SELECT 1 FROM family_people f WHERE f.system_id=child.system_id)
    ORDER BY child.system_id ${lock ? 'FOR UPDATE OF child' : ''}`, [name,parentName,parentId,grandparentName,relationship]);
  if (!result.rows.length) return;
  if (result.rows.length === 1 && claimedSystemId && result.rows[0].system_id === claimedSystemId) return;
  const error = new Error('A reserved child record matches these family details. Registration must use the reserved GFT ID and a valid private code issued by the verified parent. Ask your parent to open My Direct Lineage and issue a code. If details conflict, contact Trust Admin; do not apply for another ID.');
  error.code = 'REGISTRATION_RESERVATION_CLAIM_REQUIRED'; error.httpStatus = 409;
  throw error;
}
