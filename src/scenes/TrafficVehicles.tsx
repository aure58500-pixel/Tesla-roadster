import { useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { progress } from '../store/experience';
import { TRAFFIC } from '../animations/film';

/**
 * The five Teslas the Roadster flies over in the Kickflip (scene 04): Model 3, Cybercab, Semi,
 * Cybertruck, Model Y. They are modelled procedurally from their published proportions (length,
 * height, wheelbase, wheel size) as extruded side profiles with rounded edges, glass, and real
 * wheels — the camera sees them in profile, where their silhouettes are unmistakable. They are
 * study models, not official 3D data.
 *
 * Profiles: x from the rear bumper (0) to the nose, y up from the ground (metres).
 */
type P = [number, number];
interface Wheel {
  x: number;
  r: number;
  width?: number;
}
interface Spec {
  id: string;
  length: number;
  width: number;
  clearance: number;
  outline: P[]; // rear-bottom → over the roof → front-bottom
  smooth: boolean;
  arches: 'round' | 'angular';
  wheels: Wheel[];
  windows: P[][];
  paint: THREE.MeshPhysicalMaterialParameters;
  rim: string;
  extras?: (group: THREE.Group, m: Materials) => void;
}
interface Materials {
  glass: THREE.Material;
  trim: THREE.Material;
  light: THREE.Material;
  redLight: THREE.Material;
}

const SPECS: Spec[] = [
  {
    id: 'model3',
    length: 4.72,
    width: 1.85,
    clearance: 0.16,
    smooth: true,
    arches: 'round',
    outline: [[0.03, 0.3], [0.0, 0.52], [0.04, 0.78], [0.16, 0.95], [0.5, 1.0], [0.95, 1.12], [1.55, 1.39], [2.15, 1.44], [2.7, 1.4], [3.25, 1.12], [3.9, 0.93], [4.45, 0.79], [4.68, 0.63], [4.72, 0.43], [4.66, 0.27]],
    wheels: [{ x: 0.98, r: 0.335 }, { x: 3.855, r: 0.335 }],
    windows: [[[1.02, 1.07], [1.55, 1.33], [2.15, 1.38], [2.68, 1.33], [3.16, 1.09], [2.4, 1.03], [1.5, 1.03]]],
    paint: { color: '#0f1013', metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 },
    rim: '#3a3d43',
  },
  {
    id: 'cybercab',
    length: 4.25,
    width: 1.95,
    clearance: 0.14,
    smooth: true,
    arches: 'round',
    outline: [[0.05, 0.3], [0.0, 0.6], [0.05, 0.9], [0.25, 1.12], [0.75, 1.35], [1.5, 1.45], [2.2, 1.44], [2.85, 1.3], [3.4, 1.02], [3.9, 0.83], [4.18, 0.63], [4.25, 0.43], [4.17, 0.27]],
    wheels: [{ x: 0.86, r: 0.35 }, { x: 3.38, r: 0.35 }],
    windows: [[[0.9, 1.18], [1.5, 1.37], [2.2, 1.36], [2.8, 1.24], [3.24, 1.02], [2.2, 0.99], [1.2, 1.01]]],
    paint: { color: '#b9b2a3', metalness: 0.9, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05 },
    rim: '#c9c4b8',
  },
  {
    id: 'semi',
    length: 6.9,
    width: 2.5,
    clearance: 0.42,
    smooth: true,
    arches: 'round',
    outline: [[0.0, 0.62], [0.0, 1.32], [2.7, 1.32], [2.74, 3.5], [2.95, 3.92], [3.6, 4.05], [5.0, 4.02], [5.5, 3.84], [6.3, 2.2], [6.72, 1.66], [6.9, 1.15], [6.86, 0.6], [6.72, 0.44]],
    wheels: [{ x: 0.7, r: 0.53, width: 0.62 }, { x: 2.02, r: 0.53, width: 0.62 }, { x: 5.55, r: 0.53, width: 0.34 }],
    windows: [[[4.45, 3.72], [5.42, 3.77], [6.16, 2.32], [5.25, 2.34], [4.45, 2.6]]],
    paint: { color: '#f1f1ef', metalness: 0.1, roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.04 },
    rim: '#d7d9dc',
    extras: (g, m) => {
      // Black side fairing under the cab and a dark rear chassis rail.
      const fairing = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.62, 2.52), m.trim);
      fairing.position.set(4.1, 0.84, 0);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.2, 2.3), m.trim);
      rail.position.set(1.35, 1.36, 0);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 2.1), m.light);
      lamp.position.set(6.84, 1.42, 0);
      g.add(fairing, rail, lamp);
    },
  },
  {
    id: 'cybertruck',
    length: 5.68,
    width: 2.0,
    clearance: 0.4,
    smooth: false,
    arches: 'angular',
    outline: [[0.0, 0.42], [0.0, 1.24], [3.06, 1.79], [5.62, 1.08], [5.68, 1.0], [5.66, 0.52], [5.58, 0.42]],
    wheels: [{ x: 0.97, r: 0.445, width: 0.34 }, { x: 4.78, r: 0.445, width: 0.34 }],
    windows: [[[1.62, 1.39], [3.04, 1.72], [3.98, 1.46], [3.82, 1.35]]],
    paint: { color: '#b4b7bc', metalness: 1, roughness: 0.38, clearcoat: 0, clearcoatRoughness: 0.3 },
    rim: '#2c2e32',
    extras: (g, m) => {
      // Full-width light bar across the nose, red bar across the tailgate.
      const front = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 1.9), m.light);
      front.position.set(5.66, 1.04, 0);
      const rear = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 1.9), m.redLight);
      rear.position.set(-0.005, 1.18, 0);
      g.add(front, rear);
    },
  },
  {
    id: 'modely',
    length: 4.75,
    width: 1.92,
    clearance: 0.18,
    smooth: true,
    arches: 'round',
    outline: [[0.03, 0.34], [0.0, 0.6], [0.04, 0.88], [0.12, 1.07], [0.32, 1.25], [0.75, 1.49], [1.6, 1.6], [2.3, 1.62], [2.85, 1.55], [3.3, 1.24], [3.95, 1.02], [4.5, 0.86], [4.71, 0.68], [4.75, 0.47], [4.68, 0.31]],
    wheels: [{ x: 1.0, r: 0.36 }, { x: 3.89, r: 0.36 }],
    windows: [[[0.86, 1.22], [1.2, 1.44], [2.3, 1.52], [2.8, 1.47], [3.24, 1.2], [2.3, 1.12], [1.2, 1.12]]],
    paint: { color: '#4a4d53', metalness: 0.75, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04 },
    rim: '#2f3236',
  },
];

