import { useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { COLORS, T } from '../config/experience';
import { progress } from '../store/experience';
import { NOISE, WIPE } from '../shaders/chunks';
import { wipeUniforms } from './wipe';
import { toneCompensated } from '../utils/color';
import { smoothstep } from '../utils/math';
import { SUN_DIRECTION } from './lighting';

/**
 * Full-screen background, drawn first.
 *  • White world: off-white paper (#F4F4F2 after tone mapping) with a whisper of vignette and the
 *    fine construction grid of the technical drawing (scene 01).
 *  • Space: deep black with a faint Milky Way band and a warm glow towards the sun.
 * Both are blended by the shared iris mask (scene 06).
 */
export function Backdrop() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uPaper: { value: toneCompensated(COLORS.paper) },
          uPaperEdge: { value: toneCompensated('#ECECE9') },
          uInk: { value: toneCompensated('#9a9aa0') },
          uGrid: { value: 1 },
          uDpr: { value: 1 },
          uInvProj: { value: new THREE.Matrix4() },
          uCamWorld: { value: new THREE.Matrix4() },
          uSun: { value: SUN_DIRECTION.clone() },
          uSpaceGlow: { value: 0 },
          ...wipeUniforms,
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = position.xy * 0.5 + 0.5;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          ${NOISE}
          ${WIPE}
          uniform vec3 uPaper;
          uniform vec3 uPaperEdge;
          uniform vec3 uInk;
          uniform float uGrid;
          uniform float uDpr;
          uniform mat4 uInvProj;
          uniform mat4 uCamWorld;
          uniform vec3 uSun;
          uniform float uSpaceGlow;
          varying vec2 vUv;

          float gridLine(vec2 px, float spacing, float width) {
            vec2 g = abs(fract(px / spacing - 0.5) - 0.5) * spacing;
            float d = min(g.x, g.y);
            return 1.0 - smoothstep(width - 0.5, width + 0.5, d);
          }

          vec3 deepSpace(vec3 dir) {
            vec3 col = vec3(0.0016, 0.0019, 0.0032);
            // Galactic band along a tilted great circle.
            vec3 gal = normalize(vec3(0.32, 0.9, -0.28));
            float b = dot(dir, gal);
            float band = exp(-b * b * 22.0);
            float dust = rv_fbm(dir * 5.0 + 3.1);
            float clouds = rv_fbm(dir * 11.0 - 1.7);
            col += vec3(0.020, 0.022, 0.030) * band * smoothstep(0.35, 0.85, dust);
            col -= vec3(0.006) * band * smoothstep(0.55, 0.8, clouds);
            // Warm scattering towards the (off-frame) sun.
            float s = max(dot(dir, uSun), 0.0);
            col += vec3(0.05, 0.035, 0.02) * pow(s, 18.0) * uSpaceGlow;
            return max(col, 0.0);
          }

          void main() {
            vec2 ndc = vUv * 2.0 - 1.0;
            vec4 v = uInvProj * vec4(ndc, 1.0, 1.0);
            vec3 dir = normalize((uCamWorld * vec4(normalize(v.xyz / v.w), 0.0)).xyz);

            float vig = smoothstep(1.55, 0.25, length(ndc * vec2(0.9, 1.0)));
            vec3 paper = mix(uPaperEdge, uPaper, vig);
            vec2 px = gl_FragCoord.xy / uDpr;
            float g = gridLine(px, 96.0, 0.5) * 0.11 + gridLine(px, 24.0, 0.5) * 0.045;
            paper = mix(paper, uInk, g * uGrid);

            float m = wipeMask();
            vec3 col = mix(deepSpace(dir), paper, m);
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }
        `,
      }),
    [],
  );

  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    return g;
  }, []);

  useFrame((state) => {
    const p = progress.current;
    const u = material.uniforms;
    u.uGrid.value = (1 - smoothstep(T.annotationsOut[0], T.annotationsOut[1], p)) * smoothstep(0, 0.006, progress.introTime / 2 + p);
    u.uDpr.value = state.viewport.dpr;
    u.uInvProj.value.copy(state.camera.projectionMatrixInverse);
    u.uCamWorld.value.copy(state.camera.matrixWorld);
    u.uSpaceGlow.value = smoothstep(0.78, 0.86, p);
  });

  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={-100} />;
}
