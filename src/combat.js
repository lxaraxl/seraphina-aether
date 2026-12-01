const abilities = [
  {name:'Луч стража', damage:23, impact:340, duration:650},
  {name:'Эфирный щит', damage:9, impact:200, duration:580, cooldown:3},
  {name:'Сошествие Эфира', damage:49, impact:420, duration:850},
  {name:'Приказ охраны', damage:14, impact:280, duration:650, cooldown:4}
];

const arena = $('arena');
const energyMax = 100;
let stage = 0, hp = maxHP(), wave = 1, target = 0, energy = 0;
let active = false, busy = false, paused = false, fast = false, auto = false;
let shield = 0, shieldTurns = 0, guard = 0, combo = 0, bossTurns = 0, cooldowns = [];
let foes = [], lastDrop = null, battleTime = 0, queue = [], autoAt = 0;
const hero = {el:$('hero')};
const guardian = {el:$('guardian')};
const foeElements = [$('enemy'), document.createElement('span')];
const foeBars = [$('ehp'), document.createElement('progress')];
foeElements[1].id = 'enemyTwo';
foeBars[1].id = 'ehpTwo';
const waveLabel = document.createElement('span');
waveLabel.id = 'waveLabel';
arena.append(foeElements[1], foeBars[1], waveLabel);
foeElements.forEach((el, i) => {
  el.classList.add('fighter');
  const caption = document.createElement('span');
  caption.className = 'foeCaption caption'+i;
  arena.append(caption);
  foeCaptions.push(caption);
  el.setAttribute('role','button');
  el.tabIndex = 0;
  el.onclick = () => {
    if (!active || busy || paused || !foes[i]?.hp) return;
    target = i;
    renderBattle();
  };
  el.onkeydown = event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    el.click();
  };
});
const actionButtons = [...$('actions').children];
const displayOrder = [0,1,3,2];
const badges = actionButtons.map(button => {
  const badge = document.createElement('span');
  badge.className = 'cooldown';
  button.append(badge);
  return badge;
});

function togglePause() {
  paused = !paused;
  $('pause').setAttribute('aria-pressed', paused);
  arena.classList.toggle('paused', paused);
  renderBattle();
}
function toggleSpeed() {
  fast = !fast;
  $('speed').textContent = fast ? '×2' : '×1';
  $('speed').setAttribute('aria-pressed', fast);
}
function toggleAuto() {
  auto = !auto;
  $('auto').setAttribute('aria-pressed', auto);
}
function expandBattle() {
  const expanded = $('battle').classList.toggle('expanded');
  $('expandBattle').textContent = expanded ? '×' : '⛶';
  $('expandBattle').setAttribute('aria-pressed', expanded);
  $('expandBattle').setAttribute('aria-label', expanded ? 'Свернуть боевой экран' : 'Расширить боевой экран');
}

function schedule(delay, callback) {
  queue.push({at:battleTime + delay, callback});
  queue.sort((a,b) => a.at-b.at);
}

function pose(actor, mode, duration) {
  actor.mode = mode;
  actor.since = battleTime;
  actor.until = battleTime + duration;
}

function canAct(i) {
  return active && !busy && !paused && !cooldowns[i] && (i !== 2 || energy >= energyMax);
}

