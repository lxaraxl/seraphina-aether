const atlases = {};
const atlasSizes = {
  seraphina:{idle:8,run:8,attack:7},
  aether:{idle:8,charge:6,attack:8,shield:6,ultimate:12},
  enemy:{idle:8,charge:6,attack:8,hit:6,death:8},
  archon:{idle:6,charge:6,attack:6,hit:6,death:6}
};
const atlasPending = new Map();

function loadBattleAtlases() {
  const requests = [];
  for (const [family, counts] of Object.entries(atlasSizes)) {
    const bank = atlases[family] ||= {};
    for (const [mode, count] of Object.entries(counts)) {
      if (bank[mode]) continue;
      const url = family+'-'+mode+'.png';
      if (!atlasPending.has(url)) {
        const image = new Image();
        image.src = url;
        const request = image.decode().then(() => {
          if (!image.naturalWidth || image.naturalWidth % count !== 0) throw new Error('Некорректная ширина атласа: '+url);
          bank[mode] = {image,count,width:image.naturalWidth/count,height:image.naturalHeight};
        }).finally(() => atlasPending.delete(url));
        atlasPending.set(url,request);
      }
      requests.push(atlasPending.get(url));
    }
  }
  return Promise.all(requests);
}
void loadBattleAtlases().catch(() => {});
const effects = [];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const guardianArt = document.createElement('span');
guardian.el.after(guardianArt);
guardianArt.id = 'guardianArt';
guardian.el = guardianArt;

function renderActor(actor, family) {
  const age = battleTime-(actor.since || 0);
  const duration = actor.until-actor.since;
  const mode = age < duration || actor.mode === 'death' || actor.mode === 'defeat' ? actor.mode : 'idle';
  const progress = mode === 'idle' ? 0 : Math.min(1,age/duration);
  let frameMode = mode;
  let fraction = progress;
  let move = 0, tilt = 0, opacity = 1, brightness = 1;
  if (family === 'seraphina') {
    if (mode === 'attack') {
      frameMode = age < 160 ? 'run' : 'attack';
      fraction = age < 160 ? age/160 : (age-160)/(duration-160);
      move = Math.sin(progress*Math.PI)*42;
    } else if (mode === 'ultimate') {
      frameMode = age < 180 ? 'idle' : 'attack';
      fraction = Math.max(0,(age-180)/(duration-180));
      move = Math.sin(progress*Math.PI)*23;
    } else if (mode === 'hit' || mode === 'heavyHit') {
      move = -Math.sin(progress*Math.PI)*(mode === 'hit' ? 7 : 18);
      brightness += Math.sin(progress*Math.PI)*.45;
    } else if (mode === 'defeat') {
      move = -progress*13;
      tilt = -progress*40;
      opacity = 1-progress*.68;
    }
  } else if (family === 'aether') {
    if (mode === 'attack') {
      frameMode = age < 180 ? 'charge' : 'attack';
      fraction = age < 180 ? age/180 : (age-180)/(duration-180);
    }
    if (mode === 'order') frameMode = 'shield';
  } else {
    if (mode === 'attack') move = -Math.sin(progress*Math.PI)*20;
    if (mode === 'hit') move = Math.sin(progress*Math.PI)*9;
    if (mode === 'death') opacity = Math.min(1, (1-progress)*3);
  }
  const bank = atlases[family];
  const atlas = bank[frameMode] || bank.idle;
  if (!atlas) return;
  const animating = frameMode !== 'idle' && atlas === bank[frameMode];
  const frame = animating ? Math.min(atlas.count-1,Math.floor(fraction*atlas.count))
    : Math.floor(battleTime/125)%atlas.count;

  const crop = family === 'aether' ? (frameMode === 'ultimate' && animating ? [112,130,160,110] : [62,62,260,178])
    : family === 'seraphina' ? [0,30,atlas.width,270]
    : family === 'archon' ? [55,42,210,178] : [40,42,240,166];
  const [left,top,width,height] = crop;
  const el = actor.el;
  let canvas = el.querySelector('canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    el.append(canvas);
    el.classList.add('sprite-ready');
  }
  const signature = [atlas.image.src,frame,width,height].join(':');
  if (canvas.dataset.frame !== signature) {
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(atlas.image,frame*atlas.width+left,top,width,height,0,0,width,height);
    canvas.dataset.frame = signature;
  }
  canvas.style.transform = 'translateX('+(-50+(reduceMotion.matches ? 0 : move))+'%) rotate('+(reduceMotion.matches ? 0 : tilt)+'deg)';
  canvas.style.opacity = opacity;
  canvas.style.filter = brightness === 1 ? '' : 'brightness('+brightness+')';
}

let lastFrame = 0;
function tick(now) {
  requestAnimationFrame(tick);
  const elapsed = lastFrame ? Math.min(50,now-lastFrame) : 0;
  lastFrame = now;
  if ($('battle').classList.contains('hidden') || paused || document.hidden) return;
  advanceBattle(elapsed*(fast ? 2 : 1));
  renderActor(hero,'seraphina');
  renderActor(guardian,'aether');
  foes.forEach(foe => renderActor(foe,foe.boss ? 'archon' : 'enemy'));
  for (let i=effects.length-1;i>=0;i--) {
    const effect = effects[i], progress = (battleTime-effect.since)/effect.duration;
    if (progress >= 1) {
      effect.el.remove();
      effects.splice(i,1);
    } else {
      effect.el.style.opacity = 1-progress;
      effect.el.style.transform = 'translate(-50%,'+(-progress*24)+'px)';
    }
  }
  const intro = $('bossIntro');
  if (intro.classList.contains('show')) {
    intro.style.opacity = Math.max(0,Math.min(1,(battleTime-foes[0].since)/250,(1350-battleTime+foes[0].since)/250));
  }
}
requestAnimationFrame(tick);

const ruins = new Image();
ruins.onload = () => arena.classList.remove('fallback');
ruins.onerror = () => console.warn('Не удалось загрузить фон руин');
ruins.src = 'aether-ruins.png';
