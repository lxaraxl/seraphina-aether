import {apiOrigin} from './online-config.mjs';
import {rooms, currencies, roles, skins, decor, titles, frames} from './citadel-data.mjs';

const menu = $('aetherMenu');
const game = $('gameApp');
const dialog = $('aetherDialog');
const panel = $('aetherPanel');
const notice = $('aetherNotice');
const onlineLabel = $('aetherStatus');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const date = value => new Date(value).toLocaleString('ru-RU',{dateStyle:'medium',timeStyle:'short'});
const read = (storage,key) => { try { return storage.getItem(key); } catch { return null; } };
const write = (storage,key,value) => { try { value===null?storage.removeItem(key):storage.setItem(key,value); } catch {} };
let token = read(sessionStorage,'aether-session');
const entryLink=new URLSearchParams(location.hash.slice(1));
let status, currentPanel, own, order, localConflict, revision, requestVersion=0, syncTimer, syncToken;
let selectedRoom=0;
let lite = read(localStorage,'aether-lite')==='1' || navigator.connection?.saveData;
let music, audio, oscillatorTimer;
const tips = ['Эфирный щит помогает пережить импульс разлома.','Реликвии экспедиции требуют навыка, указанного в задании.','Приказ охраны снимает полевые барьеры.'];
const symbols = ['✦','♜','☾','❖','♞','⚜'];

