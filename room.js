// Phòng 2D: a top-down pixel office where each agent and subagent walks, sits and works.
// Driven by the same agent list as the grid view: Room.init(el, {face, open}); Room.sync(list).
// Furniture: Kenney "Roguelike Indoor" pack (CC0), assets/kenney-roguelike-indoor.png, 16px tiles, 1px margin.
window.Room = (() => {
  const W = 480, H = 288, SPEED = 48;
  const DOOR = { x: 144, y: 304, ay: 262, key: "door" };
  const CORRIDORS = [144, 312];
  const SHIRTS = ["#e9785b", "#4fa3e0", "#58c08a", "#f0b545", "#e66f9a", "#5cc6c6", "#8b8fe8"];
  const SUB_SHIRT = "#b493ff";
  const T = { desk: [[4, 4], [7, 4]], subDesk: [6, 3], chair: [1, 4], plantA: [16, 0], plantB: [17, 0] };

  let scene, world, face, open, petName, first = true;
  const chars = new Map(), pods = [], spots = [];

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

  function build() {
    el("floor", 8, 40, 464, 232, 0);
    el("carpet", 14, 46, 290, 222, 1);
    el("wall", 0, 0, W, 40, 2);
    el("base", 0, 36, W, 4, 3);
    for (const x of [40, 196, 360]) {
      const w = el("win", x, 7, 60, 22, 3);
      for (let i = 0; i < 2; i++) {
        const c = el("cloud", 0, 4 + i * 7, 14 + i * 4, 5, null, w);
        c.style.animationDelay = `${-i * 17 - x / 9}s`;
      }
    }
    scene._clock = el("clock", 294, 10, 30, 13, 3);
    el("side", 0, 0, 8, H, 4); el("side", W - 8, 0, 8, H, 4);
    el("wallb", 0, 272, 128, 16, 400); el("wallb", 160, 272, 320, 16, 400);
    el("mat", 128, 262, 32, 10, 1);

    // two columns x three rows of pods: [sub][sub][ MAIN ][sub][sub]
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
      const x0 = 24 + c * 144, top = 64 + r * 72, zDesk = 100 + top + 16;
      const pod = { id: null, x0, top, ay: top - 12, subs: [] };
      pod.main = { x: x0 + 48, y: top + 4, ay: top - 12, key: `pod${r}${c}`, seat: true };
      tile(T.chair, x0 + 40, top - 9, 100 + top);
      tile(T.desk[0], x0 + 32, top, zDesk); tile(T.desk[1], x0 + 48, top, zDesk);
      pod.mon = el("mon", x0 + 51, top - 4, 12, 9, zDesk + 1);
      pod.plate = el("plate", x0 + 33, top + 10, 30, 5, zDesk + 2);
      for (const dx of [0, 16, 64, 80]) {
        tile(T.chair, x0 + dx, top - 9, 100 + top);
        tile(T.subDesk, x0 + dx, top, zDesk);
        const lap = el("lap", x0 + dx + 3, top + 2, 10, 4, zDesk + 1);
        pod.subs.push({ x: x0 + dx + 8, y: top + 4, ay: top - 12, key: `pod${r}${c}s${dx}`, seat: true, lap, by: null });
      }
      pods.push(pod);
    }

    // lounge
    for (const y of [48, 140, 236]) tile(y === 140 ? T.plantB : T.plantA, 306, y, 100 + y + 16);
    block(4, 12, 3, 1, 344, 40, 100 + 56);        // kitchen counter = coffee bar
    el("cup", 372, 41, 5, 5, 100 + 57);
    block(23, 11, 2, 2, 344, 94, 100 + 126);      // orange sofa
    block(23, 15, 2, 2, 392, 94, 100 + 126);      // green sofa
    block(16, 15, 3, 1, 344, 228, 2);             // runner rug
    block(3, 0, 2, 1, 368, 176, 100 + 192);       // oval coffee table
    tile([2, 2], 350, 176, 100 + 190); tile([3, 2], 402, 176, 100 + 190);
    block(23, 8, 2, 2, 420, 208, 100 + 240);      // piano
    tile(T.plantB, 452, 44, 100 + 60); tile(T.plantA, 452, 160, 100 + 176); tile(T.plantB, 452, 252, 100 + 268);
    const S = (x, y, o = {}) => spots.push({ x, y, ay: o.ay ?? y, sit: o.sit, z: o.z, key: `l${spots.length}`, by: null });
    for (const x of [352, 368, 400, 416]) S(x, 116, { sit: 1, ay: 140, z: 100 + 130 });
    S(358, 192, { sit: 1, ay: 214, z: 100 + 195 }); S(410, 192, { sit: 1, ay: 214, z: 100 + 195 });
    S(356, 66); S(380, 66); S(404, 66); S(436, 256); S(334, 150); S(440, 140); S(336, 250); S(384, 258);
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
    e.className = "ch" + (sub ? " isub" : "");
    e.style.setProperty("--shirt", sub ? SUB_SHIRT : SHIRTS[djb(seed) % SHIRTS.length]);
    e.innerHTML = '<div class="bd"><div class="sc"><i class="sh"></i><i class="lg l1"></i><i class="lg l2"></i>' +
      '<i class="tor"></i><i class="ar a1"></i><i class="ar a2"></i></div></div><div class="bub"></div><div class="tag"></div><div class="nm"></div>';
    e.querySelector(".sc").appendChild(head(seed));
    e.querySelector(".tag").textContent = petName(seed);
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
  function route(a, b) {
    const zone = p => (p.x > 312 ? "L" : "W");
    if (zone(a) === "L" && zone(b) === "L") return [{ x: b.x, y: b.ay }, { x: b.x, y: b.y }];
    const cx = CORRIDORS.reduce((best, k) => (Math.abs(a.x - k) + Math.abs(b.x - k) < Math.abs(a.x - best) + Math.abs(b.x - best) ? k : best));
    const pts = [{ x: a.x, y: a.ay ?? a.y }];
    if ((a.ay ?? a.y) !== b.ay) pts.push({ x: cx, y: a.ay ?? a.y }, { x: cx, y: b.ay });
    pts.push({ x: b.x, y: b.ay }, { x: b.x, y: b.y });
    return pts;
  }
  function step(c) {
    clearTimeout(c.t);
    const p = c.q.shift();
    if (!p) { c.e.classList.remove("walk"); c.at = c.goal.key; zOf(c); look(c); c.onArrive?.(); return; }
    const d = Math.hypot(p.x - c.x, p.y - c.y);
    if (d < 0.5) return step(c);
    c.e.classList.add("walk");
    c.e.classList.toggle("left", p.x < c.x - 0.5);
    c.e.style.zIndex = 100 + Math.round(Math.max(c.y, p.y));
    const ms = (d / SPEED) * 1000;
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
  function wander(c) {
    clearTimeout(c.wander);
    c.wander = setTimeout(() => {
      if (c.mode !== "lounge" || !c.at) return;
      const s = freeSpot(c.id);
      if (s === c.goal) return wander(c); // drew the spot it already stands on
      go(c, s, () => wander(c));
    }, rnd(7000, 15000));
  }
  function leave(c) {
    if (c.mode === "leave") return;
    c.mode = "leave";
    if (c.pod && !c.sub) { c.pod.id = null; c.pod.plate.textContent = ""; c.pod.mon.classList.remove("on"); }
    if (c.seat) { c.seat.by = null; c.seat.lap?.classList.remove("on"); }
    c.pod = c.seat = null;
    const bye = () => { c.e.classList.remove("cheer"); go(c, DOOR, () => { c.e.remove(); chars.delete(c.id); }); };
    if (c.sub && c.at) { bubble(c, "✓ Xong", "done"); c.e.classList.add("cheer"); c.byeT = setTimeout(bye, 1400); }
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
    else if (c.pod && c.pod.id === c.id) c.pod.mon.classList.toggle("on", !!(seated && working));
    if (c.mode === "leave") return;
    if (a.status === "waiting") bubble(c, "✋ Cần duyệt", "warn");
    else if (c.mode === "lounge") bubble(c, c.sip ? "☕" : "", "soft");
    // subagents sit five to a pod, so they get an icon only; the full text is in the modal
    // a seated subagent's name tag is hidden by its desk, so its nickname rides in the bubble
    else if (c.sub) bubble(c, `${petName(c.seed).split(" ").pop()} ${c.at ? icon(c.data?.act) : "👋"}`, "subb");
    else bubble(c, a.subs?.length && /^Chờ/.test(a.act) ? `⏳ chờ ${a.subs.length} subagent` : short(a.act));
  }

  function sync(list) {
    const seen = new Set();
    for (const a of list) {
      if (a.status === "offline") continue;
      seen.add(a.id);
      let c = chars.get(a.id);
      if (!c) c = create(a.id, a.id || a.name, false);
      if (c.mode === "leave") { clearTimeout(c.byeT); c.mode = null; } // came back before reaching the door
      c.data = a;
      c.e.querySelector(".nm").textContent = `${petName(a.id || a.name)} · ${a.name}`;
      if (!c.pod) {
        c.pod = pods.find(p => p.id === a.id) || pods.find(p => !p.id);
        if (c.pod) c.pod.id = a.id;
      }
      if (c.pod) c.pod.plate.textContent = petName(a.id || a.name);
      const atDesk = a.status === "working" || a.status === "waiting";
      if (atDesk && c.pod) { c.mode = "desk"; go(c, c.pod.main, null, first); }
      else if (c.mode !== "lounge" || !c.goal) { c.mode = "lounge"; go(c, freeSpot(c.id), () => wander(c), first); }
      look(c);

      for (const x of a.subs || []) {
        const id = `${a.id}/${x.id}`;
        seen.add(id);
        let s = chars.get(id);
        if (!s) s = create(id, x.id || x.name, true, a.id);
        if (s.mode === "leave") { clearTimeout(s.byeT); s.mode = null; }
        s.data = x;
        s.e.querySelector(".nm").textContent = `${petName(x.id || x.name)} · ${x.name}${x.desc ? ": " + x.desc : ""}`;
        if (!s.seat) {
          s.seat = c.pod?.subs.find(q => !q.by) || null;
          if (s.seat) s.seat.by = id;
        }
        s.mode = "desk";
        const standX = (c.pod ? c.pod.x0 + 8 : 340) + (djb(id) % 6) * 16;
        go(s, s.seat || { x: standX, y: c.pod ? c.pod.ay : 230, ay: c.pod ? c.pod.ay : 230, key: `stand-${id}` }, null, first);
        look(s);
      }
    }
    for (const c of chars.values()) if (!seen.has(c.id)) leave(c);
    first = false;
  }

  // ambient life: code glyphs over busy desks, coffee sips in the lounge, the wall clock
  function ambient() {
    for (const c of chars.values()) {
      if (c.typing && Math.random() < 0.45) {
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
    face = opts.face; open = opts.open; petName = opts.name;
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
