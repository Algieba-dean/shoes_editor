import { blank, size, type Plan, validPlan, verify } from "../sizing";
import { SizePanel } from "./SizePanel";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Undo2,
  Redo2,
  Download,
  FolderOpen,
  RotateCcw,
  Box,
  Layers2,
  Focus,
  Minus,
  Plus,
  Move3d,
  SlidersHorizontal,
  ChevronDown,
  ArrowLeftRight,
  FileDown,
  FileUp,
  ShieldCheck,
  Mouse,
  Check,
  X,
  Ruler,
} from "lucide-react";
import { serializeBinaryStl, type HeelEdit } from "../cad/index.js";
import {
  weights,
  deform,
  labels,
  keys,
  zero,
  limits,
  type Key,
  type Fit,
  type Source,
} from "../fit.js";
import {
  ShoeStage,
  type Camera,
  type MeasureInfo,
  type SceneActions,
} from "./ShoeStage.js";
import { demoFile } from "../demo.js";
import "./remix.css";
const defaults: HeelEdit = {
  kind: "wedge",
  reverse: false,
  flat: false,
  diameter: 13,
  toe: 0,
  ball: 0,
  rise: 1.5,
  side: "left",
};
const names: Record<Key, string> = {
  length: "沿鞋长方向调整，保留原宽和高度",
  width: "调整前掌两侧，内外壁一起移动",
  instep: "调整足背上方的鞋面，保留底面",
  counter: "升降包住脚跟的后帮边缘",
  cup: "调整后帮两侧，保持鞋跟粗细",
};
function save(data: Uint8Array | string, name: string) {
  const blob = new Blob(
    [typeof data === "string" ? data : new Uint8Array(data)],
    { type: typeof data === "string" ? "application/json" : "model/stl" },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
type Doc = {
  guess: { reverse: boolean; uncertain: boolean; axis: string };
  file: File;
  src: Source;
  base: Source;
  cfg: HeelEdit;
  sample: boolean;
};
function Slider({
  id,
  value,
  bound,
  onChange,
  focus,
}: {
  id: Key;
  value: number;
  bound: number;
  onChange: (v: number) => void;
  focus: (v: Key | null) => void;
}) {
  const [text, setText] = useState<string>();
  const change = (v: number) =>
    onChange(Math.round(Math.max(-bound, Math.min(bound, v)) * 10) / 10);
  return (
    <div
      className="param"
      onFocus={() => focus(id)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) focus(null);
      }}
      onPointerEnter={() => focus(id)}
      onPointerLeave={() => focus(null)}
    >
      <div className="param-title">
        <label htmlFor={id}>{labels[id]}</label>
        <div className="amount">
          <button
            type="button"
            aria-label={"减小" + labels[id]}
            onClick={() => change(value - 0.1)}
          >
            <Minus />
          </button>
          <input
            id={id}
            aria-label={labels[id] + "调整量，毫米"}
            type="text"
            inputMode="decimal"
            value={text ?? (value > 0 ? "+" : "") + value.toFixed(1)}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const t = e.target.value;
              setText(t);
              if (t.trim() && Number.isFinite(Number(t))) change(Number(t));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                setText(undefined);
                change(value + (e.key === "ArrowUp" ? 0.1 : -0.1));
              }
            }}
            onBlur={() => setText(undefined)}
          />
          <button
            type="button"
            aria-label={"增加" + labels[id]}
            onClick={() => change(value + 0.1)}
          >
            <Plus />
          </button>
        </div>
      </div>
      <input
        type="range"
        min={-bound}
        max={bound}
        step={0.1}
        value={value}
        aria-label={labels[id]}
        onChange={(e) => change(e.target.valueAsNumber)}
        onDoubleClick={() => change(0)}
        style={
          { "--v": 50 + (50 * value) / bound + "%" } as React.CSSProperties
        }
      />
    </div>
  );
}
type EditState = { plan: Plan; fit: Fit; scale: number };
function ScaleSlider({
  value,
  onChange,
  focus,
}: {
  value: number;
  onChange: (v: number) => void;
  focus: (v: boolean) => void;
}) {
  const [text, setText] = useState<string>();
  const pct = Math.round(value * 1000) / 10;
  const clamp = (p: number) =>
    Math.round(Math.max(5, Math.min(800, p)) * 10) / 1000;
  return (
    <div
      className="param param-scale"
      onFocus={() => focus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) focus(false);
      }}
      onPointerEnter={() => focus(true)}
      onPointerLeave={() => focus(false)}
    >
      <div className="param-title">
        <label htmlFor="scale-pct">等比缩放</label>
        <div className="amount">
          <button
            type="button"
            aria-label="减小缩放比例"
            onClick={() => onChange(clamp(pct - 1))}
          >
            <Minus />
          </button>
          <input
            id="scale-pct"
            aria-label="等比缩放比例，百分比"
            type="text"
            inputMode="decimal"
            value={text ?? pct + "%"}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const t = e.target.value;
              setText(t);
              const n = Number(t.replace(/%/g, "").trim());
              if (t.trim() && Number.isFinite(n) && n > 0) onChange(clamp(n));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                setText(undefined);
                onChange(clamp(pct + (e.key === "ArrowUp" ? 1 : -1)));
              }
            }}
            onBlur={() => setText(undefined)}
          />
          <button
            type="button"
            aria-label="增加缩放比例"
            onClick={() => onChange(clamp(pct + 1))}
          >
            <Plus />
          </button>
        </div>
      </div>
      <input
        type="range"
        min={5}
        max={800}
        step={1}
        value={Math.min(800, Math.max(5, Math.round(pct)))}
        aria-label="等比缩放"
        onChange={(e) => onChange(clamp(e.target.valueAsNumber))}
        onDoubleClick={() => onChange(1)}
        style={
          {
            "--v": ((Math.min(800, Math.max(5, pct)) - 5) / 795) * 100 + "%",
          } as React.CSSProperties
        }
      />
    </div>
  );
}
export function Remix() {
  const job = useRef<Worker | null>(null),
    scene = useRef<SceneActions | null>(null),
    input = useRef<HTMLInputElement>(null),
    params = useRef<HTMLInputElement>(null);
  const [doc, setDoc] = useState<Doc>(),
    [draft, setDraft] = useState(defaults),
    [plan, setPlan] = useState(blank),
    [selected, select] = useState(""),
    [fine, setFine] = useState(false),
    [fit, setFit] = useState(zero),
    [scale, setScale] = useState(1),
    [past, setPast] = useState<EditState[]>([]),
    [future, setFuture] = useState<EditState[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [active, setActive] = useState<Key | null>(null),
    [scaleFocus, setScaleFocus] = useState(false),
    [drag, setDrag] = useState(false),
    [wire, setWire] = useState(false),
    [measure, setMeasure] = useState(false),
    [measureInfo, setMeasureInfo] = useState<MeasureInfo | null>(null),
    [view, setView] = useState<string>("立体"),
    [compare, setCompare] = useState(false);
  const [showZones, setShowZones] = useState(false);
  const undoGroup = useRef({ key: "", time: 0 });
  const dirty = doc && JSON.stringify(draft) !== JSON.stringify(doc.cfg);
  function reset(values: Fit, nextScale = 1) {
    setFit(values);
    setScale(nextScale);
    setPast([]);
    setFuture([]);
    undoGroup.current.time = 0;
    setCompare(false);
  }
  function edit(next: Fit, key = "", nextScale = scale, nextPlan = plan) {
    const now = Date.now();
    if (
      !key ||
      key !== undoGroup.current.key ||
      (!key.startsWith("live:") && now - undoGroup.current.time > 450)
    )
      setPast((p) => [...p.slice(-49), { fit, scale, plan }]);
    undoGroup.current = { key, time: now };
    setPlan(nextPlan);
    setFit(next);
    setScale(nextScale);
    setFuture([]);
    setCompare(false);
  }
  function undo(back: boolean) {
    const stack = back ? past : future,
      last = stack.at(-1);
    if (!last) return;
    (back ? setPast : setFuture)(stack.slice(0, -1));
    (back ? setFuture : setPast)((s) => [...s, { fit, scale, plan }]);
    setPlan(last.plan);
    setFit(last.fit);
    setScale(last.scale);
    setCompare(false);
    undoGroup.current.time = 0;
  }
  function stop() {
    job.current?.terminate();
    job.current = null;
    setBusy(false);
  }
  function load(
    file: File,
    cfg: HeelEdit,
    sample = false,
    values = zero,
    base?: Source,
    nextScale = 1,
    nextPlan = blank,
  ) {
    stop();
    setError("");
    setBusy(true);
    const worker = new Worker(new URL("../remix.worker.ts", import.meta.url), {
      type: "module",
    });
    job.current = worker;
    worker.onmessage = ({ data }) => {
      if (job.current !== worker) return;
      stop();
      if (data.error) {
        setError(data.error);
        return;
      }
      const src: Source = data.result,
        w = weights(src);
      if (
        keys.some(
          (k) =>
            !Number.isFinite(values[k]) || Math.abs(values[k]) > limits(k, w),
        )
      ) {
        setError("调整量超出新模型范围，请先重置五项尺寸。");
        return;
      }
      setDoc({
        file,
        cfg: data.settings,
        guess: data.guess,
        src,
        base: base ?? data.base ?? src,
        sample,
      });
      setDraft(data.settings);
      reset(values, nextScale);
      setPlan(nextPlan);
      select("");
      setView("立体");
      setWire(false);
      setMeasure(false);
      setMeasureInfo(null);
    };
    worker.onerror = () => {
      if (job.current === worker) {
        stop();
        setError("处理失败，请检查文件，或减少三角面后重试。");
      }
    };
    worker.postMessage({
      file,
      settings: cfg,
      baseline: !base && sample,
      auto: !base && !sample,
    });
  }
  function open(f?: File) {
    if (!f) return;
    if (!/\.stl$/i.test(f.name)) {
      setError("请拖入单只鞋的 STL 文件。");
      return;
    }
    load(f, defaults);
  }
  useEffect(() => {
    load(demoFile(), { ...defaults, kind: "flare", diameter: 8 }, true);
    return () => job.current?.terminate();
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement && e.target.type !== "range")
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo(!e.shiftKey);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        input.current?.click();
      }
      if (e.key === "Escape" && measure) {
        if (measureInfo) scene.current?.clearMeasure();
        else setMeasure(false);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const src = compare ? doc?.base : doc?.src;
  const w = useMemo(() => src && weights(src), [src]);
  const activeScale = compare ? 1 : scale;
  const raw = useMemo(
    () => src && w && deform(src, w, compare ? zero : fit, activeScale),
    [src, w, compare, fit, activeScale],
  );
  const stem = doc?.file.name.replace(/\.stl$/i, "") + "-edit";
  const out = useMemo(
    () =>
      src &&
      raw &&
      size(src, raw.positions, compare ? blank : plan, activeScale),
    [src, raw, compare, plan, activeScale],
  );
  function exportModel() {
    if (!doc || !out || compare || dirty || busy) return;
    const bytes = serializeBinaryStl({
      ...doc.src.mesh,
      positions: out.positions,
    });
    const problem = verify(bytes, out);
    if (problem) {
      setError(problem);
      return;
    }
    save(bytes, stem + ".stl");
  }
  function saveRecipe() {
    if (doc)
      save(
        JSON.stringify(
          {
            schema: "shoe-edit/v3",
            plan,
            source: doc.file.name,
            size: doc.file.size,
            settings: doc.cfg,
            fit,
            scale,
          },
          null,
          2,
        ),
        stem + ".json",
      );
  }
  async function read(f?: File) {
    if (!f || !doc) return;
    try {
      const a = JSON.parse(await f.text());
      if (
        (a.schema === "shoe-edit/v3" && !validPlan(a.plan)) ||
        !["shoe-edit/v1", "shoe-edit/v2", "shoe-edit/v3"].includes(a.schema) ||
        a.source !== doc.file.name ||
        a.size !== doc.file.size ||
        !a.settings
      )
        throw Error();
      const nextScale =
        typeof a.scale === "number" &&
        Number.isFinite(a.scale) &&
        a.scale >= 0.05 &&
        a.scale <= 8
          ? a.scale
          : 1;
      load(
        doc.file,
        { ...defaults, ...a.settings },
        doc.sample,
        a.schema !== "shoe-edit/v1" ? a.fit : zero,
        doc.base,
        nextScale,
        a.schema === "shoe-edit/v3" ? a.plan : blank,
      );
    } catch {
      setError("参数与原件不匹配。请先打开保存参数时使用的 STL。");
    }
  }
  const action = (v: Camera) => {
    scene.current?.look(v);
    setView(v);
  };
  return (
    <main
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        open(e.dataTransfer.files[0]);
      }}
    >
      <input
        ref={input}
        type="file"
        hidden
        accept=".stl"
        onChange={(e) => {
          open(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={params}
        type="file"
        hidden
        accept=".json"
        onChange={(e) => {
          void read(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <header>
        <div className="brand">
          <svg
            width="35"
            height="35"
            viewBox="0 0 36 36"
            fill="none"
            aria-hidden="true"
          >
            <rect width="36" height="36" rx="9" fill="currentColor" />
            <path
              d="M6 12Q11 10 16 17T29 23Q29 26 24 26H20C15 26 15 16 10 17L9 26H7L8 17Z"
              fill="white"
            />
            <path
              d="M11 8C18 8 17 19 25 19"
              stroke="white"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <h1>STL 改款</h1>
        </div>
        <button className="open" onClick={() => input.current?.click()}>
          <FolderOpen />
          打开 STL
        </button>
        <div className="spacer" />
        <button
          title="撤销尺寸修改"
          aria-label="撤销"
          disabled={!past.length || busy}
          onClick={() => undo(true)}
        >
          <Undo2 />
        </button>
        <button
          title="重做"
          aria-label="重做"
          disabled={!future.length || busy}
          onClick={() => undo(false)}
        >
          <Redo2 />
        </button>
        <div className="divider" />
        <button disabled={!doc || busy} onClick={() => params.current?.click()}>
          <FileUp />
          读入参数
        </button>
        <button disabled={!doc || busy || dirty} onClick={saveRecipe}>
          <FileDown />
          保存参数
        </button>
        <button
          className="primary"
          disabled={!doc || compare || busy || !!dirty}
          onClick={exportModel}
        >
          <Download />
          导出 STL
        </button>
      </header>
      <section className="work">
        <div className="viewport">
          {src && out && w && (
            <ShoeStage
              zones={showZones}
              src={src}
              reference={doc!.src}
              w={w}
              positions={out.positions}
              boundary={
                selected === "l0" || selected === "l2"
                  ? {
                      end: selected === "l0" ? "b" : "a",
                      move: (delta) => {
                        const j = selected === "l0" ? 0 : 1;
                        const value = Math.max(
                          j ? 0.45 : 0.15,
                          Math.min(j ? 0.8 : 0.4, out.cuts[j]! + delta),
                        );
                        edit(fit, "cut" + j, scale, {
                          ...plan,
                          targets: {},
                          cuts: out.cuts.map((v, i) => (i === j ? value : v)),
                        });
                      },
                    }
                  : undefined
              }
              scale={out.dimensions[0]! / w.L}
              gauge={
                !measure && !compare && !fine ? out.gauges[selected] : undefined
              }
              active={compare ? null : active}
              wire={wire}
              measure={measure && !compare}
              actions={scene}
              onRotate={() => setView("")}
              onMeasure={setMeasureInfo}
              onError={() =>
                setError("浏览器无法启动 WebGL，请开启硬件加速后重试。")
              }
            />
          )}
          <div className="filename">
            <Box />
            <strong>{doc?.file.name ?? "鞋模"}</strong>
            {doc?.sample && <span>示例</span>}
          </div>
          {doc && (
            <div className="recognition">
              <button
                aria-pressed={showZones}
                onClick={() => setShowZones(!showZones)}
              >
                <Focus />
                {showZones ? "隐藏分区" : "查看分区"}
              </button>
              <span>
                {doc.guess.uncertain
                  ? "方向待复核"
                  : doc.cfg.reverse !== doc.guess.reverse
                    ? "已手动调向"
                    : "已识别"}{" "}
                ·{" "}
                {src?.heelType === "separate"
                  ? "独立跟"
                  : src?.heelType === "wedge"
                    ? "坡跟"
                    : "平底 / 低跟"}
              </span>
            </div>
          )}
          <div className="views">
            {(["立体", "侧视", "俯视", "后视"] as Camera[]).map((v) => (
              <button
                key={v}
                aria-pressed={view === v}
                onClick={() => action(v)}
              >
                {v}
              </button>
            ))}
          </div>
          <div className="tools">
            <button
              title="回到初始视角"
              aria-label="回到初始视角"
              onClick={() => action("立体")}
            >
              <Focus />
            </button>
            <button
              title="网格线框"
              aria-label="网格线框"
              aria-pressed={wire}
              onClick={() => setWire(!wire)}
            >
              <Layers2 />
            </button>
            <button
              title="两点测距"
              aria-label="两点测距"
              aria-pressed={measure}
              disabled={compare}
              onClick={() => setMeasure(!measure)}
            >
              <Ruler />
            </button>
            <hr />
            <button
              title="放大"
              aria-label="放大"
              onClick={() => scene.current?.zoom(1.18)}
            >
              <Plus />
            </button>
            <button
              title="缩小"
              aria-label="缩小"
              onClick={() => scene.current?.zoom(1 / 1.18)}
            >
              <Minus />
            </button>
          </div>
          <button
            className="compare"
            disabled={!doc || busy}
            aria-pressed={compare}
            onClick={() => {
              if (!compare) setMeasure(false);
              setCompare(!compare);
            }}
          >
            <ArrowLeftRight />
            {compare ? "返回改款" : "对照原件"}
          </button>
          {(measure || measureInfo) && !compare && (
            <div className="measure-panel">
              <Ruler />
              {!measureInfo && <span>点击模型表面选择起点</span>}
              {measureInfo?.count === 1 && <span>点击模型表面选择终点</span>}
              {measureInfo?.count === 2 && (
                <div className="measure-readout">
                  <strong>{measureInfo.distance.toFixed(2)} mm</strong>
                  <span>
                    ΔX {measureInfo.dx.toFixed(2)} · ΔY{" "}
                    {measureInfo.dy.toFixed(2)} · ΔZ {measureInfo.dz.toFixed(2)}
                  </span>
                </div>
              )}
              {measureInfo && (
                <button
                  type="button"
                  title="清除测量点"
                  aria-label="清除测量点"
                  onClick={() => scene.current?.clearMeasure()}
                >
                  清除
                </button>
              )}
              {measure && (
                <button
                  type="button"
                  title="退出测距"
                  aria-label="退出测距"
                  onClick={() => setMeasure(false)}
                >
                  <X />
                </button>
              )}
            </div>
          )}
          {doc?.sample && (
            <p className="drop-tip">将 STL 拖入画布，替换示例鞋</p>
          )}
          {out && (
            <div className="ruler">
              <Move3d />
              {out.dimensions.map((v, i) => (
                <span key={i}>
                  {["长", "宽", "高"][i]} <b>{v.toFixed(2)}</b>
                </span>
              ))}{" "}
              mm
            </div>
          )}
          {busy && (
            <div role="status">
              <span className="spin" />
              正在计算鞋模<button onClick={stop}>取消</button>
            </div>
          )}
          {error && (
            <div role="alert">
              {error}
              <button aria-label="关闭提示" onClick={() => setError("")}>
                <X />
              </button>
            </div>
          )}
        </div>
        <aside>
          <div className="heading">
            <h2>
              <SlidersHorizontal />
              尺寸调整
            </h2>
            <button
              onClick={() => edit(zero, "", 1, blank)}
              disabled={
                (!keys.some((k) => fit[k]) && scale === 1 && plan === blank) ||
                busy
              }
            >
              <RotateCcw />
              重置尺寸
            </button>
          </div>
          <p className="note">
            {!fine
              ? "拖动滑杆或输入数值，模型同步更新。Esc 取消输入。"
              : scaleFocus
                ? "等比例缩放整个鞋模，同步影响导出尺寸"
                : active
                  ? names[active]
                  : "相对当前鞋模的调整量，单位 mm"}
          </p>
          <fieldset disabled={!doc || busy || compare}>
            <button className="compareMode" onClick={() => setFine(!fine)}>
              {fine ? "返回目标尺寸" : "切换到原版微调"}
            </button>
            {!fine && out && (
              <SizePanel
                key={doc?.file.name}
                model={out}
                plan={plan}
                select={select}
                change={(v, k) => edit(fit, k, scale, v)}
              />
            )}
            {fine && (
              <>
                <ScaleSlider
                  value={scale}
                  onChange={(v) => edit(fit, "scale", v)}
                  focus={setScaleFocus}
                />
                {w &&
                  keys.map((k) => (
                    <Slider
                      key={k}
                      id={k}
                      value={fit[k]}
                      bound={limits(k, w)}
                      onChange={(v) => edit({ ...fit, [k]: v }, k)}
                      focus={setActive}
                    />
                  ))}
              </>
            )}
          </fieldset>
          {doc && (
            <div className="direction">
              <span>
                原件鞋头{" "}
                <b>
                  {doc.cfg.reverse ? "−" : "+"}
                  {doc.guess.axis}
                </b>
              </span>
              <button
                disabled={busy || compare || !!dirty}
                onClick={() =>
                  load(
                    doc.file,
                    { ...doc.cfg, reverse: !doc.cfg.reverse },
                    doc.sample,
                    fit,
                    doc.base,
                    scale,
                    blank,
                  )
                }
              >
                <ArrowLeftRight />
                调转方向
              </button>
            </div>
          )}
          <details>
            <summary>
              鞋型与方向 <ChevronDown />
            </summary>
            <fieldset disabled={!doc || busy || compare}>
              <label>
                鞋头方向
                <select
                  value={Number(draft.reverse)}
                  onChange={(e) =>
                    setDraft({ ...draft, reverse: !!+e.target.value })
                  }
                >
                  <option value={0}>朝向 +{doc?.guess.axis}</option>
                  <option value={1}>朝向 −{doc?.guess.axis}</option>
                </select>
              </label>
              <label>
                左右方向
                <select
                  value={draft.side}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      side: e.target.value as "left" | "right",
                    })
                  }
                >
                  <option value="left">保留原侧</option>
                  <option value="right">镜像另一侧</option>
                </select>
              </label>
              <label>
                基础外长 mm
                <input
                  type="number"
                  min="15"
                  max="350"
                  placeholder="原尺寸"
                  value={draft.length ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      length: e.target.value
                        ? Number(e.target.value)
                        : undefined,
                    })
                  }
                />
              </label>
              <label>
                鞋头延长 mm
                <input
                  type="number"
                  min="0"
                  max="8"
                  step=".1"
                  value={draft.toe}
                  onChange={(e) => setDraft({ ...draft, toe: +e.target.value })}
                />
              </label>
              <label>
                跟型
                <select
                  value={draft.kind}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      kind: e.target.value as HeelEdit["kind"],
                    })
                  }
                >
                  <option value="wedge">保留原跟</option>
                  <option value="column">圆柱跟</option>
                  <option value="flare">收腰跟</option>
                </select>
              </label>
              {draft.kind !== "wedge" && (
                <label>
                  跟底占外长 %
                  <input
                    type="number"
                    min="6"
                    max="17"
                    value={draft.diameter}
                    onChange={(e) =>
                      setDraft({ ...draft, diameter: +e.target.value })
                    }
                  />
                </label>
              )}
              <label>
                特六低坡试样
                <input
                  type="checkbox"
                  checked={draft.flat}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      flat: e.target.checked,
                      length: e.target.checked ? 33 : undefined,
                    })
                  }
                />
              </label>
              {draft.flat && (
                <label>
                  33 mm 时跟差 mm
                  <input
                    type="number"
                    min="0"
                    max="5"
                    step=".1"
                    value={draft.rise}
                    onChange={(e) =>
                      setDraft({ ...draft, rise: +e.target.value })
                    }
                  />
                </label>
              )}
              <p>
                换跟和低坡试样仅用于连续坡跟。请确认原件的鞋头方向，鞋底须朝下。
              </p>
              {draft.ball !== 0 && (
                <label>
                  旧版前掌增宽 mm
                  <input
                    type="number"
                    value={draft.ball}
                    onChange={(e) =>
                      setDraft({ ...draft, ball: +e.target.value })
                    }
                  />
                </label>
              )}
              {dirty && (
                <div className="apply">
                  <button onClick={() => doc && setDraft(doc.cfg)}>取消</button>
                  <button
                    className="primary"
                    onClick={() =>
                      doc &&
                      load(
                        doc.file,
                        draft,
                        doc.sample,
                        fit,
                        doc.base,
                        scale,
                        plan,
                      )
                    }
                  >
                    <Check />
                    应用鞋型
                  </button>
                </div>
              )}
            </fieldset>
          </details>
          {dirty && <small>鞋型修改待应用</small>}
          <p className="footnote">
            后帮包住脚跟，鞋跟支撑鞋底。调整后请复核内腔与壁厚。
          </p>
        </aside>
      </section>
      <footer>
        <span>
          <ShieldCheck />
          本地处理
        </span>
        <span>
          <Mouse />
          左键拖空白旋转　拖鞋模移动　右键或中键平移　滚轮缩放
        </span>
        <span>{src?.mesh.stats.triangleCount.toLocaleString()} 个三角面</span>
      </footer>
      {drag && (
        <div className="drag">
          <FolderOpen />
          松开以打开 STL
        </div>
      )}
    </main>
  );
}