function node(tag, value, className) {
  const element=document.createElement(tag);
  if (value) element.textContent=value;
  if (className) element.className=className;
  return element;
}
function button(label, action, disabled=false) {
  const element=node('button',label);
  element.type='button';
  element.disabled=disabled;
  element.onclick=()=>execute(action,element);
  return element;
}
async function execute(action,element) {
  if (element) element.disabled=true;
  const version=requestVersion;
  try {
    notice.textContent='';
    await action();
  } catch (error) {
    if (version===requestVersion) notice.textContent=error.message;
  } finally { if (element) element.disabled=false; }
}
function controls(...elements) {
  const container=node('div','','aether-controls');
  container.append(...elements);
  return container;
}
function card(title,subtitle,...elements) {
  const item=node('article','','aether-card');
  item.append(node('h3',title));
  if (subtitle) item.append(node('p',subtitle));
  item.append(...elements);
  return item;
}
function grid(...items) {
  const result=node('div','','aether-grid');
  result.append(...items);
  return result;
}
function details(label,...elements) {
  const element=node('details');
  element.append(node('summary',label),...elements);
  return element;
}
function image(path,alt) {
  const img=node('img');
  img.src=path; img.alt=alt; img.loading='lazy';
  return img;
}
function form(label, fields, submit) {
  const element=node('form','','aether-form');
  for (const [name,caption,type,value,opts] of fields) {
    const field=node('label',caption);
    const input=node(type==='select'?'select':type==='textarea'?'textarea':'input');
    input.name=name;
    if (type==='select') {
      input.replaceChildren(...opts.map(([id,text])=>new Option(text,id)));
      input.value=value;
    } else if (type==='textarea') {
      input.value=value||'';
      input.maxLength=1000;
    } else if (type==='checkbox') {
      input.type='checkbox';
      input.checked=Boolean(value);
    } else {
      input.type=type;
      input.value=value||'';
      input.required=type!=='file';
      if (type==='file') input.accept='image/png,image/jpeg,image/webp';
      if (type==='password') {input.minLength=12;input.maxLength=128;input.autocomplete=name==='password'?'current-password':'new-password';}
      if (type==='email') input.autocomplete='email';
      if (type==='number') {input.min=1;input.max=100;}
      if (type==='text') input.maxLength=350;
    }
    field.append(input);
    element.append(field);
  }
  const go=node('button',label);
  element.append(go);
  element.onsubmit=event=>{
    event.preventDefault();
    execute(()=>submit(Object.fromEntries(new FormData(element)),element),go);
  };
  return element;
}
async function api(path,method='GET',data) {
  if (!apiOrigin) throw new Error('Сетевой сервис ещё не подключён. Кампания доступна в гостевом режиме.');
  let response;
  try {
    response=await fetch(apiOrigin.replace(/\/$/,'')+path,{
      method,signal:AbortSignal.timeout(6000),
      headers:{...(data?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},
      body:data?JSON.stringify(data):undefined
    });
  } catch { throw new Error('Нет соединения с Эфиром. Проверьте сеть и повторите.'); }
  const result=await response.json();
  if (!response.ok) throw Object.assign(new Error(result.message),{status:response.status,details:result.details});
  return result;
}
async function connection() {
  if (!apiOrigin) {
    onlineLabel.textContent='Сервер аккаунтов не подключён · v0.14.0';
    return;
  }
  try {
    status=await api('/status');
    onlineLabel.textContent=(status.interruption?'Технические работы': 'Сервер доступен')+' · v0.14.0';
  } catch {
    status=null;
    onlineLabel.textContent='Сервер недоступен · v0.14.0';
  }
}
function enterGame(focus=true) {
  if (!game.hidden) return;
  menu.hidden=true;
  game.hidden=false;
  if (!active && !busy) view(0);
  window.scrollTo(0,0);
  if (focus && !dialog.open) $('gameNav').querySelector('button').focus({preventScroll:true});
}
function returnToEntry() {
  game.hidden=true;
  menu.hidden=false;
  write(sessionStorage,'aether-guest',null);
  if (active && !paused) togglePause();
  window.scrollTo(0,0);
}
function setToken(value) {
  token=value;
  write(sessionStorage,'aether-session',value);
  if (value) write(sessionStorage,'aether-guest',null);
  if (!value) {
    own=null; order=null; revision=undefined; localConflict=null;
    clearTimeout(syncTimer);
    returnToEntry();
  }
}
const originalSave=save;
save=()=>{
  const saved=originalSave();
  if (saved && token && revision!==undefined && !localConflict) {
    clearTimeout(syncTimer);
    syncTimer=setTimeout(()=>execute(upload),1000);
  }
  return saved;
};
async function readCloud() {
  const identity=token;
  const result=await api('/save');
  if (identity!==token) return;
  if (incompatibleSave) throw new Error('Локальное сохранение защищено. Сначала экспортируйте его в настройках.');
  if (result.progress && JSON.stringify(normalizeProgress(result.progress))!==JSON.stringify(p)) {
    localConflict=result;
    revision=undefined;
  } else {
    localConflict=null;
    revision=result.revision || undefined;
  }
}
async function upload() {
  if (!token || syncToken===token || revision===undefined || localConflict || incompatibleSave) return;
  const identity=token;
  syncToken=identity;
  const fingerprint=JSON.stringify(p);
  try {
    const result=await api('/save','PUT',{revision,progress:p});
    if (identity!==token) return;
    revision=result.revision;
    if (fingerprint!==JSON.stringify(p)) syncTimer=setTimeout(()=>execute(upload),1000);
  } catch (error) {
    if (identity!==token) return;
    if (error.status===409) { localConflict=error.details;revision=undefined; }
    onlineLabel.textContent=error.message;
    throw error;
  } finally { if (syncToken===identity) syncToken=null; }
}
function applyCloud() {
  if (active||busy) throw new Error('Закончите бой перед заменой сохранения.');
  if (!confirm('Заменить локальный прогресс облачной копией?')) return;
  const progress=normalizeProgress(localConflict.progress,true);
  localStorage.setItem(saveKey,JSON.stringify(progress));
  p=progress;
  revision=localConflict.revision;
  localConflict=null;
  render();
  show('account');
}

const labels={login:'Вход в Эфир',register:'Создать аккаунт',forgot:'Восстановление пароля',resend:'Подтверждение почты',reset:'Новый пароль',account:'Аккаунт',order:'Ордены Эфира',citadel:'Цитадель',profile:'Карточка рыцаря',news:'Вести Эфира',feedback:'Сообщить об ошибке',campaign:'Серверный поход',settings:'Настройки'};
let linkToken;
async function show(name) {
  const version=++requestVersion;
  currentPanel=name;
  $('aetherDialogTitle').textContent=labels[name];
  restorePreferences();
  panel.replaceChildren();
  notice.textContent='';
  if (!dialog.open) dialog.showModal();
  try {
    if (['login','register','forgot','resend','reset'].includes(name)) authPanel(name);
    if (name==='feedback') feedback();
    if (name==='settings') panel.append($('aetherPreferences'));
    if (name==='news') await newsPanel(version);
    if (name==='account') await accountPanel(version);
    if (name==='profile') await profilePanel(version);
    if (name==='campaign') await verifiedPanel(version);
    if (name==='order') await orderPanel(version);
    if (name==='citadel') {
      if (token) order=await api('/order');
      if (version===requestVersion) citadelPanel();
    }
  } catch (error) {
    if (version!==requestVersion) return;
    if (error.status===401 && token) {
      setToken(null);
      await show('login');
      notice.textContent='Сессия истекла. Войдите снова.';
    } else if (name==='citadel') {
      order=null;
      citadelPanel();
      notice.textContent=error.message;
    } else {
      notice.textContent=error.message;
      panel.append(button('Повторить',()=>show(name)));
    }
  }
}
function authPanel(mode) {
  if (!apiOrigin) panel.append(node('p','Онлайн-аккаунты станут доступны после подключения сервера. Гостевой прогресс хранится в браузере.'));
  const identity=['identity','Логин, внутренний адрес или email','text'];
  const password=['password','Пароль','password'];
  const fields={
    login:[identity,password],
    register:[['login','Логин · 3–24 латинских символа','text'],['nickname','Никнейм','text'],['email','Email для подтверждения','email'],['newPassword','Пароль · от 12 символов','password']],
    forgot:[identity],resend:[identity],reset:[['newPassword','Новый пароль','password']]
  };
  const submit=form(labels[mode],fields[mode],async data=>{
    if (data.newPassword) {data.password=data.newPassword;delete data.newPassword;}
    if (mode==='reset') data.token=linkToken;
    const result=await api('/auth/'+mode,'POST',data);
    if (mode==='login') {
      setToken(result.token); own=result.profile;
      try { await readCloud(); } catch (error) { onlineLabel.textContent=error.message; }
      enterGame();
      if (localConflict) await show('account');
      else {
        dialog.close();
        $('gameNav').querySelector('button').focus({preventScroll:true});
      }
    } else notice.textContent=result.message;
  });
  submit.querySelector('button').disabled=!apiOrigin;
  panel.append(submit,controls(button('Войти',()=>show('login')),button('Восстановить пароль',()=>show('forgot')),button('Повторить письмо',()=>show('resend'))));
}
async function accountPanel(version) {
  if (!token) {
    panel.append(node('p','Вы играете гостем. Кампания сохраняется на этом устройстве.'),controls(button('Войти',()=>show('login')),button('Регистрация',()=>show('register')),button('Выйти в меню',()=>{returnToEntry();dialog.close();},active||busy)));
    return;
  }
  const sessions=await api('/sessions');
  if (version!==requestVersion) return;
  panel.append(node('p',own?.knight||'Ваш аккаунт'),controls(
    button('Проверить облачное сохранение',async()=>{await readCloud();await show('account');}),
    button('Отправить прогресс в облако',async()=>{if (revision===undefined) revision=0;await upload();notice.textContent='Прогресс сохранён в облаке.';},Boolean(localConflict)||incompatibleSave),
    button('Выйти',async()=>{await api('/auth/logout','POST',{});setToken(null);dialog.close();},active||busy)
  ));
  if (localConflict) panel.append(card('Две версии прогресса',
    'Облачная копия от '+date(localConflict.updated)+' · заданий '+Object.keys(localConflict.progress.medals||{}).length+
    ' · локально '+Object.keys(p.medals).length,
    controls(button('Загрузить облачную копию',applyCloud),button('Оставить локальную',async()=>{
      if (!confirm('Заменить облачную копию локальным прогрессом?')) return;
      revision=localConflict.revision; localConflict=null;
      await upload(); await show('account');
    }))));
  panel.append(details('Активные сессии',...sessions.map(info=>card(info.current?'Текущее устройство':'Другое устройство',date(info.created)+' · '+info.device,
    button('Завершить сессию',async()=>{
      await api('/sessions','POST',{id:info.id});
      if (info.current) {setToken(null);dialog.close();}
      else await show('account');
    },info.current&&(active||busy))))));
}
const newsLabels={news:'Новости',update:'Обновление',event:'Событие',gift:'Подарок',admin:'Объявление',maintenance:'Технические работы'};
async function newsPanel(version) {
  const release={type:'update',title:'Цитадели Эфира',body:'Новая заставка, карточка рыцаря и экскурсия по шести залам Цитадели. Кампания и старые сохранения доступны гостям.',date:'2026-12-02T00:00:00Z',priority:0};
  let remote=[];
  if (apiOrigin) {
    try {remote=await api('/news');}
    catch (error) {if (version===requestVersion) notice.textContent=error.message;}
  }
  if (version!==requestVersion) return;
  panel.append(grid(...[release,...remote].sort((a,b)=>(b.priority||0)-(a.priority||0)||Date.parse(b.date)-Date.parse(a.date)).map(item=>{
    const info=details('Подробнее',node('p',item.body));
    const time=node('p','');
    if (item.type==='maintenance') {
      const start=Date.parse(item.start),end=Date.parse(item.end);
      time.dataset.maintenance=JSON.stringify([start,end]);
    }
    const result=card(item.title,newsLabels[item.type]+' · '+date(item.date)+' · Приоритет '+(item.priority||0),time,info);
    if (item.claimable && token) result.append(button('Получить награду',async()=>{
      notice.textContent=(await api('/news/claim','POST',{id:item.id})).message;
    }));
    if (typeof item.image==='string' && /^https:\/\//.test(item.image)) result.prepend(image(item.image,''));
    return result;
  })));
  updateCountdowns();
}
function updateCountdowns() {
  for (const time of panel.querySelectorAll('[data-maintenance]')) {
    const [start,end]=JSON.parse(time.dataset.maintenance);
    const current=Date.now();
    const remaining=Math.ceil(((current<start?start:end)-current)/1000);
    const clock=[Math.floor(remaining/3600),Math.floor(remaining%3600/60),remaining%60].map(x=>String(x).padStart(2,'0')).join(':');
    time.textContent=date(start)+' — '+date(end)+' ('+zone+') · '+(current<start?'Запланировано · '+clock:current<end?'Идёт · '+clock:'Завершено');
    time.title=new Date(start).toISOString()+' — '+new Date(end).toISOString();
  }
}
function feedback() {
  panel.append(node('p','Скачайте отчёт и при желании приложите его к задаче GitHub. Скриншот включается только по вашему выбору.'));
  panel.append(form('Скачать отчёт',[['description','Что произошло?','textarea'],['shot','Скриншот (необязательно)','file']],async data=>{
    if (!data.description.trim()) throw new Error('Добавьте описание ошибки.');
    const report={version:'0.14.0',description:data.description.trim(),device:navigator.userAgent,screen:[innerWidth,innerHeight],created:new Date().toISOString()};
    if (data.shot.size) {
      if (data.shot.size>2_000_000||!['image/png','image/jpeg','image/webp'].includes(data.shot.type)) throw new Error('Выберите PNG, JPEG или WebP до 2 МБ.');
      report.screenshot=await new Promise((resolve,reject)=>{
        const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(data.shot);
      });
    }
    const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
    const link=node('a');link.href=url;link.download='seraphina-report.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }));
  const issue=node('a','Открыть задачи GitHub');
  issue.href='https://github.com/lxaraxl/seraphina-aether/issues/new';
  issue.target='_blank';issue.rel='noopener';
  panel.append(issue);
}
function numbers(label,values) {
  return details(label,...Object.entries(currencies).map(([id,name])=>node('p',name+' · '+(values?.[id]||0))));
}
async function guildAction(action,extra={}) {
  order=await api('/order','POST',{action,...extra});
  await show(currentPanel);
}
async function patrolPanel() {
  const challenge=await api('/order','POST',{action:'patrol'});
  const runes=['✦','☾','❖','♜'];
  const clue=node('p',challenge.clues.map(i=>runes[i]).join('  '),'aether-runes');
  const input=node('p','Выберите руны в указанном порядке.');
  let answer='';
  const keys=controls(...runes.map((rune,i)=>button(rune,async()=>{
    if (answer.length===5) return;
    answer+=i;
    input.textContent=Array.from(answer,x=>runes[Number(x)]).join(' ');
    if (answer.length===5) await guildAction('daily',{answer});
  })));
  panel.replaceChildren(node('h3','Дозор у эфирных врат'),clue,input,keys,
    controls(button('Очистить',()=>{answer='';input.textContent='Повторите узор рун.';}),button('К Ордену',()=>show('order'))));
}
function profileLink(id,name) {
  return button(name,async()=>{
    const version=++requestVersion;
    const profile=await api('/profile?id='+encodeURIComponent(id));
    if (version!==requestVersion) return;
    $('aetherDialogTitle').textContent='Карточка рыцаря';
    panel.replaceChildren(profileCard(profile),button('К Ордену',()=>show('order')));
  });
}
async function orderPanel(version) {
  if (!token) {
    panel.append(card('Ордены Эфира','Войдите для участия в общем Ордене.',controls(button('Войти',()=>show('login')),button('Осмотреть Цитадель',()=>show('citadel')))));
    return;
  }
  order=await api('/order');
  if (version!==requestVersion) return;
  const {guild,role}=order;
  if (!guild) {
    const results=node('div','','aether-grid');
    panel.append(node('h3','Рейтинг Орденов'));
    async function search(q='') {
      const rows=await api('/orders?q='+encodeURIComponent(q));
      if (version!==requestVersion) return;
      results.replaceChildren(...rows.map(g=>card(symbols[g.crest]+' '+g.name,g.description,node('p','Слава · '+g.glory),
        button(g.open?'Вступить':'Подать заявку',()=>guildAction('apply',{guild:g.id})))));
      if (!rows.length) results.append(node('p','Ордены не найдены.'));
    }
    const searchForm=form('Поиск',[['q','Название Ордена','text']],data=>search(data.q));
    searchForm.elements.q.required=false;
    panel.append(searchForm,results,
      ...order.invites.map(inv=>card('Приглашение · '+inv.name,'',button('Принять',()=>guildAction('accept-invite',{guild:inv.guild})))),
      details('Основать Орден',form('Основать',[
        ['name','Название','text'],['description','Описание','textarea'],
        ['crest','Герб','select','0',symbols.map((x,i)=>[i,x])],['open','Открытый набор','checkbox',true]
      ],data=>guildAction('create',{...data,crest:Number(data.crest),open:data.open==='on'}))));
    await search();
    return;
  }
  panel.append(card(symbols[guild.crest]+' '+guild.name,guild.description,
    node('p','Уровень '+order.level+' · Опыт '+guild.xp+' · '+roles[role]),
    controls(button('В Цитадель',()=>show('citadel')),button('Обновить',()=>show('order')),
      button('Выйти из Ордена',()=>{if(confirm('Покинуть Орден?')) return guildAction('leave');}))));
  panel.append(grid(card('Задания Ордена','Ежедневный дозор даёт 8 личных осколков и пополняет казну. Для недельного испытания нужны дозоры двух участников.',
    controls(button('Ежедневный дозор',patrolPanel,role<1),button('Недельное испытание',()=>guildAction('weekly'),role<1))),
    card('Ресурсы','Улучшения и декор оплачиваются из казны.',numbers('Казна',order.treasury),numbers('Ваш кошелёк',order.wallet))));
  const memberList=order.members.map(member=>{
    const actions=[profileLink(member.id,'Карточка')];
    if (role>=3 && member.role<role) actions.push(button('Исключить',()=>{
      if(confirm('Исключить '+member.nickname+'?')) return guildAction('kick',{target:member.id});
    }));
    if (role===5 && member.role<role) actions.push(button('Передать лидерство',()=>{
      if(confirm('Передать лидерство '+member.nickname+'?')) return guildAction('transfer',{target:member.id});
    }));
    if (role>=4 && member.role<role) actions.push(form('Назначить роль',[['role','Роль','select',member.role,roles.slice(0,role).map((name,i)=>[i,name])]],
      data=>guildAction('promote',{role:Number(data.role),target:member.id})));
    return card(member.nickname,roles[member.role],controls(...actions));
  });
  const recruitment=details('Участники · '+order.members.length,grid(...memberList));
  if (role>=4) recruitment.append(details('Устав и набор',form('Сохранить устав',[
    ['description','Описание','textarea',guild.description],
    ['crest','Герб','select',guild.crest,symbols.map((x,i)=>[i,x])],
    ['open','Открытый набор','checkbox',guild.open]
  ],data=>guildAction('charter',{...data,crest:Number(data.crest),open:data.open==='on'}))));
  if (role>=3) recruitment.append(form('Пригласить',[['login','Логин рыцаря или адрес @aether','text']],data=>guildAction('invite',data)),
    ...order.requests.map(r=>card(r.nickname,'Заявка на вступление',controls(
      button('Принять',()=>guildAction('accept-apply',{target:r.id})),button('Отклонить',()=>guildAction('reject-apply',{target:r.id}))))));
  const thread=node('div');
  thread.dataset.thread='';
  function chatMessages() {
    thread.replaceChildren(...order.messages.map(m=>card(m.nickname,date(m.created)+' · '+m.body,
      ...(role>=3?[button('Удалить',()=>guildAction('moderate',{messageId:m.id}))]:[]))));
  }
  chatMessages();
  const chat=details('Чат Ордена',thread);
  thread.reload=async()=>{
    const fresh=await api('/order');
    if (!thread.isConnected || fresh.guild?.id!==guild.id) return;
    if (JSON.stringify(fresh.messages)!==JSON.stringify(order.messages)) {
      order=fresh;
      chatMessages();
    }
  };
  if (role>=1) chat.append(form('Отправить',[['message','Сообщение','text']],async data=>{
    order=await api('/order','POST',{action:'chat',...data});
    await show('order');
    panel.querySelector('[data-chat]')?.setAttribute('open','');
  }));
  chat.dataset.chat='';
  panel.append(recruitment,chat,details('Журнал действий',...order.journal.map(j=>node('p',date(j.created)+' · '+j.actor+' · '+j.event))));
}
const roomFocus=['В гербе собраны знаки основателей.','Совет решает, кто будет служить Ордену.',
  'Сюда поступают общие награды.','Печати позволяют укреплять помещения.',
  'Каждый трофей хранит историю похода.','Под этим сводом кристаллы отражаются в воде.'];
function citadelPanel() {
  panel.replaceChildren();
  const editing=order?.role>=4;
  const guild=order?.guild;
  const [id,name,description]=rooms[selectedRoom];
  const exterior=skins.find(s=>s[0]===(guild?.skin||'silver'));
  const currentLevel=order?.rooms.find(r=>r.room===id)?.level||1;
  panel.append(node('p',guild?symbols[guild.crest]+' '+guild.name+' · '+exterior[1]:'Экскурсия по Серебряному бастиону. Общие улучшения доступны участникам Ордена.'));
  panel.append(controls(...rooms.map(([,label],i)=>{
    const choice=button(label,()=>{
      selectedRoom=i;citadelPanel();
      panel.querySelector('[aria-pressed=true]')?.focus();
    });
    choice.setAttribute('aria-pressed',String(i===selectedRoom));
    return choice;
  })));
  const scene=node('div','','aether-room');
  scene.style.backgroundImage='url(assets/room-'+id+'.webp)';
  const hotspot=button('✧',()=>{info.textContent=roomFocus[selectedRoom];});
  hotspot.className='aether-zone';
  hotspot.style.left=[48,50,24,66,46,60][selectedRoom]+'%';
  hotspot.style.top=[31,37,48,57,38,53][selectedRoom]+'%';
  hotspot.setAttribute('aria-label','Осмотреть · '+name);
  const info=node('p',description);
  info.setAttribute('aria-live','polite');
  scene.append(hotspot,node('h3',name),info);
  const installed=(order?.placement||[]).filter(r=>r.room===id);
  for (const [index,item] of installed.entries()) {
    const definition=decor.find(d=>d[0]===item.item);
    const object=button('',()=>{info.textContent=definition[1];});
    object.append(image('assets/item-'+item.item+'.webp',''));
    object.className='aether-zone';
    object.style.left=(9+index%4*22)+'%';
    object.style.top=(10+Math.floor(index/4)*15)+'%';
    object.setAttribute('aria-label',definition[1]);
    scene.append(object);
  }
  panel.append(scene);
  if (guild) panel.append(details('Выбранный фасад',card(exterior[1],'',image('assets/skin-'+exterior[0]+'.webp',exterior[1]))));
  if (guild) {
    panel.append(card('Уровень помещения '+currentLevel,'Развитие зала оплачивается Печатями Ордена.',
      button('Улучшить · '+currentLevel*5+' печатей',()=>guildAction('upgrade',{room:id}),!editing||currentLevel>=5)));
    if (id==='vault') panel.append(numbers('Казна',order.treasury),numbers('Ваш кошелёк',order.wallet),
      form('Пожертвовать',[['currency','Ресурс','select','shards',Object.entries(currencies)],['amount','Количество','number']],data=>guildAction('donate',{currency:data.currency,amount:Number(data.amount)})));
  }
  panel.append(details('Фасады Цитадели',grid(...skins.map(([item,title,rarity,currency,cost,min])=>{
    const owned=item==='silver'||order?.items.includes(item);
    const art=image('assets/skin-'+item+'.webp',title);
    const hint=item==='crimson'?' · требуется активное событие':'';
    return card(title,rarity+' · уровень '+min+' · '+cost+' · '+currencies[currency]+hint,art,
      button(owned?'Применить':'Открыть',()=>guildAction(owned?'skin':'purchase',{item}),!editing||item===guild?.skin||(!owned&&(order.level<min||(item==='crimson'&&!status?.crimson)))));
  }))));
  panel.append(details('Декор и изменение помещения',grid(...decor.map(([item,title,slot,currency,cost,min,symbol])=>{
    const owned=order?.items.includes(item);
    const placed=installed.some(p=>p.item===item);
    const action=owned?'place':'purchase';
    return card(title,'Уровень '+min+' · '+cost+' · '+currencies[currency],image('assets/item-'+item+'.webp',title),
      button(placed?'Убрать':owned?'Разместить':'Открыть',()=>guildAction(action,{item:placed?'':item,room:id,slot}),!editing||(!owned&&order.level<min)));
  }))));
}
function profileCard(player) {
  const box=node('article','','aether-profile');
  box.dataset.background=player.background||0;
  const frame=node('div','','aether-frame');
  frame.dataset.frame=player.frame||'seal';
  const portraits=['seraphina-portrait.png','assets/gates-lite.webp','archon-idle.png'];
  frame.append(image(portraits[player.avatar||0],'Аватар'));
  const caption=node('div');
  caption.append(node('h3',player.nickname),node('p',player.knight),node('p','UID · '+player.id),
    node('p',titles.find(t=>t[0]===player.title)?.[1]||'Звание не выбрано'));
  if (player.created) caption.append(node('p','В Эфире с '+date(player.created)));
  if (player.guild) caption.append(node('p','Орден · '+player.guild.name));
  if (player.favorites?.length) caption.append(node('p','Избранное · '+player.favorites.map(code=>titles.find(t=>t[0]===code)?.[1]).filter(Boolean).join(' · ')));
  if (player.stats) caption.append(node('p','Серверный уровень '+player.stats.level+' · побед '+player.stats.wins+' · разломов '+player.stats.rifts));
  if (player.level) caption.append(node('p','Уровень '+player.level+' · выполнено заданий '+player.completed));
  box.append(frame,caption);
  return box;
}
function campaignAwards() {
  const ids=Object.keys(p.medals);
  const count=route=>ids.filter(id=>id.split('-')[1]===String(route)).length;
  return [
    [ids.filter(id=>Number(id.split('-')[0])<8 && id.split('-')[1]==='0').length>=56,'first-light'],
    [count(0)>=280,'knight'],[count(3)>=100,'rifts'],[ids.length>=1000,'undying'],[p.loot.length>=50,'heritage']
  ].filter(([earned])=>earned).map(([,id])=>id);
}
async function profilePanel(version) {
  const local=campaignAwards();
  const profile=token?await api('/me'):{nickname:'Путник',knight:'Гостевой профиль',id:'локальный',collection:local};
  if (version!==requestVersion) return;
  const preview=profileCard({...profile,level:level(),completed:Object.keys(p.medals).length});
  panel.append(preview);
  const collection=new Set(profile.collection);
  panel.append(details('Звания и достижения',grid(...titles.filter(([id,,,hidden])=>!hidden||collection.has(id)).map(([id,name,condition])=>{
    const earned=collection.has(id);
    const result=card(name,(earned?'Открыто':local.includes(id)&&token?'Отмечено в локальной кампании':'Закрыто')+' · '+condition);
    if (earned) result.classList.add('aether-award');
    return result;
  }))));
  panel.append(details('Каталог рамок',grid(...frames.map(([id,name,rarity,requirement])=>{
    const example=profileCard({...profile,frame:id}).querySelector('.aether-frame');
    return card(name,rarity+' · '+(!requirement||collection.has(requirement)?'Открыто':titles.find(t=>t[0]===requirement)?.[2]),example);
  }))));
  if (!token) return;
  panel.append(button('Серверный поход',()=>show('campaign')));
  const available=[['','Нет'],...titles.filter(t=>collection.has(t[0])).map(t=>t.slice(0,2))];
  const edit=form('Сохранить профиль',[
    ['nickname','Никнейм','text',profile.nickname],
    ['avatar','Аватар','select',profile.avatar,[[0,'Серафина'],[1,'Врата'],[2,'Архонт']]],
    ['background','Фон','select',profile.background,[[0,'Сумерки'],[1,'Аметист'],[2,'Лазурь']]],
    ['frame','Рамка','select',profile.frame,frames.filter(f=>!f[3]||collection.has(f[3])).map(f=>f.slice(0,2))],
    ['title','Звание','select',profile.title,[['','Без звания'],...available.slice(1)]],
    ...Array.from({length:3},(_,i)=>['favorite'+i,'Избранное достижение '+(i+1),'select',profile.favorites?.[i]||'',available])
  ],async data=>{
    const {favorite0,favorite1,favorite2,...fields}=data;
    const favorites=[favorite0,favorite1,favorite2].filter(Boolean);
    await api('/me','POST',{...fields,favorites,avatar:Number(data.avatar),background:Number(data.background)});
    await show('profile');
    notice.textContent='Профиль сохранён.';
  });
  edit.oninput=()=>{
    const {favorite0,favorite1,favorite2,...values}=Object.fromEntries(new FormData(edit));
    const favorites=[favorite0,favorite1,favorite2].filter(Boolean);
    const card=profileCard({...profile,...values,favorites,level:level(),completed:Object.keys(p.medals).length});
    panel.firstElementChild.replaceWith(card);
  };
  panel.append(edit);
}

async function verifiedPanel(version,last) {
  const view=last || await api('/campaign');
  if (version!==requestVersion) return;
  panel.replaceChildren(node('p','Эти автобои рассчитываются сервером по правилам кампании. Они ведут отдельный журнал для публичных званий и не меняют локальный прогресс. Улучшения выбирает походный отряд.'),
    node('p','Уровень '+view.level+' · Победы '+view.wins+' · Разломы '+view.rifts+' · Предметы '+view.collected));
  if (last) {
    const result=card(last.win?'Победа':'Поражение','Здоровье '+last.hp+' · '+Math.round(last.elapsed/1000)+' сек. боевого времени');
    result.classList.add('aether-award');
    panel.append(result);
  }
  const choices=[view.story,...view.alternatives].filter(Boolean);
  if (!view.story) choices.unshift(['0-0-0','Повторить первый бой']);
  panel.append(grid(...choices.map(([mission,caption])=>card(caption,'',button('Отправить отряд',async()=>{
    const result=await api('/campaign','POST',{mission});
    await verifiedPanel(version,result);
  })))),button('К профилю',()=>show('profile')));
}

function tone(frequency,volume,duration) {
  if (!audio || !volume) return;
  const oscillator=audio.createOscillator(), envelope=audio.createGain();
  const at=audio.currentTime;
  oscillator.frequency.value=frequency;
  envelope.gain.setValueAtTime(0,at);
  envelope.gain.linearRampToValueAtTime(volume,at+.08);
  envelope.gain.exponentialRampToValueAtTime(.0001,at+duration);
  oscillator.connect(envelope).connect(audio.destination);
  oscillator.start(at);oscillator.stop(at+duration);
}
function audioSettings() {
  const musicVolume=$('aetherVolume'), effects=$('aetherEffects');
  musicVolume.value=read(localStorage,'aether-music')||0;
  effects.value=read(localStorage,'aether-effects')||0;
  function enableAudio() {
    if (!window.AudioContext) return;
    audio ||= new AudioContext();
    void audio.resume();
    clearInterval(oscillatorTimer);
    const notes=[130.81,196,261.63,155.56,233.08,174.61,261.63,196];
    let step=0;
    music=Number(musicVolume.value)/1500;
    if (music) oscillatorTimer=setInterval(()=>{
      if (!document.hidden) tone(notes[step++%notes.length],music,2.1);
    },1250);
  }
  for (const [id,input] of [['music',musicVolume],['effects',effects]]) input.addEventListener('change',()=>{
    write(localStorage,'aether-'+id,input.value);
    enableAudio();
    if (id==='effects') tone(523.25,Number(effects.value)/1000,.25);
  });
  document.addEventListener('click',event=>{
    if (!audio && (Number(musicVolume.value)||Number(effects.value))) enableAudio();
    if (event.target.closest('button:not(:disabled)')) tone(523.25,Number(effects.value)/1000,.24);
  });
}

let preparationId=0;
async function prepare() {
  const preparation=++preparationId;
  const retry=$('aetherRetry');
  const progress=$('aetherProgress');
  const stage=$('aetherStage');
  $('aetherLoading').hidden=false;
  retry.hidden=true;
  progress.value=0;
  stage.textContent='Подготовка иллюстрации и боевых спрайтов…';
  let tip=0;
  $('aetherTip').textContent=tips[tip];
  const ticker=setInterval(()=>$('aetherTip').textContent=tips[++tip%tips.length],3600);
  try {
    const art=lite?'assets/gates-lite.webp':'assets/gates.webp';
    const paths=[art,'seraphina-idle.png','aether-ruins.png'];
    await Promise.all([loadBattleAtlases(),...paths.map(async path=>{
      const img=new Image();
      img.src=path;
      await img.decode();
    })]);
    if (preparation!==preparationId) return;
    menu.querySelector('.aether-art').style.backgroundImage='url('+art+')';
    progress.value=1;
    stage.textContent=incompatibleSave?'Сохранение защищено от перезаписи.':'Локальное сохранение проверено.';
    progress.value=2;
    if (apiOrigin) {
      stage.textContent=token?'Синхронизация аккаунта…':'Проверка сервера…';
      await connection();
      if (token&&status) {
        try {
          const identity=token;
          own=await api('/me');
          if (preparation!==preparationId || identity!==token) return;
          if (!entryLink.has('verify') && !entryLink.has('reset')) enterGame(false);
          await readCloud();
          if (localConflict && !game.hidden && !dialog.open) await show('account');
          if (localConflict) onlineLabel.textContent='Обнаружены две версии сохранения. Откройте «Аккаунт».';
        } catch (error) {
          if (error.status===401) setToken(null);
          onlineLabel.textContent=error.message;
        }
      }
    } else await connection();
    if (preparation!==preparationId) return;
    progress.value=3;
    $('aetherLoading').hidden=true;
  } catch {
    if (preparation!==preparationId) return;
    stage.textContent='Не удалось загрузить часть графики. Можно повторить загрузку или открыть игру.';
    retry.hidden=false;
  } finally {clearInterval(ticker);}
}
document.querySelectorAll('[data-panel]').forEach(element=>element.onclick=()=>show(element.dataset.panel));
$('aetherClose').onclick=()=>dialog.close();
function restorePreferences() {
  const preferences=$('aetherPreferences');
  const home=$('aetherPreferenceHome');
  if (preferences.parentElement!==home) home.append(preferences);
}
dialog.addEventListener('close',()=>{requestVersion++;restorePreferences();});
$('aetherRetry').onclick=prepare;
$('guestPlay').onclick=()=>{
  setToken(null);
  write(sessionStorage,'aether-guest','1');
  enterGame();
};
$('aetherLite').checked=Boolean(lite);
document.documentElement.classList.toggle('aether-lite',Boolean(lite));
$('aetherLite').onchange=()=>{
  lite=$('aetherLite').checked;
  document.documentElement.classList.toggle('aether-lite',lite);
  write(localStorage,'aether-lite',lite?'1':'0');
  void prepare();
};
menu.addEventListener('pointermove',event=>{
  if (lite||reduced.matches||event.pointerType!=='mouse') return;
  const bounds=menu.getBoundingClientRect();
  menu.style.setProperty('--scene-x',((event.clientX-bounds.left)/bounds.width-.5)*12+'px');
  menu.style.setProperty('--scene-y',((event.clientY-bounds.top)/bounds.height-.5)*12+'px');
});
setInterval(updateCountdowns,1000);
setInterval(()=>{
  const thread=dialog.open&&!document.hidden&&panel.querySelector('[data-chat][open] [data-thread]');
  if (thread) void thread.reload().catch(()=>{});
},8000);
audioSettings();
const link=entryLink;
if (!token && !link.has('reset') && !link.has('verify') && read(sessionStorage,'aether-guest')==='1') enterGame(false);
void prepare();
if (link.has('reset')||link.has('verify')) {
  const verify=link.has('verify');
  linkToken=link.get(verify?'verify':'reset');
  history.replaceState(null,'',location.pathname+location.search);
  if (verify) {
    void show('login').then(()=>execute(async()=>{
      notice.textContent=(await api('/auth/verify','POST',{token:linkToken})).message;
    }));
  } else void show('reset');
}
