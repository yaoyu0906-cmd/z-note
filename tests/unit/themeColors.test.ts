import { test } from "node:test";
import assert from "node:assert/strict";
import { CATPPUCCIN_MOCHA_COLORS } from "@/lib/editor/catppuccinMocha";
import { LIGHT_THEME_COLORS, paintElement, shownColor, storedColor } from "@/lib/editor/themeColors";
import { hexToHsv, hsvToHex, parseHex } from "@/lib/editor/hsv";
import { createBoxElement, createPathElement, DEFAULT_STYLE } from "@/lib/canvas/elementFactory";

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test("every default color stands out (3:1) on the page in its theme", () => {
  assert.equal(LIGHT_THEME_COLORS.length, CATPPUCCIN_MOCHA_COLORS.length);
  LIGHT_THEME_COLORS.forEach((c) => assert.ok(contrast(c.hex, "#fafaf8") >= 3, `${c.name} light ${contrast(c.hex, "#fafaf8").toFixed(2)}`));
  CATPPUCCIN_MOCHA_COLORS.forEach((c) => assert.ok(contrast(c.hex, "#17181b") >= 3, `${c.name} dark`));
  assert.equal(new Set(LIGHT_THEME_COLORS.map((c) => c.hex)).size, LIGHT_THEME_COLORS.length);
});

test("default colors follow the theme; custom colors never change", () => {
  const mauve = CATPPUCCIN_MOCHA_COLORS[3].hex;
  assert.equal(shownColor(mauve, false), mauve);
  assert.equal(shownColor(mauve, true), LIGHT_THEME_COLORS[3].hex);
  assert.equal(shownColor("#123456", true), "#123456");
  assert.equal(shownColor("transparent", true), "transparent");
});

test("a default color picked in the light theme is saved as the same default color", () => {
  assert.equal(storedColor(LIGHT_THEME_COLORS[3].hex.toUpperCase(), true), CATPPUCCIN_MOCHA_COLORS[3].hex);
  assert.equal(storedColor("#123456", true), "#123456");
  assert.equal(storedColor(LIGHT_THEME_COLORS[3].hex, false), LIGHT_THEME_COLORS[3].hex);
});

test("painting never changes the saved element, and sticky notes keep their paper color", () => {
  const line = createPathElement("arrow", { x: 0, y: 0 }, DEFAULT_STYLE);
  const copy = structuredClone(line);
  assert.equal(paintElement(line, true).strokeColor, LIGHT_THEME_COLORS[3].hex);
  assert.deepEqual(line, copy);
  assert.equal(paintElement(line, false), line);
  const sticky = createBoxElement("sticky", { x: 0, y: 0 }, DEFAULT_STYLE)!;
  const painted = paintElement(sticky, true);
  assert.equal(painted.fillColor, sticky.fillColor);
  assert.ok(contrast(painted.strokeColor, painted.fillColor) >= 3);
  const table = paintElement(createBoxElement("table", { x: 0, y: 0 }, DEFAULT_STYLE)!, true);
  assert.equal(table.type === "table" && table.textColor, LIGHT_THEME_COLORS[3].hex);
});

test("colors survive the trip through the picker", () => {
  for (const hex of ["#000000", "#ffffff", "#cba6f7", "#7f7f7f", "#ff0000", "#0102fe", ...LIGHT_THEME_COLORS.map((c) => c.hex)]) {
    assert.equal(hsvToHex(hexToHsv(hex)), hex);
  }
  assert.equal(parseHex(" CBA6F7 "), "#cba6f7");
  assert.equal(parseHex("#abc"), "#aabbcc");
  assert.equal(parseHex("#abcd"), null);
  assert.equal(parseHex("purple"), null);
});
