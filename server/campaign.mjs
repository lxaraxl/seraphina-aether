import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';
import {randomInt} from 'node:crypto';

const files=['expedition-data.js','save.js','player.js','expedition.js','field-combat.js','combat.js'];
const source=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');

const engine=new Script(files.map(file=>source(file)+(
  file==='field-combat.js'?'\nrenderProgression = renderExpedition = () => {};':''
)).join('\n')+String.raw`
numberEffect = renderBattle = () => {};
save = () => true;
auto = true;
p = incoming ? normalizeProgress(incoming) : normalizeProgress({});
let seed = rollSeed;
Math.random = () => {
  seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
  return seed / 2**32;
};
const options = () => {
  const story = nextStoryMission();
  const alternatives = [];
  for (let route=1;route<expeditionRoutes.length;route++) {
    let candidate = null;
    for (let sector=0;sector<totalSectors && !candidate;sector++) {
      for (let step=0;step<missionsPerRoute;step++) {
        if (missionUnlocked(sector,route,step) && !medal(sector,route,step)) {
          candidate = expeditionMission(sector,route,step);
          break;
        }
      }
    }
    const chosen = candidate || (missionUnlocked(0,route,0) ? expeditionMission(0,route,0) : null);
    if (chosen) alternatives.push([chosen.id,expeditionRoutes[route].name+' · '+chosen.place+' · '+chosen.title]);
  }
  return {story:story && [story.id,story.place+' · '+story.title],alternatives,
    level:level(),completed:Object.keys(p.medals).length};
};
const play = () => {
  if (!isExpeditionId(missionId)) return {invalid:true};
  const [sector,route,step] = missionId.split('-').map(Number);
  if (!missionUnlocked(sector,route,step)) return {invalid:true};
  const operation = expeditionMission(sector,route,step);
  const oldGold = p.gold;
  startExpedition(operation);
  let ticks = 0;
  while (active && ticks++ < 25000) {
    const next = busy ? queue[0]?.at : autoAt;
    if (next === undefined) throw Error('Battle clock stalled');
    advanceBattle(Math.max(0,next-battleTime));
  }
  if (active) throw Error('Battle exceeded tick budget');
  const win = p.gold>oldGold;
  if (win) {
    const choices = [
      ['power',null,p.power*50],['armor',null,p.armor*50],['core',null,p.core*50],
      ...p.skills.map((n,i)=>['skills',i,n*35])
    ];
    choices.sort((a,b)=>a[2]-b[2]);
    const [key,index,cost] = choices[0];
    if (p.gold>=cost) buy(key,index);
    if (p.shards>=p.relic*8 && p.relic<5) rpgBuy('relic');
    else if (p.shards>=p.aether*3) rpgBuy('aether');
    for (const slot of Object.keys(slotNames)) {
      const best = p.loot.filter(item=>item.slot===slot).sort((a,b)=>(b.attack*2+b.hp)-(a.attack*2+a.hp))[0];
      if (best) p.equipped[slot]=best.id;
    }
  }
  return {win,rift:route===3,drop:Boolean(lastDrop),elapsed:battleTime,hp,progress:p,...options()};
};
missionId===null ? options() : play();
`);

// The existing battle loop runs here with its presentation adapters disabled.
function surface() {
  const noop=()=>{};
  const element={classList:{add:noop,remove:noop,toggle:noop,contains:()=>true},style:{},dataset:{},
    append:noop,remove:noop,replaceChildren:noop,setAttribute:noop,scrollIntoView:noop,children:[]};
  element.querySelector=()=>({...element});
  return element;
}
export function runCampaign(incoming,missionId=null) {
  const elements=new Map();
  const document={
    createElement:surface,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id,surface());
      return elements.get(id);
    }
  };
  return engine.runInNewContext({
    document,incoming,missionId,rollSeed:randomInt(0,2**32),effects:[],
    localStorage:{getItem:()=>null}
  },{timeout:1000});
}
