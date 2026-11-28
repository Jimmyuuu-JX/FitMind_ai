import { Button } from "../../components/Button";
import { ListGroup, ListRow } from "../../components/ListGroup";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import type { RecentWorkoutRow } from "./today-model";

export interface TodayRecentListProps {
  /** Switches to the 记录 page. */
  onAll: () => void;
  onOpen: (workoutId: string) => void;
  rows: RecentWorkoutRow[];
}

/**
 * 最近训练 (docs/UI_SPEC.md 4.1): up to three rows with a training-type dot,
 * or a dashed empty slot.
 *
 * @param props - Rows and the navigation handlers
 * @returns Section with heading and list
 */
export function TodayRecentList(props: TodayRecentListProps) {
  const { theme } = useTheme();
  const { colors } = theme;

  return (
    <section style={{ display: "grid", gap: 8 }}>
      <div
        style={{
          alignItems: "center",
          display: "flex",
          justifyContent: "space-between",
        }}
      >
        <h2 style={{ color: colors.ink, margin: 0, ...TYPE.heading }}>
          最近训练
        </h2>
        <Button onClick={props.onAll} variant="text">
          全部
        </Button>
      </div>

      {props.rows.length === 0 ? (
        <div
          style={{
            border: `1.5px dashed ${colors.lineStrong}`,
            borderRadius: theme.radius.card,
            color: colors.ink3,
            padding: "24px 16px",
            textAlign: "center",
            ...TYPE.body,
          }}
        >
          练完的每一次都会出现在这里
        </div>
      ) : (
        <ListGroup>
          {props.rows.map((row) => (
            <ListRow
              key={row.id}
              leading={
                <span
                  aria-hidden="true"
                  style={{
                    backgroundColor: theme.trainingTypes[row.type].dot,
                    borderRadius: theme.radius.full,
                    display: "inline-block",
                    height: 12,
                    width: 12,
                  }}
                />
              }
              onClick={() => props.onOpen(row.id)}
              subtitle={row.subtitle}
              title={row.title}
              trailing={row.dateLabel}
            />
          ))}
        </ListGroup>
      )}
    </section>
  );
}
