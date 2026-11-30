// 전투 장면 — 서버가 돌려준 실제 전투 기록(hits)을 시간순으로 재생한다.
// 파밍 화면의 방치 장면(idleFarm)은 연출용(실제 보상은 서버 정산값).
import { art, fmt, esc } from "./ui.js";
import { rosterRarity, S } from "./api.js";

const A = "/assets/";
export const SPRITE = {
  mongrel: A + "mob_mongrel.png", shroom: A + "mob_shroom.png", golem_shard: A + "mob_golem.png", bat_swarm: A + "mob_bat.png", forest_spirit: A + "mob_spirit.png",
  wolf_king: A + "boss_wolfking.png", spider_queen: A + "boss_spider_queen.png", ice_giant: A + "boss_icegiant.png",
  shadow_assassin: A + "boss_shadow_assassin.png", iron_guardian: A + "boss_iron_guardian.png", storm_wyvern: A + "boss_storm_wyvern.png",
  cyclops: A + "boss_cyclops.png", giant: A + "boss_giant.png", circe: A + "boss_circe.png", siren: A + "boss_siren.png", helios: A + "boss_helios.png",
  dungeon_gold: A + "mob_golem.png", dungeon_gem: A + "mob_spirit.png", dungeon_exp: A + "mob_shroom.png", daily: A + "boss_wolfking.png",
};
export const tierBg = (stage) => `${A}bgt${String(Math.min(10, Math.max(1, Math.ceil((stage || 1) / 10)))).padStart(2, "0")}.png`;
export const BG = { gold: A + "bgt01.png", gem: A + "bgt03.png", exp: A + "bgt02.png", daily: A + "bgt08.png", ranking: A + "bgt04.png", pvp: A + "bgt07.png", odyssey: A + "bg_dungeon.png", town: A + "bg_town.png" };

// 아군 배치 좌표(%) — 진형 순서: 앞열이 가운데(적 쪽), 뒷열이 왼쪽 끝
const ROWX = { front: 36, mid: 24, back: 11 };
const rowAt = (i, f) => (i < f.front ? "front" : i < f.front + f.mid ? "mid" : "back");
// rows: 영웅마다 앞/중/뒷열 — 서버 스냅샷의 row 또는 자리 번호로 정한 열
function heroSlots(rows) {
  const count = { front: 0, mid: 0, back: 0 }, idx = { front: 0, mid: 0, back: 0 };
  rows.forEach((r) => count[r]++);
  return rows.map((r) => {
    const k = idx[r]++, c = count[r];
    const y = c === 1 ? 76 : 62 + (k * 30) / Math.max(1, c - 1);
    return { x: ROWX[r] + (k % 2) * 3, y, row: r };
  });
}
function foeSlots(n) {
  if (n === 1) return [{ x: 74, y: 84 }];
  return Array.from({ length: n }, (_, i) => ({ x: 64 + (i % 2) * 12 + (i > 1 ? 8 : 0), y: 60 + (i * 32) / Math.max(1, n - 1) }));
}

export function floatText(scene, x, y, text, cls = "") {
  const d = document.createElement("div");
  d.className = `dmg ${cls}`;
  d.style.left = x + "%"; d.style.top = y + "%";
  d.textContent = text;
  scene.appendChild(d);
  setTimeout(() => d.remove(), 1000);
}

// ---------------------------------------------------------------------------
// 타격감 연출 — 근접은 돌진+베기, 원거리는 투사체, 스킬은 이름 외치기+이펙트+화면 흔들림,
// 치명타·큰 스킬은 아주 짧게 멈칫(히트스톱). 숫자/결과는 서버 전투 기록 그대로.
// ---------------------------------------------------------------------------
const STYLE_OF = { tanker: "melee", dealer: "melee", assassin: "melee", ranged: "shot", support: "magic", boss: "boss", pet: "magic" };
const REDUCED = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const KIND_FX = {
  burst: "boom", burstHp: "boom", executeChance: "slashbig", heal: "heal",
  buffAtk: "buff", buffDef: "buff", buffSpd: "buff", buffCrit: "buff", buffCritDmg: "buff", buffNormalAtk: "buff",
  shieldHits: "buff", tempImmortal: "buff", ccImmunity: "buff", revive: "buff", cooldownReduce: "buff", tauntOnHit: "buff",
  debuffDef: "debuff", debuffSpd: "debuff", manaDrain: "debuff", dispel: "dispel", stunAll: "stun",
};
const skillLabel = (kind, name) => name || S.meta?.skillKinds?.[kind]?.label || "스킬";

