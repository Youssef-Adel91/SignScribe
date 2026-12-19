import { useEffect, useRef, useState } from 'react';
import { useCtx, useScreenNumber } from '../state/MachineProvider';
import { visionStore } from '../vision/store';
import {
  AR_SCREENS,
  PoseSmoother,
  keepInside,
  pickHand,
  poseAboveBox,
  poseOf,
  tagText,
  type Pose,
} from './anchor';
import styles from './ArLayer.module.css';

/** tag size at scale 1, in panel pixels (a hand at about one metre) */
const TAG_H = 44;
const TAG_MIN_W = 80;
const TAG_PAD = 18;
const FONT = '700 26px system-ui, -apple-system, "Segoe UI", sans-serif';
/** thickness of the tag, so it reads as an object and not a sticker when the hand tilts */
const DEPTH = 14;
/** the tag follows the hand's roll up to this angle (radians, 25 degrees): further tilt makes the word hard to read */
const TILT_MAX = 0.44;

type Three = typeof import('three');

interface Scene {
  three: Three;
  renderer: import('three').WebGLRenderer;
  scene: import('three').Scene;
  camera: import('three').OrthographicCamera;
  group: import('three').Group;
  tag: import('three').Mesh;
  pointer: import('three').Mesh;
  texture: import('three').CanvasTexture;
  label: HTMLCanvasElement;
  text: string | null;
  textW: number;
}

/** Draw the word on the label canvas; returns its width in tag pixels (at scale 1). */
function drawLabel(label: HTMLCanvasElement, text: string): number {
  const ctx = label.getContext('2d');
  if (!ctx) return TAG_MIN_W;
  ctx.font = FONT;
  const w = Math.max(TAG_MIN_W, Math.ceil(ctx.measureText(text).width) + 2 * TAG_PAD);
  // drawn at 2x for a sharp texture
  label.width = w * 2;
  label.height = TAG_H * 2;
  const c = label.getContext('2d');
  if (!c) return w;
  c.scale(2, 2);
  c.fillStyle = '#0f172a';
  c.fillRect(0, 0, w, TAG_H);
  c.strokeStyle = '#5eead4';
  c.lineWidth = 3;
  c.strokeRect(2, 2, w - 4, TAG_H - 4);
  c.font = FONT;
  c.fillStyle = '#ffffff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, w / 2, TAG_H / 2 + 1);
  return w;
}

function build(three: Three, canvas: HTMLCanvasElement): Scene {
  const renderer = new three.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 0);
  const scene = new three.Scene();
  // pixel units: x to the right, y up (panel y is negated), the object is lit so its sides show depth
  const camera = new three.OrthographicCamera(0, 1, 0, -1, -1000, 1000);
  camera.position.z = 500;
  scene.add(new three.AmbientLight(0xffffff, 1.6));
  const sun = new three.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-0.4, 0.6, 1);
  scene.add(sun);

  const label = document.createElement('canvas');
  const texture = new three.CanvasTexture(label);
  texture.colorSpace = three.SRGBColorSpace;
  const side = new three.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.5 });
  const face = new three.MeshBasicMaterial({ map: texture });
  // box faces: +x, -x, +y, -y, +z (front, the word), -z
  const tag = new three.Mesh(new three.BoxGeometry(1, 1, 1), [side, side, side, side, face, side]);
  // a small cone under the tag that points at the hand
  const pointer = new three.Mesh(
    new three.ConeGeometry(10, 22, 24),
    new three.MeshStandardMaterial({ color: 0x5eead4, roughness: 0.4 }),
  );
  pointer.rotation.z = Math.PI; // tip down
  const group = new three.Group();
  group.add(tag, pointer);
  group.visible = false;
  scene.add(group);
  return {
    three,
    renderer,
    scene,
    camera,
    group,
    tag,
    pointer,
    texture,
    label,
    text: null,
    textW: TAG_MIN_W,
  };
}

