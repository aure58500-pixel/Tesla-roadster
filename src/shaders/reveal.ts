import * as THREE from 'three';
import { NOISE } from './chunks';

/**
 * Materialisation patch for the car's PBR materials (MeshStandard / MeshPhysical).
 *
 *  • uRvFront  — position of the reveal front along the car length (model z, nose = +z). Fragments
 *                behind the front (z < front) are discarded, with an fbm-noised, glowing red edge.
 *  • uRvClay   — 1 = neutral clay model (matte, uncoloured, no clearcoat), 0 = final materials.
 *  • uRvCarInv — inverse world matrix of the car's model-space group, to get model coordinates.
 *
 * Uniform objects are shared by every patched material, so one write animates the whole car.
 */
export const revealUniforms = {
  uRvFront: { value: -10 },
  uRvSoft: { value: 0.45 },
  uRvClay: { value: 0 },
  uRvClayColor: { value: new THREE.Color('#d9d9d6') },
  uRvEdgeColor: { value: new THREE.Color('#E60023') },
  uRvEdge: { value: 0 },
  uRvCarInv: { value: new THREE.Matrix4() },
  uRvEmissive: { value: 1 },
};

/**
 * `extra` runs after the reveal patch on the same shader (e.g. the atlas shading of the 2026 model);
 * its code inserted right after an include runs before the reveal's own code at that include.
 */
export function applyReveal(
  material: THREE.MeshStandardMaterial,
  opts: { glass?: boolean; emissive?: boolean; extra?: (shader: THREE.WebGLProgramParametersWithUniforms) => void; key?: string } = {},
) {
  material.polygonOffset = true;
  material.polygonOffsetFactor = 1;
  material.polygonOffsetUnits = 1;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, revealUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform mat4 uRvCarInv;
        varying vec3 vRvPos;`,
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
        vRvPos = (uRvCarInv * modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        ${NOISE}
        uniform float uRvFront;
        uniform float uRvSoft;
        uniform float uRvClay;
        uniform vec3 uRvClayColor;
        uniform vec3 uRvEdgeColor;
        uniform float uRvEdge;
        uniform float uRvEmissive;
        varying vec3 vRvPos;
        float rvEdgeMask = 0.0;`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        /* glsl */ `#include <clipping_planes_fragment>
        {
          float n = rv_fbm(vRvPos * 3.2) - 0.5;
          float d = vRvPos.z - (uRvFront + n * uRvSoft);
          if (d < 0.0) discard;
          rvEdgeMask = 1.0 - smoothstep(0.0, 0.05, d);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, uRvClayColor, uRvClay);
        ${opts.glass ? 'diffuseColor.a = mix(diffuseColor.a, 0.55, uRvClay);' : ''}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, ${opts.glass ? '0.25' : '0.58'}, uRvClay);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        /* glsl */ `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.0, uRvClay);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        totalEmissiveRadiance *= (1.0 - uRvClay) * uRvEmissive;
        totalEmissiveRadiance += uRvEdgeColor * rvEdgeMask * uRvEdge;`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        /* glsl */ `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= (1.0 - uRvClay);
        #endif`,
      );
    opts.extra?.(shader);
  };
  material.customProgramCacheKey = () => `reveal-${opts.glass ? 'g' : 's'}${opts.key ? `-${opts.key}` : ''}`;
  material.needsUpdate = true;
  return material;
}
