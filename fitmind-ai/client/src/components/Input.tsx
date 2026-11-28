import { forwardRef, useState } from "react";

import { useTheme } from "../theme/ThemeContext";
import { TYPE } from "../theme/tokens";
import { MOTION } from "./motion";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

/**
 * Themed text input (docs/UI_SPEC.md 3.7): 44px high, 16px text, border turns
 * primary on focus.
 *
 * @param props - Native input props
 * @returns Themed input element
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(
  function Input(props, ref) {
    const { theme } = useTheme();
    const [focused, setFocused] = useState(false);
    const { onBlur, onFocus, style, ...rest } = props;

    return (
      <input
        {...rest}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        ref={ref}
        style={{
          backgroundColor: theme.colors.card,
          border: `1px solid ${focused ? theme.colors.primary : theme.colors.lineStrong}`,
          borderRadius: theme.radius.control,
          color: theme.colors.ink,
          ...TYPE.row,
          minHeight: 44,
          padding: "10px 12px",
          transition: `border-color ${MOTION.quickMs}ms ${MOTION.standard}`,
          width: "100%",
          ...(style ?? {}),
        }}
      />
    );
  },
);
