import type { SegmentedControlOption } from "../../components/SegmentedControl";
import type { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import type { WeightUnit } from "./personal-tools-model";

type ThemeValue = ReturnType<typeof useTheme>["theme"];

/** 公斤 / 斤, the weight units the 我的 tools offer. */
export const UNIT_OPTIONS: SegmentedControlOption<WeightUnit>[] = [
  { label: "公斤", value: "kg" },
  { label: "斤", value: "jin" },
];

export function unitLabel(unit: WeightUnit): string {
  return unit === "kg" ? "公斤" : "斤";
}

/** A form label wrapping its input: 13/600 ink2 over the field. */
export function fieldLabelStyle(theme: ThemeValue): React.CSSProperties {
  return {
    color: theme.colors.ink2,
    display: "grid",
    ...TYPE.caption,
    fontWeight: 600,
    gap: 6,
  };
}

/** A multi-line field drawn like `Input`: card fill, strong line, 16px text. */
export function textAreaStyle(theme: ThemeValue): React.CSSProperties {
  return {
    backgroundColor: theme.colors.card,
    border: `1px solid ${theme.colors.lineStrong}`,
    borderRadius: theme.radius.control,
    color: theme.colors.ink,
    ...TYPE.row,
    minHeight: 160,
    padding: "10px 12px",
    resize: "vertical",
    width: "100%",
  };
}