function renderBattle() {
  const boss = foes[0]?.boss ? foes[0] : null;
  $('bossHUD').hidden = !boss;
  arena.classList.toggle('bosswave', Boolean(boss));
  arena.classList.toggle('bossrage', Boolean(boss?.rage));
  arena.classList.toggle('warded', shield > 0);
  arena.classList.toggle('guarded', guard > 0);
  if (boss) {
    $('bossName').textContent = boss.name + ' · ' + boss.hp + ' / ' + boss.max + ' HP';
    $('bossHP').max = boss.max;
    $('bossHP').value = boss.hp;
  }
  $('bossWarning').textContent = boss?.hp && active && bossTurns % 3 === 2
    ? (boss.type?.pulse || 'Разлом Бездны')+' · подготовьте щит' : '';
  const waveText = 'Волна '+wave+' / '+(mission ? mission.waves.length : 2);
  waveLabel.textContent = boss ? 'Фаза '+(boss.rage ? 'II' : 'I')+' · '+waveText : waveText;
  renderField();
  for (const [i, el] of foeElements.entries()) {
    const foe = foes[i];
    el.hidden = !foe;
    el.tabIndex = foe?.hp && active ? 0 : -1;
    el.classList.toggle('selected', Boolean(foe?.hp && i === target && !boss));
    el.setAttribute('aria-pressed', Boolean(foe?.hp && i === target));
    el.setAttribute('aria-label', foe ? foe.name + ', ' + foe.hp + ' HP' : '');
    foeBars[i].hidden = !foe?.hp || Boolean(boss);
    foeBars[i].max = foe?.max || 1;
    foeBars[i].value = foe?.hp || 0;
  }
  $('hp').max = maxHP();
  $('hp').value = hp;
  $('hptext').textContent = hp + ' / ' + maxHP() + ' HP';
  $('level').textContent = 'Lv. ' + level();
  $('battleStars').textContent = '★★★★★';
  actionButtons.forEach((button,j) => {
    const i = displayOrder[j];
    button.disabled = !canAct(i);
    button.classList.toggle('ready', i === 2 && energy >= energyMax);
    badges[j].textContent = cooldowns[i] || (i === 2 ? energy + '%' : '');
    badges[j].hidden = !badges[j].textContent;
  });
}
function render() {
  if (!active && !busy) hp = $('result').classList.contains('hidden') ? maxHP() : hp;
  renderProgression();
  renderExpedition();
  renderBattle();
}

function makeFoe(i, max, boss = false) {
  return {el:foeElements[i], name:boss ? 'Архонт Бездны' : 'Боевой робот ' + (i+1),
    hp:max, max, boss, rage:false, stun:0};
}

function start(i, operation = null) {
  if (active || busy || i < 0 || i >= names.length || (!operation && i > p.open)) return;
  if (paused) togglePause();
  mission = operation;
  convoy = 100;
  traces = 0;
  $('bossIntro').classList.remove('show');
  $('result').classList.add('hidden');
  $('missionDebrief').hidden = $('nextMission').hidden = true;
  $('dialog').classList.add('hidden');
  view(2);
  stage = i;
  hp = maxHP();
  wave = 1;
  target = energy = shield = shieldTurns = guard = combo = bossTurns = 0;
  cooldowns = [0,0,0,0];
  queue = [];
  autoAt = battleTime + 250;
  lastDrop = null;
  busy = false;
  active = true;
  if (mission) prepareFieldWave();
  else foes = [makeFoe(0, 60+i*26), makeFoe(1, 60+i*26)];
  arena.dataset.region = mission ? mission.region.atmosphere : 'academy';
  for (const effect of effects.splice(0)) effect.el.remove();
  pose(hero,'idle',0);
  pose(guardian,'idle',0);
  $('story').textContent = stories[i];
  $('battleChapter').textContent = mission ? mission.place+' · '+mission.title : (i+1) + '. ' + names[i];
  $('log').textContent = mission ? mission.goal+' · '+mission.title : 'Бой начался';
  render();
  if (mission && !$('battle').classList.contains('expanded')) $('battle').scrollIntoView({block:'start'});
}

function numberEffect(text, position, kind) {
  const el = document.createElement('span');
  el.className = 'combatNumber ' + kind;
  el.textContent = text;
  el.style.left = position + '%';
  el.style.top = position < 50 ? '51%' : '34%';
  arena.append(el);
  effects.push({el, since:battleTime, duration:570});
}

function hitFoe(foe, damage, critical) {
  if (damage <= 0) return;
  const dealt = Math.min(foe.hp, damage);
  foe.hp -= dealt;
  pose(foe, foe.hp ? 'hit' : 'death', foe.hp ? 350 : 720);
  numberEffect((critical ? 'КРИТ ' : '') + '−' + dealt, foe.boss ? 69 : foe === foes[0] ? 67 : 88, critical ? 'critical' : 'outgoing');
  if (foe.boss && foe.hp && foe.hp * 2 <= foe.max && !foe.rage) {
    foe.rage = true;
    $('log').textContent += ' · '+foe.name+' переходит во вторую фазу';
  }
}