export function fxAt(scene, x, y, cls, life = 650, html = "") {
  if (!scene) return null;
  const d = document.createElement("div");
  d.className = "fx " + cls;
  d.style.left = x + "%"; d.style.top = y + "%";
  if (html) d.innerHTML = html;
  scene.appendChild(d);
  setTimeout(() => d.remove(), life);
  return d;
}
export function shake(scene, big = false) {
  if (!scene || REDUCED) return;
  scene.classList.remove("shake-s", "shake-l"); void scene.offsetWidth;
  scene.classList.add(big ? "shake-l" : "shake-s");
}
function flash(scene, color = "#fff") {
  const f = fxAt(scene, 50, 50, "flash", 260);
  if (f) f.style.background = color;
}
function anim(u, cls) {
  if (!u?.el) return;
  u.el.classList.remove(cls); void u.el.offsetWidth; u.el.classList.add(cls);
}
// 몸 중앙 좌표(%) — 유닛 위치(y)는 발밑
const mid = (u) => ({ x: u.x, y: u.y - (u.half || 9) });
function projectile(scene, from, to, kind, ms) {
  const a = mid(from), b = mid(to);
  const p = fxAt(scene, a.x, a.y, "proj " + kind, ms + 60);
  if (!p) return;
  const W = scene.clientWidth || 600, H = scene.clientHeight || 360;
  p.style.setProperty("--a", Math.atan2(((b.y - a.y) * H) / 100, ((b.x - a.x) * W) / 100) + "rad");
  p.style.transition = `left ${ms}ms linear, top ${ms}ms linear`;
  requestAnimationFrame(() => requestAnimationFrame(() => { p.style.left = b.x + "%"; p.style.top = b.y + "%"; }));
}
// 평타/스킬 공통: 공격자 동작 → (원거리면 투사체 날아간 뒤) 맞는 쪽 반응
export function strike(scene, actor, target, { crit = false, skill = false, kind = "", onImpact } = {}) {
  if (!actor || !target) { onImpact && onImpact(); return; }
  const style = STYLE_OF[actor.cls] || (actor.side === "B" ? "boss" : "melee");
  const impact = () => {
    const c = mid(target);
    anim(target, "hit");
    if (style === "shot") fxAt(scene, c.x, c.y, "spark" + (crit ? " big" : ""), 380);
    else if (style === "magic") fxAt(scene, c.x, c.y, "orbhit" + (crit ? " big" : ""), 420);
    else fxAt(scene, c.x, c.y, (actor.side === "B" ? "claw" : "slash") + (crit || skill ? " big" : ""), 360);
    if (crit) { fxAt(scene, c.x, c.y - 14, "critTag", 700, "치명타!"); shake(scene, false); }
    onImpact && onImpact();
  };
  if (style === "shot" || style === "magic") {
    anim(actor, "shoot");
    projectile(scene, actor, target, style === "shot" ? (skill ? "arrow big" : "arrow") : (skill ? "orb big" : "orb"), skill ? 220 : 170);
    setTimeout(impact, skill ? 220 : 170);
  } else {
    anim(actor, actor.side === "A" ? "dash" : "dashL");
    setTimeout(impact, 110);
  }
}
// 스킬 시전 — 이름 외치기 + 시전 오라
export function castSkill(scene, actor, kind, name) {
  if (!actor) return;
  const c = mid(actor);
  anim(actor, "cast");
  fxAt(scene, c.x, c.y, "aura " + (KIND_FX[kind] || "buff"), 700);
  fxAt(scene, actor.x, actor.y - (actor.half || 9) * 2 - 6, "callout" + (actor.side === "B" ? " foe" : ""), 1300, `<span>${esc(skillLabel(kind, name))}</span>`);
}
function skillImpact(scene, target, kind, big) {
  if (!target) return;
  const c = mid(target);
  const fx = KIND_FX[kind] || "boom";
  if (fx === "boom") { fxAt(scene, c.x, c.y, "boom", 700); shake(scene, true); if (big) flash(scene); }
  else if (fx === "slashbig") { fxAt(scene, c.x, c.y, "slash big red", 600); shake(scene, true); flash(scene, "#fb7185"); }
}
function teamFx(scene, units, side, cls, life = 900) {
  for (const u of units.values()) if (u.side === side && u.hp > 0 && !u.isPet) { const c = mid(u); fxAt(scene, c.x, c.y, cls, life); }
}

