import * as THREE from 'three';
import { PAINTS } from '../../config/experience';
import { applyReveal } from '../../shaders/reveal';

/**
 * Physically based material set for the Roadster, mapped from the source model's material names.
 * Paint: metallic base under a mirror-like clearcoat (two specular lobes, like real automotive paint).
 */
export interface CarMaterials {
  paint: THREE.MeshPhysicalMaterial;
  headlights: THREE.MeshStandardMaterial[];
  taillights: THREE.MeshStandardMaterial[];
  all: THREE.MeshStandardMaterial[];
  byName: (name: string, original: THREE.Material) => THREE.MeshStandardMaterial;
}

export function createCarMaterials(anisotropy: number): CarMaterials {
  const initial = PAINTS[0];
  const paint = new THREE.MeshPhysicalMaterial({
    name: 'paint',
    color: initial.color,
    metalness: initial.metalness,
    roughness: initial.roughness,
    clearcoat: initial.clearcoat,
    clearcoatRoughness: initial.clearcoatRoughness,
    envMapIntensity: 1,
    side: THREE.FrontSide,
  });

  const cache = new Map<string, THREE.MeshStandardMaterial>();
  const all: THREE.MeshStandardMaterial[] = [paint];
  const headlights: THREE.MeshStandardMaterial[] = [];
  const taillights: THREE.MeshStandardMaterial[] = [];

  const make = (name: string, original: THREE.Material): THREE.MeshStandardMaterial => {
    const o = original as THREE.MeshStandardMaterial;
    const n = name.toLowerCase();
    let m: THREE.MeshStandardMaterial;
    let glass = false;
    if (n.includes('main_paint') || n.includes('main paint')) return paint;
    /* 2026 Roadster (scripts/build-roadster.mjs) — paint changes only the body panels. */
    if (n.includes('liquid titanium')) return paint;
    if (n.includes('satin carbon')) {
      m = new THREE.MeshPhysicalMaterial({ color: '#0b0c0e', metalness: 0.35, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.18 });
    } else if (n.includes('smoked bronze')) {
      glass = true;
      // "Gold glazed" canopy: dark bronze tint, mirror-like reflections.
      m = new THREE.MeshPhysicalMaterial({ color: '#2a1c0e', metalness: 0.2, roughness: 0.04, transparent: true, opacity: 0.9, envMapIntensity: 1.7, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.02 });
    } else if (n.includes('rear light ribbon')) {
      m = new THREE.MeshPhysicalMaterial({ color: '#3d0006', metalness: 0, roughness: 0.16, emissive: '#ff0a1e', emissiveIntensity: 1.6, clearcoat: 1, clearcoatRoughness: 0.02 });
      taillights.push(m);
    } else if (n.includes('white led')) {
      m = new THREE.MeshStandardMaterial({ color: '#1c1c1e', metalness: 0, roughness: 0.15, emissive: '#ffffff', emissiveIntensity: 2.4 });
      headlights.push(m);
    } else if (n.includes('crimson brake')) {
      m = new THREE.MeshPhysicalMaterial({ color: '#c4001d', metalness: 0.25, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 });
    } else if (n.includes('diamond cut')) {
      // Large dark forged wheels.
      m = new THREE.MeshPhysicalMaterial({ color: '#2a2d32', metalness: 1, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.15 });
    } else if (n.includes('performance rubber')) {
      m = new THREE.MeshStandardMaterial({ color: '#0d0d0e', metalness: 0, roughness: 0.84 });
    } else if (n.includes('brake steel')) {
      m = new THREE.MeshStandardMaterial({ color: '#6d7077', metalness: 1, roughness: 0.42 });
    } else if (n === 'rims') {
      m = new THREE.MeshPhysicalMaterial({ color: '#101012', metalness: 1, roughness: 0.24, clearcoat: 0.7, clearcoatRoughness: 0.12 });
    } else if (n.includes('mirror') || n.includes('chrome')) {
      m = new THREE.MeshStandardMaterial({ color: '#f0f0f0', metalness: 1, roughness: 0.05 });
    } else if (n.includes('metal_-_black') || n.includes('metal - black')) {
      m = new THREE.MeshStandardMaterial({ color: '#0c0c0d', metalness: 0.35, roughness: 0.42 });
    } else if (n.includes('non_lustrous') || n.includes('non lustrous')) {
      m = new THREE.MeshStandardMaterial({ color: '#0a0a0b', metalness: 0.15, roughness: 0.62 });
    } else if (n.includes('brake')) {
      m = new THREE.MeshStandardMaterial({ color: '#77777b', metalness: 1, roughness: 0.38 });
    } else if (n.includes('calipers')) {
      m = new THREE.MeshPhysicalMaterial({ color: '#c4001d', metalness: 0.25, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 });
    } else if (n === 'thread' || n === 'sidewall') {
      m = new THREE.MeshStandardMaterial({
        map: o.map,
        normalMap: o.normalMap,
        color: '#ffffff',
        metalness: 0,
        roughness: n === 'thread' ? 0.92 : 0.78,
      });
      if (m.normalMap) m.normalScale.set(1, 1);
    } else if (n.includes('carbon')) {
      m = new THREE.MeshPhysicalMaterial({
        map: o.map,
        normalMap: o.normalMap,
        roughnessMap: o.roughnessMap,
        metalnessMap: o.metalnessMap,
        color: '#ffffff',
        metalness: 0.4,
        roughness: 0.55,
        clearcoat: 0.8,
        clearcoatRoughness: 0.08,
      });
    } else if (n === 'grill') {
      m = new THREE.MeshStandardMaterial({
        map: o.map,
        normalMap: o.normalMap,
        alphaTest: 0.5,
        color: '#ffffff',
        metalness: 0.6,
        roughness: 0.35,
        side: THREE.DoubleSide,
      });
    } else if (n.includes('glass_tint_max') || n.includes('glass tint max')) {
      glass = true;
      m = new THREE.MeshPhysicalMaterial({ color: '#030304', metalness: 0, roughness: 0.03, transparent: true, opacity: 0.86, envMapIntensity: 1.5, depthWrite: false });
    } else if (n.includes('glass_mid_tint') || n.includes('glass mid tint')) {
      glass = true;
      m = new THREE.MeshPhysicalMaterial({ color: '#08090b', metalness: 0, roughness: 0.02, transparent: true, opacity: 0.62, envMapIntensity: 1.6, depthWrite: false });
    } else if (n.includes('glass_clear') || n.includes('glass clear')) {
      glass = true;
      m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', metalness: 0, roughness: 0.0, transparent: true, opacity: 0.16, envMapIntensity: 1.8, depthWrite: false });
    } else if (n.includes('amber')) {
      m = new THREE.MeshPhysicalMaterial({ color: '#ff7a1a', metalness: 0, roughness: 0.12, emissive: '#ff5a00', emissiveIntensity: 0.05, clearcoat: 1 });
    } else if (n.includes('indicator')) {
      m = new THREE.MeshStandardMaterial({ color: '#1a1a1a', metalness: 0, roughness: 0.2, emissive: '#ff6a00', emissiveIntensity: 0.0 });
    } else if (n.includes('headlights')) {
      m = new THREE.MeshStandardMaterial({ color: '#202022', metalness: 0, roughness: 0.15, emissive: '#ffffff', emissiveIntensity: 2.4 });
      headlights.push(m);
    } else if (n.includes('rear_lights') || n.includes('rear lights') || n === 'ior_1' || n === 'ior 1') {
      m = new THREE.MeshPhysicalMaterial({ color: '#4a0007', metalness: 0, roughness: 0.18, emissive: '#ff0a1e', emissiveIntensity: 1.6, clearcoat: 1, clearcoatRoughness: 0.02 });
      taillights.push(m);
    } else if (n.includes('licence')) {
      m = new THREE.MeshStandardMaterial({ color: '#111111', emissive: '#ffffff', emissiveIntensity: 0.4 });
    } else if (n === 'seats') {
      m = new THREE.MeshStandardMaterial({ color: '#2a2a2c', metalness: 0, roughness: 0.7 });
    } else if (n === 'interior') {
      m = new THREE.MeshStandardMaterial({ color: '#141416', metalness: 0.1, roughness: 0.72 });
    } else {
      m = new THREE.MeshStandardMaterial({
        color: o.color ?? new THREE.Color('#222'),
        metalness: o.metalness ?? 0.2,
        roughness: o.roughness ?? 0.5,
        map: o.map ?? null,
        normalMap: o.normalMap ?? null,
      });
    }
    m.name = name;
    if (o.side === THREE.DoubleSide && !glass) m.side = THREE.DoubleSide;
    for (const tex of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap]) if (tex) tex.anisotropy = anisotropy;
    applyReveal(m, { glass });
    all.push(m);
    return m;
  };

  applyReveal(paint);
  return {
    paint,
    headlights,
    taillights,
    all,
    byName: (name, original) => {
      let m = cache.get(name);
      if (!m) {
        m = make(name, original);
        cache.set(name, m);
      }
      return m;
    },
  };
}