function act(i) {
  if (!abilities[i] || !canAct(i)) return;
  const skill = abilities[i];
  const foe = foes[target];
  busy = true;
  combo = i === 0 ? (combo + 1) % 3 : 0;
  const finisher = i === 0 && combo === 0;
  cooldowns = cooldowns.map(value => Math.max(0,value-1));
  if (skill.cooldown) cooldowns[i] = skill.cooldown;
  if (i === 2) energy = 0;
  const mode = ['attack','shield','ultimate','order'][i];
  pose(hero,mode,skill.duration);
  pose(guardian,mode,skill.duration);
  $('log').textContent = skill.name + (finisher ? ' · Комбо' : '');
  renderBattle();
  schedule(skill.impact, () => {
    if (i === 1) {
      shield = Math.round(maxHP() * .32) + 5*(p.skills[1]-1);
      shieldTurns = 3;
    }
    if (i === 3) {
      guard = 3;
      foes.filter(x => x.hp && !x.boss).forEach(x => x.stun = 1);
    }
    if (mission) resolveFieldSkill(i);
    const critical = Math.random() < Math.min(.5,.1+(p.relic-1)*.05);
    const legacyDamage = (skill.damage + (finisher ? 8 : 0) + p.rank*5 +
      (p.skills[i]-1)*4 + (i === 2 ? (p.core-1)*8 : 0) + lootStat('attack') +
      (p.aether-1)*2 + (p.relic-1)*3) * Math.pow(p.power,.72);
    const damage = Math.round((mission ? expeditionAttack(skill,i,finisher) : legacyDamage)*(critical ? 1.5 : 1));
    const victims = i === 2 ? foes.filter(x => x.hp) : [foe];
    victims.forEach(x => hitFoe(x,mission ? fieldHitDamage(x,damage,i) : damage,critical));
    if (i !== 2) energy = Math.min(energyMax,energy+28+Math.min(14,(p.core-1)*2));
    renderBattle();
  });
  schedule(skill.duration, () => {
    if (!foes.some(x => x.hp)) {
      schedule(720-(skill.duration-skill.impact), () => {
        if (mission) nextFieldWave();
        else if (wave === 1) startBoss();
        else finish(true);
      });
      return;
    }
    if (!foes[target].hp) target = foes.findIndex(x => x.hp);
    counter(0);
  });
}

function counter(i) {
  const foe = foes[i];
  if (!foe) {
    if (mission) fieldHazard();
    if (!hp) {
      pose(hero,'defeat',560);
      renderBattle();
      schedule(560,() => finish(false));
      return;
    }
    if (guard) guard--;
    if (shieldTurns && --shieldTurns === 0) shield = 0;
    busy = false;
    autoAt = battleTime + 230;
    renderBattle();
    return;
  }
  if (!foe.hp || foe.stun) {
    if (foe.stun) foe.stun--;
    counter(i+1);
    return;
  }
  const heavy = mission ? fieldHeavy(foe) : foe.boss && bossTurns % 3 === 2;
  const charge = heavy ? 500 : foe.role === 'raider' ? 95 : 160;
  pose(foe,'charge',charge);
  schedule(charge, () => pose(foe,'attack',360));
  schedule(charge+160, () => {
    const base = foe.boss ? (foe.rage ? 14 : 11) + stage*4 : 5 + stage*2;
    const raw = mission ? fieldDamage(foe,heavy) : Math.max(1,Math.round(base*(heavy ? 2.2 : 1)*(guard ? .55 : 1))-(p.armor-1)*2);
    const absorbed = Math.min(shield,raw);
    shield -= absorbed;
    hp = Math.max(0,hp-raw+absorbed);
    if (foe.boss) bossTurns++;
    if (mission) {
      foe.turns++;
      if (mission.route === 1 && raw > absorbed) {
        convoy = Math.max(0,convoy-Math.max(1,Math.round((raw-absorbed)/maxHP()*111)));
      }
    }
    numberEffect(absorbed === raw ? 'Щит −'+absorbed : '−'+(raw-absorbed), 29, absorbed === raw ? 'blocked' : 'incoming');
    if (!hp) pose(hero,'defeat',560);
    else if (absorbed < raw) pose(hero,heavy?'heavyHit':'hit',320);
    $('log').textContent = (heavy ? foe.type?.pulse || 'Разлом Бездны' : foe.name+' · ответный удар')+(mission ? fieldReinforce(foe) : '');
    renderBattle();
  });
  schedule(charge+410, () => hp && (!mission || convoy > 0) ? counter(i+1) : schedule(310, () => finish(false)));
}

