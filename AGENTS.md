# Auto Anna — project guide

## Game vision
- Third-person open world set in **Mylapore, Chennai**. The player is a young guy who inherits his uncle's old **auto rickshaw**.
- Core loop: walk around, get into the auto, pick up passengers, drop them at destinations, earn fares, pay off the auto before the moneylender takes it.
- **Game clock** starts at the real Chennai time (IST) and runs 20x faster (3 real s = 1 game minute, a day in 72 min; `TIME_SCALE` in sky.ts) and drives the day/night cycle and the daily loan due. Later, **real Chennai weather** (Open-Meteo API) drives rain and flooding.
- Dialogue in **Tanglish**. HUD: wallet, minimap, mission text, health.
- Target: good-looking but smooth on ordinary laptops with integrated graphics. **30+ FPS minimum, 60 where possible.**
- Hosted as a static site on **Cloudflare Pages** (`npm run build` → `dist/`).

## Status
Step 1 done: test town (flat 200 m ground, 19 box buildings, road grid), follow camera, parked placeholder auto ("F - Get in" just logs), IST day/night, adaptive quality, debug panel, HUD placeholders.
Step 2 done: animated Mixamo hero (idle/walk/run/jump, 0.2 s crossfades) on the invisible capsule; 10 Quaternius NPCs (5 idle, 5 walking block loops), frozen beyond 40 m; loading screen.
Step 2b done: NPC interactions: E to talk (both play a talking clip, Tanglish line), running/driving into NPCs makes them flinch and yell, NPCs block the player (kinematic capsules, ignored by the camera).
Step 3 done: proper street (asphalt, lane markings, zebra crossings, raised sidewalks with black-yellow curbs, lamps with night light pools, trees), ~150 attached 1-4 storey shop-houses (shops + Tamil/English signboards, windows that light up at night, balconies, parapets, water tanks); detailed auto with Rapier raycast-vehicle driving; enter/exit animation sequence; 12 NPCs always walking/jogging, stepping around the player.
Step 3b done: Mylapore layout (stylised from the real one): Kapaleeshwarar temple in the centre block (east gopuram on East Mada Street, smaller west gopuram, kavi-striped compound wall, shrine + vimana, pillared mandapam, golden flag post), temple tank west of it (striped steps, water, 16-pillar mandapam), the four Mada Streets + R.K. Mutt Rd / Luz Church Rd / Kutchery Rd / San Thome High Rd with Tamil/English street-name boards; buildings vary in width, depth, floor heights, shop count, sign size and roofline (incl. old tiled-roof houses with a thinnai). Driver's hips are pinned to the seat (Ride.lateUpdate) so entering is one straight move.
Step 4 done: render interpolation (no stutter from the 60 Hz physics), taxi fares (passenger waits at a named stop, boards the back bench, drop at the destination marker, Chennai-style meter fare + quick-ride tip, wallet), minimap.
Step 5 done: real town map (building footprints, shops with names, trees, street names, temple, tank) used by a zoomed player-centred minimap and the phone; phone (P) with Orders (accept ride requests), Map, Wallet (earnings, repay Kandasamy's ₹15,000 loan, ₹500/day due, missed-day messages), Messages, Weather; traffic (autos, cars, MTC bus) in left-hand lanes with honking; live Chennai weather from Open-Meteo driving rain, clouds, fog and wet roads (R cycles a test override).
Step 6 done: every vehicle has a TN number plate and more detail (lights, grille, mirrors, door lines; MTC bus livery + route board); seated drivers (retargeted Driving pose, frozen); steal any vehicle (driver ejected, runs off) -> wanted level (1 star warning/arrest, 2-3 shoot on sight; escalates if you keep it 15 s, hit people, or ram/hit police; fades when out of sight 20 s); police jeep from the Mylapore Police Station on Kutchery Road chases along the road route with lights + siren, khaki officers get out to arrest or shoot (line of sight, tracers); health bar; ARRESTED / SUTTUTAANGA! screen -> fine and release at the station; stick (lathi) weapon.
Step 6b done: melee with Mixamo clips (punch / lathi swing / kick / block; NPCs get knocked down, or fight back with a retargeted combo after the second hit); hero sits visibly in stolen vehicles; police reworked: units spawn on a road 38-55 m away out of view (1 unit at 1-2 stars, 2 at 3), follow the road route at full speed, officers on foot use a character controller (no walking through walls), 1.2 s arrest window with a prompt, blocking halves gunshot damage; nav-app style map (white streets, yellow main roads, landmark badges, bus stops) and a heading-up 200 px minimap with upright labels and flashing police blips.
Step 7 done: energy (hunger) bar that drains with walking / running / driving / fighting; low = warning, very low = can't run, empty = no healing and health drains until you collapse (PASI-LA VIZHUNDHUTEENGA! -> hospital bill, respawn fed). 114 eateries from the shop boards (tiffin centres, mess, hotels with a steel table + red stool outside; tea stalls, stores, supermarkets for snacks): E opens the menu, 1-4 orders; hotels: walk to the stool, sit, eat off a banana leaf bite by bite (CCD IK hand-to-mouth over the seated pose, food shrinks, energy fills), stand up; shops: eat standing. WASD stops early.
Step 7b done: fist fights with police (officers have health: punch 25 / lathi 40 / kick 35 + knockdown; out cold 25 s at 0; within 6 m they rush you with fists instead of shooting; hitting police = +1 star, min 2); stool pose fixed (sit facing the road, swivel to face the table, knees under it); faster vehicles (auto 65 km/h, traffic ~40% faster, police jeeps 80 km/h); new Indian-style traffic: scooter, motorbike, Ambassador-style taxi, Omni-style van, Ace-style mini truck, TN lorry (all stealable); two walk-in Kapali Supermarkets (shelves -> basket (E, 1-4) -> pay at the counter -> eat; walk out unpaid = theft star); street 'supermarket' boards became Kapali Bakery; police jeeps park inside the station forecourt.
Step 7c done: game clock 20x real time; save game in localStorage (core/save.ts: cash, loan, day, energy, health, clock, player + auto position; autosave every 10 s + on pagehide; phone Wallet -> New game wipes it); fines / hospital bills you can't cover go on the kadan (Economy.charge); key 1 no longer takes the lathi out when it orders food.
Step 8 done: Santhome added east of San Thome High Road (map now x -100..250 x z -100..100; layout has separate X_LINES / Z_LINES and roads() with extents): San Thome Basilica block, Kamarajar Salai (Beach Road, x = 125), Santhome beach + sea + Marina lighthouse + boats / carts / palms (world/santhome.ts), Santhome traffic + pedestrians + 5 new stops; traffic lights at the 4 Mada Street junctions (AI stops on red; jumping a red while driving = ₹500 fine); procedural WebAudio sound (engines per vehicle, footsteps, city, temple bells, sea, rain, hits, coins, eating; M mutes); missions: urgent hospital trips (double fare on time), VIP rides (triple if no bumps), parcel deliveries from hotels (tip if hot); 3 missed days -> Kandasamy seizes the auto until you pay overdue + ₹500 (Phone > Wallet); flood water on low roads in heavy rain slows everything, rain fare surcharge 30%; hero falls flat when shot / fainting; bike / scooter riders straddle; distance detail for traffic and pedestrians.
Step 8b done: hero clips death (shot / fainted), kneel + kneel_idle (arrested), hit_react (flinch, 1.5 s cooldown), sit_idle (hotel stool) via PlayerController.forceAction; Chennai look for the hero (characters/chennaiLook.ts: texture recoloured at load to khaki shirt, checked lungi, brown chappals, browner skin; thundu on the shoulder, moustache, vibhuti + kumkum).
Step 8c done: image-based light (RoomEnvironment PMREM as scene.environment, intensity follows day/night: ENV_DAY / ENV_NIGHT in main.ts); hero walk/run blended by speed with phase-locked cycles (Animator.locomotion), lean into turns, head turns toward the camera's look direction; restyle refined (dark madras lungi, draped thundu ribbon, matte skin/cloth).
Step 8d done: hero outfit: maroon/navy checked full-sleeve shirt, blue jeans, leather belt, brown shoes (thundu and lungi removed; original Mixamo body kept).
Step 9 done: Mandaveli added south of Kutchery Road (map z now -100..220; Venkatakrishna Road z = 125, St. Mary's Road z = 180): MTC Mandaveli bus depot (layout.DEPOT_LOT, parked buses), and past the south wall the Buckingham Canal with the elevated MRTS line, Mandaveli station and a train that stops there (world/mandaveli.ts); 3 new stops, traffic and pedestrians there. Lighthouse is enterable (E at the door -> gallery at the top, E -> back down; walkable gallery colliders). H = horn per vehicle kind (pedestrians may shout back), L = headlights (one non-shadow SpotLight, on at dusk automatically). Water is off-limits: sea wall at the waterline, invisible walls at the temple tank's waterline, canal beyond the town wall. Hero clothes no longer glare (roughness / metalness maps dropped).
Step 9b done: canal + MRTS moved to run north-south past the WEST wall (like the real Buckingham Canal / MRTS), with Thirumayilai and Mandaveli stations and the train stopping at both (built in the line's own frame in mandaveli.ts); plain land past the north and south edges, beach and sea run the whole coast. Brighter nights (lamps every 14 m with bigger pools, stronger moon + street-light bounce, higher night exposure). Full-screen map on Tab (ui/bigMap.ts: zoom wheel / + - / Q E, pan WASD, C centre, legend, scale bar). Five street-tree kinds in props.ts (neem, rain tree, gulmohar, ashoka, banyan) + backdrop groves past the edges. Rooftop hoardings (world/posters.ts): original code-drawn JAILER 2 / SCENE film posters and a TVK thank-you banner (no photos or real faces), lit at night.
Step 9c done: Isabel Hospital on Luz Church Road (world/hospital.ts, layout.HOSPITAL_LOT): white 3-storey block, lit red-cross board, canopy, compound wall, ambulance; you wake up outside its gate after fainting from hunger or being shot (arrests still release at the police station); H badge on the maps.
Step 10 done: neighbourhood places (world/places.ts, layout.PLACE_LOTS): Nageswara Rao Park + Luz Church on Luz Church Road, vegetable market + auto stand with a tea stall south of the tank, Mylai Fuels petrol bunk + Murugan Auto Works on R.K. Mutt Road, Kamadhenu Cinemas (JAILER 2 poster), co-op bank ATM + pharmacy on Kutchery Road, Santhome fish market (fish fry) + beach fair (merry-go-round, giant wheel, stalls, string lights). Auto upkeep (vehicles/upkeep.ts, checked): petrol burns with distance (6 L tank), crashes dent it, empty / wrecked = crawl; refuel / repair at the bunk / mechanic (E, also from the driver's seat). Bank savings (fines come out of them; knocked out on the street = pickpocket takes 25% of pocket cash), pharmacy heals, auto stand gives a passenger on demand, cinema shows end at 12/15/18/21 with ride orders. First-floor balconies no longer cover shop signs.
Step 11 done: bigger map (BOUNDS x -300..250, z -160..420): the Buckingham Canal now runs through town (layout.CANAL; bridges wherever a road crosses, parapets + invisible walls; MRTS viaduct above it, piers kept off the bridges, stations moved between cross roads) with Alwarpet (TTK Road, bungalow blocks) and Teynampet (Eldams Road, Anna Salai) to the west; Dr. Radhakrishnan Salai + Vivekananda College to the north; R.A. Puram (2nd Main Road, Greenways Road), the Adyar river (layout.RIVER, bridges on every north-south road, Madras Boat Club on its bank) and Adyar (Banyan Campus, Adyar Main Road) to the south. Block indices keep the old numbering (new west / north blocks are negative). 'houses' blocks: detached houses set back behind compound walls with a yard tree. Ground has holes for water (ground.ts cellsAround); buildings are merged per 180 m tile and street trees instanced per 330 m tile so off-screen tiles are culled. College rush (9:00, 16:00) gives ride orders. New stops, traffic and pedestrians in the new areas.
Step 11b done: buildings look like their real area (buildings.ts areaKind): Mylapore/Santhome old shop-houses, Mandaveli/Adyar 3-5 floor flats with a balcony on every floor, Anna Salai/Teynampet/Dr. Radhakrishnan Salai 4-7 floor painted-concrete commercial blocks (chajja sunshades, big name boards, showrooms; no glass towers), TTK Road low showrooms, Alwarpet/R.A. Puram bungalows. Real landmarks (world/landmarks.ts, layout.LANDMARK_LOTS, built with world/kit.ts): Music Academy + Narada Gana Sabha (TTK Road), Semmozhi Poonga + Teynampet Metro entrance (Anna Salai), Ramakrishna Math (R.K. Mutt Road), Vivekanandar Illam (Beach Road), Ambedkar Manimandapam (Greenways Road), Tholkappia Poonga (Adyar). Phone Wallet has a bank card (deposit / withdraw anywhere). auto.ts TURBO = true for now (~130 km/h top speed; set false for the normal auto).
Step 11c done: Taramani added south of Adyar (BOUNDS.z1 540, Taramani Road z = 480) with Tidel Park in glass (world/tidel.ts: glass wings + atrium core, white frame, crown sign, car park, gate; offices light up at night); Tidel shift ends (9, 18, 19) give ride orders.
Step 11d done: Tidel Park enlarged (three blocks wide, ~125 m: West / East Mada Street pass under it through 16 m gateways, layout.TIDEL_ROADS; 16-floor glass wings, 18-floor atrium, helipad); Perungudi added (BOUNDS.z1 660, Perungudi Main Road z = 600) with Grand Lake Residences in Velachery, south-west, away from Tidel (world/complex.ts: invented name, Casagrand-style gated community, Phase 1 = 4 towers + clubhouse + pool on Anna Salai, Phase 2 = 3 towers on Taramani Road; lit windows at night); 12 aesthetic cafes / boutiques (world/cafes.ts + cafeSpots.ts on layout.CAFE_LOTS: minimal / pastel / heritage / garden looks, decks, tables, string lights; cafes are eateries with cafe / bakery menus).
Step 11e done: Besant Nagar (world/besant.ts, layout.BESANT): Annai Velankanni church on the Beach Road, Elliot's Beach with the Ashtalakshmi temple, Karl Schmidt memorial, snack carts (two are eateries), 3 more cafes on the food street. Crowds by time of day (crowd.ts Spawn.hours + crowdOf groups; off-hours NPCs are hidden with their collider disabled): temple pooja crowds 6-9:30 / 17-20:30, market mornings, beach evenings (Santhome, Elliot's), joggers at dawn, food street nights, Tidel shift changes, college, cinema show times; the regular street crowd is out 5:30-23:30.
Step 11f done: 125 pedestrians (crowdOf groups with hours in every area: park walkers, mass-goers, fish market, beach fair, late-night tea, Anna Salai, TTK Road, Mandaveli, R.A. Puram, Adyar, Taramani, Velachery residents) with 12 tint variants; only the nearest 24 are drawn (MAX_DRAWN) and the nearest 10 cast shadows (MAX_SHADOWS) to stay under the draw-call budget. Only 6 NPC models exist (assets-source/quaternius); more need the full Quaternius packs downloaded by hand.
Step 11g done: beach life (world/beachLife.ts): ~70 stalls scattered at random spots / angles on Santhome and Elliot's beaches (corn roasters, coconut carts, balloon shooting, bangles, toys, snack tarps), 18 pastel dessert carts on spoked wheels (rose milk, jigarthanda, kulfi, falooda...; eateries with the dessert menu), 4 instanced dessert carts pushed along the sand 16-22 h with turning wheels (their eatery spot moves with them); events by the clock: kites 15-18:30, pony rides 16-20, beach cricket 15-18, music stage at Elliot's 18-22 (lights, audience, phone alert).
Step 11h done: north extension (BOUNDS.z0 -400, Wallajah Road z = -220, Bharathi Salai z = -310): Triplicane old streets, Chepauk (world/chepauk.ts: M.A. Chidambaram stadium with tiered stands, wavy roof, floodlights lit on match nights 19-23 h + phone alert + ride orders after the match; Presidency College; Marina Beach arch), Chepauk MRTS station, Marina stalls + evening / dawn crowds. Crowd groups no longer walk single file: crowdOf gives each person their own wandering loop on open ground and their own lane offset on pavements.
Step 11i done: people who stay put (Npc pose: idle shopkeepers behind ~80 beach stalls / dessert carts 7-23 h; ~50 moon-watchers sitting (sit_idle, shared with NPC rigs) on benches and catamaran logs facing the sea 18:30-23:30; Crowd.addPosed). Perf: hidden NPCs / traffic skip matrix updates (matrixWorldAutoUpdate) and animation; at most 20 people and 12 traffic vehicles drawn (nearest first); traffic DRAW_DIST 95 / DETAIL_DIST 40; each tree kind is one instanced mesh per tile (trunk + canopy merged, vertex colours).
Next: more mission types (deliveries, VIP fares), traffic lights at the Mada Street junctions, flooding in heavy rain, sound.

## Tech stack
- Vite 8 + TypeScript 7 (strict, `erasableSyntaxOnly`), npm
- three.js (WebGLRenderer), addons imported from `three/addons/...`
- Rapier physics: `@dimforge/rapier3d` (its `.wasm` is a separate asset loaded through `vite-plugin-wasm` while the modules load; no `init()` call)
- No UI framework: HUD is plain DOM over the canvas (elements in `index.html`)

## Folder structure
```
src/
  main.ts              loading, wiring + per-frame order: interactions → input → ride → fixed 60 Hz physics
                       steps (player.step, auto.update, world.step) → syncs → camera → sky/night → NPCs → render
                       (self-contained blocks live in systems/: new ones go there, not into main.ts)
  core/
    renderer.ts        WebGLRenderer, scene, camera, resize, render scale (pixel ratio cap 1.5)
    loop.ts            rAF loop, clamped dt
    input.ts           keyboard (KeyboardEvent.code) + mouse deltas, pointer lock
    save.ts            save game: loadSave / writeSave / clearSave (localStorage for now; swap for Cloudflare D1 here)
    quality.ts         adaptive quality manager + presets (pure logic, no three imports)
    assets.ts          GLTFLoader (+ Meshopt decoder) on a shared LoadingManager
  characters/
    catalog.ts         which model files exist, rig groups, load + fit to 1.7 m (feet at y=0)
    animator.ts        AnimationMixer wrapper: named clips, crossfade, speed, once-then chains
    chennaiLook.ts     hero outfit at load: texture repainted per body part (UV mask from bone weights; waist line from the rest pose):
                       checked full-sleeve shirt, jeans, shoes, browner skin; belt built in hip-bone space; moustache / vibhuti
    retarget.ts        bake a clip from one rig onto another (Mixamo talk/yell -> Quaternius NPCs)
  player/
    controller.ts      kinematic capsule + KinematicCharacterController; hero animation state;
                       modes: input / walkTo (scripted) / away (in the auto)
    camera.ts          orbit follow camera (foot / drive framing), sphere-cast so it never clips walls
    ride.ts            get in → drive → get out sequence (sit_down, drive, stand_up clips)
    meal.ts            eating: walk to stool → sit → bites (CCD IK on RightArm/RightForeArm) → stand; snacks standing
    energy.ts          hunger / energy drain + starving (pure logic, checked)
  npcs/
    npc.ts             one pedestrian: SkeletonUtils clone, tint/texture variant, kinematic capsule;
                       always walking/jogging a loop, sidesteps the player; talk() / scold()
    crowd.ts           spawn list (names, models, block loops), nearest-talkable + bump detection,
                       freezes NPCs > 40 m from the player
    dialogue.ts        Tanglish line pools (pure data)
  missions/
    data.ts            stops, passenger names, Tanglish lines + phone messages, fare maths (pure data, checked)
    jobs.ts            TaxiJobs: phone orders; accepted -> waiting -> boarding -> seating -> riding -> alighting
    economy.ts         cash, loan, daily due, missed days (pure logic, checked)
    route.ts           shortest road route over the street-grid junctions (map guide line; checked)
  combat/
    wanted.ts          wanted stars: crimes, escalation, escape timer (pure logic, checked)
    police.ts          police jeep (route chase, siren, light bar) + officers (arrest / shoot)
    melee.ts           punch / lathi slash / kick (Mixamo clips, measured hit windows); soft lock-on + step-in,
                       lathi hits only where the stick tip touches a body; buffered clicks chain; thwack sound.
                       main.ts adds hit-stop (HIT_STOP) + camera shake; NPCs slide back (npc.ts KNOCK)
  vehicles/
    auto.ts            procedural Chennai auto model + Rapier DynamicRayCastVehicleController
                       (1 steered front wheel, 2 driven rear), SEAT / ENTRY_OFFSET / BENCH anchors;
                       buildAutoModel() shared with traffic
    models.ts          detailed car / MTC bus / police jeep / scooter / bike / Ambassador taxi / van / mini truck / lorry (merged per material)
    plates.ts          TN number plates (random registrations, private/commercial/government)
    upkeep.ts          uncle's auto: petrol + condition (pure, checked)
    traffic.ts         AI autos/cars/bus: dynamic bodies driven by velocity control on rounded block loops
                       (left-hand lanes); stop + honk for obstacles; shoved = limp 2.5 s, then rejoin lane
  world/
    layout.ts          street grid numbers + street names, roadSpans(), blocks() (kind: shops/temple/tank)
    food.ts            menus per shop board (hotel = sit, shop = standing snack); pure data, checked
    eateries.ts        eateries from the shop boards, instanced tables + stools, nearest()
    supermarket.ts     walk-in supermarkets on layout.SUPERMARKET_LOTS: shell, stocked shelves (instanced products), fridge, counter, cashier; storeAt / shelfAt / atCounter
    mandaveli.ts       Mandaveli: MTC depot (walls, shed, parked buses), canal + MRTS viaduct + station + moving train
    posters.ts         rooftop hoardings: three code-drawn poster designs, instanced, lit at night
    santhome.ts        Santhome: basilica, beach (sand trimesh collider), animated sea, lighthouse + beam, boats, carts, palms, huts
    trafficLights.ts   signals at the Mada St junctions: SignalCycle (pure, checked), posts + lamps, ahead() / inJunction()
    flood.ts           low-road flood zones: level rises in heavy rain, slowAt() / depthAt()
    temple.ts          Kapaleeshwarar temple + tank (gopurams, walls, shrine, mandapams, steps, water)
    geo.ts             GeoBuilder: merge quads/boxes/geometry with vertex colours into one mesh
    textures.ts        canvas textures: facade/shop tiles (+ night emissive), signs, asphalt, curbs
    ground.ts          ground, roads, markings, raised sidewalks + curbs (+ colliders), edge walls
    buildings.ts       rows of attached shop-houses: 4 merged draw calls, cuboid colliders, setNight()
    policeStation.ts   Mylapore Police Station (lot reserved in layout.POLICE_LOT)
    kit.ts             lot frame + box/shape/board/tree helpers + sign atlas (3 draw calls per user)
    complex.ts         Grand Lake Residences, gated apartment towers (Velachery)
    beachLife.ts       beach stalls (random), dessert carts (some moving), kites, ponies, music stage
    chepauk.ts         Chepauk stadium (match nights), Presidency College, Marina arch
    besant.ts          Besant Nagar: Velankanni church, Elliot's Beach, Ashtalakshmi temple, beach carts
    cafes.ts           aesthetic cafes + boutiques (data in cafeSpots.ts)
    tidel.ts           Tidel Park, Taramani (glass IT park, curtain-wall texture)
    landmarks.ts       real landmarks per area (Music Academy, Ramakrishna Math, Ice House, ...)
    places.ts          park, Luz Church, market, auto stand, petrol bunk, mechanic, cinema, bank, pharmacy, fish market, beach fair; services + snack counters
    hospital.ts        Isabel Hospital (layout.HOSPITAL_LOT): respawn spot after fainting / being shot
    props.ts           instanced street lamps (+ light pools), trees, street-name sign posts; colliders
    sky.ts             DayNight: sky shader, sun/moon light, hemisphere ambient, fog, `night` factor
    hdriSky.ts         photographed day sky (public/sky HDRIs), blended by sun height and cloud
    skyPick.ts         HDRI sky blend + turn maths (pure, checked)
    solar.ts           IST clock + sun direction over Chennai (pure math)
    weather.ts         Open-Meteo live weather (temp, rain, cloud) + rain streaks; R = test override
  audio/
    sound.ts           procedural WebAudio: engine per vehicle kind, footsteps, ambience, bells, sea, rain, one-shots; unlock() on click
  ui/
    hud.ts             wallet, mission, context prompt, "click to play"
    debug.ts           F3 panel: FPS, frame/CPU ms, draw calls, tris, quality, IST time, position, NPCs animated
    loading.ts         loading overlay + progress bar
    mapArt.ts          draws the town map once (4 px/m, nav-app style, no text) + label list drawn upright on top
    bigMap.ts          full-screen map (Tab): zoom / pan / centre, labels, markers, legend
    minimap.ts         round heading-up minimap (turns with the camera) cropped from the town map; upright labels, markers, police blips
    phone.ts           phone UI (P): Orders, Map, Wallet, Messages, Weather apps; toasts
scripts/
  check.ts             runnable self-check for solar.ts + quality.ts (`npm run check`)
  build-models.mjs     character asset pipeline (`npm run models`)
  blender/mixamo_to_glb.py   headless Blender FBX → GLB step
public/models/         optimised GLBs (committed). CREDITS.md lists every asset + license.
assets-source/         raw FBX/glTF sources (git-ignored, see Asset pipeline)
```

## Commands
- `npm run dev` — dev server (http://localhost:5173)
- `npm run build` — typecheck + production build to `dist/`
- `npm run typecheck` / `npm run check` — tsc only / logic self-check (Node runs the .ts directly)
- `npm run models` — rebuild `public/models/` from `assets-source/` (needs Blender 4.4+; set `BLENDER=path` if not at the default Windows path or on PATH)
- In dev, `window.game` exposes `{ world, player, cam, auto, ride, jobs, phone, economy, weather, traffic, quality, dayNight, crowd }` for console debugging.

## Asset pipeline (characters)
Sources live in `assets-source/` (git-ignored; 54 MB hero FBX). `npm run models` does:
1. **Mixamo FBX → GLB** in headless Blender (`scripts/blender/mixamo_to_glb.py`): strips the `mixamorig:` / `mixamorig1:` bone prefix, removes eyelash cards, exports the character without animation and each clip as skeleton + one action. `inPlace` clips get horizontal Hips motion pinned (Mixamo walk/run travel forward otherwise). The jump clip is also capped so the hips never rise above standing (the physics capsule does the rising).
2. **Clip cleanup**: hero clips keep only bone rotations + Hips translation, so any Mixamo clip fits any Mixamo body.
3. **gltf-transform**: weld + meshoptimizer simplify (hero, to < 15k tris), merge all skinned parts into one primitive per material (gltf-transform's `join()` skips skinned meshes, so the script does it), flat-colour materials → one palette texture (NPCs = 1 draw call), metallic forced to 0, alpha hair → MASK, textures 1K WebP, Meshopt compression. Prints a size/triangle report and flags models over budget (hero 15k, NPC 8k tris).

Model textures are KTX2 / Basis: after `npm run models` or `npm run vehicles` (both write WebP), run `npm run ktx2` (scripts/build-ktx2.mjs, npm package ktx2-encoder, no toktx needed): every GLB in public/models (+ vehicles/) re-encoded in place, ETC1S for all slots, already-KTX2 textures skipped. The police body (npc-mx08) stays WebP: chennaiLook.applyPoliceLook reads its pixels on the CPU. core/assets.ts loads them with KTX2Loader (transcoder in public/basis/, detectSupport needs the renderer, so main.ts creates it before the model loads).

### Add a Mixamo animation to the hero
1. Mixamo → pick the same character → animation → Download: **FBX Binary, Without Skin, 30 fps**; tick **In Place** if offered.
2. Save as `assets-source/mixamo/<name>.fbx`, add `{ name, inPlace }` to `HERO.clips` in `scripts/build-models.mjs` and `'<name>.glb'` to `HERO.clips` in `src/characters/catalog.ts`.
3. `npm run models`, then `animator.play('<name>')`.

### Add a new character
- **Another Mixamo character**: export FBX Binary *With Skin*, convert like `hero.fbx`. Hero clips work on it unchanged (same bone names after the prefix strip).
- NPC clip names used in code: `walk`, `run`, `hit` (+ `idle`, `idle2`, `wave` available), mapped from the Quaternius names in `NPC_CLIPS`; `talk` and `yell` come from the hero's Mixamo clips, retargeted per rig at load (`SHARED_WITH_NPCS` in catalog.ts, bone map in retarget.ts). A new rig needs its own walk/run/hit and a bone map for the retarget.
- Hero clip names: `idle walk run jump talk yell sit_down stand_up drive swing punch combo kick block death kneel kneel_idle hit_react sit_idle`. sit_down / stand_up / drive keep their root motion (the Ride choreography relies on it).
- **New NPC model**: drop the glTF/GLB in `assets-source/<pack>/`, add `{ src, out, rig }` to `NPCS` in `build-models.mjs` and the same id/file/rig to `NPC_MODELS` in `src/characters/catalog.ts`, then use it in `src/npcs/crowd.ts` (`SPAWNS`). Models sharing a `rig` (identical skeleton) share clips; only the first file of each rig keeps them. A model on a **new** skeleton must bring its own `Idle`/`Walk`/`Run` clips (map names in `NPC_CLIPS`) or be retargeted (`SkeletonUtils.retargetClip`).
- Always add a row to `CREDITS.md`. Only CC0, or CC-BY with credit. No NC / no-redistribution / unclear licenses.

Current sources: Mixamo files from mixamo.com (login required). Quaternius packs: https://quaternius.com/packs/ultimatemodularcharacters.html (men) and https://quaternius.com/packs/ultimatemodularwomen.html (women): Google Drive → Individual Characters → glTF.

## Performance rules
- **Draw calls under ~330** per frame (check F3; target machine: ThinkPad, integrated graphics). Busiest spots (start, Tidel Park) run ~260-290 with ~700k triangles (incl. shadow pass).
- The town is built from code into a handful of merged/instanced meshes; keep it that way (add to a GeoBuilder or an InstancedMesh, never one Mesh per object).
- Physics runs at a fixed 60 Hz (`PHYSICS_STEP` in main.ts); per-frame input is read once, movement happens per step. Anything driven by physics must `capture()` after each step and draw with `sync(alpha)` (interpolated), or it will stutter on 120/144 Hz screens.
- Characters: hero < 15k tris, NPC < 8k tris, 1 draw call per material. Animate only within `ACTIVE_RADIUS` (40 m).
- **Instancing** (`InstancedMesh`) for anything repeated: buildings, trees, lamp posts, NPCs, vehicles of the same model.
- Merge static geometry that shares a material (`mergeGeometries`), like the roads and the auto.
- **Compressed textures** only: KTX2/Basis (`KTX2Loader`), meshes Draco/meshopt-compressed glTF. No raw PNG/JPG textures larger than 512 px. Model textures are KTX2 (npm run ktx2).
- **Baked lighting** later (lightmaps / vertex AO for the town). Keep the one real-time directional light; the shadow box follows the player (±25 m). Ultra swaps it for 3 cascades (world/cascades.ts). No extra shadow-casting lights.
- Pixel ratio capped at 1.5. Adaptive quality steps down **render resolution → shadows → effects**; any new expensive effect (post-processing, particles, reflections) must hang off the `effects` flag or a new quality step.
- Allocate nothing per frame in hot paths: reuse `Vector3`s as class fields or module scratch consts; indexed loops, no closures made per person / vehicle; skip Rapier vector calls when nothing moved.
- Rapier: 3.1 MB wasm (1.19 MB gzip, streamed) + 0.29 MB JS; was 4.3 MB of base64 JS (1.67 MB gzip). Files `scripts/check.ts` imports must not import Rapier.

## Coding conventions
- Small files, one concept each. Comment the *why*, not the *what*.
- Classes for stateful things (`PlayerController`, `DayNight`), plain functions for one-shot builders (`createGround`).
- No TS parameter properties or enums (`erasableSyntaxOnly`): declare fields explicitly.
- Tunable numbers live as `UPPER_CASE` consts at the top of the file that uses them.
- Units: metres, seconds, radians. World axes: +x east, −z north, +y up.
- Input via `input.isDown(code)` / `input.wasPressed(code)` with `KeyboardEvent.code` names.
- Each frame: update before `world.step()`, read physics results after it (see `main.ts`).
- Pure logic (no DOM/three) goes in files `scripts/check.ts` can import; add an assert there when adding non-trivial logic.
- Logs use a bracketed prefix: `[quality]`, `[world]`, …
- Player-facing text (dialogue, missions) will be Tanglish; keep it in data files, not hard-coded in systems, once missions exist.

## Mandatory agent handoff

Before every implementation or review delegation, the lead/planner must:

- Create a separate, task-specific `agent-handoffs/<task-slug>.md` in this project. Keep it concise and self-contained: goal, acceptance criteria, relevant files and constraints, expected deliverable, and reporting format.
- Delegate with the handoff path and a short prompt. Do not pass the planner conversation, unrelated history, full logs, or broad repository summaries. Tell the worker to read the handoff and inspect only relevant project files.
- Give the reviewer the same handoff and current diff; request findings with severity and file/line references, without editing.
- Use separate handoffs for concurrent tasks, and make each handoff accessible to agents using separate checkouts.
