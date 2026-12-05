// Match the official public brand only through the company's saved catalogue link.
export async function brandCompanyWallets(query, rows) {
  if (!rows.length) return [];
  const result = await query(
    "SELECT config_value FROM configuration WHERE config_key='public_site'",
  );
  const companies = result.rows[0]?.config_value?.companies;
  const brands = new Map(
    (Array.isArray(companies) ? companies : []).map((c) => [String(c.id), c]),
  );
  return rows.map((row) => {
    const brand =
      row.public_company_id == null
        ? null
        : brands.get(String(row.public_company_id));
    return {
      ...row,
      registered_name: row.name,
      name: brand?.name || row.name,
      logo: brand?.logo || "",
      color: brand?.color || "",
      info: brand?.info || "",
    };
  });
}
