// Színsegéd: sötét hátterű, nagy kontrasztú témánál a mérések sötét színei világosabbra váltanak.

/** A „#rrggbb” színt a fehér felé keveri (amount 0 = változatlan, 1 = fehér). Hibás bemenetet változatlanul ad vissza. */
export function liftColor(hex: string, amount: number): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex) || !(amount > 0)) return hex;
  const a = Math.min(1, amount);
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * a);
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}
