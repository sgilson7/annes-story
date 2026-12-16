// The page draws what the core returns and decides nothing.
//
// The core (through the shim's Game object) describes the screen as widgets
// placed in the world: Puddleglen's own windows inside the monitor's glass,
// Anne's phone, her notes on the desk (T10). Each widget comes with its box
// as CSS percentages. The core also returns what to draw on three canvases,
// as filled polygons at a time since the last change: "room" (behind the
// keyboard), "world" (Puddleglen in the glass) and "front" (keyboard and
// hands). Every press goes back through `act`. No number here is a rule:
// sizes, times and sounds come from the core and data/.
import init, { Game } from "./pkg/tool_shim.js?v=79b5e3d88215";
import { context, renderer } from "./gl.js?v=79b5e3d88215";

const el = (id) => document.getElementById(id);
const make = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};

const FILES = {
  story: "data/story.json",
  battle: "data/battle.json",
  cast: "data/cast.json",
  cast_palette: "data/cast-palette.json",
  places: "data/places.json",
  room: "data/room.json",
  room_palette: "data/room-palette.json",
  views: "data/views.json",
  strings: "data/strings.json",
};

// the WebGL path's shaders (T13)
const SHADERS = {
  part_vert: "data/shaders/part.vert",
  part_frag: "data/shaders/part.frag",
  glass_vert: "data/shaders/glass.vert",
  glass_frag: "data/shaders/glass.frag",
};

let game = null;
let ui = null;
let started = 0;
let anim = null;
let audio = null;
let sound = null;
let keys = new Map();
// the drawing path (T14): "gl" or "2d", as the core picks it; the WebGL
// renderer when there is one
let path = "";
let gl3d = null;
const LAYERS = ["room", "world", "front"];
let waiting = 0;
let auto = 0;
// Auto's timing of WebGL on the title: the last frame's time and the gaps
let last = 0;
let gaps = [];

function answer(text) {
  const r = JSON.parse(text);
  if (r.error) {
    el("message").textContent = r.error;
    return null;
  }
  return r.ok;
}

// One 2d layer: the core's flat polygons, at the size the core asks for
// (smaller on the simple path, then stretched to the stage).
function paint(canvas, f) {
  const size = ui.graphics.canvas;
  if (canvas.width !== size.w) canvas.width = size.w;
  if (canvas.height !== size.h) canvas.height = size.h;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size.w, size.h);
  ctx.setTransform(size.w / f.w, 0, 0, size.h / f.h, 0, 0);
  let k = 0;
  for (let i = 0; i < f.c.length; i++) {
    const colour = f.pal[f.c[i]];
    ctx.fillStyle = colour;
    ctx.strokeStyle = colour;
    ctx.beginPath();
    ctx.moveTo(f.x[k], f.y[k]);
    for (let j = 1; j < f.n[i]; j++) ctx.lineTo(f.x[k + j], f.y[k + j]);
    k += f.n[i];
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

// A layer is drawn again only when the core says it has changed (T13).
function layer(name, ms) {
  const f = answer(game.frame_new(name, ms));
  if (f && !f.same) paint(el(name), f);
}

// The picture at `t`: on WebGL all of it each frame; on the 2d path each
// layer that has changed.
function draw(t) {
  if (path === "gl") gl3d.draw(game.scene3d(t));
  else LAYERS.forEach((name) => layer(name, t));
}

// One loop at a time: a change while a loop runs doesn't start another.
function run() {
  if (!waiting) waiting = requestAnimationFrame(tick);
}

function tick(now) {
  waiting = 0;
  const ms = now - started;
  const end = ui.animate_ms;
  const t = ms < end ? ms : end;
  draw(t);
  timing(now);
  // the widgets appear once the camera and the walks have finished; a wave
  // or a dance goes on a while after
  if (ms >= ui.settle_ms && el("stage").dataset.settled !== "true") settle();
  if (ms < end || (ui.graphics.measure && path === "gl")) run();
}

// Auto times WebGL's frames on the title and hands the gaps to the core,
// which decides whether to keep it (T14).
function timing(now) {
  const want = ui.graphics.measure;
  if (!want || path !== "gl") return;
  if (last) gaps.push((now - last) | 0);
  last = now;
  if (gaps.length < want) return;
  const next = answer(game.act("frames", gaps.join(",")));
  gaps = [];
  last = 0;
  if (next) show(next);
}

// Shows the path the core picked: the WebGL canvas, or the three 2d ones.
function choosePath() {
  const want = ui.graphics.path === "gl" && gl3d ? "gl" : "2d";
  if (want === path) return;
  path = want;
  el("stage").dataset.path = path;
  game.act("redraw", "");
  last = 0;
  gaps = [];
  run();
}

// The picture has settled: the windows show. On the town's view (T47) the
// game goes on by itself after the hold the core gives.
function settle() {
  el("stage").dataset.settled = "true";
  el("leaving").replaceChildren();
  clearTimeout(auto);
  const a = ui.auto;
  if (a) auto = setTimeout(() => press(a.name, a.value), a.after_ms);
}

// Enter or a click on the town's view: straight to Juniper, then on
function hurry() {
  if (el("stage").dataset.settled === "false" && ui.phase !== "wide") skip();
  else press(ui.auto.name, ui.auto.skip);
}

function click() {
  if (!audio || !sound) return;
  const t = audio.currentTime;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = sound.wave;
  osc.frequency.value = sound.hz;
  gain.gain.setValueAtTime(sound.gain, t);
  gain.gain.exponentialRampToValueAtTime(sound.floor, t + sound.seconds);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + sound.seconds);
}