function startBoss() {
  wave = 2;
  target = 0;
  foes = [makeFoe(0, 145+stage*64, true)];
  introBoss('Архонт Бездны','Древний механический страж');
}

function readyAfterWave() {
  busy = false;
  autoAt = battleTime + 230;
  renderBattle();
}

function introBoss(name, caption) {
  pose(foes[0],'charge',1200);
  $('bossIntro').querySelector('strong').textContent = name;
  $('bossIntro').querySelector('small').textContent = caption;
  $('bossIntro').classList.add('show');
  $('log').textContent = name+' выходит на поле';
  renderBattle();
  schedule(1350, () => {
    $('bossIntro').classList.remove('show');
    readyAfterWave();
  });
}

function finish(win) {
  busy = active = false;
  const expedition = mission && win ? expeditionRewards(mission) : null;
  const gold = expedition?.gold ?? 60+stage*10;
  const xp = expedition?.xp ?? 100;
  const shards = expedition?.shards ?? 3+stage;
  if (win) {
    p.gold += gold;
    p.xp += xp;
    p.shards += shards;
    if (mission) lastDrop = expedition.drop;
    else {
      lastDrop = rollLoot(stage);
      lastDrop.rarity = Math.max(3,lastDrop.rarity);
      lastDrop.attack += 5;
      lastDrop.hp += 10;
      lastDrop.boss = true;
      p.open = Math.min(names.length-1,Math.max(p.open,stage+1));
    }
    if (lastDrop && p.loot.length < 60) p.loot.push(lastDrop);
    else if (lastDrop) p.shards += lastDrop.rarity;
    save();
  }
  $('resultTitle').textContent = win ? 'Победа' : 'Поражение';
  $('reward').textContent = win ? 'Опыт +'+xp+' · Осколки +'+shards+' · Золото +'+gold : 'Награда выдаётся после победы.';
  $('rewardLoot').textContent = !win || !lastDrop ? '' : p.loot.includes(lastDrop)
    ? (lastDrop.title || (lastDrop.boss ? 'Реликвия Архонта' : slotNames[lastDrop.slot]))+' · '+rarityNames[lastDrop.rarity-1]+' · АТК +'+lastDrop.attack+' · HP +'+lastDrop.hp
    : 'Инвентарь заполнен · Осколки +'+lastDrop.rarity;
  if (mission) expeditionResult(win,mission,expedition);
  $('result').classList.remove('hidden');
  $('log').textContent = win ? (mission ? 'Рубеж удержан' : 'Архонт уничтожен') : hp ? 'Рубеж потерян' : 'Серафина пала';
  render();
  if (mission) $('result').scrollIntoView({block:'nearest'});
}

function advanceBattle(dt) {
  battleTime += dt;
  while (queue.length && queue[0].at <= battleTime) queue.shift().callback();
  if (!active || busy || !auto || battleTime < autoAt) return;
  const heavy = mission ? fieldUrgent() : wave === 2 && bossTurns % 3 === 2;
  if (mission) {
    const alive = foes.map((foe,i) => ({foe,i})).filter(({foe}) => foe.hp);
    const support = alive.find(({foe}) => foe.role === 'medic' || (mission.route === 2 && foe.role === 'captain'));
    if (support) target = support.i;
    else if (!foes[target]?.hp) target = alive[0].i;
  }
  if (canAct(1) && (heavy || hp < maxHP()*.67 || (mission?.route === 1 && convoy < 72)) && shield < 10) act(1);
  else if (mission?.route === 5 && traces < 3 && !traceFound && canAct(echoSkill())) act(echoSkill());
  else if (mission?.route === 4 && canAct(3) && foes.reduce((sum,x)=>sum+(x.hp ? x.barrier : 0),0) >= 30) act(3);
  else if (canAct(2) && !(mission?.route === 5 && traces < 3 && !traceFound)) act(2);
  else if (canAct(3) && (foes.filter(x => x.hp).length > 1 || heavy || hp < maxHP()*.55)) act(3);
  else act(0);
}

render();
view(0);
