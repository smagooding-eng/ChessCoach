# Fill the app's translation dictionaries (artifacts/chess-coach/src/locales/app-*.json)
# with the on-screen strings they're missing. Existing translations are never changed.
# Usage: translate.py strings.json   (env: OPENAI_API_KEY, optional I18N_MODEL, I18N_ONLY=th,es)
import json, os, re, sys, time, urllib.request, concurrent.futures as cf

LANGS = {"ar": "Arabic", "bn": "Bengali", "cs": "Czech", "de": "German", "el": "Greek", "es": "Spanish", "fa": "Persian",
         "fr": "French", "hi": "Hindi", "hu": "Hungarian", "id": "Indonesian", "it": "Italian", "ja": "Japanese", "ko": "Korean",
         "nl": "Dutch", "pl": "Polish", "pt": "Portuguese (Brazil)", "ro": "Romanian", "ru": "Russian", "sv": "Swedish",
         "th": "Thai", "tl": "Filipino", "tr": "Turkish", "uk": "Ukrainian", "vi": "Vietnamese", "zh-CN": "Simplified Chinese",
         "zh-TW": "Traditional Chinese"}
DIR = "artifacts/chess-coach/src/locales"
KEY = os.environ["OPENAI_API_KEY"]
MODEL = os.environ.get("I18N_MODEL") or "gpt-5.6-luna"
BASE = (os.environ.get("OPENAI_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
ONLY = [x for x in os.environ.get("I18N_ONLY", "").split(",") if x]

RULES = """You translate the user interface of ChessScout.net, a chess coaching app (game reviews, puzzles, live play, openings, kids' lessons).
Rules:
- Return ONLY a JSON object mapping each given English string (exact key) to its translation.
- Natural, short UI wording a native speaker would use in a chess app. Friendly, direct, second person.
- Never translate these names: ChessScout, ChessScout.net, Scout (as in Scout rating / Scout ELO), Pro, Lichess, Chess.com, Stockfish, Google Play, Chrome, ELO.
- Use the standard chess terms in the language (checkmate, stalemate, fork, pin, skewer, castling, en passant, opening, endgame, blunder, inaccuracy, bullet, blitz, rapid, classical).
- Keep chess moves and notation (e4, Nf3, O-O, 23.Qxf7+, 1-0), numbers, emoji, URLs, @handles and placeholders like {n} or {name} exactly as they are.
- Keep the same punctuation style at the ends (trailing … : · etc.). Keep it about as short as the English.
- If a string is a person's name, a username or not meant to be translated, return it unchanged."""

def ask(lang, batch):
    body = json.dumps({"model": MODEL, "response_format": {"type": "json_object"},
        "messages": [{"role": "system", "content": RULES},
                     {"role": "user", "content": f"Translate into {lang}:\n" + json.dumps({s: "" for s in batch}, ensure_ascii=False)}]}).encode()
    for attempt in range(4):
        try:
            req = urllib.request.Request(f"{BASE}/chat/completions", data=body,
                headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=180) as r:
                out = json.loads(json.loads(r.read())["choices"][0]["message"]["content"])
            return out if isinstance(out, dict) else {}
        except Exception as e:
            print(f"  retry {lang} ({e})", flush=True); time.sleep(5 * (attempt + 1))
    return {}

PH = re.compile(r"\{\w+\}")
def good(en, tr):
    return isinstance(tr, str) and tr.strip() and sorted(PH.findall(en)) == sorted(PH.findall(tr)) and len(tr) < max(40, len(en) * 4)

def fill(code, strings):
    path = f"{DIR}/app-{code}.json"
    d = json.load(open(path, encoding="utf-8"))
    missing = [s for s in strings if s not in d]
    if not missing: return code, 0
    added = 0
    for i in range(0, len(missing), 60):
        batch = missing[i:i + 60]
        out = ask(LANGS[code], batch)
        for en in batch:
            tr = out.get(en)
            if good(en, tr): d[en] = tr.strip() if en == en.strip() else tr; added += 1
    with open(path, "w", encoding="utf-8") as f:
        f.write(json.dumps(d, ensure_ascii=False, indent=0, sort_keys=True) + "\n")
    return code, added

strings = json.load(open(sys.argv[1], encoding="utf-8"))
codes = [c for c in LANGS if (not ONLY or c in ONLY) and os.path.exists(f"{DIR}/app-{c}.json")]
with cf.ThreadPoolExecutor(max_workers=6) as ex:
    for code, n in ex.map(lambda c: fill(c, strings), codes):
        print(f"{code}: +{n}", flush=True)
