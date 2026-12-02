const assert = require('node:assert/strict');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM,
    args: ['--no-sandbox']
  });
  const errors = [];
  const page = await browser.newPage({viewport:{width:844,height:390}, isMobile:true, hasTouch:true});
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (['error','warning'].includes(message.type())) errors.push(message.text());
  });
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.status()+' '+response.url());
  });
  try {
    await page.addInitScript(() => {Math.random = () => .5});
    await page.goto(process.env.GAME_URL || 'http://127.0.0.1:3000/');
    await page.getByRole('button',{name:'Играть гостем',exact:true}).click();
    const begin = async (chapter = 0) => {
      if (!await page.locator('#legacyCampaign').evaluate(el => el.open)) await page.locator('#legacyCampaign summary').click();
      await page.locator('#chapters button').nth(chapter).click();
      await page.locator('#dialog button').click();
      await page.locator('#dialog button').click();
    };
    const battle = await page.locator('#battle').boundingBox();
    assert.equal(battle, null);
    await begin();
    const missingAtlases = await page.evaluate(() => Object.values(atlases).reduce((n,bank) => n+Object.keys(bank).length,0));
    if (missingAtlases !== 18) await page.waitForFunction(() => Object.values(atlases).reduce((n,bank) => n+Object.keys(bank).length,0) === 18);
    await page.locator('#expandBattle').click();
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/after-mobile-landscape.png'});
    await page.locator('#enemyTwo').tap();
    await page.locator('#actions button').first().click();
    assert.deepEqual(await page.evaluate(() => foes.map(x=>x.hp)), [60,60]);
    await page.locator('#pause').click();
    const before = await page.evaluate(() => [battleTime,$('hero').querySelector('canvas').dataset.frame]);
    await page.waitForTimeout(450);
    assert.deepEqual(await page.evaluate(() => [battleTime,$('hero').querySelector('canvas').dataset.frame]),before);
    await page.locator('#pause').click();
    await page.waitForFunction(() => foes[1].hp < 60 && foes[1].mode === 'hit');
    await page.locator('#speed').click();
    await page.locator('#auto').click();
    await page.waitForFunction(() => wave === 2);
    if (process.env.SHOTS) {
      await page.waitForFunction(() => !$('bossIntro').classList.contains('show'));
      await page.screenshot({path:process.env.SHOTS+'/after-archon.png'});
    }
    await page.waitForFunction(() => $('bossWarning').textContent.includes('Разлом Бездны'));
    await page.waitForFunction(() => foes[0].rage);
    await page.locator('#result').waitFor({timeout:40000});
    assert.equal(await page.locator('#resultTitle').textContent(),'Победа');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('seraphina-v1')));
    assert.equal(saved.gold,60);
    assert.equal(saved.open,1);
    assert.equal(saved.xp,100);
    assert.ok(saved.loot[0].boss);
    await page.reload();
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.evaluate(() => {
      const legacy = {gold:432,xp:400,open:4,power:1,skills:[1,1,1,1],equipped:{},loot:[]};
      localStorage.setItem('seraphina-v1',JSON.stringify(legacy));
    });
    await page.reload();
    await begin(4);
    await page.locator('#speed').click();
    await page.locator('#auto').click();
    await page.locator('#result').waitFor({timeout:40000});
    assert.equal(await page.locator('#resultTitle').textContent(),'Поражение');
    assert.equal(await page.evaluate(() => p.gold),432);
    await page.getByRole('button',{name:'Вернуться к кампании'}).click();
    await page.locator('#gameNav').getByRole('button',{name:'Настройки'}).click();
    const file = page.locator('#saveFile');
    await file.setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{}')});
    await page.getByRole('status').filter({hasText:'отсутствуют'}).waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('seraphina-v1')).gold),432);
    page.once('dialog', dialog => dialog.accept());
    await file.setInputFiles({name:'legacy.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({gold:778,xp:900,open:2,power:4,shards:3,skills:[2,3,4,5],
        loot:[{id:'ring1',slot:'ring',attack:3,hp:7,rarity:3}],equipped:{ring:'ring1'}}))});
    await page.getByRole('status').filter({hasText:'загружено'}).waitFor();
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#exportSave').click();
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(),'seraphina-save.json');
    await page.reload();
    assert.deepEqual(await page.evaluate(() => [p.gold,p.saveVersion,p.skills,lootStat('hp')]),[778,2,[2,3,4,5],7]);
    await page.locator('nav button').nth(1).click();
    await page.locator('#lootFilter').selectOption('armor');
    assert.match(await page.locator('#lootBag').textContent(),/нет предметов/);
    await page.locator('#lootFilter').selectOption('ring');
    await page.locator('#lootBag button').filter({hasText:'Улучшить'}).click();
    assert.equal(await page.evaluate(() => lootStat('hp')),11);
    await page.locator('#lootSlots button').filter({hasText:'Снять'}).click();
    assert.equal(await page.evaluate(() => lootStat('hp')),0);
    page.once('dialog', dialog => dialog.dismiss());
    await page.locator('#lootBag button').filter({hasText:'Разобрать'}).click();
    assert.equal(await page.evaluate(() => p.loot.length),1);
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#lootBag button').filter({hasText:'Разобрать'}).click();
    assert.equal(await page.evaluate(() => p.loot.length),0);
    assert.deepEqual(errors,[]);
    console.log('Combat, pause, speed, AUTO, rewards, loss, legacy progress, inventory, assets and mobile overflow passed');
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode = 1});
