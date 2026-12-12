import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { ASSETS, GRAPHICS } from '../config/experience';
import { progress, pointer, useExperience } from '../store/experience';
import { NOISE, WIPE } from '../shaders/chunks';
import { wipeUniforms } from './wipe';
import { assetUrl, getKTX2Loader } from '../utils/loaders';
import { EARTH, earthDirection, inSpace } from '../animations/space';
import { LATE_ROTATION } from '../animations/world';
import { SUN_DIRECTION } from './lighting';

/**
 * Earth from orbit — NASA Blue Marble Next Generation (July 2004, topography + bathymetry),
 * Black Marble 2016 night lights, Blue Marble cloud layer and GEBCO relief (public domain).
 *
 * Surface: soft terminator, city lights on the night side, sun glint on the oceans only, relief
 * normal perturbation, scattering tint towards the limb. Clouds: independent, slightly faster shell
 * that casts soft shadows. Atmosphere: back-face shell with a Rayleigh-like rim and a warm twilight.
 */
/** Outer radius of the visible atmosphere (≈2.5 % of the radius: a slightly generous 160 km). */
const ATMOSPHERE_SCALE = 1.025;

export function Earth() {
  const gl = useThree((s) => s.gl);
  const tier = useExperience((s) => s.tier);
  const [maps, setMaps] = useState<{ day: THREE.Texture; clouds: THREE.Texture; data: THREE.Texture } | null>(null);
  const group = useRef<THREE.Group>(null!);
  const planet = useRef<THREE.Mesh>(null!);
  const cloudMesh = useRef<THREE.Mesh>(null!);

  // Lazy load: Earth textures are requested once the opening scenes are ready.
  useEffect(() => {
    let alive = true;
    const loader = getKTX2Loader(gl);
    const files = ASSETS.earth(GRAPHICS[tier].earth);
    Promise.all([loader.loadAsync(assetUrl(files.day)), loader.loadAsync(assetUrl(files.clouds)), loader.loadAsync(assetUrl(files.data))]).then(
      ([day, clouds, data]) => {
        if (!alive) return;
        day.colorSpace = THREE.SRGBColorSpace;
        for (const t of [day, clouds, data]) {
          t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
          t.wrapS = THREE.RepeatWrapping;
        }
        setMaps({ day, clouds, data });
      },
      (err) => console.warn('[earth] textures failed to load', err),
    );
    return () => {
      alive = false;
    };
  }, [gl, tier]);

  const uniforms = useMemo(
    () => ({
      uDay: { value: null as THREE.Texture | null },
      uClouds: { value: null as THREE.Texture | null },
      uData: { value: null as THREE.Texture | null },
      uSun: { value: SUN_DIRECTION.clone() },
      uCloudShift: { value: 0 },
      uOpacity: { value: 0 },
      uCenter: { value: new THREE.Vector3() },
      uRadius: { value: EARTH.radius },
      uShell: { value: EARTH.radius * ATMOSPHERE_SCALE },
      ...wipeUniforms,
    }),
    [],
  );

  const surface = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vPosW;
          void main() {
            vUv = uv;
            vNormalW = normalize(mat3(modelMatrix) * normal);
            vec4 w = modelMatrix * vec4(position, 1.0);
            vPosW = w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }
        `,
        fragmentShader: /* glsl */ `
          ${NOISE}
          ${WIPE}
          uniform sampler2D uDay;
          uniform sampler2D uClouds;
          uniform sampler2D uData;
          uniform vec3 uSun;
          uniform float uCloudShift;
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vPosW;

          void main() {
            float vis = (1.0 - wipeMask()) * uOpacity;
            if (vis < 0.003) discard;
            vec3 n = normalize(vNormalW);
            vec3 v = normalize(cameraPosition - vPosW);
            vec3 day = texture2D(uDay, vUv).rgb;
            vec3 data = texture2D(uData, vUv).rgb;
            float ocean = data.g;

            // Relief: perturb the normal with screen-space derivatives of the elevation.
            float h = data.b;
            vec3 dpdx = dFdx(vPosW), dpdy = dFdy(vPosW);
            float dhx = dFdx(h), dhy = dFdy(h);
            vec3 r1 = cross(dpdy, n), r2 = cross(n, dpdx);
            float det = dot(dpdx, r1);
            vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
            vec3 nb = normalize(abs(det) * n - grad * 0.9 * (1.0 - ocean));

            float ndl = dot(nb, uSun);
            float lit = smoothstep(-0.08, 0.22, ndl);
            // Cloud shadow: sample the cloud layer slightly towards the sun.
            vec2 shadowUv = vUv + vec2(uCloudShift - 0.0016, 0.0006);
            float cloudShadow = texture2D(uClouds, shadowUv).r;
            vec3 col = day * (0.04 + 1.25 * max(ndl, 0.0)) * (1.0 - cloudShadow * 0.45 * lit);

            // Sun glint on water: a tight, moderate highlight (seen from orbit it is a soft silver
            // patch, not a blown-out disc), softened further under clouds.
            vec3 hlf = normalize(uSun + v);
            float nh = max(dot(n, hlf), 0.0);
            float spec = pow(nh, 220.0) * ocean * lit * (1.0 - cloudShadow * 0.7);
            col += vec3(1.0, 0.94, 0.84) * spec * 0.32;
            col += vec3(0.1, 0.18, 0.32) * pow(nh, 10.0) * ocean * lit * 0.18;

            // City lights on the night side.
            float night = 1.0 - smoothstep(-0.18, 0.06, ndl);
            vec3 lights = vec3(1.0, 0.72, 0.42) * pow(data.r, 1.6) * 2.4;
            col += lights * night * (1.0 - cloudShadow * 0.8);

            // Atmospheric scattering towards the limb, warmer at the terminator.
            float fres = pow(1.0 - max(dot(n, v), 0.0), 2.6);
            vec3 sky = mix(vec3(0.95, 0.45, 0.22), vec3(0.28, 0.55, 1.0), smoothstep(-0.05, 0.35, ndl));
            col = mix(col, sky * (0.25 + 0.9 * max(ndl + 0.15, 0.0)), fres * 0.75 * smoothstep(-0.25, 0.2, ndl));

            gl_FragColor = vec4(col, vis);
            #include <colorspace_fragment>
          }
        `,
      }),
    [uniforms],
  );

  const clouds = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        vertexShader: surface.vertexShader,
        fragmentShader: /* glsl */ `
          ${NOISE}
          ${WIPE}
          uniform sampler2D uClouds;
          uniform vec3 uSun;
          uniform float uCloudShift;
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vPosW;
          void main() {
            float vis = (1.0 - wipeMask()) * uOpacity;
            if (vis < 0.003) discard;
            vec3 n = normalize(vNormalW);
            float c = texture2D(uClouds, vUv + vec2(uCloudShift, 0.0)).r;
            c = smoothstep(0.08, 0.95, c);
            float ndl = dot(n, uSun);
            float lit = smoothstep(-0.12, 0.3, ndl);
            vec3 col = mix(vec3(1.0, 0.62, 0.42), vec3(1.0), smoothstep(0.0, 0.3, ndl)) * (0.02 + 1.15 * lit);
            gl_FragColor = vec4(col, c * vis * (0.15 + 0.85 * lit + 0.0));
            #include <colorspace_fragment>
          }
        `,
      }),
    [uniforms, surface],
  );

  const atmosphere = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        vertexShader: surface.vertexShader,
        fragmentShader: /* glsl */ `
          ${NOISE}
          ${WIPE}
          uniform vec3 uSun;
          uniform float uOpacity;
          uniform vec3 uCenter;
          uniform float uRadius;
          uniform float uShell;
          varying vec3 vNormalW;
          varying vec3 vPosW;
          void main() {
            float vis = (1.0 - wipeMask()) * uOpacity;
            if (vis < 0.003) discard;
            // Limb glow from the altitude of the view ray's closest approach to the planet:
            // exponential density, bright right at the edge of the disc, thin like the real one.
            vec3 dir = normalize(vPosW - cameraPosition);
            vec3 q = cameraPosition + dir * dot(uCenter - cameraPosition, dir);
            float h = clamp((length(q - uCenter) - uRadius) / (uShell - uRadius), 0.0, 1.0);
            float glow = exp(-h * 4.5) * (1.0 - h);
            float ndl = dot(normalize(q - uCenter), uSun);
            float day = smoothstep(-0.22, 0.3, ndl);
            float twilight = exp(-ndl * ndl * 45.0);
            vec3 col = vec3(0.3, 0.56, 1.0) * day * 1.35 + vec3(1.0, 0.42, 0.18) * twilight * 0.55;
            gl_FragColor = vec4(col * glow * vis, 1.0);
            #include <colorspace_fragment>
          }
        `,
      }),
    [uniforms, surface],
  );

  useEffect(() => {
    if (!maps) return;
    uniforms.uDay.value = maps.day;
    uniforms.uClouds.value = maps.clouds;
    uniforms.uData.value = maps.data;
  }, [maps, uniforms]);

  const dir = useMemo(() => new THREE.Vector3(), []);
  // Axial tilt (23.4°, about the logo-world Z axis), carried into the world with the orbit scenes.
  const tilt = useMemo(() => LATE_ROTATION.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.41)), []);
  const size = useThree((s) => s.size);
  const parallax = useRef({ x: 0, y: 0 });

  useFrame((state, dt) => {
    const p = progress.current;
    const visible = !!maps && inSpace(p);
    group.current.visible = visible;
    if (!visible) return;
    earthDirection(size.width / size.height, dir);
    // Gentle parallax with the pointer (the planet is far, so only a few tenths of a degree).
    const reduced = useExperience.getState().reducedMotion;
    parallax.current.x += ((reduced ? 0 : pointer.x) * 0.012 - parallax.current.x) * Math.min(1, dt * 2);
    parallax.current.y += ((reduced ? 0 : pointer.y) * 0.008 - parallax.current.y) * Math.min(1, dt * 2);
    dir.x -= parallax.current.x;
    dir.y += parallax.current.y;
    dir.normalize();
    group.current.position.copy(state.camera.position).addScaledVector(dir, EARTH.distance);
    uniforms.uCenter.value.copy(group.current.position);
    const t = state.clock.elapsedTime;
    // Extremely slow rotation (time + scroll), axial tilt 23.4°.
    planet.current.rotation.y = 2.35 + t * 0.0035 + p * 0.35;
    cloudMesh.current.rotation.y = planet.current.rotation.y;
    uniforms.uCloudShift.value = t * 0.00045 + p * 0.01;
    uniforms.uOpacity.value = 1;
  });

  return (
    <group ref={group} visible={false} quaternion={tilt}>
      <mesh ref={planet} material={surface} renderOrder={-80} frustumCulled={false}>
        <sphereGeometry args={[EARTH.radius, 160, 110]} />
      </mesh>
      <mesh ref={cloudMesh} material={clouds} renderOrder={-79} scale={1.006} frustumCulled={false}>
        <sphereGeometry args={[EARTH.radius, 128, 90]} />
      </mesh>
      <mesh material={atmosphere} renderOrder={-78} scale={ATMOSPHERE_SCALE} frustumCulled={false}>
        <sphereGeometry args={[EARTH.radius, 96, 64]} />
      </mesh>
    </group>
  );
}
