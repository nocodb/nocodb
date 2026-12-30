// Scale before CEIL/FLOOR. POWER(10, n) is double precision, so
// 1.1 * 100 becomes 110.00000000000001 and 4.35 * 100 becomes
// 434.99999999999994. Dialects that cannot share this SQL stay in
// their own mapping: MySQL decimals are 65 digits, Databricks stops
// at 38, and SQLite DECIMAL is still a float.
export const roundScaledValueSql = (
  fn: 'CEIL' | 'FLOOR',
  valueSql: string,
  precisionSql: string,
  dialect: 'pg' | 'mysql' | 'sqlite',
) => {
  if (dialect === 'sqlite') {
    // printf('%.15g', NULL) is 0, so an empty value stays NULL.
    // 15 significant digits is the exact decimal a REAL can represent.
    const scaled = `CASE WHEN (${valueSql}) IS NOT NULL THEN CAST(printf('%.15g', (${valueSql}) * POWER(10, ${precisionSql})) AS REAL) END`;
    return `(${fn}(${scaled}) / POWER(10, ${precisionSql}))`;
  }
  if (dialect === 'mysql') {
    // Divide by the double power, not the decimal scale: decimal
    // division only keeps 4 extra places. Casting the power keeps a
    // negative precision (ROUNDUP(1250, -2) is 1300).
    const value = `CAST((${valueSql}) AS DECIMAL(65, 30))`;
    const scale = `CAST(POWER(10, ${precisionSql}) AS DECIMAL(65, 30))`;
    return `(${fn}(${value} * ${scale}) / POWER(10, ${precisionSql}))`;
  }
  // Cast n as well: POWER(10::numeric, double) is still double precision,
  // which turns 4.35 * 100 into 434.99999999999994 and ignores a negative
  // precision. ::double precision is the type the formula returned before.
  const value = `(${valueSql})::numeric`;
  const scale = `POWER(10::numeric, (${precisionSql})::numeric)`;
  return `((${fn}(${value} * ${scale}) / ${scale})::double precision)`;
};
