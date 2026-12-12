import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { COLORS, LOGO, T } from '../../config/experience';
import { progress } from '../../store/experience';
import { NOISE, WIPE } from '../../shaders/chunks';
import { wipeUniforms } from '../wipe';
import { toneCompensated } from '../../utils/color';
import { ease, seg, smoothstep } from '../../utils/math';
import { WORDMARK, type WordmarkPiece } from './wordmark';
import { inSpace } from '../../animations/space';
import { matrixToWorld } from '../../animations/world';

/**
 * The wordmark is assembled flat on the ground plane, in the same world as the track, so the
 * narrowed track literally becomes the stem of the T and the Starship can fly between it and the
 * camera. Pieces are real SVG shapes (SVGLoader → ShapeGeometry) revealed by directional masks,
 * preceded by a red contour traced like the opening drawing.
 */
const WIPE_DIR: Record<WordmarkPiece['wipe'], [number, number, number]> = {
  // [axis (0 = x, 1 = y), direction sign, centre mode]
  'center-x': [0, 0, 1],
  left: [0, -1, 0],
  right: [0, 1, 0],
  down: [1, 1, 0],
  up: [1, -1, 0],
};

interface Built {
  piece: WordmarkPiece;
  mesh: THREE.Mesh;
  fill: THREE.ShaderMaterial;
  line?: THREE.LineSegments;
  lineMat?: THREE.ShaderMaterial;
}

function buildPieces(): Built[] {
  const loader = new SVGLoader();
  const red = toneCompensated(COLORS.red);
  return WORDMARK.map((piece) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><path d="${piece.d}"/></svg>`;
    const data = loader.parse(svg);
    const shapes = data.paths.flatMap((p) => p.toShapes());
    const geometry = new THREE.ShapeGeometry(shapes, 12);
    geometry.computeBoundingBox();
    const bb = geometry.boundingBox!;
    const [axis, sign, centre] = WIPE_DIR[piece.wipe];
    const fill = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: false,
      uniforms: {
        uColor: { value: red },
        uReveal: { value: 0 },
        uBoxMin: { value: new THREE.Vector2(bb.min.x, bb.min.y) },
        uBoxMax: { value: new THREE.Vector2(bb.max.x, bb.max.y) },
        uAxis: { value: axis },
        uSign: { value: sign },
        uCentre: { value: centre },
        uStemX: { value: (LOGO.svg.stem.x0 + LOGO.svg.stem.x1) / 2 },
        ...wipeUniforms,
      },
      vertexShader: /* glsl */ `
        varying vec2 vSvg;
        void main() {
          vSvg = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        ${NOISE}
        ${WIPE}
        uniform vec3 uColor;
        uniform float uReveal;
        uniform vec2 uBoxMin;
        uniform vec2 uBoxMax;
        uniform float uAxis;
        uniform float uSign;
        uniform float uCentre;
        uniform float uStemX;
        varying vec2 vSvg;
        void main() {
          if (wipeMask() < 0.5) discard;
          vec2 t = (vSvg - uBoxMin) / max(uBoxMax - uBoxMin, vec2(1e-4));
          float k;
          if (uCentre > 0.5) {
            float halfW = max(uStemX - uBoxMin.x, uBoxMax.x - uStemX);
            k = abs(vSvg.x - uStemX) / halfW;
          } else {
            float c = uAxis < 0.5 ? t.x : t.y;
            k = uSign > 0.0 ? c : 1.0 - c;
          }
          if (k > uReveal) discard;
          gl_FragColor = vec4(uColor, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
    const mesh = new THREE.Mesh(geometry, fill);
    mesh.frustumCulled = false;

    let line: THREE.LineSegments | undefined;
    let lineMat: THREE.ShaderMaterial | undefined;
    if (piece.outline) {
      const pts: number[] = [];
      const along: number[] = [];
      for (const shape of shapes) {
        const contour = shape.getPoints(24);
        let total = 0;
        for (let i = 0; i < contour.length; i++) total += contour[i].distanceTo(contour[(i + 1) % contour.length]);
        let acc = 0;
        for (let i = 0; i < contour.length; i++) {
          const a = contour[i];
          const b = contour[(i + 1) % contour.length];
          const l = a.distanceTo(b);
          pts.push(a.x, a.y, 0, b.x, b.y, 0);
          along.push(acc / total, (acc + l) / total);
          acc += l;
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      g.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
      lineMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uDraw: { value: 0 }, uOpacity: { value: 0 }, uColor: { value: red }, ...wipeUniforms },
        vertexShader: /* glsl */ `
          attribute float aAlong;
          varying float vAlong;
          void main() {
            vAlong = aAlong;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          ${NOISE}
          ${WIPE}
          uniform float uDraw;
          uniform float uOpacity;
          uniform vec3 uColor;
          varying float vAlong;
          void main() {
            if (vAlong > uDraw || wipeMask() < 0.5) discard;
            gl_FragColor = vec4(uColor, uOpacity);
            #include <colorspace_fragment>
          }
        `,
      });
      line = new THREE.LineSegments(g, lineMat);
      line.frustumCulled = false;
    }
    return { piece, mesh, fill, line, lineMat };
  });
}

export function Wordmark3D() {
  const group = useRef<THREE.Group>(null!);
  const pieces = useMemo(buildPieces, []);

  /**
   * SVG → world: svg x → +Z (screen right), svg y (down) → −X (screen down), on the ground plane.
   * The matrix is a reflection (SVG is y-down), hence the double-sided materials.
   */
  const matrix = useMemo(() => {
    const s = LOGO.scale;
    const m = new THREE.Matrix4().set(
      0, -s, 0, LOGO.x + LOGO.cy * s,
      0, 0, 1, 0.006,
      s, 0, 0, LOGO.z - LOGO.cx * s,
      0, 0, 0, 1,
    );
    // Authored in the logo world (track along +X): rotated with it into the world (world.ts).
    return matrixToWorld(m);
  }, []);

  useFrame(() => {
    const p = progress.story;
    const u = seg(p, T.logoBuild[0], T.logoBuild[1]);
    const visible = p > T.logoBuild[0] - 0.002 && !inSpace(progress.current);
    group.current.visible = visible;
    if (!visible) return;
    for (const b of pieces) {
      const [w0, w1] = b.piece.window;
      const local = seg(u, w0, w1);
      const fillT = ease.inOutCubic(seg(local, b.line ? 0.32 : 0, 1));
      b.fill.uniforms.uReveal.value = fillT * 1.001;
      // Slide into place.
      const slide = 1 - ease.outCubic(seg(local, 0, 0.9));
      b.mesh.position.set(b.piece.slide[0] * slide, b.piece.slide[1] * slide, 0);
      b.mesh.visible = fillT > 0;
      if (b.line && b.lineMat) {
        b.line.position.copy(b.mesh.position);
        b.lineMat.uniforms.uDraw.value = ease.inOutSine(seg(local, 0, 0.55)) * 1.001;
        b.lineMat.uniforms.uOpacity.value = smoothstep(0, 0.08, local) * (1 - smoothstep(0.75, 1, local));
        b.line.visible = local > 0 && local < 1;
      }
    }
  });

  return (
    <group ref={group} matrixAutoUpdate={false} matrix={matrix} visible={false}>
      {pieces.map((b) => (
        <group key={b.piece.id}>
          <primitive object={b.mesh} />
          {b.line && <primitive object={b.line} />}
        </group>
      ))}
    </group>
  );
}
