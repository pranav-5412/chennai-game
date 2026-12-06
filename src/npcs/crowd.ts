import type RAPIER from '@dimforge/rapier3d';
import * as THREE from 'three';
import type { CharacterAsset, NpcModelId } from '../characters/catalog';
import { RIVER, ROAD_HALF, SETBACK, SIDEWALK_HEIGHT, block, blocks } from '../world/layout';
import { BUMPED, DRIVE_BUMPED } from './dialogue';
import { Npc, type NpcOptions, type PoseClip } from './npc';

/** NPCs farther than this from the player are frozen (no animation, no movement). */
const ACTIVE_RADIUS = 40;
/** ...and beyond this they aren't drawn at all. */
const DRAW_RADIUS = 70;
/** At most this many people drawn at once (nearest first): each costs a draw call + a shadow. */
const MAX_DRAWN = 20;
/** Ambient pedestrians: a pool that keeps the streets round the player busy wherever they go. */
const AMBIENT = 32;
const AMBIENT_PER_BLOCK = 3; // at most this many ambient walkers on one block's pavement
const MIN_GAP = 6; // m: a rerouted walker never starts closer than this to anyone else
const AMBIENT_RECYCLE = 85; // m: a walker this far away gets moved...
const AMBIENT_RING: [number, number] = [18, 60]; // ...onto a pavement this far from the player
const AMBIENT_HIDDEN_WITHIN = 45; // closer than this, only where the camera isn't looking (no popping in)
const AMBIENT_NAMES = ['Ramesh', 'Kala', 'Suresh', 'Bhuvana', 'Prakash', 'Jaya', 'Mohan', 'Deepa', 'Sathya', 'Anitha', 'Karthik', 'Malar', 'Ganesh', 'Revathi', 'Vinoth', 'Uma', 'Saravanan', 'Lalitha', 'Raja', 'Geetha'];
/** People who stay put (stall keepers, sitters) get their own quota so walkers don't crowd them out. */
const MAX_POSED_DRAWN = 18;
const POSED_DRAW_RADIUS = 60;
/** ...and only the nearest few cast a shadow. */
const MAX_SHADOWS = 8;
/** How close (m) the player must be to talk (E). */
const TALK_RADIUS = 2.2;
/** Bumping: centre distance (m) and minimum speed (m/s), on foot and in the auto. */
const BUMP = { foot: { dist: 0.9, speed: 3 }, auto: { dist: 1.9, speed: 1.5 } };

// Two lanes on each 2.5 m sidewalk, measured out from the building line:
// one nearer the road (A), one nearer the shops (B, clear of verandahs and the gopuram steps).
const LANE_A = SETBACK - (ROAD_HALF + 0.7);
const LANE_B = 1.1;
const y = SIDEWALK_HEIGHT;
const v = (x: number, z: number) => new THREE.Vector3(x, y, z);

/** Loop round the sidewalks of block (i, j) (grid indices from layout.blocks()). */
function blockLoop(i: number, j: number, lane: number, reverse = false) {
  const b = block(i, j);
  const loop = [v(b.x0 - lane, b.z0 - lane), v(b.x1 + lane, b.z0 - lane), v(b.x1 + lane, b.z1 + lane), v(b.x0 - lane, b.z1 + lane)];
  return reverse ? loop.reverse() : loop;
}

/**
 * A pedestrian: walks round block (i, j) at a lane offset, or round its own `loop` of [x, z]
 * points (beaches, temple courts). `hours`: when they're out ([from, to] in IST hours, may wrap
 * past midnight); by default the streets empty out late at night.
 */
type Spawn = Omit<NpcOptions, 'path' | 'position'> & {
  model: NpcModelId; block?: [number, number]; lane?: number; reverse?: boolean; start: number;
  loop?: [number, number][]; y?: number; hours?: [number, number][];
};
const DAYTIME: [number, number][] = [[5.5, 23.5]];
/** Plain loop: some() with a closure allocated per person per frame (it runs ~350 times a frame). */
const inHours = (h: number, ranges: [number, number][]) => {
  for (let i = 0; i < ranges.length; i++) {
    const a = ranges[i][0];
    const b = ranges[i][1];
    if (a <= b ? h >= a && h < b : h >= a || h < b) return true;
  }
  return false;
};

// Blocks: temple = [2, 2], tank = [1, 2]; [3, 2] is across East Mada Street, etc.
/**
 * Who you meet where: office wear round Tidel Park / Anna Salai / TTK Road, young casuals on the
 * beaches and food streets, tracksuits at dawn, workers at the markets, delivery riders at night.
 * 'mixed' (the default) is everyone else, with a few of the Mixamo faces mixed in.
 */
