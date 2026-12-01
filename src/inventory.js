const lootFilter = $('lootFilter');
const lootSort = $('lootSort');
lootFilter.onchange = lootSort.onchange = lootUI;
const itemColors = ['#b2adba','#69b779','#619be8','#b282e8','#e6bb65'];
const itemIcons = {weapon:4,armor:5,ring:6,amulet:6};

function itemButton(label, action, disabled = false) {
  const button = document.createElement('button');
  button.textContent = label;
  button.disabled = active || busy || disabled;
  button.onclick = action;
  return button;
}

function changeInventory(action) {
  if (active || busy) return;
  action();
  save();
  render();
}

function lootUI() {
  const equipment = $('lootSlots');
  const bag = $('lootBag');
  equipment.replaceChildren();
  bag.replaceChildren();

  for (const [slot,name] of Object.entries(slotNames)) {
    const card = document.createElement('article');
    const item = p.loot.find(x => x.id === p.equipped[slot]);
    card.textContent = name + ' · ' + (item ? rarityNames[item.rarity-1] : 'Пусто');
    if (item) card.append(itemButton('Снять', () => changeInventory(() => delete p.equipped[slot])));
    equipment.append(card);
  }

  const items = p.loot.filter(item => !lootFilter.value || item.slot === lootFilter.value).reverse();
  if (lootSort.value !== 'recent') items.sort((a,b) => b[lootSort.value]-a[lootSort.value]);
  if (!items.length) bag.textContent = p.loot.length ? 'В этом слоте нет предметов.' : 'Предметы выпадают после победы.';

  for (const item of items) {
    const current = p.loot.find(x => x.id === p.equipped[item.slot]);
    const equipped = item === current;
    const card = document.createElement('article');
    const icon = document.createElement('span');
    const title = document.createElement('strong');
    const stats = document.createElement('p');
    const upgrade = item.upgrade || 0;
    const cost = item.rarity*(upgrade+1);

    card.style.borderColor = itemColors[item.rarity-1];
    icon.className = 'articon';
    icon.style.backgroundPosition = itemIcons[item.slot]*100/6 + '% 0';
    title.textContent = (item.title ? item.title+' · ' : item.boss ? 'Реликвия Архонта · ' : '')+
      rarityNames[item.rarity-1]+' · '+slotNames[item.slot] + (upgrade ? ' +'+upgrade : '');
    stats.textContent = 'АТК +'+item.attack+' · HP +'+item.hp;
    card.append(icon,title,stats);
    if (current && !equipped) {
      const diff = document.createElement('small');
      const sign = n => n >= 0 ? '+'+n : String(n);
      diff.textContent = 'К надетому · АТК '+sign(item.attack-current.attack)+' · HP '+sign(item.hp-current.hp);
      card.append(diff);
    }
    card.append(
      itemButton(equipped ? 'Надето' : 'Надеть', () => changeInventory(() => { p.equipped[item.slot] = item.id; }),equipped),
      itemButton(upgrade >= 5 ? 'Максимум' : 'Улучшить · '+cost+' оск.', () => changeInventory(() => {
        if (p.shards < cost || upgrade >= 5) return;
        p.shards -= cost;
        item.upgrade = upgrade+1;
        item.attack += 2;
        item.hp += 4;
      }),upgrade >= 5 || p.shards < cost),
      itemButton('Разобрать · +'+item.rarity+' оск.', () => changeInventory(() => {
        if (p.equipped[item.slot] === item.id) return;
        if ((item.boss || item.title || item.rarity >= 3 || upgrade) && !confirm('Разобрать ценный предмет?')) return;
        p.shards += item.rarity;
        p.loot = p.loot.filter(x => x.id !== item.id);
      }),equipped)
    );
    bag.append(card);
  }
}
