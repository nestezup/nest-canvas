import { createContext, useContext } from "react";
import type { FontEntry } from "./types";

export function cssFamilyOf(entry: FontEntry): string {
  return entry.kind === "stack" ? entry.family : `'${entry.family}'`;
}

export function makeFontResolver(fonts: FontEntry[]) {
  const byId = new Map(fonts.map((f) => [f.id, f]));
  return (id?: string): string | undefined => {
    if (!id) return undefined;
    const entry = byId.get(id);
    return entry ? cssFamilyOf(entry) : undefined;
  };
}

export const FontResolverContext = createContext<(id?: string) => string | undefined>(
  () => undefined
);

export function useFontResolver() {
  return useContext(FontResolverContext);
}
