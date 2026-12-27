import type { CanvasElement } from "@/lib/canvas/types";
import { CATPPUCCIN_MOCHA_COLORS } from "@/lib/editor/catppuccinMocha";

/**
 * The default colors as the light theme shows them. Same names and order as
 * CATPPUCCIN_MOCHA_COLORS: Catppuccin's own light palette (Latte), with the
 * paler ones darkened until each stands out 3:1 from the page.
 *
 * Files always hold the dark-theme (Mocha) color. It's only swapped when it's
 * drawn, so a board stays readable when the theme changes, and for someone
 * else who has it open in the other theme. Custom colors are never touched.
 */
export const LIGHT_THEME_COLORS = [
  { name: "Rosewater", hex: "#c2796a" },
  { name: "Flamingo", hex: "#cf7070" },
  { name: "Pink", hex: "#ce68b3" },
  { name: "Mauve", hex: "#8839ef" },
  { name: "Red", hex: "#d20f39" },
  { name: "Maroon", hex: "#e64553" },
  { name: "Peach", hex: "#ef5e0a" },
  { name: "Yellow", hex: "#c37c19" },
  { name: "Green", hex: "#409f2b" },
  { name: "Teal", hex: "#179299" },
  { name: "Sky", hex: "#0496d0" },
  { name: "Sapphire", hex: "#1f99af" },
  { name: "Blue", hex: "#1e66f5" },
  { name: "Lavender", hex: "#6f83f5" },
] as const;

const TO_LIGHT = new Map<string, string>(CATPPUCCIN_MOCHA_COLORS.map((c, i) => [c.hex, LIGHT_THEME_COLORS[i].hex]));
const FROM_LIGHT = new Map<string, string>(CATPPUCCIN_MOCHA_COLORS.map((c, i) => [LIGHT_THEME_COLORS[i].hex, c.hex]));

/** How a saved color looks in the current theme. */
export function shownColor(color: string, light: boolean): string {
  return (light && TO_LIGHT.get(color.toLowerCase())) || color;
}

/** The color to save for one picked in the current theme. */
export function storedColor(color: string, light: boolean): string {
  return (light && FROM_LIGHT.get(color.toLowerCase())) || color;
}

/** A canvas element as drawn in the current theme. Sticky notes keep their
 *  pale paper color: it's a background for their text, not a line. */
export function paintElement(el: CanvasElement, light: boolean): CanvasElement {
  if (!light) return el;
  const painted = {
    ...el,
    strokeColor: shownColor(el.strokeColor, light),
    fillColor: el.type === "sticky" ? el.fillColor : shownColor(el.fillColor, light),
  };
  return painted.type === "table" ? { ...painted, textColor: shownColor(painted.textColor, light) } : painted;
}
