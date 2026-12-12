import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Resolves a file from /public relative to the deployed base path (works on sub-path hosting). */
export const assetUrl = (path: string) => `${import.meta.env.BASE_URL}${path}`;

let ktx2: KTX2Loader | null = null;

/**
 * One shared KTX2 (Basis Universal) loader: transcoding runs in workers, off the main thread.
 * The transcoder (JS + WASM) is the one shipped with three, emitted by Vite as hashed assets.
 */
export function getKTX2Loader(gl: THREE.WebGLRenderer) {
  if (!ktx2) {
    ktx2 = new KTX2Loader().setWorkerLimit(2);
    ktx2.detectSupport(gl);
  }
  return ktx2;
}

/**
 * drei `useGLTF` extension hook: KTX2 textures (meshopt is handled by drei itself).
 * Typed structurally because drei ships the three-stdlib GLTFLoader, not the three/examples one.
 */
type KTX2Capable = Pick<GLTFLoader, 'setKTX2Loader'> | { setKTX2Loader: (l: never) => unknown };
export const withKTX2 = (gl: THREE.WebGLRenderer) => (loader: KTX2Capable) => {
  (loader as { setKTX2Loader: (l: KTX2Loader) => unknown }).setKTX2Loader(getKTX2Loader(gl));
};

/* ── Roadster line data (see scripts/extract-lines.mjs) ─────────────────────────────────── */
export interface LineData {
  draw: THREE.BufferGeometry;
  wire: THREE.BufferGeometry;
}

export function parseLineData(buffer: ArrayBuffer): LineData {
  const view = new DataView(buffer);
  const headerLength = view.getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength)));
  const base = Math.ceil((4 + headerLength) / 4) * 4;
  const blob = <T extends ArrayBufferView>(name: string, Type: new (b: ArrayBuffer, o: number, l: number) => T, bytesPer: number) => {
    const b = header.blobs[name];
    return new Type(buffer, base + b.offset, b.length / bytesPer);
  };
  const min = header.min as number[];
  const max = header.max as number[];
  const dequant = (src: Uint16Array) => {
    const out = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) {
      const a = i % 3;
      out[i] = min[a] + (src[i] / 65535) * (max[a] - min[a]);
    }
    return out;
  };

  const draw = new THREE.BufferGeometry();
  draw.setAttribute('position', new THREE.BufferAttribute(dequant(blob('drawPosition', Uint16Array, 2)), 3));
  const along = blob('drawAlong', Uint16Array, 2);
  const alongF = new Float32Array(along.length);
  for (let i = 0; i < along.length; i++) alongF[i] = along[i] / 65535;
  draw.setAttribute('aAlong', new THREE.BufferAttribute(alongF, 1));
  draw.setAttribute('aTiming', new THREE.BufferAttribute(new Uint8Array(blob('drawTiming', Uint8Array, 1)), 4, false));
  draw.computeBoundingSphere();

  const wire = new THREE.BufferGeometry();
  wire.setAttribute('position', new THREE.BufferAttribute(dequant(blob('wirePosition', Uint16Array, 2)), 3));
  wire.computeBoundingSphere();
  return { draw, wire };
}