// heroes: [{id, hp, maxHp?}], foes: [{id, hp, sprite, size, name}]
// 펫 도트 — /assets/pets/{look}.png (petId → look은 S.meta.pets에서)
const petLook = (petId) => S.meta?.pets?.pets.find((p) => p.id === petId)?.look;
export const petSprite = (petId) => `/assets/pets/${petLook(petId)}.png`;

export function mountBattle(scene, { heroes: all, foes, formation, heroSize = 64, foeSize = 150, mirrorFoes = false, pets: extraPets = [] }) {
  scene.querySelectorAll(".unit,.fx").forEach((n) => n.remove());
  const units = new Map();
  // 영웅 목록은 "자리 배열"(빈 자리 null/ id 없음)일 수 있다 — 자리 번호로 열을 정하고 빈 자리는 건너뜀
  const fm = formation || { front: 2, mid: 2, back: 1 };
  const SH = scene.clientHeight || 360;
  const heroes = [];
  (all || []).forEach((h, i) => { if (h && h.id && !h.isPet) heroes.push({ ...h, row: h.row || rowAt(i, fm) }); });
  // 펫(보조 전투원) — 팀 맨 뒤, 맞지 않으니 체력바 없음
  const pets = [...(all || []).filter((h) => h && h.isPet), ...extraPets];
  pets.forEach((p, i) => {
    const u = document.createElement("div");
    u.className = "unit bob pet";
    const x = 4 + i * 2, y = 70 + i * 16;
    u.style.left = x + "%"; u.style.top = y + "%";
    u.style.animationDelay = `${i * 0.3}s`;
    const sz = Math.round(heroSize * 0.8);
    u.innerHTML = `<img src="${petSprite(p.petId)}" alt="" style="width:${sz}px;height:${sz}px;">`;
    scene.appendChild(u);
    units.set(p.id || `pet-${p.petId}`, { el: u, side: "A", hp: 1, max: 1, x: x + 4, y, dealt: 0, isPet: true, cls: "pet", half: (sz / 2 / SH) * 100 });
  });
  const hs = heroSlots(heroes.map((h) => h.row));
  heroes.forEach((h, i) => {
    const u = document.createElement("div");
    u.className = "unit bob";
    u.style.left = hs[i].x + "%"; u.style.top = hs[i].y + "%";
    u.style.animationDelay = `${i * 0.2}s`;
    u.innerHTML = `<img src="${art(h.id, rosterRarity(h.id))}" alt="" style="width:${heroSize}px;height:${heroSize}px;"><div class="ub"><div class="bar"><i class="hp" style="width:100%"></i></div></div>`;
    scene.appendChild(u);
    units.set(h.id, { el: u, side: "A", hp: h.hp, max: h.maxHp || h.hp, x: hs[i].x, y: hs[i].y, dealt: 0, cls: h.class || S.rosterById?.get(h.id)?.class || "dealer", half: (heroSize / 2 / SH) * 100 });
  });
  const fs = foeSlots(foes.length);
  foes.forEach((f, i) => {
    const u = document.createElement("div");
    u.className = "unit foe";
    u.style.left = fs[i].x + "%"; u.style.top = fs[i].y + "%";
    const img = f.sprite
      ? `<img src="${f.sprite}" alt="" style="width:${f.size || foeSize}px;${mirrorFoes ? "" : ""}">`
      : `<img src="${art(f.id, rosterRarity(f.id))}" alt="" style="width:${heroSize}px;height:${heroSize}px;transform:scaleX(-1);">`;
    u.innerHTML = `${img}<div class="ub"><div class="bar"><i class="ehp" style="width:100%"></i></div></div>`;
    scene.appendChild(u);
    const fh = f.sprite ? (f.size || foeSize) * 0.8 : heroSize;
    units.set(f.id, { el: u, side: "B", hp: f.hp, max: f.maxHp || f.hp, x: fs[i].x, y: fs[i].y, dealt: 0, cls: f.sprite ? "boss" : (f.class || S.rosterById?.get(f.id)?.class || "boss"), half: (fh / 2 / SH) * 100 });
  });
  return units;
}