/** Side profile with wheel arches cut out of the lower edge. */
function profileShape(spec: Spec) {
  const shape = new THREE.Shape();
  const pts = spec.outline.map(([x, y]) => new THREE.Vector2(x, y));
  shape.moveTo(pts[0].x, pts[0].y);
  if (spec.smooth) shape.splineThru(pts.slice(1));
  else for (const p of pts.slice(1)) shape.lineTo(p.x, p.y);
  // Lower edge, front to rear, with an arch over each wheel.
  const c = spec.clearance;
  const wheels = [...spec.wheels].sort((a, b) => b.x - a.x);
  shape.lineTo(pts[pts.length - 1].x, c);
  for (const w of wheels) {
    const ra = w.r + 0.07;
    if (spec.arches === 'angular') {
      shape.lineTo(w.x + ra + 0.12, c);
      shape.lineTo(w.x + ra - 0.08, w.r + ra * 0.92);
      shape.lineTo(w.x - ra + 0.08, w.r + ra * 0.92);
      shape.lineTo(w.x - ra - 0.12, c);
    } else {
      const dy = c - w.r;
      const half = Math.sqrt(Math.max(0, ra * ra - dy * dy));
      const a0 = Math.atan2(dy, half);
      shape.lineTo(w.x + half, c);
      shape.absarc(w.x, w.r, ra, a0, Math.PI - a0, false);
    }
  }
  shape.lineTo(pts[0].x, c);
  shape.lineTo(pts[0].x, pts[0].y);
  return shape;
}

