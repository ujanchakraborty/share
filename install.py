"""Adds a privately shared skill to Claude Code, or every skill behind a link that holds several.

    python install.py "<the full link, including everything after the #>"

What it does: downloads the encrypted package, checks its signature, decrypts it on this computer, and puts one folder
per skill into ~/.claude/skills. An older copy is moved to ~/.claude/skills-backup first. It runs nothing from the package,
installs no programs, and sends nothing anywhere: the part after the # never leaves this computer.
Only the Python standard library is needed. Another skills folder: --dir <folder>
Only some skills of a link that holds several: --only name,name
"""
import argparse, base64, hashlib, hmac, importlib.util, io, json, os, pathlib, re, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.request, zipfile

ap = argparse.ArgumentParser(); ap.add_argument("link"); ap.add_argument("--dir", default="~/.claude/skills"); ap.add_argument("--only", default=""); a = ap.parse_args()
for s in (sys.stdout, sys.stderr):
    if hasattr(s, "reconfigure"): s.reconfigure(encoding="utf-8", errors="replace")


def stop(msg): raise SystemExit("Not installed: " + msg)


m = re.fullmatch(r"(https://[^\s#?]+|http://(?:localhost|127\.0\.0\.1)(?::\d+)?/[^\s#?]*?)/([a-z0-9]{16})/?(?:index\.html)?#([A-Za-z0-9]{43})", a.link.strip().strip("<>\"'"))
if not m: stop("the link is not complete. Copy it again with everything after the #, and put it in quotes.")
BASE, LINK_ID, LINK_SECRET = m.groups()


def fetch(name, sid):
    url = f"{BASE}/{sid}/{name}"
    try: return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "skill-installer", "Cache-Control": "no-cache"}), timeout=120).read()
    except urllib.error.HTTPError as e: stop("this link was replaced or removed. Ask the person who sent it for a new one." if e.code == 404 else f"the server answered {e.code}. Try again later.")
    except urllib.error.URLError as e:
        r = subprocess.run(["curl", "-fsSL", "-m", "120", url], capture_output=True) if shutil.which("curl") else None      # some Pythons on a Mac have no certificates
        if r and r.returncode == 0: return r.stdout
        stop(f"could not download ({e.reason}).")


def aes(key, iv, data):
    """AES-256-CBC with whatever this computer has. The signature was already checked."""
    try:
        from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
        d = Cipher(algorithms.AES(key), modes.CBC(iv)).decryptor(); out = d.update(data) + d.finalize(); return out[:-out[-1]]
    except ImportError: pass
    if shutil.which("openssl"):
        r = subprocess.run(["openssl", "enc", "-d", "-aes-256-cbc", "-K", key.hex(), "-iv", iv.hex()], input=data, capture_output=True)
        if r.returncode == 0: return r.stdout
    if shutil.which("node"):
        js = "const c=require('crypto'),e=process.env,d=c.createDecipheriv('aes-256-cbc',Buffer.from(e.SK,'hex'),Buffer.from(e.SI,'hex'));process.stdout.write(Buffer.concat([d.update(require('fs').readFileSync(0)),d.final()]))"
        r = subprocess.run(["node", "-e", js], input=data, capture_output=True, env={**os.environ, "SK": key.hex(), "SI": iv.hex()})
        if r.returncode == 0: return r.stdout
    if sys.platform == "win32":
        with tempfile.TemporaryDirectory() as t:
            x, y = os.path.join(t, "x"), os.path.join(t, "y"); open(x, "wb").write(data)
            ps = "$a=[Security.Cryptography.Aes]::Create();$a.Key=[Convert]::FromBase64String($env:SK);$a.IV=[Convert]::FromBase64String($env:SI);$b=[IO.File]::ReadAllBytes($env:SX);[IO.File]::WriteAllBytes($env:SY,$a.CreateDecryptor().TransformFinalBlock($b,0,$b.Length))"
            r = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, env={**os.environ, "SK": base64.b64encode(key).decode(), "SI": base64.b64encode(iv).decode(), "SX": x, "SY": y})
            if r.returncode == 0 and os.path.exists(y): return open(y, "rb").read()
    stop("no way to decrypt on this computer. Run: pip install cryptography, then try again.")


def unlock(name, sid, secret):
    b = fetch(name, sid); k = lambda what: hmac.new(secret.encode(), f"skill-share/1|{what}|{sid}|{name}".encode(), hashlib.sha256).digest()
    if len(b) < 68 or b[:4] != b"SKS1" or not hmac.compare_digest(hmac.new(k("mac"), b[:-32], hashlib.sha256).digest(), b[-32:]): stop("the key in this link does not fit, or the package was changed. Copy the link again.")
    return aes(k("enc"), b[4:20], b[20:-32])


