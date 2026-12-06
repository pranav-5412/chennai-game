// Phone messages and names for main.ts's story, fleet, rent, garage and home events (Tanglish data).
// Kept out of the systems that send them (CLAUDE.md: player-facing text lives in data files).
// Placeholders in {braces} are filled by the sender with .replace().

/** Messages when a chapter opens. */
export const STORY_LINES: Record<number, [string, string][]> = {
  2: [
    ['Kandasamy', 'Kadan full-aa mudinjuthu. Itho, RC book - auto ippo sattappadi ungaludhu. Inimel naan varamaaten!'],
    ['Chithappa (memory)', '"Auto-va paathukko da. Adhu namma kudumbam maadhiri." - you can almost hear him.'],
    ['Auto Anna', 'Chapter 2: every rupee is yours now. Goals in Phone > Story.'],
  ],
  3: [
    ['Seshadri sir', 'Thambi, naan sonnadhu nyaabagam irukka? Un per-la oru business aarambikkalaam: "Anna Travels". Naan backing, nee mudhalaali.'],
    ['Seshadri sir', 'Mylapore auto stand-la oru shed vaadagaikku eduthutten. Phone > Business-la auto vaangu (₹8,000 ovvonnum), nalla driver-a podu. Honest-aana aal dhaan mukkiyam!'],
    ['Kandasamy', 'Enna, mudhalaali aagitiya? En marumagan Ganesh-um auto fleet vechirukkaan. Paathu nadandhukko...'],
    ['Auto Anna', 'Chapter 3: Anna Travels. Goals in Phone > Story.'],
  ],
  4: [
    ['Seshadri sir', 'Shabash thambi! Autos-la nalla per vaangitta. Ippo adutha step: Tidel IT makkal-ku cabs, hotels-ku delivery vans.'],
    ['Seshadri sir', 'Guindy Industrial Estate-la oru warehouse "TO LET"-nu irukku, Velachery Main Road-la. Phone > Business-la lease pannu (₹15,000). Adhu dhaan namma logistics base.'],
    ['Ganesh', 'Cabs-aa? Tidel-aa? Paakalaam yaar jeikkiraanga-nu...'],
    ['Auto Anna', 'Chapter 4: Anna Travels & Logistics. Goals in Phone > Story.'],
  ],
};
export const SESHADRI = 'Seshadri sir';
export const FLEET_LINES = {
  bought: 'Pudhu {name} Anna Travels-la serndhuduchu! Driver-a podu, illana summa nikkum.',
  cantAfford: '{name} ₹{price} thambi. Konjam saerthu vechittu vaangu.',
  warehouse: 'Guindy warehouse un per-la lease aayiduchu! "Anna Travels & Logistics" board-um ready. Ippo delivery van vaangalaam.',
  hired: '{name} Anna Travels-la join pannittaanga. ({trait})',
  fired: '{name}-a anuppiyaachu.',
  report: '📒 Anna Travels: {income} today.',
};
/** House owner's messages about the rent (Chapter 2). */
export const LANDLORD = 'Rajeswari amma (veetu owner)';
export const RENT_LINES = {
  start: 'Thambi, kadan mudinjudhu-nu kelvi patten, santhosham! Ini veedu vaadagai ₹{rent} vaaram vaaram kattanum. (Phone > Wallet)',
  reminder: 'Naalaiku vaadagai naal thambi. ₹{rent} ready-aa vechukko.',
  due: 'Inniku vaadagai naal. ₹{rent} kattiru thambi. (Phone > Wallet)',
  missed: 'Vaadagai baaki ₹{owed} aayiduchu! Moonu vaaram aana veetu saavi vaangiduven.',
  evicted: 'Moonu vaaram vaadagai varala. Veetu kadhava pootiten! ₹{owed} kattuna thirandhu tharen.',
  paid: 'Vaadagai vandhuchu, nandri thambi!',
  back: 'Seri, ellam settle aayiduchu. Saavi gate-la vechirukken.',
  ended: 'Sondha veedu vaangiteengala! Vaazhthukkal thambi. Ini vaadagai venaam.',
};
export const DEALER = 'Basheer bhai (Mylai Used Vehicles)';
export const GARAGE_LINES = {
  cantAfford: 'Sir, ₹{price} aagum. Konjam saerthu vachittu vaanga, naan vechirukken!',
  bought: 'Saavi itho! {name} ippo ungaludhu. RC transfer naan paathukkaren. Nalla ottunga!',
  delivered: '{name} unga veettu vaasal-la nikkudhu.',
  upgraded: 'Mechanic: {name} pottaachu! Auto ippo semma.',
  painted: 'Mechanic: Pudhu paint! {name}-la auto puthusu maadhiri irukku.',
};
export const STORY_RIDE_LINES = {
  passed: 'Story ride done: {title}! Phone > Story-la paarunga.',
  failed: "{title} didn't go well. It'll come up again later on the phone.",
};
/** Lines for buying a home and sleeping (Tanglish). */
export const HOME_LINES = {
  cantAfford: 'Sir, ₹{price} venum. Konjam saerthu vachittu vaanga!',
  bought: 'Congratulations! {area} veedu ippo ungaludhu. Saavi gate-la irukku.',
  slept: 'Nalla thookam... kaalai aagiduchu!',
  napped: 'Konjam rest edutthaachu. Fresh-aa irukku!',
};