function extrude(shape: THREE.Shape, depth: number, bevel: number) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, depth - 2 * bevel),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.7,
    bevelSegments: 4,
    curveSegments: 28,
  });
  g.translate(0, 0, -(depth - 2 * bevel) / 2);
  g.computeVertexNormals();
  return g;
}

let rimTexture: THREE.CanvasTexture | null = null;
/** Wheel face: tyre sidewall ring, dark rim with twin spokes, hub. */
function getRimTexture() {
  if (rimTexture) return rimTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const R = 128;
  g.fillStyle = '#0c0c0d';
  g.beginPath();
  g.arc(R, R, R, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(R, R, R * 0.7, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#1b1c1f';
  g.beginPath();
  g.arc(R, R, R * 0.6, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#ffffff';
  g.lineCap = 'round';
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + (i % 2 ? 0.09 : -0.09);
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(R + Math.cos(a) * R * 0.16, R + Math.sin(a) * R * 0.16);
    g.lineTo(R + Math.cos(a) * R * 0.66, R + Math.sin(a) * R * 0.66);
    g.stroke();
  }
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(R, R, R * 0.17, 0, Math.PI * 2);
  g.fill();
  rimTexture = new THREE.CanvasTexture(c);
  rimTexture.colorSpace = THREE.SRGBColorSpace;
  rimTexture.anisotropy = 8;
  return rimTexture;
}

function buildVehicle(spec: Spec, m: Materials) {
  const group = new THREE.Group();
  group.name = spec.id;
  const body = new THREE.Mesh(extrude(profileShape(spec), spec.width, spec.smooth ? 0.11 : 0.02), new THREE.MeshPhysicalMaterial(spec.paint));
  group.add(body);
  for (const outline of spec.windows) {
    const s = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    const glass = new THREE.Mesh(extrude(s, spec.width + 0.03, 0.01), m.glass);
    group.add(glass);
  }
  const rubber = new THREE.MeshStandardMaterial({ color: '#101011', roughness: 0.86, metalness: 0 });
  const rim = new THREE.MeshStandardMaterial({ map: getRimTexture(), color: spec.rim, metalness: 0.85, roughness: 0.34 });
  for (const w of spec.wheels) {
    const width = w.width ?? 0.26;
    for (const side of [-1, 1]) {
      const g = new THREE.CylinderGeometry(w.r, w.r, width, 40, 1, false);
      g.rotateX(Math.PI / 2);
      const wheel = new THREE.Mesh(g, [rubber, rim, rim]);
      wheel.position.set(w.x, w.r, side * (spec.width / 2 - width / 2 + 0.015));
      group.add(wheel);
    }
  }
  spec.extras?.(group, m);
  group.traverse((o) => ((o as THREE.Mesh).frustumCulled = false));
  return group;
}

export function TrafficVehicles() {
  const root = useMemo(() => {
    const m: Materials = {
      glass: new THREE.MeshPhysicalMaterial({ color: '#08090b', metalness: 0.1, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6 }),
      trim: new THREE.MeshStandardMaterial({ color: '#141518', metalness: 0.3, roughness: 0.55 }),
      light: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 2.2 }),
      redLight: new THREE.MeshStandardMaterial({ color: '#400006', emissive: '#ff1426', emissiveIntensity: 1.8 }),
    };
    const group = new THREE.Group();
    group.name = 'traffic';
    for (const t of TRAFFIC) {
      const spec = SPECS.find((s) => s.id === t.id)!;
      const v = buildVehicle(spec, m);
      v.position.set(t.x, 0, 0);
      group.add(v);
    }
    return group;
  }, []);

  useFrame(() => {
    // Only drawn around the Kickflip (they are far behind the camera everywhere else).
    const p = progress.current;
    root.visible = p > 0.37 && p < 0.5;
  });

  return <primitive object={root} />;
}
