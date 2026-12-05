export type CanvasNode = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  text?: string;
  url?: string;
  label?: string;
  [key: string]: unknown;
};

export type CanvasEdge = {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide?: string;
  toSide?: string;
  label?: string;
  color?: string;
  [key: string]: unknown;
};

export type Scene = {
  nodes?: CanvasNode[];
  edges?: CanvasEdge[];
  [key: string]: unknown;
};

export type DocMeta = {
  id: string;
  name: string;
  nodeCount: number;
  updatedAt: string;
};

export type FontEntry = {
  id: string;
  kind: "stack" | "file";
  family: string;
  displayName: string;
  file?: string;
};
