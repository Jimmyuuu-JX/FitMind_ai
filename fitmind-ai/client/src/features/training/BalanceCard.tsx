import { useState } from "react";

import { Card } from "../../components/Card";
import { Icon } from "../../components/Icon";
import { SegmentedControl } from "../../components/SegmentedControl";
import { Skeleton } from "../../components/Skeleton";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";
import {
  BALANCE_RANGE_OPTIONS,
  BALANCE_RANGE_WEEKS,
  BALANCE_TYPE_LABELS,
  buildBalanceConclusion,
  buildBalanceShares,
  formatShare,
  type BalanceRangeKey,
  type BalanceTypeShare,
} from "./balance-model";
import type { MuscleLoadResponse } from "./muscle-load-api";
import {
  CardConclusion,
  CardEyebrow,
  CardFailure,
  FadeIn,
} from "./progress-card-parts";
import { SKELETON_DELAY_MS, useDelayedFlag } from "./use-delayed-flag";
import type { ProgressResource } from "./use-progress-resource";

/** One muscle-load response and the range it was asked for. */
export interface BalanceData {
  muscleLoad: MuscleLoadResponse;
  range: BalanceRangeKey;
}

export interface BalanceCardProps {
  onRangeChange: (range: BalanceRangeKey) => void;
  range: BalanceRangeKey;
  resource: ProgressResource<BalanceData>;
}

/**
 * 进展 → 均衡 (docs/UI_SPEC.md 4.5.2): the conclusion as the title, one bar per
 * training type sized by its share of weighted volume, each expandable into
 * its muscle groups, and a 近 4 周 / 近 12 周 switch.
 *
 * @param props - The muscle-load resource for the chosen range, and the switch
 * @returns Card element
 */
export function BalanceCard(props: BalanceCardProps) {
  const { resource } = props;
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const showSkeleton = useDelayedFlag(
    resource.isLoading && resource.data === null,
    SKELETON_DELAY_MS,
  );
  // The title names the range of the data on screen, which lags the switch
  // until the new range has loaded.
  const shownData = resource.data;
  const shares = shownData
    ? buildBalanceShares(shownData.muscleLoad.by_muscle_group)
    : [];

  return (
    <Card>
      <div aria-label="均衡" role="region" style={{ display: "grid", gap: 16 }}>
        <CardEyebrow>均衡</CardEyebrow>
        {resource.hasError ? (
          <CardFailure onRetry={resource.retry} />
        ) : shownData ? (
          <FadeIn key={resource.dataKey}>
            <CardConclusion>
              {buildBalanceConclusion(
                BALANCE_RANGE_WEEKS[shownData.range],
                shownData.muscleLoad,
              )}
            </CardConclusion>
          </FadeIn>
        ) : showSkeleton ? (
          <Skeleton height={26} width="64%" />
        ) : null}

        <SegmentedControl
          label="均衡的范围"
          onChange={props.onRangeChange}
          options={BALANCE_RANGE_OPTIONS}
          value={props.range}
        />

        {shownData && !resource.hasError && shares.length > 0 ? (
          <FadeIn key={`bars-${resource.dataKey}`}>
            <ul
              style={{
                display: "grid",
                gap: 4,
                listStyle: "none",
                margin: 0,
                padding: 0,
              }}
            >
              {shares.map((share) => (
                <BalanceRow
                  isExpanded={expanded.has(share.type)}
                  key={share.type}
                  onToggle={() =>
                    setExpanded((current) => {
                      const next = new Set(current);

                      if (!next.delete(share.type)) {
                        next.add(share.type);
                      }

                      return next;
                    })
                  }
                  share={share}
                />
              ))}
            </ul>
          </FadeIn>
        ) : showSkeleton && !resource.hasError ? (
          <div aria-label="正在加载均衡" style={{ display: "grid", gap: 12 }}>
            {[0, 1, 2].map((index) => (
              <Skeleton height={20} key={index} />
            ))}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function BalanceRow(props: {
  isExpanded: boolean;
  onToggle: () => void;
  share: BalanceTypeShare;
}) {
  const { theme } = useTheme();
  const { share } = props;
  const label = BALANCE_TYPE_LABELS[share.type];
  const color = theme.trainingTypes[share.type].dot;
  const percent = formatShare(share.ratio);
  const groupsId = `balance-groups-${share.type}`;

  return (
    <li>
      <button
        aria-controls={props.isExpanded ? groupsId : undefined}
        aria-expanded={props.isExpanded}
        aria-label={`${label} ${percent}，${props.isExpanded ? "收起" : "展开"}肌群`}
        onClick={props.onToggle}
        style={{
          alignItems: "center",
          background: "none",
          border: "none",
          color: theme.colors.ink,
          cursor: "pointer",
          display: "grid",
          gap: 12,
          // Two-character labels (其他, 上肢) at body size need 30px.
          gridTemplateColumns: "32px 1fr 44px 16px",
          minHeight: 44,
          padding: 0,
          textAlign: "left",
          width: "100%",
        }}
        type="button"
      >
        <span style={{ ...TYPE.body, fontWeight: 600, whiteSpace: "nowrap" }}>
          {label}
        </span>
        <span
          style={{
            backgroundColor: theme.colors.sunk,
            borderRadius: theme.radius.full,
            height: 10,
            overflow: "hidden",
          }}
        >
          <span
            style={{
              backgroundColor: color,
              borderRadius: theme.radius.full,
              display: "block",
              height: "100%",
              width: `${Math.max(2, share.ratio * 100)}%`,
            }}
          />
        </span>
        <span
          style={{
            ...TYPE.body,
            ...NUMERIC,
            fontWeight: 600,
            textAlign: "right",
          }}
        >
          {percent}
        </span>
        <span
          style={{
            color: theme.colors.ink4,
            display: "inline-flex",
            transform: props.isExpanded ? "rotate(90deg)" : "none",
          }}
        >
          <Icon name="chevron-right" size={16} />
        </span>
      </button>

      {props.isExpanded ? (
        <ul
          id={groupsId}
          style={{
            display: "grid",
            gap: 6,
            listStyle: "none",
            margin: "4px 0 8px 40px",
            padding: 0,
          }}
        >
          {share.groups.map((group) => (
            <li
              key={group.id}
              style={{
                ...TYPE.caption,
                color: theme.colors.ink2,
                display: "grid",
                gap: 8,
                gridTemplateColumns: "1fr auto auto",
              }}
            >
              <span>{group.name}</span>
              <span style={NUMERIC}>{formatShare(group.ratio)}</span>
              <span
                style={{
                  ...NUMERIC,
                  color: theme.colors.ink3,
                  minWidth: 40,
                  textAlign: "right",
                }}
              >
                {group.setCount} 组
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
