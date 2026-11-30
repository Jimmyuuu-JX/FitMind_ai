import { ListGroup, ListRow } from "../../components/ListGroup";
import { buildSiteFooterContent } from "../../components/site-footer-content";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import { PersonalToolShell } from "./PersonalToolShell";

/**
 * 关于 FitMind, pushed in from 我的: what the app is, the agreement and privacy
 * policy, and the filing numbers once the deployment has them.
 *
 * @param props - Back handler
 * @returns The about page
 */
export function AboutView(props: { onBack: () => void }) {
  const { theme } = useTheme();
  const footer = buildSiteFooterContent({
    icpNumber: import.meta.env.VITE_ICP_BEIAN_NUMBER,
    publicSecurityNumber: import.meta.env.VITE_PUBLIC_SECURITY_BEIAN_NUMBER,
  });

  return (
    <PersonalToolShell
      description="记录力量训练、看进展、随时问教练。"
      onBack={props.onBack}
      title="关于 FitMind"
    >
      <div
        style={{ display: "grid", justifyItems: "center", padding: "8px 0" }}
      >
        <img
          alt=""
          height={72}
          src="/icons/icon-192.png"
          style={{ borderRadius: theme.radius.card }}
          width={72}
        />
      </div>

      <ListGroup>
        {footer.legalLinks.map((link) => (
          <ListRow href={link.href} key={link.href} title={link.label} />
        ))}
      </ListGroup>

      {footer.filings.length > 0 ? (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            justifyContent: "center",
          }}
        >
          {footer.filings.map((filing) => (
            <a
              href={filing.href}
              key={filing.href}
              rel="noreferrer"
              style={{
                color: theme.colors.ink3,
                ...TYPE.small,
                textDecoration: "none",
              }}
              target="_blank"
            >
              {filing.label}
            </a>
          ))}
        </div>
      ) : null}
    </PersonalToolShell>
  );
}
