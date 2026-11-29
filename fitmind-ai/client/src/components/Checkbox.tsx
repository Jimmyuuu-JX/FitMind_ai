import { useTheme } from "../theme/ThemeContext";
import { Icon } from "./Icon";
import { MOTION, usePrefersReducedMotion } from "./motion";

export interface CheckboxProps {
  checked: boolean;
  disabled?: boolean | undefined;
  onChange: (checked: boolean) => void;
  /** Only when no wrapping `<label>` names it. */
  ariaLabel?: string | undefined;
}

/** Box size (docs/UI_SPEC.md 3.11); the label around it is the tap target. */
const BOX = 24;

/**
 * Checkbox (docs/UI_SPEC.md 3.11): a 24px box, `primary` with a white tick
 * when checked. A real checkbox sits on top of it, transparent, so screen
 * readers, keyboards and forms work as usual. Put it inside a `<label>` with
 * its text so the whole row toggles it.
 *
 * @param props - Checked state and change handler
 * @returns Checkbox element
 */
export function Checkbox(props: CheckboxProps) {
  const { theme } = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const transition = reducedMotion
    ? "none"
    : `background-color ${MOTION.quickMs}ms ${MOTION.standard}, border-color ${MOTION.quickMs}ms ${MOTION.standard}`;

  return (
    <span
      style={{
        display: "inline-flex",
        flex: "0 0 auto",
        height: BOX,
        opacity: props.disabled ? 0.5 : 1,
        position: "relative",
        width: BOX,
      }}
    >
      <input
        aria-label={props.ariaLabel}
        checked={props.checked}
        className="fm-checkbox-input"
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.target.checked)}
        style={{
          cursor: props.disabled ? "default" : "pointer",
          height: "100%",
          inset: 0,
          margin: 0,
          opacity: 0,
          position: "absolute",
          width: "100%",
          zIndex: 1,
        }}
        type="checkbox"
      />
      <span
        aria-hidden="true"
        className="fm-checkbox-box"
        style={{
          alignItems: "center",
          backgroundColor: props.checked
            ? theme.colors.primary
            : theme.colors.card,
          border: `1.5px solid ${
            props.checked ? theme.colors.primary : theme.colors.lineStrong
          }`,
          borderRadius: 7,
          boxSizing: "border-box",
          color: theme.colors.onPrimary,
          display: "flex",
          height: BOX,
          justifyContent: "center",
          transition,
          width: BOX,
        }}
      >
        <span
          style={{
            display: "inline-flex",
            opacity: props.checked ? 1 : 0,
            transform: props.checked ? "scale(1)" : "scale(0.6)",
            transition: reducedMotion
              ? "none"
              : `opacity ${MOTION.quickMs}ms ${MOTION.standard}, transform ${MOTION.quickMs}ms ${MOTION.standard}`,
          }}
        >
          <Icon name="check" size={16} />
        </span>
      </span>
    </span>
  );
}
