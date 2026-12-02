// Phòng 2D: a top-down pixel office where each agent and subagent walks, sits and works.
// Driven by the same agent list as the grid view: Room.init(el, {face, open}); Room.sync(list).
// Furniture: Kenney "Roguelike Indoor" pack (CC0), assets/kenney-roguelike-indoor.png, 16px tiles, 1px margin.
window.Room = (() => {
  const W = 768, H = 288, SPEED = 48, FAST = 96, G = 8, GW = W / G, GH = H / G;
  const L = 592; // pantry's left edge, right of the last desk column
  const DOOR = { x: 144, y: 304, ay: 262, key: "door" };
  const SHIRTS = ["#e9785b", "#4fa3e0", "#58c08a", "#f0b545", "#e66f9a", "#5cc6c6", "#8b8fe8"];
  const SUB_SHIRT = "#b493ff";
  const T = { chair: [1, 4], plantA: [16, 0], plantB: [17, 0] };

  let scene, world, face, open, petName, fmtTok, first = true, base, shown = "", claims = 0;
  const chars = new Map(), pods = [], spots = [];
  const blocked = new Uint8Array(GW * GH); // 8px walk grid: 1 = furniture/wall under a character's feet

  const djb = s => [...String(s)].reduce((h, c) => (h * 33 + c.charCodeAt(0)) >>> 0, 5381);
  const rnd = (a, b) => a + Math.random() * (b - a);

  function el(cls, x, y, w, h, z, parent = world) {
    const d = document.createElement("div");
    d.className = cls;
    d.style.left = x + "px"; d.style.top = y + "px";
    if (w != null) d.style.width = w + "px";
    if (h != null) d.style.height = h + "px";
    if (z != null) d.style.zIndex = z;
    parent.appendChild(d);
    return d;
  }
  function tile([c, r], x, y, z) {
    const d = el("sp", x, y, 16, 16, z);
    d.style.backgroundPosition = `${-c * 17}px ${-r * 17}px`;
    return d;
  }
  function block(c, r, w, h, x, y, z) {
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) tile([c + i, r + j], x + i * 16, y + j * 16, z);
  }

  // mark a furniture footprint (padded by half a body width) as not walkable
  function solid(x, y, w, h) {
    for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
      const cx = gx * G + 4, cy = gy * G + 4;
      if (cx > x - 4 && cx < x + w + 4 && cy > y - 2 && cy < y + h + 2) blocked[gy * GW + gx] = 1;
    }
  }

  function build() {
    el("floor", 8, 40, W - 16, 232, 0);
    el("carpet", 14, 46, 578, 222, 1);
    el("wall", 0, 0, W, 40, 2);
    el("base", 0, 36, W, 4, 3);
    solid(0, 0, W, 40); solid(0, 0, 8, H); solid(W - 8, 0, 8, H); solid(0, 270, 128, 18); solid(160, 270, W - 160, 18);
    for (const x of [40, 196, 352, 508, 660]) {
      const w = el("win", x, 7, 60, 22, 3);
      for (let i = 0; i < 2; i++) {
        const c = el("cloud", 0, 4 + i * 7, 14 + i * 4, 5, null, w);
        c.style.animationDelay = `${-i * 17 - x / 9}s`;
      }
    }
    scene._clock = el("clock", 582, 10, 30, 13, 3);
    el("side", 0, 0, 8, H, 4); el("side", W - 8, 0, 8, H, 4);
    el("wallb", 0, 272, 128, 16, 400); el("wallb", 160, 272, W - 160, 16, 400);
    el("mat", 128, 262, 32, 10, 1);

    // up to 12 team tables: the lead heads a round table on a rug in the team colour, two subagents flank
    // the lead behind the table, two more sit at its ends. Only tables with a team are shown, spaced evenly
    // across the office (see layout), so a few teams don't huddle in one corner.
    for (let i = 0; i < 12; i++) {
      const pod = { id: null, key: `pod${i}`, subs: [], els: [] };
      const mk = d => (pod.els.push(d), d.classList.add("pz", "off"), d);
      pod.rug = mk(el("rug", 0, 0, 108, 50));
      pod.boss = mk(el("boss", 0, 0, 20, 14));
      pod.table = mk(el("rtable", 0, 0, 60, 24));
      pod.mon = mk(el("mon", 0, 0, 12, 9));
      pod.sign = mk(el("sign", 0, 0, 88, 8));
      for (const d of [pod.rug, pod.table, pod.sign]) d.addEventListener("click", () => pod.id && open(pod.id));
      pod.main = { key: `${pod.key}m`, seat: true, pod };
      for (const [dx, back] of [[-22, 1], [22, 1], [-42, 0], [42, 0]]) {
        const chair = mk(tile(T.chair, 0, 0)), lap = mk(el("lap", 0, 0, back ? 10 : 8, 4));
        pod.subs.push({ dx, back, chair, lap, sit: !back, key: `${pod.key}s${dx}`, seat: true, pod, by: null });
      }
      pods.push(pod);
    }

    // lounge (pantry), right of the office
    for (const y of [48, 140, 236]) { tile(y === 140 ? T.plantB : T.plantA, L + 2, y, 100 + y + 16); solid(L + 2, y, 16, 16); }
    block(4, 12, 3, 1, L + 40, 40, 100 + 56);        // kitchen counter = coffee bar
    el("cup", L + 68, 41, 5, 5, 100 + 57);
    block(23, 11, 2, 2, L + 40, 94, 100 + 126);      // orange sofa
    block(23, 15, 2, 2, L + 88, 94, 100 + 126);      // green sofa
    block(16, 15, 3, 1, L + 40, 228, 2);             // runner rug (walkable)
    block(3, 0, 2, 1, L + 64, 176, 100 + 192);       // oval coffee table
    tile([2, 2], L + 46, 176, 100 + 190); tile([3, 2], L + 98, 176, 100 + 190);
    block(23, 8, 2, 2, L + 116, 208, 100 + 240);     // piano
    for (const [x, y] of [[L + 148, 44], [L + 148, 160], [L + 148, 252]]) { tile(y === 160 ? T.plantA : T.plantB, x, y, 100 + y + 16); solid(x, y, 16, 16); }
    solid(L + 40, 40, 48, 16); solid(L + 40, 94, 80, 32); solid(L + 46, 176, 68, 16); solid(L + 116, 208, 32, 32);
    base = blocked.slice(); // fixed furniture; layout() adds the tables in use on top
    const S = (x, y, o = {}) => spots.push({ x: L + x, y, ay: o.ay ?? y, sit: o.sit, z: o.z, key: `l${spots.length}`, by: null });
    for (const x of [48, 64, 96, 112]) S(x, 116, { sit: 1, ay: 140, z: 100 + 130 });
    S(54, 192, { sit: 1, ay: 214, z: 100 + 195 }); S(106, 192, { sit: 1, ay: 214, z: 100 + 195 });
    S(52, 66); S(76, 66); S(100, 66); S(132, 256); S(30, 150); S(136, 140); S(32, 250); S(80, 258);
  }

  // ---- characters -------------------------------------------------------
  function head(seed) {
    const cv = document.createElement("canvas");
    cv.width = cv.height = 18; cv.className = "hd";
    const img = new Image();
    img.onload = () => cv.getContext("2d").drawImage(img, 0, 0, 18, 18);
    img.src = "data:image/svg+xml;charset=utf-8," +
      encodeURIComponent(face(seed).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" '));
    return cv;
  }
  function create(id, seed, sub, parentId) {
    const e = document.createElement("div");
    e.className = "ch" + (sub ? " isub" : " lead");
    e.style.setProperty("--shirt", sub ? SUB_SHIRT : SHIRTS[djb(seed) % SHIRTS.length]);
    e.innerHTML = '<div class="bd"><div class="sc"><i class="sh"></i><i class="lg l1"></i><i class="lg l2"></i>' +
      '<i class="tor"></i><i class="ar a1"></i><i class="ar a2"></i></div></div><div class="bub"></div><div class="tag"></div><div class="nm"></div>';
    e.querySelector(".sc").appendChild(head(seed));
    e.querySelector(".tag").textContent = (sub ? "" : "★ ") + petName(seed);
    e.addEventListener("click", () => open(parentId || id));
    world.appendChild(e);
    const c = { id, seed, e, sub, parentId, x: DOOR.x, y: DOOR.y, goal: null, at: null, q: [] };
    chars.set(id, c);
    place(c);
    return c;
  }
  function place(c, ms) {
    c.e.style.transition = ms ? `transform ${ms}ms linear` : "none";
    c.e.style.transform = `translate(${c.x - 8}px,${c.y - 24}px)`;
  }
  function zOf(c) { c.e.style.zIndex = c.at && c.goal?.z ? c.goal.z : 100 + Math.round(c.y); }
  function current(c) {
    const m = getComputedStyle(c.e).transform;
    if (m && m !== "none") { const v = m.match(/-?[\d.]+/g).map(Number); c.x = v[4] + 8; c.y = v[5] + 24; }
  }
  // BFS on the walk grid from a's approach point to b's, then straighten with line-of-sight checks
  const cell = (x, y) => Math.min(GH - 1, Math.max(0, Math.floor(y / G))) * GW + Math.min(GW - 1, Math.max(0, Math.floor(x / G)));
  const clear = (p, q) => {
    const n = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y));
    for (let i = 1; i < n; i++) if (blocked[cell(p.x + (q.x - p.x) * i / n, p.y + (q.y - p.y) * i / n)]) return false;
    return true;
  };
  function path(p, q) {
    const s = cell(p.x, p.y), t = cell(q.x, q.y), prev = new Int32Array(GW * GH).fill(-1);
    prev[s] = s;
    for (let queue = [s], i = 0; i < queue.length && prev[t] < 0; i++) {
      const u = queue[i], ux = u % GW, uy = (u / GW) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const x = ux + dx, y = uy + dy, v = y * GW + x;
        if (x < 0 || y < 0 || x >= GW || y >= GH || prev[v] >= 0) continue;
        // a start inside furniture may walk out of it; nothing else may walk in or cut a corner
        if (v !== t && blocked[v] && !blocked[u]) continue;
        if (dx && dy && (blocked[uy * GW + x] || blocked[y * GW + ux]) && !blocked[u]) continue;
        prev[v] = u; queue.push(v);
      }
    }
    if (prev[t] < 0) return [q]; // unreachable: walk straight rather than freeze
    const pts = [q];
    for (let v = prev[t]; v !== s; v = prev[v]) pts.unshift({ x: (v % GW) * G + 4, y: ((v / GW) | 0) * G + 4 });
    pts.unshift(p);
    const out = [];
    for (let i = 0; i < pts.length - 1;) {
      let j = pts.length - 1;
      while (j > i + 1 && !clear(pts[i], pts[j])) j--;
      out.push(pts[j]); i = j;
    }
    return out;
  }
  function route(a, b) {
    const start = { x: a.x, y: a.ay ?? a.y };
    return [start, ...path(start, { x: b.x, y: b.ay }), { x: b.x, y: b.y }];
  }
  function step(c) {
    clearTimeout(c.t);
    const p = c.q.shift();
    if (!p) { c.e.classList.remove("walk", "run"); c.at = c.goal.key; zOf(c); look(c); c.onArrive?.(); return; }
    const d = Math.hypot(p.x - c.x, p.y - c.y);
    if (d < 0.5) return step(c);
    c.e.classList.add("walk");
    c.e.classList.toggle("left", p.x < c.x - 0.5);
    c.e.style.zIndex = 100 + Math.round(Math.max(c.y, p.y));
    // stroll at normal pace inside the pantry, hurry everywhere else (office, door)
    const run = !(c.x >= L && p.x >= L);
    c.e.classList.toggle("run", run);
    const ms = (d / (run ? FAST : SPEED)) * 1000;
    c.x = p.x; c.y = p.y; place(c, ms);
    c.t = setTimeout(() => step(c), ms);
  }
  function go(c, goal, onArrive, instant) {
    if (c.goal?.key === goal.key) return;
    if (c.goal && c.goal !== goal && c.goal.by === c.id) c.goal.by = null; // free the previous spot
    // newcomers start at the door; a walk cut short resumes from where the character really is
    const from = !c.goal ? DOOR : c.at ? { ...c.goal } : (current(c), { x: c.x, y: c.y });
    c.goal = goal; c.at = null; c.onArrive = onArrive;
    c.e.classList.remove("sit", "type", "wait");
    clearTimeout(c.wander);
    if (instant) { c.x = goal.x; c.y = goal.y; place(c); c.q = []; return step(c); }
    c.q = route(from, goal);
    step(c);
  }

  // ---- what each character should be doing -----------------------------
  function freeSpot(id) {
    const free = spots.filter(s => !s.by || s.by === id);
    const s = free[Math.floor(Math.random() * free.length)] || spots[0];
    s.by = id;
    return s;
  }
  function stroll(c) {
    for (let i = 0; i < 30; i++) {
      const x = rnd(L + 8, W - 16), y = rnd(56, 260);
      if (!blocked[cell(x, y)]) return { x: Math.round(x), y: Math.round(y), ay: Math.round(y), key: `walk-${c.id}-${Date.now()}` };
    }
    return freeSpot(c.id);
  }
  function wander(c) {
    clearTimeout(c.wander);
    c.wander = setTimeout(() => {
      if (c.mode !== "lounge" || !c.at) return;
      // mostly stroll to a random open floor cell in the pantry, sometimes take a seat or a spot at the bar
      const s = Math.random() < 0.65 ? stroll(c) : freeSpot(c.id);
      if (s === c.goal) return wander(c); // drew the spot it already stands on
      go(c, s, () => wander(c));
    }, c.goal?.sit ? rnd(6000, 12000) : rnd(1500, 4500));
  }
  function free(c) {
    if (c.pod && !c.sub) {
      c.pod.id = null; c.pod.sign.textContent = c.pod.sign.title = ""; c.pod.mon.classList.remove("on");
      c.pod.rug.classList.remove("wait", "idle");
    }
    if (c.seat) { c.seat.by = null; c.seat.lap?.classList.remove("on"); }
    c.pod = c.seat = null;
  }
  // a finished subagent relaxes in the pantry while its parent is still around; no free spot -> it goes home
  function rest(c) {
    if (c.mode === "lounge" || c.mode === "leave") return;
    if (!spots.some(s => !s.by)) return leave(c);
    c.mode = "lounge";
    free(c);
    bubble(c, "✓ Xong", "done"); c.e.classList.add("cheer");
    c.byeT = setTimeout(() => { c.e.classList.remove("cheer"); go(c, freeSpot(c.id), () => wander(c)); }, 1400);
  }
  function leave(c) {
    if (c.mode === "leave") return;
    const working = c.mode === "desk";
    c.mode = "leave";
    free(c);
    clearTimeout(c.byeT);
    const bye = () => { c.e.classList.remove("cheer"); go(c, DOOR, () => { c.e.remove(); chars.delete(c.id); }); };
    if (c.sub && c.at && working) { bubble(c, "✓ Xong", "done"); c.e.classList.add("cheer"); c.byeT = setTimeout(bye, 1400); }
    else bye();
  }
  const ICON = { Read: "📖", Edit: "✏️", MultiEdit: "✏️", Write: "📝", NotebookEdit: "📓", Bash: "⚙️", Grep: "🔍", Glob: "🔍",
    WebFetch: "🌐", WebSearch: "🌐", Agent: "🤖", Task: "🤖", TodoWrite: "📋", Skill: "🧩", SubagentHandback: "📨" };
  const icon = act => ICON[(act || "").split(" · ")[0]] || (/suy nghĩ/.test(act || "") ? "💭" : "💬");
  function short(act) {
    if (!act) return "";
    const [tool, ...rest] = act.split(" · ");
    if (!rest.length) return (/suy nghĩ/.test(tool) ? "💭 " : "") + tool.slice(0, 24);
    let r = rest.join(" · ");
    if (!/\s/.test(r) && r.includes("/")) r = r.split("/").filter(Boolean).pop();
    return `${ICON[tool] || tool} ${r}`.slice(0, 26);
  }
  function bubble(c, text, cls = "") {
    const b = c.e.querySelector(".bub");
    if (b.textContent !== text) b.textContent = text;
    b.className = "bub " + cls;
  }
  function look(c) {
    const a = c.data || {};
    const seated = c.at && c.goal?.seat;
    const working = c.sub || a.status === "working";
    c.e.classList.toggle("sit", !!(c.at && c.goal?.sit));
    c.e.classList.toggle("type", !!(seated && working));
    c.e.classList.toggle("wait", !!(seated && a.status === "waiting"));
    c.typing = !!(seated && working);
    if (c.sub) c.seat?.lap?.classList.toggle("on", !!seated);
    else if (c.pod && c.pod.id === c.id) {
      c.pod.mon.classList.toggle("on", !!(seated && working));
      // the rug tells the team's state at a glance: pulsing orange = needs approval, dim = idle
      c.pod.rug.classList.toggle("wait", a.status === "waiting");
      c.pod.rug.classList.toggle("idle", a.status === "idle");
    }
    if (c.mode === "leave") return;
    if (a.status === "waiting") bubble(c, "✋ Cần duyệt", "warn");
    else if (c.mode === "lounge") bubble(c, c.sip ? "☕" : "", "soft");
    // subagents sit close together around the table, so they get an icon only; the full text is in the modal
    // a subagent's name tag is often hidden by the table, so its nickname rides in the bubble
    else if (c.sub) bubble(c, `${petName(c.seed).split(" ").pop()} ${c.at ? icon(c.data?.act) : "👋"}`, "subb");
    else bubble(c, a.subs?.length && /^Chờ/.test(a.act) ? `⏳ chờ ${a.subs.length} subagent` : short(a.act));
  }

  // ---- team tables: evenly spaced, only the ones in use --------------------
  // office floor (the carpet) and one table's footprint: rug width x (lead's head .. sign) height
  const OX = 14, OW = L - OX, OY = 46, OH = 216, TW = 108, TH = 62;
  const COLS = [1, 1, 2, 3, 2, 3, 3, 4, 4, 3, 4, 4, 4]; // columns for n tables: 4 -> 2x2, 5-6 -> 3x2, 9 -> 3x3
  function placePod(p, cx, top, snap) {
    const at = (d, x, y, z) => { d.style.left = x + "px"; d.style.top = y + "px"; d.style.zIndex = z; };
    const zT = 100 + top + 10;
    if (snap) for (const d of p.els) d.style.transition = "none"; // a table that appears fades in place, never slides
    at(p.rug, cx - 54, top - 20, 2);
    at(p.boss, cx - 10, top - 12, 100 + top + 2);
    at(p.table, cx - 30, top - 2, zT);
    at(p.mon, cx + 5, top - 3, zT + 1);
    at(p.sign, cx - 44, top + 24, zT + 2);
    Object.assign(p.main, { x: cx, y: top + 4, ay: top - 12 });
    for (const s of p.subs) {
      const x = cx + s.dx, y = s.back ? top + 3 : top + 13;
      at(s.chair, x - 8, s.back ? top - 9 : top - 1, s.back ? 100 + top : 100 + top + 8);
      at(s.lap, s.back ? x - 5 : s.dx < 0 ? cx - 29 : cx + 21, s.back ? top + 1 : top + 8, zT + 1);
      Object.assign(s, { x, y, ay: s.back ? top - 12 : y });
    }
    Object.assign(p, { cx, top, x0: cx - 48, ay: top - 12, rect: [cx - 32, top - 9, 64, 31] }); // rect: table + chairs behind it
    if (snap) { void p.rug.offsetWidth; for (const d of p.els) d.style.transition = ""; }
  }
  // a character whose seat just moved walks over to the seat's new place
  function retarget(c, from) {
    clearTimeout(c.t); clearTimeout(c.wander);
    c.at = null;
    c.e.classList.remove("sit", "type", "wait");
    c.q = route(from, c.goal);
    step(c);
  }
  // equal gaps between tables and to the walls; a short last row is centred on the same spacing
  function layout() {
    const act = pods.filter(p => p.id).sort((a, b) => a.since - b.since);
    const key = act.map(p => p.key).join();
    if (key === shown) return;
    shown = key;
    const n = act.length, cols = COLS[n] || 4, rows = Math.ceil(n / cols) || 1;
    const gx = (OW - cols * TW) / (cols + 1), gy = (OH - rows * TH) / (rows + 1);
    const moves = [];
    act.forEach((p, i) => {
      const r = Math.floor(i / cols), c = i % cols, inRow = Math.min(cols, n - r * cols);
      const cx = Math.round(OX + gx + TW / 2 + (c + (cols - inRow) / 2) * (TW + gx));
      const top = Math.round(OY + gy + 28 + r * (TH + gy));
      if (p.cx !== cx || p.top !== top) moves.push([p, cx, top]);
    });
    // remember where everyone heading for a moving table is, before its seats move
    const from = new Map();
    for (const c of chars.values()) {
      if (!c.goal?.seat || !moves.some(([p]) => p === c.goal.pod)) continue;
      from.set(c, c.at ? { x: c.goal.x, y: c.goal.y, ay: c.goal.ay } : (current(c), { x: c.x, y: c.y }));
    }
    for (const [p, cx, top] of moves) placePod(p, cx, top, p.rug.classList.contains("off"));
    for (const p of pods) for (const d of p.els) d.classList.toggle("off", !p.id);
    blocked.set(base);
    for (const p of act) solid(...p.rect);
    for (const [c, f] of from) retarget(c, f);
  }

  // label the team's table with its project and tokens spent (branch in the tooltip),
  // and paint its rug and sign in the lead's shirt colour
  function setSign(pod, a, color) {
    const sign = pod.sign, tok = fmtTok(a.tok);
    const text = [a.name, a.branch, tok && `${tok} token`].filter(Boolean).join(" · ");
    if (sign.title === text) return;
    sign.title = text;
    const span = (tag, t) => Object.assign(document.createElement(tag), { textContent: t });
    sign.replaceChildren(span("span", a.name), ...(tok ? [span("i", tok)] : []));
    for (const e of [sign, pod.rug]) e.style.setProperty("--shirt", color);
  }

  function sync(list) {
    const seen = new Set(), live = list.filter(a => a.status !== "offline");
    // claim tables first, so the layout settles (and blocks the walk grid) before anyone routes
    for (const a of live) {
      const c = chars.get(a.id) || create(a.id, a.id || a.name, false);
      if (c.pod) continue;
      c.pod = pods.find(p => p.id === a.id) || pods.find(p => !p.id);
      if (c.pod) { c.pod.id = a.id; c.pod.since = ++claims; } // new tables join the end of the layout
    }
    layout();
    for (const a of live) {
      seen.add(a.id);
      const c = chars.get(a.id);
      if (c.mode === "leave") { clearTimeout(c.byeT); c.mode = null; } // came back before reaching the door
      c.data = a;
      c.e.querySelector(".nm").textContent = `${petName(a.id || a.name)} · ${a.name}`;
      if (c.pod) setSign(c.pod, a, c.e.style.getPropertyValue("--shirt"));
      const atDesk = a.status === "working" || a.status === "waiting";
      if (atDesk && c.pod) { c.mode = "desk"; go(c, c.pod.main, null, first); }
      else if (c.mode !== "lounge" || !c.goal) { c.mode = "lounge"; go(c, freeSpot(c.id), () => wander(c), first); }
      look(c);

      for (const x of a.subs || []) {
        const id = `${a.id}/${x.id}`;
        seen.add(id);
        let s = chars.get(id);
        if (!s) s = create(id, x.id || x.name, true, a.id);
        if (s.mode !== "desk") { clearTimeout(s.byeT); s.e.classList.remove("cheer"); s.mode = null; }
        s.data = x;
        s.e.querySelector(".nm").textContent = `${petName(x.id || x.name)} · ${x.name}${x.desc ? ": " + x.desc : ""}`;
        if (!s.seat) {
          s.seat = c.pod?.subs.find(q => !q.by) || null;
          if (s.seat) s.seat.by = id;
        }
        s.mode = "desk";
        const standX = (c.pod ? c.pod.x0 + 8 : 340) + (djb(id) % 6) * 16;
        go(s, s.seat || { x: standX, y: c.pod ? c.pod.ay : 230, ay: c.pod ? c.pod.ay : 230, key: `stand-${id}-${standX}` }, null, first);
        look(s);
      }
    }
    for (const c of chars.values()) if (!seen.has(c.id)) c.sub && seen.has(c.parentId) ? rest(c) : leave(c);
    layout(); // tables of teams that just left close up
    first = false;
  }

  // ambient life: code glyphs over busy desks, coffee sips in the lounge, the wall clock
  function ambient() {
    for (const c of chars.values()) {
      if (c.typing && Math.random() < (c.sub ? 0.15 : 0.45)) {
        const f = el("fx", c.x - 6 + rnd(0, 10), c.y - 30, null, null, 900);
        f.textContent = ["</>", "{ }", "01", "#", "=>", "✓"][Math.floor(rnd(0, 6))];
        if (c.sub) f.classList.add("fxs");
        setTimeout(() => f.remove(), 1700);
      }
      if (c.mode === "lounge" && c.at && !c.sip && Math.random() < 0.04) {
        c.sip = true; look(c); setTimeout(() => { c.sip = false; look(c); }, 2500);
      }
    }
  }
  function clock() {
    const d = new Date();
    scene._clock.textContent = d.toTimeString().slice(0, 5);
    scene.classList.toggle("night", d.getHours() >= 18 || d.getHours() < 6);
  }

  function init(container, opts) {
    face = opts.face; open = opts.open; petName = opts.name; fmtTok = opts.tok;
    scene = container;
    world = el("world", 0, 0, W, H, null, scene);
    build();
    const fit = () => { world.style.transform = `scale(${scene.clientWidth / W})`; };
    new ResizeObserver(fit).observe(scene);
    fit(); clock();
    setInterval(ambient, 700);
    setInterval(clock, 20000);
  }
  return { init, sync };
})();