type Look = 'mixed' | 'office' | 'young' | 'sport' | 'worker' | 'delivery';
const LOOKS: Record<Look, NpcModelId[]> = {
  mixed: ['sfTee', 'sfOffice', 'sfPattern', 'sfWoman', 'sfWoman2', 'sfCasual', 'sfSuit', 'sfStriped', 'sfStriped', 'sfHoodie', 'sfPattern'],
  office: ['sfOffice', 'sfCasual', 'sfSuit', 'sfStriped'],
  young: ['sfTee', 'sfPattern', 'sfWoman', 'sfWoman2', 'sfHoodie', 'sfPattern'],
  sport: ['mx09', 'mx10', 'sfTee', 'sfWoman2'],
  worker: ['sfStriped', 'sfCasual', 'sfWoman'],
  delivery: ['sfTee'],
};

/**
 * The crowd: devotees circling the temple (pradakshinam), walkers round the tank and the
 * shopping blocks. `start` = how far along the loop (0..1) they begin.
 */
const SPAWNS: Spawn[] = [
  { name: 'Murugan anna', model: 'sfStriped', block: [2, 2], lane: LANE_B, start: 0.05, height: 1.66 },
  { name: 'Lakshmi akka', model: 'sfOffice', block: [2, 2], lane: LANE_A, start: 0.3, height: 1.6 },
  { name: 'Meena madam', model: 'sfWoman2', block: [2, 2], lane: LANE_B, start: 0.55, height: 1.62 },
  { name: 'Raman', model: 'sfStriped', block: [2, 2], lane: LANE_A, start: 0.8, height: 1.64, tint: 0xe0d8c0 },
  { name: 'Kavitha', model: 'sfWoman', block: [1, 2], lane: LANE_B, reverse: true, start: 0.1, height: 1.58 },
  { name: 'Arun', model: 'sfPattern', block: [1, 2], lane: LANE_A, start: 0.6, pace: 'run', height: 1.7 },
  { name: 'Selvam', model: 'sfCasual', block: [3, 2], lane: LANE_A, start: 0.75, height: 1.72 },
  { name: 'Divya', model: 'sfOffice', block: [3, 2], lane: LANE_B, reverse: true, start: 0.2, height: 1.6, tint: 0xd0e8ff },
  { name: 'Ravi', model: 'sfPattern', block: [2, 1], lane: LANE_A, start: 0.4, height: 1.75, tint: 0xd8c8b0 },
  { name: 'Kumar', model: 'sfCasual', block: [2, 3], lane: LANE_B, reverse: true, start: 0.6, height: 1.68, tint: 0xb8c8e0 },
  { name: 'Priya', model: 'sfWoman', block: [3, 3], lane: LANE_A, start: 0.55, height: 1.6, tint: 0xffd0d0 },
  { name: 'Babu', model: 'sfCasual', block: [3, 1], lane: LANE_B, reverse: true, start: 0.85, height: 1.7, tint: 0xf0d0a0 },
  // Santhome: pilgrims round the basilica block, shoppers either side of it.
  { name: 'Mary aunty', model: 'sfOffice', block: [4, 2], lane: LANE_B, start: 0.15, height: 1.58, tint: 0xf5f5f5 },
  { name: 'Joseph', model: 'sfPattern', block: [4, 2], lane: LANE_A, reverse: true, start: 0.6, height: 1.72 },
  { name: 'Fathima', model: 'sfWoman', block: [4, 1], lane: LANE_A, start: 0.4, height: 1.6, tint: 0xd1c4e9 },
  { name: 'Dhanush', model: 'sfCasual', block: [4, 3], lane: LANE_B, start: 0.7, height: 1.68 },
  // Mandaveli
  { name: 'Sundari paati', model: 'sfOffice', block: [1, 5], lane: LANE_B, start: 0.3, height: 1.55, tint: 0xffe0b2 },
  { name: 'Ganesan', model: 'sfStriped', block: [3, 5], lane: LANE_A, reverse: true, start: 0.5, height: 1.66 },
  { name: 'Keerthana', model: 'sfWoman', block: [2, 4], lane: LANE_A, start: 0.8, height: 1.6, tint: 0xb2dfdb },
  // Alwarpet / Teynampet
  { name: 'Srinivasan sir', model: 'sfPattern', block: [-1, 1], lane: LANE_A, start: 0.2, height: 1.7, tint: 0xeeeeee },
  { name: 'Nithya', model: 'sfWoman2', block: [-2, 2], lane: LANE_B, reverse: true, start: 0.5, height: 1.6 },
  { name: 'Imran', model: 'sfCasual', block: [0, 1], lane: LANE_A, start: 0.7, height: 1.72 },
  // R.A. Puram / Adyar: evening walkers
  { name: 'Padma maami', model: 'sfOffice', block: [1, 6], lane: LANE_B, start: 0.35, height: 1.56, tint: 0xf8bbd0 },
  { name: 'Venkat', model: 'sfPattern', block: [2, 7], lane: LANE_A, start: 0.6, pace: 'run', height: 1.74 },
  { name: 'Shalini', model: 'sfWoman', block: [3, 8], lane: LANE_A, reverse: true, start: 0.15, height: 1.6 },

  // ---- Crowds that come out at the right time of day ----
  // Kapaleeshwarar temple: morning and evening pooja.
  ...crowdOf(['Kamala paati', 'Seshadri', 'Gowri', 'Balu', 'Revathi', 'Ganapathy'], { block: [2, 2], lane: LANE_B, hours: [[6, 9.5], [17, 20.5]] }),
  // Vegetable market by the tank: early morning shoppers.
  ...crowdOf(['Saroja', 'Muthu', 'Valli', 'Anand'], { block: [1, 3], lane: LANE_A, look: 'worker', hours: [[6, 11]] }),
  // Santhome beach: evening walkers on the sand (Marina-style crowd).
  ...crowdOf(['Ravi & family', 'Priya', 'Karthik', 'Nisha', 'Selvi akka'], { loop: [[146, -40], [178, -40], [178, 40], [146, 40]], y: 0.1, hours: [[16.5, 21]] }),
  // Elliot's Beach, Besant Nagar: the big evening crowd.
  ...crowdOf(['Arjun', 'Meera', 'Sanjay', 'Divya', 'Rohit', 'Lavanya', 'Hari', 'Ananya', 'Vikram', 'Sneha'], { loop: [[141, 395], [178, 395], [178, 585], [141, 585]], y: 0.1, look: 'young', hours: [[16.5, 21.5]] }),
  // Morning joggers on Elliot's Beach.
  ...crowdOf(['Jogger Ramesh', 'Jogger Kavya'], { loop: [[142, 380], [150, 380], [150, 595], [142, 595]], y: 0.11, look: 'sport', hours: [[5.5, 8]], pace: 'run' }),
  // Besant Nagar food street: late evening.
  ...crowdOf(['Delivery Sathish', 'Delivery Karan'], { block: [4, 9], lane: LANE_A, look: 'delivery', hours: [[11, 15], [18, 23.5]] }),
  ...crowdOf(['Delivery Manoj'], { block: [-2, 6], lane: LANE_B, look: 'delivery', hours: [[11, 15], [18, 23.5]] }),
  ...crowdOf(['Nikhil', 'Aishwarya', 'Farhan', 'Pooja'], { block: [4, 9], lane: LANE_B, look: 'young', hours: [[18, 23]] }),
  // Tidel Park: office-goers at shift change.
  ...crowdOf(['Techie Arun', 'Techie Swathi', 'Techie Manoj', 'Techie Deepa', 'Techie Kiran'], { block: [2, 9], lane: LANE_A, look: 'office', hours: [[8.5, 10], [17.5, 19.5]] }),
  // Vivekananda College: students before and after class.
  ...crowdOf(['Student Gokul', 'Student Janani', 'Student Ashwin', 'Student Fathima'], { block: [2, 0], lane: LANE_B, look: 'young', hours: [[8.5, 9.5], [15.5, 16.5]] }),
  // Kamadhenu Cinemas: crowds round the show times.
  ...crowdOf(['Rajini fan Senthil', 'Vijay fan Prakash', 'Moviegoer Latha'], { block: [3, 4], lane: LANE_A, look: 'young', hours: [[11.5, 12.5], [14.5, 15.5], [17.5, 18.5], [20.5, 21.5]] }),
  // Ashtalakshmi temple: evening devotees on the sand.
  ...crowdOf(['Bhavani', 'Krishnan'], { loop: [[154, 428], [184, 428], [184, 460], [154, 460]], y: 0.1, hours: [[17, 20.5]] }),
  // Nageswara Rao Park: morning and evening walkers on the path loop.
  ...crowdOf(['Walker Rangan', 'Walker Uma', 'Walker Sekar', 'Walker Jaya', 'Walker Mani'], { loop: [[-59, -119], [-36, -119], [-36, -81], [-59, -81]], y: 0.05, look: 'sport', hours: [[5.5, 9], [17, 20]] }),
  // San Thome Basilica: mass-goers.
  ...crowdOf(['Agnes', 'Thomas', 'Rosy'], { block: [4, 2], lane: LANE_A, hours: [[6, 9], [17, 19.5]] }),
  // Santhome fish market: before sunrise to mid-morning.
  ...crowdOf(['Fisherman Kuppan', 'Meen vikkira Amma', 'Hotel buyer Raju', 'Selvi'], { loop: [[146, 58], [160, 58], [160, 78], [146, 78]], y: 0.11, look: 'worker', hours: [[5, 9.5]] }),
  // Santhome beach fair: evening families.
  ...crowdOf(['Family Suresh', 'Kutty Anu', 'Family Banu', 'Kutty Vishal', 'Balloon buyer Ravi', 'Couple Arun', 'Couple Divya'], { loop: [[148, 104], [182, 104], [182, 134], [148, 134]], y: 0.1, look: 'young', hours: [[17, 22]] }),
  // Late-night tea at the auto stand.
  ...crowdOf(['Auto driver Pandi', 'Night watchman', 'Auto driver Babu'], { block: [1, 3], lane: LANE_B, hours: [[21, 1.5]] }),
  // Anna Salai / Teynampet shoppers and office crowd.
  ...crowdOf(['Shopper Latha', 'Clerk Mohan', 'Shopper Ayesha', 'Sales Ravi'], { block: [-2, 2], lane: LANE_A, look: 'office', hours: [[9.5, 21.5]] }),
  ...crowdOf(['Shopper Geetha', 'Peon Kannan', 'Shopper Rekha'], { block: [-2, 4], lane: LANE_B, look: 'office', hours: [[9.5, 21.5]] }),
  // TTK Road / Alwarpet.
  ...crowdOf(['Sabha rasika Mami', 'Cafe-goer Tara', 'Musician Hari'], { block: [-1, 2], lane: LANE_A, look: 'office', hours: [[8, 22]] }),
  // Mandaveli streets.
  ...crowdOf(['Milkman Velu', 'School kid Abi', 'Ammini', 'Tailor Bashir'], { block: [1, 4], lane: LANE_B, hours: [[6.5, 21]] }),
  ...crowdOf(['Kolam paati', 'Vendor Murugesan', 'Nurse Joyce'], { block: [3, 5], lane: LANE_A, hours: [[6.5, 21]] }),
  // R.A. Puram: evening walkers.
  ...crowdOf(['Retired Iyer', 'Lakshmi mami', 'Dog walker Neha'], { block: [2, 6], lane: LANE_B, hours: [[6, 8], [17, 20]] }),
  // Adyar Main Road shoppers.
  ...crowdOf(['Shopper Kala', 'Student Rahul', 'Bank clerk Mary', 'Shopper Vinod'], { block: [1, 9], lane: LANE_A, look: 'young', hours: [[9, 22]] }),
  // Taramani office streets.
  ...crowdOf(['Techie Sharmila', 'Techie Naveen', 'Delivery boy Imran'], { block: [3, 9], lane: LANE_B, look: 'office', hours: [[8, 20.5]] }),
  // Velachery gated community residents.
  ...crowdOf(['Resident Anand', 'Resident Kavitha', 'Watchman Gurkha', 'Resident Sid'], { block: [-2, 10], lane: LANE_A, hours: [[6, 9], [16.5, 21.5]] }),
  // Koyambedu: passengers on the CMBT platforms, market porters and buyers before dawn.
  ...crowdOf(['Traveller Muthu', 'Traveller Kala', 'Student Arun', 'Conductor Pandian', 'Traveller Banu'], { loop: [[-337, -350.4], [-291, -350.4], [-291, -349.2], [-337, -349.2]], y: 0.25, hours: [[5, 23.5]] }),
  ...crowdOf(['Traveller Ravi', 'Traveller Sumathi', 'Porter Velu'], { loop: [[-337, -378.4], [-291, -378.4], [-291, -377.2], [-337, -377.2]], y: 0.25, hours: [[5, 23.5]] }),
  ...crowdOf(['Porter Murugesan', 'Trader Abdul', 'Buyer Selvi', 'Porter Raju', 'Trader Gopi'], { loop: [[-505, -336.2], [-457, -336.2], [-457, -334.8], [-505, -334.8]], look: 'worker', hours: [[3, 11]] }),
  ...crowdOf(['Flower seller Jothi', 'Buyer Kannan', 'Porter Siva'], { loop: [[-422, -358.2], [-375, -358.2], [-375, -356.8], [-422, -356.8]], look: 'worker', hours: [[3, 11]] }),
  // Guindy: race-goers along the rail in front of the stand, factory workers, park walkers.
  ...crowdOf(['Punter Raghu', 'Punter Iqbal', 'Owner Mrs. Rao', 'Punter Senthil', 'Trainer Joseph', 'Punter Gopal'], { loop: [[-413.6, 522], [-412.4, 522], [-412.4, 558], [-413.6, 558]], hours: [[13.5, 18.5]] }),
  ...crowdOf(['Fitter Mani', 'Welder Kumar', 'Supervisor Rekha', 'Loader Pandi'], { loop: [[-483, 492], [-479.5, 492], [-479.5, 580], [-483, 580]], look: 'worker', hours: [[7.5, 18]] }),
  ...crowdOf(['Birdwatcher Usha', 'Walker Natarajan', 'Student Divya'], { loop: [[-283, 505], [-345, 505], [-345, 575], [-283, 575]], look: 'sport', hours: [[6, 9], [15.5, 18]] }),
  // Beach events: the music night audience, a beach cricket game, kite flyers.
  ...crowdOf(['Fan Deepak', 'Fan Swetha', 'Fan Karthi', 'Fan Monisha', 'Fan Ajay', 'Fan Ritu', 'Fan Gautham', 'Fan Leela'], { loop: [[152, 592], [162, 592], [162, 608], [152, 608]], y: 0.1, look: 'young', hours: [[18, 22]] }),
  ...crowdOf(['Batsman Dinesh', 'Bowler Vicky', 'Fielder Sam', 'Fielder Bala', 'Keeper Ashok'], { loop: [[155, 196], [166, 196], [166, 224], [155, 224]], y: 0.1, look: 'sport', hours: [[15, 18]], pace: 'run' }),
  ...crowdOf(['Kite flyer Raja', 'Kite flyer Pavithra', 'Kite flyer Sundar'], { loop: [[150, -130], [172, -130], [172, -100], [150, -100]], y: 0.1, look: 'young', hours: [[15, 18.5]] }),
  // Marina Beach: the big evening crowd, and dawn walkers.
  ...crowdOf(['Marina Anitha', 'Marina Gopal', 'Marina Rekha', 'Marina Imran', 'Marina Kids 1', 'Marina Kids 2', 'Marina Selvam', 'Marina Jothi', 'Marina Prabhu', 'Marina Nandini', 'Marina Babu', 'Marina Zara'], { loop: [[141, -395], [185, -395], [185, -170], [141, -170]], y: 0.1, look: 'young', hours: [[16.5, 21.5]] }),
  ...crowdOf(['Dawn walker Mohan', 'Dawn walker Saroja', 'Dawn jogger Kevin'], { loop: [[139, -390], [146, -390], [146, -100], [139, -100]], y: 0.12, look: 'sport', hours: [[5.5, 8]], pace: 'walk' }),
  // Chepauk: match crowds at the gates before and after the game.
  ...crowdOf(['Fan Muthu', 'Fan Revathi', 'Fan Sam', 'Fan Kishore', 'Fan Divya', 'Fan Arvind', 'Ticket tout'], { block: [4, -2], lane: LANE_A, look: 'young', hours: [[17.5, 19.5], [22.5, 23.8]] }),
  // Triplicane: busy old streets, mansions, students.
  ...crowdOf(['Mansion Ravi', 'Student Prem', 'Paati Kamakshi', 'Book seller Ali'], { block: [1, -1], lane: LANE_B, hours: [[6, 23]] }),
  ...crowdOf(['Temple-goer Vasu', 'Flower Amma', 'Student Nila'], { block: [2, -2], lane: LANE_A, hours: [[6, 22]] }),
  ...crowdOf(['Presidency student Akash', 'Presidency student Mythili', 'Prof. Raghavan'], { block: [4, -1], lane: LANE_B, look: 'young', hours: [[8.5, 17.5]] }),
  // Luz Church Road shoppers.
  ...crowdOf(['Shopper Indira', 'Flower seller Ponni'], { block: [1, 1], lane: LANE_B, hours: [[7, 21]] }),
];

