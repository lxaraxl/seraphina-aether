let mission = null;
let convoy = 100;
let fieldTurns = 0;
const foeCaptions = [];
let traces = 0;
let traceFound = false;

function fieldFoe(role, i, intensity) {
  const type = adversaries[role];
  const base = 125 + mission.sector*5 + mission.route*9 + mission.step*3;
  const max = Math.round(base*type.health*intensity);
  const barrier = mission.route === 4 ? Math.round(max*(role === 'bulwark' || type.boss ? .48 : .24)) : 0;
  let name = type.name;
  if (role === 'archon' && mission.route === 0) {
    name = ['Архонт академии','Корневой Архонт','Архонт последнего рейса','Цитадельный Архонт','Архонт Бездны'][mission.chapter];
  }
  return {...makeFoe(i,max,type.boss), name, role, type, turns:0, barrier};
}

function prepareFieldWave() {
  const current = mission.waves[wave-1];
  foes = current.roles.map((role,i) => fieldFoe(role,i,current.intensity));
  target = 0;
  bossTurns = 0;
  fieldTurns = 0;
  traceFound = false;
}

function expeditionAttack(skill, i, finisher) {
  const upgrades = (p.power-1)*.025 + (p.skills[i]-1)*.026 + p.rank*.018 +
    Math.min(1,lootStat('attack')/120)*.14 + (p.aether-1)*.012 + (p.relic-1)*.022;
  const focus = 1+Math.min(.48,upgrades)+Math.min(.18,(level()-1)*.003);
  const channel = i === 2 ? Math.min(27,(p.core-1)*1.5) : 0;
  return (skill.damage+(finisher ? 8 : 0)+channel)*(1+mission.sector*.039)*focus;
}

function fieldHeavy(foe) {
  return Boolean(foe.type.pulse && (foe.boss ? bossTurns : foe.turns) % (foe.role === 'gunner' ? 2 : 3)
    === (foe.role === 'gunner' ? 1 : 2));
}

function fieldDamage(foe, heavy) {
  const referenceHP = 100+mission.sector*8;
  const defense = Math.min(.38,(p.armor-1)*.016 + p.rank*.023);
  const base = (4 + Math.min(mission.route,3)*.55 + mission.step*.13)*foe.type.attack;
  const healthFactor = Math.max(.80,Math.min(1.45,maxHP()/referenceHP));
  return Math.max(1,Math.round(base*healthFactor*(1+mission.sector*.035)
    *(foe.rage ? 1.24 : 1)*(heavy ? 2.45 : 1)*(guard ? .55 : 1)*(1-defense)));
}

function fieldHitDamage(foe, damage, skill) {
  const armored = foe.role === 'bulwark' && skill !== 2 && !foe.stun && foe.turns%3 === 0;
  const hit = armored ? Math.round(damage*.72) : damage;
  const absorbed = Math.min(foe.barrier,hit);
  foe.barrier -= absorbed;
  if (absorbed) numberEffect('Барьер −'+absorbed,foe.boss ? 69 : foe === foes[0] ? 67 : 88,'blocked');
  return hit-absorbed;
}

function fieldReinforce(foe) {
  if (foe.role !== 'medic' && (foe.role !== 'captain' || mission.route !== 2 || foe.turns%3 !== 0)) return '';
  const patient = foes.find(ally => ally !== foe && ally.hp > 0 && ally.hp < ally.max);
  if (!patient) return '';
  const restored = Math.min(patient.max-patient.hp, Math.ceil(patient.max*(foe.role === 'medic' ? .06 : .11)));
  patient.hp += restored;
  numberEffect('+'+restored,patient === foes[0] ? 67 : 88,'healing');
  return foe.role === 'medic' ? ' · ремонт союзника' : ' · броня союзника восстановлена';
}

