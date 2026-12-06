import {
  CINEMA, CMBT, CMBT_ARRIVALS, COLLEGE, COLLEGE_RUSH, ESTATE, ESTATE_RUSH, KOYAMBEDU_MARKET, MARKET_RUSH,
  PLACE_LINES, RACE_COURSE, SHOW_ENDS, STADIUM, TIDEL, TIDEL_RUSH,
} from '../missions/data';

/** What the events need from the rest of the game (structural, so this file stays small). */
export interface TownEventDeps {
  guindy: { racing(hour: number): boolean };
  beachLife: { stageOn(hour: number): boolean };
  chepauk: { matchOn(hour: number): boolean };
  jobs: { phase: string; addOrderFrom(stopName: string): void };
  phone: { notify(text: string): void };
}

/** Each hour, the places whose crowds leave then: stop name, how many ride orders, phone alert.
 *  A new crowd is one row here (its hours and stop come from missions/data.ts). */
const HOURLY: { hours: readonly number[]; stop: string; orders: number; line: keyof typeof PLACE_LINES }[] = [
  { hours: SHOW_ENDS, stop: CINEMA, orders: 2, line: 'showOver' },
  { hours: TIDEL_RUSH, stop: TIDEL, orders: 2, line: 'tidelRush' },
  { hours: CMBT_ARRIVALS, stop: CMBT, orders: 2, line: 'cmbtArrivals' },
  { hours: MARKET_RUSH, stop: KOYAMBEDU_MARKET, orders: 2, line: 'marketRush' },
  { hours: ESTATE_RUSH, stop: ESTATE, orders: 2, line: 'estateRush' },
  { hours: COLLEGE_RUSH, stop: COLLEGE, orders: 2, line: 'collegeRush' },
];
/** Race days and match nights end with a bigger crowd at the gate. */
const BIG_CROWD = 3;

/**
 * Town events by the game clock: phone alerts when races / the beach music stage / a match start,
 * ride orders when they end, and when cinema shows, Tidel shifts, CMBT buses, the market, the
 * industrial estate and the college let out. Ride orders only while the ride app is online.
 */
export class TownEvents {
  private raceWasOn = false;
  private stageWasOn = false;
  private matchWasOn = false;
  private lastHour = -1;

  update(istHour: number, d: TownEventDeps) {
    const online = d.jobs.phase !== 'off';
    const orders = (stop: string, n: number) => {
      for (let i = 0; i < n; i++) d.jobs.addOrderFrom(stop);
    };

    const raceOn = d.guindy.racing(istHour);
    if (raceOn && !this.raceWasOn) d.phone.notify(PLACE_LINES.raceDay);
    if (!raceOn && this.raceWasOn && online) {
      orders(RACE_COURSE, BIG_CROWD);
      d.phone.notify(PLACE_LINES.raceOver);
    }
    this.raceWasOn = raceOn;

    const stageOn = d.beachLife.stageOn(istHour);
    if (stageOn && !this.stageWasOn) d.phone.notify(PLACE_LINES.musicNight);
    this.stageWasOn = stageOn;

    const matchOn = d.chepauk.matchOn(istHour);
    if (matchOn && !this.matchWasOn) d.phone.notify(PLACE_LINES.matchNight);
    if (!matchOn && this.matchWasOn && online) {
      orders(STADIUM, BIG_CROWD);
      d.phone.notify(PLACE_LINES.matchOver);
    }
    this.matchWasOn = matchOn;

    const hour = Math.floor(istHour);
    if (hour === this.lastHour) return;
    // Not on the first frame: loading a save at 9:30 is not a 9:00 shift change.
    if (this.lastHour >= 0 && online) {
      for (const e of HOURLY) {
        if (!e.hours.includes(hour)) continue;
        orders(e.stop, e.orders);
        d.phone.notify(PLACE_LINES[e.line]);
      }
    }
    this.lastHour = hour;
  }
}
