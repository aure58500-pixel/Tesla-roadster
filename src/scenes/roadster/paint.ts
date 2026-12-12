import * as THREE from 'three';
import gsap from 'gsap';
import { PAINTS } from '../../config/experience';

/** Live reference to the car body material: colour changes are tweened directly on it. */
let paint: THREE.MeshPhysicalMaterial | null = null;

export function registerPaint(material: THREE.MeshPhysicalMaterial) {
  paint = material;
  return () => {
    if (paint === material) paint = null;
  };
}

export function applyPaint(id: string, duration = 0.9) {
  const target = PAINTS.find((p) => p.id === id);
  if (!paint || !target) return;
  const c = new THREE.Color(target.color);
  gsap.killTweensOf(paint.color);
  gsap.killTweensOf(paint);
  gsap.to(paint.color, { r: c.r, g: c.g, b: c.b, duration, ease: 'power2.inOut' });
  gsap.to(paint, {
    metalness: target.metalness,
    roughness: target.roughness,
    clearcoat: target.clearcoat,
    clearcoatRoughness: target.clearcoatRoughness,
    duration,
    ease: 'power2.inOut',
  });
}