/** A group of people sharing a route and hours, spread out along it, with varied looks. */
function crowdOf(names: string[], o: Pick<Spawn, 'block' | 'lane' | 'loop' | 'y' | 'hours' | 'pace'> & { look?: Look }): Spawn[] {
  const models = LOOKS[o.look ?? 'mixed'];
  return names.map((name, i) => {
    // Everyone gets their own route, so a group spreads out instead of walking in single file.
    let h = 7;
    for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 2147483647;
    const rnd = () => (h = (h * 16807) % 2147483647) / 2147483647;
    let loop = o.loop;
    if (loop) {
      // Open ground (beach, court): a wandering loop of 5-7 points inside the area.
      const xs = loop.map((p) => p[0]);
      const zs = loop.map((p) => p[1]);
      const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
      const cx = x0 + (x1 - x0) * (0.3 + rnd() * 0.4);
      const cz = z0 + (z1 - z0) * (0.3 + rnd() * 0.4);
      const n = 5 + Math.floor(rnd() * 3);
      loop = Array.from({ length: n }, (_, k) => {
        const a = (k / n) * Math.PI * 2 + rnd() * 0.6;
        const r = 0.35 + rnd() * 0.65;
        return [THREE.MathUtils.clamp(cx + Math.cos(a) * r * (x1 - x0) / 2, x0, x1), THREE.MathUtils.clamp(cz + Math.sin(a) * r * (z1 - z0) / 2, z0, z1)] as [number, number];
      });
    }
    // Pavements: each at their own distance from the kerb.
    const lane = o.block ? THREE.MathUtils.clamp((o.lane ?? LANE_A) + (rnd() - 0.5) * 0.9, 0.6, 2.1) : o.lane;
    return {
      ...o,
      loop,
      lane,
      name,
      model: models[(name.length * 3 + i) % models.length],
      start: (i + 0.2 + rnd() * 0.6) / names.length, // evenly round the loop: no clumps
      reverse: rnd() < 0.5,
      height: 1.6 + rnd() * 0.18, // npc.ts nudges it for women / men
    };
  });
}

