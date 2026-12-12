import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { GRAPHICS } from '../config/experience';
import { progress, useExperience } from '../store/experience';
import { NOISE, WIPE } from '../shaders/chunks';
import { wipeUniforms } from './wipe';
import { rng, smoothstep } from '../utils/math';
import { P_CUT, inSpace } from '../animations/space';

/**
 * Point-sprite stars at infinity (the group follows the camera position).
 * Magnitudes follow a steep power law — thousands of faint stars, a handful of bright ones — and
 * colours span blue-white to warm K-type hues. Revealed only on the space side of the iris.
 */
export function Starfield() {
  const tier = useExperience((s) => s.tier);
  const count = GRAPHICS[tier].stars;
  const group = useRef<THREE.Points>(null!);

  const geometry = useMemo(() => {
    const r = rng(7);
    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const color = new Float32Array(count * 3);
    const temps = [new THREE.Color('#9bb5ff'), new THREE.Color('#cad7ff'), new THREE.Color('#fbf8ff'), new THREE.Color('#fff1d8'), new THREE.Color('#ffd2a1')];
    for (let i = 0; i < count; i++) {
      const u = r() * 2 - 1;
      const t = r() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      pos[i * 3] = s * Math.cos(t) * 900;
      pos[i * 3 + 1] = u * 900;
      pos[i * 3 + 2] = s * Math.sin(t) * 900;
      const m = Math.pow(r(), 9);
      size[i] = 0.6 + m * 3.4;
      const c = temps[Math.floor(Math.pow(r(), 0.8) * temps.length) % temps.length];
      color[i * 3] = c.r;
      color[i * 3 + 1] = c.g;
      color[i * 3 + 2] = c.b;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
    return g;
  }, [count]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uDpr: { value: 1 }, uOpacity: { value: 0 }, ...wipeUniforms },
        vertexShader: /* glsl */ `
          attribute float aSize;
          attribute vec3 aColor;
          uniform float uTime;
          uniform float uDpr;
          varying vec3 vColor;
          varying float vBright;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mv;
            float tw = 0.85 + 0.15 * sin(uTime * (0.6 + fract(position.x * 0.13) * 2.0) + position.y);
            vBright = smoothstep(0.5, 4.0, aSize) * 0.85 + 0.25;
            vColor = aColor * tw;
            gl_PointSize = aSize * uDpr;
          }
        `,
        fragmentShader: /* glsl */ `
          ${NOISE}
          ${WIPE}
          uniform float uOpacity;
          varying vec3 vColor;
          varying float vBright;
          void main() {
            vec2 c = gl_PointCoord - 0.5;
            float d = length(c);
            float a = smoothstep(0.5, 0.0, d);
            a *= a;
            float m = 1.0 - wipeMask();
            float alpha = a * vBright * uOpacity * m;
            if (alpha < 0.002) discard;
            gl_FragColor = vec4(vColor * alpha, alpha);
          }
        `,
      }),
    [],
  );

  useFrame((state) => {
    const p = progress.current;
    group.current.position.copy(state.camera.position);
    material.uniforms.uTime.value = state.clock.elapsedTime;
    material.uniforms.uDpr.value = state.viewport.dpr;
    // Stars come up just after the cut, like a camera exposure adapting to the dark.
    material.uniforms.uOpacity.value = smoothstep(P_CUT, P_CUT + 0.024, p);
    group.current.visible = inSpace(p);
  });

  return <points ref={group} geometry={geometry} material={material} frustumCulled={false} renderOrder={-90} />;
}
