let selectedSector = 0;
let selectedRoute = 0;
let selectedProgress;
const expeditionChapterSelect = $('expeditionChapter');
const expeditionSectorSelect = $('expeditionSector');

function medal(sector, route, step) {
  return p.medals[sector+'-'+route+'-'+step] || 0;
}

function missionUnlocked(sector, route, step) {
  if (!isExpeditionId(sector+'-'+route+'-'+step)) return false;
  if (medal(sector,route,step)) return true;
  if (step) return Boolean(medal(sector,route,step-1));
  if (route) return Boolean(medal(sector,0,missionsPerRoute-1));
  return sector === 0 || Boolean(medal(sector-1,0,missionsPerRoute-1));
}

function nextStoryMission() {
  for (let sector=0;sector<totalSectors;sector++) {
    for (let step=0;step<missionsPerRoute;step++) {
      if (!medal(sector,0,step)) return expeditionMission(sector,0,step);
    }
  }
  return null;
}

function selectableOption(value, label) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = label;
  return option;
}

expeditionChapterSelect.replaceChildren(...expeditionChapters.map((chapter,i) => selectableOption(i,(i+1)+'. '+chapter.name)));
expeditionChapterSelect.onchange = () => {
  selectedSector = Number(expeditionChapterSelect.value)*sectorsPerChapter;
  selectedRoute = 0;
  renderExpedition();
};
expeditionSectorSelect.onchange = () => {
  selectedSector = Number(expeditionSectorSelect.value);
  selectedRoute = 0;
  renderExpedition();
};

function renderExpedition() {
  const next = nextStoryMission();
  const unlockedThrough = next?.sector ?? totalSectors-1;
  if (selectedProgress !== p) {
    selectedProgress = p;
    selectedSector = unlockedThrough;
    selectedRoute = 0;
  }
  const chapter = Math.floor(selectedSector/sectorsPerChapter);
  const local = selectedSector%sectorsPerChapter;
  const region = expeditionChapters[chapter];
  const [place,briefing,ending] = region.sectors[local];
  const records = Object.keys(p.medals);
  const completed = records.length;
  const storyCount = records.reduce((sum,id) => sum + Number(id.split('-')[1] === '0'),0);
  const storyTotal = totalSectors*missionsPerRoute;
  $('expeditionProgress').textContent = 'Сюжет '+storyCount+' / '+storyTotal+' · Доп. маршруты '+(completed-storyCount)+
    ' / '+(totalExpeditionMissions-storyTotal);
  const advance = $('continueExpedition');
  advance.textContent = !next ? 'Выбрать маршрут' : completed ? 'Продолжить сюжет' : 'Начать поход';
  advance.onclick = () => {
    if (!next) $('expeditionChapter').focus();
    else {
      selectedSector = next.sector;
      selectedRoute = 0;
      startExpedition(next);
    }
  };
  expeditionChapterSelect.value = chapter;
  for (const [i,option] of [...expeditionChapterSelect.options].entries()) {
    option.disabled = i*sectorsPerChapter > unlockedThrough && i !== chapter;
  }
  expeditionSectorSelect.replaceChildren(...region.sectors.map(([name],i) => {
    const sector = chapter*sectorsPerChapter+i;
    const option = selectableOption(sector,(i+1)+'. '+name);
    option.disabled = sector > unlockedThrough && sector !== selectedSector;
    return option;
  }));
  expeditionSectorSelect.value = selectedSector;
  const brief = $('expeditionBrief');
  const title = document.createElement('h3');
  title.textContent = place;
  const desc = document.createElement('p');
  const storyClear = Boolean(medal(selectedSector,0,missionsPerRoute-1));
  desc.textContent = storyClear ? ending : briefing;
  brief.replaceChildren(title,desc);
  $('expeditionRoutes').replaceChildren(...expeditionRoutes.map((route,i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = route.name;
    button.setAttribute('aria-pressed',selectedRoute === i);
    button.onclick = () => {
      selectedRoute = i;
      renderExpedition();
      $('expeditionRoutes').children[i].focus();
    };
    return button;
  }));
  $('expeditionObjective').textContent = expeditionRoutes[selectedRoute].description+
    (selectedRoute && !storyClear ? ' Откроется после завершения сюжета сектора.' : '');
  $('expeditionMissions').replaceChildren(...expeditionRoutes[selectedRoute].steps.map((title,i) => {
    const award = medal(selectedSector,selectedRoute,i);
    const button = document.createElement('button');
    const heading = document.createElement('strong');
    const status = document.createElement('small');
    heading.textContent = (i+1)+'. '+title;
    status.textContent = award ? 'Пройдено · '+'★'.repeat(award)+'☆'.repeat(3-award)
      : missionUnlocked(selectedSector,selectedRoute,i) ? 'Готово к выходу' : 'Закрыто';
    button.append(heading,status);
    button.disabled = active || busy || !missionUnlocked(selectedSector,selectedRoute,i);
    button.onclick = () => startExpedition(expeditionMission(selectedSector,selectedRoute,i));
    return button;
  }));
}

