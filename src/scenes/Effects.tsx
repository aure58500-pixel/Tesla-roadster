import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { EffectComposer, Bloom, ToneMapping, SMAA, ChromaticAberration } from '@react-three/postprocessing';
import { ToneMappingMode, type ChromaticAberrationEffect, type BloomEffect } from 'postprocessing';
import * as THREE from 'three';
import { GRAPHICS, LIGHTS, T } from '../config/experience';
import { progress, useExperience } from '../store/experience';
import { smoothstep, clamp } from '../utils/math';

/**
 * Post-processing chain (HDR, half-float):
 *   MSAA (or SMAA on low tiers) → very subtle bloom (only HDR emitters: lights, sun glints)
 *   → speed chromatic aberration (scene 03 only, scaled by scroll velocity) → Khronos PBR Neutral
 *   tone mapping, chosen for colour fidelity: brand red and off-white survive intact.
 */
export function Effects() {
  const tier = useExperience((s) => s.tier);
  const g = GRAPHICS[tier];
  const aberration = useRef<ChromaticAberrationEffect>(null);
  const bloom = useRef<BloomEffect>(null);
  const offset = useRef(new THREE.Vector2(0, 0));

  useFrame((_, dt) => {
    const p = progress.current;
    const speed = clamp((Math.abs(progress.delta) / Math.max(dt, 1e-3)) * 3);
    const window = smoothstep(T.speedHud[0], T.speedHud[0] + 0.02, p) * (1 - smoothstep(0.43, 0.46, p));
    const amount = speed * window * (useExperience.getState().reducedMotion ? 0 : 1);
    offset.current.x += (0.0016 * amount - offset.current.x) * Math.min(1, dt * 8);
    offset.current.y = offset.current.x * 0.25;
    if (aberration.current) aberration.current.offset.copy(offset.current);
    if (bloom.current) bloom.current.intensity = LIGHTS.bloom.intensity * (1 + smoothstep(0.82, 0.88, p) * 0.6);
  });

  return (
    <EffectComposer multisampling={g.msaa} enableNormalPass={false} frameBufferType={THREE.HalfFloatType}>
      {g.bloom ? (
        <Bloom ref={bloom} mipmapBlur intensity={LIGHTS.bloom.intensity} luminanceThreshold={LIGHTS.bloom.threshold} luminanceSmoothing={LIGHTS.bloom.smoothing} radius={0.72} />
      ) : (
        <></>
      )}
      <ChromaticAberration ref={aberration} offset={offset.current} radialModulation modulationOffset={0.35} />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      {g.msaa === 0 ? <SMAA /> : <></>}
    </EffectComposer>
  );
}
