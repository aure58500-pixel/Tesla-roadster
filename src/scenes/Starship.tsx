import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { ASSETS } from '../config/experience';
import { progress } from '../store/experience';
import { assetUrl, withKTX2 } from '../utils/loaders';
import { SHIP_LENGTH, SHIP_RADIUS, shipEnvMix, shipFlame, shipPose, shipThrust } from '../animations/space';
import { createRocketExhaust, exhaustUniforms as flameUniforms } from './RocketExhaust';
import { NOISE } from '../shaders/chunks';
import { envMaps } from './envMaps';

/**
 * SpaceX Starship (SN24 model by clarence365, CC-BY-4.0 — booster removed in the asset pipeline).
 *
 * The source hull is two half-shells: stainless steel (leeward) and black heat shield (windward).
 * Both get procedural detail in ship space, so it holds up when the ship fills the frame:
 *   • steel — welded ring sections (seams, per-ring tint / roughness) and soft "oil-canning" dents
 *     that make reflections ripple like on real rolled stainless sheet,
 *   • tiles — hexagonal heat-shield tiles with dark gaps and per-tile shade variation.
 * In the white world the hull reflects the same photo studio as the car (strips along the hull);
 * in space, the space environment. Both pre-filtered environments are sampled and cross-faded in
 * the shader (uEnvMix), so the hull never "pops" when the world changes behind it.
 *
 * The source model is open at the back (no aft dome) and its engines share materials with the
 * tiles; an aft bulkhead, proper engine metals and additive exhaust glows are added here.
 */
const shipUniforms = {
  uShipInv: { value: new THREE.Matrix4() },
  uEnvB: { value: null as THREE.Texture | null },
  uEnvMix: { value: 0 },
  // Studio strips run along X in the studio environment: turn them along the hull (Z).
  uEnvARot: { value: new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2)) },
};

/** Every IBL lookup of the physical shader becomes a mix of two environments (same PMREM size). */
const DUAL_ENV = /* glsl */ `
#ifdef USE_ENVMAP
uniform samplerCube uEnvB;
uniform float uEnvMix;
uniform mat3 uEnvARot;
vec4 rvEnvSample(vec3 dir, float lod) {
  return mix(textureLod(envMap, uEnvARot * dir, lod), textureLod(uEnvB, dir, lod), uEnvMix);
}
#endif
${THREE.ShaderChunk.envmap_physical_pars_fragment.replaceAll('textureLod( envMap,', 'rvEnvSample(')}
`;

function patchCommon(shader: THREE.WebGLProgramParametersWithUniforms) {
  Object.assign(shader.uniforms, shipUniforms);
  shader.fragmentShader = shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>', DUAL_ENV);
}

const SHIP_SPACE_VERTEX = (s: string) =>
  s
    .replace('#include <common>', '#include <common>\nuniform mat4 uShipInv;\nvarying vec3 vShip;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvShip = (uShipInv * modelMatrix * vec4(transformed, 1.0)).xyz;');

