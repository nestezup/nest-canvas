export const COLOR_PRESETS: Record<string, string> = {
  "1": "#e03e3e",
  "2": "#d09035",
  "3": "#d0a023",
  "4": "#448361",
  "5": "#3ea7d3",
  "6": "#9063d2",
};

export function colorOf(c?: string): string | undefined {
  if (!c) return undefined;
  if (COLOR_PRESETS[c]) return COLOR_PRESETS[c];
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c;
  return undefined;
}

export function cardTint(c?: string): string | undefined {
  const hex = colorOf(c);
  return hex ? `${hex}1f` : undefined;
}
