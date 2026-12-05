export type MermaidTheme = {
  id: string;
  name: string;
  dark?: boolean;
  vars: Record<string, string>;
};

export const MERMAID_THEMES: MermaidTheme[] = [
  { id: "default", name: "기본", vars: {} },
  {
    id: "forest",
    name: "숲",
    vars: {
      "--pele-bg": "#f5f9f2",
      "--pele-fg": "#1b3a24",
      "--pele-muted": "#5a7a63",
      "--pele-line": "#3e7a52",
      "--pele-surface": "#e3f0e4",
      "--pele-surface-alt": "#d2e8d6",
      "--pele-border": "#7fb38c",
      "--pele-accent": "#2f9e44",
    },
  },
  {
    id: "sunset",
    name: "노을",
    vars: {
      "--pele-bg": "#fff7ef",
      "--pele-fg": "#4a2410",
      "--pele-muted": "#9a6a4a",
      "--pele-line": "#b45309",
      "--pele-surface": "#ffe8d6",
      "--pele-surface-alt": "#ffd9bf",
      "--pele-border": "#e8a87c",
      "--pele-accent": "#e8590c",
    },
  },
  {
    id: "pastel",
    name: "파스텔",
    vars: {
      "--pele-bg": "#fdfaff",
      "--pele-fg": "#3b2a4a",
      "--pele-muted": "#8a7a9a",
      "--pele-line": "#7c5cbf",
      "--pele-surface": "#f3ebff",
      "--pele-surface-alt": "#e9dcff",
      "--pele-border": "#c4aef0",
      "--pele-accent": "#9775fa",
    },
  },
  {
    id: "paper",
    name: "종이",
    vars: {
      "--pele-bg": "#faf7f0",
      "--pele-fg": "#2b2b2b",
      "--pele-muted": "#77726a",
      "--pele-line": "#444444",
      "--pele-surface": "#f1ece0",
      "--pele-surface-alt": "#e7e0d0",
      "--pele-border": "#b8ae98",
      "--pele-accent": "#8a6d3b",
    },
  },
  {
    id: "mono",
    name: "모노",
    vars: {
      "--pele-bg": "#ffffff",
      "--pele-fg": "#111111",
      "--pele-muted": "#888888",
      "--pele-line": "#111111",
      "--pele-surface": "#f5f5f5",
      "--pele-surface-alt": "#eeeeee",
      "--pele-border": "#999999",
      "--pele-accent": "#111111",
    },
  },
  {
    id: "dark",
    name: "다크",
    dark: true,
    vars: {
      "--pele-bg": "#17181c",
      "--pele-fg": "#e8e6e3",
      "--pele-muted": "#9aa0a6",
      "--pele-line": "#c9c7c2",
      "--pele-surface": "#24262c",
      "--pele-surface-alt": "#2e3138",
      "--pele-border": "#4a4f58",
      "--pele-accent": "#4dabf7",
    },
  },
  {
    id: "blueprint",
    name: "블루프린트",
    dark: true,
    vars: {
      "--pele-bg": "#0f2a43",
      "--pele-fg": "#dbeafe",
      "--pele-muted": "#93b4d4",
      "--pele-line": "#bcd7f0",
      "--pele-surface": "#16374f",
      "--pele-surface-alt": "#1d4260",
      "--pele-border": "#3e6c94",
      "--pele-accent": "#74c0fc",
    },
  },
];

export const DEFAULT_THEME_ID = "default";

export function getTheme(id?: string): MermaidTheme {
  return MERMAID_THEMES.find((t) => t.id === id) ?? MERMAID_THEMES[0];
}

export function themeVarsStyle(id?: string): Record<string, string> {
  return getTheme(id).vars;
}

export function themeCardColors(id?: string): {
  color?: string;
  cardBg?: string;
  cardFg?: string;
} {
  const theme = getTheme(id);
  if (theme.id === DEFAULT_THEME_ID) return {};
  return {
    color: theme.vars["--pele-accent"],
    cardBg: theme.vars["--pele-surface"],
    cardFg: theme.dark ? theme.vars["--pele-fg"] : undefined,
  };
}
