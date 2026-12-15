import { useEffect, useRef } from "react";
import * as T from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { keys, type Key, type Source, type Weights } from "../fit.js";
export type Camera = "立体" | "侧视" | "俯视" | "后视";
export type MeasureInfo = {
  count: 0 | 1 | 2;
  distance: number;
  dx: number;
  dy: number;
  dz: number;
};
export type SceneActions = {
  look: (view: Camera) => void;
  zoom: (ratio: number) => void;
  clearMeasure: () => void;
};
type SurfacePoint = {
  faceIndex: number;
  bary: [number, number, number];
};
function evalSurfacePoint(
  g: T.BufferGeometry,
  pt: SurfacePoint,
  out: T.Vector3,
) {
  const pos = g.getAttribute("position");
  const idx = g.getIndex();
  if (!pos || !idx) return false;
  const base = pt.faceIndex * 3;
  if (base + 2 >= idx.count) return false;
  const i0 = idx.getX(base),
    i1 = idx.getX(base + 1),
    i2 = idx.getX(base + 2);
  const [u, v, w] = pt.bary;
  out.set(
    pos.getX(i0) * u + pos.getX(i1) * v + pos.getX(i2) * w,
    pos.getY(i0) * u + pos.getY(i1) * v + pos.getY(i2) * w,
    pos.getZ(i0) * u + pos.getZ(i1) * v + pos.getZ(i2) * w,
  );
  return true;
}
export function ShoeStage({
  boundary,
  gauge,
  zones,
  reference,
  src,
  w,
  positions,
  scale = 1,
  active,
  wire,
  measure = false,
  actions,
  onRotate,
  onMeasure,
  onError,
}: {
  boundary?: { end: string; move: (v: number) => void };
  gauge?: import("../sizing").Gauge;
  zones: boolean;
  reference: Source;
  src: Source;
  w: Weights;
  positions: Float32Array;
  scale?: number;
  active: Key | null;
  wire: boolean;
  measure?: boolean;
  actions: React.MutableRefObject<SceneActions | null>;
  onRotate: () => void;
  onMeasure?: (info: MeasureInfo | null) => void;
  onError: () => void;
}) {
  const grab = useRef<{ x: number; y: number } | null>(null);
  const guide = useRef(gauge);
  guide.current = gauge;
  const host = useRef<HTMLDivElement>(null);
  const measureRef = useRef(measure);
  measureRef.current = measure;
  const onMeasureRef = useRef(onMeasure);
  onMeasureRef.current = onMeasure;
  const live = useRef<{
    g: T.BufferGeometry;
    draw: () => void;
    mat: T.MeshStandardMaterial;
    shoe: T.Mesh;
    syncMeasure: () => void;
    hideHover: () => void;
  } | null>(null);
  useEffect(() => {
    const el = host.current!;
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
      });
    } catch {
      onError();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.14;
    el.append(renderer.domElement);
    const box = reference.mesh.stats.boundsMm,
      L = box.max[0] - box.min[0],
      H = box.max[2] - box.min[2];
    const scene = new T.Scene(),
      cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 20 * L);
    const gen = new T.PMREMGenerator(renderer),
      room = new RoomEnvironment(),
      env = gen.fromScene(room, 0.06);
    scene.environment = env.texture;
    scene.environmentIntensity = 0.72;
    room.dispose();
    gen.dispose();
    const g = new T.BufferGeometry();
    const mat = new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.53,
      metalness: 0.12,
      side: T.DoubleSide,
    });
    const shoe = new T.Mesh(g, mat);
    shoe.castShadow = true;
    shoe.receiveShadow = true;
    scene.add(shoe);
    // Measurement overlay (attached to shoe so dragging the shoe moves markers with it).
    const measureGroup = new T.Group();
    shoe.add(measureGroup);
    const dotGeo = new T.SphereGeometry(L * 0.012, 16, 12);
    const dotMat = new T.MeshBasicMaterial({
      color: 0xab3a26,
      depthTest: false,
    });
    const hoverMat = new T.MeshBasicMaterial({
      color: 0xd96b30,
      depthTest: false,
      transparent: true,
      opacity: 0.78,
    });
    const dotA = new T.Mesh(dotGeo, dotMat);
    const dotB = new T.Mesh(dotGeo, dotMat);
    const hoverDot = new T.Mesh(dotGeo, hoverMat);
    dotA.renderOrder = 10;
    dotB.renderOrder = 10;
    hoverDot.renderOrder = 10;
    dotA.visible = false;
    dotB.visible = false;
    hoverDot.visible = false;
    const lineGeo = new T.BufferGeometry().setFromPoints([
      new T.Vector3(),
      new T.Vector3(),
    ]);
    const lineMat = new T.LineBasicMaterial({
      color: 0xab3a26,
      depthTest: false,
      transparent: true,
      opacity: 0.95,
    });
    const measureLine = new T.Line(lineGeo, lineMat);
    measureLine.renderOrder = 9;
    measureLine.visible = false;
    measureLine.frustumCulled = false;
    measureGroup.add(measureLine, dotA, dotB, hoverDot);
    let picked: SurfacePoint[] = [];
    const posA = new T.Vector3();
    const posB = new T.Vector3();
    const midPos = new T.Vector3();
    const syncMeasure = () => {
      const hasA = picked[0] ? evalSurfacePoint(g, picked[0], posA) : false;
      const hasB =
        hasA && picked[1] ? evalSurfacePoint(g, picked[1], posB) : false;
      dotA.visible = hasA;
      dotB.visible = hasB;
      measureLine.visible = hasA && hasB;
      if (hasA) dotA.position.copy(posA);
      if (hasB) {
        dotB.position.copy(posB);
        lineGeo.setFromPoints([posA, posB]);
        midPos.copy(posA).add(posB).multiplyScalar(0.5);
      }
      const badge = el.querySelector<HTMLElement>("[data-measure-badge]");
      if (badge) {
        badge.style.display = hasA && hasB ? "block" : "none";
        if (hasA && hasB) {
          badge.textContent = posA.distanceTo(posB).toFixed(2) + " mm";
        }
      }
      if (!hasA) {
        onMeasureRef.current?.(null);
      } else if (!hasB) {
        onMeasureRef.current?.({ count: 1, distance: 0, dx: 0, dy: 0, dz: 0 });
      } else {
        onMeasureRef.current?.({
          count: 2,
          distance: posA.distanceTo(posB),
          dx: Math.abs(posB.x - posA.x),
          dy: Math.abs(posB.y - posA.y),
          dz: Math.abs(posB.z - posA.z),
        });
      }
    };
    const clearMeasure = () => {
      picked = [];
      hoverDot.visible = false;
      syncMeasure();
      draw();
    };
    const light = new T.DirectionalLight(0xfff1de, 2.0);
    light.position.set(-L, -L, 3 * L);
    light.castShadow = true;
    light.shadow.mapSize.set(2048, 2048);
    Object.assign(light.shadow.camera, {
      left: -L * 1.3,
      right: L * 1.3,
      bottom: -L * 1.3,
      top: L * 1.3,
      near: L * 0.05,
      far: L * 7,
    });
    light.shadow.normalBias = L * 0.001;
    light.shadow.bias = -0.00015;
    const bounce = new T.DirectionalLight(0xffebd7, 1.1);
    bounce.position.set(0, 2, 1);
    const floor = new T.Mesh(
      new T.PlaneGeometry(L * 5, L * 5),
      new T.ShadowMaterial({ opacity: 0.2, color: 0x433121 }),
    );
    floor.receiveShadow = true;
    floor.position.z = -0.001 * L;
    const grid = new T.GridHelper(L * 2.4, 24, 0xbeb5a6, 0xbeb5a6);
    grid.rotation.x = Math.PI / 2;
    grid.material.transparent = true;
    grid.material.opacity = 0.27;
    grid.material.depthWrite = false;
    scene.add(light, bounce, floor, grid);
    // OrbitControls caches the up-axis transform during construction.
    cam.up.set(0, 0, 1);
    const controls = new OrbitControls(cam, renderer.domElement);
    controls.mouseButtons.LEFT = T.MOUSE.ROTATE;
    controls.mouseButtons.MIDDLE = T.MOUSE.PAN;
    controls.mouseButtons.RIGHT = T.MOUSE.PAN;
    controls.enableZoom = true;
    controls.zoomToCursor = false;
    controls.minZoom = 0.1;
    controls.maxZoom = 24;
    const draw = () => {
      const coords = g.getAttribute("position");
      if (!coords) return;
      const markerScale = 1 / Math.max(0.4, cam.zoom);
      dotA.scale.setScalar(markerScale);
      dotB.scale.setScalar(markerScale);
      hoverDot.scale.setScalar(markerScale * 0.85);
      renderer.render(scene, cam);
      const mark = guide.current,
        svg = el.querySelector<SVGSVGElement>(".gauge");
      if (mark && svg) {
        const project = (v: number[]) => {
          const p = new T.Vector3().fromArray(v).add(shoe.position);
          p.x -= (g.boundingBox!.max.x - g.boundingBox!.min.x) / 2;
          p.project(cam);
          return {
            x: ((1 + p.x) * el.clientWidth) / 2,
            y: ((1 - p.y) * el.clientHeight) / 2,
          };
        };
        const a = project(mark.a),
          b = project(mark.b);
        const handle = svg.querySelector("circle");
        if (handle) {
          const end = handle.dataset.end === "a" ? a : b;
          handle.setAttribute("cx", String(end.x));
          handle.setAttribute("cy", String(end.y));
          const start = project([0, 0, 0]),
            finish = project([
              g.boundingBox!.max.x - g.boundingBox!.min.x,
              0,
              0,
            ]);
          handle.dataset.dx = String(finish.x - start.x);
          handle.dataset.dy = String(finish.y - start.y);
        }
        const line = svg.querySelector("line")!,
          text = svg.querySelector("text")!;
        for (const [key, v] of Object.entries({
          x1: a.x,
          x2: b.x,
          y1: a.y,
          y2: b.y,
        }))
          line.setAttribute(key, String(v));
        text.setAttribute("x", String((a.x + b.x) / 2));
        text.setAttribute("y", String((a.y + b.y) / 2 - 10));
      }
      el.querySelectorAll<HTMLElement>("[data-mark]").forEach((label) => {
        const idx = Number(label.dataset.mark);
        if (!Number.isInteger(idx) || idx >= coords.count) return;
        const p = new T.Vector3()
          .fromBufferAttribute(coords, idx)
          .add(shoe.position)
          .project(cam);
        label.style.left = 50 + 50 * p.x + "%";
        label.style.top = 50 - 50 * p.y + "%";
      });
      const badge = el.querySelector<HTMLElement>("[data-measure-badge]");
      if (badge && measureLine.visible) {
        const p = midPos.clone().add(shoe.position).project(cam);
        badge.style.left = 50 + 50 * p.x + "%";
        badge.style.top = 50 - 50 * p.y + "%";
      }
    };
    const center = new T.Vector3(0, 0, H * 0.45);
    let free = false;
    let direction = new T.Vector3();
    const rotate = () => {
      const next = cam.getWorldDirection(new T.Vector3());
      if (free && next.distanceToSquared(direction) > 1e-10) onRotate();
      direction = next;
      draw();
    };
    function look(view: Camera) {
      free = false;
      const point = {
        立体: [1.85, -4.5, 2.05],
        侧视: [0, -5, 0],
        俯视: [0, -0.001, 5],
        后视: [-5, 0, 0],
      }[view];
      const bounds = g.boundingBox;
      const ratio = bounds
        ? Math.max(
            (bounds.max.x - bounds.min.x) / L,
            bounds.max.z / H,
            (bounds.max.y - bounds.min.y) / L,
          )
        : 1;
      center.z = (bounds?.max.z ?? H) * 0.45;
      cam.position.fromArray(point).multiplyScalar(L).add(center);
      shoe.position.set(0, 0, 0);
      controls.target.copy(center);
      cam.zoom = Math.min(
        controls.maxZoom,
        Math.max(controls.minZoom, 1 / ratio),
      );
      cam.updateProjectionMatrix();
      controls.update();
      grid.visible = view === "立体";
      draw();
      free = true;
    }
    controls.addEventListener("change", rotate);
    // Prepare-view gestures. Keep placement separate from the editable STL.
    const canvas = renderer.domElement;
    const ray = new T.Raycaster();
    let drag:
      | { id: number; x: number; y: number; start: T.Vector3 }
      | undefined;
    let pickDown: { x: number; y: number } | undefined;
    const va = new T.Vector3(),
      vb = new T.Vector3(),
      vc = new T.Vector3(),
      baryOut = new T.Vector3();
    function hitSurface(
      e: PointerEvent,
    ): { sp: SurfacePoint; local: T.Vector3 } | null {
      const rect = canvas.getBoundingClientRect();
      ray.setFromCamera(
        new T.Vector2(
          (2 * (e.clientX - rect.left)) / rect.width - 1,
          1 - (2 * (e.clientY - rect.top)) / rect.height,
        ),
        cam,
      );
      const hits = ray.intersectObject(shoe, false);
      const hit = hits[0];
      if (!hit || hit.faceIndex == null) return null;
      const pos = g.getAttribute("position");
      const idx = g.getIndex();
      if (!pos || !idx) return null;
      const base = hit.faceIndex * 3;
      const i0 = idx.getX(base),
        i1 = idx.getX(base + 1),
        i2 = idx.getX(base + 2);
      va.fromBufferAttribute(pos, i0);
      vb.fromBufferAttribute(pos, i1);
      vc.fromBufferAttribute(pos, i2);
      const local = hit.point.clone().sub(shoe.position);
      const snapRadius = (0.025 * L) / Math.max(0.4, cam.zoom);
      const d0 = local.distanceTo(va),
        d1 = local.distanceTo(vb),
        d2 = local.distanceTo(vc);
      const minD = Math.min(d0, d1, d2);
      if (minD < snapRadius) {
        if (minD === d0)
          return {
            sp: { faceIndex: hit.faceIndex, bary: [1, 0, 0] },
            local: va.clone(),
          };
        if (minD === d1)
          return {
            sp: { faceIndex: hit.faceIndex, bary: [0, 1, 0] },
            local: vb.clone(),
          };
        return {
          sp: { faceIndex: hit.faceIndex, bary: [0, 0, 1] },
          local: vc.clone(),
        };
      }
      T.Triangle.getBarycoord(local, va, vb, vc, baryOut);
      return {
        sp: {
          faceIndex: hit.faceIndex,
          bary: [baryOut.x, baryOut.y, baryOut.z],
        },
        local,
      };
    }
    function start(e: PointerEvent) {
      if (measureRef.current) {
        if (e.pointerType === "mouse" && e.button === 0) {
          pickDown = { x: e.clientX, y: e.clientY };
        }
        return;
      }
      if (
        e.pointerType !== "mouse" ||
        e.button !== 0 ||
        e.ctrlKey ||
        e.shiftKey ||
        drag
      )
        return;
      const rect = canvas.getBoundingClientRect();
      ray.setFromCamera(
        new T.Vector2(
          (2 * (e.clientX - rect.left)) / rect.width - 1,
          1 - (2 * (e.clientY - rect.top)) / rect.height,
        ),
        cam,
      );
      if (!ray.intersectObject(shoe, false).length) return;
      e.stopImmediatePropagation();
      canvas.setPointerCapture(e.pointerId);
      drag = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        start: shoe.position.clone(),
      };
    }
    function screenDelta(dx: number, dy: number) {
      const pixel = (cam.right - cam.left) / (canvas.clientWidth * cam.zoom);
      return new T.Vector3(dx * pixel, -dy * pixel, 0).applyQuaternion(
        cam.quaternion,
      );
    }
    function move(e: PointerEvent) {
      if (measureRef.current && !drag) {
        const res = hitSurface(e);
        if (res) {
          hoverDot.position.copy(res.local);
          hoverDot.visible = true;
        } else {
          hoverDot.visible = false;
        }
        draw();
        return;
      }
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) < 3 && shoe.position.equals(drag.start)) return;
      const delta = screenDelta(dx, dy);
      const forward = cam.getWorldDirection(new T.Vector3());
      // At a grazing angle the plate ray is ill-conditioned. Slide horizontally.
      if (Math.abs(forward.z) > 0.15)
        delta.addScaledVector(forward, -delta.z / forward.z);
      else delta.copy(screenDelta(dx, 0));
      delta.z = 0;
      shoe.position.copy(drag.start).add(delta);
      draw();
    }
    function end(e: PointerEvent) {
      if (drag?.id === e.pointerId) drag = undefined;
    }
    function pickUp(e: PointerEvent) {
      if (!measureRef.current || !pickDown || e.button !== 0) return;
      const moved = Math.hypot(e.clientX - pickDown.x, e.clientY - pickDown.y);
      pickDown = undefined;
      if (moved >= 4) return;
      const res = hitSurface(e);
      if (!res) return;
      if (picked.length >= 2) {
        picked = [res.sp];
      } else {
        picked = [...picked, res.sp];
      }
      syncMeasure();
      draw();
    }
    function leaveCanvas() {
      if (hoverDot.visible) {
        hoverDot.visible = false;
        draw();
      }
    }
    function zoom(r: number) {
      cam.zoom = Math.max(
        controls.minZoom,
        Math.min(controls.maxZoom, cam.zoom * r),
      );
      cam.updateProjectionMatrix();
      draw();
    }
    function wheel(e: WheelEvent) {
      e.preventDefault();
      e.stopImmediatePropagation();
      // Browser wheel events report pixels, lines or pages rather than notches.
      const unit = e.deltaMode === 1 ? 3 : e.deltaMode === 2 ? 1 : 100;
      if (e.shiftKey) {
        const delta = screenDelta(
          (-20 * e.deltaX) / unit,
          (-20 * e.deltaY) / unit,
        );
        cam.position.add(delta);
        controls.target.add(delta);
        controls.update();
        return;
      }
      const steps = T.MathUtils.clamp(-e.deltaY / unit, -4, 4);
      zoom(1 / (1 - 0.1 * steps));
    }
    canvas.addEventListener("wheel", wheel, { capture: true, passive: false });
    canvas.addEventListener("pointerdown", start, true);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", pickUp);
    canvas.addEventListener("pointerleave", leaveCanvas);
    canvas.addEventListener("lostpointercapture", end);
    const fit = () => {
      const width = el.clientWidth,
        height = el.clientHeight;
      if (!width || !height) return;
      controls.rotateSpeed = height / 900;
      const half = Math.max(0.66 * L, ((0.7 * H + 0.16 * L) * width) / height);
      cam.right = half;
      cam.left = -half;
      cam.top = (half * height) / width;
      cam.bottom = -cam.top;
      cam.updateProjectionMatrix();
      renderer.setSize(width, height);
      draw();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    actions.current = { look, zoom, clearMeasure };
    live.current = {
      g,
      draw,
      mat,
      shoe,
      syncMeasure,
      hideHover: leaveCanvas,
    };
    clearMeasure();
    look("立体");
    fit();
    return () => {
      actions.current = null;
      live.current = null;
      canvas.removeEventListener("wheel", wheel, true);
      canvas.removeEventListener("pointerdown", start, true);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", pickUp);
      canvas.removeEventListener("pointerleave", leaveCanvas);
      canvas.removeEventListener("lostpointercapture", end);
      ro.disconnect();
      controls.dispose();
      if (shoe.geometry !== g) shoe.geometry.dispose();
      g.dispose();
      dotGeo.dispose();
      dotMat.dispose();
      hoverMat.dispose();
      lineGeo.dispose();
      lineMat.dispose();
      mat.dispose();
      floor.geometry.dispose();
      floor.material.dispose();
      grid.dispose();
      env.dispose();
      light.shadow.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [reference]);
  useEffect(() => {
    const state = live.current;
    if (!state) return;
    const { g, mat, draw } = state;
    if (g.index?.array !== src.mesh.indices) {
      g.setIndex(new T.BufferAttribute(src.mesh.indices, 1));
      g.setAttribute(
        "color",
        new T.BufferAttribute(new Float32Array(positions.length), 3),
      );
      g.deleteAttribute("normal");
    }
    g.setAttribute("position", new T.BufferAttribute(positions.slice(), 3));
    g.computeBoundingBox();
    g.translate(
      -src.mesh.stats.boundsMm.min[0] * scale - (w.L * scale) / 2,
      0,
      0,
    );
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const anchors = [
      [0.12, 0.97],
      [0.14, 0.1],
      [0.58, 0.86],
      [0.75, 0.26],
      [0.96, 0.15],
    ];
    const pts = g.getAttribute("position");
    host.current
      ?.querySelectorAll<HTMLElement>("[data-mark]")
      .forEach((tag, j) => {
        const [x, z] = anchors[j]!;
        let best = Infinity,
          idx = 0;
        for (let i = 0; i < pts.count; i++) {
          const u =
            (pts.getX(i) - g.boundingBox!.min.x) /
            (g.boundingBox!.max.x - g.boundingBox!.min.x);
          const loss =
            5 * (u - x!) ** 2 +
            0.12 * (pts.getZ(i) / g.boundingBox!.max.z - z!) ** 2 +
            0.05 * (pts.getY(i) / w.W + 0.38) ** 2;
          if (loss < best) {
            best = loss;
            idx = i;
          }
        }
        tag.dataset.mark = String(idx);
      });
    const base = new T.Color(0x76142a),
      accent = new T.Color(0xd96b30),
      c = new T.Color();
    const color = g.getAttribute("color"),
      id = active ? keys.indexOf(active) - 1 : -2;
    for (let i = 0; i < color.count; i++) {
      const amount =
        id === -2
          ? 0
          : id === -1
            ? w.travel[i]!
            : w.mask[4 * i + id]! *
              (id === 0 || id === 3 ? 2 * Math.abs(w.spread[i]!) : 1);
      c.copy(base).lerp(accent, amount * 0.65);
      color.setXYZ(i, c.r, c.g, c.b);
    }
    color.needsUpdate = true;
    mat.wireframe = wire;
    if (state.shoe.geometry !== g) state.shoe.geometry.dispose();
    state.shoe.geometry = g;
    if (src.mesh.stats.triangleCount < 20000) {
      state.shoe.geometry = toCreasedNormals(g, 0.85);
    }
    state.syncMeasure();
    draw();
  }, [src, positions, scale, active, wire, w, reference]);
  useEffect(() => {
    if (!measure) live.current?.hideHover();
  }, [measure]);
  useEffect(() => {
    live.current?.draw();
  }, [gauge]);
  return (
    <div
      className={
        (zones ? "stage visible" : "stage") + (measure ? " measuring" : "")
      }
      ref={host}
      aria-label="三维鞋模，左键拖空白旋转，拖鞋模移动，右键或中键平移，滚轮缩放"
    >
      {["后帮", "鞋跟", "脚背", "前掌", "鞋头"].map((s, i) => (
        <span key={s} className={"tag mark" + i} data-mark="0">
          {s}
        </span>
      ))}
      {gauge && (
        <svg className="gauge">
          <line />
          {boundary && (
            <circle
              data-end={boundary.end}
              r="8"
              fill="#b24024"
              stroke="white"
              strokeWidth="2"
              style={{
                pointerEvents: "all",
                cursor: "ew-resize",
                touchAction: "none",
              }}
              onPointerDown={(e) => {
                grab.current = { x: e.clientX, y: e.clientY };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onLostPointerCapture={() => {
                grab.current = null;
              }}
              onPointerMove={(e) => {
                if (!grab.current) return;
                const dx = Number(e.currentTarget.dataset.dx),
                  dy = Number(e.currentTarget.dataset.dy),
                  den = dx * dx + dy * dy;
                if (den < 900) return;
                const delta =
                  ((e.clientX - grab.current.x) * dx +
                    (e.clientY - grab.current.y) * dy) /
                  den;
                if (Math.abs(delta) > 0.002) {
                  grab.current = { x: e.clientX, y: e.clientY };
                  boundary.move(delta);
                }
              }}
            />
          )}
          <text>{gauge.value.toFixed(2)} mm</text>
        </svg>
      )}
      <span className="measure-badge" data-measure-badge="" />
    </div>
  );
}