function press(name, value) {
  if (!audio && window.AudioContext) audio = new AudioContext();
  const next = answer(game.act(name, value || ""));
  if (next) show(next);
}

function button(label, key, name, value, cls) {
  const b = make("button", undefined, cls);
  b.type = "button";
  if (key) b.append(make("kbd", key));
  b.append(make("span", label));
  b.addEventListener("click", () => press(name, value));
  if (key && !keys.has(key)) keys.set(key, () => press(name, value));
  return b;
}

function place(node, box) {
  Object.entries(box).forEach(([k, v]) => (node.style[k] = v));
}

// T43: the launcher's saved sign-in, shown, never typed into
function fields(parent, list) {
  const dl = make("dl", undefined, "fields");
  list.forEach((f) => {
    const row = make("div", undefined, "field");
    row.append(make("dt", f.label), make("dd", f.value));
    dl.append(row);
  });
  parent.append(dl);
}

function lines(parent, list, cls) {
  const ul = make("ul", undefined, cls);
  list.forEach((t) => ul.append(make("li", t)));
  parent.append(ul);
}

function hotbar(node, b) {
  // T11: small, along the bottom: the turn and the foe's tell, the moves by
  // key and name, then what a move does (the one pointed at) or what just
  // happened, beside Skip battle or Go on
  const top = make("div", undefined, "top");
  if (b.turn) top.append(make("p", b.turn, "turn"));
  if (b.tell) top.append(make("p", b.tell, "tell"));
  node.append(top);
  const last = b.log.length ? b.log[b.log.length - 1] : "";
  const help = make("p", last, "help");
  const moves = make("div", undefined, "moves");
  b.moves.forEach((m) => {
    const btn = button(m.name, m.ready ? m.key : "", "move", m.key, "move");
    if (!m.ready) {
      btn.prepend(make("kbd", m.key));
      btn.disabled = true;
    }
    if (m.note) btn.append(make("small", m.note));
    const tell = () => { help.textContent = m.name + ": " + m.text; };
    const back = () => { help.textContent = last; };
    btn.addEventListener("mouseenter", tell);
    btn.addEventListener("focus", tell);
    btn.addEventListener("mouseleave", back);
    btn.addEventListener("blur", back);
    btn.title = m.text;
    moves.append(btn);
  });
  if (b.moves.length) node.append(moves);
  const end = make("div", undefined, "end");
  end.append(b.result_text ? make("p", b.result_text, "result " + b.result) : help);
  b.actions.forEach((a) => end.append(button(a.label, a.key, a.name, a.value, "action")));
  node.append(end);
}

// a time the core sent ("1500ms") as a CSS variable on a node
function at(node, name, value) {
  node.style.setProperty(name, value);
  return node;
}

// a fighter's hearts over its head (T11); the bar falls at drop_at
function hp(node, w) {
  const name = make("p", undefined, "who");
  name.append(make("b", w.who));
  if (w.level) name.append(make("span", w.level, "level"));
  node.append(name);
  if (w.count) {
    const bar = make("span", undefined, "bar");
    const fill = make("span", undefined, "fill");
    at(at(at(fill, "--from", w.pct_before), "--to", w.pct), "--at", w.drop_at);
    bar.append(fill);
    const count = make("p", undefined, "count");
    if (w.count_before) count.append(at(make("span", w.count_before, "before"), "--at", w.drop_at));
    count.append(at(make("span", w.count, w.count_before ? "after" : ""), "--at", w.drop_at));
    node.append(bar, count);
  }
  if (w.tell) node.append(make("p", w.tell, "tell"));
}

