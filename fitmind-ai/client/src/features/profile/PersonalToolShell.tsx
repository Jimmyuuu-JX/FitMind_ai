import { CURRENT_PRIVACY_POLICY_VERSION } from "../../../../shared/src/consent";

import { Checkbox } from "../../components/Checkbox";
import { IconButton } from "../../components/IconButton";
import { MOTION } from "../../components/motion";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";

/**
 * A page pushed in from 我的 (docs/UI_SPEC.md 4.7): 返回 on its own row, the
 * page title, one line on what the page is for, then the page.
 *
 * @param props - Title, description, back handler and the page body
 * @returns The page, sliding in from the right edge
 */
export function PersonalToolShell(props: {
  children: React.ReactNode;
  description: string;
  onBack: () => void;
  title: string;
}) {
  const { theme } = useTheme();

  return (
    <div
      style={{
        animation: `fmPushFromRight ${MOTION.enterMs}ms ${MOTION.easeOut} both`,
        display: "grid",
        gap: 16,
        paddingTop: "max(12px, env(safe-area-inset-top, 0px))",
      }}
    >
      <header style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "flex" }}>
          <IconButton
            icon="chevron-left"
            label="返回我的"
            onClick={props.onBack}
          />
        </div>
        <div style={{ display: "grid", gap: 4 }}>
          <h2 style={{ color: theme.colors.ink, ...TYPE.title, margin: 0 }}>
            {props.title}
          </h2>
          <p style={{ color: theme.colors.ink3, ...TYPE.caption, margin: 0 }}>
            {props.description}
          </p>
        </div>
      </header>
      {props.children}
    </div>
  );
}

export function HealthConsentNotice(props: {
  accepted: boolean;
  onChange: (accepted: boolean) => void;
}) {
  const { theme } = useTheme();

  return (
    <label
      style={{
        alignItems: "flex-start",
        background: theme.colors.sunk,
        borderRadius: theme.radius.control,
        color: theme.colors.ink2,
        cursor: "pointer",
        display: "flex",
        ...TYPE.caption,
        gap: 12,
        padding: 12,
      }}
    >
      <Checkbox checked={props.accepted} onChange={props.onChange} />
      <span>
        我同意 FitMind
        处理我主动填写的健康数据，仅用于本功能的记录、展示与同步。
        这项同意与注册分开，可随时删除对应数据；全部健康数据删除后，同意会一并撤回。详见
        <a
          href="/legal/privacy.html"
          rel="noreferrer"
          style={{ color: theme.colors.primary, marginLeft: 3 }}
          target="_blank"
        >
          隐私政策
        </a>
        （版本 {CURRENT_PRIVACY_POLICY_VERSION}）。
      </span>
    </label>
  );
}

export function InlineStatus(props: {
  children: React.ReactNode;
  tone?: "error" | "success" | "muted" | undefined;
}) {
  const { theme } = useTheme();
  const color =
    props.tone === "error"
      ? theme.colors.danger
      : props.tone === "success"
        ? theme.colors.ok
        : theme.colors.ink3;

  return (
    <p aria-live="polite" style={{ color, ...TYPE.caption, margin: 0 }}>
      {props.children}
    </p>
  );
}
