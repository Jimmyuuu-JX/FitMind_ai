import { Card } from "../../components/Card";
import { Skeleton } from "../../components/Skeleton";

/**
 * First-load placeholder for 今天, drawn in the layout of the real page: main
 * card, week card, recent list (docs/UI_SPEC.md 4.1, 5).
 *
 * @returns Skeleton blocks
 */
export function TodaySkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="正在加载"
      role="status"
      style={{ display: "grid", gap: 16 }}
    >
      <Card padding={20} raised>
        <div style={{ display: "grid", gap: 16 }}>
          <div style={{ display: "flex", gap: 16 }}>
            <Skeleton height={72} radius={20} width={72} />
            <div style={{ display: "grid", flex: 1, gap: 8 }}>
              <Skeleton height={14} width={80} />
              <Skeleton height={30} width="60%" />
              <Skeleton height={18} />
            </div>
          </div>
          <Skeleton height={52} radius={16} />
          <Skeleton height={52} radius={16} />
        </div>
      </Card>
      <Card>
        <div style={{ display: "grid", gap: 12 }}>
          <Skeleton height={20} width={80} />
          <Skeleton height={36} />
        </div>
      </Card>
      <Card>
        <div style={{ display: "grid", gap: 12 }}>
          <Skeleton height={20} width={96} />
          <Skeleton height={44} />
          <Skeleton height={44} />
          <Skeleton height={44} />
        </div>
      </Card>
    </div>
  );
}
