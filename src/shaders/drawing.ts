import * as THREE from 'three';
import { NOISE } from './chunks';

/**
 * Technical-drawing strokes.
 * Each segment vertex carries its arc-length position along its polyline (aAlong) and the polyline
 * timing (aTiming: start, duration, group). A line is visible up to the point reached by the "pen":
 * local = (uDraw − start) / duration. The freshest few percent of every stroke are tinted red,
 * like the wet tip of a technical pen.
 *
 * Coordinates are in model space (z = car length axis, nose at +z). Strokes fade out behind the
 * materialisation front so the drawing dissolves into the solid car.
 */
export function createDrawingMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
    uniforms: {
      uDraw: { value: 0 },
      uOpacity: { value: 1 },
      uInk: { value: new THREE.Color('#1c1c1f') },
      uTip: { value: new THREE.Color('#E60023') },
      uFront: { value: 10 }, // materialisation front (model z); strokes with z > front fade
      uFrontSoft: { value: 0.5 },
      uFrontFade: { value: 0 }, // 0 → strokes ignore the front, 1 → strokes vanish behind it
      uGroupDim: { value: new THREE.Vector4(1, 1, 1, 1) },
    },
    vertexShader: /* glsl */ `
      attribute float aAlong;
      attribute vec4 aTiming;
      varying float vAlong;
      varying float vLocal;
      varying float vGroup;
      varying float vZ;
      uniform float uDraw;
      void main() {
        float start = aTiming.x / 255.0;
        float dur = max(aTiming.y / 255.0, 0.001);
        vLocal = (uDraw - start) / dur;
        vAlong = aAlong;
        vGroup = aTiming.z;
        vZ = position.z;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      uniform float uOpacity;
      uniform vec3 uInk;
      uniform vec3 uTip;
      uniform float uFront;
      uniform float uFrontSoft;
      uniform float uFrontFade;
      uniform vec4 uGroupDim;
      varying float vAlong;
      varying float vLocal;
      varying float vGroup;
      varying float vZ;
      void main() {
        float head = clamp(vLocal, 0.0, 1.0);
        if (vAlong > head || vLocal <= 0.0) discard;
        // Wet tip: the last 6% of the drawn portion, only while the stroke is still being drawn.
        float tip = (1.0 - smoothstep(0.0, 0.06, head - vAlong)) * (1.0 - step(1.0, vLocal));
        vec3 col = mix(uInk, uTip, tip * 0.85);
        float g = vGroup;
        float dim = g < 0.5 ? uGroupDim.x : g < 2.5 ? uGroupDim.y : g < 3.5 ? uGroupDim.z : uGroupDim.w;
        float front = smoothstep(uFront - uFrontSoft, uFront + uFrontSoft, vZ);
        float alpha = uOpacity * dim * (1.0 - front * uFrontFade);
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(col, alpha * 0.92);
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Faint triangle wireframe of a simplified car, swept in from the nose. */
export function createWireMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uIn: { value: -10 }, // wire visible for z > uIn  (sweep from the nose towards the tail)
      uOut: { value: 10 }, // wire hidden for z > uOut (dissolved by the materialisation front)
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color('#2a2a2e') },
      uAccent: { value: new THREE.Color('#E60023') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uIn;
      uniform float uOut;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec3 vPos;
      void main() {
        // Both fronts travel from the nose (+z) to the tail: wire appears, then the solid replaces it.
        float inMask = smoothstep(uIn - 0.25, uIn + 0.25, vPos.z);
        float outMask = 1.0 - smoothstep(uOut - 0.3, uOut + 0.3, vPos.z);
        float edge = 1.0 - smoothstep(0.0, 0.35, abs(vPos.z - uIn));
        float a = uOpacity * inMask * outMask;
        if (a < 0.004) discard;
        gl_FragColor = vec4(mix(uColor, uAccent, edge * 0.7), a);
        #include <colorspace_fragment>
      }
    `,
  });
}