// Mothwick's Chromatic Blast (T11): colour gathers in his hands, a beam, a flash
function fx(w) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "fx live");
  svg.setAttribute("viewBox", "0 0 1000 1000");
  svg.setAttribute("preserveAspectRatio", "none");
  const t = w.times;
  const orb = document.createElementNS(ns, "ellipse");
  orb.setAttribute("class", "orb");
  orb.setAttribute("cx", w.from[0]);
  orb.setAttribute("cy", w.from[1]);
  at(at(at(orb, "--charge", t.charge), "--release", t.release), "--end", t.end);
  const beam = document.createElementNS(ns, "line");
  beam.setAttribute("class", "beam");
  beam.setAttribute("x1", w.from[0]);
  beam.setAttribute("y1", w.from[1]);
  beam.setAttribute("x2", w.to[0]);
  beam.setAttribute("y2", w.to[1]);
  at(at(at(beam, "--release", t.release), "--hit", t.hit), "--end", t.end);
  const flash = document.createElementNS(ns, "ellipse");
  flash.setAttribute("class", "flash");
  flash.setAttribute("cx", w.to[0]);
  flash.setAttribute("cy", w.to[1]);
  at(at(flash, "--hit", t.hit), "--end", t.end);
  svg.append(orb, beam, flash);
  return svg;
}

// a reply played out (T11, round 7): the friends list when Anne asks a
// friend, then each line in turn: Anne's typed word by word and sent,
// another player's after they're seen typing, the game's own; every step
// is a CSS delay from the core
function chat(node, w) {
  const t = w.times;
  if (w.list.length) {
    const list = make("ul", undefined, "list");
    w.list.forEach((f) => {
      const li = make("li", undefined, f.picked ? "friend picked" : "friend");
      if (f.picked) at(li, "--at", t.pick);
      li.append(make("span", "", "dot"), make("span", f.name), make("small", w.online));
      list.append(li);
    });
    node.append(at(list, "--at", t.open));
  }
  const thread = at(make("div", undefined, "chat"), "--at", w.list.length ? t.pick : t.open);
  if (w.list.length) thread.append(make("p", w.to, "to"));
  w.lines.forEach((l) => {
    if (l.typing) thread.append(at(at(make("p", l.typing, "typing"), "--at", l.typing_at), "--until", l.at));
    const cls = l.mine ? "msg mine" : l.game ? "msg game" : "msg theirs";
    const p = at(make("p", undefined, cls), "--at", l.at);
    if (l.in) p.append(make("span", l.in, "in"));
    if (l.who && !l.mine) p.append(make("b", l.who, "who"));
    if (l.mine) {
      l.words.forEach((s, i) => p.append(at(make("span", (i ? " " : "") + s.text, "word"), "--at", s.at)));
      p.append(at(make("small", "\u2713", "sent"), "--at", l.sent_at));
    } else {
      p.append(make("span", l.text));
    }
    thread.append(p);
  });
  node.append(thread);
}

// round 7: the verdict after a security reply, in the Cyber Academy's
// reveal style: a big headline, a tag with its mark, the reason beneath
function verdict(node, w) {
  const tag = make("p", undefined, "tag");
  tag.append(make("span", "", "mark " + w.mark), make("span", w.tag));
  node.append(tag);
}

function checkout(node, c) {
  const box = make("div", undefined, "checkout");
  const row = make("p", undefined, "item");
  row.append(make("span", c.item), make("b", c.price));
  const pay = make("p", undefined, "pay");
  pay.append(make("span", c.pay_with), make("b", c.card));
  const save = make("p", undefined, "save");
  save.append(make("span", "", c.checked ? "box checked" : "box"), make("span", c.save));
  box.append(row, pay, save);
  node.append(box);
}

// T46: the Wi-Fi tray at the top of Anne's screen: the symbol, red with an
// X while the Wi-Fi is down, and back to normal when a reply's first line
// comes in; while it waits to be opened, it is the button that opens it
function tray(node, w) {
  const icon = make("span", "", "wifi" + (w.wifi.lost ? " lost" : "") + (w.wifi.mend_at ? " mend" : ""));
  icon.setAttribute("role", "img");
  icon.setAttribute("aria-label", w.wifi.mended || w.wifi.label);
  if (w.wifi.mend_at) icon.style.setProperty("--mend", w.wifi.mend_at);
  // T48: plain for a beat, then red with its X, as the drop begins
  if (w.wifi.lose_at) {
    icon.classList.add("lose");
    icon.style.setProperty("--lose", w.wifi.lose_at);
  }
  if (!w.actions) {
    // the symbol alone fills its box, whatever the camera makes of the glass
    node.style.height = w.box.maxHeight;
    node.append(icon);
    return node;
  }
  const a = w.actions[0];
  const b = button(a.label, a.key, a.name, a.value, "action wifi-button");
  b.insertBefore(icon, b.lastChild);
  node.append(b);
  return node;
}

