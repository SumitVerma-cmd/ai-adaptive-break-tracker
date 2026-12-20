// Head pose from the MediaPipe 4x4 facial transformation matrix (column-major).
// Convention (MediaPipe canonical face space: x right, y up, z towards the camera):
//   pitch > 0  => head tilted DOWN, yaw => turn left/right, roll => ear-to-shoulder tilt.

export interface Pose {
  pitch: number;
  yaw: number;
  roll: number;
}

const DEG = 180 / Math.PI;

export function matrixToPose(d: ArrayLike<number>): Pose {
  // R = Ry(yaw) * Rx(pitch) * Rz(roll); element (row r, col c) = d[c*4 + r]
  const r12 = d[9];
  const pitch = Math.asin(Math.max(-1, Math.min(1, -r12))) * DEG;
  const yaw = Math.atan2(d[8], d[10]) * DEG;
  const roll = Math.atan2(d[1], d[5]) * DEG;
  return { pitch, yaw, roll };
}

export interface LM {
  x: number;
  y: number;
  z: number;
}

/**
 * A landmark-only proxy for pitch: where the nose tip sits between the eye line and chin.
 * Increases when the head tilts down. Used to sanity-check the sign of the matrix pitch.
 */
export function landmarkPitchProxy(lm: LM[]): number {
  const eyeY = (lm[33].y + lm[263].y) / 2;
  const chinY = lm[152].y;
  const noseY = lm[1].y;
  const span = chinY - eyeY;
  return span > 1e-6 ? (noseY - eyeY) / span : 0;
}

/** Running covariance between matrix-pitch and the landmark proxy to detect a flipped sign. */
export class PitchSignGuard {
  private n = 0;
  private mp = 0;
  private mq = 0;
  private cov = 0;
  sign = 1;

  push(pitch: number, proxy: number) {
    this.n++;
    const k = 1 / Math.min(this.n, 600);
    const dp = pitch - this.mp;
    const dq = proxy - this.mq;
    this.mp += dp * k;
    this.mq += dq * k;
    this.cov += (dp * (proxy - this.mq) - this.cov) * k;
    if (this.n > 240 && Math.abs(this.cov) > 0.002) this.sign = this.cov > 0 ? 1 : -1;
  }
}

export function median(arr: number[]): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