/** Point a fraction `t` of the way round a closed loop. */
function along(loop: THREE.Vector3[], t: number) {
  const lens = loop.map((p, i) => p.distanceTo(loop[(i + 1) % loop.length]));
  let d = t * lens.reduce((a, b) => a + b, 0);
  for (let i = 0; i < loop.length; i++) {
    if (d <= lens[i]) return loop[i].clone().lerp(loop[(i + 1) % loop.length], d / lens[i]);
    d -= lens[i];
  }
  return loop[0].clone();
}

export class Crowd {
  readonly npcs: Npc[];
  /** NPCs updated last frame (shown in the F3 panel). */
  activeCount = 0;
  /** Damage NPCs fighting back dealt to the player this frame. */
  damageToPlayer = 0;
  /** Closest NPC the player can talk to right now, or null. */
  nearest: Npc | null = null;
  /** Called when an NPC says something on its own (e.g. after being bumped). */
  onSay: (name: string, line: string) => void = () => {};

  constructor(scene: THREE.Scene, world: RAPIER.World, assets: Map<NpcModelId, CharacterAsset>) {
    this.npcs = SPAWNS.map((s) => {
      const yy = s.y ?? y;
      const custom = s.loop?.map(([x, z]) => new THREE.Vector3(x, yy, z));
      const path = custom ? (s.reverse ? custom.reverse() : custom) : blockLoop(s.block![0], s.block![1], s.lane ?? LANE_A, s.reverse);
      return new Npc(scene, world, assets.get(s.model)!, { ...s, path, position: along(path, s.start) });
    });
    this.hours = SPAWNS.map((s) => s.hours ?? DAYTIME);
    this.present = SPAWNS.map(() => true);
    this.dist = new Float32Array(SPAWNS.length).fill(Infinity);
    this.order = SPAWNS.map((_, i) => i);
    this.scene = scene;
    this.world = world;
    this.assets = assets;
  }

