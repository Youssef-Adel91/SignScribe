/** The camera stream is separate from the 4 KiB sentence protocol. No imports needed in Node. */
export const FRAME = { width: 320, height: 240, interval: 500, maxBytes: 96 * 1024 } as const;

export interface FaceOptions {
  identify: boolean;
  expressions: boolean;
  action: 'watch' | 'enroll' | 'forget';
}
function validOptions(raw: unknown): raw is FaceOptions {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const { identify, expressions, action } = raw as Record<string, unknown>;
  return (
    Object.keys(raw).length === 3 &&
    typeof identify === 'boolean' &&
    typeof expressions === 'boolean' &&
    ((action === 'watch' && (identify || expressions)) ||
      action === 'enroll' ||
      action === 'forget')
  );
}
export interface Frame {
  face?: FaceOptions;
  type: 'frame';
  /** Random per stream, unrelated to any user ID. */
  id: string;
  jpegBase64: string;
  w: number;
  h: number;
  t: number;
}

export function parseFrame(text: string): Frame | null {
  if (text.length > FRAME.maxBytes) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { id, type, jpegBase64, w, h, t, face } = raw as Record<string, unknown>;
  if (
    (face !== undefined && !validOptions(face)) ||
    Object.keys(raw).length !== (face ? 7 : 6) ||
    type !== 'frame' ||
    typeof id !== 'string' ||
    !/^[0-9a-f]{32}$/.test(id) ||
    w !== FRAME.width ||
    h !== FRAME.height ||
    typeof t !== 'number' ||
    !Number.isSafeInteger(t) ||
    t < 0 ||
    typeof jpegBase64 !== 'string' ||
    jpegBase64.length % 4 !== 0 ||
    !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(jpegBase64)
  )
    return null;
  return { type, id, jpegBase64, w, h, t, ...(face ? { face } : {}) };
}

export function parseFrameAck(text: string, session: string): number | null {
  try {
    const m = JSON.parse(text);
    if (
      m.type === 'frame' &&
      m.ok === true &&
      m.id === session &&
      Number.isSafeInteger(m.subscribers) &&
      m.subscribers >= 0
    )
      return m.subscribers;
  } catch {
    /* malformed reply */
  }
  return null;
}
