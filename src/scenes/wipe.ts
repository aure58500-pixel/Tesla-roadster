/**
 * Uniforms of the white-world → space switch (see WIPE in shaders/chunks.ts), shared by every
 * material that belongs to one of the two worlds. Updated once per frame by <WipeDirector/>.
 */
export const wipeUniforms = {
  uSpace: { value: 0 },
};