function place(s: Scene, pose: Pose) {
  const w = s.textW;
  s.tag.scale.set(w, TAG_H, DEPTH);
  s.pointer.position.set(0, -TAG_H / 2 - 12, 0);
  s.group.position.set(pose.x, -pose.y, 0);
  s.group.scale.setScalar(pose.scale);
  // tilts with the hand, but never past TILT_MAX so the word stays readable; a little turn about the vertical axis
  // with it, so the thickness of the tag is visible
  const tilt = Math.max(-TILT_MAX, Math.min(TILT_MAX, pose.roll));
  s.group.rotation.set(0, -tilt * 0.6, -tilt);
}

/**
 * AR word tag (docs/AR.md): a 3D tag with the word being built, floating above the signing hand (screens 06, 07, 09)
 * or above the held picture card (screen 10), following it as it moves and growing as it comes nearer.
 * Off unless the person turned it on in screen 14. three.js is loaded only when the tag is on.
 */
export function ArLayer() {
  const { ar, word, candidate, suggestion, cardCandidate } = useCtx();
  const screen = useScreenNumber();
  const on = ar && AR_SCREENS.has(screen);
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const text = tagText({
    screen,
    word,
    candidate: candidate?.letter ?? null,
    suggestion: suggestion?.match ?? null,
    card: cardCandidate?.word ?? null,
  });
  const textRef = useRef(text);
  textRef.current = text;
  const screenRef = useRef(screen);
  screenRef.current = screen;

  useEffect(() => {
    if (!on) return;
    const canvas = ref.current;
    if (!canvas) return;
    let s: Scene | null = null;
    let stop = false;
    let unsubscribe = () => {};
    const smoother = new PoseSmoother();
    let handIndex: number | null = null;

    const draw = () => {
      if (!s) return;
      const cw = canvas.clientWidth;
      const ch = canvas.clientHeight;
      if (cw === 0 || ch === 0) return;
      const size = s.renderer.getSize(new s.three.Vector2());
      if (size.x !== cw || size.y !== ch) {
        s.renderer.setSize(cw, ch, false);
        s.camera.right = cw;
        s.camera.bottom = -ch;
        s.camera.updateProjectionMatrix();
      }
      const { frame, video, status, ui, cards } = visionStore.state;
      const t = textRef.current;
      if (t !== s.text) {
        s.text = t;
        if (t) {
          s.textW = drawLabel(s.label, t);
          s.texture.needsUpdate = true;
        }
      }
      let pose: Pose | null = null;
      if (frame && status === 'running' && t) {
        const v = { w: video.w || frame.width, h: video.h || frame.height };
        const panel = { w: cw, h: ch };
        const box = screenRef.current === 10 ? cards.ui.box : null;
        if (box) {
          pose = poseAboveBox(box, v, panel);
        } else {
          const zone = (ui?.handViews ?? [])
            .filter((h) => h.inZone && h.wrist)
            .map((h) => h.wrist!);
          handIndex = pickHand(frame.hands, v, handIndex, zone);
          if (handIndex !== null) pose = poseOf(frame.hands[handIndex], v, panel);
        }
        if (pose) {
          pose = smoother.step(pose, frame.t);
          const half = { w: (s.textW * pose.scale) / 2, h: ((TAG_H + 34) * pose.scale) / 2 };
          pose = keepInside(pose, panel, half);
        }
      }
      if (pose) place(s, pose);
      else smoother.reset();
      s.group.visible = pose !== null;
      canvas.dataset.arVisible = String(pose !== null);
      s.renderer.render(s.scene, s.camera);
    };

    import('three')
      .then((three) => {
        if (stop) return;
        try {
          s = build(three, canvas);
        } catch {
          setFailed(true); // no WebGL (old browser, blocked GPU): the app goes on without the tag
          return;
        }
        draw();
        unsubscribe = visionStore.subscribe(draw);
      })
      .catch(() => setFailed(true));

    return () => {
      stop = true;
      unsubscribe();
      if (s) {
        s.texture.dispose();
        s.tag.geometry.dispose();
        s.pointer.geometry.dispose();
        s.renderer.dispose();
      }
    };
  }, [on]);

  if (!on) return null;
  if (failed)
    return (
      <p className={styles.note} data-testid="ar-unavailable">
        AR tag is not available in this browser
      </p>
    );
  return (
    <canvas
      ref={ref}
      className={styles.layer}
      aria-hidden="true"
      data-testid="ar-layer"
      data-ar-visible="false"
    />
  );
}
