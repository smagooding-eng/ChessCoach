# Collect on-screen English strings from the app's TSX (JSX text, and quoted strings
# used as labels / titles / placeholders / messages). Heuristic. Skips admin and the
# video studio (only the owner sees those). Writes a JSON list to argv[2].
import re, os, json, sys
root = sys.argv[1]
out = set()
JSX_TEXT = re.compile(r'>\s*([^<>{}\n][^<>{}]*?[A-Za-z][^<>{}]*?)\s*<')
QUOTED = re.compile(r"""(?<![\w.])(['"])((?:(?!\1)[^\\\n]|\\.){2,200}?)\1""")
TPL = re.compile(r'`([^`$\\]{2,200})`')
def ok(s):
    s = re.sub(r'\s+', ' ', s).strip()
    if len(s) < 2 or not re.search(r'[A-Za-z]{2}', s): return None
    if re.search(r'^[a-z0-9_\-./:#?=&@]+$', s): return None  # ids, classes, paths
    if re.search(r'(^|\s)(rounded|flex|grid|px-|py-|text-\[|bg-|w-|h-|mt-|mb-|gap-|items-|justify-|font-|border|shadow|absolute|relative|inset)', s): return None
    if re.search(r'[;{}]|=>|===|\?\?|\? \(|\b(const|return|function|import|null|undefined)\b', s): return None
    if re.match(r'[):=}\]|&]', s) or s.endswith(('(', '&&', '||')): return None
    s = s.replace("\\'", "'")
    if re.search(r'\d(px|rem|em|ms|deg)\b|rgba?\(|#[0-9a-fA-F]{3,8}\b|var\(--|\b(solid|dashed)\b|cubic-bezier', s): return None  # CSS values
    if s.startswith(('http', '/', '#', 'var(', 'rgba', 'linear-gradient', 'M ', 'M0')): return None
    if not re.search(r'[A-Z]', s) and ' ' not in s: return None
    return s
for dp, dn, fn in os.walk(root):
    if any(x in dp for x in ('locales', 'node_modules', '/admin', '/studio')): continue
    for f in fn:
        if not f.endswith('.tsx') or f.startswith('Admin') or f.startswith('Studio'): continue
        src = open(os.path.join(dp, f), encoding='utf-8').read()
        src = re.sub(r'/\*.*?\*/', '', src, flags=re.S); src = re.sub(r'(?m)^\s*//.*$', '', src)
        for m in JSX_TEXT.finditer(src):
            s = ok(m.group(1)); 
            if s: out.add(s)
        for m in QUOTED.finditer(src):
            line_start = src.rfind('\n', 0, m.start()) + 1
            line = src[line_start:src.find('\n', m.end())]
            if re.search(r'^\s*import\b|from\s|apiFetch|fetch\(|localStorage|navigate\(|href=|src=|key=|\.get\(|\.set|console\.|track', line) and not re.search(r'(title|label|placeholder|aria-label|alt|desc|sub|hint|text|message|body|headline|detail|eyebrow)\s*[:=]', line):
                continue
            s = ok(m.group(2))
            if s and ' ' in s and re.match(r'[A-Z0-9"\'(]', s): out.add(s)
        for m in TPL.finditer(src):
            s = ok(m.group(1))
            if s and ' ' in s and re.match(r'[A-Z]', s): out.add(s)
# Text the code builds from pieces (the scan can't see it whole): listed by hand.
extra = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'extra.json')
if os.path.exists(extra): out.update(json.load(open(extra, encoding='utf-8')))
json.dump(sorted(out), open(sys.argv[2], 'w'), ensure_ascii=False, indent=0)
print(len(out))
