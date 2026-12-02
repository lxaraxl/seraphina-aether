import {createServer} from 'node:http';
import {isIP} from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import {createHash, randomBytes, randomUUID, scrypt, timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {promisify} from 'node:util';
import {runInNewContext} from 'node:vm';
import {runCampaign} from './campaign.mjs';
import {rooms, skins, decor, frames, titles, currencies} from '../src/citadel-data.mjs';

const day = 86400_000;
const env = process.env;
const origin = new URL(env.GAME_ORIGIN || 'http://localhost:3000').origin;
const site = env.GAME_URL || origin;
const db = new DatabaseSync(env.AETHER_DB || 'aether.sqlite');
db.exec(readFileSync(new URL('001.sql',import.meta.url),'utf8'));
const get = (sql,...args) => db.prepare(sql).get(...args);
const all = (sql,...args) => db.prepare(sql).all(...args);
const run = (sql,...args) => db.prepare(sql).run(...args);
const now = () => Date.now();
const token = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');
const hash = promisify(scrypt);
const dummy = '0'.repeat(32)+':'+ '0'.repeat(128);
const text = (value,max) => typeof value === 'string' ? value.trim().slice(0,max) : '';
const integer = (value,min,max) => Number.isInteger(value) && value>=min && value<=max;
const account = id => get('SELECT * FROM accounts WHERE id=?',id);
const membership = id => get('SELECT * FROM members WHERE account=?',id);
const orderLevel = xp => 1+Math.floor(Math.sqrt(xp/25));
const normalize = runInNewContext(
  readFileSync(new URL('../src/expedition-data.js',import.meta.url),'utf8')+
  readFileSync(new URL('../src/save.js',import.meta.url),'utf8')+'\nnormalizeProgress;');
const placeSlots = new Set(decor.map(item => item[2]));
const newsTypes = new Set(['news','update','event','gift','admin','maintenance']);

function fail(status,message,details) {
  throw Object.assign(new Error(message),{status,details});
}
function check(condition,message) {
  if (!condition) fail(400,message);
}
function txn(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
function limit(key, attempts, duration) {
  const cutoff = now()-duration;
  const row = get('SELECT * FROM rate_limits WHERE key=?',key);
  if (row && row.window>cutoff && row.attempts>=attempts) fail(429,'Слишком много попыток. Попробуйте позже.');
  run(`INSERT INTO rate_limits VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET
    attempts=CASE WHEN window<=? THEN 1 ELSE attempts+1 END, window=CASE WHEN window<=? THEN excluded.window ELSE window END`,key,now(),cutoff,cutoff);
}
function notices(privateData=false) {
  const source = env.AETHER_NEWS_FILE;
  if (!source) return [];
  const content = JSON.parse(readFileSync(source,'utf8'));
  return content.filter(n=>newsTypes.has(n.type) && typeof n.title==='string' && typeof n.body==='string'
    && Number.isFinite(Date.parse(n.date)) && (n.type!=='maintenance' || Date.parse(n.start)<Date.parse(n.end)))
    .filter(n=>Date.parse(n.date)<=now()).sort((a,b)=>(b.priority||0)-(a.priority||0)||Date.parse(b.date)-Date.parse(a.date))
    .map(({id,type,title,body,date,priority,start,end,image,reward})=>({id,type,title,body,date,priority,start,end,image,claimable:Boolean(reward),...(privateData?{reward}:{})}));
}
function maintenance(entries) {
  return entries.find(n=>n.type==='maintenance' && Date.parse(n.start)<=now() && now()<Date.parse(n.end));
}
async function passwordHash(password,salt=randomBytes(16).toString('hex')) {
  return salt+':'+(await hash(password,salt,64)).toString('hex');
}
function passwordInput(value) {
  check(typeof value==='string' && value.length>=12 && value.length<=128,'Пароль должен содержать от 12 до 128 символов.');
  return value;
}
async function mailLink(a,purpose) {
  if (!env.RESEND_API_KEY || !env.AETHER_FROM) fail(503,'Почтовый сервис ещё не настроен.');
  const raw = token();
  const url = new URL(site);
  url.hash = purpose+'='+raw;
  const response = await fetch('https://api.resend.com/emails',{
    method:'POST', signal:AbortSignal.timeout(8000),
    headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({from:env.AETHER_FROM,to:a.email,subject:purpose==='reset'?'Восстановление пароля · Seraphina':'Подтверждение почты · Seraphina',text:url.href})
  });
  if (!response.ok) fail(503,'Почтовый сервис временно недоступен.');
  run('INSERT INTO links VALUES(?,?,?,?)',digest(raw),a.id,purpose,now()+(purpose==='verify'?day:1800_000));
}
function cloud(id) {
  const row = get('SELECT * FROM saves WHERE account=?',id);
  return row ? {revision:row.revision,progress:JSON.parse(row.progress),updated:row.updated} : {revision:0,progress:null};
}
function publicProfile(a) {
  if (!a) fail(404,'Рыцарь не найден.');
  const guild = get('SELECT orders.id,orders.name FROM orders JOIN members ON guild=orders.id WHERE account=?',a.id);
  const collection = all('SELECT award FROM awards WHERE account=? ORDER BY created',a.id).map(r=>r.award);
  const favorites = all('SELECT award FROM favorites WHERE account=? ORDER BY award',a.id).map(r=>r.award);
  const stats = get("SELECT wins,rifts,collected,json_extract(progress,'$.xp') xp FROM verified_campaign WHERE account=?",a.id);
  return {favorites,stats:stats?{wins:stats.wins,rifts:stats.rifts,collected:stats.collected,level:Math.min(100,1+Math.floor(stats.xp/100))}:null,id:a.id,knight:a.login+'@aether',nickname:a.nickname,created:a.created,avatar:a.avatar,background:a.background,frame:a.frame,title:a.title,guild,collection};
}
function refreshAwards(a) {
  const member = membership(a.id);
  const guild = member && get('SELECT xp FROM orders WHERE id=?',member.guild);
  const verified = get('SELECT * FROM verified_campaign WHERE account=?',a.id);
  const medals = verified ? Object.keys(JSON.parse(verified.progress).medals) : [];
  const story = medals.filter(id=>id.split('-')[1]==='0');
  const archonLevel=Number(env.AETHER_ARCHON_LEVEL)||5;
  const patrols=get("SELECT count(*) n FROM claims WHERE account=? AND code LIKE 'daily:%'",a.id).n;
  const eligible = {
    'quiet-watch':patrols>=7,
    'first-light':story.filter(id=>Number(id.split('-')[0])<8).length>=56,
    knight:story.length>=280,
    rifts:verified?.rifts>=100,
    undying:verified?.wins>=1000,
    heritage:verified?.collected>=50,
    archon:member?.role===5 && orderLevel(guild.xp)>=archonLevel,
    veteran:now()-a.created>=365*day,
    pioneer:(env.AETHER_PIONEERS||'').split(',').includes(a.login.toLowerCase())
  };
  eligible.legend=eligible.knight&&eligible.undying&&eligible.heritage;
  for (const [award,allowed] of Object.entries(eligible)) {
    if (allowed) run('INSERT OR IGNORE INTO awards VALUES(?,?,?)',a.id,award,now());
  }
}
function addBalance(table, owner, currency, amount) {
  const field = table==='wallet'?'account':'guild';
  run(`INSERT OR IGNORE INTO ${table}(${field},currency,amount) VALUES(?,?,0)`,owner,currency);
  check(run(`UPDATE ${table} SET amount=amount+? WHERE ${field}=? AND currency=? AND amount+?>=0`,amount,owner,currency,amount).changes,'Недостаточно ресурсов.');
}
function balances(table, field, key) {
  return {...Object.fromEntries(Object.keys(currencies).map(k=>[k,0])),...Object.fromEntries(all(`SELECT currency,amount FROM ${table} WHERE ${field}=?`,key).map(r=>[r.currency,r.amount]))};
}
function record(guild,a,event) {
  run('INSERT INTO journal(guild,actor,event,created) VALUES(?,?,?,?)',guild,a.nickname,event,now());
}
function join(guild,a) {
  check(!membership(a.id),'Сначала выйдите из текущего Ордена.');
  check(get('SELECT count(*) n FROM members WHERE guild=?',guild).n<50,'В Ордене нет свободных мест.');
  run('INSERT INTO members VALUES(?,?,1,?)',a.id,guild,now());
  run('DELETE FROM requests WHERE account=?',a.id);
  record(guild,a,'Вступление');
}
function orderState(a) {
  const m = membership(a.id);
  const invites = all("SELECT requests.guild,orders.name FROM requests JOIN orders ON guild=orders.id WHERE account=? AND kind='invite' ORDER BY created DESC",a.id);
  if (!m) return {guild:null,invites,wallet:balances('wallet','account',a.id)};
  const id = m.guild;
  const guild = get('SELECT * FROM orders WHERE id=?',id);
  return {guild,level:orderLevel(guild.xp),role:m.role,invites,wallet:balances('wallet','account',a.id),
    treasury:balances('balances','guild',id),
    members:all('SELECT account id,nickname,role FROM members JOIN accounts ON accounts.id=account WHERE guild=? ORDER BY role DESC,nickname',id),
    requests:m.role>=3?all("SELECT account id,nickname FROM requests JOIN accounts ON accounts.id=account WHERE guild=? AND kind='apply'",id):[],
    messages:all('SELECT messages.id,account,nickname,body,messages.created FROM messages JOIN accounts ON accounts.id=account WHERE guild=? ORDER BY messages.id DESC LIMIT 50',id).reverse(),
    journal:all('SELECT actor,event,created FROM journal WHERE guild=? ORDER BY id DESC LIMIT 30',id),
    items:all('SELECT item FROM collection WHERE guild=?',id).map(r=>r.item),
    placement:all('SELECT room,slot,item FROM placement WHERE guild=?',id),
    rooms:all('SELECT room,level FROM room_levels WHERE guild=?',id)};
}
function operations(a,b) {
  const m = membership(a.id);
  const id = m?.guild;
  const rank = minimum => { if (!m || m.role<minimum) fail(403,'Недостаточно полномочий в Ордене.'); };
  const target = () => get('SELECT * FROM members WHERE guild=? AND account=?',id,text(b.target,64));
  const destination = () => {
    const guild = get('SELECT * FROM orders WHERE id=?',text(b.guild,64));
    check(guild,'Орден не найден.');
    return guild;
  };
  switch (b.action) {
    case 'create': {
      check(!m,'Вы уже состоите в Ордене.');
      const name = text(b.name,40).normalize('NFKC');
      check(name.length>=3 && integer(b.crest,0,5),'Укажите название и герб.');
      const key = name.toLowerCase();
      check(!get('SELECT 1 FROM orders WHERE name_key=?',key),'Название уже занято.');
      const guild = randomUUID();
      run('INSERT INTO orders(id,name,name_key,crest,description,open) VALUES(?,?,?,?,?,?)',guild,name,key,b.crest,text(b.description,300),Number(b.open===true));
      run('INSERT INTO members VALUES(?,?,5,?)',a.id,guild,now());
      run('DELETE FROM requests WHERE account=?',a.id);
      record(guild,a,'Основание Ордена');
      break;
    }
    case 'charter':
      rank(4);
      check(integer(b.crest,0,5),'Выберите герб.');
      run('UPDATE orders SET description=?,crest=?,open=? WHERE id=?',text(b.description,300),b.crest,Number(b.open===true),id);
      record(id,a,'Изменение устава');
      break;
    case 'apply': {
      check(!m,'Вы уже состоите в Ордене.');
      const guild = destination();
      if (guild.open) join(guild.id,a);
      else {
        check(get('SELECT count(*) n FROM requests WHERE account=?').n<50,'Слишком много активных заявок.');
        run("INSERT OR IGNORE INTO requests VALUES(?,?,'apply',?)",guild.id,a.id,now());
      }
      break;
    }
    case 'invite': {
      rank(3);
      const invited = get('SELECT id FROM accounts WHERE login=?',text(b.login,32).replace(/@aether$/i,''));
      check(invited && !membership(invited.id),'Рыцарь недоступен для приглашения.');
      run("INSERT OR IGNORE INTO requests VALUES(?,?,'invite',?)",id,invited.id,now());
      break;
    }
    case 'accept-invite': {
      const guild = destination();
      check(get("SELECT 1 FROM requests WHERE guild=? AND account=? AND kind='invite'",guild.id,a.id),'Приглашение отсутствует.');
      join(guild.id,a);
      break;
    }
    case 'accept-apply':
    case 'reject-apply': {
      rank(3);
      const who = text(b.target,64);
      check(get("SELECT 1 FROM requests WHERE guild=? AND account=? AND kind='apply'",id,who),'Заявка отсутствует.');
      if (b.action==='accept-apply') join(id,account(who));
      else run("DELETE FROM requests WHERE guild=? AND account=? AND kind='apply'",id,who);
      break;
    }
    case 'leave':
      rank(0);
      if (m.role===5) {
        check(get('SELECT count(*) n FROM members WHERE guild=?',id).n===1,'Сначала передайте лидерство.');
        run('DELETE FROM orders WHERE id=?',id);
      } else {
        run('DELETE FROM members WHERE account=?',a.id);
        record(id,a,'Выход');
      }
      break;
    case 'kick':
    case 'promote':
    case 'transfer': {
      rank(b.action==='transfer'?5:b.action==='promote'?4:3);
      const who = target();
      check(who && who.role<m.role,'Выберите участника ниже рангом.');
      if (b.action==='kick') run('DELETE FROM members WHERE account=?',who.account);
      if (b.action==='promote') {
        check(integer(b.role,0,m.role-1),'Недоступная роль.');
        run('UPDATE members SET role=? WHERE account=?',b.role,who.account);
      }
      if (b.action==='transfer') {
        run('UPDATE members SET role=4 WHERE account=?',a.id);
        run('UPDATE members SET role=5 WHERE account=?',who.account);
      }
      record(id,a,({kick:'Исключение',promote:'Изменение роли',transfer:'Передача лидерства'})[b.action]+' · '+account(who.account).nickname);
      break;
    }
    case 'chat': {
      rank(1);
      const message = text(b.message,350);
      check(message && !/https?:\/\/|[\u0000-\u0008]/i.test(message),'Введите сообщение без ссылок.');
      const latest = get('SELECT created FROM messages WHERE guild=? AND account=? ORDER BY id DESC LIMIT 1',id,a.id);
      if (latest && now()-latest.created<3500) fail(429,'Подождите перед следующим сообщением.');
      run('INSERT INTO messages(guild,account,body,created) VALUES(?,?,?,?)',id,a.id,message,now());
      break;
    }
    case 'moderate':
      rank(3);
      run('DELETE FROM messages WHERE guild=? AND id=?',id,Number(b.messageId)||0);
      record(id,a,'Модерация чата');
      break;
    case 'patrol': {
      rank(1);
      const period = Math.floor(now()/day);
      check(!get('SELECT 1 FROM claims WHERE account=? AND code=?',a.id,'daily:'+period),'Награда за этот день уже получена.');
      const clues = Array.from({length:5},()=>randomBytes(1)[0]%4);
      run('INSERT INTO patrols VALUES(?,?,?,?) ON CONFLICT(account) DO UPDATE SET guild=excluded.guild,code=excluded.code,expires=excluded.expires',a.id,id,clues.join(''),now()+120_000);
      return {clues};
    }
    case 'daily':
    case 'weekly': {
      rank(1);
      const daily = b.action==='daily';
      const period = Math.floor((now()+(daily?0:3*day))/(daily?day:7*day));
      if (daily) {
        const patrol = get('SELECT * FROM patrols WHERE account=? AND guild=? AND expires>?',a.id,id,now());
        check(patrol && text(b.answer,5)===patrol.code,'Руны не совпали или дозор истёк.');
      } else {
        const contributions = get('SELECT count(DISTINCT account) n FROM contributions WHERE guild=? AND period>=?',id,period*7-3).n;
        check(contributions>=2,'Нужен ежедневный дозор двух участников на этой неделе.');
      }
      const claim = daily ? run('INSERT OR IGNORE INTO claims VALUES(?,?)',a.id,'daily:'+period)
        : run('INSERT OR IGNORE INTO order_claims VALUES(?,?)',id,'weekly:'+period);
      check(claim.changes,'Награда за этот период уже получена.');
      if (daily) {
        run('DELETE FROM patrols WHERE account=?',a.id);
        run('INSERT INTO contributions VALUES(?,?,?)',id,a.id,period);
        addBalance('wallet',a.id,'shards',8);
      }
      for (const [currency,amount] of Object.entries(daily?{shards:5,seals:1,glory:1}:{shards:30,seals:6,glory:12,crystals:4,relics:1})) addBalance('balances',id,currency,amount);
      run('UPDATE orders SET xp=xp+? WHERE id=?',daily?5:30,id);
      record(id,a,daily?'Ежедневный дозор':'Недельное испытание');
      break;
    }
    case 'donate':
      rank(1);
      check(integer(b.amount,1,100),'Укажите от 1 до 100 осколков.');
      const currency=b.currency||'shards';
      check(Object.hasOwn(currencies,currency),'Неизвестный ресурс.');
      addBalance('wallet',a.id,currency,-b.amount);
      addBalance('balances',id,currency,b.amount);
      record(id,a,'Пожертвование · '+b.amount+' · '+currencies[currency]);
      break;
    case 'purchase': {
      rank(4);
      const guild = get('SELECT xp FROM orders WHERE id=?',id);
      const item = [...skins,...decor].find(x=>x[0]===b.item);
      check(item && orderLevel(guild.xp)>=item[5],'Предмет ещё закрыт.');
      check(b.item!=='silver' && !get('SELECT 1 FROM collection WHERE guild=? AND item=?',id,item[0]),'Предмет уже открыт.');
      if (b.item==='crimson') check(env.AETHER_CRIMSON_EVENT==='1','Событие сейчас закрыто.');
      addBalance('balances',id,item[3],-item[4]);
      run('INSERT INTO collection VALUES(?,?)',id,item[0]);
      record(id,a,'Покупка · '+item[1]);
      break;
    }
    case 'skin':
      rank(4);
      check(skins.some(x=>x[0]===b.item) && (b.item==='silver'||get('SELECT 1 FROM collection WHERE guild=? AND item=?',id,b.item)),'Скин закрыт.');
      run('UPDATE orders SET skin=? WHERE id=?',b.item,id);
      record(id,a,'Обновление фасада');
      break;
    case 'place':
      rank(4);
      check(rooms.some(x=>x[0]===b.room) && placeSlots.has(b.slot),'Неизвестный декоративный слот.');
      if (b.item) {
        check(decor.some(x=>x[0]===b.item && x[2]===b.slot) && get('SELECT 1 FROM collection WHERE guild=? AND item=?',id,b.item),'Декор закрыт.');
        run('INSERT INTO placement VALUES(?,?,?,?) ON CONFLICT(guild,room,slot) DO UPDATE SET item=excluded.item',id,b.room,b.slot,b.item);
      } else run('DELETE FROM placement WHERE guild=? AND room=? AND slot=?',id,b.room,b.slot);
      record(id,a,'Обновление интерьера');
      break;
    case 'upgrade': {
      rank(4);
      check(rooms.some(x=>x[0]===b.room),'Неизвестное помещение.');
      const current = get('SELECT level FROM room_levels WHERE guild=? AND room=?',id,b.room)?.level||1;
      check(current<5,'Достигнут максимальный уровень.');
      addBalance('balances',id,'seals',-current*5);
      run('INSERT INTO room_levels VALUES(?,?,?) ON CONFLICT(guild,room) DO UPDATE SET level=excluded.level',id,b.room,current+1);
      record(id,a,'Расширение помещения');
      break;
    }
    default: fail(404,'Операция не найдена.');
  }
}
async function body(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size>2_100_000) fail(413,'Запрос слишком большой.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    check(value && typeof value==='object' && !Array.isArray(value),'Неверный запрос.');
    return value;
  } catch { fail(400,'Некорректный JSON.'); }
}
async function route(req) {
  const {pathname:path,searchParams:query} = new URL(req.url,'http://localhost');
  const method = req.method;
  const direct = req.socket.remoteAddress || '';
  const forwarded = text(req.headers['x-real-ip'],64);
  const ip = env.TRUST_LOCAL_PROXY==='1' && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(direct) && isIP(forwarded) ? forwarded : direct;
  const sessionToken = text(req.headers.authorization,256).match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  const session = sessionToken && get('SELECT * FROM sessions WHERE token=? AND expires>?',digest(sessionToken),now());
  const a = session && account(session.account);
  const entries = notices();
  const interruption = maintenance(entries);
  if (method==='GET' && path==='/status') return {online:true,mail:Boolean(env.RESEND_API_KEY&&env.AETHER_FROM),interruption,time:now(),crimson:env.AETHER_CRIMSON_EVENT==='1'};
  if (method==='GET' && path==='/news') return entries;
  const b = method==='POST'||method==='PUT' ? await body(req) : {};
  if (method==='POST' && path==='/auth/register') {
    limit('register:'+ip,6,3600_000);
    const login = text(b.login,32);
    const nickname = text(b.nickname,32);
    const email = text(b.email,255).toLowerCase();
    check(/^[A-Za-z][A-Za-z0-9_-]{2,23}$/.test(login) && nickname.length>=2 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Проверьте логин, никнейм и email.');
    const password = await passwordHash(passwordInput(b.password));
    if (!env.RESEND_API_KEY || !env.AETHER_FROM) fail(503,'Регистрация требует настроенной почты.');
    const id = randomUUID();
    const inserted = run('INSERT OR IGNORE INTO accounts(id,login,nickname,email,password,created) VALUES(?,?,?,?,?,?)',id,login,nickname,email,password,now());
    if (inserted.changes) void mailLink(account(id),'verify').catch(error=>console.error('Mail request failed',error.status || error.name));
    return {message:'Если данные доступны, письмо с подтверждением отправлено.'};
  }
  if (method==='POST' && path==='/auth/login') {
    limit('login:'+ip,60,900_000);
    const identity = text(b.identity,255).replace(/@aether$/i,'');
    limit('identity:'+digest(identity.toLowerCase()),8,900_000);
    const user = get('SELECT * FROM accounts WHERE login=? OR (email=? AND verified=1)',identity,identity);
    const stored = user?.password || dummy;
    const candidate = await passwordHash(typeof b.password==='string'?b.password.slice(0,128):'',stored.split(':')[0]);
    if (!timingSafeEqual(Buffer.from(stored),Buffer.from(candidate)) || !user?.verified) fail(401,'Проверьте данные для входа и подтверждение почты.');
    const raw = token();
    run('INSERT INTO sessions VALUES(?,?,?,?,?,?)',digest(raw),user.id,randomUUID(),now()+30*day,now(),text(req.headers['user-agent'],220));
    return {token:raw,profile:publicProfile(user)};
  }
  if (method==='POST' && (path==='/auth/forgot'||path==='/auth/resend')) {
    limit('mail:'+ip,8,3600_000);
    const identity = text(b.identity,255).replace(/@aether$/i,'');
    limit('recipient:'+digest(identity.toLowerCase()),3,3600_000);
    const user = get('SELECT * FROM accounts WHERE login=? OR email=?',identity,identity);
    const reset = path==='/auth/forgot';
    if (!env.RESEND_API_KEY || !env.AETHER_FROM) fail(503,'Почтовый сервис ещё не настроен.');
    if (user && Boolean(user.verified)===reset) {
      // Respond uniformly while the provider processes the request.
      void mailLink(user,reset?'reset':'verify').catch(error=>console.error('Mail request failed',error.status || error.name));
    }
    return {message:'Если запрос подходит для аккаунта, письмо будет отправлено.'};
  }
  if (method==='POST' && (path==='/auth/verify'||path==='/auth/reset')) {
    limit('link:'+ip,30,3600_000);
    const purpose = path.slice(6);
    const key = digest(text(b.token,64));
    const password = purpose==='reset'?await passwordHash(passwordInput(b.password)):null;
    txn(()=>{
      const link = get('SELECT * FROM links WHERE token=? AND purpose=? AND expires>?',key,purpose,now());
      check(link,'Ссылка истекла или уже использована.');
      if (password) {
        run('UPDATE accounts SET password=? WHERE id=?',password,link.account);
        run('DELETE FROM sessions WHERE account=?',link.account);
      } else run('UPDATE accounts SET verified=1 WHERE id=?',link.account);
      run('DELETE FROM links WHERE account=? AND purpose=?',link.account,purpose);
    });
    return {message:password?'Пароль обновлён.':'Почта подтверждена.'};
  }
  if (method==='GET' && path==='/profile') return publicProfile(account(text(query.get('id'),64)));
  if (!a) fail(401,'Войдите в аккаунт.');
  if (path==='/auth/logout' && method==='POST') {
    run('DELETE FROM sessions WHERE token=?',session.token);
    return {};
  }
  if (path==='/sessions' && method==='GET') return all('SELECT id,created,expires,device FROM sessions WHERE account=? AND expires>? ORDER BY created DESC',a.id,now()).map(row=>({...row,current:row.id===session.id}));
  if (path==='/sessions' && method==='POST') {
    run('DELETE FROM sessions WHERE account=? AND id=?',a.id,text(b.id,64));
    return {};
  }
  if (path==='/save' && method==='GET') return cloud(a.id);
  if (interruption && method!=='GET') fail(503,'Идут технические работы. Локальный прогресс доступен.',interruption);
  if (path==='/save' && method==='PUT') {
    limit('save:'+a.id,80,60_000);
    let normalized;
    try {
      normalized=normalize(b.progress,true);
      check(normalized.loot.length<=5000,'Слишком много предметов.');
    } catch { fail(400,'Некорректное сохранение.'); }
    return txn(()=>{
      const current = cloud(a.id);
      if (current.revision!==b.revision) fail(409,'Облачное сохранение изменилось на другом устройстве.',current);
      run('INSERT INTO saves VALUES(?,?,?,?) ON CONFLICT(account) DO UPDATE SET revision=excluded.revision,progress=excluded.progress,updated=excluded.updated',a.id,current.revision+1,JSON.stringify(normalized),now());
      return cloud(a.id);
    });
  }
  if (path==='/news/claim' && method==='POST') return txn(()=>{
    const entry=notices(true).find(item=>item.id===b.id&&['gift','event'].includes(item.type));
    check(entry?.reward && (!entry.start||Date.parse(entry.start)<=now()) && (!entry.end||now()<Date.parse(entry.end)),'Событие недоступно.');
    const {currency,amount}=entry.reward;
    check(Object.hasOwn(currencies,currency) && integer(amount,1,100),'Награда не настроена.');
    check(run('INSERT OR IGNORE INTO claims VALUES(?,?)',a.id,'news:'+entry.id).changes,'Награда уже получена.');
    addBalance('wallet',a.id,currency,amount);
    if (entry.reward.award==='ember') run('INSERT OR IGNORE INTO awards VALUES(?,?,?)',a.id,'ember',now());
    const member=membership(a.id);
    if (member) record(member.guild,a,'Награда события · '+entry.title);
    return {message:'Награда добавлена в кошелёк.'};
  });
  if (path==='/campaign' && method==='GET') {
    const row = get('SELECT * FROM verified_campaign WHERE account=?',a.id);
    return {...runCampaign(row?JSON.parse(row.progress):null),wins:row?.wins||0,rifts:row?.rifts||0,collected:row?.collected||0};
  }
  if (path==='/campaign' && method==='POST') {
    limit('campaign:'+a.id,40,60_000);
    return txn(()=>{
      const previous=get('SELECT * FROM verified_campaign WHERE account=?',a.id);
      if (previous && now()-previous.last_battle<1500) fail(429,'Подождите перед следующим боем.');
      const result=runCampaign(previous?JSON.parse(previous.progress):null,text(b.mission,16));
      check(!result.invalid,'Маршрут ещё закрыт.');
      const {progress,drop,rift,...view}=result;
      const wins=(previous?.wins||0)+Number(view.win);
      const rifts=(previous?.rifts||0)+Number(view.win&&rift);
      const collected=(previous?.collected||0)+Number(view.win&&drop);
      run(`INSERT INTO verified_campaign VALUES(?,?,?,?,?,?)
        ON CONFLICT(account) DO UPDATE SET progress=excluded.progress,wins=excluded.wins,rifts=excluded.rifts,
        collected=excluded.collected,last_battle=excluded.last_battle`,a.id,JSON.stringify(progress),wins,rifts,collected,now());
      const member=membership(a.id);
      if (member && view.win) {
        const period=Math.floor(now()/day);
        const first=run('INSERT OR IGNORE INTO claims VALUES(?,?)',a.id,'battle:'+period);
        if (first.changes) {
          addBalance('balances',member.guild,'shards',2);
          run('UPDATE orders SET xp=xp+2 WHERE id=?',member.guild);
          record(member.guild,a,'Первый поход дня');
        }
      }
      refreshAwards(a);
      return {...view,wins,rifts,collected};
    });
  }
  if (path==='/me' && method==='GET') {
    if (!interruption) refreshAwards(a);
    return publicProfile(a);
  }
  if (path==='/me' && method==='POST') return txn(()=>{
    refreshAwards(a);
    const unlocked = new Set(publicProfile(a).collection);
    const frame = frames.find(row=>row[0]===b.frame);
    const nickname = text(b.nickname,32);
    check(frame && (!frame[3]||unlocked.has(frame[3])) && (b.title===''||unlocked.has(b.title)),'Предмет профиля ещё закрыт.');
    const favorites=b.favorites===undefined?publicProfile(a).favorites:b.favorites;
    check(Array.isArray(favorites) && favorites.length<=3 && new Set(favorites).size===favorites.length &&
      favorites.every(code=>unlocked.has(code)),'Выберите до трёх открытых достижений.');
    check(nickname.length>=2 && integer(b.avatar,0,2) && integer(b.background,0,2),'Проверьте настройки профиля.');
    run('UPDATE accounts SET nickname=?,frame=?,title=?,avatar=?,background=? WHERE id=?',nickname,b.frame,b.title,b.avatar,b.background,a.id);
    run('DELETE FROM favorites WHERE account=?',a.id);
    for (const favorite of favorites) run('INSERT INTO favorites VALUES(?,?)',a.id,favorite);
    return publicProfile(account(a.id));
  });
  if (path==='/orders' && method==='GET') {
    const term = text(query.get('q'),40).normalize('NFKC').toLowerCase();
    return all(`SELECT orders.id,name,crest,description,open,xp,coalesce(amount,0) glory FROM orders
      LEFT JOIN balances ON balances.guild=orders.id AND currency='glory'
      WHERE instr(name_key,?)>0 ORDER BY glory DESC,xp DESC,name LIMIT 40`,term);
  }
  if (path==='/order' && method==='GET') return orderState(a);
  if (path==='/order' && method==='POST') {
    limit('order:'+a.id,60,60_000);
    return txn(()=>{
      const result = operations(a,b);
      refreshAwards(a);
      return result || orderState(a);
    });
  }
  fail(404,'Операция не найдена.');
}

createServer(async (req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Vary','Origin');
  if (req.headers.origin && req.headers.origin!==origin) {
    res.writeHead(403).end(JSON.stringify({message:'Источник запроса недоступен.'}));
    return;
  }
  res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods','GET, POST, PUT, OPTIONS');
  if (req.method==='OPTIONS') {
    res.writeHead(204).end();
    return;
  }
  try { res.end(JSON.stringify(await route(req))); }
  catch (error) {
    if (!error.status) console.error(error);
    res.writeHead(error.status||500).end(JSON.stringify({message:error.status?error.message:'Сервис временно недоступен.',details:error.details}));
  }
}).listen(Number(env.PORT)||8787,env.HOST||'127.0.0.1');
