import { Suspense, useEffect, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { Environments } from '../scenes/Environment';
import { Roadster } from '../scenes/roadster/Roadster';
import { Starship } from '../scenes/Starship';
import { progress, useExperience } from '../store/experience';
import { storyTime } from '../animations/film';
import { useGLTF } from '@react-three/drei';
import { assetUrl } from '../utils/loaders';

/**
 * Development / QA tool: `?viewer=roadster|starship|sr71&az=30&el=12&dist=9`.
 * Renders one production component (same materials, same normalisation) in the studio lighting,
 * from a given azimuth/elevation, so models can be checked from every angle by the test harness.
 */
function Rig({ target, dist, az, el }: { target: THREE.Vector3; dist: number; az: number; el: number }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  useFrame(() => {
    const a = (az * Math.PI) / 180;
    const e = (el * Math.PI) / 180;
    camera.position.set(target.x + dist * Math.cos(e) * Math.sin(a), target.y + dist * Math.sin(e), target.z + dist * Math.cos(e) * Math.cos(a));
    camera.lookAt(target);
    camera.updateMatrixWorld();
  });
  return null;
}

/** Any GLB from /public as authored (QA of candidate assets before integration). */
function RawModel({ url }: { url: string }) {
  const gltf = useGLTF(url);
  return <primitive object={gltf.scene} />;
}

function Ready() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    gl.compileAsync(scene, camera).then(() => useExperience.getState().set({ ready: true }));
  }, [gl, scene, camera]);
  return null;
}

export function ModelViewer({ name }: { name: string }) {
  const q = new URLSearchParams(window.location.search);
  const az = Number(q.get('az') ?? 35);
  const el = Number(q.get('el') ?? 10);
  // Progress fixed inside the reveal scene by default: car fully materialised, studio lighting,
  // track hidden. `&vp=` overrides it (e.g. the Starship's engine burn and space reflections).
  progress.current = progress.target = Number(q.get('vp') ?? 0.243);
  progress.story = storyTime(progress.current);
  progress.introTime = 999;
  const target = useMemo(
    () => (q.has('tx') ? new THREE.Vector3(Number(q.get('tx')), Number(q.get('ty') ?? 0), Number(q.get('tz') ?? 0)) : name === 'roadster' ? new THREE.Vector3(0, 0.6, 0) : new THREE.Vector3(0, 0, 0)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [name],
  );
  const dist = Number(q.get('dist') ?? (name === 'roadster' ? 8.5 : name === 'starship' ? 34 : 46));

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      (window as unknown as { __frames: number }).__frames = ((window as unknown as { __frames?: number }).__frames ?? 0) + 1;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#F4F4F2' }}>
      <Canvas camera={{ fov: 30, near: 0.1, far: 2000 }} gl={{ antialias: true }} onCreated={({ camera }) => camera.layers.enable(1)}>
        <Suspense fallback={null}>
          <Environments />
          {name === 'roadster' && <Roadster />}
          {name === 'starship' && <Starship viewer />}
          {name === 'glb' && <RawModel url={assetUrl(q.get('src') ?? '')} />}
          <Rig target={target} dist={dist} az={az} el={el} />
          <EffectComposer multisampling={4}>
            <ToneMapping mode={ToneMappingMode.NEUTRAL} />
          </EffectComposer>
          <Ready />
        </Suspense>
      </Canvas>
    </div>
  );
}
