const assert = require('node:assert/strict');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => { window.requestAnimationFrame = () => 0; });
    await page.goto(process.env.GAME_URL || 'http://127.0.0.1:3000/');
    await page.getByRole('button',{name:'Играть гостем',exact:true}).click();
    const result = await page.evaluate(seed => {
      // Advance the actual browser battle clock directly. Rendering and writes are bypassed
      // so this can cover the entire campaign quickly without changing combat rules.
      renderBattle = renderProgression = renderExpedition = numberEffect = () => {};
      save = () => true;
      $('battle').scrollIntoView = $('result').scrollIntoView = () => {};
      if (seed === null) Math.random = () => .5;
      else Math.random = () => {
        seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
        return seed / 2**32;
      };
      auto = true;
      let milliseconds = 0, story = 0, cleared = 0, fastest = Infinity, slowest = 0;
      const routeTimes = expeditionRoutes.map(() => 0);

      function upgrade() {
        const choices = [
          ['power',null,p.power*50],['armor',null,p.armor*50],['core',null,p.core*50],
          ...p.skills.map((n,i) => ['skills',i,n*35])
        ];
        choices.sort((a,b) => a[2]-b[2]);
        const [key,index,cost] = choices[0];
        if (p.gold >= cost) buy(key,index);
        if (p.shards >= p.relic*8 && p.relic < 5) rpgBuy('relic');
        else if (p.shards >= p.aether*3) rpgBuy('aether');
        for (const slot of Object.keys(slotNames)) {
          const best = p.loot.filter(x=>x.slot===slot).sort((a,b)=>(b.attack*2+b.hp)-(a.attack*2+a.hp))[0];
          if (best) p.equipped[slot] = best.id;
        }
      }

      for (let sector=0;sector<totalSectors;sector++) {
        for (let route=0;route<expeditionRoutes.length;route++) {
          for (let step=0;step<missionsPerRoute;step++) {
            const node = expeditionMission(sector,route,step);
            const before = battleTime;
            startExpedition(node);
            if (!active) throw new Error('Locked mission '+node.id);
            let ticks = 0;
            while (active && ticks++ < 25000) {
              const next = busy ? queue[0]?.at : autoAt;
              if (next === undefined) throw new Error('Battle clock stalled in '+node.id);
              advanceBattle(Math.max(0,next-battleTime));
            }
            if (!p.medals[node.id]) return {failed:node.id,wave,hp,convoy,level:level(),p,cleared,milliseconds};
            upgrade();
            const elapsed = battleTime-before;
            cleared++;
            milliseconds += elapsed;
            routeTimes[route] += elapsed;
            if (route === 0) story += elapsed;
            fastest = Math.min(fastest,elapsed);
            slowest = Math.max(slowest,elapsed);
          }
        }
      }
      return {total:totalExpeditionMissions,cleared,milliseconds,story,routeTimes,fastest,slowest,lastLevel:level()};
    },process.env.FIXED_ROLLS ? null : 113);
    const hours = ms => Math.round(ms/36000)/100;
    console.log(result.failed ? {...result,p:{gold:result.p.gold,power:result.p.power,armor:result.p.armor,skills:result.p.skills}} :
      {...result, campaignHours:hours(result.milliseconds),storyHours:hours(result.story),routeHours:result.routeTimes.map(hours)});
    assert.equal(result.failed,undefined);
    assert.equal(result.cleared,result.total);
    assert.ok(result.milliseconds >= 24*3600000, 'Full completion should offer at least 24 hours of normal-speed combat in this scenario');
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode = 1;});
