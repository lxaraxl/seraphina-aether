const assert = require('node:assert/strict');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
  const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const failures = [];
  page.on('pageerror',error => failures.push(error.message));
  page.on('console',message => {
    if (['error','warning'].includes(message.type())) failures.push(message.text());
  });
  page.on('response',response => {
    if (response.status() >= 400) failures.push(response.status()+' '+response.url());
  });
  try {
    await page.addInitScript(() => { Math.random = () => .5; });
    await page.goto(process.env.GAME_URL || 'http://127.0.0.1:3000/');
    await page.getByRole('button',{name:'Играть гостем',exact:true}).click();
    await page.getByRole('heading',{name:'Клятва Эфира'}).waitFor();
    assert.equal(await page.locator('#expeditionRoutes button').count(),6);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/expedition-map.png'});
    await page.getByRole('button',{name:'Эвакуация',exact:true}).tap();
    assert.equal(await page.locator('#expeditionMissions button:enabled').count(),0);
    await page.getByRole('button',{name:'Начать поход'}).tap();
    await page.locator('#waveLabel').filter({hasText:'Волна 1 / 3'}).waitFor();
    await page.locator('#speed').tap();
    await page.locator('#auto').tap();
    await page.waitForFunction(() => wave === 2);
    await page.setViewportSize({width:844,height:390});
    await page.locator('#expandBattle').tap();
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/expedition-battle.png'});
    await page.getByRole('heading',{name:'Победа',exact:true}).waitFor({timeout:150000});
    const result = await page.evaluate(() => JSON.parse(localStorage.getItem('seraphina-v1')));
    assert.equal(result.medals['0-0-0'] >= 1,true);
    assert.equal(result.gold,26);
    await page.getByRole('button',{name:'Следующее задание'}).tap();
    await page.locator('#battleChapter').filter({hasText:'Знак ордена'}).waitFor();
    page.once('dialog',dialog=>dialog.accept());
    await page.getByRole('button',{name:'Отойти'}).tap();
    await page.getByRole('heading',{name:'Клятва Эфира'}).waitFor();
    await page.reload();
    await page.getByRole('button',{name:'Продолжить сюжет'}).tap();
    await page.locator('#battleChapter').filter({hasText:'Знак ордена'}).waitFor();
    assert.equal(await page.evaluate(() => p.medals['0-0-1']),undefined);
    assert.deepEqual(failures,[]);
    console.log('Expedition map, mobile controls, real-time wave clear, reward, retreat and resume passed');
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode = 1});
