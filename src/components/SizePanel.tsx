import { useEffect, useRef, useState } from "react";
import { type Plan, type size } from "../sizing";
import "./size.css";
// A stable interval prevents the thumb from chasing the pointer as geometry changes.
function LiveValue({
  label,
  value,
  axis = false,
  baseline,
  activate,
  apply,
  restore,
}: {
  label: string;
  value: number;
  axis?: boolean;
  baseline: boolean;
  activate: () => void;
  apply: (v: number, group: string) => void;
  restore: (group: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const session = useRef({ start: value, id: "", restore, changed: false });
  const [center, setCenter] = useState(value);
  // Reset the scale as well as the displayed value when the edit is cleared.
  useEffect(() => {
    if (baseline) setCenter(value);
  }, [baseline, value]);
  const span = (v: number) => v * (axis ? 0.8 : 0.4);
  const mid =
    Math.abs(value - center) > span(center) + (axis ? 1 : 0.011)
      ? value
      : center;
  const min = Math.max(
    axis ? 2 : 0.1,
    Math.floor((mid - span(mid)) * 100) / 100,
  );
  const max = Math.min(
    axis ? 1200 : 9999,
    Math.ceil((mid + span(mid)) * 100) / 100,
  );
  const begin = () => {
    activate();
    session.current = {
      start: value,
      id: "live:" + performance.now() + ":" + label,
      restore,
      changed: false,
    };
  };
  const valid = (v: number) =>
    Number.isFinite(v) &&
    (axis
      ? v >= 2 && v <= 1200
      : v >= 0.1 &&
        v >= session.current.start * 0.25 &&
        v <= session.current.start * 2.5 &&
        v < 10000);
  const update = (v: number) => {
    if (!valid(v) || v === value) return;
    session.current.changed = true;
    apply(v, session.current.id);
  };
  const invalid = draft !== null && !valid(Number(draft));
  return (
    <span className="liveValue">
      <input
        type="number"
        step={axis ? 1 : 0.01}
        aria-label={label}
        value={draft ?? +value.toFixed(2)}
        aria-invalid={invalid}
        onFocus={(e) => {
          begin();
          e.currentTarget.select();
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          update(e.target.valueAsNumber);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            if (session.current.changed)
              session.current.restore(session.current.id);
            session.current.changed = false;
            e.currentTarget.blur();
          } else if (e.key === "Enter" && !invalid) e.currentTarget.blur();
        }}
        onBlur={() => {
          if (invalid && session.current.changed)
            session.current.restore(session.current.id);
          setDraft(null);
          if (!invalid && session.current.changed && mid !== center) setCenter(mid);
        }}
      />
      {invalid && (
        <small>
          {axis
            ? "2–1200%"
            : Math.max(0.1, session.current.start * 0.25).toFixed(2) +
              "–" +
              (session.current.start * 2.5).toFixed(2)}
        </small>
      )}
      <input
        type="range"
        aria-label={"拖动调整" + label}
        min={min}
        max={max}
        step="any"
        value={value}
        onPointerDown={() => {
          begin();
          setCenter(mid);
        }}
        onFocus={activate}
        onKeyDown={(e) => {
          if (!e.repeat) begin();
          const sign = ["ArrowRight", "ArrowUp"].includes(e.key)
            ? 1
            : ["ArrowLeft", "ArrowDown"].includes(e.key)
              ? -1
              : 0;
          if (sign) {
            e.preventDefault();
            update(
              +(value + sign * (axis ? 1 : e.shiftKey ? 0.1 : 0.01)).toFixed(2),
            );
          }
        }}
        onChange={(e) => {
          const n = e.target.valueAsNumber;
          update(axis ? Math.round(n) : Math.round(n * 100) / 100);
        }}
      />
    </span>
  );
}
export function SizePanel({
  model,
  plan,
  change,
  select,
}: {
  model: ReturnType<typeof size>;
  plan: Plan;
  change: (p: Plan, key: string) => void;
  select: (k: string) => void;
}) {
  const [locked, lock] = useState(true);
  const { gauges: g, cuts } = model;
  function field(k: string, label: string, v?: number) {
    if (v == null) return <span title="截面无有效边界">—</span>;
    return (
      <LiveValue
        key={k}
        label={label}
        baseline={plan.targets[k] == null}
        value={plan.targets[k] ?? v}
        activate={() => select(k)}
        restore={(group) => change(plan, group)}
        apply={(value, group) =>
          change({ ...plan, targets: { ...plan.targets, [k]: value } }, group)
        }
      />
    );
  }
  return (
    <div className="sizing">
      <div className="sizeTitle">
        分轴缩放 · %{" "}
        <label>
          <input
            type="checkbox"
            checked={locked}
            onChange={(e) => lock(e.target.checked)}
          />{" "}
          联动
        </label>
      </div>
      <div className="axes">
        {["纵长 X", "横宽 Y", "高度 Z"].map((s, i) => (
          <div key={s}>
            {s}
            <LiveValue
              label={s}
              axis
              baseline={plan.axes.every(v=>v===1) && Object.keys(plan.targets).length===0}
              value={plan.axes[i]! * 100}
              activate={() => select("")}
              restore={(group) => change(plan, group)}
              apply={(v, group) =>
                change(
                  {
                    ...plan,
                    axes: plan.axes.map((x, j) =>
                      locked || i === j ? v / 100 : x,
                    ),
                    targets: {},
                  },
                  group,
                )
              }
            />
          </div>
        ))}
      </div>
      <small>
        先定比例和分界，改动两者会清除局部目标。点前掌长或后跟长可拖动图中圆点。
      </small>
      <div className="sizeTitle">
        鞋底 · mm <span>总长 {model.dimensions[0]!.toFixed(2)}</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>部位</th>
            <th>投影长</th>
            <th>外宽</th>
          </tr>
        </thead>
        <tbody>
          {["前掌", "足弓", "后跟"].map((s, i) => (
            <tr key={s}>
              <th>{s}</th>
              {["l", "w"].map((k) => (
                <td key={k}>
                  {field(
                    k + (2 - i),
                    s + (k === "l" ? "长" : "宽"),
                    g[k + (2 - i)]?.value,
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="sizeTitle">
        跟高 · 地面至跟床 {field("rise", "跟高", g.rise?.value)}
      </div>
      <div className="sizeTitle">
        鞋帮 · mm{" "}
        <select
          value={plan.inside ? "in" : "out"}
          onChange={(e) =>
            change(
              {
                ...plan,
                inside: e.target.value === "in",
                targets: Object.fromEntries(
                  Object.entries(plan.targets).filter(
                    ([k]) => !/^[uh]/.test(k),
                  ),
                ),
              },
              "mode",
            )
          }
        >
          <option value="out">外轮廓</option>
          <option value="in">内净空</option>
        </select>
      </div>
      <table>
        <thead>
          <tr>
            <th>部位</th>
            <th>截面宽</th>
            <th>竖直高</th>
          </tr>
        </thead>
        <tbody>
          {["鞋面", "鞋弓", "后帮"].map((s, i) => (
            <tr key={s}>
              <th>{s}</th>
              {["u", "h"].map((k) => (
                <td key={k}>
                  {field(
                    k + (2 - i),
                    s + (k === "u" ? "宽" : "高"),
                    g[k + (2 - i)]?.value,
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <small>鞋帮宽取帮高 55% 处。内高需有顶面。切换口径会清除鞋帮目标。</small>
      <div className="sizeTitle">
        分界位置 · 从后跟起 <button onClick={() => select("")}>隐藏标线</button>
      </div>
      {cuts.map((v, i) => (
        <label className="cut" key={i}>
          {i ? "前掌" : "后跟"}
          <input
            type="range"
            min={i ? 45 : 15}
            max={i ? 80 : 40}
            value={Math.round(v * 100)}
            onFocus={() => select("l" + (i ? 2 : 0))}
            onChange={(e) =>
              change(
                {
                  ...plan,
                  targets: {},
                  cuts: cuts.map((x, j) =>
                    i === j ? e.target.valueAsNumber / 100 : x,
                  ),
                },
                "cut" + i,
              )
            }
          />
          {Math.round(v * 100)}%
        </label>
      ))}
      <small role="note">
        {Number.isFinite(model.error)
          ? "当前最大目标偏差 " + model.error.toFixed(3) + " mm"
          : "目标截面缺失，请重置或调整分界"}
      </small>
    </div>
  );
}