function setHp(u) {
  if (u.isPet) return;
  const p = Math.max(0, (u.hp / u.max) * 100);
  u.el.querySelector(".ub i").style.width = p + "%";
  if (u.hp <= 0) u.el.classList.add("dead");
}

// 전투 재생. 반환: { stop(), skip(), done: Promise }
export function playHits(scene, units, hits, { speed = 1, endedAt, onTick, crit = true } = {}) {
  const list = (hits || []).slice().sort((a, b) => a.t - b.t);
  const total = endedAt || (list.length ? list[list.length - 1].t : 0);
  let i = 0, t = 0, last = performance.now(), stopped = false, raf, resolveDone;
  const done = new Promise((r) => (resolveDone = r));
  const state = { speed };

  // 히트스톱 — 치명타·큰 스킬에서 시간을 아주 잠깐 멈춰 "맞는 맛"을 준다
  let freezeUntil = 0;
  const hitStop = (ms) => { if (!REDUCED) freezeUntil = Math.max(freezeUntil, performance.now() + ms); };
  const num = (u, text, cls, dy = 0) => { const c = mid(u); floatText(scene, c.x + (Math.random() * 6 - 3), c.y - (u.half || 9) - 4 + dy, text, cls); };

  function apply(h, visual) {
    const actor = units.get(h.actor);
    let target = h.targetId ? units.get(h.targetId) : null;
    const isSkill = !!h.isSkill || h.kind === "execute";
    const kind = h.skillKind || (h.kind === "execute" ? "executeChance" : "");
    if (visual && actor && isSkill) castSkill(scene, actor, kind, h.skillName);

    // 광역(대상 없는 피해) — 키르케 치유 전환 등
    if (!target && h.dmg && actor) {
      const opp = [...units.values()].filter((u) => u.side !== actor.side && u.hp > 0 && !u.isPet);
      if (opp.length) {
        const each = h.dmg / opp.length;
        opp.forEach((o) => { o.hp -= each; setHp(o); if (visual) { anim(o, "hit"); const c = mid(o); fxAt(scene, c.x, c.y, "boom", 650); num(o, fmt(each), "skill"); } });
        actor.dealt += h.dmg;
        if (visual) { shake(scene, true); hitStop(90); }
      }
    }
    if (target && h.dmg) {
      target.hp -= h.dmg;
      if (actor) actor.dealt += h.dmg;
      const dmg = h.dmg, crit = !!h.crit;
      const show = () => {
        setHp(target);
        const cls = target.side === "A" ? (crit ? "foe crit" : "foe") : isSkill ? "skill" : crit ? "crit" : "";
        num(target, (isSkill ? "" : "-") + fmt(dmg) + (isSkill || crit ? "!" : ""), cls);
        if (target.hp <= 0) { const c = mid(target); fxAt(scene, c.x, c.y, "ko", 600); }
      };
      if (visual) {
        if (isSkill) {
          strike(scene, actor, target, { crit, skill: true, kind, onImpact: () => { skillImpact(scene, target, kind, crit); show(); } });
          hitStop(crit ? 140 : 100);
        } else {
          strike(scene, actor, target, { crit, onImpact: show });
          if (crit) hitStop(60);
        }
      } else setHp(target);
    } else if (target && visual && !h.heal && KIND_FX[kind] !== "boom" && h.kind !== "execute") {
      // 피해 없는 단일 대상 스킬
      const c = mid(target); fxAt(scene, c.x, c.y, "aura " + (KIND_FX[kind] || "debuff"), 700);
    }
    if (h.kind === "execute" && target) {
      target.hp = 0;
      if (visual) { strike(scene, actor, target, { skill: true, onImpact: () => { skillImpact(scene, target, "executeChance"); setHp(target); num(target, "처형!", "crit", -6); } }); hitStop(160); }
      else setHp(target);
    }
    if (h.kind === "executeReflect" && target) {
      target.hp = 0; setHp(target);
      if (visual) { const c = mid(target); fxAt(scene, c.x, c.y, "slash big red", 600); num(target, "반사 처형!", "crit"); shake(scene, true); }
    }
    if (visual && actor && isSkill && !h.dmg && !h.heal) {
      const fx = KIND_FX[kind];
      const allySide = actor.side, foeSide = actor.side === "A" ? "B" : "A";
      if (fx === "buff") teamFx(scene, units, allySide, "aura buff");
      else if (fx === "debuff") teamFx(scene, units, foeSide, "aura debuff");
      else if (fx === "dispel") { teamFx(scene, units, foeSide, "aura dispel"); flash(scene, "#e0f2fe"); }
      else if (fx === "stun") { teamFx(scene, units, foeSide, "stars", 1100); shake(scene, true); hitStop(90); }
    }
    if (h.heal && actor) {
      // 치유는 체력 비율이 가장 낮은 아군에게 들어간다(서버 규칙과 같음)
      const allies = [...units.values()].filter((u) => u.side === actor.side && u.hp > 0 && !u.isPet);
      const low = allies.sort((a, b) => a.hp / a.max - b.hp / b.max)[0] || actor;
      low.hp = Math.min(low.max, low.hp + h.heal); setHp(low);
      if (visual) { const c = mid(low); fxAt(scene, c.x, c.y, "healfx", 900); num(low, "+" + fmt(h.heal), "heal"); }
    }
  }
  function frame(now) {
    if (stopped) return;
    if (now < freezeUntil) { last = now; raf = requestAnimationFrame(frame); return; }
    t += ((now - last) / 1000) * state.speed;
    last = now;
    let n = 0;
    while (i < list.length && list[i].t <= t) { apply(list[i], n < 5); i++; n++; }
    onTick && onTick(Math.min(t, total), total);
    if (i >= list.length && t >= total) { setTimeout(finish, 350); stopped = true; return; }
    raf = requestAnimationFrame(frame);
  }
  let finished = false;
  function finish() { if (finished) return; finished = true; stopped = true; cancelAnimationFrame(raf); onTick && onTick(total, total); resolveDone(units); }
  raf = requestAnimationFrame((n) => { last = n; frame(n); });
  return {
    done,
    setSpeed: (s) => { state.speed = s; },
    skip: () => { if (finished) return; while (i < list.length) apply(list[i++], false); finish(); },
    stop: () => { stopped = true; cancelAnimationFrame(raf); },
  };
}

