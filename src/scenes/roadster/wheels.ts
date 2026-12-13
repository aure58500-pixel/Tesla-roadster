import * as THREE from 'three';

/**
 * Wheels of the 2026 Roadster.
 *
 * In the model, each `Wheel_*` node carries a base rotation (+90° about X) and its geometry's own
 * axle is local Y. The spin therefore has to be applied about the axle *in the parent frame* (the
 * car frame of the model: +X forward, +Y up, +Z to the right), not about a local axis:
 *     node.quaternion = steer(parent Y) · spin(parent Z) · base
 * Rolling forward without slipping is a negative rotation about +Z (ω = −v / R).
 *
 * At speed, a scroll-driven wheel turns several spoke pitches per displayed frame and the five
 * spokes strobe (they seem to stop or turn backwards). Like a film camera, the rig caps the visible
 * rotation per frame below half a spoke pitch and fades in a motion-blur disc over the spokes.
 */
const AXLE = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const SPOKES = 5;
/** Largest visible rotation per frame: well under half a spoke pitch (36°), so it never strobes. */
const MAX_STEP = (Math.PI / SPOKES) * 0.62;

export interface WheelRig {
  node: THREE.Object3D;
  base: THREE.Quaternion;
  front: boolean;
  disc: THREE.Mesh;
}

let blurTexture: THREE.CanvasTexture | null = null;
/** Alpha profile of a spinning five-spoke rim: hub hole, blurred spokes, solid rim lip. */
function getBlurTexture() {
  if (blurTexture) return blurTexture;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2); // 0…1 = rim lip
      let a = 0;
      if (r > 0.2 && r <= 0.92) {
        // Spokes cover ~45 % of each ring; they are wider near the hub. Fine concentric streaks.
        const cover = 0.62 - 0.22 * (r - 0.2) / 0.72;
        a = cover * (0.92 + 0.08 * Math.sin(r * 140)) * Math.min(1, (r - 0.2) / 0.04);
      } else if (r > 0.92 && r <= 1) a = 0.95 * Math.min(1, (1 - r) / 0.025);
      const v = Math.round(255 * a);
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  blurTexture = new THREE.CanvasTexture(c);
  blurTexture.colorSpace = THREE.NoColorSpace;
  return blurTexture;
}

/**
 * Collects the four wheels and builds their blur discs (added to each wheel's parent).
 * `radius` is the radius of the rim face the spokes sit on; `color` the average spinning rim tone
 * (the 2026 model has light metal aero covers under five black spokes).
 */
export function createWheelRigs(scene: THREE.Object3D, disc: { radius: number; color: string }) {
  const rigs: WheelRig[] = [];
  scene.updateMatrixWorld(true);
  const discMaterial = new THREE.MeshStandardMaterial({
    name: 'wheel-blur',
    color: disc.color,
    metalness: 0.85,
    roughness: 0.38,
    transparent: true,
    opacity: 0,
    alphaMap: getBlurTexture(),
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  scene.traverse((obj) => {
    const m = /^Wheel_(F|R)(L|R)$/.exec(obj.name);
    if (!m || !obj.parent) return;
    const parent = obj.parent;
    // Outer face of the wheel in the parent frame (where the spokes are).
    const box = new THREE.Box3().setFromObject(obj).applyMatrix4(parent.matrixWorld.clone().invert());
    const side = Math.sign(obj.position.z) || 1;
    const face = side > 0 ? box.max.z : box.min.z;
    const discMesh = new THREE.Mesh(new THREE.CircleGeometry(disc.radius, 48), discMaterial);
    discMesh.name = `${obj.name}_blur`;
    discMesh.position.set(obj.position.x, obj.position.y, face - side * 0.022);
    if (side < 0) discMesh.rotation.y = Math.PI;
    discMesh.renderOrder = 3;
    discMesh.visible = false;
    discMesh.userData.hub = obj.position.clone();
    discMesh.userData.offset = new THREE.Vector3(0, 0, face - side * 0.022 - obj.position.z);
    parent.add(discMesh);
    rigs.push({ node: obj, base: obj.quaternion.clone(), front: m[1] === 'F', disc: discMesh });
  });
  return { rigs, discMaterial };
}

const _spin = new THREE.Quaternion();
const _steer = new THREE.Quaternion();
const _off = new THREE.Vector3();

export class WheelSpinner {
  angle = 0;
  blur = 0;
  private lastS: number | null = null;

  /**
   * @param s      distance travelled along the track (m)
   * @param radius wheel radius (m)
   * @param steer  front-wheel steering angle (rad, + = left)
   * @param idle   extra rotation this frame (rad), e.g. the slow spin in orbit
   */
  update(rigs: WheelRig[], disc: THREE.MeshStandardMaterial, s: number, radius: number, steer: number, idle: number, dt: number) {
    const physical = this.lastS === null ? 0 : (s - this.lastS) / radius;
    this.lastS = s;
    this.angle += THREE.MathUtils.clamp(physical, -MAX_STEP, MAX_STEP) + idle;
    const target = THREE.MathUtils.smoothstep(Math.abs(physical), MAX_STEP * 0.4, MAX_STEP * 1.1);
    // Fade in fast, fade out over ~0.25 s, like a shutter catching up.
    this.blur += (target - this.blur) * Math.min(1, dt * (target > this.blur ? 30 : 6));
    disc.opacity = 0.9 * this.blur;
    _spin.setFromAxisAngle(AXLE, -this.angle);
    for (const w of rigs) {
      const a = w.front ? steer : 0;
      _steer.setFromAxisAngle(UP, a);
      w.node.quaternion.copy(_steer).multiply(_spin).multiply(w.base);
      w.disc.visible = this.blur > 0.01;
      // The disc stays upright (no spin) and follows the steering about the hub.
      _off.copy(w.disc.userData.offset as THREE.Vector3).applyQuaternion(_steer);
      w.disc.position.copy(w.disc.userData.hub as THREE.Vector3).add(_off);
      w.disc.quaternion.copy(_steer);
      if ((w.disc.userData.offset as THREE.Vector3).z < 0) w.disc.rotateY(Math.PI);
    }
  }
}
