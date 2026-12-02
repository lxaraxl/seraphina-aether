const assert=require('node:assert/strict');
const {chromium}=require('playwright');

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
  try {
    for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
      const page=await browser.newPage({viewport,reducedMotion:'reduce'});
      const failures=[];
      page.on('pageerror',error=>failures.push(error.message));
      page.on('response',response=>{if(response.status()>=400) failures.push(response.url());});
      await page.goto(process.env.GAME_URL||'http://127.0.0.1:3000/');
      await page.getByText('Сервер аккаунтов не подключён · v0.14.0').waitFor();
      assert.equal(await page.locator('#aetherProgress').evaluate(el=>el.value),3);
      await page.locator('#gameApp').waitFor({state:'hidden'});
      assert.equal(await page.getByRole('heading',{name:'Клятва Эфира'}).count(),0);
      if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/menu-'+viewport.width+'.png'});
      await page.getByRole('button',{name:'Регистрация',exact:true}).click();
      await page.getByRole('dialog').getByRole('heading',{name:'Создать аккаунт'}).waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('button',{name:'Настройки',exact:true}).click();
      await page.getByRole('dialog').getByLabel('Облегчённый режим').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#gameApp').waitFor({state:'hidden'});
      await page.getByRole('button',{name:'Играть гостем',exact:true}).click();
      await page.getByRole('heading',{name:'Клятва Эфира'}).waitFor();
      await page.locator('#aetherMenu').waitFor({state:'hidden'});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.getByRole('button',{name:'Цитадель',exact:true}).click();
      const dlg=page.getByRole('dialog');
      for (const room of ['Зал Архонта','Сокровищница','Эфирная кузница','Зал славы','Сад Эфира','Вестибюль Эфира']) {
        await dlg.getByRole('button',{name:room,exact:true}).click();
        await dlg.getByRole('heading',{name:room,exact:true}).waitFor();
        await dlg.getByRole('button',{name:'Осмотреть · '+room,exact:true}).click();
      }
      await dlg.getByText('Фасады Цитадели',{exact:true}).click();
      await dlg.getByRole('heading',{name:'Трон Бесконечности',exact:true}).waitFor();
      await dlg.getByText('Фасады Цитадели',{exact:true}).click();
      if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/citadel-'+viewport.width+'.png'});
      await page.keyboard.press('Escape');
      await page.getByRole('button',{name:'Карточка рыцаря',exact:true}).click();
      await dlg.getByText('Каталог рамок',{exact:true}).click();
      await dlg.getByRole('heading',{name:'Вечность',exact:true}).waitFor();
      await page.keyboard.press('Escape');
      await page.locator('.aether-dock').getByRole('button',{name:'Вести Эфира'}).click();
      await dlg.getByText('Подробнее',{exact:true}).click();
      await dlg.getByText(/экскурсия по шести залам/).waitFor();
      assert.deepEqual(failures,[]);
      await page.close();
    }
    const page=await browser.newPage();
    await page.route('**/assets/gates.webp',route=>route.abort());
    await page.goto(process.env.GAME_URL||'http://127.0.0.1:3000/');
    await page.getByRole('button',{name:'Повторить загрузку'}).waitFor();
    await page.unroute('**/assets/gates.webp');
    await page.getByRole('button',{name:'Повторить загрузку'}).click();
    await page.getByText('Сервер аккаунтов не подключён · v0.14.0').waitFor();
    console.log('Loading and retry, guest campaign, news, six rooms, frame catalog, desktop and mobile layouts passed');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