function patchSteel(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (shader) => {
    patchCommon(shader);
    shader.vertexShader = SHIP_SPACE_VERTEX(shader.vertexShader);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        ${NOISE}
        varying vec3 vShip;
        float shipRing = 0.0; float shipSeam = 0.0;
        // Bump mapping from screen-space derivatives (Mikkelsen 2010), unnormalised: heights in metres.
        vec3 rvBump(vec3 surfPos, vec3 surfNorm, vec2 dHdxy) {
          vec3 sx = dFdx(surfPos);
          vec3 sy = dFdy(surfPos);
          vec3 r1 = cross(sy, surfNorm);
          vec3 r2 = cross(surfNorm, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
          return normalize(abs(det) * surfNorm - grad);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        {
          float ringLen = 0.62;
          float r = floor(vShip.z / ringLen);
          shipRing = rv_hash(vec3(r, 1.7, 3.1));
          float f = fract(vShip.z / ringLen);
          float w = fwidth(vShip.z / ringLen) * 1.2;
          shipSeam = 1.0 - smoothstep(0.0, w + 0.012, min(f, 1.0 - f));
          // Vertical weld every ~quarter turn.
          float ang = atan(vShip.y, vShip.x) / 6.2831853 * 4.0 + shipRing * 3.0;
          float fa = abs(fract(ang) - 0.5);
          shipSeam = max(shipSeam, (1.0 - smoothstep(0.0, fwidth(ang) * 1.2 + 0.004, 0.5 - fa)) * 0.6);
          diffuseColor.rgb *= mix(0.9, 1.04, shipRing) * (1.0 - shipSeam * 0.35);
          diffuseColor.rgb *= 0.94 + 0.08 * rv_fbm(vShip * vec3(3.0, 3.0, 0.8));
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (shipRing - 0.5) * 0.14 + shipSeam * 0.25, 0.05, 1.0);',
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        {
          // Oil-canning: millimetre dents between the welds, faded out before they could alias.
          float h = (rv_fbm(vShip * vec3(1.6, 1.6, 1.15) + shipRing * 7.0) - 0.5) * 0.009 + shipSeam * 0.0006;
          float fade = 1.0 - smoothstep(0.012, 0.05, length(fwidth(vShip)));
          normal = rvBump(-vViewPosition, normal, vec2(dFdx(h), dFdy(h)) * fade);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'ship-steel';
  return m;
}

function patchTiles(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (shader) => {
    patchCommon(shader);
    shader.vertexShader = SHIP_SPACE_VERTEX(shader.vertexShader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${NOISE}\nvarying vec3 vShip;\nfloat tileGap = 0.0; float tileShade = 0.5;`)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        {
          // Unwrap the hull: arc length around the ship axis × position along it.
          float radius = max(length(vShip.xy), 0.2);
          vec2 uv = vec2(atan(vShip.y, vShip.x) * radius, vShip.z) / 0.16;
          // Hexagonal grid (pointy-top), distance to the nearest cell edge.
          vec2 s = vec2(1.0, 1.7320508);
          vec2 a = mod(uv, s) - s * 0.5;
          vec2 b = mod(uv - s * 0.5, s) - s * 0.5;
          vec2 g = dot(a, a) < dot(b, b) ? a : b;
          vec2 id = uv - g;
          vec2 p = abs(g);
          float edge = 0.5 - max(dot(p, normalize(s)), p.x);
          float w = fwidth(uv.x) * 1.5;
          tileGap = 1.0 - smoothstep(w * 0.5, w + 0.03, edge);
          tileShade = rv_hash(vec3(floor(id * 2.0), 4.2));
          diffuseColor.rgb = mix(vec3(0.05, 0.052, 0.056), vec3(0.11, 0.112, 0.118), tileShade);
          diffuseColor.rgb *= 1.0 - tileGap * 0.7;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = clamp(0.55 + tileShade * 0.25 + tileGap * 0.2, 0.0, 1.0);',
      );
  };
  m.customProgramCacheKey = () => 'ship-tiles';
  return m;
}

function patchPlain(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (shader) => patchCommon(shader);
  m.customProgramCacheKey = () => 'ship-plain';
  return m;
}

/* ── Exhaust ─────────────────────────────────────────────────────────────────────────────── */
const exhaustUniforms = { uThrust: { value: 0 } };
/** Pure additive light: colour is added, destination alpha is left untouched. */
const ADDITIVE = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
  side: THREE.DoubleSide,
  toneMapped: false,
} as const;

/** Hot nozzle exit, seen from behind: white-orange core fading to the bell rim (bloom source). */
function createNozzleGlow() {
  return new THREE.ShaderMaterial({
    ...ADDITIVE,
    uniforms: exhaustUniforms,
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uThrust;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float core = exp(-d * d * 5.5);
        vec3 col = mix(vec3(1.0, 0.36, 0.1), vec3(1.0, 0.9, 0.76), core * core);
        gl_FragColor = vec4(col * core * 2.4 * uThrust, 1.0);
      }`,
  });
}

/** Faint methalox plume expanding behind each engine (vacuum: wide, translucent, blue-violet). */
function createPlume() {
  return new THREE.ShaderMaterial({
    ...ADDITIVE,
    uniforms: exhaustUniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFacing;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vFacing = abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uThrust;
      varying vec2 vUv;
      varying float vFacing;
      void main() {
        float along = clamp(1.0 - vUv.y, 0.0, 1.0); // 0 at the nozzle, 1 at the far end
        float a = pow(1.0 - along, 2.2) * smoothstep(0.0, 0.08, along) * vFacing * uThrust;
        vec3 col = mix(vec3(1.0, 0.7, 0.5), vec3(0.45, 0.55, 1.0), smoothstep(0.0, 0.35, along));
        gl_FragColor = vec4(col * a * 0.07, 1.0);
      }`,
  });
}

export function Starship({ viewer = false }: { viewer?: boolean }) {
  const gl = useThree((s) => s.gl);
  const gltf = useGLTF(assetUrl(ASSETS.starship), false, true, withKTX2(gl));
  const root = useRef<THREE.Group>(null!);
  const engines = useRef<THREE.PointLight>(null!);

  const { model, materials, aftZ } = useMemo(() => {
    // Pure memo: work on a clone (React may run this twice in development, and the cached glTF
    // scene can only have one parent).
    const scene = gltf.scene.clone(true);
    // No anisotropy here: the hull has no UVs, and an anisotropic BRDF without a tangent frame
    // produces NaNs that the bloom pass would spread over the whole frame.
    const steel = patchSteel(new THREE.MeshPhysicalMaterial({ name: 'steel', color: '#c1c4ca', metalness: 1, roughness: 0.3 }));
    const darkSteel = patchPlain(new THREE.MeshStandardMaterial({ name: 'darkSteel', color: '#6a6d73', metalness: 1, roughness: 0.42 }));
    const tiles = patchTiles(new THREE.MeshStandardMaterial({ name: 'tiles', color: '#151618', metalness: 0.0, roughness: 0.7 }));
    // Raptors: machined metal and soot-dark parts; the burn itself is drawn by the nozzle glows.
    const engine = patchPlain(new THREE.MeshStandardMaterial({ name: 'engine', color: '#4a4c52', metalness: 1, roughness: 0.36, side: THREE.DoubleSide }));
    const bell = patchPlain(new THREE.MeshStandardMaterial({ name: 'bell', color: '#1c1d21', metalness: 0.9, roughness: 0.5, side: THREE.DoubleSide }));
    const bulkhead = patchPlain(new THREE.MeshStandardMaterial({ name: 'aftDome', color: '#2c2d31', metalness: 1, roughness: 0.55, side: THREE.DoubleSide }));
    const isRaptor = (o: THREE.Object3D | null) => {
      for (let n = o; n; n = n.parent) if (/raptor/i.test(n.name)) return true;
      return false;
    };
    scene.traverse((o) => {
      // SN24 flew without landing legs; the source carries a set that reads as clutter in the skirt.
      if (/landinglegs/i.test(o.name)) o.visible = false;
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.material as THREE.MeshStandardMaterial;
      const c = src.color ?? new THREE.Color(1, 1, 1);
      const lum = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
      if (isRaptor(mesh)) mesh.material = lum < 0.05 ? bell : engine;
      else if (lum < 0.02) mesh.material = tiles;
      else if (lum < 0.2) mesh.material = darkSteel;
      else mesh.material = steel;
      mesh.castShadow = false;
    });
    // Normalise: nose (+Y in the source) → +Z, centred, SHIP_LENGTH metres long.
    const box = new THREE.Box3().setFromObject(scene);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const pivot = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(scene);
    scene.position.sub(center);
    inner.rotation.x = Math.PI / 2;
    const s = SHIP_LENGTH / size.y;
    inner.scale.setScalar(s);
    pivot.add(inner);
    pivot.updateMatrixWorld(true);

    // Engine positions (pivot space) → aft bulkhead just ahead of them, glows at the nozzle exits.
    const nozzleBells: { x: number; y: number; z: number; r: number }[] = [];
    let engineTop = -SHIP_LENGTH / 2;
    scene.traverse((o) => {
      if (!/^raptor/i.test(o.name)) return;
      const b = new THREE.Box3().setFromObject(o);
      const sz = b.getSize(new THREE.Vector3());
      const c = b.getCenter(new THREE.Vector3());
      nozzleBells.push({ x: c.x, y: c.y, z: b.min.z, r: Math.max(sz.x, sz.y) * 0.5 });
      engineTop = Math.max(engineTop, b.max.z);
    });
    const dome = new THREE.Mesh(new THREE.CircleGeometry(SHIP_RADIUS - 0.04, 48), bulkhead);
    dome.position.set(0, 0, engineTop + 0.03);
    pivot.add(dome);
    const glowMat = createNozzleGlow();
    const plumeMat = createPlume();
    for (const n of nozzleBells) {
      const glow = new THREE.Mesh(new THREE.CircleGeometry(n.r * 0.92, 32), glowMat);
      glow.position.set(n.x, n.y, n.z + 0.05);
      glow.renderOrder = 5;
      pivot.add(glow);
      const length = 6;
      const plume = new THREE.Mesh(new THREE.CylinderGeometry(n.r * 0.8, n.r * 2.2, length, 28, 1, true), plumeMat);
      plume.rotation.x = Math.PI / 2; // cylinder top (narrow, uv.y = 1) → +Z, at the nozzle exit
      plume.position.set(n.x, n.y, n.z - length / 2);
      plume.renderOrder = 6;
      pivot.add(plume);
    }
    // Scene 09: the main-engine flame, extending behind the ship (towards the left of the frame).
    pivot.add(createRocketExhaust(Math.min(...nozzleBells.map((n) => n.z), -SHIP_LENGTH / 2)));
    const all = [steel, darkSteel, tiles, engine, bell, bulkhead];
    // Assign the environments up front so background shader compilation matches the final program.
    for (const m of all) m.envMap = envMaps.studio;
    shipUniforms.uEnvB.value = envMaps.space;
    return { model: pivot, materials: all, aftZ: Math.min(...nozzleBells.map((n) => n.z), -SHIP_LENGTH / 2) };
  }, [gltf]);

  const pos = useMemo(() => new THREE.Vector3(), []);
  const quat = useMemo(() => new THREE.Quaternion(), []);

  useFrame(() => {
    model.updateWorldMatrix(true, false);
    shipUniforms.uShipInv.value.copy(model.matrixWorld).invert();
    const p = progress.current;
    const flying = shipPose(p, pos, quat).visible;
    const visible = viewer || flying;
    // The group (and its engine light) stays in the scene so the number of lights never changes:
    // a change would recompile every lit material of the scene in the middle of the sequence.
    model.visible = visible;
    if (!viewer) {
      root.current.position.copy(pos);
      root.current.quaternion.copy(quat);
    }
    const thrust = visible ? shipThrust(p) : 0;
    exhaustUniforms.uThrust.value = thrust;
    flameUniforms.uFlame.value = visible ? shipFlame(p) : 0;
    flameUniforms.uTime.value = performance.now() / 1000;
    // The flame lights the hull and the engine bay.
    engines.current.intensity = 12 * thrust + 30 * flameUniforms.uFlame.value;
    if (!visible) return;
    // Studio reflections in the white world, cross-faded to space once the hull has pulled away
    // (continuous across the cut: the hull that fills the frame does not change at all).
    shipUniforms.uEnvB.value = envMaps.space;
    shipUniforms.uEnvMix.value = shipEnvMix(p);
    for (const m of materials) {
      // The QA viewer mounts the ship before the environments exist: attach them once available.
      if (m.envMap !== envMaps.studio && envMaps.studio) {
        m.envMap = envMaps.studio;
        m.needsUpdate = true;
      }
      m.envMapIntensity = 1;
    }
  });

  return (
    <group ref={root} name="starship">
      <primitive object={model} visible={false} />
      <pointLight ref={engines} position={[0, 0, aftZ - 1]} color="#ffb070" distance={30} decay={2} intensity={0} />
    </group>
  );
}
