import { Suspense, useEffect, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import * as THREE from 'three';
import { COLORS, GRAPHICS } from '../config/experience';
import { useExperience } from '../store/experience';
import { queryParams } from '../utils/device';
import { Backdrop } from './Backdrop';
import { Environments } from './Environment';
import { Roadster } from './roadster/Roadster';
import { Track } from './Track';
import { CameraRig } from './CameraRig';
import { Effects } from './Effects';
import { SpeedLines } from './SpeedLines';
import { Wordmark3D } from './logo/Wordmark3D';
import { TrafficVehicles } from './TrafficVehicles';
import { ThrusterSmoke } from './ThrusterSmoke';
import { VolumetricSmoke } from './VolumetricSmoke';
import { Starship } from './Starship';
import { Earth } from './Earth';
import { Starfield } from './Starfield';
import { WipeDirector } from './WipeDirector';
import { OverlaySync } from './OverlaySync';

/**
 * Reports real loading progress (items of the critical assets) to the DOM loader. Listens to
 * three's DefaultLoadingManager directly and defers store writes to a microtask, because loaders
 * start synchronously while React renders the suspended components.
 */
function useLoadingReporter() {
  useEffect(() => {
    const manager = THREE.DefaultLoadingManager;
    const prev = manager.onProgress;
    manager.onProgress = (url, loaded, total) => {
      prev?.(url, loaded, total);
      queueMicrotask(() => {
        const s = useExperience.getState();
        if (!s.ready) s.set({ loaded: Math.max(s.loaded, Math.min(0.98, loaded / Math.max(1, total))) });
      });
    };
    return () => {
      manager.onProgress = prev;
    };
  }, []);
}

/** Mounted once every critical asset has resolved: pre-compiles shaders, then opens the curtain. */
function ReadyGate() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    let cancelled = false;
    const done = () => !cancelled && useExperience.getState().set({ ready: true, loaded: 1 });
    gl.compileAsync(scene, camera).then(done, done);
    return () => {
      cancelled = true;
    };
  }, [gl, scene, camera]);
  return null;
}

/** Deferred scenes (aircraft, spacecraft, Earth) compile in the background once loaded. */
function DeferredCompile() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    const id = window.setTimeout(() => gl.compileAsync(scene, camera).catch(() => undefined), 400);
    return () => window.clearTimeout(id);
  }, [gl, scene, camera]);
  return null;
}

export function Experience() {
  useLoadingReporter();
  const tier = useExperience((s) => s.tier);
  const ready = useExperience((s) => s.ready);
  const g = GRAPHICS[tier];
  const [dpr, setDpr] = useState(() => Math.min(window.devicePixelRatio, g.dpr[1]));
  const fixed = queryParams().debug || /HeadlessChrome/.test(navigator.userAgent);

  useEffect(() => setDpr(Math.min(window.devicePixelRatio, g.dpr[1])), [g.dpr]);

  return (
    <Canvas
      className="webgl"
      frameloop="never"
      dpr={dpr}
      gl={{ antialias: false, alpha: false, stencil: false, depth: true, powerPreference: 'high-performance' }}
      camera={{ fov: 13, near: 0.1, far: 9000, position: [0, 0.6, 19] }}
      onCreated={({ gl: renderer, camera, scene }) => {
        renderer.setClearColor(new THREE.Color(COLORS.paper), 1);
        // Layer 1 carries drawing strokes and helpers that must not appear in baked shadows.
        camera.layers.enable(1);
        // Inspection hooks for the automated tests (read-only use).
        Object.assign(window as unknown as Record<string, unknown>, { __scene: scene, __camera: camera, __gl: renderer });
      }}
      aria-hidden="true"
    >
      {!fixed && (
        <PerformanceMonitor
          bounds={() => [45, 58]}
          flipflops={4}
          onDecline={() => setDpr((d) => Math.max(g.dpr[0], +(d - 0.25).toFixed(2)))}
          onIncline={() => setDpr((d) => Math.min(Math.min(window.devicePixelRatio, g.dpr[1]), +(d + 0.25).toFixed(2)))}
        />
      )}
      <Suspense fallback={null}>
        <Environments />
        <Roadster />
        <Track />
        <SpeedLines />
        <Wordmark3D />
        {/* Everything below reads the camera: it must update after the rig (same-frame alignment). */}
        <CameraRig />
        <Backdrop />
        <WipeDirector />
        <OverlaySync />
        <Effects />
        <ReadyGate />
      </Suspense>
      {ready && (
        <Suspense fallback={null}>
          <TrafficVehicles />
          <ThrusterSmoke />
          <VolumetricSmoke />
          <Starship />
          <Earth />
          <Starfield />
          <DeferredCompile />
        </Suspense>
      )}
    </Canvas>
  );
}