  private dist: Float32Array;
  private readonly order: number[];
  private readonly scene: THREE.Scene;
  private readonly world: RAPIER.World;
  private readonly assets: Map<NpcModelId, CharacterAsset>;

  /**
   * People who stay in one place: shopkeepers at their stalls, people sitting on benches.
   * Added once the places that need them exist; they follow the same hours / drawing rules.
   */
  addPosed(people: { name: string; x: number; y: number; z: number; yaw: number; clip: PoseClip; hours: [number, number][]; eat?: THREE.Vector3; model?: NpcModelId }[]) {
    const models: NpcModelId[] = ['sfTee', 'sfOffice', 'sfPattern', 'sfWoman', 'sfWoman2', 'sfCasual', 'sfSuit', 'sfStriped', 'sfStriped', 'sfHoodie', 'sfPattern'];
    const tints = [undefined, 0xffe0b2, 0xd0e8ff, 0xc8e6c9, 0xf8bbd0, 0xd7ccc8, 0xfff59d];
    people.forEach((p, i) => {
      const position = new THREE.Vector3(p.x, p.y, p.z);
      const npc = new Npc(this.scene, this.world, this.assets.get(p.model ?? models[(i * 7 + p.name.length) % models.length])!, {
        name: p.name, position, path: [position.clone()], pose: { clip: p.clip, yaw: p.yaw, eat: p.eat },
        height: 1.55 + ((i * 13) % 20) / 100, tint: tints[(i * 5 + p.name.length) % tints.length],
      });
      this.npcs.push(npc);
      this.hours.push(p.hours);
      this.present.push(true);
      this.order.push(this.order.length);
    });
    const d = new Float32Array(this.npcs.length).fill(Infinity);
    d.set(this.dist);
    this.dist = d;
  }

