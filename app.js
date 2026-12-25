"use strict";
// Everything is decrypted here, in the browser. The part of the link after # is never sent to the server.
(async () => {
  const $ = (id) => document.getElementById(id), local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  if (location.protocol === "http:" && !local) return location.replace(location.href.replace(/^http:/, "https:"));
  addEventListener("hashchange", () => location.reload());
  const m = location.pathname.match(/^(.*\/)([a-z0-9]{16})\/(?:index\.html)?$/), secret = decodeURIComponent(location.hash.slice(1)).trim(), te = new TextEncoder();
  const fail = (h, t) => { $("title").textContent = h; $("line").textContent = t; $("lock").textContent = "Locked"; $("guide").hidden = true; };
  if (!m) return;
  if (!/^[A-Za-z0-9]{43}$/.test(secret)) return fail("This link is not complete", "The part after the # is missing or cut off. Copy the whole link again, or ask the person who sent it.");
  const [, base, id] = m, link = location.origin + base + id + "/#" + secret, root = location.origin + base;
  const unlock = async (name, sid = id, key = secret) => {
    const r = await fetch(base + sid + "/" + name, { cache: "no-cache" });
    if (!r.ok) throw Error(r.status === 404 ? "gone" : "net");
    const b = new Uint8Array(await r.arrayBuffer()), main = await crypto.subtle.importKey("raw", te.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const k = (what) => crypto.subtle.sign("HMAC", main, te.encode(`skill-share/1|${what}|${sid}|${name}`));
    const mac = await crypto.subtle.importKey("raw", await k("mac"), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    if (!(await crypto.subtle.verify("HMAC", mac, b.slice(-32), b.slice(0, -32)))) throw Error("key");
    const enc = await crypto.subtle.importKey("raw", await k("enc"), "AES-CBC", false, ["decrypt"]);
    return crypto.subtle.decrypt({ name: "AES-CBC", iv: b.slice(4, 20) }, enc, b.slice(20, -32));
  };
  const why = (e) => ({ gone: ["This link was replaced", "Ask the person who sent it for the new one."], key: ["This link does not open anything", "A letter in it is probably missing or changed. Copy the whole link again."] }[e.message] || ["Could not load the skill", "Check your connection and open the link again."]);
  let s;
  try { s = JSON.parse(new TextDecoder().decode(await unlock("info.bin"))); } catch (e) { return fail(...why(e)); }
  document.title = s.title; $("title").textContent = s.title; $("line").textContent = s.line; $("lock").textContent = "Unlocked in your browser only";
  $("cmd").textContent = `python install.py "${link}"`; $("actions").hidden = false; $("needs").hidden = !!s.skills;
  const how = `download ${root}install.py and run it with Python and the full link above (keep everything after the #).`, needs = "and then lists what this computer still needs.";
  const one = (u) => `Please add this skill to my Claude Code. It is a private, encrypted skill from my team:\n${u}\n\nTo install it, ${how} It adds one folder to ~/.claude/skills ${needs}`;
  const every = `Please add these skills to my Claude Code. They are private, encrypted skills from my team:\n${link}\n\nTo install them, ${how} It adds one folder per skill to ~/.claude/skills ${needs}`;
  const el = (t, p = {}, ...kids) => { const e = Object.assign(document.createElement(t), p); e.append(...kids); return e; };
  const copy = (btn, said, text) => { btn.onclick = async () => {
    try { await navigator.clipboard.writeText(text); said.textContent = "Copied. Now paste it into Claude Code."; }
    catch { said.textContent = "Copying was blocked. Copy the full link from the address bar instead."; }
  }; };
  const saver = (btn, said, file, make) => { btn.onclick = async () => {
    btn.disabled = true; said.textContent = "Decrypting…";
    try {
      const u = URL.createObjectURL(new Blob(await make(said), { type: "application/zip" }));
      el("a", { href: u, download: file }).click(); setTimeout(() => URL.revokeObjectURL(u), 60000); said.textContent = "Saved. Unzip it into the .claude/skills folder in your home folder.";
    } catch (e) { said.textContent = why(e).join(". "); }
    btn.disabled = false;
  }; };
  // The poster is a button. The video is only downloaded and decrypted when it is pressed.
  const player = (box, k, sid, key) => {
    const t = el("span", { textContent: "Play example" }), b = el("button", { type: "button", ariaLabel: `Play the ${k.title} example` }, Object.assign(new Image(), { src: "data:image/jpeg;base64," + k.poster, alt: "" }), t); box.append(b);
    b.onclick = async () => {
      b.disabled = true; t.textContent = "Loading…";
      try {
        const v = el("video", { controls: true, playsInline: true, autoplay: true, src: URL.createObjectURL(new Blob([await unlock("preview.bin", sid, key)], { type: "video/mp4" })) });
        v.onplay = () => document.querySelectorAll("video").forEach((o) => o !== v && o.pause()); b.replaceWith(v); v.focus();
      } catch { b.disabled = false; t.textContent = "Could not load. Try again"; }
    };
  };
  const day = (d) => new Date(d + "T00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  if (s.skills) {
    // Several zips become one: the entries are copied as they are, only their positions in the list at the end move.
    const join = async (said) => {
      const parts = [], list = []; let at = 0, count = 0, size = 0, i = 0;
      for (const k of s.skills) {
        said.textContent = `Decrypting ${++i} of ${s.skills.length}…`;
        const z = new Uint8Array(await unlock("skill.bin", k.id, k.key)), d = new DataView(z.buffer), end = z.length - 22;
        if (d.getUint32(end, true) !== 0x06054b50) throw Error("zip");
        const n = d.getUint16(end + 10, true), len = d.getUint32(end + 12, true), from = d.getUint32(end + 16, true);
        for (let p = from, j = 0; j < n; j++) { d.setUint32(p + 42, d.getUint32(p + 42, true) + at, true); p += 46 + d.getUint16(p + 28, true) + d.getUint16(p + 30, true) + d.getUint16(p + 32, true); }
        parts.push(z.subarray(0, from)); list.push(z.subarray(from, from + len)); at += from; count += n; size += len;
      }
      const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, count, true); e.setUint16(10, count, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
      return [...parts, ...list, e.buffer];
    };
    const mb = s.skills.reduce((a, k) => a + k.bytes, 0) / 1e6;
    $("line").textContent = `${s.skills.length} private skills for Claude Code. Play an example, then take the one you like, or all of them at once.`;
    $("copy").textContent = "Copy message for all"; $("zip").textContent = `Download all (${mb.toFixed(0)} MB)`; copy($("copy"), $("said"), every); saver($("zip"), $("said"), "editing-skills.zip", join);
    $("step").textContent = "Copy a message above: one skill, or all of them."; $("all").hidden = false; document.body.classList.add("many");
    for (const k of s.skills) {
      const own = `${root}${k.id}/#${k.key}`, box = el("div", { className: "tile" }), said = el("p", { className: "said", role: "status" }), c = el("button", { type: "button", className: "primary", textContent: "Copy message" }), z = el("button", { type: "button", textContent: "Download" });
      if (k.preview) player(box, k, k.id, k.key);
      copy(c, said, one(own)); saver(z, said, k.name + ".zip", async () => [await unlock("skill.bin", k.id, k.key)]);
      for (const [b, w] of [[c, "Copy the message for "], [z, "Download "]]) b.ariaLabel = w + k.title;
      const li = el("li", {}, box, el("h2", { textContent: k.title }), el("p", { className: "what", textContent: k.line }), el("div", { className: "do" }, c, z), el("a", { href: own, target: "_blank", rel: "noreferrer", textContent: "Its own link", ariaLabel: `Open the page of ${k.title} alone` }), said);
      li.dataset.t = `${k.name} ${k.title} ${k.line}`.toLowerCase(); $("grid").append(li);
    }
    $("find").oninput = (e) => { const q = e.target.value.toLowerCase().trim(); let n = 0; for (const li of $("grid").children) { li.hidden = !li.dataset.t.includes(q); n += !li.hidden; } $("none").hidden = n > 0; };
    $("foot").textContent = `Updated ${day(s.updated)} · Please do not pass this link on. Anyone who has it can open every skill here.`;
    return;
  }
  copy($("copy"), $("said"), one(link)); saver($("zip"), $("said"), s.name + ".zip", async () => [await unlock("skill.bin")]);
  const n = s.needs, add = (t) => $("list").append(Object.assign(document.createElement("li"), { textContent: t })), nice = { ffmpeg: "ffmpeg", node: "Node.js 18+", "yt-dlp": "yt-dlp" };
  add("Claude Code on a computer, in the desktop app or the terminal"); add(["Python 3.10+", ...n.tools.map((t) => nice[t])].join(", "));
  if (n.pip.length) add("Python packages: " + n.pip.join(", "));
  if (n.remotion) add("A Remotion project for rendering. Claude can set it up with you.");
  if (n.gemini) add("Your own free Gemini key, for transcription");
  if (n.music) add("Your own background music. Songs are not included.");
  $("foot").textContent = `Updated ${day(s.updated)} · ${(s.bytes / 1e6).toFixed(1)} MB · Please do not pass this link on. Anyone who has it can open the skill.`;
  if (s.preview) { $("stage").hidden = false; $("stage").classList.toggle("wide", s.aspect === "16:9"); player($("stage"), s, id, secret); }
})();
