import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { BAND_ITEMS, COLORS, T, TRACK } from '../config/experience';
import { progress } from '../store/experience';
import { trackState, type TrackState, carX } from '../animations/choreography';
import { NOISE, WIPE } from '../shaders/chunks';
import { wipeUniforms } from './wipe';
import { toneCompensated } from '../utils/color';
import { seg, smoothstep } from '../utils/math';
import { inSpace } from '../animations/space';

/**
 * Text strips on the vertical faces (top y, height — metres). The lens rides just under the top
 * edge, so only the upper metre of the faces is in frame. The end face is closer to the camera
 * (rear view) than the side face (profile), hence two strips sized to land in the lower part of
 * the band in both views.
 */
const END_TEXT: [number, number] = [-0.16, 0.4];
const SIDE_TEXT: [number, number] = [-0.45, 0.52];
const TEXT_TOP = END_TEXT[0];
const TEXT_HEIGHT = END_TEXT[1];
const tileLength = { current: 44 };

/** Draws the condensed spec line into a canvas once the web font is available. */
function useBandTexture(anisotropy: number) {
  const [texture, setTexture] = useState<THREE.CanvasTexture | null>(null);
  useEffect(() => {
    let cancelled = false;
    const font = '500 300px "Barlow Condensed"';
    const draw = () => {
      if (cancelled) return;
      const canvas = document.createElement('canvas');
      canvas.width = 4096;
      canvas.height = 512;
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#ffffff';
      ctx.font = font;
      ctx.textBaseline = 'middle';
      (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '6px';
      const text = BAND_ITEMS.join('   —   ') + '   —   ';
      const metrics = ctx.measureText(text);
      // Fit exactly one repetition of the sentence in the canvas width for a seamless repeat.
      const scale = canvas.width / metrics.width;
      ctx.save();
      ctx.scale(scale, 1);
      ctx.fillText(text, 0, canvas.height * 0.53);
      ctx.restore();
      // World length of one repetition that preserves the glyph proportions on the slab faces.
      const metresPerPx = TEXT_HEIGHT / canvas.height;
      tileLength.current = metrics.width * metresPerPx;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = anisotropy;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.needsUpdate = true;
      setTexture(tex);
    };
    // The band is drawn even if the web font cannot be loaded (a condensed system font is used).
    (document.fonts ? document.fonts.load(font) : Promise.resolve([])).then(draw, draw);
    return () => {
      cancelled = true;
    };
  }, [anisotropy]);
  return texture;
}

export function Track() {
  const gl = useThree((s) => s.gl);
  const band = useBandTexture(Math.min(16, gl.capabilities.getMaxAnisotropy()));
  const mesh = useRef<THREE.Mesh>(null!);
  const state = useMemo<TrackState>(() => ({ visible: false, width: TRACK.bandWidth, x0: 0, x1: 1, z: 0, grow: 0 }), []);

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uRed: { value: toneCompensated(COLORS.red) }, // vertical faces: the band
        uRedTop: { value: toneCompensated(COLORS.red) }, // top face: the track / the T stem
        uWhite: { value: toneCompensated(COLORS.paper) }, // same white as the page: no bloom
        uBand: { value: null as THREE.Texture | null },
        uBandOn: { value: 0 },
        uTextOpacity: { value: 0 },
        uScroll: { value: 0 },
        uGrow: { value: 0 },
        uHalfWidth: { value: TRACK.bandWidth / 2 },
        uMarkings: { value: 0 },
        uTextBand: { value: new THREE.Vector2(TEXT_TOP, TEXT_TOP - TEXT_HEIGHT) }, // end face text (y range)
        uSideBand: { value: new THREE.Vector2(SIDE_TEXT[0], SIDE_TEXT[0] - SIDE_TEXT[1]) }, // side faces
        uTile: { value: tileLength.current },
        // Glyph proportions are preserved when the tile length scales with the strip height.
        uEndScale: { value: END_TEXT[1] / TEXT_HEIGHT },
        uSideScale: { value: SIDE_TEXT[1] / TEXT_HEIGHT },
        ...wipeUniforms,
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        varying vec3 vNormalW;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        ${NOISE}
        ${WIPE}
        uniform vec3 uRed;
        uniform vec3 uRedTop;
        uniform vec3 uWhite;
        uniform sampler2D uBand;
        uniform float uBandOn;
        uniform float uTextOpacity;
        uniform float uScroll;
        uniform float uGrow;
        uniform float uHalfWidth;
        uniform float uMarkings;
        uniform vec2 uTextBand;
        uniform vec2 uSideBand;
        uniform float uTile;
        uniform float uEndScale;
        uniform float uSideScale;
        varying vec3 vWorld;
        varying vec3 vNormalW;

        float lineAA(float d, float w) {
          float fw = fwidth(d);
          return 1.0 - smoothstep(w - fw, w + fw, abs(d));
        }

        void main() {
          // Scene 02: the red spreads out from beneath the car like poured paint (radial reveal),
          // reaches the end face (the band) and floods the whole track to the horizon.
          if (length(vWorld.xz) > uGrow) discard;
          if (wipeMask() < 0.5) discard;

          vec3 col = uRed;
          vec3 n = normalize(vNormalW);
          bool top = n.y > 0.5;
          if (top) {
            col = uRedTop;
            // Minimal speed-track markings: fine edge lines + dashed centre line + 10 m ticks.
            float edgeL = lineAA(vWorld.z - (uHalfWidth - 0.5), 0.022);
            float edgeR = lineAA(vWorld.z + (uHalfWidth - 0.5), 0.022);
            float dash = step(0.6, fract(vWorld.x / 8.0)) * lineAA(vWorld.z, 0.02);
            float m = max(max(edgeL, edgeR), dash * 0.75) * uMarkings;
            col = mix(col, uWhite, m * 0.42);
          } else {
            // Vertical faces: large condensed white type, scrolling with the progress.
            // End face (normal −X) is read from behind the car: screen-right = +Z.
            float u;
            vec2 band;
            if (abs(n.x) > 0.5) {
              u = (n.x < 0.0 ? vWorld.z : -vWorld.z) / (uTile * uEndScale) + uScroll;
              band = uTextBand;
            } else {
              u = (n.z > 0.0 ? vWorld.x : -vWorld.x) / (uTile * uSideScale) + uScroll;
              band = uSideBand;
            }
            float v = (vWorld.y - band.y) / (band.x - band.y);
            if (v > 0.0 && v < 1.0 && uBandOn > 0.5) {
              float a = texture2D(uBand, vec2(u, v)).a;
              col = mix(col, uWhite, a * uTextOpacity);
            }
            // Hairline white rule just under the top edge of the band.
            float rule = lineAA(vWorld.y + 0.028, 0.0022);
            col = mix(col, uWhite, rule * uTextOpacity * 0.6);
          }
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
  }, []);

  useEffect(() => {
    material.uniforms.uBand.value = band;
    material.uniforms.uBandOn.value = band ? 1 : 0;
    material.uniforms.uTile.value = tileLength.current;
  }, [band, material]);

  useFrame(() => {
    const p = progress.current;
    trackState(p, state);
    const m = mesh.current;
    m.visible = state.visible && !inSpace(p);
    if (!m.visible) return;
    const length = state.x1 - state.x0;
    const height = state.height ?? TRACK.height;
    m.scale.set(length, height, state.width);
    m.position.set(state.x0 + length / 2, -height / 2, state.z);
    const u = material.uniforms;
    // Exponential spread: 0.4 m → 2.4 km (the far end of the track) over the reveal window.
    u.uGrow.value = state.grow <= 0 ? 0 : state.grow >= 1 ? 1e6 : 0.4 * Math.pow(6000, state.grow);
    u.uHalfWidth.value = state.width / 2;
    u.uTextOpacity.value = smoothstep(T.trackIn[1] - 0.01, T.trackIn[1] + 0.02, p) * (1 - smoothstep(0.455, 0.49, p));
    u.uScroll.value = seg(p, T.bandText[0], T.bandText[1]) * 1.6 + carX(p) * 0.004;
    u.uMarkings.value = smoothstep(0.3, 0.36, p) * (1 - smoothstep(T.narrow[0], T.narrow[0] + 0.02, p));
  });

  return (
    <mesh ref={mesh} material={material} frustumCulled={false} renderOrder={0}>
      <boxGeometry args={[1, 1, 1]} />
    </mesh>
  );
}
