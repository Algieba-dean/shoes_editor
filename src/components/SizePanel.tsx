import { useState } from "react";
import { type Plan, type size } from "../sizing";
import "./size.css";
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
    const n = plan.targets[k] ?? v;
    return (
      <input
        key={k + n}
        aria-label={label}
        title={label + " · 当前 " + v.toFixed(2) + " mm"}
        type="number"
        step=".1"
        min=".1"
        defaultValue={+n.toFixed(2)}
        onFocus={() => select(k)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const input = e.currentTarget,
            value = input.valueAsNumber;
          if (value === +n.toFixed(2)) return;
          if (
            !Number.isFinite(value) ||
            value < 0.1 ||
            value < v * 0.5 ||
            value > v * 1.6
          ) {
            input.value = String(+n.toFixed(2));
            input.setCustomValidity("单次调整范围为当前尺寸的 50% 到 160%");
            input.reportValidity();
            input.setCustomValidity("");
            return;
          }
          change({ ...plan, targets: { ...plan.targets, [k]: value } }, k);
        }}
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
          <label key={s}>
            {s}
            <input
              type="number"
              step="1"
              key={plan.axes[i]}
              defaultValue={+(plan.axes[i]! * 100).toFixed(2)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              onBlur={(e) => {
                const v = e.currentTarget.valueAsNumber / 100;
                if (v >= 0.05 && v <= 8 && v !== plan.axes[i])
                  change(
                    {
                      ...plan,
                      axes: plan.axes.map((x, j) =>
                        locked || i === j ? v : x,
                      ),
                      targets: {},
                    },
                    "axis" + i,
                  );
                else e.currentTarget.value = String(plan.axes[i]! * 100);
              }}
            />
          </label>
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
