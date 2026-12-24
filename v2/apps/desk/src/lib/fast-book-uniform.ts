/**
 * Uniform party EP rate is only for a multi-room party whose rooms are not
 * all the same category. One-room and same-type parties keep card rates.
 */
export function fastBookAllowsUniformPartyRate(
  lines: ReadonlyArray<{ typeCode: string }>,
): boolean {
  if (lines.length < 2) return false;
  const types = new Set(
    lines.map((line) => line.typeCode.trim().toLowerCase()).filter(Boolean),
  );
  return types.size >= 2;
}
