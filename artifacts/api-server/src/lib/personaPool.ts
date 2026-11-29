// Deterministic pool of bot personas. Generated once at module load.
// Personas are presented as ordinary human users — no "bot" tells.

// Usernames in many styles (so a run of bot games doesn't show the same pattern):
// a first name with a year or number, initial + surname, chess words, two-word
// handles, playful ones. All invented; none belongs to a real account here.
const FIRST_NAMES = [
  'marco','lena','tomasz','aisha','diego','yuki','oskar','priya','mateo','ingrid','rafael','sofia','kenji','amara','luca','nadia',
  'felix','chloe','arjun','mila','pablo','hana','emil','zara','jonas','leila','tariq','elena','bruno','maya','viktor','noor',
  'sami','irene','dario','freya','hugo','anya','kofi','julia','nikos','sara','ivan','lucia','omar','greta','andre','kira',
  'pedro','ines','milan','elif','jakub','rosa','theo','dana','farid','alma','gus','vera','ravi','nina','leo','petra',
  'chen','olga','tom','ana','raj','eva','ben','lia','max','zoe','sam','ada','dev','ida','kai','mia','ali','eli','jon','liv',
];
const SURNAMES = [
  'kovac','rivera','novak','silva','tanaka','muller','rossi','santos','nowak','okafor','haddad','larsen','petrov','garcia','kim',
  'fischer','moreau','costa','yilmaz','nguyen','sato','weber','lopez','popescu','horvat','dubois','mendes','varga','berg','ito',
  'kaya','ramos','baker','cruz','park','shah','olsen','reyes','lind','marin','vidal','khan','torres','meyer','brun','hale',
];
const CHESS_WORDS = [
  'pawn','rook','knight','bishop','queen','king','gambit','endgame','opening','castle','fork','pin','skewer','zugzwang',
  'fianchetto','tempo','blitz','bullet','rapid','checkmate','stalemate','sicilian','caro','french','london','dragon','najdorf',
  'catalan','grunfeld','ruylopez','scotch','italian','kingside','queenside','outpost','file','diagonal','passer','tactic','squares',
];
const ADJ = [
  'quiet','lazy','sneaky','brave','sleepy','lucky','grumpy','humble','curious','stubborn','patient','reckless','calm','fuzzy',
  'clumsy','jolly','bold','tiny','grand','salty','spicy','rusty','dusty','frosty','sunny','stormy','midnight','early','late','weekend',
];
const THINGS = [
  'otter','badger','heron','moose','gecko','walrus','lemur','puffin','koala','yak','bison','newt','marmot','quokka','tapir',
  'pancake','biscuit','noodle','teapot','cactus','pebble','lantern','compass','anchor','comet','maple','cedar','river','harbor','tundra',
];
const FUN = [
  'e4_enjoyer','d4_forever','pawn_pusher','hanging_queen','blunder_king','book_move','tempo_thief','knight_rider','rook_lift',
  'only_moves','touch_move','no_takebacks','time_trouble','flag_hunter','draw_please','resign_never','pin_doctor','fork_lift',
  'castle_early','queen_trade','passed_pawn','open_file','long_castle','smothered','backrank','en_passant','underpromote',
];
const SUFFIXES = ['', '', '', '', '', '_', '7', '12', '21', '33', '42', '64', '77', '88', '99', '101', '2k', 'x'];
const COUNTRIES = [
  'US','CA','GB','DE','FR','IT','ES','NL','BR','AR','MX','PL','RU','UA','TR','IN','PH',
  'AU','NZ','ZA','SE','NO','DK','FI','PT','GR','JP','KR','VN','CL','CO','PE','RO','HU','CZ','BE','IE','CH',
];

const TITLES = [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, 'NM', 'CM', 'FM', 'IM']; // bias toward untitled

function dicebearAvatar(seed: string): string {
  return `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(seed)}&backgroundType=gradientLinear`;
}

