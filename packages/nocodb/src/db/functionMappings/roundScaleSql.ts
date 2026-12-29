// Scale on an exact decimal before CEIL/FLOOR. POWER(10, n) is
// double precision, so 1.1 * 100 becomes 110.00000000000001 and
// 4.35 * 100 becomes 434.99999999999994.
export const roundScaledValueSql = (
  fn: 'CEIL' | 'FLOOR',
  valueSql: string,
  precisionSql: string,
  dialect: 'pg' | 'mysql' | 'sqlite',
) => {
  if (dialect === 'sqlite') {
    // CAST(... AS DECIMAL) is still a float. 15 significant digits is the
    // exact decimal a REAL can represent.
    const scaled = `CAST(printf('%.15g', (${valueSql}) * POWER(10, ${precisionSql})) AS REAL)`;
    return `(${fn}(${scaled}) / POWER(10, ${precisionSql}))`;
  }

  const value =
    dialect === 'pg'
      ? `(${valueSql})::numeric`
      : `CAST((${valueSql}) AS DECIMAL(65, 30))`;
  // MySQL's POWER() is a double even with a decimal base, so repeat the
  // multiplication. Both stop at 30, the decimal scale used above.
  const bounded = `LEAST(GREATEST(${precisionSql}, 0), 30)`;
  const scale =
    dialect === 'pg'
      ? `POWER(10::numeric, ${bounded})`
      : `(WITH RECURSIVE nc_round_scale AS (
          SELECT 0 AS i, CAST(1 AS DECIMAL(65, 30)) AS scale
          UNION ALL
          SELECT i + 1, scale * CAST(10 AS DECIMAL(65, 30))
          FROM nc_round_scale
          WHERE i < ${bounded}
        ) SELECT scale FROM nc_round_scale ORDER BY i DESC LIMIT 1)`;
  return `(${fn}(${value} * ${scale}) / ${scale})`;
};