  private readonly hours: [number, number][][];
  private readonly present: boolean[];
  private readonly ambient: number[] = [];
  private readonly ambientBlock = new Map<number, unknown>();
  private ambientCheck = 0;
  /** Street blocks ambient walkers may use (not the beach, not the river blocks). */
  private readonly streetBlocks = blocks().filter((b) => (b.kind === 'shops' || b.kind === 'houses' || b.kind === 'temple' || b.kind === 'tank' || b.kind === 'church') && b.road.w && b.road.e && b.road.n && b.road.s && !(b.z0 < RIVER.z1 && b.z1 > RIVER.z0));

  /** People walking their own loop of [x, z] points at height y (waiters between tables, guests round a fountain). */
  addWalkers(people: { name: string; loop: [number, number][]; y: number; hours: [number, number][] }[]) {
    const models: NpcModelId[] = ['sfOffice', 'sfCasual', 'sfSuit', 'sfStriped', 'sfWoman', 'sfHoodie', 'sfPattern', 'sfPattern'];
    people.forEach((p, k) => {
      const path = p.loop.map(([x, z]) => new THREE.Vector3(x, p.y, z));
      const npc = new Npc(this.scene, this.world, this.assets.get(models[(k * 3 + p.name.length) % models.length])!, {
        name: p.name, path, position: along(path, (k * 0.29) % 1), height: 1.6 + ((k * 11) % 20) / 100,
      });
      this.npcs.push(npc);
      this.hours.push(p.hours);
      this.present.push(true);
      this.order.push(this.order.length);
    });
    const d = new Float32Array(this.npcs.length).fill(Infinity);
    d.set(this.dist);
    this.dist = d;
  }