function startExpedition(mission) {
  if (!mission || active || busy || !missionUnlocked(mission.sector,mission.route,mission.step)) return;
  selectedSector = mission.sector;
  selectedRoute = mission.route;
  start(mission.chapter,mission);
}

function expeditionRewards(mission) {
  const rank = hp >= maxHP()*.72 && (mission.route !== 1 || convoy >= 75) ? 3 : hp >= maxHP()*.35 ? 2 : 1;
  const firstClear = !p.medals[mission.id];
  const improved = rank > (p.medals[mission.id] || 0);
  p.medals[mission.id] = Math.max(rank,p.medals[mission.id] || 0);
  if (mission.route === 0 && mission.final && (mission.sector+1)%sectorsPerChapter === 0) {
    p.open = Math.min(names.length-1,Math.max(p.open,mission.chapter+1));
  }
  const gold = firstClear ? 26 + mission.chapter*8 + (mission.final ? 24 : 0) : 9+mission.chapter*3;
  const xp = firstClear ? 32 + mission.chapter*5 + (mission.final ? 25 : 0) : 10;
  const shards = firstClear ? 1 + Number(mission.route !== 0) + Number(mission.final) : Number(improved);
  let drop = null;
  if (firstClear && (mission.final || mission.step === 2)) {
    drop = rollLoot(mission.chapter);
    drop.rarity = Math.max(drop.rarity,mission.final ? Math.min(5,3+Math.floor(mission.chapter/2)) : 2);
    drop.attack += mission.chapter + Number(mission.final)*4;
    drop.hp += mission.chapter*5 + Number(mission.final)*6;
    if (mission.final) drop.title = mission.route === 0 ? 'Печать '+mission.place : 'Знак «'+expeditionRoutes[mission.route].name+'»';
  }
  return {gold,xp,shards,drop,rank,firstClear};
}

function expeditionResult(win, mission, earned) {
  const next = $('nextMission');
  const debrief = $('missionDebrief');
  let following = mission;
  if (win) {
    following = mission.final ? (mission.route === 0 ? nextStoryMission() : null)
      : expeditionMission(mission.sector,mission.route,mission.step+1);
  }
  next.hidden = !following || !missionUnlocked(following.sector,following.route,following.step);
  next.textContent = !win ? 'Повторить задание' : mission.final ? 'Следующий сектор' : 'Следующее задание';
  next.onclick = !following ? null : () => {
    if (!win || !mission.final) startExpedition(following);
    else {
      selectedSector = following.sector;
      selectedRoute = following.route;
      view(0);
      renderExpedition();
      $('expeditionBrief').scrollIntoView({block:'center'});
    }
  };
  debrief.hidden = false;
  debrief.textContent = !win ? (mission.route === 1 && convoy <= 0 ? 'Конвой потерял прикрытие. Поставьте щит до первого залпа.' :
    mission.route === 5 && traces < 3 && hp > 0 ? 'Собрано меньше трёх следов. Используйте указанный навык до уничтожения последнего робота в волне.' :
    'Подготовьтесь в профиле или попробуйте другой порядок навыков. Пройденные задания сохранены.') :
    '★'.repeat(earned.rank)+'☆'.repeat(3-earned.rank)+' · '+(mission.final && mission.route === 0 ? mission.ending :
      mission.final ? 'Маршрут завершён. Орден получил подтверждение.' : earned.firstClear ? 'Задание зачтено.' : 'Повторное прохождение.');
}