function widget(w) {
  if (w.kind === "fx") return fx(w);
  const node = make("section", undefined, "widget " + w.kind + " skin-" + w.skin.split(" ").join(" skin-") + (w.live ? " live" : ""));
  node.dataset.kind = w.kind;
  node.tabIndex = -1;
  place(node, w.box);
  if (w.kind === "tray") return tray(node, w);
  if (w.label) node.append(make("header", w.label, "label"));
  const body = make("div", undefined, "body");
  // round 7: Stop and think, before a decision that may hold a threat
  if (w.warn) {
    const warn = make("div", undefined, "warn");
    const head = make("p", undefined, "warn-head");
    head.append(make("span", "", "mark warn-mark"), make("b", w.warn.heading));
    warn.append(head, make("p", w.warn.text, "warn-text"));
    body.append(warn);
  }
  if (w.heading) {
    const h = make("h2");
    if (w.mark && w.kind !== "verdict") h.append(make("span", "", "mark " + w.mark));
    h.append(make("span", w.heading));
    body.append(h);
  }
  if (w.kind === "verdict") verdict(body, w);
  if (w.picked) body.append(make("p", w.picked, "picked"));
  if (w.from) body.append(make("p", w.from, "from"));
  if (w.text) body.append(make("p", w.text, "text"));
  if (w.points) lines(body, w.points, "points");
  if (w.fields) fields(body, w.fields);
  // T45: the character select's slots, and the picked one's name plate
  if (w.slots) {
    const ul = make("ul", undefined, "slots");
    w.slots.forEach((c) => {
      const li = make("li", undefined, c.picked ? "slot chosen" : "slot");
      li.append(make("b", c.who, "slot-name"), make("span", c.line, "slot-line"));
      ul.append(li);
    });
    body.append(ul);
  }
  if (w.plate) {
    const plate = make("div", undefined, "plate");
    plate.append(make("p", w.plate.who, "plate-name"), make("p", w.plate.line, "plate-line"));
    body.append(plate);
  }
  if (w.news) {
    const news = make("div", undefined, "news");
    news.append(make("p", w.news.heading, "news-heading"));
    lines(news, w.news.lines, "news-lines");
    body.append(news);
  }
  if (w.aside) {
    const a = make("div", undefined, "aside");
    a.append(make("p", w.aside.from, "from"), make("p", w.aside.text, "text"));
    body.append(a);
  }
  if (w.money) body.append(make("p", w.money, "money"));
  if (w.how && w.how.length) {
    body.append(make("p", w.how_heading, "how-heading"));
    lines(body, w.how, "how");
  }
  if (w.decisions) {
    body.append(make("p", w.how_heading, "how-heading"));
    const ul = make("ul", undefined, "decisions");
    w.decisions.forEach((d) => {
      const li = make("li");
      li.append(make("span", "", "mark " + d.mark), make("b", d.scene), make("span", d.text));
      ul.append(li);
    });
    body.append(ul);
  }
  if (w.checkout) checkout(body, w.checkout);
  if (w.kind === "hp") hp(body, w);
  if (w.kind === "chat") chat(body, w);
  if (w.foot) body.append(make("p", w.foot, "foot"));
  if (w.kind === "hotbar") hotbar(body, w.battle);
  node.append(body);
  if (w.choices && w.choices.length) {
    const cs = make("div", undefined, "choices");
    w.choices.forEach((c) => {
      const b = button(c.text, c.key, "choose", c.key, "choice");
      // T46: a network's row in the Wi-Fi menu says if it is open
      if (c.tag) b.append(make("span", c.tag, "tag"));
      cs.append(b);
    });
    node.append(cs);
  }
  if (w.actions && w.actions.length) {
    const acts = make("div", undefined, "actions");
    w.actions.forEach((a) => acts.append(button(a.label, a.key, a.name, a.value, "action")));
    node.append(acts);
  }
  return node;
}

