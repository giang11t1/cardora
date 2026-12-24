import { z } from "zod";
import { createStore } from "zustand/vanilla";
import { immer } from "zustand/middleware/immer";
import type { WeddingData } from "./wedding";
import { formatWeddingDate } from "./wedding.ts";
import { animationSchema } from "../config/animation-presets.ts";
import { textFontIds } from "./text-fonts.ts";

export const artworkSchema = z.object({
  version: z.literal(1),
  background: z.string().regex(/^#[\da-f]{6}$/i),
  photo: z.enum(["/images/couple.jpg", "/images/wedding-hero.jpg", "/images/flowers.jpg"]),
  layers: z.array(z.object({
    id: z.string().min(1).max(80),
    label: z.string().min(1).max(80),
    text: z.string().trim().min(1).max(160),
    binding: z.enum(["groom", "bride", "date", "headline", "none"]),
    x: z.number().min(0).max(340),
    y: z.number().min(0).max(540),
    width: z.number().min(60).max(340),
    size: z.number().min(12).max(64),
    rotation: z.number().min(-180).max(180),
    color: z.string().regex(/^#[\da-f]{6}$/i),
    font: z.enum(["editorial", "handwritten", "interface"]),
    fontFamily: z.enum(textFontIds).optional(),
    hidden: z.boolean(),
    animation: animationSchema.optional(),
  })).min(1).max(20),
}).refine((doc) => new Set(doc.layers.map((layer) => layer.id)).size === doc.layers.length, { message: "Các lớp thiệp phải có mã riêng." });
export const savedArtworkSchema = artworkSchema.nullable();
export type Artwork = z.infer<typeof artworkSchema>;
export type ArtworkLayer = Artwork["layers"][number];

export function createArtwork(): Artwork {
  return {
    version: 1,
    background: "#FFF9F5",
    photo: "/images/wedding-hero.jpg",
    layers: [
      { id: "invitation", label: "Lời mời", text: "Trân trọng kính mời", binding: "none", x: 55, y: 35, width: 250, size: 13, rotation: 0, color: "#792E3D", font: "interface", hidden: false },
      { id: "groom", label: "Tên chú rể", text: "Tên chú rể", binding: "groom", x: 30, y: 70, width: 300, size: 42, rotation: 0, color: "#792E3D", font: "handwritten", hidden: false },
      { id: "bride", label: "Tên cô dâu", text: "Tên cô dâu", binding: "bride", x: 30, y: 125, width: 300, size: 42, rotation: 0, color: "#792E3D", font: "handwritten", hidden: false },
      { id: "date", label: "Ngày chung đôi", text: "Ngày chung đôi", binding: "date", x: 45, y: 465, width: 270, size: 17, rotation: 0, color: "#792E3D", font: "editorial", hidden: false },
      { id: "headline", label: "Lời hẹn", text: "Lời hẹn", binding: "headline", x: 35, y: 510, width: 290, size: 13, rotation: 0, color: "#5b4548", font: "interface", hidden: false },
    ],
  };
}

interface AtelierState {
  document: Artwork;
  selected: string | null;
  past: Artwork[];
  future: Artwork[];
  updateLayer: (id: string, patch: Partial<ArtworkLayer>) => void;
  reorder: (active: string, over: string) => void;
  setBackground: (color: string) => void;
  setPhoto: (photo: Artwork["photo"]) => void;
  addText: () => void;
  select: (id: string | null) => void;
  undo: () => void;
  redo: () => void;
  load: (document: Artwork) => void;
}

export function createAtelierStore(initial: Artwork) {
  const remember = (state: AtelierState) => {
    state.past.push(state.document);
    if (state.past.length > 30) state.past.shift();
    state.future = [];
  };
  return createStore<AtelierState>()(immer((set) => ({
    document: initial, selected: initial.layers[1]?.id ?? null, past: [], future: [],
    select: (selected) => set({ selected }),
    updateLayer: (id, patch) => set((state) => {
      const index = state.document.layers.findIndex((layer) => layer.id === id);
      if (index === -1) return;
      remember(state);
      state.document = { ...state.document, layers: state.document.layers.map((layer, i) => i === index ? { ...layer, ...patch } : layer) };
    }),
    reorder: (active, over) => set((state) => {
      const from = state.document.layers.findIndex((layer) => layer.id === active);
      const to = state.document.layers.findIndex((layer) => layer.id === over);
      if (from < 0 || to < 0 || from === to) return;
      remember(state);
      const layers = [...state.document.layers];
      const [layer] = layers.splice(from, 1);
      layers.splice(to, 0, layer);
      state.document = { ...state.document, layers };
    }),
    setBackground: (background) => set((state) => { remember(state); state.document = { ...state.document, background }; }),
    setPhoto: (photo) => set((state) => { remember(state); state.document = { ...state.document, photo }; }),
    addText: () => set((state) => {
      if (state.document.layers.length >= 20) return;
      remember(state);
      const id = crypto.randomUUID();
      state.document = { ...state.document, layers: [...state.document.layers, { id, label: "Lời nhắn mới", text: "Một đời bên nhau", binding: "none", x: 40, y: 420, width: 280, size: 20, rotation: 0, color: "#792E3D", font: "handwritten", hidden: false }] };
      state.selected = id;
    }),
    undo: () => set((state) => {
      const previous = state.past.pop();
      if (!previous) return;
      state.future.push(state.document);
      state.document = previous;
      if (!previous.layers.some((layer) => layer.id === state.selected)) state.selected = null;
    }),
    redo: () => set((state) => {
      const next = state.future.pop();
      if (!next) return;
      state.past.push(state.document);
      state.document = next;
    }),
    load: (document) => set({ document, selected: document.layers[0]?.id ?? null, past: [], future: [] }),
  })));
}

export function artworkText(layer: ArtworkLayer, data: WeddingData) {
  if (layer.binding === "groom") return data.couple.groom.name;
  if (layer.binding === "bride") return `& ${data.couple.bride.name}`;
  if (layer.binding === "headline") return data.couple.headline;
  if (layer.binding === "date") return formatWeddingDate(data, { day: "numeric", month: "long" });
  return layer.text;
}
