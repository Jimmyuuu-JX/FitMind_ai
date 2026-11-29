import { useTheme } from "../theme/ThemeContext";
import { TYPE } from "../theme/tokens";

export interface PageHeaderProps {
  /** One page-specific text button, left of the avatar (教练's 收藏). */
  action?: React.ReactNode | undefined;
  /** First character of the nickname, shown in the avatar. */
  avatarText: string;
  onOpenProfile: () => void;
  /** Type step of the title; 今天 uses the smaller `conclusion` greeting. */
  size?: "title" | "conclusion" | undefined;
  /** One line under the title, e.g. the date. */
  subtitle?: string | undefined;
  title: string;
}

/**
 * Header of a main page (docs/UI_SPEC.md 2.2): title and an optional caption
 * on the left, the avatar that opens 我的 on the right, and at most one text
 * button just before the avatar.
 *
 * @param props - Title, caption, avatar text, an optional action and the profile handler
 * @returns Page header
 */
export function PageHeader(props: PageHeaderProps) {
  const { theme } = useTheme();

  return (
    <header
      style={{
        alignItems: "center",
        display: "flex",
        gap: 12,
        justifyContent: "space-between",
        paddingTop: "max(12px, env(safe-area-inset-top, 0px))",
      }}
    >
      <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
        <h1
          style={{
            color: theme.colors.ink,
            ...TYPE[props.size ?? "title"],
            margin: 0,
          }}
        >
          {props.title}
        </h1>
        {props.subtitle ? (
          <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
            {props.subtitle}
          </span>
        ) : null}
      </div>
      <div style={{ alignItems: "center", display: "flex", flex: "0 0 auto" }}>
        {props.action}
        <button
          aria-label="我的"
          onClick={props.onOpenProfile}
          style={{
            alignItems: "center",
            backgroundColor: theme.colors.card,
            border: `1px solid ${theme.colors.lineStrong}`,
            borderRadius: theme.radius.full,
            color: theme.colors.primary,
            cursor: "pointer",
            display: "inline-flex",
            flex: "0 0 44px",
            height: 44,
            justifyContent: "center",
            padding: 0,
            width: 44,
            ...TYPE.heading,
          }}
          type="button"
        >
          {props.avatarText}
        </button>
      </div>
    </header>
  );
}
