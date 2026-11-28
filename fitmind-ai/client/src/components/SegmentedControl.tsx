import { useTheme } from "../theme/ThemeContext";
import { TYPE } from "../theme/tokens";
import { MOTION } from "./motion";

export interface SegmentedControlOption<TValue extends string> {
  label: string;
  value: TValue;
}

export interface SegmentedControlProps<TValue extends string> {
  /** Accessible name for the group. */
  label: string;
  onChange: (value: TValue) => void;
  options: SegmentedControlOption<TValue>[];
  value: TValue;
}

const TRACK_PADDING = 3;

type ThemeValue = ReturnType<typeof useTheme>["theme"];

/**
 * Segmented control (docs/UI_SPEC.md 3.8): a sunk track with a flat card
 * thumb that slides to the active segment. For views of the same data only.
 *
 * @param props - Options, selected value, and change handler
 * @returns Segmented control element
 */
export function SegmentedControl<TValue extends string>(
  props: SegmentedControlProps<TValue>,
) {
  const { theme } = useTheme();
  const segmentCount = props.options.length;
  const activeIndex = Math.max(
    0,
    props.options.findIndex((option) => option.value === props.value),
  );

  return (
    <div
      aria-label={props.label}
      role="tablist"
      style={trackStyle(theme, segmentCount)}
    >
      <div
        aria-hidden="true"
        style={thumbStyle(theme, segmentCount, activeIndex)}
      />
      {props.options.map((option) => {
        const isActive = option.value === props.value;

        return (
          <button
            aria-selected={isActive}
            key={option.value}
            onClick={() => props.onChange(option.value)}
            role="tab"
            style={segmentStyle(theme, isActive)}
            type="button"
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function trackStyle(
  theme: ThemeValue,
  segmentCount: number,
): React.CSSProperties {
  return {
    backgroundColor: theme.colors.sunk,
    borderRadius: theme.radius.control,
    display: "grid",
    gridTemplateColumns: `repeat(${segmentCount}, minmax(0, 1fr))`,
    padding: TRACK_PADDING,
    position: "relative",
  };
}

function thumbStyle(
  theme: ThemeValue,
  segmentCount: number,
  activeIndex: number,
): React.CSSProperties {
  return {
    backgroundColor: theme.colors.card,
    border: `1px solid ${theme.colors.line}`,
    borderRadius: theme.radius.control - TRACK_PADDING,
    height: `calc(100% - ${TRACK_PADDING * 2}px)`,
    left: TRACK_PADDING,
    pointerEvents: "none",
    position: "absolute",
    top: TRACK_PADDING,
    transform: `translateX(${activeIndex * 100}%)`,
    transition: `transform ${MOTION.quickMs}ms ${MOTION.standard}`,
    width: `calc((100% - ${TRACK_PADDING * 2}px) / ${segmentCount})`,
  };
}

function segmentStyle(
  theme: ThemeValue,
  isActive: boolean,
): React.CSSProperties {
  return {
    background: "transparent",
    border: "none",
    borderRadius: theme.radius.control - TRACK_PADDING,
    color: isActive ? theme.colors.ink : theme.colors.ink2,
    cursor: "pointer",
    ...TYPE.caption,
    fontWeight: 600,
    minHeight: 38,
    padding: "0 8px",
    // Keep labels above the sliding thumb.
    position: "relative",
    transition: `color ${MOTION.quickMs}ms ${MOTION.standard}`,
  };
}