home = pathlib.Path(a.dir).expanduser(); new_home = not home.exists()


def same(z, dest, name):
    """True when the installed folder already is this version. Models and caches the skill made itself do not count."""
    want = {i.filename[len(name) + 1:]: i for i in z.infolist()}; have = {p.relative_to(dest).as_posix(): p for p in dest.rglob("*") if p.is_file() and "__pycache__" not in p.parts}
    return all(k in have and have[k].read_bytes() == z.read(i) for k, i in want.items()) and all(k in want or k.endswith(".onnx") for k in have)


def install(sid, secret):
    info = json.loads(unlock("info.bin", sid, secret)); name = info["name"]; data = unlock("skill.bin", sid, secret)
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,63}", name) or name == "synced": stop("the package has an unexpected name.")
    if hashlib.sha256(data).hexdigest() != info["sha256"]: stop("the site is being updated right now. Try again in a minute.")
    home.mkdir(parents=True, exist_ok=True); dest = home / name; z = zipfile.ZipFile(io.BytesIO(data))
    if dest.is_dir() and same(z, dest, name): print(f"Already up to date: {info['title']} ({name})"); return info
    with tempfile.TemporaryDirectory(prefix=".adding-", dir=home) as t:
        root = pathlib.Path(t).resolve()
        if sum(i.file_size for i in z.infolist()) > 300e6: stop("the package is unexpectedly large.")
        for i in z.infolist():
            p = (root / i.filename).resolve()
            if "\\" in i.filename or ":" in i.filename or not i.filename.startswith(name + "/") or (root / name) not in p.parents: stop("the package contains a file outside its own folder.")
            p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(z.read(i))
        if not (root / name / "SKILL.md").is_file(): stop("the package has no SKILL.md.")
        backup = None
        if dest.exists():
            for f in dest.rglob("*.onnx"):                       # models it had already downloaded
                q = root / name / f.relative_to(dest)
                if not q.exists(): q.parent.mkdir(parents=True, exist_ok=True); shutil.copy2(f, q)
            backup = home.parent / "skills-backup" / f"{name}-{time.strftime('%Y%m%d-%H%M%S')}"; backup.parent.mkdir(parents=True, exist_ok=True); shutil.move(str(dest), str(backup))
        try: shutil.move(str(root / name), str(dest))
        except OSError:
            if backup: shutil.move(str(backup), str(dest))
            raise
    print(f"Installed: {info['title']} ({name}), {info['files']} files, version of {info['updated']}\n  in {dest}" + (f"\n  the older copy is in {backup}" if backup else ""), flush=True); return info


first = json.loads(unlock("info.bin", LINK_ID, LINK_SECRET)); done, failed = [], []
if "skills" in first:
    only = {x.strip() for x in a.only.split(",") if x.strip()}; unknown = only - {s["name"] for s in first["skills"]}
    if unknown: stop("this link has no skill called " + ", ".join(sorted(unknown)) + ".")
    for s in first["skills"]:
        if only and s["name"] not in only: continue
        try: done.append(install(s["id"], s["key"]))
        except (SystemExit, OSError) as e: failed.append(s["name"]); print(f"{s['title']}: {e}")
else: done.append(install(LINK_ID, LINK_SECRET))

mod = {"opencv-python": "cv2", "pillow": "PIL", "faster-whisper": "faster_whisper"}; miss = []; every = lambda k: list(dict.fromkeys(x for i in done for x in i["needs"][k]))
if t := [x for x in every("tools") if not shutil.which(x)]: miss.append("programs: " + ", ".join(t))
if t := [x for x in every("pip") if not importlib.util.find_spec(mod.get(x, x))]: miss.append("Python packages: pip install " + " ".join(t))
if any(i["needs"]["gemini"] for i in done) and not os.environ.get("GEMINI_API_KEYS"): miss.append("a free Gemini key for transcription, if this computer has none yet (aistudio.google.com/apikey)")
if any(i["needs"]["remotion"] for i in done): miss.append("a Remotion project with the template of the skill you use, if there is none yet")
print("Still needed on this computer:\n" + "\n".join("  - " + x for x in miss) if miss else "Nothing else is needed.")
one = done[0]["name"] if len(done) == 1 else ""
print((f"Details: {home / one / 'SETUP.md'}\nTry it: ask Claude to use {one} on a clip." if one else f"{len(done)} skills are ready. Details: SETUP.md in each skill's folder.") + (" Restart Claude Code first: these are the first skills here." if new_home else " Not in the list? Restart Claude Code."))
if failed: raise SystemExit(f"Not installed: {', '.join(failed)}. Run the same command again: finished skills are skipped.")
