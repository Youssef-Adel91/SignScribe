import type { Pt } from './core';

export const FACE_MODEL_FILE = '/models/face_landmarker.task';
const WASM_DIR = '/models/wasm';

export class FaceModelMissingError extends Error {
  constructor() {
    super('Face model not found. Run `npm run models`, then reload.');
  }
}

export interface FaceTracker {
  /** 478 landmarks of the first face, or null */
  detect(video: HTMLVideoElement, tMs: number): Pt[] | null;
  close(): void;
}

/** the dev server answers a missing file with index.html and status 200, so also check it is not an HTML page */
async function exists(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { method: 'HEAD' });
    return r.ok && !(r.headers.get('content-type') ?? '').includes('text/html');
  } catch {
    return false;
  }
}

/** MediaPipe FaceLandmarker (with the iris points). Runs in the browser: the picture is never sent anywhere. */
export async function createFaceTracker(): Promise<FaceTracker> {
  if (!(await exists(FACE_MODEL_FILE))) throw new FaceModelMissingError();
  const { FilesetResolver, FaceLandmarker } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(WASM_DIR);
  const make = (delegate: 'GPU' | 'CPU') =>
    FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: FACE_MODEL_FILE, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: false,
    });
  let lm;
  try {
    lm = await make('GPU');
  } catch {
    lm = await make('CPU');
  }
  const l = lm;
  return {
    detect(video, tMs) {
      const res = l.detectForVideo(video, tMs);
      const pts = res.faceLandmarks[0];
      return pts ? pts.map((p): Pt => ({ x: p.x, y: p.y, z: p.z })) : null;
    },
    close: () => l.close(),
  };
}
