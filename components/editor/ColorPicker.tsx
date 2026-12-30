"use client";

import { Dialog, Button } from "@/components/ui";
import { CustomColorPanel } from "@/components/editor/CustomColorPanel";
import { CATPPUCCIN_MOCHA_COLORS } from "@/lib/editor/catppuccinMocha";

interface ColorPickerProps {
  open: boolean;
  onClose: () => void;
  currentColor?: string | null;
  onSelect: (hex: string) => void;
  onClear: () => void;
}

export function ColorPicker({ open, onClose, currentColor, onSelect, onClear }: ColorPickerProps) {
  return (
    <Dialog open={open} onClose={onClose} label="Color" placement="top" size="sm">
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-[repeat(7,1.75rem)] justify-between gap-y-2.5">
          {/* The ring sits inside the swatch, so the row keeps lining up with the square below. */}
          {CATPPUCCIN_MOCHA_COLORS.map((c) => (
            <button
              key={c.hex}
              data-tip={c.name}
              aria-label={c.name}
              onClick={() => {
                onSelect(c.hex);
                onClose();
              }}
              className={`h-7 w-7 rounded-full border transition-transform hover:scale-110 ${
                currentColor === c.hex
                  ? "border-ink dark:border-inkDark shadow-[inset_0_0_0_1px_theme(colors.ink),inset_0_0_0_3px_white] dark:shadow-[inset_0_0_0_1px_theme(colors.inkDark),inset_0_0_0_3px_theme(colors.surfaceDark)]"
                  : "border-line dark:border-lineDark"
              }`}
              style={{ backgroundColor: c.hex }}
            />
          ))}
        </div>

        <div className="border-t border-line pt-4 dark:border-lineDark">
          <CustomColorPanel
            color={currentColor}
            onApply={(hex) => {
              onSelect(hex);
              onClose();
            }}
          >
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                onClear();
                onClose();
              }}
            >
              Default
            </Button>
          </CustomColorPanel>
        </div>
      </div>
    </Dialog>
  );
}
