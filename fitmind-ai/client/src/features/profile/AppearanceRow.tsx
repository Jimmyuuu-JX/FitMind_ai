import { useState } from "react";

import { ActionSheet } from "../../components/ActionSheet";
import { Icon } from "../../components/Icon";
import { ListGroup, ListRow } from "../../components/ListGroup";
import { MOTION } from "../../components/motion";
import {
  APPEARANCE_OPTIONS,
  getAppearanceLabel,
} from "../../theme/appearance-preference";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";

/**
 * 外观 row on the 我的 page: shows the current choice and opens a sheet with
 * 跟随系统 / 浅色 / 深色. A choice applies at once and closes the sheet.
 *
 * @returns List row plus its sheet
 */
export function AppearanceRow() {
  const { preference, setPreference } = useTheme();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <ListRow
        onClick={() => setIsOpen(true)}
        title="外观"
        trailing={getAppearanceLabel(preference)}
      />
      <ActionSheet
        description="只记在这台设备上"
        onClose={() => setIsOpen(false)}
        open={isOpen}
        title="外观"
      >
        <div aria-label="外观" role="radiogroup">
          <ListGroup>
            {APPEARANCE_OPTIONS.map((option) => (
              <AppearanceOption
                checked={option.value === preference}
                key={option.value}
                label={option.label}
                onSelect={() => {
                  setPreference(option.value);
                  setIsOpen(false);
                }}
              />
            ))}
          </ListGroup>
        </div>
      </ActionSheet>
    </>
  );
}

function AppearanceOption(props: {
  checked: boolean;
  label: string;
  onSelect: () => void;
}) {
  const { theme } = useTheme();
  const [pressed, setPressed] = useState(false);

  return (
    <button
      aria-checked={props.checked}
      onClick={props.onSelect}
      onPointerCancel={() => setPressed(false)}
      onPointerDown={() => setPressed(true)}
      onPointerLeave={() => setPressed(false)}
      onPointerUp={() => setPressed(false)}
      role="radio"
      style={{
        alignItems: "center",
        backgroundColor: pressed ? theme.colors.sunk : "transparent",
        border: "none",
        color: theme.colors.ink,
        cursor: "pointer",
        display: "flex",
        gap: 12,
        minHeight: 56,
        padding: "8px 16px",
        textAlign: "left",
        transition: `background-color ${MOTION.quickMs}ms ${MOTION.standard}`,
        width: "100%",
      }}
      type="button"
    >
      <span style={{ ...TYPE.row, flex: "1 1 auto" }}>{props.label}</span>
      <span
        aria-hidden="true"
        style={{
          color: theme.colors.primary,
          display: "inline-flex",
          opacity: props.checked ? 1 : 0,
        }}
      >
        <Icon name="check" size={18} />
      </span>
    </button>
  );
}
