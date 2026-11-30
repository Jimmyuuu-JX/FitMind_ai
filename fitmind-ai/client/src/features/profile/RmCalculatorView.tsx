import { useMemo, useState } from "react";

import { Card } from "../../components/Card";
import { Input } from "../../components/Input";
import { SegmentedControl } from "../../components/SegmentedControl";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";
import {
  buildRmLoadTable,
  calculateEpleyOneRepMax,
  convertWeight,
  roundToHalf,
  type WeightUnit,
} from "./personal-tools-model";
import {
  fieldLabelStyle,
  unitLabel,
  UNIT_OPTIONS,
} from "./personal-tool-styles";
import { InlineStatus, PersonalToolShell } from "./PersonalToolShell";

export function RmCalculatorView(props: { onBack: () => void }) {
  const { theme } = useTheme();
  const [unit, setUnit] = useState<WeightUnit>("kg");
  const [weight, setWeight] = useState("");
  const [reps, setReps] = useState("8");
  const numericWeight = Number(weight);
  const numericReps = Number(reps);
  const estimate = useMemo(
    () => calculateEpleyOneRepMax(numericWeight, numericReps),
    [numericReps, numericWeight],
  );
  const loads = useMemo(() => buildRmLoadTable(estimate), [estimate]);

  function changeUnit(next: WeightUnit) {
    if (next === unit) return;
    const parsed = Number(weight);
    if (weight.trim() !== "" && Number.isFinite(parsed)) {
      setWeight(`${roundToHalf(convertWeight(parsed, unit, next))}`);
    }
    setUnit(next);
  }

  return (
    <PersonalToolShell
      description="输入一次真实完成的重量和次数，按 Epley 公式估算 1RM 与训练负荷"
      onBack={props.onBack}
      title="RM 计算器"
    >
      <Card>
        <div style={{ display: "grid", gap: 16 }}>
          <div style={{ justifySelf: "end", width: 136 }}>
            <SegmentedControl
              label="重量单位"
              onChange={changeUnit}
              options={UNIT_OPTIONS}
              value={unit}
            />
          </div>
          <div
            style={{ display: "grid", gap: 12, gridTemplateColumns: "1fr 1fr" }}
          >
            <label style={fieldLabelStyle(theme)}>
              完成重量（{unitLabel(unit)}）
              <Input
                inputMode="decimal"
                min="0"
                onChange={(event) => setWeight(event.target.value)}
                placeholder="例如 80"
                step="0.5"
                type="number"
                value={weight}
              />
            </label>
            <label style={fieldLabelStyle(theme)}>
              完成次数（1–12）
              <Input
                inputMode="numeric"
                max="12"
                min="1"
                onChange={(event) => setReps(event.target.value)}
                step="1"
                type="number"
                value={reps}
              />
            </label>
          </div>
        </div>
      </Card>

      {estimate > 0 ? (
        <Card>
          <div style={{ display: "grid", gap: 16 }}>
            <div style={{ display: "grid", gap: 4 }}>
              <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
                估算 1RM
              </span>
              <strong
                style={{ color: theme.colors.ink, ...TYPE.number, ...NUMERIC }}
              >
                {roundToHalf(estimate).toFixed(1)}{" "}
                <span style={{ ...TYPE.body, color: theme.colors.ink2 }}>
                  {unitLabel(unit)}
                </span>
              </strong>
            </div>
            <div style={{ display: "grid", gap: 8 }}>
              <span style={{ color: theme.colors.ink2, ...TYPE.caption }}>
                训练负荷参考
              </span>
              <div
                style={{
                  display: "grid",
                  gap: 8,
                  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                }}
              >
                {loads.map((item) => (
                  <div
                    key={item.percentage}
                    style={{
                      background: theme.colors.sunk,
                      borderRadius: theme.radius.control,
                      display: "grid",
                      gap: 2,
                      padding: "8px 4px",
                      textAlign: "center",
                    }}
                  >
                    <span
                      style={{
                        color: theme.colors.ink3,
                        ...TYPE.small,
                        ...NUMERIC,
                      }}
                    >
                      {item.percentage}%
                    </span>
                    <strong
                      style={{
                        color: theme.colors.ink,
                        ...TYPE.body,
                        fontWeight: 600,
                        ...NUMERIC,
                      }}
                    >
                      {item.weight.toFixed(1)}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Card>
      ) : (
        <Card>
          <InlineStatus>
            填写重量与 1–12
            次的有效次数后，会立即显示估算结果。计算值仅作训练安排参考，不代表测试成绩。
          </InlineStatus>
        </Card>
      )}
    </PersonalToolShell>
  );
}
