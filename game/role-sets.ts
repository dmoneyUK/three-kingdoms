/** Standard role distribution indexed by the number of seated players. */
export const STANDARD_ROLE_SETS: Readonly<Record<number, readonly string[]>> = Object.freeze({
  4: Object.freeze(["Lord", "Loyalist", "Rebel", "Renegade"]),
  5: Object.freeze(["Lord", "Loyalist", "Rebel", "Rebel", "Renegade"]),
  6: Object.freeze(["Lord", "Loyalist", "Rebel", "Rebel", "Rebel", "Renegade"]),
  7: Object.freeze(["Lord", "Loyalist", "Loyalist", "Rebel", "Rebel", "Rebel", "Renegade"]),
  8: Object.freeze(["Lord", "Loyalist", "Loyalist", "Rebel", "Rebel", "Rebel", "Rebel", "Renegade"]),
});