  /** The ambient pool: everyday people, out from early morning till late (fewer at night). */
  addAmbient() {
    const models: NpcModelId[] = ['sfTee', 'sfOffice', 'sfPattern', 'sfWoman', 'sfWoman2', 'sfCasual', 'sfSuit', 'sfStriped', 'mx09', 'sfStriped', 'sfHoodie', 'sfPattern'];
    for (let k = 0; k < AMBIENT; k++) {
      const b = this.streetBlocks[(k * 7) % this.streetBlocks.length];
      const path = blockLoop(b.i, b.j, 0.7 + ((k * 37) % 14) / 10, k % 2 === 1);
      const asset = this.assets.get(models[(k * 5) % models.length])!;
      // AMBIENT_NAMES alternate men / women: a name that fits the body.
      const names = AMBIENT_NAMES.filter((_, i) => i % 2 === (asset.female ? 1 : 0));
      const name = `${names[k % names.length]}${k >= names.length ? ' ' + String.fromCharCode(65 + (k % 26)) + '.' : ''}`;
      const npc = new Npc(this.scene, this.world, asset, {
        name, path, position: along(path, (k * 0.37) % 1), height: 1.58 + ((k * 13) % 25) / 100, pace: k % 11 === 5 ? 'run' : 'walk',
      });
      this.npcs.push(npc);
      // Most are out 6:00-22:30; some stay till midnight; a few night owls.
      this.hours.push(k % 10 < 7 ? [[6, 22.5]] : k % 10 < 9 ? [[6.5, 24]] : [[17, 2.5]]);
      this.present.push(true);
      this.order.push(this.order.length);
      this.ambient.push(this.npcs.length - 1);
    }
    const d = new Float32Array(this.npcs.length).fill(Infinity);
    d.set(this.dist);
    this.dist = d;
  }

  /** Move far-away ambient walkers onto pavements round the player. */
  private readonly nearIdx: number[] = []; // reused: present NPCs within draw range of the player

