# Graphics upgrade plan (buildings first)

Human models are out of scope (hero is being rebuilt separately).
Budget stays: < 600k tris, < 300 draw calls, 30+ FPS on Iris Xe (see perf-baseline.md).

## What the town looks like now (screenshots, Dec 2026)
- Every building wears the same window tile (blue/green frames, grille): streets read as copies.
- Walls are clean, evenly painted: no monsoon streaks, no rising damp, no faded patches.
  Kit-built places (bank, pharmacy, hospital) are the flattest: plain colour boxes.
- Silhouettes are boxes with a thin parapet; rooftops are tidy.
- Roads are new, dark tarmac with crisp lines; Chennai roads are lighter, dusty, sand at the edges.

## What Chennai streets look like (references)
- Old Mylapore / Triplicane: row houses with thinnai, colonial / neo-classical street fronts,
  Madras-terrace flat roofs, wooden shutters behind iron grilles, concrete sunshades from the
  1930s on, straight-lined geometric fronts later (citizenmatters.in, casualwalker.com).
- Newer flats: stilt parking + 4-5 floors, sunshade over every window, grille-and-glass balconies,
  sliding aluminium windows, box grilles (CMDA approved plans, studiomatrx.org).
- Everywhere: black monsoon mould streaks under parapets and sunshades, damp + dirt splash at the
  foot of walls, sun-faded paint in patches, black Sintex tanks, DTH dishes, washing, cables.

## Phases
1. **Facade variety + weathering** (no draw calls for weathering; +1 per extra facade style per tile)
   - textures.ts: facade styles: `modern` (current), `old` (wooden louvred shutters, arched heads,
     ventilator), `flats` (aluminium sliders, box grille), `office` (tinted glass, aluminium).
     Same window openings everywhere, so sunshades and windowDepth line up.
   - buildings.ts picks a style per building from its kind (hash, so the town layout doesn't move).
   - world/weathering.ts: one GLSL function in world space: rising damp at the foot, vertical
     monsoon streaks, faded patches. On building facades and on every chunked plain material
     (kit places included).
2. **Parapets and rooftops**: decorative parapets on old-town fronts (stepped / curved pediment with
   a year plaque, balustrade), Sintex tanks on steel stands, mobile towers on a few roofs.
3. **Ground floor**: dado / plinth band, tile-clad ground floors on houses, rolling-shutter texture
   variety, more signboard clutter (flex banners, vertical boards on poles).
4. **Roads**: lighter dusty asphalt, sand shoulders at kerbs, patched repairs, faded markings.
5. **Atmosphere**: humid haze colour by time of day, warmer low sun, wet-season look tied to weather.

## Progress (Dec 2026)
- Phase 1 done: 4 facade styles; world-space weathering on facades + every chunked plain material.
- Phase 2 done: coping on every parapet, stepped pediments with a plaque (old town), balustrades
  (old town + bungalows), Sintex tank on a steel stand, mobile towers on tall flats / offices.
  Hash-picked (buildings.ts PEDIMENT_CHANCE etc.), so the town layout doesn't move.
- Phase 3 partly: plinth band + front door with lintel and step on shop-less fronts.
  Still to do: tiled house fronts, shutter / signboard clutter.
- Phase 4 done: lighter tarmac, sand / dust drifted against the kerbs (ground.ts roadEdge, SAND_W),
  big dust patches, fresh-tar repair patches; rain washes the dust off.
- Phase 5 done: paler humid day haze, warm morning haze that burns off (sky.ts MORNING_HAZE), walls
  soak dark in rain (weathering.ts setWallWet, WET_DARK; deepest in the streaks and at the foot).
- Bug fixed on the way: windowDepth's night-window pick never applied (the emissive chunk was
  patched before three expanded it), so every window glowed; now ~half the rooms are dark,
  the rest warm / tube light / TV.

## Budget note
At the Kutchery Road view (-45, 70) the frame is ~285-340 calls / 590-680k tris depending on
traffic and time; buildings are ~51k tris / 32 calls of that. The heavy parts are places (~180k)
and NPC bodies (~10k tris each since the new human models). Worth a perf pass after the model work.

Each phase: screenshots before / after at the perf-baseline spots, F3 numbers within budget.

## HDRI sky (2026-12-06)

The day sky is now four CC0 Poly Haven pure-sky photos (world/hdriSky.ts) in place of the Preetham
shader: blended by sun height, turned so each photo's sun glow sits on the real sun, overcast mixed in
by cloud and rain, paled and hazed into the fog at the horizon for Chennai's humid air. Night keeps the
procedural dome. Reflections bake the same sky. Draw calls unchanged; 0.8 MB of WebP.