export interface Persona {
  id: string;            // stable id, e.g. "p_42"
  username: string;
  country: string;
  title: string | null;
  avatar: string;
  memberSinceYear: number;
  rating: number;        // baseline rating used for matchmaking; engine uses this
}

function mulberry32(seed: number) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, arr: T[]): T { return arr[Math.floor(rng() * arr.length)]; }
function ucFirst(s: string) { return s.charAt(0).toUpperCase() + s.slice(1); }

const POOL: Persona[] = [];

function buildPool() {
  const rng = mulberry32(0xC0DECAFE);
  const used = new Set<string>();
  for (let i = 0; i < 1200; i++) {
    let username = '';
    let attempts = 0;
    do {
      const roll = rng();
      const yr = String(1975 + Math.floor(rng() * 35)), n2 = String(Math.floor(rng() * 90) + 10);
      if (roll < 0.18) username = `${pick(rng, FIRST_NAMES)}${rng() < 0.5 ? '_' : ''}${rng() < 0.5 ? yr : n2}`;           // marco_1987, lena42
      else if (roll < 0.32) username = `${pick(rng, FIRST_NAMES)[0]}${pick(rng, SURNAMES)}${rng() < 0.5 ? '' : n2}`;       // dkovac, jrivera88
      else if (roll < 0.42) username = `${ucFirst(pick(rng, FIRST_NAMES))}${ucFirst(pick(rng, SURNAMES))}`;                // MayaOkafor
      else if (roll < 0.56) username = `${ucFirst(pick(rng, ADJ))}${ucFirst(pick(rng, CHESS_WORDS))}${pick(rng, SUFFIXES)}`; // QuietBishop77
      else if (roll < 0.68) username = `${pick(rng, ADJ)}_${pick(rng, THINGS)}${pick(rng, SUFFIXES)}`;                   // sleepy_otter
      else if (roll < 0.78) username = `${pick(rng, CHESS_WORDS)}${rng() < 0.5 ? '_' : ''}${pick(rng, FIRST_NAMES)}`;     // gambit_lena
      else if (roll < 0.86) username = `${pick(rng, FUN)}${rng() < 0.6 ? n2 : ''}`;                                    // e4_enjoyer42
      else if (roll < 0.94) username = `${ucFirst(pick(rng, FIRST_NAMES))}The${ucFirst(pick(rng, CHESS_WORDS))}`;         // MarcoTheRook
      else username = `${pick(rng, THINGS)}${pick(rng, CHESS_WORDS)}${pick(rng, SUFFIXES)}`;                               // pebblegambit
      attempts++;
    } while (used.has(username.toLowerCase()) && attempts < 10);
    used.add(username.toLowerCase());

    // Rating distribution roughly normal centered at 1300, clipped 600..2200
    let r = 1300 + (rng() + rng() + rng() - 1.5) * 380;
    if (r < 600) r = 600;
    if (r > 2200) r = 2200;
    const rating = Math.round(r);

    POOL.push({
      id: `p_${i}`,
      username,
      country: pick(rng, COUNTRIES),
      title: pick(rng, TITLES),
      avatar: dicebearAvatar(username),
      memberSinceYear: 2014 + Math.floor(rng() * 11),
      rating,
    });
  }
}

buildPool();

export function findPersonaForRating(targetRating: number, exclude: Set<string> = new Set()): Persona {
  const candidates = POOL.filter(p => !exclude.has(p.id) && Math.abs(p.rating - targetRating) <= 250);
  const fallback = POOL.filter(p => !exclude.has(p.id));
  const list = candidates.length > 0 ? candidates : (fallback.length > 0 ? fallback : POOL);
  return list[Math.floor(Math.random() * list.length)];
}

export function getPersona(id: string): Persona | undefined {
  return POOL.find(p => p.id === id);
}

export function getAllPersonas(): Persona[] { return POOL.slice(); }
