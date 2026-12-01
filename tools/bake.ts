// Bake the CC0 RobotExpressive run/idle cycles into a compact vertex-animation
// file (public/models/robot.bin): one simplified topology shared by every
// frame, per-vertex material class, and per-frame positions.
// Run in the dev server at /tools/bake.html (scripted via Playwright).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptSimplifier } from 'meshoptimizer';

const CLASS: Record<string, number> = { Main: 0, Grey: 1, Black: 2 };

async function bake(targetTris: number) {
  await MeshoptSimplifier.ready;
  const gltf = await new GLTFLoader().loadAsync('/models/robot.glb');
  const root = gltf.scene;
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  const mixer = new THREE.AnimationMixer(root);
  // merged topology
  const cls: number[] = [];
  const idx: number[] = [];
  let V = 0;
  for (const m of meshes) {
    const g = m.geometry;
    const n = g.getAttribute('position').count;
    const c = CLASS[(m.material as THREE.Material).name] ?? 1;
    for (let i = 0; i < n; i++) cls.push(c);
    const ix = g.index!;
    for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + V);
    V += n;
  }
  const v = new THREE.Vector3();
  const sample = (clipName: string, t: number): Float32Array => {
    const clip = THREE.AnimationClip.findByName(gltf.animations, clipName)!;
    mixer.stopAllAction();
    const a = mixer.clipAction(clip);
    a.reset().play();
    mixer.setTime(t);
    root.updateMatrixWorld(true);
    const out = new Float32Array(V * 3);
    let o = 0;
    for (const m of meshes) {
      const sk = m as THREE.SkinnedMesh;
      if (sk.isSkinnedMesh) sk.skeleton.update();
      const n = m.geometry.getAttribute('position').count;
      for (let i = 0; i < n; i++) {
        m.getVertexPosition(i, v);
        v.applyMatrix4(m.matrixWorld);
        out[o++] = v.x;
        out[o++] = v.y;
        out[o++] = v.z;
      }
    }
    return out;
  };
  const clips: Record<string, Float32Array[]> = {};
  const want: Record<string, number> = { Running: 10, Idle: 8, Punch: 8 };
  for (const [name, frames] of Object.entries(want)) {
    const clip = THREE.AnimationClip.findByName(gltf.animations, name)!;
    clips[name] = [];
    for (let f = 0; f < frames; f++) clips[name].push(sample(name, (f / frames) * clip.duration));
  }
  // normalise: feet on y=0, centred, height 1 (from idle frame 0)
  const ref = clips.Idle[0];
  let minY = 1e9, maxY = -1e9, cx = 0, cz = 0;
  for (let i = 0; i < V; i++) {
    minY = Math.min(minY, ref[i * 3 + 1]);
    maxY = Math.max(maxY, ref[i * 3 + 1]);
    cx += ref[i * 3];
    cz += ref[i * 3 + 2];
  }
  cx /= V;
  cz /= V;
  const h = maxY - minY;
  for (const frames of Object.values(clips)) for (const f of frames) for (let i = 0; i < V; i++) {
    f[i * 3] = (f[i * 3] - cx) / h;
    f[i * 3 + 1] = (f[i * 3 + 1] - minY) / h;
    f[i * 3 + 2] = (f[i * 3 + 2] - cz) / h;
  }
  // weld duplicate vertices (same mesh, same material, same rest position) so the
  // simplifier sees one connected surface instead of thousands of split faces
  const meshOf = new Int32Array(V);
  {
    let o = 0;
    meshes.forEach((m, mi) => {
      const n = m.geometry.getAttribute('position').count;
      for (let i = 0; i < n; i++) meshOf[o++] = mi;
    });
  }
  const rep = new Int32Array(V);
  const seen = new Map<string, number>();
  for (let i = 0; i < V; i++) {
    const k = `${meshOf[i]}:${cls[i]}:${Math.round(ref[i * 3] * 1e4)}:${Math.round(ref[i * 3 + 1] * 1e4)}:${Math.round(ref[i * 3 + 2] * 1e4)}`;
    const r = seen.get(k);
    if (r === undefined) {
      seen.set(k, i);
      rep[i] = i;
    } else rep[i] = r;
  }
  for (let i = 0; i < idx.length; i++) idx[i] = rep[idx[i]];
  // simplify on the idle pose, keep material borders so colours stay crisp
  const src = new Uint32Array(idx);
  let [simp, err] = MeshoptSimplifier.simplify(src, ref, 3, Math.min(src.length, targetTris * 3), 0.08, []);
  console.log('simplify ->', simp.length / 3, 'err', err);
  if (simp.length > targetTris * 3 * 1.3) {
    [simp, err] = MeshoptSimplifier.simplifySloppy(src, ref, 3, null, targetTris * 3, 0.06);
    console.log('sloppy ->', simp.length / 3, 'err', err);
  }
  // compact vertices
  const remap = new Int32Array(V).fill(-1);
  const keep: number[] = [];
  for (const i of simp) if (remap[i] < 0) {
    remap[i] = keep.length;
    keep.push(i);
  }
  const NV = keep.length;
  const index = new Uint16Array(simp.length);
  for (let i = 0; i < simp.length; i++) index[i] = remap[simp[i]];
  const classes = new Uint8Array(NV);
  for (let i = 0; i < NV; i++) classes[i] = cls[keep[i]];
  const header: Record<string, unknown> = { V: NV, I: index.length, clips: {} as Record<string, number> };
  const frameBufs: Float32Array[] = [];
  for (const [name, frames] of Object.entries(clips)) {
    (header.clips as Record<string, number>)[name] = frames.length;
    for (const f of frames) {
      const p = new Float32Array(NV * 3);
      for (let i = 0; i < NV; i++) p.set(f.subarray(keep[i] * 3, keep[i] * 3 + 3), i * 3);
      frameBufs.push(p);
    }
  }
  const hj = new TextEncoder().encode(JSON.stringify(header));
  const pad4 = (n: number) => (n + 3) & ~3;
  const size = 4 + pad4(hj.length) + pad4(NV) + pad4(index.byteLength) + frameBufs.length * NV * 12;
  const buf = new ArrayBuffer(size);
  const dv = new DataView(buf);
  dv.setUint32(0, hj.length, true);
  let off = 4;
  new Uint8Array(buf, off, hj.length).set(hj);
  off += pad4(hj.length);
  new Uint8Array(buf, off, NV).set(classes);
  off += pad4(NV);
  new Uint8Array(buf, off, index.byteLength).set(new Uint8Array(index.buffer));
  off += pad4(index.byteLength);
  for (const f of frameBufs) {
    new Uint8Array(buf, off, f.byteLength).set(new Uint8Array(f.buffer));
    off += f.byteLength;
  }
  let s = '';
  const u8 = new Uint8Array(buf);
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return { b64: btoa(s), info: { V: NV, tris: index.length / 3, srcTris: src.length / 3, err, bytes: size, header } };
}
(window as unknown as { bake: typeof bake }).bake = bake;
