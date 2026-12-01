const saveKey = 'seraphina-v1';
const saveVersion = 2;
const slots = ['weapon','armor','ring','amulet'];
const isRecord = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));

function normalizeProgress(raw, strict = false) {
  if (!isRecord(raw) || (raw.saveVersion !== undefined && raw.saveVersion !== 1 && raw.saveVersion !== saveVersion)) {
    throw new Error('Формат сохранения не поддерживается.');
  }
  if (strict && !['gold','xp','open','power'].every(key => Object.prototype.hasOwnProperty.call(raw,key))) {
    throw new Error('В файле отсутствуют данные прогресса.');
  }
  const int = (value,min,max = Number.MAX_SAFE_INTEGER) => {
    if (value === undefined) return min;
    if (strict && (!Number.isSafeInteger(value) || value < min || value > max)) throw new Error('Неверное значение в сохранении.');
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max,Math.max(min,Math.floor(number))) : min;
  };
  if (strict && ((raw.skills !== undefined && (!Array.isArray(raw.skills) || raw.skills.length !== 4)) ||
      (raw.loot !== undefined && !Array.isArray(raw.loot)) ||
      (raw.equipped !== undefined && !isRecord(raw.equipped)))) throw new Error('Неверный формат навыков или снаряжения.');

  const ids = new Set();
  const loot = [];
  for (const item of Array.isArray(raw.loot) ? raw.loot : []) {
    if (!isRecord(item) || !slots.includes(item.slot) || typeof item.id !== 'string' || !item.id || ids.has(item.id)) {
      if (strict) throw new Error('Неверный или повторяющийся предмет.');
      continue;
    }
    ids.add(item.id);
    loot.push({...item, rarity:int(item.rarity,1,5), hp:int(item.hp,0), attack:int(item.attack,0), upgrade:int(item.upgrade,0,5)});
  }
  const equipped = {};
  for (const slot of slots) {
    const id = raw.equipped?.[slot];
    if (id === undefined) continue;
    if (loot.some(item => item.slot === slot && item.id === id)) equipped[slot] = id;
    else if (strict) throw new Error('Экипированный предмет отсутствует в инвентаре.');
  }
  if (strict && raw.medals !== undefined && !isRecord(raw.medals)) throw new Error('Неверный журнал кампании.');
  const medals = {};
  if (isRecord(raw.medals)) {
    for (const [id,score] of Object.entries(raw.medals)) {
      if (isExpeditionId(id) && Number.isInteger(score) && score >= 1 && score <= 3) medals[id] = score;
      else if (strict) throw new Error('Неверная запись в журнале кампании.');
    }
  }
  return {...raw, saveVersion, medals, gold:int(raw.gold,0), xp:int(raw.xp,0), open:int(raw.open,0,4),
    power:int(raw.power,1), armor:int(raw.armor,1), core:int(raw.core,1), rank:int(raw.rank,0,5),
    shards:int(raw.shards,0), aether:int(raw.aether,1), relic:int(raw.relic,1,5),
    skills:Array.from({length:4},(_,i) => int(raw.skills?.[i],1)), loot, equipped};
}

let incompatibleSave = false;
function loadProgress() {
  try {
    return normalizeProgress(JSON.parse(localStorage.getItem(saveKey) || '{}'));
  } catch {
    incompatibleSave = true;
    return normalizeProgress({});
  }
}

function save() {
  try {
    if (incompatibleSave) return false;
    localStorage.setItem(saveKey,JSON.stringify(p));
    return true;
  } catch { return false; }
}

function bindSaveControls() {
  const fileInput = $('saveFile'), status = $('saveStatus');
  if (incompatibleSave) status.textContent = 'Существующее сохранение не удалось прочитать. Оно защищено от автоматической перезаписи.';
  $('exportSave').onclick = () => {
    let source = JSON.stringify(p,null,2);
    if (incompatibleSave) {
      try { source = localStorage.getItem(saveKey) || source; } catch {}
    }
    const url = URL.createObjectURL(new Blob([source], {type:'application/json'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'seraphina-save.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  };
  $('importSave').onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const [file] = fileInput.files;
    fileInput.value = '';
    if (!file || active || busy) return;
    try {
      if (file.size > 2_000_000) throw new Error('Файл сохранения слишком большой.');
      const incoming = normalizeProgress(JSON.parse(await file.text()),true);
      if (active || busy) return;
      if (!confirm('Заменить текущий прогресс данными из файла?')) return;
      try {
        localStorage.setItem(saveKey,JSON.stringify(incoming));
      } catch {
        throw new Error('Браузер не смог записать сохранение.');
      }
      incompatibleSave = false;
      p = incoming;
      render();
      status.textContent = 'Сохранение загружено.';
    } catch (error) {
      status.textContent = error instanceof SyntaxError ? 'Файл не является корректным JSON.' : error.message;
    }
  };
}
