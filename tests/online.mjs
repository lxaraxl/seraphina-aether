import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';

const temp=await mkdtemp(join(tmpdir(),'citadels-test-'));
const mailbox=join(temp,'mail');
const news=join(temp,'news.json');
const database=join(temp,'test.sqlite');
const port=18787;
const origin=process.env.GAME_URL?new URL(process.env.GAME_URL).origin:'http://127.0.0.1:3000';
const password='Ethereal-Test-only-77';
const server=spawn(process.execPath,['--import','./tests/server-mail.mjs','server/server.mjs'],{
  env:{...process.env,PORT:String(port),AETHER_DB:database,TEST_MAILBOX:mailbox,GAME_ORIGIN:origin,
    AETHER_NEWS_FILE:news,RESEND_API_KEY:'test-unused',AETHER_FROM:'test@example.com',AETHER_PIONEERS:'knight77'},
  stdio:'inherit'
});
const base='http://127.0.0.1:'+port;
async function api(path,method='GET',data,token,expected=200) {
  const res=await fetch(base+path,{
    method,headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{}),...(data?{'Content-Type':'application/json'}:{})},
    body:data&&JSON.stringify(data)
  });
  const result=await res.json();
  assert.equal(res.status,expected,path+' '+JSON.stringify(result));
  return result;
}
async function mailToken(to,type) {
  for (let i=0;i<30;i++) {
    const rows=(await readFile(mailbox,'utf8').catch(()=> '')).trim().split('\n').filter(Boolean).map(JSON.parse);
    const email=rows.findLast(m=>m.to===to&&new URL(m.text).hash.startsWith('#'+type+'='));
    if (email) return new URLSearchParams(new URL(email.text).hash.slice(1)).get(type);
    await delay(50);
  }
  assert.fail('Missing '+type+' email');
}
async function signup(login) {
  const email=login.toLowerCase()+'@example.com';
  const registration={login,nickname:login,email,password};
  const response=await api('/auth/register','POST',registration);
  assert.deepEqual(await api('/auth/register','POST',registration),response);
  await api('/auth/login','POST',{identity:login,password},null,401);
  const token=await mailToken(email,'verify');
  await api('/auth/verify','POST',{token});
  await api('/auth/verify','POST',{token},null,400);
  const loginResult=await api('/auth/login','POST',{identity:login+'@aether',password});
  assert.equal(loginResult.profile.knight,login+'@aether');
  return loginResult;
}
try {
  await writeFile(news,'[]');
  for (let i=0;i<40;i++) {
    try { await api('/status'); break; } catch (error) {if (i===39) throw error;await delay(100);}
  }
  const first=await signup('Knight77');
  const second=await signup('Keeper78');
  const A=first.token,B=second.token;
  const act=(action,data={},who=A,expected=200)=>api('/order','POST',{action,...data},who,expected);
  await api('/order','GET',null,null,401);
  const profile=await api('/profile?id='+first.profile.id);
  for (const key of ['email','password','verified','token']) assert.ok(!(key in profile));
  const progress={gold:33,xp:200,power:2,open:1,skills:[1,1,1,1],medals:{'0-0-0':3}};
  await api('/save','PUT',{revision:0,progress:{gold:'oops'}},A,400);
  const saved=await api('/save','PUT',{revision:0,progress},A);
  assert.equal(saved.revision,1);
  const duplicate=await api('/save','PUT',{revision:0,progress},A,409);
  assert.equal(duplicate.details.progress.gold,33);
  assert.deepEqual((await api('/campaign','GET',null,A)).story[0],'0-0-0');
  await api('/campaign','POST',{mission:'39-0-6',win:true},A,400);
  const battle=await api('/campaign','POST',{mission:'0-0-0'},A);
  assert.equal(battle.win,true);
  assert.equal(battle.wins,1);
  assert.equal((await api('/profile?id='+first.profile.id)).stats.wins,1);
  assert.equal((await api('/campaign','GET',null,B)).wins,0);
  const added=await act('create',{name:'Серебряный круг',description:'Дозор врат',open:false,crest:1});
  assert.equal(added.role,5);
  const guild=added.guild.id;
  await act('apply',{guild},B);
  assert.equal((await api('/order','GET',null,A)).requests[0].id,second.profile.id);
  await act('accept-apply',{target:second.profile.id});
  await act('charter',{description:'Проверенный устав',crest:2,open:true});
  await act('charter',{description:'Подмена',crest:1,open:false},B,403);
  for (const who of [A,B]) {
    const {clues}=await act('patrol',{},who);
    await act('daily',{answer:'wrong'},who,400);
    await act('daily',{answer:clues.join('')},who);
    await act('patrol',{},who,400);
  }
  await act('weekly',{},B);
  await act('weekly',{},A,400);
  assert.equal((await api('/orders','GET',null,B))[0].glory,14);
  await act('purchase',{item:'moon-banner'},B,403);
  const purchase=await act('purchase',{item:'moon-banner'});
  assert.equal(purchase.treasury.shards,20);
  await act('purchase',{item:'moon-banner'},A,400);
  await act('donate',{amount:100},B,400);
  await act('donate',{amount:8},B);
  await act('place',{item:'moon-banner',room:'vestibule',slot:'banner'});
  const upgraded=await act('upgrade',{room:'vestibule'});
  assert.equal(upgraded.treasury.seals,3);
  assert.equal(upgraded.rooms[0].level,2);
  assert.deepEqual((await api('/order','GET',null,B)).placement,upgraded.placement);
  assert.equal((await api('/order','GET',null,B)).treasury.shards,28);
  await act('chat',{message:'Привет из Цитадели'},B);
  await act('chat',{message:'Ещё'},B,429);
  const state=await api('/order','GET',null,A);
  assert.equal(state.messages[0].body,'Привет из Цитадели');
  await act('moderate',{messageId:state.messages[0].id});
  await act('transfer',{target:second.profile.id},B,403);
  await act('transfer',{target:second.profile.id});
  assert.equal((await api('/order','GET',null,B)).role,5);
  const unlocked=await api('/me','GET',null,A);
  assert.ok(unlocked.collection.includes('pioneer'));
  await api('/me','POST',{nickname:'Первый',title:'pioneer',frame:'crimson',avatar:1,background:2,favorites:['pioneer']},A);
  const badge=await api('/profile?id='+first.profile.id);
  assert.equal(badge.title,'pioneer');
  assert.equal(badge.frame,'crimson');
  assert.deepEqual(badge.favorites,['pioneer']);
  await api('/me','POST',{nickname:'Первый',title:'legend',frame:'eternity',avatar:1,background:2},A,400);
  if (process.env.GAME_URL) {
    const {chromium}=createRequire(import.meta.url)('playwright');
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
    try {
      const page=await browser.newPage({viewport:{width:390,height:844}});
      await page.route('**/src/online-config.mjs',route=>route.fulfill({contentType:'text/javascript',body:'export const apiOrigin='+JSON.stringify(base)}));
      await page.goto(process.env.GAME_URL);
      await page.getByText('Сервер доступен · v0.14.0').waitFor();
      await page.locator('#gameApp').waitFor({state:'hidden'});
      await page.getByRole('button',{name:'Войти',exact:true}).click();
      const dlg=page.getByRole('dialog');
      await dlg.getByLabel('Логин, внутренний адрес или email').fill('Knight77');
      await dlg.getByLabel('Пароль',{exact:true}).fill(password);
      await dlg.locator('form').getByRole('button',{name:'Вход в Эфир'}).click();
      await dlg.getByText('Две версии прогресса').waitFor();
      await page.locator('#gameApp').waitFor({state:'visible'});
      await page.locator('#aetherMenu').waitFor({state:'hidden'});
      page.once('dialog',dialog=>dialog.accept());
      await dlg.getByRole('button',{name:'Загрузить облачную копию'}).click();
      await dlg.getByRole('button',{name:'Отправить прогресс в облако'}).waitFor();
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('seraphina-v1')).gold),33);
      await page.keyboard.press('Escape');
      await page.getByRole('button',{name:'Ордены',exact:true}).click();
      await dlg.getByText('Серебряный круг',{exact:false}).first().waitFor();
      await dlg.getByRole('button',{name:'В Цитадель'}).click();
      await dlg.getByRole('button',{name:'Знамя полумесяца'}).waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('button',{name:'Аккаунт',exact:true}).click();
      await dlg.getByRole('button',{name:'Выйти',exact:true}).click();
      await page.locator('#aetherMenu').waitFor({state:'visible'});
      await page.locator('#gameApp').waitFor({state:'hidden'});
    } finally {await browser.close();}
  }
  const stamp=Date.now();
  await writeFile(news,JSON.stringify([{id:'stable-gift',type:'gift',title:'Тестовый подарок',body:'Разовая награда',date:new Date(stamp-2000),reward:{currency:'crystals',amount:3,award:'ember'}}]));
  await api('/news/claim','POST',{id:'stable-gift'},A);
  await api('/news/claim','POST',{id:'stable-gift'},A,400);
  assert.equal((await api('/order','GET',null,A)).wallet.crystals,3);
  assert.ok((await api('/me','GET',null,A)).collection.includes('ember'));
  await writeFile(news,JSON.stringify([{id:'maintenance-test',type:'maintenance',title:'Тест',body:'Проверка',date:new Date(stamp-2000),start:new Date(stamp-1000),end:new Date(stamp+60000),priority:3}]));
  assert.equal((await api('/status')).interruption.id,'maintenance-test');
  assert.equal((await api('/news')).length,1);
  await act('chat',{message:'Обслуживание'},B,503);
  assert.equal((await api('/save','GET',null,A)).progress.gold,33);
  await api('/auth/forgot','POST',{identity:'knight77@example.com'});
  const reset=await mailToken('knight77@example.com','reset');
  await api('/auth/reset','POST',{token:reset,password:password+'2'});
  await api('/auth/reset','POST',{token:reset,password:password+'3'},null,400);
  await api('/me','GET',null,A,401);
  const fresh=await api('/auth/login','POST',{identity:'knight77@example.com',password:password+'2'});
  assert.equal((await api('/save','GET',null,fresh.token)).revision,1);
  const db=new DatabaseSync(database);
  const privateData=db.prepare('SELECT password FROM accounts').all();
  assert.ok(privateData.every(row=>!row.password.includes(password) && row.password.length===161));
  db.close();
  assert.equal((await fetch(base+'/news',{headers:{Origin:'https://unrelated.example'}})).status,403);
  console.log('Registration, email links (test transport), sessions, saves, two accounts, permissions, treasury, decor, chat, achievements, maintenance passed');
} finally {
  server.kill();
  if (server.exitCode===null && server.signalCode===null) await new Promise(resolve=>server.once('exit',resolve));
  await rm(temp,{recursive:true,force:true});
}