function fieldHazard() {
  fieldTurns++;
  if (mission.route !== 3 || fieldTurns%5 !== 0) return;
  const damage = Math.max(1,Math.round(maxHP()*.077));
  const mitigated = Math.min(damage, shield);
  shield -= mitigated;
  hp = Math.max(0,hp-(damage-mitigated));
  if (mitigated === damage) energy = Math.min(100,energy+14);
  numberEffect(mitigated === damage ? 'Импульс отражён' : '−'+(damage-mitigated), 29, mitigated === damage ? 'blocked' : 'incoming');
  $('log').textContent = 'Эфирный импульс'+(mitigated === damage ? ' · энергия возвращена' : '');
}

function fieldUrgent() {
  return Boolean(mission && (foes.some(x => x.hp && !x.stun && fieldHeavy(x)) ||
    (mission.route === 3 && fieldTurns%5 === 4)));
}

function fieldObjectiveText() {
  if (!mission) return '';
  if (mission.route === 1) return 'Конвой '+convoy+'%';
  if (mission.route === 4) return 'Барьеры: '+foes.reduce((sum,foe) => sum+(foe.hp ? foe.barrier : 0),0);
  if (mission.route === 5) return 'Следы: '+traces+' / 3';
  return mission.goal;
}

function renderField() {
  const objective = $('fieldObjective');
  const intel = $('battleIntel');
  objective.hidden = intel.hidden = !mission;
  $('retreat').hidden = !mission || !active;
  if (!mission) {
    foeCaptions.forEach(caption => { caption.hidden = true; });
    return;
  }
  objective.textContent = fieldObjectiveText();
  const dangerous = foes.filter(x=>x.hp && !x.boss && !x.stun && fieldHeavy(x));
  intel.textContent = [dangerous.map(x=>x.type.pulse).join(' · '),
    mission.route === 3 && fieldTurns%5 === 4 ? 'Скоро эфирный импульс' : '',
    mission.route === 5 && !traceFound && traces < 3 ? 'След: '+abilities[echoSkill()].name : ''].filter(Boolean).join(' · ');
  intel.hidden = !intel.textContent || !active;
  for (const [i,caption] of foeCaptions.entries()) {
    const foe = foes[i];
    caption.textContent = foe ? foe.name+(foe.barrier ? ' · '+foe.barrier+' барьер' : '') : '';
    caption.hidden = !foe?.hp || foe.boss;
  }
}

function nextFieldWave() {
  if (wave === mission.waves.length) {
    finish(mission.route !== 5 || traces >= 3);
    return;
  }
  wave++;
  const recovery = Math.min(maxHP()-hp,Math.round(maxHP()*(mission.route === 3 ? .23 : .25)));
  hp += recovery;
  if (recovery) numberEffect('+'+recovery,29,'healing');
  if (mission.route === 1) convoy = Math.min(100,convoy+24);
  prepareFieldWave();
  const boss = foes[0].boss;
  if (boss) introBoss(foes[0].name,mission.place);
  else {
    $('log').textContent = 'Подкрепление · волна '+wave+' из '+mission.waves.length;
    renderBattle();
    schedule(610,readyAfterWave);
  }
}

function retreatExpedition() {
  if (!active || !mission || !confirm('Отойти из этого боя? Пройденные задания сохранятся.')) return;
  queue = [];
  if (paused) togglePause();
  $('bossIntro').classList.remove('show');
  finish(false);
  view(0);
}

function echoSkill() {
  return [0,1,3,2][(mission.sector+mission.step+wave-1)%4];
}
function resolveFieldSkill(skill) {
  if (mission.route === 4 && skill === 3) {
    for (const foe of foes) foe.barrier = 0;
    $('log').textContent += ' · барьеры взломаны';
  }
  if (mission.route !== 5 || traceFound || skill !== echoSkill()) return;
  traceFound = true;
  traces++;
  $('log').textContent += ' · эфирный след проявлен';
  numberEffect('След '+traces,29,'healing');
}
