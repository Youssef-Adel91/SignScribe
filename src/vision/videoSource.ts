/**
 * The camera's video element, shared read-only with helpers that need the picture (the frame bridge).
 * VisionProvider sets it once the camera is open and clears it when the camera stops; nobody else opens the camera.
 */
let current: HTMLVideoElement | null = null;

export function setCurrentVideo(v: HTMLVideoElement | null): void {
  current = v;
}

export function getCurrentVideo(): HTMLVideoElement | null {
  return current;
}
