import { Children, useState } from "react";

import { useTheme } from "../theme/ThemeContext";
import { NUMERIC, TYPE } from "../theme/tokens";
import { Icon } from "./Icon";
import { MOTION } from "./motion";

export interface ListGroupProps {
  children: React.ReactNode;
}

/**
 * One card holding divider-separated rows (docs/UI_SPEC.md 3.3).
 *
 * @param props - `ListRow` children
 * @returns Flat card with 1px dividers between rows
 */
export function ListGroup(props: ListGroupProps) {
  const { theme } = useTheme();
  const rows = Children.toArray(props.children);

  return (
    <div
      style={{
        backgroundColor: theme.colors.card,
        border: `1px solid ${theme.colors.line}`,
        borderRadius: theme.radius.card,
        overflow: "hidden",
      }}
    >
      {rows.map((row, index) => (
        <div
          key={index}
          style={
            index === 0
              ? undefined
              : { borderTop: `1px solid ${theme.colors.line}` }
          }
        >
          {row}
        </div>
      ))}
    </div>
  );
}

export interface ListRowProps {
  /** Dot or icon on the left. */
  leading?: React.ReactNode | undefined;
  /** Secondary line under the title. */
  subtitle?: React.ReactNode | undefined;
  title: React.ReactNode;
  tone?: "default" | "danger" | undefined;
  /** Short value on the right, before the arrow. */
  trailing?: React.ReactNode | undefined;
  /** When set the whole row is tappable and shows an arrow. */
  onClick?: (() => void) | undefined;
  /**
   * Makes the row a link that opens in a new tab, for pages outside the app
   * (e.g. the privacy policy). Takes the place of `onClick`.
   */
  href?: string | undefined;
}

/**
 * Row inside a {@link ListGroup}: at least 56px high (64 with a subtitle).
 *
 * @param props - Row content and optional tap handler or link
 * @returns A link with `href`, a button with `onClick`, otherwise a plain row
 */
export function ListRow(props: ListRowProps) {
  const { theme } = useTheme();
  const [pressed, setPressed] = useState(false);
  const tappable = props.onClick !== undefined || props.href !== undefined;
  const style: React.CSSProperties = {
    alignItems: "center",
    backgroundColor: pressed ? theme.colors.sunk : "transparent",
    border: "none",
    color: props.tone === "danger" ? theme.colors.danger : theme.colors.ink,
    cursor: tappable ? "pointer" : "default",
    display: "flex",
    gap: 12,
    minHeight: props.subtitle ? 64 : 56,
    padding: "8px 16px",
    textAlign: "left",
    transform: "none",
    transition: `background-color ${MOTION.quickMs}ms ${MOTION.standard}`,
    width: "100%",
  };
  const content = (
    <>
      {props.leading ? (
        <span style={{ display: "inline-flex" }}>{props.leading}</span>
      ) : null}
      <span style={{ display: "grid", flex: "1 1 auto", gap: 2, minWidth: 0 }}>
        <span style={TYPE.row}>{props.title}</span>
        {props.subtitle ? (
          <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
            {props.subtitle}
          </span>
        ) : null}
      </span>
      {props.trailing ? (
        <span style={{ color: theme.colors.ink3, ...TYPE.body, ...NUMERIC }}>
          {props.trailing}
        </span>
      ) : null}
      {tappable ? (
        <span style={{ color: theme.colors.ink4, display: "inline-flex" }}>
          <Icon name="chevron-right" size={16} />
        </span>
      ) : null}
    </>
  );

  if (!tappable) {
    return <div style={style}>{content}</div>;
  }

  const pressHandlers = {
    onPointerCancel: () => setPressed(false),
    onPointerDown: () => setPressed(true),
    onPointerLeave: () => setPressed(false),
    onPointerUp: () => setPressed(false),
  };

  if (props.href !== undefined) {
    return (
      <a
        href={props.href}
        rel="noreferrer"
        style={{ ...style, textDecoration: "none" }}
        target="_blank"
        {...pressHandlers}
      >
        {content}
      </a>
    );
  }

  return (
    <button
      onClick={props.onClick}
      {...pressHandlers}
      style={style}
      type="button"
    >
      {content}
    </button>
  );
}
