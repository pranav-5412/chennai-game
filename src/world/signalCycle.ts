// Pure logic (no three / DOM / Rapier): the traffic-signal cycle. scripts/check.ts imports this under Node,
// which cannot load the Rapier bundler build, so it lives apart from the posts and lamps in trafficLights.ts.

export type Axis = 'ns' | 'ew'; // ns = traffic moving along z (north-south roads), ew = along x
export type Light = 'green' | 'amber' | 'red';
/** Phase lengths in seconds; one full cycle is 2 x (green + amber + allRed) = 37 s. */
export const SIGNAL = { green: 14, amber: 3, allRed: 1.5 };

/**
 * ns green -> ns amber -> all red -> ew green -> ew amber -> all red, repeating.
 * One cycle drives all four Mada Street junctions (a coordinated corridor): simple to read for the
 * player, and traffic released from one junction meets the same phase at the next.
 */
export class SignalCycle {
  t: number; // seconds into the cycle

  constructor(offset = 0) {
    this.t = 0;
    this.update(offset);
  }

  get length() {
    return 2 * (SIGNAL.green + SIGNAL.amber + SIGNAL.allRed);
  }

  update(dt: number) {
    const L = this.length;
    this.t = (((this.t + dt) % L) + L) % L; // also handles negative offsets
  }

  state(axis: Axis): Light {
    const half = this.length / 2;
    // ew runs the same pattern half a cycle later.
    const t = axis === 'ns' ? this.t : (this.t + half) % this.length;
    if (t < SIGNAL.green) return 'green';
    if (t < SIGNAL.green + SIGNAL.amber) return 'amber';
    return 'red';
  }
}