// 파밍 방치 장면 — 몹이 오른쪽에서 걸어오고, 팀이 때려서 쓰러뜨리는 연출(연출용 숫자).
export function idleFarm(scene, { heroes, formation, species, dps, onKill, pets = [] }) {
  const units = mountBattle(scene, { heroes: heroes.map((h) => (h && h.id ? { id: h.id, hp: 1, row: h.row } : null)), foes: [], formation, heroSize: 60, pets: pets.map((id) => ({ petId: id })) });
  const mobs = [];
  let alive = true, tick = 0;
  const pickSpecies = () => {
    let r = Math.random(), acc = 0;
    for (const s of species) { acc += s.weight; if (r <= acc) return s; }
    return species[0];
  };
  function spawn() {
    if (!alive || mobs.length >= 4) return;
    const sp = pickSpecies();
    const m = document.createElement("div");
    m.className = "mob";
    const y = 64 + Math.random() * 28;
    m.style.left = "104%"; m.style.top = y + "%";
    const w = sp.key === "bat_swarm" ? 70 : sp.key === "forest_spirit" ? 56 : 84;
    m.innerHTML = `<img src="${SPRITE[sp.key]}" alt="" style="width:${w}px">`;
    scene.appendChild(m);
    const mob = { el: m, x: 104, y, hp: 1 + Math.random() * 2, sp };
    mobs.push(mob);
    requestAnimationFrame(() => { mob.x = 56 + Math.random() * 30; m.style.left = mob.x + "%"; });
  }
  const heroList = [...units.values()];
  const IDLE_SKILL = { tanker: ["buffDef", "철벽 수호"], dealer: ["burst", "필살 강타"], ranged: ["burst", "관통 사격"], assassin: ["burst", "그림자 난도"], support: ["heal", "치유의 빛"], pet: ["burst", "몸통 박치기"] };
  const kill = (target) => {
    if (!mobs.includes(target)) return;
    target.el.classList.add("die");
    const c = mid(target); fxAt(scene, c.x, c.y, "ko", 500);
    mobs.splice(mobs.indexOf(target), 1);
    setTimeout(() => target.el.remove(), 400);
    onKill && onKill(target);
  };
  const iv = setInterval(() => {
    if (!alive || document.hidden) return;
    tick++;
    if (tick % 3 === 0) spawn();
    const target = mobs.find((m) => m.x < 95);
    if (!target) return;
    target.side = "B"; target.half = target.half || 7;
    const h = heroList[Math.floor(Math.random() * heroList.length)];
    if (!h) return;
    const isSkill = Math.random() < 0.1;
    const crit = !isSkill && Math.random() < 0.2;
    const dmg = Math.max(1, Math.round((dps || 100) * (0.6 + Math.random() * 0.8) * (isSkill ? 3 : crit ? 1.8 : 1)));
    const [kind, name] = IDLE_SKILL[h.cls] || IDLE_SKILL.dealer;
    if (isSkill) castSkill(scene, h, kind, name);
    if (isSkill && kind !== "burst") {
      // 버프·치유 스킬 — 아군 연출만
      teamFx(scene, units, "A", kind === "heal" ? "healfx" : "aura buff");
      return;
    }
    strike(scene, h, target, { crit, skill: isSkill, onImpact: () => {
      if (isSkill) skillImpact(scene, target, "burst", false);
      const c = mid(target);
      floatText(scene, c.x + (Math.random() * 6 - 3), c.y - 12, `-${fmt(dmg)}${isSkill || crit ? "!" : ""}`, isSkill ? "skill" : crit ? "crit" : "");
      target.hp -= isSkill ? 2 : crit ? 1 : 0.6;
      if (target.hp <= 0) kill(target);
    } });
  }, 420);
  for (let k = 0; k < 2; k++) setTimeout(spawn, k * 500);
  return { stop: () => { alive = false; clearInterval(iv); }, units };
}

// 전투 결과용 — 영웅별 넣은 피해 랭킹
export function damageTable(units, nameOf) {
  return [...units.entries()].filter(([, u]) => u.side === "A").sort((a, b) => b[1].dealt - a[1].dealt)
    .map(([id, u]) => ({ id, name: u.isPet ? `${S.meta?.pets?.pets.find((p) => `pet-${p.id}` === id)?.name || "펫"} (펫)` : nameOf(id), dealt: Math.round(u.dealt) }));
}
export const escName = esc;