function show(next) {
  const fresh = !ui || next.anim !== anim;
  clearTimeout(auto);
  ui = next;
  anim = ui.anim;
  sound = ui.sound;
  keys = new Map();
  const stage = el("stage");
  stage.dataset.screen = ui.screen;
  stage.dataset.scene = ui.scene;
  stage.dataset.phase = ui.phase;
  stage.dataset.ending = ui.ending;
  stage.dataset.motion = ui.motion ? "on" : "off";
  document.title = ui.title;
  el("bar-title").textContent = ui.bar.title;
  el("bar-scene").textContent = ui.bar.scene;
  el("bar-money").textContent = ui.bar.money;
  el("bar-card").textContent = ui.bar.card;
  el("settings").replaceChildren(
    ...ui.settings.map((s) => button(s.label, s.key, s.name, "", s.on ? "setting on" : "setting")),
  );
  // the old windows ease out while the new picture waits for them (T11)
  if (fresh && ui.leave_ms) {
    el("leaving").replaceChildren(...[...el("widgets").children].map((n) => n.cloneNode(true)));
    el("leaving").style.setProperty("--leave", ui.leave_ms + "ms");
  } else {
    el("leaving").replaceChildren();
  }
  el("widgets").replaceChildren(...ui.widgets.map(widget));
  el("cast").replaceChildren(
    ...ui.cast.map((c) => {
      const d = make("div", undefined, "castbox");
      d.dataset.id = c.id;
      d.dataset.speaks = c.speaks ? "true" : "false";
      place(d, { left: c.box.left, top: c.box.top, width: c.box.width, height: c.box.maxHeight });
      return d;
    }),
  );
  el("hint").textContent = ui.hint;
  el("message").textContent = "";
  choosePath();
  if (!fresh) {
    // a setting changed: the picture redraws once, as it is
    game.act("redraw", "");
    run();
    if (stage.dataset.settled === "true") settle();
    return;
  }
  stage.dataset.settled = "false";
  stage.classList.remove("fade", "skip", "cut");
  if (ui.fade || ui.cut) {
    // a reflow restarts the fade's CSS animation
    stage.getBoundingClientRect();
    stage.classList.add(ui.fade ? "fade" : "cut");
  }
  started = performance.now();
  ui.clicks.forEach((at) => setTimeout(click, at));
  run();
  // the newest widget takes the focus, not a choice inside it, so Enter
  // never picks a choice by accident; Tab reaches each button in turn
  const all = el("widgets").querySelectorAll(".widget");
  const newest = all.length ? all[all.length - 1] : null;
  if (newest) newest.focus({ preventScroll: true });
}

function keyOf(e) {
  return e.key === "Enter" ? "Enter" : e.key.toUpperCase();
}

// Enter, or any key, skips the rest of an animation (T11): the picture jumps
// to its end and the windows show; nothing is chosen by the skip
function skip() {
  started = performance.now() - ui.settle_ms;
  run();
  el("stage").classList.add("skip");
  settle();
}

document.addEventListener("keydown", (e) => {
  if (!ui || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = keyOf(e);
  if (ui.auto && k === "Enter") {
    e.preventDefault();
    hurry();
    return;
  }
  if (el("stage").dataset.settled === "false" && k !== "M") {
    e.preventDefault();
    skip();
    return;
  }
  // Enter on a focused button presses that button; Enter elsewhere opens the newest message
  if (k === "Enter" && document.activeElement && document.activeElement.tagName === "BUTTON") {
    const own = document.activeElement.querySelector("kbd");
    if (!own || own.textContent !== "Enter") return;
  }
  const fn = keys.get(k);
  if (fn) {
    e.preventDefault();
    fn();
  }
});

el("stage").addEventListener("click", (e) => {
  if (ui && ui.auto && !e.target.closest("button")) hurry();
});

async function main() {
  await init();
  const load = async (list) => {
    const names = Object.keys(list);
    const texts = await Promise.all(names.map((n) => fetch(list[n]).then((r) => r.text())));
    const out = {};
    names.forEach((n, i) => (out[n] = texts[i]));
    return out;
  };
  const [files, shaders] = await Promise.all([load(FILES), load(SHADERS)]);
  game = new Game(JSON.stringify(files));
  // WebGL if this laptop has it (T14); the core picks the path from what
  // the page found and from how the title draws
  const found = context(el("gl"));
  let kind = found.kind;
  if (found.gl) {
    const setup = answer(game.gl_setup());
    try {
      gl3d = setup ? renderer(found.gl, setup, shaders) : null;
    } catch (e) {
      el("message").textContent = e.message;
      gl3d = null;
    }
    if (gl3d) {
      el("gl").width = gl3d.size.w;
      el("gl").height = gl3d.size.h;
    } else {
      kind = "none";
    }
  }
  game.act("gl", kind);
  el("stage").dataset.gl = kind;
  const first = answer(game.ui());
  if (first) show(first);
  document.body.dataset.ready = "true";
}

main();