  private recycleAmbient(playerPos: THREE.Vector3, view: THREE.Vector3 | null) {
    // A new spot is at most AMBIENT_RING[1] from the player, so anyone within MIN_GAP of it is
    // within DRAW_RADIUS (dist is finite): check spacing against those few, not all NPCs.
    const near = this.nearIdx;
    near.length = 0;
    for (let j = 0; j < this.npcs.length; j++) if (this.present[j] && this.dist[j] !== Infinity) near.push(j);
    for (const idx of this.ambient) {
      if (!this.present[idx]) continue;
      const npc = this.npcs[idx];
      const p = npc.root.position;
      if (Math.hypot(p.x - playerPos.x, p.z - playerPos.z) < AMBIENT_RECYCLE) continue;
      for (let tries = 0; tries < 8; tries++) {
        const b = this.streetBlocks[Math.floor(Math.random() * this.streetBlocks.length)];
        const cx = (b.x0 + b.x1) / 2;
        const cz = (b.z0 + b.z1) / 2;
        if (Math.hypot(cx - playerPos.x, cz - playerPos.z) > AMBIENT_RING[1] + 30) continue;
        if (this.ambient.filter((o) => o !== idx && this.ambientBlock.get(o) === b).length >= AMBIENT_PER_BLOCK) continue;
        const path = blockLoop(b.i, b.j, 0.6 + Math.random() * 1.5, Math.random() < 0.5);
        const at = along(path, Math.random());
        const d = Math.hypot(at.x - playerPos.x, at.z - playerPos.z);
        if (d < AMBIENT_RING[0] || d > AMBIENT_RING[1]) continue;
        if (this.quiet && Math.hypot(at.x - this.quiet.x, at.z - this.quiet.z) < this.quiet.r) continue;
        if (near.some((j) => j !== idx && Math.hypot(this.npcs[j].root.position.x - at.x, this.npcs[j].root.position.z - at.z) < MIN_GAP)) continue;
        if (view && d < AMBIENT_HIDDEN_WITHIN && ((at.x - playerPos.x) * view.x + (at.z - playerPos.z) * view.z) / d > 0.2) continue; // in view
        this.ambientBlock.set(idx, b); // only once it really moves there (per-block counts stay true)
        npc.reroute(path, at);
        break;
      }
    }
  }

  /** A cutscene sets this: pedestrians inside the circle leave (hidden, no collider) until it's cleared. */
  quiet: { x: number; z: number; r: number } | null = null;

  /** inAuto: the player is driving (bigger bump radius, different complaints, no chatting). */
  /** hour: IST game hour (0-24); NPCs only come out during their hours. */
  /** view: the camera's horizontal forward (ambient walkers never appear right in front of it). */
  update(dt: number, playerPos: THREE.Vector3, playerSpeed: number, inAuto: boolean, hour = 12, view: THREE.Vector3 | null = null) {
    this.activeCount = 0;
    this.damageToPlayer = 0;
    this.nearest = null;
    let nearestDist = TALK_RADIUS;
    const bump = inAuto ? BUMP.auto : BUMP.foot;
    this.ambientCheck -= dt;
    if (this.ambientCheck <= 0) {
      this.ambientCheck = 0.5;
      this.recycleAmbient(playerPos, view);
    }
    const q = this.quiet;
    for (let i = 0; i < this.npcs.length; i++) { // indexed: entries() made an iterator + [i, npc] pair per person per frame
      const npc = this.npcs[i];
      const at = npc.root.position;
      // A cutscene's stage: nobody in it (they wait, unseen, until it's over).
      const out = inHours(hour, this.hours[i]) && !(q && Math.hypot(at.x - q.x, at.z - q.z) < q.r);
      if (out !== this.present[i]) {
        this.present[i] = out;
        npc.setPresent(out);
      }
      if (!out) {
        this.dist[i] = Infinity;
        continue;
      }
      const p = npc.root.position;
      const dist = Math.hypot(p.x - playerPos.x, p.z - playerPos.z);
      const active = dist < ACTIVE_RADIUS;
      this.dist[i] = dist < DRAW_RADIUS ? dist : Infinity; // drawn-or-not decided below
      if (active) this.activeCount++;
      // Only drawn people animate (bones + clips are the expensive part); hidden walkers keep moving.
      this.damageToPlayer += npc.update(dt, active, playerPos, npc.root.visible);

      if (!inAuto && dist < nearestDist && npc.canTalk) {
        nearestDist = dist;
        this.nearest = npc;
      }
      if (dist < bump.dist && playerSpeed > bump.speed) {
        const line = npc.scold(inAuto ? DRIVE_BUMPED : BUMPED);
        if (line) this.onSay(npc.name, line);
      }
    }
    // Draw only the nearest MAX_DRAWN (within DRAW_RADIUS); the rest are too far to notice.
    for (let i = 0; i < this.order.length; i++) this.order[i] = i;
    this.order.sort((a, b) => this.dist[a] - this.dist[b]); // one comparator closure a frame: cheap next to the loop
    let walkers = 0;
    let posed = 0;
    for (let rank = 0; rank < this.order.length; rank++) {
      const idx = this.order[rank];
      const npc = this.npcs[idx];
      const d = this.dist[idx];
      let show = this.present[idx] && d !== Infinity;
      if (show && npc.staysPut) show = d < POSED_DRAW_RADIUS && posed++ < MAX_POSED_DRAWN;
      else if (show) show = walkers++ < MAX_DRAWN;
      npc.root.visible = show;
      npc.setShadow(rank < MAX_SHADOWS);
    }
  }
}
