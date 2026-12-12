import { useFrame } from '@react-three/fiber';
import { progress } from '../store/experience';
import { inSpace } from '../animations/space';
import { wipeUniforms } from './wipe';

/**
 * Drives the white → space switch. It happens in a single frame, at P_CUT, while the Starship's
 * hull fills the entire picture: before it, only the white world is drawn; after it, only space.
 * Being a pure function of the progress, it replays identically when scrolling back up.
 */
export function WipeDirector() {
  useFrame(() => {
    wipeUniforms.uSpace.value = inSpace(progress.current) ? 1 : 0;
  });
  return null;
}
