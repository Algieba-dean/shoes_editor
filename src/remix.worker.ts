import { orient } from "./orientation.js";
import url from "manifold-3d/manifold.wasm?url";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { editWedge, initManifold, type HeelEdit } from "./cad/index.js";
self.onmessage = async ({
  data,
}: {
  data: { file: File; settings: HeelEdit; baseline?: boolean; auto?: boolean };
}) => {
  try {
    if (!data.file.size || data.file.size > 50_000_084)
      throw Error("请使用小于 50 MB 的单只鞋模");
    const buf = await data.file.arrayBuffer();
    // Reject invalid binary face counts before STLLoader allocates its arrays.
    if (
      buf.byteLength < 84 ||
      (new DataView(buf).getUint32(80, true) * 50 + 84 !== buf.byteLength &&
        !new TextDecoder()
          .decode(buf.slice(0, 80))
          .trimStart()
          .startsWith("solid"))
    )
      throw Error("STL 文件不完整");
    const geom = new STLLoader().parse(buf);
    const pos = geom.getAttribute("position").array;
    if (!(pos instanceof Float32Array)) throw Error("无法读取三角面");
    const guess = orient(pos);
    if (data.auto) data.settings.reverse = guess.reverse;
    const result = editWedge(await initManifold(url), pos, data.settings);
    const base = data.baseline
      ? editWedge(await initManifold(url), pos, {
          ...data.settings,
          kind: "wedge",
        })
      : undefined;
    self.postMessage({ result, base, guess, settings: data.settings });
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : "模型处理失败",
    });
  }
};
