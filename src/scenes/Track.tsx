import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { BAND_ITEMS, COLORS, T, TRACK } from '../config/experience';
import { progress } from '../store/experience';
import { trackState, type TrackState } from '../animations/choreography';
import { carArcLength, TURN_LENGTH, TURN_RADIUS, TURN_START } from '../animations/film';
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

/**
 * Static geometry of the slab in path coordinates: every vertex stores its arc length (aS), its
 * lateral side (aU ±1), its height (aH 0 / −1) and its face. The vertex shader places it on the
 * curved centre line (straight → 90° left turn → straight), clamping aS to the visible range, so
 * the same buffers draw the band, the curve, the vertical track and the T stem.
 */
function slabGeometry() {
  const S: number[] = [];
  for (let s = -40; s < TURN_START; s += 20) S.push(s);
  for (let i = 0; i <= 48; i++) S.push(TURN_START + (TURN_LENGTH * i) / 48);
  for (let s = TURN_START + TURN_LENGTH + 20; s <= 1500; s += 20) S.push(s);
  const aS: number[] = [], aU: number[] = [], aH: number[] = [], aF: number[] = [];
  const index: number[] = [];
  const strip = (u0: number, h0: number, u1: number, h1: number, face: number) => {
    const base = aS.length;
    for (const s of S) {
      aS.push(s, s);
      aU.push(u0, u1);
      aH.push(h0, h1);
      aF.push(face, face);
    }
    for (let i = 0; i < S.length - 1; i++) {
      const a = base + i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  };
  strip(1, 0, -1, 0, 0); // top
  strip(1, -1, 1, 0, 1); // right side (+lateral): the band seen in profile
  strip(-1, 0, -1, -1, 2); // left side
  const cap = (s: number, face: number) => {
    const base = aS.length;
    for (const [u, h] of [[-1, 0], [1, 0], [1, -1], [-1, -1]]) {
      aS.push(s);
      aU.push(u);
      aH.push(h);
      aF.push(face);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  cap(-1e6, 3); // start (the end face seen from behind the car)
  cap(1e6, 4); // far end
  const g = new THREE.BufferGeometry();
  g.setAttribute('aS', new THREE.Float32BufferAttribute(aS, 1));
  g.setAttribute('aU', new THREE.Float32BufferAttribute(aU, 1));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(aH, 1));
  g.setAttribute('aFace', new THREE.Float32BufferAttribute(aF, 1));
  // Placeholder positions (computed in the shader); three needs the attribute for draw counts.
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(aS.length * 3), 3));
  g.setIndex(index);
  return g;
}

export function Track() {
  const gl = useThree((s) => s.gl);
  const band = useBandTexture(Math.min(16, gl.capabilities.getMaxAnisotropy()));
  const mesh = useRef<THREE.Mesh>(null!);
  const state = useMemo<TrackState>(() => ({ visible: false, width: TRACK.bandWidth, x0: 0, x1: 1, z: 0, grow: 0 }), []);
  const geometry = useMemo(slabGeometry, []);

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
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
        uHeight: { value: TRACK.height },
        uS0: { value: 0 },
        uS1: { value: 1 },
        uTurn: { value: new THREE.Vector3(TURN_START, TURN_RADIUS, TURN_LENGTH) },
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
        attribute float aS;
        attribute float aU;
        attribute float aH;
        attribute float aFace;
        uniform float uS0;
        uniform float uS1;
        uniform float uHalfWidth;
        uniform float uHeight;
        uniform vec3 uTurn; // start, radius, length
        varying vec3 vWorld;
        varying float vS;
        varying float vLat;
        varying float vFace;
        void pathAt(float s, out vec3 c, out vec3 t) {
          if (s <= uTurn.x) {
            c = vec3(s, 0.0, 0.0);
            t = vec3(1.0, 0.0, 0.0);
          } else if (s <= uTurn.x + uTurn.z) {
            float a = (s - uTurn.x) / uTurn.y;
            c = vec3(uTurn.x + uTurn.y * sin(a), 0.0, -uTurn.y + uTurn.y * cos(a));
            t = vec3(cos(a), 0.0, -sin(a));
          } else {
            c = vec3(uTurn.x + uTurn.y, 0.0, -uTurn.y - (s - uTurn.x - uTurn.z));
            t = vec3(0.0, 0.0, -1.0);
          }
        }
        void main() {
          float s = clamp(aS, uS0, uS1);
          vec3 c;
          vec3 t;
          pathAt(s, c, t);
          vec3 l = vec3(-t.z, 0.0, t.x); // right-hand side of the direction of travel
          vec3 pos = c + l * aU * uHalfWidth + vec3(0.0, aH * uHeight, 0.0);
          vWorld = pos;
          vS = s;
          vLat = aU * uHalfWidth;
          vFace = aFace;
          gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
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
        varying float vS;
        varying float vLat;
        varying float vFace;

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
          if (vFace < 0.5) {
            col = uRedTop;
            // Minimal track markings: fine edge lines + dashed centre line, following the curve.
            float edgeL = lineAA(vLat - (uHalfWidth - 0.5), 0.022);
            float edgeR = lineAA(vLat + (uHalfWidth - 0.5), 0.022);
            float dash = step(0.6, fract(vS / 8.0)) * lineAA(vLat, 0.02);
            float m = max(max(edgeL, edgeR), dash * 0.75) * uMarkings;
            col = mix(col, uWhite, m * 0.42);
          } else {
            // Vertical faces: large condensed white type, scrolling with the progress.
            float u;
            vec2 band;
            if (vFace > 2.5) {
              // End face, read from behind the car: screen-right = +lateral.
              u = (vFace < 3.5 ? vLat : -vLat) / (uTile * uEndScale) + uScroll;
              band = uTextBand;
            } else {
              u = (vFace < 1.5 ? vS : -vS) / (uTile * uSideScale) + uScroll;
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
    const p = progress.story;
    trackState(p, state);
    const m = mesh.current;
    m.visible = state.visible && !inSpace(progress.current);
    if (!m.visible) return;
    const u = material.uniforms;
    u.uS0.value = state.x0;
    u.uS1.value = state.x1;
    u.uHeight.value = state.height ?? TRACK.height;
    // Exponential spread: 0.4 m → 2.4 km (the far end of the track) over the reveal window.
    u.uGrow.value = state.grow <= 0 ? 0 : state.grow >= 1 ? 1e6 : 0.4 * Math.pow(6000, state.grow);
    u.uHalfWidth.value = state.width / 2;
    u.uTextOpacity.value = smoothstep(T.trackIn[1] - 0.01, T.trackIn[1] + 0.02, p) * (1 - smoothstep(0.455, 0.49, p));
    u.uScroll.value = seg(p, T.bandText[0], T.bandText[1]) * 1.6 + carArcLength(progress.current) * 0.004;
    u.uMarkings.value = smoothstep(0.3, 0.36, p) * (1 - smoothstep(T.narrow[0], T.narrow[0] + 0.02, p));
  });

  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={0} />;
}
