// ==UserScript==
// @name         PokeCatch Mega 石预测
// @namespace    pcg-mega
// @version      1.34.2
// @description  按存档推荐可同时刷多颗 Mega 石的章节，试算团战和精英的胜率、配队与培养收益。只读运行。
// @match        *://pokecatch-online.app/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

(() => {
  "use strict";
  // 沿用安装标识和面板入口。只读取显示偏好，升级后不执行游戏操作。
  if (window.PCG_MEGA != null || document.getElementById('pcg-mega-host')) return;
  const VERSION = '1.34.2';
  const CFG_KEY = "pcgMegaDisplayV2";
  const CAP = 50_000;
  var GAME_BUILDS = {
    '/bundle/app.221fb9ce33.js': 'v0.6.23',
    '/bundle/app.95e43dca13.js': 'v0.6.231',
    '/bundle/app.5718a4349b.js': 'v0.6.232',
    '/bundle/app.b2c3cb2405.js': 'v0.6.233',
    '/bundle/app.0858e68d80.js': 'v0.6.246',
    '/bundle/app.f62bce8f30.js': 'v0.6.247',
    '/bundle/app.21515a1bca.js': 'v0.6.248',
    '/bundle/app.784c82c0ab.js': 'v0.6.249',
    '/bundle/app.c76e4027d8.js': 'v0.6.251',
    '/bundle/app.4fd8e4e847.js': 'v0.6.252',
    '/bundle/app.c278bcb03f.js': 'v0.6.26',
    '/bundle/app.2c1dc664ea.js': 'v0.6.27',
    '/bundle/app.1c6ca6eb54.js': 'v0.6.281',
    '/bundle/app.89a670ab8f.js': 'v0.6.281',
    '/bundle/app.3e8639af06.js': 'v0.6.29',
    '/bundle/app.34dfb8a4eb.js': 'v0.6.292',
    '/bundle/app.9c5cbb99cb.js': 'v0.6.312',
    '/bundle/app.84d26a2ecc.js': 'v0.6.32',
    '/bundle/app.c66a5bfb29.js': 'v0.6.332',
    '/bundle/app.9cd34683c1.js': 'v0.6.342',
    '/bundle/app.a1d85fb417.js': 'v0.6.354',
    '/bundle/app.b24eef4629.js': 'v0.6.41',
    '/bundle/app.f69a4c4cb9.js': 'v0.6.421',
    '/bundle/app.6dc1e3bcd9.js': 'v0.6.422'
  };
  // 核对公开包的文本，不运行下载内容。保留数字、字面量、字段和操作符。
  // 压缩产生的短变量会随无关更新改名，用同一语句里的出现次序代替。
  function canonical(text,block=false) {
    const names = new Map(), out = [], stack = [];
    const token = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[a-zA-Z_$][\w$]*|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|\s+|./gy;
    const literal = /(?:\\[\s\S]|[^$\x60\\]|\$(?!\{))*(?:\$\{|\x60)/gy;
    const regex = /\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n[])+\/[igmsuy]*/gy;
    let tpl = false, prev = '', depth = 0, i = 0;
    while (i < text.length) {
      if(!tpl && text.startsWith('/*',i)){
        const end=text.indexOf('*/',i+2);
        if(end<0)throw Error('注释不完整');
        i=end+2;continue;
      }
      if(!tpl && text.startsWith('//',i)){
        const end=text.indexOf('\n',i+2);
        i=end<0?text.length:end+1;continue;
      }
      const re = tpl ? literal : (text[i]==='/' && /^(?:return|=>|[=(!,?:;|&])$/.test(prev) ? regex : token);
      re.lastIndex = i;
      const m = re.exec(text);
      if (!m) throw Error('无法识别代码片段');
      const w = m[0];
      i += w.length;
      if (tpl) {
        out.push(w);
        if (w.endsWith('$'+'{')) stack.push(depth++);
        tpl = false;
        prev = '';
        continue;
      }
      if (/^\s/.test(w)) continue;
      if (w==='\x60') tpl = true;
      if (w==='{') depth++;
      if (w==='}' && --depth===stack[stack.length-1]) {stack.pop();tpl = true}
      if (block && w==='}' && depth===0) return i;
      if (w===';') names.clear();
      if (w.length<=3 && /^[a-zA-Z_$]/.test(w) &&
          !/^(?:if|do|for|let|var|new|in|of|try|get|set)$/.test(w) &&
          !(prev==='.' && text[i-w.length-2]!=='.') &&
          !(text[i]===':' && (prev==='{' || prev===','))) {
        if (!names.has(w)) names.set(w,names.size);
        out.push('~',names.get(w),'~');
      } else out.push(w);
      prev = w;
    }
    if (block || tpl || stack.length) throw Error('代码片段不完整');
    return out.join('');
  }


  function clientSections(source) {
    const parts = {};
    function cut(name,start,end,left) {
      const mark=source.indexOf(start);
      if(mark<0) return;
      const i=left ? source.lastIndexOf(left,mark) : mark;
      const j=source.indexOf(end,mark+start.length);
      if(i<0 || j<0 || j-i>650000) return;
      parts[name]=source.slice(i,j);
    }
    cut('save','.CONFIG={SAVE_KEY:',',get VERSION');
    cut('encounters','.ENCOUNTERS=', '.UNOWN=');
    // 检查散列常量、种子拼接、参数顺序及实际导出的 fixedRoll 绑定。
    const start = source.indexOf('.SHINY_RATE,');
    const field = source.indexOf('.trainer?.since',start);
    const stop = source.indexOf(';function ',field);
    if (start>=0 && field>start && stop>field && stop-start<2500) {
      const block = source.slice(start,stop);
      const roll = block.match(/,([\w$]+)=\([\w$]+,[\w$]+,[\w$]+=0\)=>[\w$]+\(\x60/);
      const key = source.slice(stop,stop+40000).match(/,fixedRoll:([\w$]+),/);
      if(roll && key && roll[1]===key[1]) parts.seed=block;
    }
    // 新版加载器也声明了 WEATHER 占位符，定位实际配置对象。
    cut('weather',',WEATHER:{',',CONDITIONAL_WILD:');
    cut('clock','.DAYTIME=function()', '.HABITATS=');
    cut('stones','.MEGA_GEMS=','.FORMS=');
    cut('drops','.Mega=function()', '.LEAGUE_TEAMS=');
    cut('raids','.MegaChapters=function()', '.Sfx=');
    cut('raidConfig',',MEGA_CHAPTER:',',STALL_ROUNDS:');
    cut('wildRoll','.Mega?.drop(', ';',';');
    cut('raidRoll','.MegaChapters.won(', ';','if(');
    cut('spotRoll','.Mega.spot(', ';','.Mega?.spot');
    cut('take','.Mega?.take?.(', ';',';');
    cut('evolution','.EVOLUTIONS=', '.MOVES=');
    cut('forms','.KALOS={megas:', '.CONFIG={SAVE_KEY:');
    cut('world','.STORY={', '.TASTES=');
    cut('routes','.HABITATS=', '.STATUS=');
    cut('tiers',',TIER_MIN:',',CAPTURE_BONUS:');
    cut('wildConfig',',WILD_EVOLVED_LEVELS:',',GYM_TRAINERS:');
    cut('daily',',SAFARI_DAYS:',',LEGEND_ZONE:');
    cut('berry',',ITEM_EVENT_CHANCE:',',UNDERGROUND:');
    cut('adventure','.LEAGUE_TEAMS=', '.Underground=function()');
    cut('dex','.POKEDEX=', '.EVOLUTIONS=');
    cut('moves','.MOVES=', '.ITEM_NAMES=');
    cut('damage','.TYPE_CHART=', '.I18n=');
    cut('status','.STATUS=', '.STORY=');
    cut('levels',',TEAM_SIZE:',',WEATHER:');
    cut('night',',NIGHT_DAMAGE:',',TIER_MIN:');
    cut('slots',',TEAM_APART:',',SPEEDS:');
    cut('exp',',XP_LOW:',',BUDDY_XP_MULT:');
    cut('combat',',ENEMY_DAMAGE:',',FETE:');
    cut('boss',',LEGEND_ZONE:',',MEGA_CHAPTER:');
    cut('round',',STALL_ROUNDS:',',ITEM_EVENT_CHANCE:');
    cut('rank',',UNDERGROUND:',',STONE_SPENT_MONEY:');
    cut('candies',',EXP_CANDIES:',',SHOP_QTY:');
    cut('accuracy',',ACC_CURVE:', '.ITEM_NAMES=Object.assign(');
    cut('game','.Game={get S()', '.Mega=function()', '}(),function(){');
    cut('gems','.Underground=function()', '.Events=function()');
    cut('zones','.LegendZones={', '.Roaming=function()', '}(),function(){');
    cut('megaRaid','.MegaRaid=function()', '.Noel=function()');
    // 这些片段单独校验，掉落判定变化不连带停用精英战斗试算。
    for (const [scope,key] of [['game','seed'],['adventure','wildRoll'],['adventure','raidRoll'],
        ['adventure','spotRoll'],['adventure','take']]) {
      if (parts[scope] && parts[key]) parts[scope]=parts[scope].replace(parts[key],()=>';__'+key+'__;');
    }
    return parts;
  }


  // 兼容性只保留在当前页面。已验证的快照不发请求。遇到新构建，按功能分别比对。
  const RULES_312={
    adventure:'031b4afc412755554a39d8aa',boss:'f67fdd167346ff718f607f31',
    status:'426fb8fab5e4494c653b408d',raids:'41512acfde64b796971d6a7a'
  };
  const CHECKSUMS = {
    "save": [
      "9039ede6e686768d9ebaeb37"
    ],
    "encounters": [
      "d9fe0c5126471aae457106e8"
    ],
    "seed": [
      "3516c979af120396226405ce"
    ],
    "weather": [
      "bc22545322d210423e533662"
    ],
    "clock": [
      "5811c3b5021e3c0fa28f247d"
    ],
    "stones": [
      "8b0c16c3875255dafcc79f77"
    ],
    "drops": [
      "b45a35e4b6310371d83f7c5f"
    ],
    "raids": [
      "890f376bd642a55b9833c2d3"
    ],
    "raidConfig": [
      "a4fb30cd25422bb4672f25fb"
    ],
    "wildRoll": [
      "6d5e0f66ba0a1efd5c69c86f"
    ],
    "raidRoll": [
      "22e28320b0f7dfd23e605781"
    ],
    "spotRoll": [
      "ebd71c66e6f51139ca004a99"
    ],
    "take": [
      "3dd9686f52092cf0b5b295c9"
    ],
    "evolution": [
      "3c731c271072500c45994076"
    ],
    "forms": [
      "c39288a1b5df20b2ab23fe2d"
    ],
    "world": [
      "3e8dca7465cd041fea6ecc15",
      "2bb2cf2fac312af7e2bd441b"
    ],
    "routes": [
      "18584505c326b88ad3a963ca",
      "3193e08d26c71bd8659b0cb4"
    ],
    "tiers": [
      "f6667583c8172e213116833a"
    ],
    "wildConfig": [
      "874aecb2d30f8b8693f1a7e6"
    ],
    "daily": [
      "6ed64ea65e6626e2129272ff"
    ],
    "berry": [
      "e9645a72af7e231c6dc83038"
    ],
    "adventure": [
      "3aabe0950d5adfcaa76b56b2",
      "77b47adacbc90ada4b07d1d2"
    ],
    "dex": [
      "87bed544e65a8da5a870954a"
    ],
    "moves": [
      "b57b9c1e72b4f7e917fea6b8"
    ],
    "damage": [
      "f1fc890f15bf29f436496271"
    ],
    "status": [
      "6116d8826f65c690bf67b03c", RULES_312.status
    ],
    "levels": [
      "7eada13da459c4c894ec184c"
    ],
    "night": [
      "39a833435a6c024c79e3c283"
    ],
    "slots": [
      "e56a6afc435dc1cdff6a7012"
    ],
    "exp": [
      "d082d816a3dcbcd2835b9f05",
      "49f58116bcfd15acf2229c11",
      "283771ef603352ea2a4ca966"
    ],
    "combat": [
      "e5bfa06f699371f496d02fc2"
    ],
    "boss": [
      "f07f4a9a9a52b73565fccc40"
    ],
    "round": [
      "2fe1847162a2a0976252fde8"
    ],
    "rank": [
      "2c33e43b25ae1727e8d8d9cb"
    ],
    "candies": [
      "a701f3447f6c9b0aa4348311"
    ],
    "accuracy": [
      "d781d104da8dba60fae51697"
    ],
    "game": [
      "933a9928f0f99a5789847c81",
      "24f827743367a34b8aee30df"
    ],
    "gems": [
      "b337d2aef6f2dfb35255f556",
      "ab2a9084ac73e5a54edae3f0"
    ],
    "zones": [
      "9b20d3c2e182f798bcd32164"
    ],
    "megaRaid": [
      "6eac4f994d91580e69e085d9"
    ]
  };
  const CHECK_GROUPS = {
    shared:'evolution forms world adventure game',
    elite:'save weather clock dex moves damage status levels night slots exp combat boss round rank candies accuracy gems zones megaRaid'
  };
  // 只在算法与计数方式匹配时读取这组参数。下载的游戏代码仅作文本比对。
  const PITY_RULES = {
    drops:'957f2b2df6f1e3d031438dc6', raids:'5ee1c94ceefccdb2366ae220'
  };
  const RAID_246 = {gem:.03,shiny:.1,event:.075,from:30,step:.01,shinyFrom:5,shinyStep:.01};
  const RAID_248 = {...RAID_246,step:.005};
  const SPOT_246 = {rate:.01,gap:15,from:30,step:.005};
  // 从 252 起，达到门槛的当次就增加概率。四种来源的未掉落计数分别管理。
  const PITY_252 = {drops:'62a7983229f45035190dce16',raids:'6d3b4586b9bc16693672d6d0',gems:'b337d2aef6f2dfb35255f556'};
  const RAID_252 = {...RAID_248,shinyFrom:10,inclusive:true};
  const SPOT_252 = {...SPOT_246,from:35,inclusive:true};
  const WILD_252 = {step:.005,from:{0.01:100,0.015:75,0.03:50}};
  const GEODE_252 = {rate:.1,from:10,step:.025,inclusive:true};
  function wildPityConfig(text){
    const re=/\{STEP:([\d.]+),FROM:\{\.01:(\d+),\.015:(\d+),\.03:(\d+)\}\}/g;
    const list=[...(text||'').matchAll(re)];
    if(list.length!==1)return null;
    const [raw,step,a,b,c]=list[0];
    if(!/^(?:0|1|0?\.\d+)$/.test(step)||![a,b,c].every(v=>/^[1-9]\d{0,5}$/.test(v)))return null;
    return {reference:text.replace(raw,'{STEP:.005,FROM:{.01:100,.015:75,.03:50}}'),
      values:{step:+step,from:{0.01:+a,0.015:+b,0.03:+c}}};
  }
  function geodeConfig(text){
    const re=/,MEGA_STONES:\{KEYS:\["aerodactylite","steelixite","sablenite"\],RATE:([\d.]+),PITY:\{FROM:(\d+),STEP:([\d.]+)\}\}/g;
    const list=[...(text||'').matchAll(re)];
    if(list.length!==1)return null;
    const [raw,rate,from,step]=list[0];
    if(![rate,step].every(v=>/^(?:0|1|0?\.\d+)$/.test(v))||!/^[1-9]\d{0,5}$/.test(from))return null;
    // 将晶洞掉落字段单独取出，升阶倍率和其他地下规则继续按原始指纹校验。
    return {reference:text.replace(raw,raw.slice(0,raw.indexOf('RATE:'))+'RATE:.1}'),
      values:{rate:+rate,from:+from,step:+step,inclusive:true}};
  }
  function spotConfig(text) {
    // 仅将这四个字面量还原为基准值，替换后的整个掉落算法仍须通过指纹检查。
    if(!text)return null;
    const re=/\bconst ([\w$]+)=([\d.]+),([\w$]+)=(\d+),([\w$]+)=\{FROM:(\d+),STEP:([\d.]+)\}/g;
    const found=[...text.matchAll(re)];
    if(found.length!==1)return null;
    const [token,a,base,b,delay,c,limit,increment]=found[0];
    if(![base,delay,limit,increment].every(x=>/^(?:(?:0|[1-9]\d*)(?:\.\d+)?|\.\d+)$/.test(x)))return null;
    const rate=Number(base),gap=Number(delay),from=Number(limit),step=Number(increment);
    if(![gap,from].every(Number.isSafeInteger)||![rate,step].every(x=>x>=0&&x<=1))return null;
    const reference=text.replace(token,()=>'const '+a+'=.01,'+b+'=15,'+c+'={FROM:30,STEP:.005}');
    return {reference,values:{rate,gap,from,step}};
  }
  function chapterConfig(text) {
    // 限定对象层级、键集合和数字字面量。不求值、不回退到旧版概率。
    if (!text || text.length>600 || !/^,MEGA_CHAPTER:\{/.test(text)) return null;
    function fields(raw,keys) {
      const out=Object.create(null);
      for (const pair of raw.split(',')) {
        const match=/^([A-Z_]+):((?:0|[1-9]\d*)(?:\.\d+)?|\.\d+)(?:([eE][+-]?\d+))?$/.exec(pair.trim());
        if(!match || !keys.includes(match[1]) || Object.hasOwn(out,match[1]))return null;
        const value=Number(match[2]+(match[3]||''));
        if(!Number.isFinite(value))return null;
        out[match[1]]=value;
      }
      return keys.every(k=>Object.hasOwn(out,k)) ? out : null;
    }
    const body=/^,MEGA_CHAPTER:\{([^{}]+),PITY:\{([^{}]+)\}\}$/.exec(text);
    if(!body)return null;
    const cfg=fields(body[1],['GEM','SHINY','POWER','HP','EVENT']);
    const pity=fields(body[2],['FROM','STEP','SHINY_FROM','SHINY_STEP']);
    if(!cfg||!pity || cfg.POWER<=0 || cfg.HP<=0)return null;
    const {GEM:gem,SHINY:shiny,EVENT:event}=cfg;
    const {FROM:from,STEP:step,SHINY_FROM:shinyFrom,SHINY_STEP:shinyStep}=pity;
    if(![gem,shiny,event,step,shinyStep].every(v=>v>=0&&v<=1) ||
       ![from,shinyFrom].every(v=>Number.isSafeInteger(v)&&v>=0))return null;
    return {gem,shiny,event,from,step,shinyFrom,shinyStep};
  }
  // 各来源共用存档和随机序列，独立检查调用点。旧版与新版计数规则不能混用。
  function stoneSupport(parts,hashes,bad,spotValues,wildValues,geodeValues) {
    const good=(...keys)=>keys.every(k=>!!hashes[k]&&!bad.has(k));
    // 天气决定团战时段和路线效率，不参与野外、隐藏点和晶洞的掉落次数。
    const updated=hashes.drops===PITY_252.drops;
    const pity=updated||hashes.drops===PITY_RULES.drops;
    const classic=good('clock','drops');
    const common=(pity||classic) && good('save','seed','stones');
    const config=pity ? chapterConfig(parts.raidConfig) : classic&&good('raidConfig') ? RAID_246 : null;
    const lossCounts=hashes.raids===RULES_312.raids;
    const raids=pity ? lossCounts||[PITY_RULES.raids,PITY_252.raids].includes(hashes.raids) : good('raids');
    if(config&&pity&&(lossCounts||hashes.raids===PITY_252.raids))config.inclusive=true;
    // 计数函数和战败时的调用点需匹配。其他战斗改动不影响章节掉落。
    const lossMatch=lossCounts
      ? /const ([\w$]+)=!!([\w$]+)\.zone\?\.mch;\1&&\(\2\.zone\.tries=\(\2\.zone\.tries\|\|1\)\+1,[\w$]+\.MegaChapters\?\.lost\?\.\(\2\.zone\.mch\)\)/.test(parts.adventure)
      : !/\.MegaChapters\??\.lost\b/.test(parts.adventure);
    const ch=!!(common&&config&&raids&&lossMatch&&good('weather','clock','raidRoll'));
    const wild=common&&good('wildRoll')&&(!updated||!!wildValues);
    const spot=common&&good('spotRoll','take');
    const geodes=common&&pity&&good('gems')&&RAID_CORE.rank.includes(hashes.rank)&&
      ((hashes.gems===PITY_252.gems)===!!geodeValues);
    return {prediction:ch||wild||spot||geodes,pity,config,ch,wild,spot,geodes,lossCounts,
      wildConfig:updated?wildValues:null,geodeConfig:geodeValues,
      spotConfig:updated?{...spotValues,inclusive:true}:pity?spotValues:SPOT_246};
  }
  const BUILD_252='/bundle/app.4fd8e4e847.js';
  const BUILD_26='/bundle/app.c278bcb03f.js';
  const BUILD_27='/bundle/app.2c1dc664ea.js';
  const BUILD_281='/bundle/app.1c6ca6eb54.js';
  const BUILD_29='/bundle/app.3e8639af06.js';
  const BUILD_292='/bundle/app.34dfb8a4eb.js';
  const BUILD_332='/bundle/app.c66a5bfb29.js';
  const BUILD_342='/bundle/app.9cd34683c1.js';
  const BUILD_354='/bundle/app.a1d85fb417.js';
  const BUILD_41='/bundle/app.b24eef4629.js';
  const BUILD_421='/bundle/app.f69a4c4cb9.js';
  const BUILD_422='/bundle/app.6dc1e3bcd9.js';
  const TEAM_RAGE_BUILDS=[BUILD_422,BUILD_421,BUILD_41,BUILD_354,BUILD_342,BUILD_332,'/bundle/app.9c5cbb99cb.js','/bundle/app.84d26a2ecc.js'];
  const UPDATED_MOVES_BUILDS=[BUILD_252,BUILD_26,BUILD_27,BUILD_281,'/bundle/app.89a670ab8f.js',BUILD_29,BUILD_292,...TEAM_RAGE_BUILDS];
  const RAID_BUILDS=['/bundle/app.0858e68d80.js','/bundle/app.f62bce8f30.js','/bundle/app.21515a1bca.js','/bundle/app.784c82c0ab.js','/bundle/app.c76e4027d8.js',...UPDATED_MOVES_BUILDS];
  const DIRECT_CHROMA={adventure:'17d27b0eece9e98caefee88e',zones:'12f2a812717acb900601793d'};
  const RAID_CORE={
    adventure:[DIRECT_CHROMA.adventure,'141d4c5edf8ceb8591b62dc5','bb468b0159642d66d3db5fc4','4a13caf8d07d23cb520fde12','86ad0c89849caa676bbc7892'],
    forms:['5b92aa8055b7fa1f77f2e820','34f4db9777639c23d304a0e9','ca472cb769e5c49b380fa20f','14853eb1334642019fbbf775'],
    rank:['9d1c3a6cdca9e9ac5b9a9dfa'],boss:['21c73a2dbbae39939d1f6d9c'],
    clock:['a3a6da9785d22944e7528733','dd437701a2c9022498688440']
  };
  const WEEKLY_RULES=[
    {game:'94c35a53d288f65af62f400e',world:'0d716b0d7e451484a10c14ab',zones:DIRECT_CHROMA.zones,megaRaid:'31d5194eb789ccd6da34be6a'},
    {game:'94c35a53d288f65af62f400e',world:'0d716b0d7e451484a10c14ab',zones:'adcbcf1388a3cfc2effce97f',megaRaid:'31d5194eb789ccd6da34be6a'},
    {game:'93882602ea9f7b3422077c80',world:'40fc69a7802c99007743c2bb',zones:'41ef81796758b8f957d1889e',megaRaid:'6c1f4f15b113c6627c10dbad'},
    {game:'93882602ea9f7b3422077c80',world:'bf1e907a63f716e87af8f391',zones:'7d8e28b584b90628ee0c2459',megaRaid:'7ab2a6900fc7df5b557e95dd'},
    {game:'d09c0e602426c6a4aadef346',world:'126be6224a49b7027ce2686d',zones:'7d8e28b584b90628ee0c2459',megaRaid:'7ab2a6900fc7df5b557e95dd'},
    {game:'3d0d81f261d290fae61529d7',world:'78cd1e01468bbf35cb4f6e39',zones:'7d8e28b584b90628ee0c2459',megaRaid:'a79ad226602296987c542997'},
    {game:'37e3a2129b0a8dff47203a6c',world:'0d716b0d7e451484a10c14ab',zones:'7d8e28b584b90628ee0c2459',megaRaid:'a79ad226602296987c542997'}
  ];
  const VERIFIED = Object.fromEntries(Object.entries(GAME_BUILDS).map(([path,label])=>{
    const modern=RAID_BUILDS.includes(path);
    const learn252=UPDATED_MOVES_BUILDS.includes(path);
    const teamRage=TEAM_RAGE_BUILDS.includes(path);
    const rev41=path===BUILD_41||path===BUILD_421||path===BUILD_422;
    const rev354=rev41||path===BUILD_354;
    const megaChroma=path===BUILD_342||rev354;
    const rev332=path===BUILD_332||megaChroma;
    const config=rev332?{...RAID_252,weatherRaids:true,hordes:true,raidBreak:rev41}:learn252?RAID_252:RAID_BUILDS.slice(2).includes(path)?RAID_248:RAID_246;
    const elite=modern||['95e43dca13','5718a4349b','b2c3cb2405'].includes(path.split('.')[1]);
    return [path,{path,label,mode:'known',prediction:true,pity:modern,geodes:modern,modern,elite,config,ch:true,wild:true,spot:true,
      rev332,megaChroma,rev354,rev41,splitGod:path===BUILD_422,hordes:rev332,learn252,directChroma:path===BUILD_292||teamRage,teamRage,lossCounts:teamRage,
      spotConfig:learn252?SPOT_252:SPOT_246,wildConfig:learn252?WILD_252:null,geodeConfig:learn252?GEODE_252:null}];
  }));
  const WAIT_CLIENT = {path:'',mode:'waiting',label:'等待游戏载入',prediction:false,elite:false};
  let pendingClient = null;

  async function checksum(bytes) {
    const buffer = await window.crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(buffer), b=>b.toString(16).padStart(2,'0')).join('');
  }
  // 只归一化明确无关的展示字段。将相邻模块分开，避免压缩器复用局部变量名导致误报。
  function eliteShape(key,s) {
    if (!s) return '';
    const media=x=>x.replace(/"assets\/(?:bg\/scenes|badges)\/[\w./-]+\.(?:png|webp)"/g,'"__image__"');
    switch(key) {
      case 'world': {
        const start=s.indexOf(',BADGE_IMG:'), end=s.indexOf(',REGIONS:',start);
        if(start<0||end<start||end-start>3500)return '';
        const badge=s.slice(start,end);
        if(!badge.includes('badgeSheet(')||!badge.includes('badgeHtml(')||!badge.includes('badgeSrc('))return '';
        return media(s.slice(0,start)+';'+s.slice(end)).replace('.SCENES=',';.SCENES=');
      }
      case 'game': return s.replace('.Game={get S()', ';.Game={get S()');
      case 'adventure': return s.replace(/sprite:"[\w-]+",name:"[^"\\]{1,80}",team:\[/g,'sprite:"",name:"",team:[')
        .replace('.Adventure={',';.Adventure={');
      case 'levels': return s.replace(/,RAIL_TILE_MAX:\d+,SHINY_RATE:/,',SHINY_RATE:');
      case 'boss': return s.replace(/,REWARDS:\{(?:[1-5]:"[\w-]+",?){5}\}/g,',REWARDS:{}');
      case 'weather': case 'clock': return s.replace(/icon:"[^"\\]{1,12}"/g,'icon:""');
      case 'dex': return s.replace(/(\{id:\d+,)name:"[^"\\]{1,80}",key:/g,'$1key:');
      case 'zones': return s.replace('.LegendZones={',';.LegendZones={');
      default: return s;
    }
  }
  // 已核对至 0.6.32。只对原始指纹不匹配的片段做第二次比对。
  const ELITE_SHAPES={
    world:['13c696cdc73f4698351958a1','f3120d3375b998c2f9a64173','600a400f714439c4dff8d6b0'],
    game:['7eab1c900ac5a362d4597c17','739631ce4c428fd40757cd0e','48ff2f5dce0f280df493e2c3'],
    adventure:['bfcfe896f5005da375b0a955','1fa477e4075ff1e897769193'],boss:['74a47124b579f163693f3d86'],
    levels:['afb6520c6861fee5d27df376'],weather:['5259d651417c6524ec09dadb'],
    clock:['67cb0dbb352ae7e9d6731940','7d207c22a0e982fb65ad7bec'],dex:['485e925a04547977a7b93225'],
    zones:['3b85f4d35f7b5e8e66079904','a522de93cc43f120d40ca104']
  };
  async function verifyElite(parts,hashes,bad,encoder) {
    const keys=(CHECK_GROUPS.shared+' '+CHECK_GROUPS.elite).split(' ');
    const passes=keys.every(k=>hashes[k]&&!bad.has(k));
    if(passes)return {modern:false,elite:true,weekly:true};
    const checked=new Set();
    for(const k of keys){
      if(!hashes[k])continue;
      if(Object.hasOwn(RAID_CORE,k)?RAID_CORE[k].includes(hashes[k])||hashes[k]===RULES_312[k]:
         Object.hasOwn(WEEKLY_RULES[0],k)?WEEKLY_RULES.some(x=>x[k]===hashes[k]):!bad.has(k)){
        checked.add(k);continue;
      }
      if(!ELITE_SHAPES[k])continue;
      try {
        const text=eliteShape(k,parts[k]);
        if(!text)continue;
        const code=(await checksum(encoder.encode(canonical(text)))).slice(0,24);
        if(ELITE_SHAPES[k].includes(code))checked.add(k);
      }catch{}
    }
    // 只放宽已验证版本的同义改动。对周团战单独检查名单和解锁规则。
    // 解锁条件和实际胜利结算必须同时支持异色首胜投球。
    const directChroma=hashes.zones===DIRECT_CHROMA.zones;
    const teamRage=hashes.adventure===RULES_312.adventure;
    if(directChroma!==(teamRage||hashes.adventure===DIRECT_CHROMA.adventure)){
      checked.delete('zones');
      bad.add('zones');
    }
    // 新版的怒气开关、人数公式和电系免疫必须配套，避免旧模型误算少人队。
    for(const key of ['boss','status'])if(teamRage!==(hashes[key]===RULES_312[key])){
      checked.delete(key);
      bad.add(key);
    }
    const modern=['world','game','zones','forms','rank','boss','clock','adventure'].every(k=>checked.has(k));
    const weekly=modern&&checked.has('megaRaid')&&WEEKLY_RULES.some(w=>
      hashes.megaRaid===w.megaRaid && (w.zones===hashes.zones||
        (!WEEKLY_RULES.some(x=>x.zones===hashes.zones)&&checked.has('zones'))));
    const elite=modern&&keys.every(k=>k==='megaRaid'||checked.has(k));
    // 保留每项的独立结论，配队规则改变时已核对的天气和路段仍能使用。
    for(const k of checked)if(k!=='megaRaid'||weekly)bad.delete(k);
    if(modern&&!weekly)bad.add('megaRaid');
    return {modern,elite,weekly,directChroma:modern&&directChroma,teamRage:modern&&teamRage};
  }
  // 价格仅用于培养成本折算。只接受五档正整数价格，拒绝表达式、重复字段和异常范围。
  function gemPriceTable(text){
    const found=text?.match(/,GEM_PRICE:/g);
    if(found?.length!==1)return null;
    const values=text.match(/,GEM_PRICE:\[([\d.e,]{9,80})\],/)?.[1].split(',');
    if(values?.length!==5 || !values.every(x=>/^[1-9]\d*(?:\.\d+)?(?:e\d+)?$/.test(x)))return null;
    const prices=values.map(Number);
    return prices.every(x=>Number.isSafeInteger(x)&&x>0&&x<=1e9)?prices:null;
  }
  // 备用指纹排除展示与无关方法，保留关键公式、条件、调用点和导出绑定。
  // 用游戏实际导出的名称定位方法，不能依赖压缩器分配的局部变量名。
  const AUX_METHODS = {
    clock:'forecast changes hours',
    game:'ledgerGaps stampLedger coinIn coinOut tradePreview tradeBlock shinyTradeBase setFav takeOutMon putInMon originOf penOffer buyPenSlot feedDittoBerry toPension fromPension swapPension reorderPension pensionTick usePensionBerry openEgg hatchEgg giftEgg releaseMon',
    // 仅一键优化使用的预演入口。正式战斗、共用的组队和伤害函数继续校验。
    adventure:'npcTrade startFete15 startTower leaveTower chooseRiddle townOdds stageBoss stageRoad stageLeague',
    zones:'record flush loadBoard board whenText',
    megaRaid:'loadWeek',
    drops:'homeOf',
    gems:'buyGem offer reroll buySlot rerollThemes'
  };
  function omitAuxiliary(key,s) {
    const fields=AUX_METHODS[key];
    if(!fields)return s;
    const exportAt={game:'.Game={',adventure:'.Adventure={',zones:'.LegendZones={'}[key];
    const at=exportAt?s.lastIndexOf(exportAt):s.lastIndexOf('return{');
    if(at<0)return '';
    const header=s.slice(at), ranges=[];
    for(const field of fields.split(' ')){
      const id=header.match(new RegExp('[,{]'+field+':([\\w$]+)[,}]'))?.[1];
      if(!id)continue;
      const mark='function '+id+'(', start=s.indexOf(mark);
      if(start<0 || start>=at || start!==s.lastIndexOf(mark))continue;
      const brace=s.indexOf('){',start+mark.length)+1;
      if(!brace || brace-start>160)continue;
      const end=brace+canonical(s.slice(brace),true);
      if(end>at || end-brace>10000)return '';
      ranges.push([start,end]);
    }
    ranges.sort((a,b)=>a[0]-b[0]);
    let pos=0,out='';
    for(const [start,end] of ranges){
      if(start<pos)return '';
      out+=s.slice(pos,start)+(key==='clock'?'':';');
      pos=end;
    }
    return out+s.slice(pos);
  }
  function ruleText(key,s) {
    if(!s)return '';
    // 模块结束后插入独立功能，不影响已识别的模块。天气包含两个连续模块。
    if(Object.hasOwn(AUX_METHODS,key)||['forms','raids','status'].includes(key)){
      const start=key==='clock'?s.indexOf('.WEATHER=function()'):0;
      const end=start>=0?s.indexOf('}}()',start):-1;
      if(end<0 || !/^[,;]/.test(s.slice(end+4)))return '';
      if(/\.(?:Mega|Adventure|Game|LegendZones|Underground|WEATHER|CONFIG)\b/.test(s.slice(end+4)))return '';
      s=s.slice(0,end+4);
    }
    s=omitAuxiliary(key,s);
    if(!s)return '';
    // 只处理展示字段。地点名、徽章名、招式键和条件文本中的枚举仍参与比对。
    const label=/(^|[,{])(name|icon|color|sprite):"(?:[^"\\]|\\.)*"/g;
    const media=/(src|source):"(?:assets\/(?:bg\/scenes|badges)|output\/imagegen)\/[^"\\]*"/g;
    switch(key){
      case 'world': {
        const i=s.indexOf(',REGIONS:[');
        if(i<0||i>50000||!s.startsWith('.STORY={TRAINER_CLASSES:'))return '';
        // 训练家名字、普通对手库、城镇交易、徽章图片在地区表之前。保留地区、章节、路段、室内判定和性格。
        return s.slice(i).replace(media,'$1:""').replace(/,crew:![01]/g,'')
          .replace(/,(?:color|sprite|home):"[^"\\]*"/g,'').replace('.SCENES=',';.SCENES=');
      }
      case 'clock':
        return s.replace(/,forecast:[\w$]+,(?:changes:[\w$]+,)?hours:[\w$]+,info:/,',info:')
          .replace(label,'$1$2:""');
      case 'weather': case 'moves': case 'dex': case 'tiers':
        return s.replace(label,'$1$2:""');
      case 'status':
        return s.replace(label,'$1$2:""').replace(/((?:tag|got|stuck|hurt|end|block):[\w$]+\()"(?:[^"\\]|\\.)*"\)/g,'$1"")');
      case 'forms': case 'stones':
        // 保留石头和形态映射，忽略物品翻译表。
        return s.replace(/\.ITEM_NAMES=Object\.assign\([^;]{1,6000}?\}\)/,'.ITEM_NAMES={}')
          .replace(/,[\w$]+=[\w$]+=>[\w$]+\[[\w$]+\]\?\.drive\?\?null,/g,',')
          .replace(/,driveOf:[\w$]+,hatchForm:/,',hatchForm:').replace(/,slugOf:[\w$]+=>[\w$]+\[[\w$]+\]\?\.slug,tagOf:/,',tagOf:');
      case 'game':
        return s.replace('.Game={get S()', ';.Game={get S()');
      case 'adventure':
        return eliteShape(key,s).replace(/,[\w$]+\.crew&&\([\w$]+\.crew=![01]\)/g,'')
          // 仅展开精英通关记录的 at 简写，保留层数、时间绑定和队伍。
          .replace(/(\{t:([\w$]+),)at(?=,ats:\{\.\.\.[\w$]+\?\.ats,\[\2\]:at\},team:)/g,'$1at:at')
          .replace(/(\.trainerFor\([^;]{1,140}?\.types),[\w$]+\)(?=,[\w$]+=[\w$]+\.team\?)/g,'$1)');
      case 'zones':
        // 推荐名单不参与战斗。保留首领、招式、血量、倍率和所有其他字段。
        return eliteShape(key,s).replace(/,tips:\[\d+(?:,\d+)*\]/g,',tips:[]').replace(/([,{])text:"(?:[^"\\]|\\.)*"/g,'$1text:""');
      case 'rank':
        if(!gemPriceTable(s))return '';
        return s.replace(/,THEME_REROLL:\d+(?=,START_BONUS:)/,'')
          .replace(/,GEM_PRICE:\[[\d.e,]+\]/,',GEM_PRICE:[]')
          .replace(/,(OFFER|OFFER_HOURS|REROLL):[\d.e]+(?=,)/g,',$1:0');
      case 'accuracy': return s.replace(/,MULTI_HIT_GAP_MS:\d+,/,',');
      case 'berry': return s.includes(',BUFF_BERRIES:')?s.slice(s.indexOf(',BUFF_BERRIES:')).replace(label,'$1$2:""'):'';
      default: return s;
    }
  }
  // [已核对的原始指纹, 同一模块去除展示与无关方法后的指纹]。第二次比对也必须精确匹配。
  const RULE_DIGESTS = {
    clock:['dd437701a2c9022498688440','df654488ec73132b49a471fc'],
    weather:['bc22545322d210423e533662','1ea4a4f59fa2726079439317'],
    game:['3d0d81f261d290fae61529d7','2ec4dd0d49d51aa52e1c5ad6'],
    adventure:['bb468b0159642d66d3db5fc4','5b86639d19d23527bb04361f'],
    world:['78cd1e01468bbf35cb4f6e39','8d5a0c840babf38431497ddb'],
    gems:['ab2a9084ac73e5a54edae3f0','08013bed1505bf02b4b0f200'],
    rank:['9d1c3a6cdca9e9ac5b9a9dfa','aedd49314fbf0424ce7f075e'],
    forms:['34f4db9777639c23d304a0e9','a048245ffe5ee49461292077'],
    stones:['8b0c16c3875255dafcc79f77','99f969bc9f9860038e891007'],
    raids:['5ee1c94ceefccdb2366ae220','1e7aa49581d9453ec44378ab'],
    drops:['957f2b2df6f1e3d031438dc6','3f1fd60b134eb085d276cd6d'],
    megaRaid:['a79ad226602296987c542997','1a52c9a6c01846c19d0974ec'],
    zones:['7d8e28b584b90628ee0c2459','9b3cf742ee16d300f6826b46'],
    moves:['b57b9c1e72b4f7e917fea6b8','aca816b6d90d5717055a134f'],
    dex:['87bed544e65a8da5a870954a','b7e396b4b9cf796090302f94'],
    status:['6116d8826f65c690bf67b03c','ae72855f4c6bbf21c94906f8'],
    accuracy:['d781d104da8dba60fae51697','2cac7981e3e58a7a926ae666'],
    berry:['e9645a72af7e231c6dc83038','fd1fe3db694b24a4a050cf13'],
    tiers:['f6667583c8172e213116833a','08eb4659cc3da4a034f7d546']
  };
  const RULE_DIGESTS_26={
    game:['94c35a53d288f65af62f400e','144a2ccc44564ae682af1260'],
    forms:['14853eb1334642019fbbf775','df801f6b392c4b0ec6f07bb0'],
    adventure:['86ad0c89849caa676bbc7892','d0d8f942dc0908af2b689d1f'],
    zones:['adcbcf1388a3cfc2effce97f','9b3cf742ee16d300f6826b46'],
    megaRaid:['31d5194eb789ccd6da34be6a','4b3308ade0f6145d4b0c87d7']
  };
  const RULE_DIGESTS_27={
    // 压缩器在本版让 .Game 导出表复用了不同的早期短变量名，导出绑定与函数体不变。
    game:['94c35a53d288f65af62f400e','a0b30966ec20f1925db0eea0']
  };
  const RULE_DIGESTS_281={
    // 离线联盟循环改为从当前对手重试。只认可核对过的完整模块，保留战斗与掉落校验。
    adventure:[RULE_DIGESTS_26.adventure[0],'a9f35471345cda2f1955ed27']
  };
  const RULE_DIGESTS_29={
    // tastesOpen 的压缩变量不再与 S 同名。联盟训练家按 lpay 单独记录首次奖金。
    // 保留完整规则比对，不能跳过联盟战斗或根据版本号放行。
    game:[RULE_DIGESTS_26.game[0],'c2877ec6e2551e189af3731f'],
    adventure:[RULE_DIGESTS_26.adventure[0],'efeb0a16de549ccb1a7e9e12']
  };
  const RULE_DIGESTS_292={
    // 重复捕获经验调整不影响战斗属性。新异色阶段独立识别，不能归入旧版。
    game:[RULE_DIGESTS_26.game[0],'79c44767e83a39136487984b'],
    adventure:[DIRECT_CHROMA.adventure,'35499fe6d7b90edb786f1e10'],
    zones:[DIRECT_CHROMA.zones,'dfee273f06d17ac039a304e2']
  };
  const RULE_DIGESTS_312={
    // 历史记录、借用和地下收益的变更不改变精英阶段、晶洞抽取和周团战名单。
    game:[RULE_DIGESTS_26.game[0],'317a23737e93825e6c8ebf83'],
    adventure:[RULES_312.adventure,'fea1d30528db24035e5be665'],
    status:[RULES_312.status,'08e863b32abea7f2ae72cce7'],
    raids:[RULES_312.raids,'468d8ea92192aab9ad3da354'],
    gems:[PITY_252.gems,'3d219a999d66a8030dfff7e6'],
    zones:[DIRECT_CHROMA.zones,'3355873056483b9db9f70ac9'],
    megaRaid:['31d5194eb789ccd6da34be6a','96b69e1e654cbe9e179f417d']
  };
  const RULE_DIGESTS_32={
    // 地图 dropsHere 展示单颗掉率。保留抽取、保底及战斗结算的完整规则比对。
    drops:[PITY_252.drops,'203461bdbea6df28d63fe917'],
    game:[RULE_DIGESTS_26.game[0],'e19656e9f374c17a1f9b77d9'],
    adventure:[RULES_312.adventure,'3721fee76620af394300f053'],
    zones:[DIRECT_CHROMA.zones,'31fe92e1f296707b6c99773e']
  };
  const RULE_DIGESTS_252={
    game:['37e3a2129b0a8dff47203a6c','a38abdb24cc91b5bc3192c54'],
    forms:['ca472cb769e5c49b380fa20f','338d39a4d9745075429e756e'],
    adventure:['4a13caf8d07d23cb520fde12','a6fe9ba5b72e77939b8e259b'],
    drops:[PITY_252.drops,'cb984a5184f91ffcb18c7af8'],
    raids:[PITY_252.raids,'cd4757b05fc1d422ee7965d6'],
    gems:[PITY_252.gems,'78e808719d24f17584d4efd0']
  };
  // 先识别整套新版规则，再复用相同的保底、计数与进度校验。
  const RULE_DIGESTS_332={
    weather:['bc22545322d210423e533662','3b402c3c2968ec4c11610226'],
    clock:['dd437701a2c9022498688440','545ef46e44f2172bdef00b6f'],
    drops:['62a7983229f45035190dce16','30dfd107e684a1d35b3624e3'],
    raids:['41512acfde64b796971d6a7a','d65c22e103f98199ec8d563c'],
    wildRoll:['6d5e0f66ba0a1efd5c69c86f','3215e725b0dad579eeb55d29'],
    forms:['14853eb1334642019fbbf775','ff2114181da7f9624a9f14f2'],
    world:['78cd1e01468bbf35cb4f6e39','9cb92d8a2ac49347ad8162b4'],
    adventure:['031b4afc412755554a39d8aa','9f2998b6248cd83af7363082'],
    moves:['b57b9c1e72b4f7e917fea6b8','10045132d421755e634e0c0a'],
    status:['426fb8fab5e4494c653b408d','2634607a67e29931b53e3d16'],
    rank:['9d1c3a6cdca9e9ac5b9a9dfa','044088f4bdeadcafeb529b20'],
    accuracy:['d781d104da8dba60fae51697','71ca7a38d6e2084092e71eee'],
    game:['94c35a53d288f65af62f400e','a486d448c1544537c2eb0f0c'],
    gems:['b337d2aef6f2dfb35255f556','d3fc354d855119d6e37dfdc6'],
    zones:['12f2a812717acb900601793d','ce654db748d7efd64f505810'],
  };
  // 继承 332 的战斗和掉落规则。任务蛋、离线保存与地下纪录拆分不改变晶洞计数。
  // 只有新版 zones 的完整规则匹配时才使用异色超级团战的独立倍率。
  const UPDATED_342={
    world:'f7ba10c061817a82f8e857a8',
    adventure:'7f89cebf357eedb69a8a7990',
    rank:'abc9e0b645624fdb71657364',
    game:'31a5e6ddab977357a53818e8',
    gems:'57d409a3af62e6c5e333abca',
    zones:'e20f6c1ece1d576e8d33d9c0'
  };
  const UPDATED_354={
    encounters:'0ded974e1b4521402341b58f',clock:'b42f58e7d8b84d330f8e0238',
    raids:'268fa71470f99f729642256e',forms:'4a4c2fd0bfbeeaff9acfd16f',
    world:'daf08d131b5103da9b786820',adventure:'6aa0ad0e8d5b348447ae2238',
    boss:'465e6d82e7db1953a2af7379',rank:'f6729dcf6c20d1317c0b017c',
    game:'23a685f7d1681644cbf1aba2',gems:'074486f2980e08dc49eb2acb',
    zones:'a26d24014d03c4d25ddc3da7'
  };
  const UPDATED_41={
    drops:'cc9173c755965fcac7d9d45a',raids:'a53bc48a577eabd62701bac1',
    forms:'3478bc535b947454f6995677',world:'b6d3a37692c8441889d079e2',
    adventure:'ab972309ae39542d489e7fd7',levels:'95d7530339da5fd95bf954af',
    boss:'d385b3af45eb52b05ec6b891',rank:'288c825aa1a7ddb59356bec3',
    accuracy:'5c0b9810d17462a7a1392735',game:'cee6cfa3097721a14daf592c',
    gems:'2f33f7dc4909407c37bcf141',zones:'f7968b996a2f716528e9f4a3',
    megaRaid:'9dadb41cfce528ad3f81d344'
  };
  // 0.6.421 更改了分区树果、战斗预演和至尊宝石池，沿用 0.6.41 的战斗参数与进化石判定。
  const UPDATED_421={
    raids:'587ee1b1e8463913cd1a22f6',game:'93a92f5c043010ab6366898e',
    adventure:'a18c2ccbfedd3dc073924789',gems:'a36a2865c8a312bb1c43fbcd'
  };
  const UPDATED_422={
    adventure:'3b62e6c0116e32a9e7a3cdd3',game:'ced335ddc31eea2e90471386',
    gems:'c42295613907f67ae07d1cf0',zones:'9fcceddcebf50fa5bf41f775'
  };
  async function matchRule(key,raw,text,encoder,modernZones,current){
    const pairs=[RULE_DIGESTS,RULE_DIGESTS_252,RULE_DIGESTS_26,RULE_DIGESTS_27,RULE_DIGESTS_281,RULE_DIGESTS_29,RULE_DIGESTS_292,RULE_DIGESTS_312,RULE_DIGESTS_32]
      .map(profile=>profile[key]).filter(Boolean);
    if(key==='zones'&&modernZones)pairs.reverse();
    if(!raw||(!pairs.length&&!RULE_DIGESTS_332[key]&&!UPDATED_354[key]&&!UPDATED_41[key])||pairs.some(pair=>raw===pair[0]))return raw;
    const relevant=ruleText(key,text);
    if(!relevant)return raw;
    const digest=(await checksum(encoder.encode(canonical(relevant)))).slice(0,24);
    const update=RULE_DIGESTS_332[key];
    if(digest===UPDATED_41[key]||digest===UPDATED_421[key]||digest===UPDATED_422[key]){
      if(key==='game'&&digest===UPDATED_422.game)current.add('splitGod');
      current.add(key);
      current.add('41:'+key);
      if(key==='levels')return CHECKSUMS.levels[0];
      if(key==='megaRaid')return WEEKLY_RULES[0].megaRaid;
      if(key==='boss')return RULES_312.boss;
      return update[0];
    }
    if(digest===UPDATED_354[key]){
      current.add(key);
      current.add('354:'+key);
      if(key==='encounters')return 'd9fe0c5126471aae457106e8';
      if(key==='boss')return RULES_312.boss;
      return update[0];
    }
    if(update && (digest===update[1]||digest===UPDATED_342[key])){
      current.add(key);
      if(key==='zones'&&digest===UPDATED_342.zones)current.add('megaChroma');
      return update[0];
    }
    return pairs.find(pair=>digest===pair[1])?.[0]||raw;
  }

  async function inspectClient(bytes,id) {
    if (!bytes.byteLength || bytes.byteLength>12582912 || !(await checksum(bytes)).startsWith(id))
      throw Error('构建文件不匹配');
    const code = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    const parts = clientSections(code), encoder = new TextEncoder(), bad = new Set(), hashes = {}, matched=[], current=new Set();
    const spot=spotConfig(parts.drops);
    if(spot)parts.drops=spot.reference;
    const wild=wildPityConfig(parts.drops),geode=geodeConfig(parts.rank);
    if(wild)parts.drops=wild.reference;
    if(geode)parts.rank=geode.reference;
    for (const name of Object.keys(CHECKSUMS)) {
      try {
        const text = parts[name];
        hashes[name]=text && (await checksum(encoder.encode(canonical(text)))).slice(0,24);
        if(hashes[name] && !CHECKSUMS[name].includes(hashes[name])) {
          try {
            const known=await matchRule(name,hashes[name],text,encoder,parts.megaRaid?.includes('.megaNext'),current);
            if(known!==hashes[name]){matched.push(name);hashes[name]=known;}
          } catch { /* 无法确定边界时，仍按原始指纹校验 */ }
        }
        if (!hashes[name] || !CHECKSUMS[name].includes(hashes[name])) bad.add(name);
      } catch { bad.add(name); }
    }
    const {modern,elite,weekly,directChroma=false,teamRage=false}=await verifyElite(parts,hashes,bad,encoder);
    const updatedMoves=k=>[RULE_DIGESTS_252,RULE_DIGESTS_26].some(v=>hashes[k]===v[k][0]);
    const learn252=updatedMoves('game');
    const sameLearn=learn252===updatedMoves('forms');
    if(!sameLearn)bad.add('forms');
    const support=stoneSupport(parts,hashes,bad,spot?.values||SPOT_246,wild?.values,geode?.values);
    const combat=['game','forms','adventure','moves','status','accuracy','zones','clock','weather'];
    const rev332=combat.every(k=>current.has(k));
    // 存活人数、异色属性和首领倍率必须一起升级。避免把新怒气公式套到旧首领。
    const revised=['adventure','boss','zones'].filter(k=>current.has('354:'+k)).length;
    // 首领、招式与战斗流程必须成套匹配。单独改周团战名单不影响普通精英。
    const combat41=['adventure','boss','zones','levels','accuracy','game','forms'];
    const hits41=combat41.filter(k=>current.has('41:'+k)).length;
    const rev41=rev332&&hits41===combat41.length;
    const rev354=rev41||(rev332&&revised===3);
    const megaChroma=rev354||(rev332&&current.has('megaChroma'));
    const mixed=(!rev332&&combat.some(k=>current.has(k)))||(revised>0&&!rev354)||(hits41>0&&!rev41);
    const sameRaid=rev41===current.has('41:megaRaid');
    if(!sameRaid)bad.add('megaRaid');
    if(mixed)bad.add('combat');
    const hordes=current.has('wildRoll');
    if(hordes!==current.has('drops')){support.wild=false;bad.add('wildRoll')}
    if(current.has('raids')){
      if(!current.has('clock')||!current.has('weather')){support.ch=false;bad.add('raids')}
      else if(support.config)support.config={...support.config,weatherRaids:true,raidBreak:current.has('41:raids')};
    }else if(current.has('clock')||current.has('weather')){support.ch=false;bad.add('raids')}
    if(support.config&&hordes)support.config={...support.config,hordes};
    support.prediction=support.ch||support.wild||support.spot||support.geodes;
    const route246=(modern||WEEKLY_RULES.some(w=>hashes.world===w.world)) &&
      RAID_CORE.forms.includes(hashes.forms) && hashes.daily==='e11e8714b34494c16c7d9365';
    const version = code.match(/\.CHANGELOG=\[\{[^}]{0,80}title:"[^"]{0,32}v(\d+(?:\.\d+){1,4})\b/)?.[1];
    const gemPrices=matched.includes('rank')?gemPriceTable(parts.rank):undefined;
    if(support.ch&&support.lossCounts)bad.delete('raids');
    return {label:version?'v'+version:id,mode:'checked',...support,route246,modern,elite:elite&&sameLearn&&!mixed,rev332,megaChroma,rev354,rev41,hordes,learn252,directChroma,teamRage,weekly:weekly&&!mixed&&sameRaid,matched,gemPrices,
      splitGod:rev41&&current.has('splitGod'),
      changed:[...bad].filter(k=>!(route246&&k==='daily') && !(support.pity&&(
        Object.hasOwn(PITY_RULES,k)&&[PITY_RULES[k],PITY_252[k]].includes(hashes[k]) || k==='raidConfig'&&support.config)))};
  }

  async function probeClient(record) {
    let timeout, result;
    try {
      const ctl = new AbortController();
      record.cancel = ()=>ctl.abort();
      timeout=window.setTimeout(record.cancel,15000);
      const response=await window.fetch(record.path,{
        method:'GET',mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
        cache:record.tries===1?'force-cache':'reload',signal:ctl.signal
      });
      if (!response.ok || response.redirected || +response.headers.get('content-length')>12582912)
        throw Error('构建文件不可用');
      const bytes=await response.arrayBuffer();
      if (record!==pendingClient) return;
      result=await inspectClient(bytes,record.path.split('.')[1]);
    } catch {
      result={mode:'failed',retryAt:record.tries<3 ? Date.now()+[0,10000,60000][record.tries] : Infinity};
    } finally {
      if (timeout) window.clearTimeout(timeout);
      delete record.cancel;
    }
    if(record!==pendingClient || record.path!==bundlePath()) {
      if(record===pendingClient) pendingClient=null;
      return;
    }
    Object.assign(record,result);
    CACHE.bundle='';
    updatePanel();
  }

  function clientFor(path,retry=false) {
    if(pendingClient && pendingClient.path!==path) {
      pendingClient.cancel?.();
      pendingClient=null;
    }
    if(!path) return WAIT_CLIENT;
    if(VERIFIED[path]) return VERIFIED[path];
    const previous=pendingClient;
    if(previous && !(previous.mode==='failed' && (retry || Date.now()>=previous.retryAt)))return previous;
    const record={...WAIT_CLIENT,path,label:path.split('.')[1],mode:'checking',tries:(previous?.tries||0)+1};
    pendingClient=record;
    if(!/^\/bundle\/app\.[a-f0-9]{10}\.js$/.test(path) || window.location?.origin!=='https://pokecatch-online.app' ||
       !window.fetch || !window.crypto?.subtle || bundlePath()!==path) {
      record.mode='unavailable';
    } else {
      // 等当前渲染结束再校验。同一构建在校验期间只会触发一次请求。
      Promise.resolve().then(()=>{if(pendingClient===record)probeClient(record)});
    }
    return record;
  }

  function checkMessage(c,feature) {
    if(c.mode==='waiting')return '等待游戏载入';
    if(c.mode==='checking')return feature==='elite'?'正在校验新版本，暂停试算':'正在校验新版本，通过后自动恢复';
    if(c.mode==='failed')return feature==='elite'?'版本校验失败，已暂停试算。点刷新重试':'版本校验失败，已暂停。点刷新重试';
    if(c.mode==='unavailable')return '当前游戏构建尚未校验，已暂停预测与试算。请刷新游戏或更新脚本';
    if(c.problem)return c.problem;
    if(feature==='elite'&&c.pity&&c.prediction)return '进化石已适配，精英战斗规则有变，试算暂时停用。';
    if(feature==='elite')return '精英规则未通过校验，已暂停试算，请更新脚本';
    return '预测规则未通过校验，已暂停预测，请更新脚本';
  }
  function routesOk(c){
    return !c.changed?.some(x=>['encounters','routes','tiers','wildConfig','berry','evolution','clock','weather','levels','adventure'].includes(x) ||
      (!c.route246 && ['daily','world','forms'].includes(x)));
  }
  function checkSummary(c) {
    if (c.mode!=='checked' && !(c.mode==='known' && c.pity && !c.elite)) return '';
    const list=c.prediction&&(!c.ch||!c.wild||!c.spot)
      ? [['ch','团战'],['wild','野外'],['spot','隐藏点'],['elite','精英']]
      : [['prediction','预测'],['elite','精英']];
    if(c.elite&&c.weekly===false)list.push(['weekly','周团战']);
    if(c.pity&&!c.geodes)list.push(['geodes','晶洞']);
    return list.map(([k,title])=>title+(c[k]?'✓':'暂停')).join(' · ');
  }
  function clientState(path,save) {
    const c=clientFor(path);
    if(c.mode!=='checked'||!save)return c;
    const dict=x=>x && typeof x==='object'&&!Array.isArray(x);
    const m=save.mega;
    const storage=!!seedOf(save) && dict(save.adv) && Number.isInteger(save.adv.unlocked);
    const roster=storage && Array.isArray(save.mons) && Array.isArray(save.team);
    const validMega=storage && dict(m) && dict(m.g) && dict(m.s) && ['r','n','q'].every(k=>m[k]===undefined||dict(m[k]));
    const prediction=c.prediction && validMega;
    const elite=c.elite && roster && dict(save.dex);
    const problem=!validMega?'存档字段不匹配，已暂停预测':'';
    return {...c,prediction,elite,problem};
  }


  var KALOS_CHAMPION = 100;
  var RAID_SLOT_MS = 60 * 60 * 1000;
  var RAID_SLOT_CHANCE = 0.075;
  var RAID_LOOKAHEAD = 24 * 7;
  var RAID_DATE = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' });
  var RAID_TIME = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });


  function readSnapshot() {
    const empty = { raw: null, save: null };
    try {
      const raw = window.localStorage.getItem("gachamon-save-v1");
      if (!raw) return empty;
      let data = JSON.parse(raw);
      if (typeof data === "string") data = JSON.parse(data);
      const save = data?.trainer ? data : (data?.state || data?.data || data);
      return save && typeof save === "object" && !Array.isArray(save) ? {raw, save} : {raw, save:null};
    } catch { return empty; }
  }

  function bundlePath() {
    var scripts = document.querySelectorAll('script[src*="/bundle/app."]');
    for (var i = scripts.length - 1; i >= 0; i--) {
      var src = new URL(scripts[i].src, window.location.href);
      if (src.origin === window.location.origin && /^\/bundle\/app\.[a-f0-9]+\.js$/.test(src.pathname)) {
        return src.pathname;
      }
    }
    return '';
  }

  function seedOf(save) {
    var trainer = save.trainer || {};
    function present(value) {
      return typeof value === 'string' ? Boolean(value.trim()) : Number.isFinite(value);
    }
    return present(trainer.since) && present(trainer.id) ? trainer.since + ':' + trainer.id : '';
  }


  // 客户端 fixedRoll 使用两路 32 位散列，最后取 53 位小数。按 UTF-16 码元处理训练家名。
  function hash(input) {
    const finish = (x,y) => Math.imul(x ^ (x >>> 16), 0x85ebca6b) ^
                            Math.imul(y ^ (y >>> 13), 0xc2b2ae35);
    let lo = 890586138, hi = 2156818115;
    for (let offset = 0; offset < input.length; ++offset) {
      const unit = input.charCodeAt(offset);
      lo = Math.imul(0x9e3779b1, unit ^ lo);
      hi = Math.imul(0x5f356495, unit ^ hi);
    }
    const bottom = finish(lo,hi);
    const top = finish(hi,bottom) & 0x1fffff;
    return top / (2 ** 21) + (bottom >>> 0) / (2 ** 53);
  }

  const CH_W = Object.freeze({
    day:'白天', night:'夜晚', sun:'大晴天', fog:'雾', rain:'雨天',
    gale:'大风', storm:'雷雨', snow:'下雪', blizzard:'暴风雪'
  });

  // 已按 0.6.281 核对章节、路段和图鉴条件。

  const CHAPTERS = [
    {"ch":4,"key":"slowbronite","name":"呆壳兽进化石","where":"关都 · 粉红徽章 · 12-13号道路","when":"rain"},
    {"ch":20,"key":"gyaradosite","name":"暴鲤龙进化石","where":"城都 · 愤怒之湖","when":"storm"},
    {"ch":37,"key":"absolite","name":"阿勃梭鲁进化石","where":"丰缘 · 羽毛徽章 · 120号道路","when":"storm"},
    {"ch":55,"key":"abomasite","name":"暴雪王进化石","where":"神奥 · 冰河徽章 · 216/217号道路","when":"blizzard"},
    {"ch":0,"key":"pidgeotite","name":"大比鸟进化石","where":"关都 · 灰色徽章 · 1/2号道路","when":"gale"},
    {"ch":33,"key":"manectite","name":"雷电兽进化石","where":"丰缘 · 发电徽章 · 110号道路","when":"storm"},
    {"ch":35,"key":"altarianite","name":"七夕青鸟进化石","where":"丰缘 · 烟囱山 · 114号道路","when":"gale"},
    {"ch":38,"key":"glalitite","name":"冰鬼护进化石","where":"丰缘 · 送神山山顶","when":"snow"},
    {"ch":39,"key":"sharpedonite","name":"巨牙鲨进化石","where":"丰缘 · 心灵徽章 · 124号道路","when":"rain"},
    {"ch":89,"key":"lucarionite","name":"路卡利欧进化石","where":"卡洛斯 · 植物徽章 · 精练之塔","gem":1,"shiny":true,"boss":"可尔妮的闪光超级路卡利欧"}
  ];

  const WILDS = [
    {"tag":"venusaurite","fam":"妙蛙种子家族","gems":[["venusaurite","妙蛙花进化石"]],"at":["kanto:Forêt de Jade"],"rate":0.01},
    {"tag":"charizardite","fam":"小火龙家族","gems":[["charizardite-x","喷火龙进化石 X"],["charizardite-y","喷火龙进化石 Y"]],"at":["kanto:Route 3","kanto:Route 9"],"when":"night","rate":0.01},
    {"tag":"blastoisinite","fam":"杰尼龟家族","gems":[["blastoisinite","水箭龟进化石"]],"at":["kanto:Route 1","kanto:Pont Pépite"],"when":"rain","rate":0.01},
    {"tag":"beedrillite","fam":"独角虫家族","gems":[["beedrillite","大针蜂进化石"]],"at":["kanto:Forêt de Jade"],"when":"day","rate":0.01},
    {"tag":"pinsirite","fam":"凯罗斯","gems":[["pinsirite","凯罗斯进化石"]],"at":["johto:Parc Naturel","Parc Safari"],"when":"day","rate":0.03},
    {"tag":"scizorite","fam":"飞天螳螂家族","gems":[["scizorite","巨钳螳螂进化石"]],"at":["johto:Parc Naturel"],"when":"day","rate":0.03},
    {"tag":"heracronite","fam":"赫拉克罗斯","gems":[["heracronite","赫拉克罗斯进化石"]],"at":["johto:Route 33","johto:Route 42"],"when":"day","rate":0.03},
    {"tag":"houndoominite","fam":"戴鲁比家族","gems":[["houndoominite","黑鲁加进化石"]],"when":"night","rate":0.015},
    {"tag":"tyranitarite","fam":"幼基拉斯家族","gems":[["tyranitarite","班基拉斯进化石"]],"rate":0.03},
    {"tag":"sceptilite","fam":"木守宫家族","gems":[["sceptilite","蜥蜴王进化石"]],"at":["hoenn:Route 101","hoenn:Route 119"],"rate":0.01},
    {"tag":"blazikenite","fam":"火稚鸡家族","gems":[["blazikenite","火焰鸡进化石"]],"at":["hoenn:Routes 102-103"],"when":"night","rate":0.01},
    {"tag":"swampertite","fam":"水跃鱼家族","gems":[["swampertite","巨沼怪进化石"]],"at":["hoenn:Route 104"],"when":"rain","rate":0.01},
    {"tag":"mawilite","fam":"大嘴娃","gems":[["mawilite","大嘴娃进化石"]],"rate":0.03},
    {"tag":"aggronite","fam":"可可多拉家族","gems":[["aggronite","波士可多拉进化石"]],"at":["hoenn:Grotte Granite"],"rate":0.01},
    {"tag":"lopunnite","fam":"卷卷耳家族","gems":[["lopunnite","长耳兔进化石"]],"at":["sinnoh:Square Paisible","sinnoh:Pré de Floraville"],"rate":0.01}
  ];

  const SPOTS = [
    {"at":"kanto:Tour Pokémon","team":[[94,"耿鬼"]],"key":"gengarite","name":"耿鬼进化石"},
    {"at":"johto:Phare d'Oliville","team":[[181,"电龙"]],"key":"ampharosite","name":"电龙进化石"},
    {"at":"hoenn:Sommet du Mont Mémoria","team":[[308,"恰雷姆"]],"key":"medichamite","when":"fog","name":"恰雷姆进化石"},
    {"at":"hoenn:Route 112","team":[[323,"喷火驼"]],"key":"cameruptite","when":"sun","name":"喷火驼进化石"},
    {"at":"hoenn:Sommet du Mont Mémoria","team":[[354,"诅咒娃娃"]],"key":"banettite","when":"night","name":"诅咒娃娃进化石"},
    {"at":"sinnoh:Route 209","team":[[475,"艾路雷朵"],[282,"沙奈朵"]],"key":"galladite","name":"艾路雷朵进化石"}
  ];

  const OTHERS = [
    {"kind":"owned","key":"kangaskhanite","name":"袋兽进化石","src":"在培育屋孵出袋兽"},
    {"kind":"birth","key":"audinite","name":"差不多娃娃进化石","src":"让差不多娃娃照看孵化"},
    {"kind":"tower","key":"metagrossite","name":"巨金怪进化石","src":"挑战对战塔，累计最高楼层"},
    {"kind":"rank","key":"gardevoirite","name":"沙奈朵进化石","species":282,"src":"把沙奈朵升到等阶 5"},
    {"kind":"rank","key":"salamencite","name":"暴飞龙进化石","species":373,"src":"把暴飞龙升到等阶 5"},
    {"kind":"rank","key":"garchompite","name":"烈咬陆鲨进化石","species":445,"src":"把烈咬陆鲨升到等阶 5"},
    {"kind":"random","key":"aerodactylite","name":"化石翼龙进化石","src":"至尊晶洞 · 掉石池 10%"},
    {"kind":"random","key":"steelixite","name":"大钢蛇进化石","src":"至尊晶洞 · 掉石池 10%"},
    {"kind":"random","key":"sablenite","name":"勾魂眼进化石","src":"至尊晶洞 · 掉石池 10%"},
    {"kind":"random","key":"alakazite","name":"胡地进化石","src":"游戏城 · 推币机"}
  ];

  var SPOT_CHAPTER = { gengarite:4, ampharosite:19, medichamite:38, cameruptite:34, banettite:38, galladite:51 };
  // 只计常规循环的野怪和训练家战，按整轮估算隐藏点冷却。
  const SPOT_BATTLES = {4:22,19:19,34:25,38:30,51:26};
  const SPOT_WEATHER = {
    '34|Route 112':{weather:['sun','rain','storm']},
    '38|Sommet du Mont Mémoria':{weather:['fog','rain','snow']}
  };
  var SPOT_BADGE = { 4:'粉红徽章', 19:'钢铁徽章', 34:'热量徽章', 38:'送神山', 51:'铺石徽章' };
  var REGIONS = [[84, 'kalos'], [66, 'unova'], [48, 'sinnoh'], [31, 'hoenn'], [14, 'johto'], [0, 'kanto']];
  var REGION_NAMES = { kanto: '关都', johto: '城都', hoenn: '丰缘', sinnoh: '神奥', unova: '合众', kalos: '卡洛斯' };
  var PLACE_NAMES = {
    'Forêt de Jade': '常青森林', 'Pont Pépite': '金球大桥', 'Parc Naturel': '自然公园',
    'Parc Safari': '狩猎地带', 'Grotte Granite': '石之洞窟', 'Square Paisible': '互动广场',
    'Pré de Floraville': '花苑花田', 'Tour Pokémon': '宝可梦塔', "Phare d'Oliville": '浅葱灯塔',
    'Grotte Origine': '觉醒祠堂', 'Route Victoire': '冠军之路', 'Grotte Étincelante': '闪耀洞窟',
    'Mont Argenté': '白银山', 'Sommet': '山顶', 'Rive du Lac Courage': '立志湖畔', 'Route 13 (nord)': '13号道路（北）',
    'Sommet du Mont Mémoria': '送神山山顶'
  };
  var MEGA_BASE = {
    70941: 94, 71811: 181, 73081: 308, 73231: 323, 73541: 354, 74751: 475,
    72821: 282, 73731: 373, 74451: 445
  };


  // 背包与使用中的进化石都算拥有。
  function ownedTbl(table, key) {
    const quantities = table?.[key];
    return Array.isArray(quantities) && (quantities[0] >= 1 || quantities[1] >= 1);
  }

  function countValue(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
    var n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }

  function counter(table, key) {
    if (!table) return 0;
    if (typeof table !== 'object' || Array.isArray(table)) return null;
    var value = table[key] == null ? 0 : countValue(table[key]);
    return value !== null && value <= Number.MAX_SAFE_INTEGER - CAP ? value : null;
  }

  // 章节团战使用公用整点时段。掉石和闪光颜色使用另外的存档随机序列。
  function raidChance(key, slot) {
    return slotRoll('mraid:' + key + '|' + slot);
  }
  function slotRoll(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    h ^= h >>> 16;
    h = Math.imul(h, 2246822507);
    h ^= h >>> 13;
    h = Math.imul(h, 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  function raidHour(now) {
    return Math.floor(now / RAID_SLOT_MS);
  }

  function raidOpen(key, slot, chance=RAID_SLOT_CHANCE) {
    var streak = 0;
    while (streak < 16 && raidChance(key, slot - streak) < chance) streak++;
    return streak % 2 === 1;
  }

  // 雨雪取自自然天气，不能用团战覆盖后的天气反推，否则会循环触发。
  const RAIN_SNOW_RAIDS={
    slowbronite:[4,'rain',['rain','storm']],
    glalitite:[38,'snow',['fog','rain','snow']],
    sharpedonite:[39,'rain',['rain','sun','storm']]
  };
  function raidBase(key,slot,chance) {
    if(raidOpen(key,slot,chance))return true;
    const entry=RAIN_SNOW_RAIDS[key];
    if(!entry)return false;
    const [ch,wx,weather]=entry;
    return naturalWeather(ch,{weather},displayPhase(slot*RAID_SLOT_MS),slot)===wx;
  }
  function currentBuff(save,family) {
    const buff=save.buffs?.[family];
    // 分区存档会交换整张增益表，旧存档则在同一张表里标明来源。
    if(!save.link?.stash?.buffs&&save.link?.side==='to'&&buff?.side==='from')return null;
    return buff;
  }
  function raidActive(key,slot,chance,save,raidBreak=false) {
    if(!save)return raidOpen(key,slot,chance);
    const base=raidBase(key,slot,chance);
    const buff=currentBuff(save,'roam');
    if(!buff)return base;
    const spans=[[buff.at??buff.until-8*RAID_SLOT_MS,buff.until],buff.was];
    const overlap=t=>spans.some(span=>span&&span[0]<(t+1)*RAID_SLOT_MS&&span[1]>t*RAID_SLOT_MS);
    if(!raidBreak)return base||overlap(slot-1)&&raidBase(key,slot-1,chance);
    // 0.6.41 延长时段后留空一小时。隔小时连续触发时，跳过的团战也不能延长。
    let extended=false;
    for(let t=base?slot-1:slot;overlap(t-1)&&!raidBase(key,t,chance)&&raidBase(key,t-1,chance);t-=2)
      extended=!extended;
    return base?!extended:extended;
  }
  function raidWindow(key, hour, chance=RAID_SLOT_CHANCE,save=null,raidBreak=false) {
    for(let slot=hour;slot<hour+RAID_LOOKAHEAD;slot++){
      if(!raidActive(key,slot,chance,save,raidBreak))continue;
      let end=slot+1;
      while(save&&end<=slot+12&&raidActive(key,end,chance,save,raidBreak))end++;
      return {open:slot===hour,start:slot*RAID_SLOT_MS,end:end*RAID_SLOT_MS};
    }
    return null;
  }

  function raidTimeRange(window) {
    var day = RAID_DATE.format(window.start);
    var endDay = RAID_DATE.format(window.end);
    return day + ' ' + RAID_TIME.format(window.start) + '–' +
      (day === endDay ? '' : endDay + ' ') + RAID_TIME.format(window.end);
  }

  function raidStatus(entry, adv, window, lossCounts=false) {
    var windowLabel = window ? raidTimeRange(window) : '';
    var target = entry.boss || '该章节的超级首领';
    if (adv.zone && adv.zone.mch === entry.key) {
      return '正在挑战' + target + (lossCounts?'，战败也推进序号，只有胜利才判定掉落':'，获胜才计数') + (window && window.open ? ' · 本时段 ' + windowLabel : '');
    }
    var timing = !window ? '未来 7 天内未找到团战时段' :
      (window.open ? '本团战时段 ' : '下一团战时段 ') + windowLabel + '（设备当地时间）';
    var entrance = '开放后，地图选本章节 → 超级团体战 → 挑战';
    return timing + ' · ' + entrance + (lossCounts?'，战败也推进序号，胜利才判定掉落':'，击败' + target + '才计数') +
      (entry.when ? '。需' + CH_W[entry.when] + '，以游戏入口为准' : '。普通章节循环不会计数');
  }

  // 每个目标维护尚缺的颜色。野外和隐藏点只会给缺少的颜色，团战按首领颜色结算。
  const STANDARD = 1, SPARKLE = 2;
  function missingColors(normal, shiny) {
    return (normal ? 0 : STANDARD) | (shiny ? 0 : SPARKLE);
  }

  // 新版保底按颜色分别累积。旧存档缺少记录时，初值跟随客户端的迁移规则。
  function readStreak(table,key,fallback) {
    if (table === undefined) return fallback;
    if (!table || typeof table !== 'object' || Array.isArray(table)) return null;
    return Object.hasOwn(table,key) ? countValue(table[key]) : fallback;
  }

  function raidStreak(mega,key,attempts,config=RAID_246) {
    const table=mega.dry;
    if (table !== undefined && (!table || typeof table!=='object' || Array.isArray(table))) return null;
    const prior=table?.[key];
    if (prior===undefined) return [attempts,Math.floor(attempts*config.shiny)];
    const n=readStreak(prior,'n',null), s=readStreak(prior,'s',null);
    return n===null || s===null ? null : [n,s];
  }

  function boostedRate(base,misses,limit,step,inclusive=false) {
    return Math.min(1,base+Math.max(0,misses+1-limit+(inclusive?1:0))*step);
  }

  function chapterRate(config,shiny,misses) {
    return boostedRate(config.gem,misses,shiny?config.shinyFrom:config.from,shiny?config.shinyStep:config.step,config.inclusive);
  }
  function poolRate(rate,misses,config) {
    return misses===null ? rate : boostedRate(rate,misses,config.from,config.step,config.inclusive);
  }
  function poolHint(misses,config,remaining=0) {
    const total=poolRate(config.rate,misses,config)*100;
    const single=remaining>0?'本石 '+Number((total/remaining).toFixed(4))+'% · ':'';
    return single+'下次判定 '+Number(total.toFixed(4))+'%'+(remaining?'（池内合计）':'')+' · 连续未出 '+misses+' 次';
  }
  function scanChapter(raid, attempts, sample, ordinary, rare, streak=null, config=RAID_246) {
    const result = {};
    let needed = missingColors(ordinary || raid.shiny, rare);
    const misses=streak?.slice();
    for (let delta=1; needed && delta<=CAP; ++delta) {
      const index=attempts+delta-1;
      const shiny=!!raid.shiny || (!!misses && !(needed & STANDARD)) || sample('mraid',raid.key,index,0)<config.shiny;
      const color=shiny ? SPARKLE : STANDARD;
      if (!(needed & color)) continue;
      const channel=shiny ? 1 : 0;
      const rate=raid.gem ?? (misses ? chapterRate(config,shiny,misses[channel]) : config.gem);
      if (sample('mraid',raid.key,index,1)<rate) {
        result[shiny?'s':'n']=index+1;
        needed ^= color;
      } else if (misses) {
        misses[channel]++;
      }
    }
    return result;
  }

  // 喷火龙 X 和 Y 共用一条计数序列。某颗集齐后，从下一次抽选起排除它。
  function projectPool(source, tag, start, sample, pool, rate, misses=null, config=SPOT_246) {
    const drops = {};
    let remaining = pool.filter(item => item.need);
    const stop = start + CAP;
    const split = source === "gem";
    for (let step = start; remaining.length && step < stop; ++step) {
      const chance=poolRate(rate,misses,config);
      if (sample(source,tag,step,0) >= chance) {
        if (misses!==null) misses++;
        continue;
      }
      // 隐藏点生成时就重置计数。第二种颜色的预测假设玩家按时拾取。
      if (misses!==null) misses=0;
      const choice = remaining.length === 1 ? 0 : Math.trunc(remaining.length * sample(source,tag,step,1));
      const target = remaining[choice];
      const picked = target.need === (STANDARD | SPARKLE)
        ? (sample(source,tag,step,split ? 2 : 1) < 0.1 ? SPARKLE : STANDARD)
        : target.need;
      const result = drops[target.key] ??= {};
      result[picked === SPARKLE ? 's' : 'n'] = step + 1;
      target.need ^= picked;
      if (!target.need) remaining.splice(choice,1);
    }
    return drops;
  }

  function scanWild(rule, battles, sample, normal, shiny, misses=null, config=null) {
    const pool = rule.gems.map(([key]) => ({key, need:missingColors(normal[key],shiny[key])}));
    return projectPool("gem",rule.tag,battles,sample,pool,rule.rate,misses,config);
  }

  function scanSpot({key}, attempts, sample, normal, shiny, misses=null, config=SPOT_246) {
    const singleton = [{key, need:missingColors(normal,shiny)}];
    return projectPool("spot",key,attempts,sample,singleton,config.rate,misses,config)[key] || {};
  }

  // 三颗石头共用至尊晶洞已开启数。池内只保留尚未集齐两种颜色的目标。
  function addGeodeForecast(rows,save,seed,config=null) {
    const keys=['aerodactylite','steelixite','sablenite'];
    const group=keys.map(key=>rows.find(r=>r.key===key));
    const opened=save.under?.opened;
    const cnt=opened===undefined ? 0 : Array.isArray(opened) ? countValue(opened[4]??0) : null;
    if (cnt===null || cnt>Number.MAX_SAFE_INTEGER-CAP) {
      for(const row of group) row.line='至尊晶洞计数异常';
      return;
    }
    const pool=group.map(r=>({key:r.key,need:missingColors(r.ownN,r.ownS)}));
    const sample=(_source,_tag,index,column)=>hash(seed+'|geode4|'+index+'|'+(20+column));
    // 客户端先增加 opened[4] 再迁移旧计数，所以这里直接使用开洞前的 cnt。
    const misses=config?readStreak(save.under,'stoneDry',group.some(r=>r.ownN||r.ownS)?0:cnt):null;
    if(config&&misses===null){
      for(const row of group)row.line='至尊晶洞保底计数异常';
      return;
    }
    const hits=projectPool('gem','geode4',cnt,sample,pool,config?.rate??.1,misses,config);
    const remaining=group.filter(r=>!r.ownN||!r.ownS).length;
    for(const row of group) {
      row.geode=true;
      if(config)row.src='至尊晶洞 · 基础掉率 '+Number((config.rate*100).toFixed(4))+'%';
      row.cnt=cnt;
      setForecast(row,hits[row.key]||{},'','other');
      row.line='普通 '+row.n+' · 闪光 '+row.s;
      row.hint=(config&&!(row.ownN&&row.ownS)?poolHint(misses,config,remaining)+' · ':'')+'已开 '+cnt+' 个至尊晶洞 · 已集齐的石头移出掉落池。';
    }
  }

  function clearedKalos(adv) {
    return Number(adv.unlocked) > KALOS_CHAMPION ||
      (Array.isArray(adv.badges) && adv.badges.includes('Maître Kalos'));
  }

  function placeLabel(place) {
    var pair = place.split(':');
    var node = pair.pop();
    var name = PLACE_NAMES[node] || {'Sous-sol':'地下室','Tour Radio':'广播塔'}[node] || node.replace(/^Routes? ([0-9-]+)$/, '$1号道路');
    return (pair.length ? REGION_NAMES[pair[0]] + ' · ' : '') + name;
  }

  function activeRoute(adv) {
    if (adv.zone || adv.event || adv.tower || adv.league) return { special: true };
    var node = Array.isArray(adv.nodes) && adv.nodes[adv.node];
    var region = Number.isInteger(adv.chapter) && REGIONS.find(function (entry) { return adv.chapter >= entry[0]; });
    return node && node.name && region ? { name: node.name, region: region[1] } : {};
  }

  function sceneConditions() {
    var pill = document.querySelector('#scene-bar .sb-pill');
    var place = document.querySelector('#tl-zone');
    var arena = document.querySelector('#arena');
    if (!pill || !place || !arena || !pill.firstElementChild) return null;
    var phase = { '🌅': 'day', '☀️': 'day', '🌙': 'night' }[pill.firstElementChild.textContent.trim()];
    if (!phase) return null;
    var indoors = Array.from(pill.children).some(function (child) { return child.textContent === '🏠'; });
    return { place: place.textContent.trim(), phase: indoors ? '' : phase,
      weather: indoors ? '' : (arena.dataset.weather || '') };
  }

  function unmetCondition(when, route, scene) {
    if (!when || !route.name || !scene || ![route.name, placeLabel(route.name)].includes(scene.place)) return '';
    var actual = when === 'day' || when === 'night' ? scene.phase : scene.weather;
    return actual === when ? '' : '当前画面未满足' + CH_W[when] + '条件';
  }

  function baseSpecies(mon) {
    return MEGA_BASE[mon.id] || Number(mon.id);
  }

  function spotPending(mega, key) {
    if (mega.spot && mega.spot.key === key) return Boolean(mega.spot.shiny);
    if (mega.wait && Object.prototype.hasOwnProperty.call(mega.wait, key)) return Boolean(mega.wait[key]);
    return null;
  }

  function battlesToSpot(save, spot, gap) {
    var mega = save.mega || {};
    var last = countValue(mega.qb && mega.qb[spot.key]);
    var current = countValue(save.stats && save.stats.battles);
    if (last === null || current === null || current < last) return 0;
    return Math.max(0, gap - (current - last));
  }

  function setForecast(row, hit, reason, kind) {
    var units = { ch: '场团战胜利', wild: row.hordes?'次有效判定':'场有效战斗', spot: '次有效判定', other: '个至尊晶洞' };
    function label(target, owned, pending, override) {
      if (owned) return '已拥有';
      if (pending === true) return '已生成，待拾取';
      if (pending === false) return '拾取后更新';
      if (override) return override;
      if (reason) return '—';
      if (!target) return '往后 ' + CAP.toLocaleString('zh-CN') + ' 次未找到';
      if (kind==='ch' && row.lossCounts) return '按全胜估算，还差 '+(target-row.cnt)+' 场（第 '+target+' 次挑战）';
      return '还差 ' + (target - row.cnt) + ' ' + units[kind] + '（累计第 ' + target + ' 次）';
    }
    row.kind = kind;
    row.n = label(hit.n, row.ownN, row.pending == null ? null : !row.pending, row.normalSource);
    row.s = label(hit.s, row.ownS, row.pending == null ? null : row.pending);
    row.remN = !row.ownN && hit.n ? hit.n - row.cnt : Infinity;
    row.remS = !row.ownS && hit.s ? hit.s - row.cnt : Infinity;
    if (reason) row.status = reason;
    return row;
  }

  function milestoneProgress(save, available, blocked, flags) {
    const sources = [available, save.pension?.mons, save.worldOuts, save.mktOut, [save.tradeIn,save.tradeOut]];
    for (const slot of Array.isArray(save.under?.slots) ? save.under.slots : []) sources.push(slot?.mons);
    const ranks = new Map();
    for (const group of sources) {
      if (!Array.isArray(group)) continue;
      for (const item of group) {
        const mon = item?.mon || item;
        if (mon?.id == null) continue;
        const id = baseSpecies(mon);
        const values = ranks.get(id) || [0,0];
        const channel = Number(Boolean(mon.shiny));
        values[channel] = Math.max(values[channel],countValue(mon.rank) ?? 0);
        ranks.set(id,values);
      }
    }
    const tower = save.tower;
    const highest = Math.max(countValue(tower?.top) ?? 0,countValue(tower?.best?.floor) ?? 0);
    const hatched = save.mega?.au;
    return OTHERS.map(rule => {
      const {key,name,src,kind} = rule;
      const row = {key,name,src,kind:'other',...flags(key),hint:'',remN:Infinity,remS:Infinity};
      const track = (n,s,goals) => {
        if (!row.ownN && !blocked) row.remN = Math.max(0,goals[0]-n);
        if (!row.ownS && !blocked) row.remS = Math.max(0,goals[1]-s);
        return '普通 ' + n + '/' + goals[0] + ' · 闪光 ' + s + '/' + goals[1];
      };
      switch (kind) {
        case 'rank': {
          const [standard,shiny] = ranks.get(rule.species) || [0,0];
          row.line = '最高等阶 · ' + track(standard,shiny,[5,5]);
          row.hint = '每次先练到 100 级，在宝可梦详情点“提升等阶”，消耗地下通道的宝石。升阶后等级重置为 5 级。普通和闪光分别达到 5 阶，获得对应进化石。';
          break;
        }
        case 'birth':
          row.line = '照看孵化 · ' + track(countValue(hatched?.[0]) || 0,countValue(hatched?.[1]) || 0,[25,25]);
          break;
        case 'tower':
          track(highest,highest,[165,200]);
          row.line = '最高 ' + highest + ' 层 · 普通需 165 层，闪光需 200 层';
          break;
        default:
          if(key==='alakazite')row.hint='把落在台面上的胡地进化石推进中间托盘，两侧不计。';
          row.line = kind === 'owned' ? '孵出对应颜色后获得' : '按游戏掉落获取';
      }
      if (blocked) row.line = blocked;
      return row;
    });
  }

  function buildRows(save, bundle, scene, hour = raidHour(Date.now())) {
    const seed = seedOf(save);
    const sample = (source,code,step,column) => hash(`${seed}|${source}:${code}|${step}|${column}`);
    const {mega,adv} = {mega:save.mega || {},adv:save.adv || {}};
    const flags = key => ({ownN:ownedTbl(mega.g,key),ownS:ownedTbl(mega.s,key)});
    const unlocked = clearedKalos(adv);
    const route = activeRoute(adv);
    const client=clientState(bundle,save);
    const problem = client.prediction ? (seed ? '' : '存档缺少训练家创建时间或 ID') : checkMessage(client,'prediction');
    const gate = problem || (unlocked ? '' : '通关卡洛斯联盟后解锁');
    const invalid = (cnt,unit) => gate || (cnt === null ? unit+'计数异常' : '');
    const at = [route.region,route.name].join(':');
    const mons = Array.isArray(save.mons) ? save.mons.filter(Boolean) : [];
    const lineup = Array.isArray(save.road) && save.road.length ? save.road : save.team;
    const present = new Set(mons.filter(m => Array.isArray(lineup) && lineup.includes(m.uid)).map(baseSpecies));

    function chapter(rule) {
      const {key,name,where,when} = rule;
      const cnt = counter(mega.r,key);
      const {ownN,ownS} = flags(key);
      const config=client.config;
      const pity=client.ch && client.pity && rule.gem==null;
      const streak=pity ? raidStreak(mega,key,cnt,config) : null;
      const why = invalid(cnt,client.lossCounts?'团战挑战':'团战胜场') || (!client.ch?'章节团战规则有变，暂停本项预测':'') || (pity&&!streak?'团战保底计数异常':'') || (Number(adv.unlocked ?? -1) < rule.ch ? '对应章节尚未解锁' : '');
      const active = !why && !(ownS && (ownN || rule.shiny));
      const slot = active ? raidWindow(key,hour,config.event,config.weatherRaids?save:null,config.raidBreak) : null;
      const forecast = active ? scanChapter(rule,cnt,sample,ownN,ownS,streak,config) : {};
      let hint='';
      if (active && streak) {
        const shiny=ownN || sample('mraid',key,cnt,0)<config.shiny;
        const misses=streak[shiny?1:0];
        const chance=chapterRate(config,shiny,misses);
        hint=(ownN?'固定闪光首领':shiny?'下一战闪光首领':'下一战普通首领')+
          (shiny&&ownS?' · 闪光已拥有，本场不会掉普通石':' · 掉率 '+Number((chance*100).toFixed(4))+'% · 同色未掉 '+misses+' 场');
      }
      return setForecast({
        key,name,where,cnt,ownN,ownS,hint,when:CH_W[when],
        normalSource:rule.shiny ? '精练之塔剧情赠送' : '',
        lossCounts:client.lossCounts,raidAt:slot?.start ?? null,raidEnd:slot?.end ?? null,raidOpen:!!slot?.open,status:active ? raidStatus(rule,adv,slot,client.lossCounts) : ''
      },forecast,why,'ch');
    }

    function habitat(rule) {
      const {tag,fam,when,gems} = rule;
      const cnt = counter(mega.n,tag);
      const owned = prop => Object.fromEntries(gems.map(([key]) => [key,flags(key)[prop]]));
      const normal=owned('ownN'), shiny=owned('ownS'), limits=client.wildConfig;
      const cfg=limits?{rate:rule.rate,from:limits.from[rule.rate]??Math.round(1.5/rule.rate),step:limits.step,inclusive:true}:null;
      // X/Y 共用同一条未掉落记录，任一颗或任一颜色出货都清零。
      const misses=cfg?readStreak(mega.nd,tag,gems.some(([key])=>normal[key]||shiny[key])?0:cnt):null;
      const why = invalid(cnt,client.hordes?'野外有效判定':'野外有效战斗') || (!client.wild?'野外规则有变，暂停本项预测':'') ||
        (cfg&&misses===null?'野外保底计数异常':'');
      const forecast = why ? {} : scanWild(rule,cnt,sample,normal,shiny,misses,cfg);
      const remaining=gems.length>1?gems.filter(([key])=>!normal[key]||!shiny[key]).length:0;
      const where = routeLocations(tag,client.hordes) || rule.at?.map(placeLabel).join(' / ') || '主线野外不限路段，仅击败目标家族计数';
      const wrongArea = route.name && rule.at && !rule.at.some(x => x === at || x === route.name);
      const tip = route.special ? '当前处于特殊玩法，请回主线野外' :
        wrongArea ? '当前路段不计入这颗石头' : unmetCondition(when,route,scene);
      return gems.map(([key,name]) => {
        const colors = flags(key);
        const status = colors.ownN && colors.ownS ? '' : tip;
        const hint=!why&&cfg&&!(colors.ownN&&colors.ownS)?poolHint(misses,cfg,remaining)+(client.hordes?' · 群战逐只判定，出石即停':''):'';
        return setForecast({key,name,tag,fam,hordes:client.hordes,when:CH_W[when],where,cnt,status,hint,...colors},
          forecast[key] || {},why,'wild');
      });
    }

    // road 是当前冒险队伍，team 可能仍在等待宝可梦中心换队。
    const inBox=new Set(mons.map(baseSpecies));
    const plain=new Set(mons.filter(m=>!MEGA_BASE[m.id]).map(m=>Number(m.id)));
    const selected=new Set(mons.filter(m=>Array.isArray(save.team)&&save.team.includes(m.uid)).map(baseSpecies));
    function hidden(rule) {
      const {key,name,when,team} = rule;
      const {ownN,ownS} = flags(key);
      const cnt = counter(mega.q,key);
      const misses=client.pity ? readStreak(mega.qd,key,ownN||ownS?0:cnt) : null;
      const why = invalid(cnt,'隐藏点判定') || (!client.spot?'隐藏点规则有变，暂停本项预测':'') || (client.pity && misses===null?'隐藏点保底计数异常':'');
      const pending = client.prediction && client.spot ? spotPending(mega,key) : null;
      const absent=team.filter(([id])=>!present.has(id)).map(([,name])=>name);
      const unavailable=team.filter(([id])=>!inBox.has(id)).map(([,name])=>name);
      const clash=team.filter(([id])=>!plain.has(id)).length>1;
      const teamReady=!absent.length;
      const canBring=!unavailable.length&&!clash;
      const preparing=!teamReady&&team.every(([id])=>selected.has(id));
      const label=team.map(([,name])=>name).join(' + ');
      const crew=teamReady?'已带 '+label:unavailable.length?'盒中缺 '+unavailable.join('、'):
        clash?'两只 Mega 无法同队':preparing?'等换队生效 · '+label:'需带 '+absent.join(' + ');
      const status=pending!=null?'返回指定路段拾取，当前隐藏点不会继续判定':
        (why||ownN&&ownS)?'':crew;
      const forecast = why || pending != null ? {} : scanSpot(rule,cnt,sample,ownN,ownS,misses,client.spotConfig);
      const cfg=client.spotConfig;
      const hint=!why && pending==null && misses!==null && !(ownN&&ownS)
        ? poolHint(misses,cfg) : '';
      return setForecast({
        key,name,cnt,ownN,ownS,pending,hint,where:placeLabel(rule.at),spotReady:!why,
        teamReady,canBring,preparing,crew,when:CH_W[when],team:label,status
      },forecast,pending == null ? why : '','spot');
    }

    const other=milestoneProgress(save,mons,gate,flags);
    if (!gate && client.geodes) addGeodeForecast(other,save,seed,client.geodeConfig);
    return {
      progress:{unlocked,problem}, ch:CHAPTERS.map(chapter), wild:WILDS.flatMap(habitat),
      spot:SPOTS.map(hidden), other
    };
  }

  // 离线汇总自游戏遭遇表。路段按名称、野怪数、白天和夜间遭遇池编号记录。
  var FARM_ROUTES = {
    "venusaurite": {"family":[1,2,3],"names":"妙蛙种子、妙蛙草、妙蛙花","places":[{"ch":0,"areas":[["Forêt de Jade",4,2,-1]]},{"ch":7,"areas":[["Forêt de Jade",3,10,-1]]}]},
    "charizardite": {"family":[4,5,6],"names":"小火龙、火恐龙、喷火龙","places":[{"ch":1,"areas":[["Route 3",2,-1,3]]},{"ch":3,"areas":[["Route 9",2,-1,6]]}]},
    "blastoisinite": {"family":[7,8,9],"names":"杰尼龟、卡咪龟、水箭龟","places":[{"ch":0,"areas":[["Route 1",3,0,1]]},{"ch":1,"areas":[["Pont Pépite",4,4,5]]},{"ch":7,"areas":[["Route 1",3,8,9]]}]},
    "beedrillite": {"family":[13,14,15],"names":"独角虫、铁壳蛹、大针蜂","places":[{"ch":0,"areas":[["Forêt de Jade",4,2,-1]]},{"ch":7,"areas":[["Forêt de Jade",3,10,-1]]}]},
    "pinsirite": {"family":[127],"names":"凯罗斯","places":[{"ch":4,"areas":[["Parc Safari",5,7,-1]]},{"ch":17,"areas":[["Parc Naturel",4,12,-1]]},{"ch":38,"areas":[["Parc Safari",4,25,-1]]}]},
    "scizorite": {"family":[123,212],"names":"飞天螳螂、巨钳螳螂","places":[{"ch":17,"areas":[["Parc Naturel",4,12,-1]]}]},
    "heracronite": {"family":[214],"names":"赫拉克罗斯","places":[{"ch":15,"areas":[["Route 33",2,11,-1]]},{"ch":20,"areas":[["Route 42",3,13,-1]]}]},
    "houndoominite": {"family":[228,229],"names":"戴鲁比、黑鲁加","places":[{"ch":52,"areas":[["Route 214",3,-1,32],["Rive du Lac Courage",3,-1,33]]},{"ch":88,"areas":[["Route 10",3,-1,36],["Route 11",3,-1,37]]},{"ch":90,"areas":[["Route 13",4,-1,38],["Route 13 (nord)",3,-1,39]]},{"ch":92,"areas":[["Route 16",3,-1,40]]},{"ch":95,"areas":[["Route 21",3,-1,42]]}]},
    "tyranitarite": {"family":[246,247,248],"names":"幼基拉斯、沙基拉斯、班基拉斯","places":[{"ch":30,"areas":[["Mont Argenté",5,14,14],["Sommet",3,15,16]]},{"ch":83,"areas":[["Route 15",1,34,34]]},{"ch":94,"areas":[["Route 18",3,-1,41]]}]},
    "sceptilite": {"family":[252,253,254],"names":"木守宫、森林蜥蜴、蜥蜴王","places":[{"ch":31,"areas":[["Route 101",3,17,-1]]},{"ch":37,"areas":[["Route 119",4,24,-1]]}]},
    "blazikenite": {"family":[255,256,257],"names":"火稚鸡、力壮鸡、火焰鸡","places":[{"ch":31,"areas":[["Routes 102-103",5,-1,18]]}]},
    "swampertite": {"family":[258,259,260],"names":"水跃鱼、沼跃鱼、巨沼怪","places":[{"ch":31,"areas":[["Route 104",3,19,20]]},{"ch":36,"areas":[["Route 104",3,22,23]]}]},
    "mawilite": {"family":[303],"names":"大嘴娃","places":[{"ch":32,"areas":[["Grotte Granite",4,21,21]]},{"ch":41,"areas":[["Grotte Origine",3,26,26]]},{"ch":42,"areas":[["Route Victoire",6,27,27]]},{"ch":87,"areas":[["Grotte Étincelante",4,35,35]]}]},
    "aggronite": {"family":[304,305,306],"names":"可可多拉、可多拉、波士可多拉","places":[{"ch":32,"areas":[["Grotte Granite",4,21,21]]}]},
    "lopunnite": {"family":[427,428],"names":"卷卷耳、长耳兔","places":[{"ch":49,"areas":[["Pré de Floraville",3,28,29]]},{"ch":50,"areas":[["Square Paisible",2,30,31]]}]}
  };
  var FARM_CHAPTERS = {
    22:{name:'广播塔',steps:[20.4,20.4]},
    "0": {"name":"灰色徽章","steps":[15.4,15.4]},
    "1": {"name":"蓝色徽章","steps":[29.4,29.4]},
    "3": {"name":"彩虹徽章","steps":[23.7,23.7]},
    "4": {"name":"粉红徽章","steps":[28.1,28.1]},
    "7": {"name":"绿色徽章","steps":[26.1,26.1]},
    "15": {"name":"昆虫徽章","steps":[28.1,28.1]},
    "17": {"name":"雾徽章","steps":[29.4,29.4]},
    "19": {"name":"钢铁徽章","steps":[23.4,23.4]},
    "20": {"name":"愤怒之湖","steps":[26.4,26.4]},
    "30": {"name":"白银山","steps":[24.7,24.7]},
    "31": {"name":"原石徽章","steps":[26.1,26.1]},
    "32": {"name":"拳头徽章","steps":[23.4,23.4]},
    "34": {"name":"热量徽章","steps":[30.4,30.4]},
    "36": {"name":"平衡徽章","steps":[28.8,28.8]},
    "37": {"name":"羽毛徽章","steps":[31.1,31.1]},
    "38": {"name":"送神山","steps":[34.4,34.4]},
    "41": {"name":"雨滴徽章","steps":[31.4,31.4]},
    "42": {"name":"冠军之路","steps":[21.7,21.7]},
    "49": {"name":"森林徽章","steps":[45.5,45.5]},
    "50": {"name":"遗迹徽章","steps":[31.4,31.4]},
    "51": {"name":"铺石徽章","steps":[31.1,31.1]},
    "52": {"name":"湿地徽章","steps":[46.5,46.5]},
    "83": {"name":"巨人洞窟","steps":[35.2,35.2]},
    "87": {"name":"岩壁徽章","steps":[27.1,27.1]},
    "88": {"name":"战斗徽章","steps":[26.1,26.1]},
    "90": {"name":"电压徽章","steps":[24.4,24.4]},
    "92": {"name":"超能徽章","steps":[32.5,32.5]},
    "94": {"name":"冰山徽章","steps":[23.4,23.4]},
    "95": {"name":"冠军之路","steps":[34.8,34.8]}
  };
  // 每个路段用时段、小时天气和每日轮换选择一条遇敌表。成对记录图鉴编号与相对权重。
  const FARM_ENV = {"climates":{"0":{"rain":7,"storm":1.5},"1":{"rain":7,"snow":1,"storm":2},"3":{"rain":8,"snow":2,"storm":2},"4":{"rain":8,"storm":2},"7":{"rain":10,"storm":2.5},"15":{"rain":6,"storm":1.5},"17":{"rain":7,"storm":1.5},"20":{"rain":7,"snow":1,"storm":2},"30":{"rain":4,"storm":1.5,"snow":4},"31":{"rain":8,"sun":8,"storm":2},"32":{"rain":5,"sun":3,"storm":1.5},"36":{"sand":6,"sun":7,"rain":1,"storm":0.5},"37":{"rain":15,"sun":5,"storm":4.5},"38":{"rain":8,"sun":5,"storm":2,"fog":3,"snow":1},"41":{"rain":12,"sun":4,"storm":4},"42":{"sun":3,"rain":1,"storm":0.5},"49":{"rain":16,"sun":4.75,"storm":5},"50":{"rain":8,"sun":2.5,"snow":4,"storm":1.5},"52":{"rain":20,"sun":5.5,"storm":3,"fog":2},"83":{"rain":19,"sun":19,"storm":5,"fog":4},"87":{"sun":6,"rain":7,"storm":2.5,"sand":4},"88":{"rain":7,"sun":5,"storm":2},"90":{"sand":10,"sun":4,"rain":4},"92":{"rain":9,"sun":5,"storm":1,"snow":4,"blizzard":1},"94":{"rain":13,"sun":3,"snow":3,"storm":1.5,"fog":4},"95":{"fog":3,"rain":6,"sun":3,"storm":1}},"routes":{"0|Forêt de Jade":{"weather":["rain","storm"],"indoor":false,"variants":{"0":[0,1,0],"0storm":[2,3,2]}},"7|Forêt de Jade":{"weather":["rain","storm"],"indoor":false,"variants":{"0":[4,5,4],"0storm":[6,7,6]}},"1|Route 3":{"weather":["rain","snow","storm"],"indoor":false,"variants":{"0":[8,9,8]}},"3|Route 9":{"weather":["rain","snow","storm"],"indoor":false,"variants":{"0":[10,11,10],"0rain":[12,13,12],"0storm":[14,15,14]}},"0|Route 1":{"weather":["rain","storm"],"indoor":false,"variants":{"0":[16,17,16],"0rain":[18,19,18]}},"1|Pont Pépite":{"weather":["rain","storm"],"indoor":false,"variants":{"0":[20,21,20],"0rain":[22,23,22],"0storm":[24,25,24]}},"7|Route 1":{"weather":["rain","storm"],"indoor":false,"variants":{"0":[26,27,26],"0rain":[28,29,28]}},"4|Parc Safari":{"weather":["rain","storm"],"indoor":false,"variants":{"0":[30,31,30],"0rain":[32,33,32],"0storm":[34,35,34]}},"17|Parc Naturel":{"weather":["rain","storm"],"indoor":false,"variants":{"0":[36,37,36],"0rain":[38,39,38],"0storm":[40,41,40]}},"38|Parc Safari":{"weather":["rain","sun","storm"],"indoor":false,"variants":{"0":[42,43,42],"0rain":[44,45,44],"0sun":[46,43,46],"0storm":[47,48,47]}},"15|Route 33":{"weather":["rain","storm"],"indoor":false,"variants":{"0":[49,50,49],"0rain":[51,52,51],"0storm":[53,54,53]}},"20|Route 42":{"weather":["rain","snow","storm"],"indoor":false,"variants":{"0":[55,56,55],"0rain":[57,58,57],"0snow":[59,60,59],"0storm":[61,62,61]}},"52|Route 214":{"weather":["rain","sun","storm"],"indoor":false,"variants":{"0":[63,64,63],"1":[69,70,69],"0rain":[65,66,65],"0sun":[67,68,67],"1rain":[71,72,71],"1sun":[73,74,73]}},"52|Rive du Lac Courage":{"weather":["rain","sun","storm"],"indoor":false,"variants":{"0":[75,76,75],"1":[75,76,75],"0rain":[77,78,77],"0sun":[79,80,79],"0storm":[81,82,81],"1rain":[77,78,77],"1sun":[79,80,79],"1storm":[81,82,81]}},"88|Route 10":{"weather":["rain","sun","storm"],"indoor":false,"variants":{"0":[83,84,83],"0rain":[85,86,85],"0sun":[87,88,87],"0storm":[89,90,89]}},"88|Route 11":{"weather":["rain","sun","storm"],"indoor":false,"variants":{"0":[91,92,91],"0rain":[93,94,93],"0sun":[95,96,95],"0storm":[97,98,97]}},"90|Route 13":{"weather":["sand","sun"],"indoor":false,"variants":{"0":[99,100,99],"0sand":[101,102,101],"0sun":[103,104,103]}},"90|Route 13 (nord)":{"weather":["sand","sun"],"indoor":false,"variants":{"0":[105,106,105],"0sand":[107,108,107],"0sun":[109,110,109]}},"92|Route 16":{"weather":["rain","sun","storm"],"indoor":false,"variants":{"0":[111,112,111],"0rain":[113,114,113],"0sun":[115,116,115],"0storm":[117,118,117]}},"95|Route 21":{"weather":["rain","sun","storm"],"indoor":false,"variants":{"0":[119,120,119],"0rain":[121,122,121],"0sun":[123,124,123],"0storm":[125,126,125]}},"30|Mont Argenté":{"weather":[],"indoor":true,"variants":{"0":[127,127,127]}},"30|Sommet":{"weather":["snow","storm"],"indoor":false,"variants":{"0":[128,129,128],"0snow":[130,131,130]}},"83|Route 15":{"weather":["rain","sun","storm"],"indoor":false,"variants":{"0":[132,132,132]}},"94|Route 18":{"weather":["rain","sun","snow","storm"],"indoor":false,"variants":{"0":[133,134,133],"0rain":[135,136,135],"0sun":[137,138,137],"0snow":[135,136,135],"0storm":[139,140,139]}},"31|Route 101":{"weather":["rain","sun","storm"],"indoor":false,"variants":{"0":[141,142,141]}},"37|Route 119":{"weather":["rain","storm","sun"],"indoor":false,"variants":{"0":[143,144,143],"1":[150,151,150],"0rain":[145,146,145],"0storm":[147,148,147],"0sun":[149,144,149],"1rain":[152,153,152],"1storm":[154,155,154],"1sun":[156,151,156]}},"31|Routes 102-103":{"weather":["rain","sun","storm"],"indoor":false,"variants":{"0":[157,158,157],"0rain":[159,160,159],"0sun":[161,158,161],"0storm":[162,163,162]}},"31|Route 104":{"weather":["sun","rain","storm"],"indoor":false,"variants":{"0":[164,165,164],"0rain":[166,167,166],"0storm":[168,169,168]}},"36|Route 104":{"weather":["sun","rain","storm"],"indoor":false,"variants":{"0":[170,171,170],"0rain":[172,173,172],"0storm":[174,175,174]}},"32|Grotte Granite":{"weather":[],"indoor":true,"variants":{"0":[176,176,176]}},"41|Grotte Origine":{"weather":[],"indoor":true,"variants":{"0":[177,177,177]}},"42|Route Victoire":{"weather":[],"indoor":true,"variants":{"0":[178,178,178]}},"87|Grotte Étincelante":{"weather":[],"indoor":true,"variants":{"0":[179,179,179]}},"49|Pré de Floraville":{"weather":["rain","sun","storm"],"indoor":false,"variants":{"0":[180,181,180],"1":[184,185,184],"0storm":[182,183,182],"1sun":[186,187,186],"1storm":[188,189,188]}},"50|Square Paisible":{"weather":["rain","sun"],"indoor":false,"variants":{"0":[190,191,190],"1":[192,193,192],"1sun":[194,195,194]}}},"fixed":{},"types":["sun"],"shift":{"rain":["snow"],"storm":["rain","snow"],"snow":["rain","blizzard"],"sun":[],"sand":[],"ash":[],"fog":[],"blizzard":["snow","rain"],"breeze":[],"gale":[]},"roam":{"243":"storm","244":"sun","245":"rain","380":"breeze","381":"breeze","641":"gale","642":"storm"},"chance":0.54,"tiers":{"1":2,"2":2,"3":2,"4":2,"5":2,"7":2,"8":2,"9":2,"10":0,"11":1,"12":1,"13":0,"14":1,"15":1,"16":0,"17":1,"18":1,"19":0,"20":1,"21":0,"22":1,"23":0,"24":1,"25":0,"27":0,"28":1,"29":0,"30":1,"32":0,"33":1,"35":0,"39":0,"41":0,"42":1,"43":0,"44":1,"46":0,"47":1,"48":0,"49":1,"50":0,"51":1,"54":0,"55":1,"56":0,"57":1,"60":0,"61":1,"63":0,"64":1,"66":0,"67":1,"69":0,"70":1,"72":0,"73":1,"74":0,"75":1,"77":0,"79":0,"80":1,"84":0,"85":1,"92":0,"93":1,"95":0,"98":0,"99":1,"100":0,"101":1,"102":0,"104":0,"105":1,"111":1,"112":1,"113":2,"115":1,"118":0,"119":1,"123":2,"127":2,"128":1,"129":0,"130":2,"133":1,"147":2,"148":2,"149":2,"163":0,"164":1,"165":0,"166":1,"167":0,"168":1,"177":0,"178":1,"179":0,"180":1,"181":2,"183":0,"184":1,"185":1,"187":0,"188":1,"190":0,"191":0,"193":0,"195":1,"198":0,"200":0,"202":1,"203":0,"207":0,"209":0,"210":1,"214":2,"215":0,"216":0,"217":1,"218":0,"219":1,"220":0,"221":1,"228":0,"229":2,"246":2,"247":2,"248":2,"252":2,"253":2,"254":2,"255":2,"257":2,"258":2,"259":2,"260":2,"261":0,"262":1,"263":0,"264":1,"265":0,"266":1,"267":1,"268":1,"269":1,"270":0,"271":1,"273":0,"276":0,"277":1,"278":0,"279":1,"280":1,"283":1,"284":1,"293":0,"294":1,"295":1,"296":0,"297":1,"299":0,"302":1,"303":1,"304":0,"305":1,"306":2,"307":0,"308":1,"309":0,"310":1,"315":0,"318":0,"319":1,"324":0,"327":0,"328":0,"329":1,"330":1,"333":0,"334":1,"337":1,"338":1,"339":0,"340":1,"349":2,"352":1,"353":0,"357":1,"396":0,"397":1,"398":1,"399":0,"400":1,"401":0,"402":1,"403":0,"404":1,"412":0,"413":1,"415":0,"416":1,"417":0,"420":1,"421":1,"424":1,"425":0,"426":1,"427":0,"434":0,"435":1,"443":2,"444":2,"446":1,"451":0,"452":1,"469":1,"505":1,"527":0,"532":0,"533":1,"538":1,"539":1,"550":0,"561":0,"587":2,"590":0,"591":1,"597":0,"622":0,"631":1,"632":0,"667":1,"701":2,"702":2,"708":0,"710":1,"41202":0,"41302":1,"42101":1,"55001":0,"71001":1,"71002":1,"71003":1},"pools":[[1,555556,10,1944444,11,1922515,12,577485,13,1944444,14,1922515,15,577485,25,555556],
    [25,2380952,43,3809524,48,3809524],
    [1,505051,10,1767677,11,1747741,12,524987,13,1767677,14,1747741,15,524987,25,1414141],
    [25,4666667,43,2666667,48,2666667],
    [1,388889,2,138889,3,27778,10,1944444,11,1922515,12,577485,13,1944444,14,1922515,15,577485,25,555556],
    [25,2380952,43,2807018,44,1002506,48,2807018,49,1002506],
    [1,353535,2,126263,3,25253,10,1767677,11,1747741,12,524987,13,1767677,14,1747741,15,524987,25,1414141],
    [25,4666667,43,1964912,44,701754,48,1964912,49,701754],
    [16,1939058,17,692521,21,3684211,27,1052632,39,1578947,74,1052632],
    [4,475382,5,169779,27,1612903,35,1290323,39,4838710,74,1612903],
    [19,1939058,20,692521,21,2326870,22,831025,23,1163435,24,415512,27,1163435,28,415512,74,775623,75,277008],
    [4,327485,5,116959,19,3274854,20,1169591,23,1228070,24,438596,27,1228070,28,438596,35,666667,74,818713,75,292398],
    [19,1860712,20,664540,21,2232855,22,797448,23,1116427,24,398724,27,1116427,28,398724,74,744285,75,265816,100,297714,101,106326],
    [4,313550,5,111982,19,3135498,20,1119821,23,1175812,24,419933,27,1175812,28,419933,35,638298,74,783875,75,279955,100,313550,101,111982],
    [19,1690005,20,603573,21,2028006,22,724288,23,1014003,24,362144,25,366972,27,1014003,28,362144,74,676002,75,241429,100,676002,101,241429],
    [4,283401,5,101215,19,2834008,20,1012146,23,1062753,24,379555,25,384615,27,1062753,28,379555,35,576923,74,708502,75,253036,100,708502,101,253036],
    [16,5500000,19,4500000],
    [19,10000000],
    [7,566038,16,5188679,19,4245283],
    [7,789474,19,9210526],
    [10,853659,11,844031,12,253530,13,853659,14,844031,15,253530,16,1078306,17,385109,54,487805,63,718870,64,256739,69,1078306,70,385109,118,731707,129,718870,130,256739],
    [43,2794918,44,998185,48,1034483,54,689655,63,1524501,64,544465,118,1034483,129,1016334,130,362976],
    [7,344319,8,122971,10,654206,11,646827,12,194294,13,654206,14,646827,15,194294,16,826365,17,295130,54,934579,60,1308411,63,550910,64,196754,69,826365,70,295130,118,560748,129,550910,130,196754],
    [7,443881,8,158529,43,1953075,44,697527,48,722892,54,1204819,60,1686747,63,1065314,64,380469,118,722892,129,710209,130,253646],
    [10,714286,11,706230,12,212137,13,714286,14,706230,15,212137,16,902256,17,322234,54,816327,60,1224490,63,601504,64,214823,69,902256,70,322234,118,612245,129,601504,130,214823],
    [43,2190612,44,782361,48,810811,54,1081081,60,1621622,63,1194879,64,426743,118,810811,129,796586,130,284495],
    [16,3850000,17,1375000,18,275000,19,3315789,20,1184211],
    [19,7368421,20,2631579],
    [7,396226,8,141509,9,28302,16,3632075,17,1297170,18,259434,19,3128103,20,1117180],
    [7,552632,8,197368,9,39474,19,6786704,20,2423823],
    [29,950764,30,984720,32,950764,33,984720,46,396152,47,356537,84,633843,85,226372,102,860215,111,633843,112,226372,113,107527,115,107527,118,396152,119,141483,123,430108,127,430108,128,215054,129,633843,130,226372,147,79230,148,28297],
    [29,921053,30,953947,32,921053,33,953947,46,383772,47,345395,48,767544,49,690789,92,383772,93,137061,102,833333,111,614035,112,219298,113,104167,115,104167,118,383772,119,137061,123,104167,127,104167,129,614035,130,219298,147,76754,148,27412],
    [29,730753,30,756851,32,730753,33,756851,46,304480,47,274032,54,365376,55,130492,60,608960,61,217486,79,365376,80,130492,84,487168,85,173989,98,243584,99,86994,102,661157,111,487168,112,173989,113,82645,115,82645,118,304480,119,108743,123,330579,127,330579,128,165289,129,487168,130,173989,147,182688,148,65246],
    [29,713073,30,738540,32,713073,33,738540,46,297114,47,267402,48,594228,49,534805,54,356537,55,127334,60,594228,61,212224,79,356537,80,127334,92,297114,93,106112,98,237691,99,84890,102,645161,111,475382,112,169779,113,80645,115,80645,118,297114,119,106112,123,80645,127,80645,129,475382,130,169779,147,178268,148,63667],
    [29,850202,30,880567,32,850202,33,880567,46,354251,47,318826,60,566802,61,202429,84,566802,85,202429,102,769231,111,566802,112,202429,113,96154,115,96154,118,354251,119,126518,123,384615,127,384615,128,192308,129,566802,130,202429,147,283401,148,101215],
    [29,826365,30,855878,32,826365,33,855878,46,344319,47,309887,48,688637,49,619774,60,550910,61,196754,92,344319,93,122971,102,747664,111,550910,112,196754,113,93458,115,93458,118,344319,119,122971,123,93458,127,93458,129,550910,130,196754,147,275455,148,98377],
    [10,1209877,11,795971,12,463288,13,1209877,14,795971,15,463288,46,727745,47,259909,123,617284,127,617284,165,1091618,166,389864,191,987654,193,370370],
    [46,1381579,47,493421,48,1611842,49,1044408,123,781250,127,781250,163,921053,164,328947,167,1611842,168,575658,193,468750],
    [10,1088889,11,716374,12,416959,13,1088889,14,716374,15,416959,46,654971,47,233918,54,666667,123,555556,127,555556,165,982456,166,350877,191,888889,193,666667],
    [46,1211247,47,432588,48,1413122,49,915645,54,821918,123,684932,127,684932,163,807498,164,288392,167,1413122,168,504686,193,821918],
    [10,1088889,11,716374,12,416959,13,1088889,14,716374,15,416959,25,444444,46,654971,47,233918,54,555556,123,555556,127,555556,165,982456,166,350877,191,888889,193,333333],
    [25,547945,46,1211247,47,432588,48,1413122,49,915645,54,684932,123,684932,127,684932,163,807498,164,288392,167,1413122,168,504686,193,410959],
    [25,470588,54,1040248,55,371517,74,433437,75,154799,84,1560372,85,557276,111,866873,112,309598,127,352941,177,1300310,178,464396,202,352941,203,1411765,214,352941],
    [25,476190,43,1315789,44,1422306,54,1052632,55,375940,74,438596,75,156642,111,877193,112,313283,177,1315789,178,469925,202,357143,203,1428571],
    [25,430108,54,1584607,55,565931,74,396152,75,141483,84,1426146,85,509338,111,792303,112,282965,127,322581,177,1188455,178,424448,202,322581,203,1290323,214,322581],
    [25,434783,43,1201373,44,1298627,54,1601831,55,572082,74,400458,75,143021,111,800915,112,286041,177,1201373,178,429062,202,326087,203,1304348],
    [25,454545,54,1004785,55,358852,74,418660,75,149522,84,1507177,85,538278,111,837321,112,299043,127,340909,177,1255981,178,448565,202,340909,203,1363636,214,681818],
    [25,1098901,54,971660,55,347021,74,404858,75,144592,84,1457490,85,520532,111,809717,112,289184,127,329670,177,1214575,178,433777,202,329670,203,1318681,214,329670],
    [25,1111111,43,1228070,44,1327485,54,982456,55,350877,74,409357,75,146199,111,818713,112,292398,177,1228070,178,438596,202,333333,203,1333333],
    [19,1241869,20,443525,21,1241869,22,443525,23,2069781,24,739208,187,2069781,188,739208,190,561798,214,449438],
    [19,2714681,20,969529,23,1939058,24,692521,41,1551247,42,554017,163,775623,164,277008,190,526316],
    [19,1073071,20,383240,21,1073071,22,383240,23,1788452,24,638733,54,582524,60,776699,187,1788452,188,638733,190,485437,214,388350],
    [19,2366007,20,845002,23,1690005,24,603573,41,1352004,42,482859,54,550459,60,733945,163,676002,164,241429,190,458716],
    [19,1073071,20,383240,21,1073071,22,383240,23,1788452,24,638733,60,582524,179,572305,180,204394,187,1788452,188,638733,190,485437,214,388350],
    [19,2366007,20,845002,23,1690005,24,603573,41,1352004,42,482859,60,550459,163,676002,164,241429,179,540802,180,193143,190,458716],
    [21,1713586,22,960832,56,1713586,57,611995,74,856793,75,305998,118,1285190,119,458996,179,976744,180,348837,181,69767,190,348837,214,348837],
    [41,1473684,42,526316,56,1964912,57,701754,74,982456,75,350877,118,1473684,119,526316,179,1120000,180,400000,181,80000,190,400000],
    [21,1459093,22,818134,56,1459093,57,521105,60,583637,61,208442,74,729547,75,260552,118,1605003,119,573215,179,831683,180,297030,181,59406,190,297030,214,297030],
    [41,1228070,42,438596,56,1637427,57,584795,60,654971,61,233918,74,818713,75,292398,118,1801170,119,643275,179,933333,180,333333,181,66667,190,333333],
    [21,1488570,22,834662,56,1488570,57,531632,74,744285,75,265816,118,1116427,119,398724,179,848485,180,303030,181,60606,190,303030,214,303030,215,505051,220,595428,221,212653],
    [41,1255981,42,448565,56,1674641,57,598086,74,837321,75,299043,118,1255981,119,448565,179,954545,180,340909,181,68182,190,340909,215,568182,220,669856,221,239234],
    [21,1473684,22,826316,56,1473684,57,526316,74,736842,75,263158,118,1105263,119,394737,179,1540000,180,844737,181,215263,190,300000,214,300000],
    [41,1241869,42,443525,56,1655825,57,591366,74,827912,75,295683,118,1241869,119,443525,179,1730337,180,949143,181,241869,190,337079],
    [54,827912,55,295683,74,1241869,75,1567120,77,1348315,111,898876,118,331165,119,118273,129,331165,130,118273,185,898876,203,1348315,402,674157],
    [41,599059,42,213950,54,599059,55,213950,74,898588,75,1133932,77,975610,111,650407,118,239623,119,85580,129,239623,130,85580,185,650407,203,487805,228,898588,229,320924,402,487805,434,1219512],
    [54,1490242,55,532229,74,1241869,75,1567120,77,449438,111,898876,118,331165,119,118273,129,331165,130,118273,185,898876,203,1348315,402,674157],
    [41,599059,42,213950,54,1078306,55,385109,74,898588,75,1133932,77,325203,111,650407,118,239623,119,85580,129,239623,130,85580,185,650407,203,487805,228,898588,229,320924,402,487805,434,1219512],
    [54,729547,55,260552,74,1094320,75,1380928,77,1980198,111,1188119,118,291819,119,104221,129,291819,130,104221,185,792079,203,1188119,402,594059],
    [41,545809,42,194932,54,545809,55,194932,74,818713,75,1033138,77,1481481,111,888889,118,218324,119,77973,129,218324,130,77973,185,592593,203,444444,228,818713,229,292398,402,444444,434,1111111],
    [54,703698,55,251321,74,1055547,75,1332000,77,1146022,111,764015,118,281479,119,100528,129,281479,130,100528,185,764015,190,88666,203,1146022,214,75446,265,104957,266,37484,267,7497,402,573011,412,331442,413,118372,415,276553,416,98769,420,220961,421,78915,424,31666,446,29606],
    [41,531211,42,189718,54,531211,55,189718,74,796816,75,1005506,77,865114,111,576743,118,212484,119,75887,129,212484,130,75887,185,576743,190,66933,203,432557,214,56953,228,796816,229,284577,265,79230,266,28296,267,5659,402,432557,412,250200,413,89357,415,208766,416,74559,420,166800,421,59571,424,23904,434,1081393,446,22349],
    [54,1266656,55,452377,74,1055547,75,1332000,77,382007,111,764015,118,281479,119,100528,129,281479,130,100528,185,764015,190,88666,203,1146022,214,75446,265,104957,266,37484,267,7497,402,573011,412,331442,413,118372,415,276553,416,98769,420,220961,421,78915,424,31666,446,29606],
    [41,531211,42,189718,54,956179,55,341492,74,796816,75,1005506,77,288371,111,576743,118,212484,119,75887,129,212484,130,75887,185,576743,190,66933,203,432557,214,56953,228,796816,229,284577,265,79230,266,28296,267,5659,402,432557,412,250200,413,89357,415,208766,416,74559,420,166800,421,59571,424,23904,434,1081393,446,22349],
    [54,622964,55,222487,74,934446,75,1179182,77,1690903,111,1014542,118,249186,119,88995,129,249186,130,88995,185,676361,190,78493,203,1014542,214,66791,265,92915,266,33184,267,6637,402,507271,412,293416,413,104791,415,244825,416,87437,420,195611,421,69861,424,28033,446,26209,42101,132736],
    [41,483873,42,172812,54,483873,55,172812,74,725810,75,915903,77,1313370,111,788022,118,193549,119,69125,129,193549,130,69125,185,525348,190,60968,203,394011,214,51878,228,725810,229,259218,265,72170,266,25775,267,5155,402,394011,412,227904,413,81394,415,190162,416,67915,420,151936,421,54263,424,21774,434,985028,446,20357,42101,103100],
    [74,1270417,75,1143376,203,2298851,228,677556,229,241984,397,1016334,398,362976,400,2068966,402,919540],
    [74,1270417,75,1143376,203,2298851,228,1355112,229,483969,400,2068966,402,1379310],
    [54,701754,55,250627,74,1052632,75,947368,203,1904762,228,561404,229,200501,397,842105,398,300752,400,2476190,402,761905],
    [54,701754,55,250627,74,1052632,75,947368,203,1904762,228,1122807,229,401003,400,2476190,402,1142857],
    [74,1214575,75,1093117,203,2197802,228,971660,229,347021,397,971660,398,347021,400,1978022,402,879121],
    [74,1163435,75,1047091,203,2105263,228,1861496,229,664820,400,1894737,402,1263158],
    [74,1214575,75,1093117,203,2197802,228,647773,229,231348,397,971660,398,347021,400,2417582,402,879121],
    [74,1214575,75,1093117,203,2197802,228,1295547,229,462695,400,2417582,402,1318681],
    [133,669694,193,1731286,209,493458,210,176235,299,4029512,469,618317,561,669694,587,272418,622,669694,701,669694],
    [43,524443,44,187301,133,699881,209,515702,210,184179,228,952738,229,340263,299,4211151,561,699881,587,284698,622,699881,701,699881],
    [133,594758,193,1537564,209,438243,210,156515,228,267402,229,95501,299,3578629,309,527377,310,188349,469,549130,561,594758,587,282258,622,594758,701,594758],
    [43,523201,44,186858,133,698225,209,514481,210,183743,228,313921,229,112115,299,4201183,309,619122,310,221115,561,698225,587,331361,622,698225,701,698225],
    [133,604508,193,1562770,209,445427,210,159081,228,717213,229,256148,299,3637295,469,558132,561,604508,587,245902,622,604508,701,604508],
    [43,533299,44,190464,133,711701,209,524411,210,187290,228,844391,229,301568,299,4282268,561,711701,587,289505,622,711701,701,711701],
    [133,532972,193,1377835,209,392716,210,140256,228,199686,229,71317,299,3206865,309,1178149,310,420767,469,492084,561,532972,587,388437,622,532972,701,532972],
    [43,460526,44,164474,133,614583,209,452851,210,161732,228,230263,229,82237,299,3697917,309,1358553,310,485197,561,614583,587,447917,622,614583,701,614583],
    [29,2111870,30,994825,32,2111870,33,1235411,296,177274,297,303898,396,168410,397,414694,398,138653,434,1233209,435,440432,539,481172,702,188285],
    [29,1965869,30,926049,32,1965869,33,1150003,43,430482,44,153744,228,358735,229,128120,296,165018,297,282888,353,292113,434,1147953,435,409983,538,447907,702,175268],
    [29,2103070,30,990680,32,2103070,33,1230263,296,176535,297,302632,396,167708,397,412966,398,138076,434,1228070,435,438596,539,479167,702,229167],
    [29,1958242,30,922456,32,1958242,33,1145541,43,428812,44,153147,228,357343,229,127623,296,164378,297,281791,353,290980,434,1143499,435,408392,538,446169,702,213385],
    [29,2027056,30,954872,32,2027056,33,1185796,296,170154,297,291693,396,161647,397,398040,398,133085,434,1183682,435,422744,539,461847,667,401606,702,180723],
    [29,1892172,30,891333,32,1892172,33,1106891,43,414344,44,147980,228,345287,229,123317,296,158832,297,272283,353,281162,434,1104918,435,394614,538,431115,667,374883,702,168697],
    [29,2079245,30,979457,32,2079245,33,1216326,296,174535,297,299203,396,165808,397,408288,398,136511,434,1214158,435,433628,539,473738,702,339856],
    [29,1937569,30,912718,32,1937569,33,1133448,43,424285,44,151530,228,353571,229,126275,296,162643,297,278816,353,287908,434,1131427,435,404081,538,441459,702,316699],
    [50,1191302,51,2042231,74,375039,75,642925,128,289421,218,448577,219,160206,328,3426831,329,1223868,443,147074,444,52527],
    [43,385017,44,137506,50,1075391,51,1843528,74,338549,75,580370,218,404931,219,144618,228,325273,229,116169,328,3093409,329,1104789,425,199147,426,71124,443,132764,444,47416],
    [50,1148268,51,1968459,74,571917,75,980429,128,288809,218,270441,219,96586,328,3223130,329,1151118,443,221673,444,79169],
    [43,244071,44,87168,50,1089904,51,1868406,74,542848,75,930596,218,256695,219,91677,228,206198,229,73642,328,3059304,329,1092609,425,126244,426,45087,443,210406,444,75145],
    [50,1149985,51,1971402,74,362032,75,620627,128,279383,218,688571,219,245918,328,3307981,329,1181422,443,141973,444,50705],
    [43,372922,44,133186,50,1041609,51,1785616,74,327914,75,562138,218,623680,219,222743,228,315055,229,112520,328,2996234,329,1070084,425,192891,426,68890,443,128594,444,45926],
    [50,1191302,51,2042231,74,375039,75,642925,128,289421,218,448577,219,160206,328,3255489,329,1162675,330,232535,443,147074,444,52527],
    [43,385017,44,137506,50,1075391,51,1843528,74,338549,75,580370,218,404931,219,144618,228,325273,229,116169,328,2938739,329,1049550,330,209910,425,199147,426,71124,443,132764,444,47416],
    [50,1148268,51,1968459,74,571917,75,980429,128,288809,218,270441,219,96586,328,3061974,329,1093562,330,218712,443,221673,444,79169],
    [43,244071,44,87168,50,1089904,51,1868406,74,542848,75,930596,218,256695,219,91677,228,206198,229,73642,328,2906339,329,1037978,330,207596,425,126244,426,45087,443,210406,444,75145],
    [50,1149985,51,1971402,74,362032,75,620627,128,279383,218,688571,219,245918,328,3142582,329,1122351,330,224470,443,141973,444,50705],
    [43,372922,44,133186,50,1041609,51,1785616,74,327914,75,562138,218,623680,219,222743,228,315055,229,112520,328,2846422,329,1016579,330,203316,425,192891,426,68890,443,128594,444,45926],
    [60,420481,61,720824,198,3817935,270,590675,271,1012586,451,470538,452,168049,590,1641876,591,586384,55001,570652],
    [43,442263,44,157951,60,331697,61,568624,198,3011790,228,371185,229,132566,270,465956,271,798782,451,371185,452,132566,550,450161,590,1295199,591,462571,708,503751,710,278671,71001,107181,71002,96463,71003,21436],
    [60,566802,61,971660,198,3178733,270,783520,271,1343177,451,391760,452,139914,590,1366992,591,488211,55001,769231],
    [43,381713,44,136326,60,463508,61,794586,198,2599445,228,320366,229,114416,270,640732,271,1098398,451,320366,452,114416,550,629047,590,1117873,591,399240,708,434783,710,240518,71001,92507,71002,83256,71003,18501],
    [60,299936,61,514176,198,3812754,270,529886,271,908377,451,469899,452,167821,590,2129544,591,760551,55001,407056],
    [43,441790,44,157782,60,236673,61,405725,198,3008565,228,370788,229,132424,270,418122,271,716781,451,370788,452,132424,550,321199,590,1680379,591,600135,708,503212,710,278373,71001,107066,71002,96360,71003,21413],
    [60,521893,61,894674,198,3373349,270,725343,271,1243445,451,415745,452,148480,590,1450686,591,518102,55001,708283],
    [43,400613,44,143076,60,422075,61,723556,198,2728155,228,336229,229,120082,270,586612,271,1005621,451,336229,452,120082,550,572816,590,1173224,591,419009,708,456311,710,252427,71001,97087,71002,87379,71003,19417],
    [60,390943,61,670188,147,32295,148,45529,149,14448,216,220968,217,378802,270,543920,271,932435,327,3564014,333,1529776,334,1146118,55001,530565],
    [43,513664,44,183451,60,407389,61,698381,147,33654,148,47444,149,15056,163,531377,164,189777,216,230263,217,394737,228,433957,229,154985,270,566802,271,971660,327,3713942,425,265688,426,94889,550,552885],
    [60,529896,61,908393,147,27211,148,38361,149,12173,216,186180,217,319165,270,737558,271,1264385,327,3002915,333,1288937,334,965680,55001,719145],
    [43,429948,44,153553,60,548554,61,940379,147,28169,148,39712,149,12602,163,444774,164,158848,216,192735,217,330403,228,363232,229,129726,270,763529,271,1308906,327,3108652,425,222387,426,79424,550,744467],
    [60,285805,61,489952,147,33939,148,47847,149,15183,216,232217,217,398086,270,571611,271,979904,327,3745455,333,1607656,334,1204466,55001,387879],
    [43,540973,44,193205,60,298468,61,511659,147,35443,148,49967,149,15856,163,559627,164,199867,216,242505,217,415723,228,457029,229,163225,270,596935,271,1023318,327,3911392,425,279813,426,99933,550,405063],
    [60,490725,61,841242,147,28689,148,40444,149,12834,216,196290,217,336497,270,679465,271,1164797,327,3165984,333,1358930,334,1018119,55001,665984],
    [43,454164,44,162201,60,508977,61,872532,147,29756,148,41949,149,13312,163,469825,164,167795,216,203591,217,349013,228,383690,229,137032,270,704737,271,1208121,327,3283741,425,234912,426,83897,550,690755],
    [42,1061947,55,1415929,75,1769912,95,2654867,195,1769912,215,1061947,246,185841,247,66372,248,13274],
    [55,1754386,75,1754386,95,1403509,195,1403509,215,3508772,246,122807,247,43860,248,8772],
    [55,1449275,75,1449275,95,1159420,195,1159420,200,1739130,215,2898551,246,101449,247,36232,248,7246],
    [75,1612903,95,1290323,195,1290323,215,5645161,246,112903,247,40323,248,8065],
    [75,1351351,95,1081081,195,1081081,200,1621622,215,4729730,246,94595,247,33784,248,6757],
    [22,2252252,105,2252252,115,1121121,207,1121121,247,413045,248,147516,505,450450,538,1121121,539,1121121],
    [74,2222739,75,2793835,305,146554,306,52341,324,397790,532,146554,533,251236,631,397790,632,3591160],
    [74,1782550,75,2654462,246,140468,247,198029,248,62841,324,401338,425,246435,426,88013,532,147861,533,253477,631,401338,632,3623188],
    [74,2293705,75,2883034,305,151233,306,54012,324,250855,532,151233,533,259257,631,250855,632,3705815],
    [74,1839985,75,2739992,246,144994,247,204409,248,64866,324,253165,425,254376,426,90849,532,152626,533,261644,631,253165,632,3739931],
    [74,2119683,75,2664300,305,139759,306,49914,324,611170,532,139759,533,239587,631,611170,632,3424658],
    [74,1699200,75,2530343,246,133900,247,188769,248,59903,324,616366,425,234912,426,83897,532,140947,533,241624,631,616366,632,3453773],
    [74,2314820,75,2909575,305,152626,306,54509,324,207135,532,152626,533,261644,631,207135,632,3739931],
    [74,1857082,75,2765450,246,146341,247,206308,248,65469,324,209059,425,256739,426,91693,532,154044,533,264075,631,209059,632,3774681],
    [252,526316,261,2631579,263,3684211,265,3157895],
    [261,5625000,263,4375000],
    [72,1016334,73,362976,129,762250,130,272232,252,362069,253,129310,254,25862,263,2540835,264,907441,278,1016334,279,362976,318,762250,319,272232,352,517241,357,689655],
    [43,1905626,44,680581,72,1016334,73,362976,129,762250,130,272232,263,2540835,264,907441,318,762250,319,272232,352,517241],
    [72,1300310,73,464396,129,650155,130,232198,252,308824,253,110294,254,22059,263,2167183,264,773994,278,866873,279,309598,283,650155,284,232198,318,650155,319,232198,352,441176,357,588235],
    [43,1625387,44,580495,72,1300310,73,464396,129,650155,130,232198,263,2167183,264,773994,283,650155,284,232198,318,650155,319,232198,352,441176],
    [72,935673,73,334169,129,701754,130,250627,252,333333,253,119048,254,23810,263,2339181,264,835422,278,935673,279,334169,283,584795,284,208855,318,701754,319,250627,352,476190,357,634921],
    [43,1754386,44,626566,72,935673,73,334169,129,701754,130,250627,263,2339181,264,835422,283,584795,284,208855,318,701754,319,250627,352,476190],
    [72,950764,73,339559,129,713073,130,254669,252,338710,253,120968,254,24194,263,2376910,264,848896,278,950764,279,339559,318,713073,319,254669,352,483871,357,1290323],
    [72,1006099,73,359321,129,754575,130,269491,252,358423,253,128008,254,25602,263,2515249,264,898303,278,1006099,279,359321,318,754575,319,269491,349,100700,352,512033,357,682710],
    [43,1886437,44,673727,72,1006099,73,359321,129,754575,130,269491,263,2515249,264,898303,318,754575,319,269491,349,100700,352,512033],
    [72,1289125,73,460402,129,644562,130,230201,252,306167,253,109345,254,21869,263,2148541,264,767336,278,859416,279,306934,283,644562,284,230201,318,644562,319,230201,349,86018,352,437382,357,583175],
    [43,1611406,44,575502,72,1289125,73,460402,129,644562,130,230201,263,2148541,264,767336,283,644562,284,230201,318,644562,319,230201,349,86018,352,437382],
    [72,926991,73,331068,129,695243,130,248301,252,330241,253,117943,254,23589,263,2317478,264,827671,278,926991,279,331068,283,579369,284,206918,318,695243,319,248301,349,92782,352,471772,357,629030],
    [43,1738108,44,620753,72,926991,73,331068,129,695243,130,248301,263,2317478,264,827671,283,579369,284,206918,318,695243,319,248301,349,92782,352,471772],
    [72,941802,73,336358,129,706351,130,252268,252,335517,253,119827,254,23965,263,2354504,264,840894,278,941802,279,336358,318,706351,319,252268,349,94264,352,479310,357,1278159],
    [129,402010,183,603015,261,1809045,263,2512563,265,1110817,266,396720,270,1005025,273,1005025,278,1005025,280,150754],
    [129,496894,183,745342,255,496894,261,3726708,263,3105590,270,1242236,280,186335],
    [129,346320,183,865801,261,1558442,263,2164502,265,956938,266,341763,270,1385281,273,865801,278,865801,280,129870,283,519481],
    [129,414508,183,1036269,255,414508,261,3108808,263,2590674,270,1658031,280,155440,283,621762],
    [129,379147,183,568720,261,1706161,263,2369668,265,1047643,266,374158,270,947867,273,1516588,278,947867,280,142180],
    [129,372093,183,837209,261,1674419,263,2325581,265,1028152,266,367197,270,930233,273,930233,278,930233,280,139535,283,465116],
    [129,451977,183,1016949,255,451977,261,3389831,263,2824859,270,1129944,280,169492,283,564972],
    [129,674157,183,898876,261,1123596,263,1685393,265,786517,266,280899,267,56180,276,898876,278,3595506],
    [129,1111111,183,1481481,261,4629630,263,2777778],
    [129,576923,183,1346154,258,480769,261,961538,263,1442308,265,673077,266,240385,267,48077,276,769231,278,3461538],
    [129,923077,183,2153846,258,769231,261,3846154,263,2307692],
    [129,618557,183,1237113,258,412371,261,1030928,263,1546392,265,721649,266,257732,267,51546,276,824742,278,3298969],
    [129,967742,183,1935484,258,645161,261,4032258,263,2419355],
    [129,496747,130,177410,183,662330,184,236546,261,827912,262,295683,263,1241869,264,443525,265,786517,266,280899,267,56180,276,662330,277,236546,278,2483737,279,1111768],
    [129,818713,130,292398,183,1091618,184,389864,261,3411306,262,1218324,263,2046784,264,730994],
    [129,425101,130,151822,183,991903,184,354251,258,336538,259,120192,260,24038,261,708502,262,253036,263,1062753,264,379555,265,673077,266,240385,267,48077,276,566802,277,202429,278,2125506,279,1336032],
    [129,680162,130,242915,183,1587045,184,566802,258,538462,259,192308,260,38462,261,2834008,262,1012146,263,1700405,264,607287],
    [129,455779,130,162778,183,911557,184,325556,258,288660,259,103093,260,20619,261,759631,262,271297,263,1139447,264,406945,265,721649,266,257732,267,51546,276,607705,277,217037,278,2278893,279,1020076],
    [129,713073,130,254669,183,1426146,184,509338,258,451613,259,161290,260,32258,261,2971138,262,1061121,263,1782683,264,636672],
    [41,3000000,63,1031579,64,368421,74,800000,296,1800000,299,400000,302,400000,303,400000,304,1800000],
    [41,4093567,42,1461988,302,2222222,303,2222222],
    [41,1928906,42,688895,74,617250,75,220446,118,231469,119,82667,257,52356,293,586387,294,209424,295,41885,296,925875,297,330670,302,837696,303,837696,304,732984,305,261780,306,52356,307,617250,308,220446,339,385781,340,137779],
    [66,268920,67,96043,95,636079,104,268920,105,96043,111,364964,115,177268,303,145985,337,364964,338,364964,527,6131387,597,1084463],
    [265,1384615,266,494505,267,318681,315,2417582,396,1214575,397,433777,399,809717,400,289184,417,1318681,427,1318681],
    [268,877193,269,670426,315,2619048,399,877193,400,313283,401,1315789,402,469925,417,1428571,427,1428571],
    [265,1155963,266,412844,267,266055,315,2018349,396,1014003,397,362144,399,676002,400,241429,403,540802,404,193143,417,2018349,427,1100917],
    [268,722394,269,552116,315,2156863,399,722394,400,257998,401,1083591,402,386997,403,577915,404,206398,417,2156863,427,1176471],
    [190,119570,214,74731,265,1282298,266,457964,267,278421,315,2055114,396,1032474,397,368741,399,688316,400,245827,412,450257,415,374591,417,1120972,420,299860,427,1120972,446,29893],
    [190,130028,214,81268,268,748519,269,572082,315,2234864,399,748519,400,267328,401,1122779,402,400992,412,489638,415,407355,417,1219017,420,326087,427,1219017,446,32507],
    [190,117799,214,73624,265,1263298,266,451178,267,274296,315,2024664,396,1017176,397,363277,399,678117,400,242185,412,443585,415,369041,417,1104362,420,295417,427,1104362,446,29450,42101,148169],
    [190,127936,214,79960,268,736474,269,562876,315,2198901,399,736474,400,263026,401,1104711,402,394540,412,481759,415,400800,417,1199400,420,320840,427,1199400,446,31984,42101,160920],
    [190,102359,214,63974,265,1097721,266,392043,267,238345,315,1759296,396,883857,397,315663,399,589238,400,210442,403,471390,404,168354,412,385446,415,320672,417,1759296,420,256697,427,959616,446,25590],
    [190,109928,214,68705,268,632808,269,483646,315,1889385,399,632808,400,226003,401,949213,402,339005,403,506247,404,180802,412,413947,415,344383,417,1889385,420,275678,427,1030574,446,27482],
    [25,1578947,35,1578947,54,2105263,417,2105263,427,2631579],
    [25,1327434,35,2212389,54,1769912,417,1769912,425,707965,427,2212389],
    [25,1342042,35,1342042,54,1789389,190,119889,214,75154,265,105216,266,37577,267,7515,415,276225,416,98652,417,1789389,420,220848,421,78874,427,2236736,446,30420,41202,331602,41302,118429],
    [25,1155891,35,1926485,54,1541188,190,103260,214,64730,265,90622,266,32365,267,6473,415,237911,416,84968,417,1541188,420,190215,421,67934,425,616475,427,1926485,446,26200,41202,285607,41302,102002],
    [25,1322168,35,1322168,54,1762891,190,118114,214,74041,265,103658,266,37021,267,7404,415,272135,416,97191,417,1762891,420,217578,421,77706,427,2203614,446,29969,41202,326692,41302,116676,42101,148083],
    [25,1141118,35,1901864,54,1521491,190,101940,214,63903,265,89464,266,31951,267,6390,415,234870,416,83882,417,1521491,420,187784,421,67066,425,608596,427,1901864,446,25865,41202,281956,41302,100699,42101,127805]]};
  const FARM_TIERS=FARM_ENV.tiers;

  function displayPhase(now, scene) {
    if (scene && scene.phase) return scene.phase;
    var hour = new Date(now).getHours();
    return hour < 8 || hour >= 20 ? 'night' : 'day';
  }

  var RARITY = ['cheri-berry', 'bluk-berry', 'nanab-berry'];
  function regionFor(ch) {
    return REGIONS.find(function (reg) { return ch >= reg[0]; })[1];
  }

  function chapterName(ch) {
    return REGION_NAMES[regionFor(ch)] + ' · ' + (FARM_CHAPTERS[ch]?.name || SPOT_BADGE[ch]);
  }

  function buffAt(save, family, now) {
    const buff=currentBuff(save,family);
    return buff && buff.until > now ? buff.key : '';
  }
  const farmDate = new Intl.DateTimeFormat('en-CA', {
    timeZone:'Europe/Paris', year:'numeric', month:'2-digit', day:'2-digit'
  });
  const honeyStart = Date.UTC(2026,10,2) / 86400000;
  function dayRoll(seed) {
    const a = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
    const b = Math.imul(a ^ (a >>> 15), 0x846ca68b);
    return ((b ^ (b >>> 16)) >>> 0) / 4294967296;
  }

  // 只计算轮换表里的位置编号。常规地点每轮洗牌，稀有地点按两组各自插入。
  function honeyIndex(day) {
    const offset = day - honeyStart;
    if (offset < 0) return (Math.imul(day,2654435761) >>> 0) % 14;
    if (!Number.isSafeInteger(offset) || offset > 36525) return -1;
    const next = [2,5], visits = [0,0];
    let batch = [], turn = 0, round = 0, last = -1;
    for (let i=0; i<=offset; i++) {
      const slot = next.indexOf(i);
      if (slot >= 0) {
        const n = visits[slot]++;
        last = slot === 0 ? 13 : (n % 2 ? 5 : 1);
        let gap = 7 + Math.floor(8 * dayRoll(1 + 7919*slot + 104729*n));
        if (next[1-slot] === i + gap) gap += gap === 14 ? -1 : 1;
        next[slot] = i + gap;
        continue;
      }
      if (turn === batch.length) {
        batch = [0,2,3,4,6,7,8,9,10,11,12];
        for (let j=batch.length-1; j>0; j--) {
          const pick = Math.floor((j+1)*dayRoll(31337*round + 7*j + 2));
          [batch[pick],batch[j]] = [batch[j],batch[pick]];
        }
        if (batch[0] === last) [batch[0],batch[1]] = [batch[1],batch[0]];
        turn = 0;
        round++;
      }
      last = batch[turn++];
    }
    return last;
  }

  let farmCalendar;
  function dailyRoute(ch,now) {
    if (ch !== 37 && ch !== 49 && ch !== 50 && ch !== 52) return false;
    if (!Number.isFinite(now)) return false;
    const minute = Math.floor(now / 60000);
    if (farmCalendar?.minute !== minute) {
      const fields = {};
      for (const p of farmDate.formatToParts(now)) fields[p.type] = p.value;
      const day = Date.UTC(+fields.year, +fields.month-1, +fields.day) / 86400000;
      if (farmCalendar?.day !== day) {
        farmCalendar = {day, honey:honeyIndex(day), fish:(Math.imul(day,0x9e3779b1) >>> 0) % 5};
      }
      farmCalendar.minute = minute;
    }
    if (ch === 37) return farmCalendar.fish === 0;
    return farmCalendar.honey === (ch === 49 ? 10 : ch === 50 ? 13 : 7);
  }

  // 按游戏的遇敌权重归一化。树果影响遇敌，不参与进化石掉落或颜色判定。
  function poolChance(pool, family, reg, dex, rarity, mystery, extra=0) {
    if (!pool) return 0;
    var sum = 0, hits = 0;
    for (var i = 0; i < pool.length; i += 2) {
      var id = pool[i], weight = pool[i + 1], tier = FARM_TIERS[id];
      if (rarity === 'cheri-berry' && tier !== 0) continue;
      if (tier > 0 && RARITY[tier] && RARITY[tier] === rarity) weight *= 2;
      if (mystery && !dex?.[id]?.regs?.[reg]) weight *= 3;
      sum += weight;
      // 已经进化到最终形态的目标不会触发群战。
      if (family.includes(id)) hits += weight * (HORDE_FINAL.has(id)?1:1+extra);
    }
    // 没有可筛出的普通宝可梦时，游戏退回原池。
    if (!sum && rarity === 'cheri-berry') return poolChance(pool, family, reg, dex, '', false, extra);
    return sum ? hits / sum : 0;
  }

  function routeLabel(ch,names) {
    const title=chapterName(ch);
    const rest=names.map(placeLabel).filter(n=>n!==FARM_CHAPTERS[ch].name);
    return title+(rest.length?' · '+rest.join(' / '):'');
  }
  const RADIO_POOLS={
    'Sous-sol':[19,2267206,20,809717,52,1700405,53,1068826,88,1360324,89,485830,100,1133603,101,404858,228,566802,229,202429],
    'Tour Radio':[19,2267206,20,809717,88,1360324,89,947368,109,1700405,110,1068826,198,923077,228,680162,229,242915]
  };
  function wildPlaces(tag,indoor){
    const places=FARM_ROUTES[tag]?.places;
    return indoor&&tag==='houndoominite'?[{ch:22,areas:Object.keys(RADIO_POOLS).map(n=>[n,3,-1,0])},...places]:places;
  }
  function routeLocations(tag,indoor=false) {
    return wildPlaces(tag,indoor)?.map(({ch,areas})=>routeLabel(ch,areas.map(a=>a[0]))).join(' / ');
  }
  // 天气按章节共用一小时的随机序列。优先采用当前画面，再看游走传说、限时团战和各路段气候。
  function farmWeather(save,ch,name,phase,now,scene,config) {
    const area=FARM_ENV.routes[ch+'|'+name]||SPOT_WEATHER[ch+'|'+name];
    if(!area||area.indoor)return '';
    const here=activeRoute(save.adv);
    if(here.name===name&&save.adv.chapter===ch&&scene&&[name,placeLabel(name)].includes(scene.place))return scene.weather||'';
    const slot=raidHour(now);
    for(const [id,r] of Object.entries(save.roam?.at||{})){
      if(r?.ch===ch&&r.until>now&&FARM_ENV.roam[id]&&!save.roam.caught?.includes(+id))return FARM_ENV.roam[id];
    }
    const active=key=>raidActive(key,slot,config?.event,config?.weatherRaids?save:null,config?.raidBreak);
    if(ch===0&&name==='Route 1'&&active('pidgeotite'))return 'gale';
    if(ch===38&&name==='Sommet du Mont Mémoria'&&active('glalitite'))return 'snow';
    return naturalWeather(ch,area,phase,slot);
  }
  function naturalWeather(ch,area,phase,slot){
    const key='ch'+ch;
    let streak=0;
    while(streak<64&&slotRoll(key+'|'+(slot-streak))<FARM_ENV.chance)streak++;
    if(!(streak%2))return '';
    const allowed=wx=>phase!=='night'||!FARM_ENV.types.includes(wx);
    const climate=ch===34?{rain:4,sun:7,storm:1.5,ash:4}:ch===39?{rain:6,sun:5,storm:1.5}:FARM_ENV.climates[ch];
    const picks=Object.entries(climate).filter(([wx])=>allowed(wx));
    let draw=slotRoll(slot+'|'+key)*picks.reduce((s,x)=>s+x[1],0);
    for(const [wx,weight] of picks){
      draw-=weight;if(draw>0)continue;
      const local=[wx,...(FARM_ENV.shift[wx]||[])].find(k=>allowed(k)&&area.weather.includes(k))||'';
      return local;
    }
    return '';
  }
  function routePool(ch,name,phase,wx,now) {
    if(ch===22)return RADIO_POOLS[name];
    const area=FARM_ENV.routes[ch+'|'+name];
    if(!area)return null;
    const key=dailyRoute(ch,now)?'1':'0';
    const versions=area.variants[key+wx]||area.variants[key];
    const index=phase==='night'?1:new Date(now).getHours()>=8&&new Date(now).getHours()<10?2:0;
    return FARM_ENV.pools[versions[index]];
  }
  const HORDE_FINAL=new Set([3,6,9,15,212,229,248,254,257,260,306,428]);
  // 章内每步预计判定次数。群战有五只，最多推进到下一次出石。
  // 只用于章节排序，各队的实际清场时间不同。
  function farmChoices(rule,save,phase,now,scene,config,need=Infinity){
    const route=FARM_ROUTES[rule.tag],choices=[];
    if(!route||!save.adv||!Number.isInteger(save.adv.unlocked))return choices;
    if((rule.when==='night'||rule.when==='day')&&phase!==rule.when)return choices;
    const rare=buffAt(save,'rare',now),dex=buffAt(save,'dex',now);
    const extra=config?.hordes?Math.max(0,Math.min(4,need-1))*(buffAt(save,'horde',now)==='pomeg-berry' ? .05 : .025):0;
    for(const {ch,areas} of wildPlaces(rule.tag,config?.hordes)){
      if(ch>save.adv.unlocked)continue;
      let count=0;
      const names=[];
      for(const [name,wild,day,night] of areas){
        if((phase==='night'?night:day)<0)continue;
        const wx=farmWeather(save,ch,name,phase,now,scene,config);
        if(rule.when==='rain'&&wx!=='rain')continue;
        const chance=poolChance(routePool(ch,name,phase,wx,now),route.family,regionFor(ch),save.dex,rare,dex,extra);
        if(chance>0){count+=wild*chance;names.push(name)}
      }
      if(count>0)choices.push({ch,names,where:routeLabel(ch,names),count,score:count/FARM_CHAPTERS[ch].steps[Number(phase==='night')]});
    }
    return choices.sort((a,b)=>b.score-a.score||a.ch-b.ch);
  }
  function farmPlan(row,save,phase,now,scene,config){
    const need=Math.min(row.remN,row.remS);
    if(!Number.isFinite(need))return null;
    const rule=WILDS.find(r=>r.tag===row.tag),route=FARM_ROUTES[row.tag];
    if(!rule||!route)return null;
    const choices=farmChoices(rule,save,phase,now,scene,config,need),best=choices[0];
    const here=activeRoute(save.adv),ch=save.adv.chapter;
    const current=choices.find(x=>x.ch===ch);
    let note='',next=null;
    if(!best){
      const available=wildPlaces(rule.tag,config?.hordes).filter(x=>x.ch<=save.adv.unlocked);
      if(!available.length)note='对应章节尚未解锁';
      else {
        const canAppear=available.some(x=>x.areas.some(area=>area[phase==='night'?3:2]>=0));
        note=rule.when==='day'&&phase==='night'?'只在白天计数':rule.when==='night'&&phase==='day'?'只在夜间计数':!canAppear?(phase==='night'?'夜间遇不到目标，白天再刷':'白天遇不到目标，夜间再刷'):
          rule.when==='rain'?'当前需等雨天':'当前增益下遇不到目标';
        if(rule.when==='rain'||!canAppear)for(let i=1;i<=24;i++){
          const at=(raidHour(now)+i)*RAID_SLOT_MS;
          const option=farmChoices(rule,save,displayPhase(at),at,null,config,need)[0];
          if(option){next={...option,at,tomorrow:new Date(at).getDate()!==new Date(now).getDate()};break}
        }
      }
    }else if(here.special)note='先回到主线冒险';
    else if(current){
      const live=current.names.includes(here.name);
      note=live?'当前路段可计数':'章节已选对，等走到'+current.names.map(placeLabel).join('或');
      if(current!==best)note+=' · 可换到推荐章节提速';
    }else if(Number.isInteger(ch))note=ch===best.ch?'等走到'+best.names.map(placeLabel).join('或'):'建议切换到'+FARM_CHAPTERS[best.ch].name;
    return {need,best,choices,next,note,steps:best?need/best.score:Infinity};
  }
  function farmPace(count) {
    return count<1?'平均 '+(1/count).toFixed(1)+' 轮计 1 次':'平均每轮计 '+Number(count.toFixed(2))+' 次';
  }
  function farmDetails(row){
    const plan=row.farm,route=FARM_ROUTES[row.tag];
    if(!plan||!route)return '<div class="mmaps">计入路段 · '+row.where+'</div>';
    const {best,next}=plan,focus=best||next;
    const title=best?'单刷推荐':next?'预计'+(next.tomorrow?'明天 ':' ')+RAID_TIME.format(next.at)+' 可刷':'';
    let html=focus?'<div class="farmbest"><b>'+title+'</b><br>'+focus.where+
      '<br><small>'+farmPace(focus.count)+'</small></div>':'';
    const other=wildPlaces(row.tag,row.hordes).flatMap(({ch,areas})=>{
      const names=areas.map(x=>x[0]).filter(x=>ch!==focus?.ch||!focus.names.includes(x));
      return names.length?[routeLabel(ch,names)]:[];
    });
    html+='<div class="mmaps">击败 '+route.names+' 才计数'+(other.length?'<br>'+(focus?'其他计入路段':'计入路段')+'<br>'+other.join('<br>'):'')+'</div>';
    return html;
  }
  function spotTime(at,now){
    const day=RAID_DATE.format(at);
    return (day===RAID_DATE.format(now)?'今天 ':day+' ')+RAID_TIME.format(at);
  }
  function planSpots(rows,save,phase,now,scene,c){
    const special=activeRoute(save.adv||{}).special;
    for(const [order,rule] of SPOTS.entries()){
      const row=rows.spot?.find(r=>r.key===rule.key);
      if(!row)continue;
      row.plan=null;
      if(!row.spotReady||row.pending!=null||row.ownN&&row.ownS)continue;
      row.status=row.crew;
      if(!c.prediction||!c.spot||!routesOk(c))continue;
      const ch=SPOT_CHAPTER[rule.key],name=rule.at.split(':')[1];
      if(!(ch<=save.adv?.unlocked)){row.status+=' · 章节未解锁';continue}
      const wait=battlesToSpot(save,rule,c.spotConfig.gap);
      const plan=row.plan={ch,name,at:rule.at,order,wait,eligible:false};
      function match(time,period,live){
        if(!rule.when)return true;
        if(rule.when==='night'||rule.when==='day')return period===rule.when;
        return farmWeather(save,ch,name,period,time,live,c.config)===rule.when;
      }
      if(ch===38&&!c.ch&&rule.when==='fog'){
        row.status+=' · 山顶天气待核对';
        continue;
      }
      const open=match(now,phase,scene);
      if(rule.when){
        for(let i=1;i<=RAID_LOOKAHEAD;i++){
          const at=(raidHour(now)+i)*RAID_SLOT_MS;
          if(match(at,displayPhase(at),null)!==open){
            if(open)plan.until=at;
            else plan.next=at;
            break;
          }
        }
        plan.timing=open?row.when+(plan.until?'至 '+RAID_TIME.format(plan.until):''):
          plan.next?'预计'+spotTime(plan.next,now)+' '+row.when:'未来 7 天未找到'+row.when;
        row.status+=' · '+(open?'当前':'')+plan.timing;
      }
      if(wait)row.status+=' · 再打 '+wait+' 场解除冷却';
      if(special)row.status+=' · 需回到主线';
      plan.eligible=open&&row.canBring&&!special;
    }
    // 同一地点先匹配队员和条件，再检查冷却。山顶有雾时恰雷姆排在诅咒娃娃之前。
    const first=rows.spot?.find(r=>r.key==='medichamite');
    const second=rows.spot?.find(r=>r.key==='banettite');
    if(second?.plan?.eligible&&first?.teamReady&&first.pending==null&&!(first.ownN&&first.ownS)&&
       (first.plan?.eligible||!c.ch)){
      second.plan.eligible=false;
      second.status+=c.ch?' · 雾天优先恰雷姆，刷此石请先换下恰雷姆':' · 山顶优先目标待核对';
    }
  }
  // 同一时刻比较各章每个步骤能完成的剩余进度。每个独立计数器只计最近一次掉落。
  function rankChapters(rows,save,phase,now,scene,c) {
    if(!save.adv||!Number.isInteger(save.adv.unlocked))return [];
    const chapters=new Map();
    function add(row,ch,channel,rate,need,names,wait=0){
      if(!(need>0&&Number.isFinite(need)&&rate>0&&Number.isFinite(rate)))return;
      if(!chapters.has(ch))chapters.set(ch,new Map());
      const channels=chapters.get(ch);
      const item={key:row.key,kind:row.kind,hordes:row.hordes,name:row.name.replace('进化石','').trim(),
        count:rate*FARM_CHAPTERS[ch].steps[Number(phase==='night')],
        crew:row.crew,timing:row.plan?.timing,needsTeam:row.kind==='spot'&&!row.teamReady,
        color:row.remN<=row.remS?'普通':'闪光',need,names,wait,rate,gain:rate/need};
      const group=channels.get(channel);
      if(!group)channels.set(channel,{main:item,items:[item]});
      else{
        group.items.push(item);
        if(item.gain>group.main.gain)group.main=item;
      }
    }
    // 不能只汇总单刷第一名。某颗石头的次优路线可能正好能顺带刷另一颗。
    if(c.wild)for(const row of rows.wild){
      for(const choice of row.farm?.choices||[]){
        add(row,choice.ch,'wild:'+row.tag,choice.score,row.farm.need,choice.names);
      }
    }
    // 先保留当前队伍可判定的点，再考虑换队方案；同一地点不能重复计分。
    // 送神山两个目标共用山顶，每次创建章节最多判定其中一个。
    if(c.spot&&!activeRoute(save.adv).special){
      const occupied=new Set();
      for(const row of rows.spot.filter(r=>r.plan?.eligible).sort((a,b)=>Number(b.teamReady)-Number(a.teamReady)||a.plan.order-b.plan.order)){
        const {ch,name,at,wait}=row.plan;
        if(occupied.has(at)){
          row.status+=' · 同一路段本轮只判一颗';
          continue;
        }
        occupied.add(at);
        const gap=c.spotConfig.gap;
        const battles=SPOT_BATTLES[ch],need=Math.min(row.remN,row.remS);
        const stepCount=FARM_CHAPTERS[ch].steps[Number(phase==='night')];
        const interval=Math.max(1,Math.ceil(gap/battles));
        const loops=Math.ceil(wait/battles)+1+(need-1)*interval;
        add(row,ch,'spot:'+at,need/(loops*stepCount),need,[name],wait);
      }
    }
    const ranking=[];
    for(const [ch,channels] of chapters){
      const groups=Array.from(channels.values()).sort((a,b)=>b.main.gain-a.main.gain);
      const items=groups.flatMap(g=>g.items.sort((a,b)=>a.need-b.need));
      const names=[...new Set(items.flatMap(item=>item.names))];
      const gain=groups.reduce((sum,g)=>sum+g.main.gain,0);
      ranking.push({ch,gain,items,where:routeLabel(ch,names),independent:groups.length,
        here:save.adv.chapter===ch&&!activeRoute(save.adv).special});
    }
    return ranking.sort((a,b)=>b.gain-a.gain||b.independent-a.independent||Number(b.here)-Number(a.here)||a.ch-b.ch);
  }
  function adviseFarm(rows,save,phase,now,scene,c) {
    rows.fastest=null;
    const enabled=c.prediction&&c.wild&&routesOk(c);
    for(const row of rows.wild){
      row.farm=enabled?farmPlan(row,save,phase,now,scene,c.config):null;
      if(!row.farm)continue;
      row.status=row.farm.note;
      if(row.farm.best&&(!rows.fastest||row.farm.steps<rows.fastest.farm.steps))rows.fastest=row;
    }
    planSpots(rows,save,phase,now,scene,c);
    rows.chapters=c.prediction&&routesOk(c)?rankChapters(rows,save,phase,now,scene,c):[];
  }
  function spotReminder(rows){
    const shown=rows.chapters?.[0]?.items||[];
    const pending=rows.spot.filter(r=>r.canBring&&r.plan&&
      !shown.some(t=>t.key===r.key)&&Number.isFinite(Math.min(r.remN,r.remS)));
    const next=pending.filter(r=>r.plan.next).sort((a,b)=>a.plan.next-b.plan.next)[0];
    const change=pending.filter(r=>r.plan.eligible&&(!r.teamReady||r.plan.until)&&
      rows.chapters.some(x=>x.items.some(t=>t.key===r.key)))
      .sort((a,b)=>(a.plan.until||Infinity)-(b.plan.until||Infinity)||byRemaining(a,b))[0];
    const links=[change,next].filter(Boolean);
    if(!links.length)return '';
    return '<section class="farmnow spotnote">'+links.map(r=>
      '<button type="button" data-act="farm-extra" data-kind="spot" data-key="'+r.key+'">'+
      '<b>'+(r.plan.timing||(r.preparing?'等换队生效':'换队可刷'))+' · '+r.name.replace('进化石','')+'</b>'+
      routeLabel(r.plan.ch,[r.plan.name])+' · '+r.crew+(r.plan.wait?' · 冷却 '+r.plan.wait+' 场':'')+' ›</button>'
    ).join('')+'</section>';
  }
  function farmCard(chapters){
    const best=chapters?.[0];
    if(!best)return '';
    const shared=best.independent<best.items.length;
    const onePlace=best.items.every(x=>x.names.join()===best.items[0].names.join());
    const summary=best.independent>1?'同刷 '+best.independent+' 种':shared?'共用计数':'单项优先';
    const list=best.items.map((item,i)=>{
      const extra=item.kind==='spot'?[item.crew,item.timing].filter(Boolean).join(' · ')+(item.wait?' · 再打 '+item.wait+' 场解除冷却':''):
        (best.items.length===1?farmPace(item.count):'');
      const location=onePlace?'':item.names.map(placeLabel).join(' / ');
      const sub=[location,extra].filter(Boolean).join(' · ');
      return '<button class="farmitem" type="button" data-act="'+(i?'farm-extra':'farm')+'" data-kind="'+item.kind+'" data-key="'+item.key+'">'+
        '<span>'+item.name+'</span><span>'+item.color+'还差 '+item.need+(item.kind==='spot'||item.hordes?' 次':' 场')+' ›</span>'+
        (sub?'<small>'+sub+'</small>':'')+'</button>';
    }).join('');
    const runners=chapters.slice(1,3);
    if(!chapters.slice(0,3).some(x=>x.independent>1)){
      const multi=chapters.find(x=>x.independent>1);
      if(multi)runners.push(multi);
    }
    const alternatives=runners.map((x,i)=>
      '<div><b>'+(i===2?'同刷备选':i+2)+' · '+chapterName(x.ch)+'</b><br>'+x.items.map(t=>t.name+(t.crew?'（'+t.crew+'）':'')).join('、')+'</div>').join('');
    const expanded=VIEW.farmOpen;
    return '<section class="farmnow"><div class="farmlead"><span>综合推荐 · '+summary+(best.items.some(t=>t.needsTeam)?' · 需调整队伍':'')+(best.here?' · 当前章节':'')+'</span>'+
      '<b>'+(onePlace?best.where:chapterName(best.ch))+'</b></div>'+list+
      '<button type="button" class="farmtoggle" data-act="farm-more" aria-expanded="'+expanded+'">'+
      (expanded?'收起 ▴':alternatives?'备选章节与推荐依据 ▾':'推荐依据 ▾')+'</button>'+
      (expanded?'<div class="farmcompare">'+alternatives+
        '<p>按章节长度、遇敌效率和剩余次数，合计各目标的进度。共用计数只算最近一颗。隐藏点按带齐队员后计算，未到时段不计。团战需手动挑战，单独列出。</p></div>':'')+'</section>';
  }

  // 仅持久化本面板的显示偏好。首次升级从旧配置中提取布局。
  const CFG = {hud:false,folded:false,x:12,y:64,w:372,h:0,
    fold:{ch:false,wild:true,spot:true,other:true,done:true}};
  function loadCfg() {
    if (typeof GM_getValue !== 'function') return;
    const obj = JSON.parse(GM_getValue(CFG_KEY) || GM_getValue('pcgMegaCfgV1') || '{}');
    for (const k of ['x','y','w','h']) if (Number.isFinite(obj?.[k])) CFG[k]=obj[k];
    for (const k of Object.keys(CFG.fold)) {
      if (typeof obj?.fold?.[k] === 'boolean') CFG.fold[k]=obj.fold[k];
    }
  }
  function saveCfg() {
    if (typeof GM_setValue !== 'function') return;
    const {x,y,w,h,fold}=CFG;
    try { GM_setValue(CFG_KEY,JSON.stringify({x,y,w,h,fold})); }
    catch { /* 此次浏览仍可继续使用。 */ }
  }
  const VIEW = {page:'home',item:'',allRaids:false,farmOpen:false,html:''};
  let host, sr, bodyEl;
  function mobilePanel() {
    return window.innerWidth <= 620 || window.innerHeight <= 480;
  }
  const clampPanel = (x,min,max) => Math.max(min, Math.min(max,x));
  function applyBox() {
    if (!host?.isConnected) return;
    const small = mobilePanel(), edge = small ? 6 : 10;
    const right = window.innerWidth - edge;
    const bottom = window.innerHeight - edge;
    const width = Math.min(right-edge,small ? 530 : clampPanel(CFG.w|0,350,720));
    const x = small ? (window.innerWidth-width)/2 : clampPanel(CFG.x|0,edge,right-width);
    const y = small ? edge : clampPanel(CFG.y|0,edge,bottom-245);
    const yCss = small ? 'max(6px, env(safe-area-inset-top,0px))' : y+'px';
    Object.assign(host.style,{
      top:yCss, left:Math.round(x)+'px', width:width+'px', display:CFG.hud ? 'block' : 'none',
      position:'fixed', zIndex:'2147483000'
    });
    host.style.setProperty('--available', small ?
      'calc(100dvh - '+yCss+' - max(6px, env(safe-area-inset-bottom,0px)))' : (bottom-y)+'px');
    const shell = sr.querySelector('.pnl');
    shell.classList.toggle('mobile',small);
    shell.style.height = CFG.folded ? 'auto' : small ? 'var(--available)' :
      CFG.h ? Math.max(245,CFG.h|0)+'px' : 'auto';
    for (const element of shell.querySelectorAll('.rz,.nav')) element.hidden = !!CFG.folded;
    bodyEl.hidden = CFG.folded || VIEW.page !== 'home';
    for (const tab of shell.querySelectorAll('.nav button')) tab.setAttribute('aria-pressed', String(tab.dataset.act===VIEW.page));
    const ep = shell.querySelector('.ep');
    if (ep) ep.hidden = CFG.folded || VIEW.page !== 'elite';
    const minimize = shell.querySelector('[data-act=min]');
    minimize.textContent = CFG.folded ? '展开' : '收起';
    minimize.setAttribute('aria-expanded',String(!CFG.folded));
  }

  // 统一处理窗口移动与尺寸调整，捕获期间只响应发起操作的指针。
  function movePanel(event) {
    if (event.button || event.isPrimary === false || mobilePanel() || event.target.closest('button')) return;
    const handle = event.target.closest('.rz,.hd');
    if (!handle) return;
    const resize = handle.matches('.rz');
    const initial = host.getBoundingClientRect();
    const pointer = event.pointerId;
    const controller = new AbortController();
    const options = {signal:controller.signal};
    handle.addEventListener('pointermove',move => {
      if (move.pointerId !== pointer) return;
      const dx = move.clientX-event.clientX;
      const dy = move.clientY-event.clientY;
      if (resize) {
        CFG.w = clampPanel(Math.round(initial.width+dx),350,720);
        CFG.h = clampPanel(Math.round(initial.height+dy),245,window.innerHeight-initial.top-10);
      } else {
        CFG.x = clampPanel(Math.round(initial.left+dx),10,window.innerWidth-initial.width-10);
        CFG.y = clampPanel(Math.round(initial.top+dy),10,window.innerHeight-255);
      }
      applyBox();
    },options);
    function commit(end) {
      if (end.pointerId !== pointer) return;
      controller.abort();
      saveCfg();
    }
    for (const type of ['pointerup','pointercancel','lostpointercapture']) handle.addEventListener(type,commit,options);
    try { handle.setPointerCapture(pointer); } catch { controller.abort(); return; }
    event.preventDefault();
  }

  const panelStyles = `
        :host{color-scheme:dark}
        *{box-sizing:border-box}
        .pnl{--accent:#98f0d0;--muted:#c9c4de;--border:#484162;--tint:#332c50;--small:.91em;
          width:100%;max-height:var(--available);display:flex;flex-direction:column;
          color:#fcfbff;background:#171524;border:1px solid #625681;border-radius:20px;
          overflow:hidden;box-shadow:0 14px 44px #07041280;font:16px/1.5 system-ui,"Microsoft YaHei",sans-serif;
          -webkit-text-size-adjust:100%;overflow-wrap:anywhere;isolation:isolate}
        [hidden],.rows.hide,.mmeta:empty{display:none!important}
        button{color:inherit;background:none;font:inherit;font-weight:600;border:0;border-radius:11px;
          min-height:46px;min-width:44px;padding:7px 10px;cursor:pointer;touch-action:manipulation;text-align:center}
        button:focus-visible{outline:3px solid #f5d283;outline-offset:-3px}
        button:active{background:#433965}button:disabled{opacity:.45;cursor:default}
        .hd{display:flex;align-items:center;flex:none;gap:4px;padding:5px 10px;background:#242039}
        .hd{cursor:move;user-select:none;touch-action:none}
        .hd b{margin-right:auto;font-size:1.12em;color:#fff}
        .hd button{font-size:var(--small);padding:5px 9px;color:#eeeaff;background:#383052}
        .nav{display:flex;flex:none;gap:4px;padding:4px 10px 8px;background:#242039;border-bottom:1px solid var(--border)}
        .nav button{flex:1;padding:6px 3px;color:var(--muted)}
        .nav button[aria-pressed=true]{background:#d5c7ff;color:#231941}
        .body{overflow:auto;overscroll-behavior:contain;padding:12px;flex:1;min-height:0;scrollbar-width:thin;
          scrollbar-color:#776b9b transparent;-webkit-overflow-scrolling:touch}
        .sec{background:#232036;border:1px solid var(--border);border-radius:15px;margin-bottom:12px}
        .mmeta,.mmaps,.foot{color:var(--muted);font-size:var(--small)}
        .foot{padding:0 4px 9px;text-align:center}
        .hd em{font-size:12px;font-weight:600;font-style:normal;color:var(--accent);margin-left:6px}
        .rowdetail>div+div{margin-top:6px}
        .warn{border-radius:10px;background:#4b2730;color:#ffdebb;border:1px solid #ad6754;margin:0 0 10px;padding:9px}
        [data-act=all-raids]{color:#ddd0ff;background:#2d2844;width:100%;border-radius:0}
        .farmnow,.farmbest{display:block;text-align:left;line-height:1.55;background:#193637;color:#c3f5e4;border:1px solid #36786e;border-radius:12px;padding:9px 11px}
        .farmnow{width:100%;margin:0 0 12px;padding:0;overflow:hidden;overflow-wrap:anywhere}
        .spotnote{background:#292845;color:#dad5ff;border-color:#514c79}
        .spotnote button{border-color:#514c79}.spotnote button:first-child{border:0}
        .spotnote b{color:#ffdb94}
        .farmlead{padding:9px 11px}.farmlead span,.farmitem small,.farmbest small,.farmcompare{font-size:var(--small);color:#a3e8d9}
        .farmnow b{display:block;color:#fff}.farmbest b{color:#9df2d8}
        .farmnow button{width:100%;background:transparent;color:inherit;border-radius:0;border-top:1px solid #31605a;padding:8px 11px;min-height:42px;text-align:left;font-size:var(--small)}
        .farmnow button:hover,.farmnow button:focus-visible{background:#23514d}
        .farmitem{display:grid;grid-template-columns:1fr auto;gap:1px 6px;align-items:center}
        .farmitem span+span{color:#ffdc98}.farmitem small{grid-column:1/-1;font-weight:400;font-size:1em}
        .farmcompare{padding:0 11px 9px}.farmcompare div+div{margin-top:6px}.farmcompare p{margin:6px 0 0}.farmcompare b{display:inline}
        .sec{overflow:hidden}
        .foldh,.stone{display:flex;gap:8px;align-items:center;justify-content:space-between}
        .foldh,.stone{width:100%;min-height:54px;text-align:left;padding:11px 13px;border-radius:0}
        .foldh{background:#2d2844}.foldh b{flex:1}
        .fst,.farr{color:#d4c8fa;font-size:var(--small)}
        .live{border-color:#c59853;background:#372b2b}
        .live .foldh{background:#50372b;color:#ffdc94}.live .fst,.live .farr{color:#ffdc94}
        .mrow{border-top:1px solid var(--border)}.live .mrow{border-color:#805e3b}
        .stone{justify-content:space-between}
        .stone>span:first-child{min-width:0;flex:1}.stone .farr{font-size:1.18em}
        .stone small{display:block;font-weight:500;font-size:var(--small);color:var(--muted);margin-top:3px}
        .stone small strong{color:var(--accent);font-weight:650}
        .live .stone small strong,.soon{color:#ffdb92}
        .rowdetail{padding:0 13px 14px}
        .mvals span{display:block}
        .rz{position:absolute;right:3px;bottom:3px;width:20px;height:20px;cursor:nwse-resize;touch-action:none;
          background:linear-gradient(135deg,transparent 49%,#9180ad 50% 57%,transparent 58% 68%,#9180ad 69% 75%,transparent 76%)}
        .mobile .hd{cursor:default;touch-action:auto}.mobile .rz{display:none}
        @media(max-width:350px){.hd{padding-inline:5px}.hd button{padding:4px 6px}.hd b{font-size:1em}.body{padding:8px}}
        @media(prefers-reduced-motion:no-preference) {button{transition:background .12s,color .12s}}
      `;

  function mountPanel() {
    if (host?.isConnected) return;
    host = Object.assign(document.createElement('div'), {id:'pcg-mega-host'});
    sr = host.attachShadow({mode:"open"});
    const skin = document.createElement('style');
    skin.textContent = panelStyles + eliteCSS;
    const shell = document.createElement('section');
    shell.classList.add('pnl');
    shell.style.position = 'relative';
    shell.setAttribute('aria-label','进化石');
    shell.innerHTML = `
      <header data-act="drag" class="hd">
        <b>进化石<em>只读</em></b>
        <button type="button" data-act="refresh">刷新</button>
        <button data-act="min" type="button">收起</button>
        <button data-act="close" type="button" title="隐藏面板">隐藏</button>
      </header>
      <nav class="nav" aria-label="进化石菜单">
        <button type="button" data-act="home">进度</button>
        <button type="button" data-act="elite">精英挑战</button>
      </nav>
      <div class="body"></div>
      <section class="ep" hidden aria-label="精英挑战"></section>
      <div data-act="rz" class="rz" aria-hidden="true"></div>`;
    shell.addEventListener('click',handlePanelClick);
    shell.addEventListener('pointerdown',movePanel);
    bodyEl = shell.querySelector('.body');
    sr.append(skin,shell);
    document.documentElement.append(host);
    applyBox();
  }

  function handlePanelClick(event) {
    const t = event.target.closest('button');
    if (!t) return;
    const {fold,act} = t.dataset;
    if (fold && Object.hasOwn(CFG.fold,fold)) {
      const keyboard = sr.activeElement === t;
      CFG.fold[fold] = !CFG.fold[fold];
      saveCfg();
      render();
      if (keyboard) sr.querySelector('[data-fold="'+fold+'"]')?.focus({preventScroll:true});
      return;
    }
    if (!act) return;
    if(act==='farm-more'){VIEW.farmOpen=!VIEW.farmOpen;render();return}
    if(act==='farm'||act==='farm-extra'){
      CFG.fold[t.dataset.kind==='spot'?'spot':'wild']=false;VIEW.item=t.dataset.key;saveCfg();render();
      const link=bodyEl.querySelector('[data-stone="'+VIEW.item+'"]');
      link?.focus({preventScroll:true});link?.scrollIntoView({block:'start'});return;
    }
    if (act === 'all-raids') {
      VIEW.allRaids = !VIEW.allRaids;
      render();
      if (!VIEW.allRaids) sr.querySelector('[data-fold=ch]')?.scrollIntoView?.({block:'nearest'});
      return;
    }
    if (act === 'detail') {
      VIEW.item = VIEW.item === t.dataset.stone ? '' : t.dataset.stone;
      const top = t.getBoundingClientRect().top;
      render();
      const item = sr.querySelector('[data-stone="'+t.dataset.stone+'"]');
      if (item) {
        bodyEl.scrollTop += item.getBoundingClientRect().top - top;
        item.focus({preventScroll:true});
      }
      return;
    }
    else if (act==='home'||act==='elite') { VIEW.page=act;render(); }
    else if (act === 'refresh') { clientFor(bundlePath(),true);render(true); }
    else if (act === 'close' || act === 'min') {
      if (act === 'min') CFG.folded = !CFG.folded;
      else CFG.hud = false;
      saveCfg();
      render();
      fab();
    }
  }

  function describeItem(r) {
    const condition = r.when ? '需'+r.when : '';
    const times = r.cnt ?? '—';
    let details;
    switch (r.kind) {
      case 'other': return r.src;
      case 'ch': details = [r.where,condition,(r.lossCounts?'累计挑战 ':'累计胜场 ')+times]; break;
      case 'wild': details = [r.fam,condition,(r.hordes?'有效判定 ':'有效战斗 ')+times]; break;
      default: details = [chapterName(SPOT_CHAPTER[r.key]),r.where.split(' · ').pop(),
        '队伍需 '+r.team,condition,'有效判定 '+times];
    }
    return details.filter(Boolean).join(' · ');
  }

  function rowHtml(r) {
    const {kind,ownN,ownS} = r;
    const acquired = [ownN && '普通',ownS && '闪光'].filter(Boolean);
    const own = acquired.length ? '<span class="own'+(acquired.length===2 ? '' : ' p')+'">'+
      acquired.join('+')+'已拥有</span>' : '';
    const meta = describeItem(r);
    const priority = (shiny,remaining) => r.pending === shiny || remaining <= 5 ? 'soon' : '';
    const soonN = priority(false,r.remN), soonS = priority(true,r.remS);
    var maps = kind === 'wild' ? farmDetails(r) : '';
    if (r.hint) maps += '<div class="mmaps">' + r.hint + '</div>';
    var status = r.status ? '<div class="mmeta">' + r.status + '</div>' : '';
    var notice = r.notice ? '<div class="mvals"><span class="soon">' + r.notice + '</span></div>' : '';
    if (kind === 'spot' && r.plan) {
      maps += '<div class="mmeta">'+(r.teamReady?'':r.canBring?'换队后，抵达宝可梦中心才生效。':'')+
        '每轮生成章节时判定一次，途中换队或天气变化要等下一轮。</div>';
    }
    var opened = VIEW.item === r.key;
    var soon = Math.min(r.remN,r.remS), short = '', timing = '';
    if (!(r.ownN && r.ownS)) {
      if (r.notice) short = '请核对掉落';
      else if (r.pending != null) short = '可以拾取';
      else if (kind === 'other' && !r.geode) short = r.src;
      else if (Number.isFinite(soon)) short = (r.remN <= r.remS ? '普通' : '闪光') +
        (r.lossCounts?'全胜还差 ':'还差 ') + soon + (r.geode ? ' 个至尊晶洞' : kind === 'spot' || r.hordes ? ' 次' : ' 场');
      else short = '查看条件';
      if (kind === 'ch' && r.raidAt != null) {
        timing = r.raidOpen ? RAID_TIME.format(r.raidEnd ?? r.raidAt + RAID_SLOT_MS) + ' 结束' :
          RAID_DATE.format(r.raidAt) + ' ' + RAID_TIME.format(r.raidAt);
      } else if(kind==='spot'&&r.plan)timing=[r.crew,r.plan.timing].filter(Boolean).join(' · ');
      else if (kind !== 'other' && r.when) timing = r.when;
    }
    var glance = short ? '<small><strong>' + short + '</strong>' + (timing ? ' · ' + timing : '') + '</small>' : '';
    return '<div class="mrow"' + (r.raidAt == null ? '' : ' data-raid-at="' + r.raidAt + '"') +
      '><button type="button" class="stone" data-act="detail" data-stone="' + r.key +
      '" aria-expanded="' + opened + '"><span>' + r.name + glance +
      '</span><span class="farr" aria-hidden="true">' + (opened ? '−' : '+') + '</span></button>' +
      '<div class="rowdetail"' + (opened ? '' : ' hidden') + '>' +
      (own ? '<div class="mmeta">' + own + '</div>' : '') +
      (kind === 'other' && short === r.src ? '' : '<div class="mmeta">' + meta + '</div>') +
      '<div class="mvals">' + (kind === 'other' && !r.geode ? '<span>'+r.line+'</span>' :
        ['普通','闪光'].map((color,index) => '<span class="'+(index ? soonS : soonN)+'">'+color+' '+
          (index ? r.s : r.n)+'</span>').join('')) + '</div>' +
      maps + status + notice + '</div></div>';
  }

  function byRemaining(a, b) {
    var pendingOrder = Number(b.pending != null) - Number(a.pending != null);
    if (pendingOrder) return pendingOrder;
    var sa = Math.min(a.remN, a.remS);
    var sb = Math.min(b.remN, b.remS);
    return sa === sb ? a.name.localeCompare(b.name, 'zh') : sa - sb;
  }

  function byRaidTime(a, b) {
    var startA = a.raidAt ?? Infinity;
    var startB = b.raidAt ?? Infinity;
    return startA === startB ? byRemaining(a, b) : startA - startB;
  }

  function sectionHtml(kind, title, list) {
    const size = list.length;
    if (!size) return '';
    const live = kind === 'active';
    const open = live || !CFG.fold[kind];
    const info = '<b>'+title+'</b><span class="fst">'+size+(live || kind === 'ch' ? ' 场' : ' 颗')+'</span>';
    const toggle = live ? '<div class="foldh"><span class="farr" aria-hidden="true">●</span>'+info+'</div>' :
      `<button data-fold="${kind}" class="foldh" type="button" aria-expanded="${open}">${info}<span class="farr" aria-hidden="true">${open?'▾':'▸'}</span></button>`;
    const rows = list.map(rowHtml);
    let body = rows.join('');
    if (kind === 'ch' && size > 2) {
      const expanded = VIEW.allRaids;
      const more = expanded ? '只看最近两场' : '再看 '+(size-2)+' 场团战';
      body = rows.slice(0,2).join('')+'<div'+(expanded ? '' : ' hidden')+'>'+rows.slice(2).join('')+'</div>'+
        `<button type="button" data-act="all-raids" aria-expanded="${expanded}">${more}</button>`;
    }
    return `<section data-section="${kind}" class="sec${live?' live':''}">${toggle}<div class="rows${open?'':' hide'}">${body}</div></section>`;
  }

  function panelSections(rows) {
    function missing(row) { return !(row.ownN && row.ownS); }
    var chapter = rows.ch.filter(missing);
    var completed = [].concat(rows.ch, rows.wild, rows.spot, rows.other).filter(function (row) { return !missing(row); });
    completed.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh'); });
    return sectionHtml('active', '团战进行中', chapter.filter(function (row) { return row.raidOpen; }).sort(byRaidTime)) +
      farmCard(rows.chapters) + spotReminder(rows) +
      sectionHtml('ch', '接下来的团战', chapter.filter(function (row) { return !row.raidOpen; }).sort(byRaidTime)) +
      sectionHtml('wild', '野外掉落', rows.wild.filter(missing).sort(byRemaining)) +
      sectionHtml('spot', '隐藏点', rows.spot.filter(missing).sort(byRemaining)) +
      sectionHtml('other', '其他来源', rows.other.filter(missing).sort(byRemaining)) +
      sectionHtml('done', '已集齐', completed);
  }

  function drawPanel(content,head) {
    const html = content + '<div class="foot">' + head + ' · 只读 v' + VERSION + '</div>';
    if (VIEW.html !== html || !bodyEl.firstChild) {
      var pos = bodyEl.scrollTop;
      var focused = sr.activeElement;
      var focusKey = focused?.dataset.stone ? '[data-stone="' + focused.dataset.stone + '"]' :
        focused?.dataset.fold ? '[data-fold="' + focused.dataset.fold + '"]' :
        focused?.dataset.act && bodyEl.contains(focused) ? '[data-act="' + focused.dataset.act + '"]' : '';
      bodyEl.innerHTML = html;
      VIEW.html = html;
      bodyEl.scrollTop = pos;
      if (focusKey) bodyEl.querySelector(focusKey)?.focus({preventScroll:true});
    }
  }
  function cachedRows(snapshot,bundle,scene,hour,force) {
    var sceneKey = JSON.stringify(scene);
    if (!CACHE.rows || force || CACHE.raw !== snapshot.raw || CACHE.bundle !== bundle ||
        CACHE.scene !== sceneKey || CACHE.hour !== hour) {
      var save = snapshot.save, profile = seedOf(save);
      var next = buildRows(save, bundle, scene, hour);
      if (profile && CACHE.profile === profile && CACHE.bundle === bundle && CACHE.rows) {
        updateNotices(CACHE.rows, next);
      } else CACHE.notices.clear();
      Object.assign(CACHE,{raw:snapshot.raw,bundle:bundle,scene:sceneKey,hour:hour,profile:profile,rows:next});
    }
    return CACHE.rows;
  }

  function render(force = false, snapshot, bundle, scene, hour) {
    mountPanel();
    applyBox();
    if (CFG.folded || !CFG.hud) { Elite.sync(); return; }
    snapshot ??= readSnapshot();
    bundle ??= bundlePath();
    hour ??= raidHour(Date.now());
    if (scene === undefined) scene = clientFor(bundle).prediction ? sceneConditions() : null;
    const {save,raw} = snapshot;
    if (!save) {
      Elite.sync(force);
      CACHE = {raw,bundle,hour,scene:JSON.stringify(scene),profile:'',rows:null,notices:new Map()};
      drawPanel('<div class="warn">未读取到有效存档，请先进入游戏。</div>','等待游戏载入');
      return;
    }
    const rows = cachedRows(snapshot,bundle,scene,hour,force);
    Elite.sync(force);
    const c=clientState(bundle,save),summary=checkSummary(c);
    const now = Date.now();
    const phase = displayPhase(now,scene);
    adviseFarm(rows,save,phase,now,scene,c);
    const {problem,unlocked} = rows.progress;
    const notice = problem || ('游戏 '+c.label+' · '+(unlocked ? '已通关卡洛斯联盟' : '卡洛斯联盟尚未通关'));
    const warning = problem || !unlocked ? '<div class="warn">'+notice+'</div>' : '';
    const title=c.mode==='checked'&&!c.changed.length&&c.prediction&&c.elite?'已自动兼容':'兼容检查';
    const info=summary?'<div class="mmeta" data-build-check>'+title+' · '+summary+'</div>':'';
    drawPanel(info+warning+panelSections(rows),warning ? '进化石' : notice);
  }

  var CACHE = { raw: null, bundle: '', scene: '', hour: null, rows: null, profile: '', notices: new Map() };

  function updateNotices(before, after) {
    ['ch', 'wild', 'spot', 'other'].forEach(function (kind) {
      after[kind].forEach(function (current, index) {
        if(kind==='other'&&!current.geode)return;
        var last = before[kind][index];
        var missed = [];
        [[false, 'ownN', 'remN', '普通'], [true, 'ownS', 'remS', '闪光']].forEach(function (color) {
          var key = current.key + ':' + color[0];
          var reached = last.cnt + last[color[2]];
          if (current[color[1]] || current.pending === color[0] || current.cnt == null ||
              last.cnt == null || current.cnt < last.cnt || after.progress.problem) {
            CACHE.notices.delete(key);
          } else if (Number.isFinite(reached) && current.cnt >= reached) {
            if (!CACHE.notices.has(key)) CACHE.notices.set(key, reached);
          }
          if (CACHE.notices.has(key)) missed.push(color[3] + '第 ' + CACHE.notices.get(key) + ' 次');
        });
        if (missed.length) current.notice = '已到上次预测的' + missed.join('、') + '，存档暂未记录对应掉落';
      });
    });
  }

  const launcherCSS = `
    #pcg-mega-fab {
      display:inline-flex;align-items:center;justify-content:center;gap:7px;flex-shrink:0;
      cursor:pointer;min-height:36px;padding:4px 11px;border-radius:12px;line-height:1;
      border:1px solid #786998;color:#f5f2ff;background:#312948;
      font:700 14px/1.2 system-ui,sans-serif;white-space:nowrap;touch-action:manipulation
    }
    #pcg-mega-fab::before {
      content:"";display:inline-block;width:15px;height:17px;
      background:conic-gradient(from 60deg,#70d7c4,#568faf,#c1c6ff,#b7f7ea,#70d7c4);
      clip-path:polygon(50% 0,98% 26%,98% 74%,50% 100%,2% 74%,2% 26%)
    }
    #pcg-mega-fab:hover,#pcg-mega-fab.on {background:#463864;border-color:#c7b6ff}
    @media (max-width:620px),(pointer:coarse) {
      #pcg-mega-fab {min-height:44px;padding-inline:7px;font-size:15px}
      #pcg-mega-fab::before {display:none}
    }`;

  function toggleProgress() {
    CFG.hud = !CFG.hud;
    if (CFG.hud) {
      CFG.folded = false;
    }
    saveCfg();
    render();
    fab();
  }

  function fab() {
    const bar = document.querySelector('#topbar .tb-acts') ?? document.querySelector('.tb-acts') ??
      document.querySelector('#topbar, .topbar');
    if (!bar) return;
    let button = document.getElementById('pcg-mega-fab');
    if (!button) {
      button = Object.assign(document.createElement('button'),{
        id:'pcg-mega-fab',type:'button',textContent:'进化石'
      });
      button.addEventListener('click',toggleProgress);
      button.setAttribute('aria-label','打开或隐藏只读进化石面板');
      let group = bar.querySelector('#pcg-fabbox');
      if (!group) {
        group = document.createElement('span');
        group.id = 'pcg-fabbox';
        Object.assign(group.style,{display:'inline-flex',columnGap:'6px',marginInlineEnd:'8px'});
        bar.prepend(group);
      }
      group.append(button);
    }
    button.classList.toggle('on',!!CFG.hud);
    button.setAttribute('aria-expanded',String(!!CFG.hud));
  }
  function updatePanel(){ if (CFG.hud && !CFG.folded) render(true); }
  function tick() {
    fab();
    if (!CFG.hud || CFG.folded || document.hidden) return;
    render();
  }

  // 精英培养 · 仅使用本地快照。独立模拟，所有操作都只针对副本。
  const eliteCSS = `
    .nav button {white-space:nowrap;font-size:.93em}
    .ep{min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#73688e transparent;padding:12px;flex:1 1 auto;line-height:1.5;font-size:14px;color:#f9f8ff}
    .ep button,.ep summary,.ep select,.ep input{touch-action:manipulation}
    .ep button:focus-visible,.ep summary:focus-visible,.ep select:focus-visible,.ep input:focus-visible{outline:2px solid #93f2d1;outline-offset:1px}
    .ep-card,.ep-box{border:1px solid #433c5b;border-radius:15px;background:#242036;overflow:hidden;margin:0 0 10px}
    .ep-card{padding:14px}
    .ep .hero{background:radial-gradient(ellipse at 90% 8%,#24514f70,transparent 75%),linear-gradient(118deg,#322d52,#222137);border-color:#595273}
    .ep-pair{display:flex;align-items:center;justify-content:space-between;gap:8px}
    .ep-lead{font-size:17px}
    .ep-pill{display:inline-block;background:#193f40;color:#9df1d2;border:1px solid #416862;border-radius:20px;font-size:12px;padding:3px 9px;white-space:nowrap}
    .ep-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:16px;color:#cec9e4;text-align:center;font-size:13px}
    .ep-stats b{display:block;color:#fff;font-size:25px;line-height:1.25;font-variant-numeric:tabular-nums}
    .ep-stats>div+div{border-left:1px solid #514c68}
    .ep-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:8px 0 12px}
    .ep-fields span{display:block;color:#d6d0e9;font-size:13px;margin-bottom:4px}
    .ep select{width:100%;min-width:0;height:44px;background:#322d49;border:1px solid #5c5277;padding:0 6px;color:#fff;border-radius:10px;cursor:pointer;font:inherit;font-weight:600}
    .ep-checks{display:flex;flex-wrap:wrap;gap:0 10px}
    .ep-check{display:flex;align-items:center;gap:4px;cursor:pointer;min-height:44px}
    .ep-check input{width:18px;height:18px;accent-color:var(--accent);margin:0}
    .ep-note{color:#cdc7e2;font-size:13px;margin:8px 0;line-height:1.6}
    .ep .warm{color:#ffd29a}.ep .ok{color:#98f0d0}
    .ep-box>summary{display:flex;gap:6px;align-items:center;min-height:48px;padding:11px 12px;cursor:pointer;list-style:none;font-weight:650}
    .ep-box>summary::-webkit-details-marker{display:none}
    .ep-box>summary::after{content:"";width:7px;height:7px;flex:none;border-right:2px solid #c2b6df;border-bottom:2px solid #c2b6df;transform:rotate(45deg);margin:0 3px 3px auto}
    .ep-box[open]>summary::after{transform:rotate(225deg);margin-top:6px}
    .ep-details{padding:10px 12px;border-top:1px solid #433c5b}
    .ep-primary,.ep-light,.ep-quiet{display:block;width:100%;border-radius:12px}
    .ep-primary{background:#98f0d0;color:#112e2c;font-size:16px;min-height:50px}
    .ep-light{background:#413758;color:#faf8ff}
    .ep-quiet{color:#cfc2f7}
    .ep progress{width:100%;height:9px;accent-color:#98f0d0;margin:12px 0}
    @media(max-width:370px){.nav button{font-size:13px;min-width:0;padding-inline:1px}.ep{padding:9px}.ep-card{padding:10px}.ep-fields{gap:6px}.ep select{font-size:13px}}
    .ep-title{flex:1;min-width:0}
    .ep-title b,.ep-grid b{display:block;font-size:14px}
    .ep-title small,.ep-grid small{display:block;color:#ccc3df;font-size:12px;line-height:1.55;font-weight:450}
    .ep-order{background:#453a66;border-radius:10px;color:#e0d6ff;display:grid;place-items:center;width:28px;height:30px;flex-shrink:0}
    .ep-box[open] .ep-order{background:#a6f2d8;color:#143637}
    .ep-small,.ep-soft{font-size:13px;color:#cec6e5}
    .ep-cost{margin:8px 0;line-height:1.65}
    .ep-list{padding:0 0 0 20px;margin:9px 0;color:#e0dbea}
    .ep-list li{padding:3px 0}
    .ep-list li::marker{color:#96eacc}
    .ep-tabs,.ep-filters{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-bottom:10px}
    .ep-tabs{background:#252138;border-radius:12px;padding:3px}
    .ep-tabs button,.ep-filters button{flex:1;min-height:44px;min-width:44px;padding:5px 2px;color:#cec7e6}
    .ep-tabs button[aria-pressed=true]{background:#51456e;color:#fff}
    .ep-filters button{font-size:13px}
    .ep-filters button[aria-pressed=true]{background:#194342;color:#a0f0d5}
    .ep-pair .ep-quiet{background:#302a45;padding-inline:12px}
    .ep-pair.ep-small{margin-bottom:8px}
    .ep .ep-link{display:flex;font-size:13px;align-items:center;justify-content:space-between;gap:5px;width:100%;border-radius:0;border-top:1px solid #423a54;padding:7px 0}
    .ep-link span:last-child{text-align:right}
    .ep-link span:first-child{text-align:left}
    .ep-amount{padding:9px 1px;border-top:1px solid #423a54}
    .ep-amount>div:last-child{flex-shrink:0}
    .ep-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;margin:8px 0 14px}
    .ep-grid>div{background:#302b45;padding:7px 9px;border-radius:8px}
    .ep-lineup .ep-pair>div+div{font-weight:700;color:#a6f2d8}
    .ep-card.hero{margin-bottom:8px}
    @media(max-width:350px){.ep-box>summary{padding:9px}.ep-lead{font-size:15px}.ep-grid>div{padding:6px}.ep-box .ep-details{padding:8px}.ep-filters button{font-size:12px}}
    .ep-recipe{margin:0 0 8px;background:#302b45;border-radius:10px}
    .ep-recipe>summary{display:list-item;cursor:pointer;min-height:44px;padding:11px 10px;color:#ece6ff;font-weight:600}
    .ep-recipe .ep-list{margin:0;padding:0 9px 10px 28px}
    .ep-recipe li{font-size:13px}
    .ep .ep-pair.ep-small{margin-bottom:3px}
    .ep .ep-title{padding-right:1px}
    .ep-box .ep-box{background:#1b192c}
    .ep .ep-order{font-size:13px}
    .ep-gold{color:#ffda88}
    .ep-dex{display:grid;grid-template-columns:1.12fr .88fr .9fr;align-items:center;gap:4px;padding:9px 0;font-size:13px;font-variant-numeric:tabular-nums}
    .ep-dex+.ep-dex{border-top:1px solid #423a54}
    .ep-dex span:last-child{text-align:right;color:#cdc7e2}
    .ep-dex b{color:#ffda88}
    .ep-filters button[data-id=future]{border:1px solid #6d5c90}
    .ep .ep-title+span{font-variant-numeric:tabular-nums;text-align:right}
    @media(max-width:350px){.ep-filters button{padding-inline:1px}.ep-dex{font-size:12px}}

    .ep .rd-switch{margin:0 0 14px;padding:0;gap:9px;background:transparent}
    .ep .rd-switch button{background:#302a46;border:1px solid #4d4566;font-size:14px;border-radius:11px}
    .ep .rd-switch button[aria-pressed=true]{border-color:#5ea598;background:#204744;color:#b7ffe7}
    .ep :is(.ep-primary,.ep-light,.ep-quiet)+:is(.ep-primary,.ep-light,.ep-quiet){margin-top:10px}
    .ep-quick{display:grid;gap:12px;min-width:0;grid-template-columns:minmax(0,1fr)}
    .ep-quick .ep-card,.ep-quick .ep-note,.ep-quick .ep-box{margin:0}
    .ep-quick label{display:block;min-width:0}
    .ep-quick label span{display:block;margin-bottom:6px;font-weight:600;color:#d8d2eb}
    .ep-quick select{font-size:16px;height:48px;padding-inline:10px;text-overflow:ellipsis}
    .ep-quick .ep-stats{grid-template-columns:repeat(2,minmax(0,1fr));margin:0}
    .ep-quick .ep-stats b{font-size:24px}
    .ep-quick .ep-stats b.ok{color:#98f0d0}
    .ep-quick .ep-grid{margin:8px 0 0;gap:7px}
    .ep-quick .ep-grid>div{min-width:0;position:relative;padding:9px 6px 9px 27px}
    .ep-quick .ep-grid i{position:absolute;left:7px;top:10px;font:600 12px/18px system-ui;color:#aea2d2}
    .ep-quick small{display:block;margin-top:3px;font-size:12px;color:#c1bbd7}
    .ep-quick .ep-grid b{font-size:14px;line-height:1.3;overflow-wrap:anywhere}
    .ep-quick .ep-grid .spark{color:#ffde8b}
    .ep-quick .ep-quiet{background:#322d49}
    .ep .ep-board{font-variant-numeric:tabular-nums}
    .ep .ep-board input{display:block;width:100%;min-height:44px;background:#26223a;color:#fff;border:1px solid #554e73;padding:7px 10px;font:inherit;font-size:16px;border-radius:11px;margin:0 0 9px}
    .ep .ep-board input::placeholder{color:#bdb5d2;font-size:13px}
    .ep .ep-board .ep-pair,.ep .ep-board .ep-title{min-width:0}
    .ep .ep-board .ep-title{flex:1}
    .ep .ep-board .ep-title small{margin-top:2px}
    .ep .ep-board .ep-box{margin:0 0 7px}
    .ep .ep-board .ep-box>summary{padding:10px;gap:8px}
    .ep .ep-board .ep-box>summary:after{margin-left:0}
    .ep .ep-board .ep-rate{white-space:nowrap;color:#c9c0e0;font-size:13px;font-weight:500}
    .ep .ep-board .ep-rate b{display:inline;font-size:15px}
    .ep .ep-board .ep-pair>div:first-child{min-width:0;overflow-wrap:anywhere}
    .ep .ep-board [data-pending] .ep-grid b{font-size:13px}
    @media(max-width:350px){.ep .ep-board .ep-rate{font-size:12px}.ep .ep-board .ep-rate b{font-size:14px}.ep .ep-board .ep-title>b,.ep .ep-board .ep-pair b:not(.ok,.warm){font-size:13px}}
    .ep .ep-board .ep-squad{font-size:12px;line-height:1.55;display:block;font-weight:400;color:#d6cdef;margin-top:5px}
    .ep .ep-board .ep-box[open] .ep-squad{display:none}
    .ep .ep-board .ep-quick{gap:7px}
    .ep .ep-board .ep-quick .ep-grid{margin:0}
    .ep [data-board-status] .ep-pair{font-size:13px;color:#d5cce8;min-height:44px;margin-bottom:7px}
    .ep [data-board-status] button{min-height:40px;white-space:nowrap}
    .ep [data-board-status] progress{display:block;height:4px;margin:0 0 12px}
    .ep .ep-board .ep-filters button{background:#302a45}
    .ep .ep-board .ep-filters button[aria-pressed=true]{background:#204744}
    .ep .ep-board .ep-side{font-weight:600;font-size:12px;white-space:nowrap}
    .ep .ep-board .ep-back{margin-top:10px;background:#302a45}
    .ep [data-reference]{margin-top:14px}
    .ep [data-reference]>.ep-details{padding:8px 5px}
    .ep .ep-actions{display:grid;gap:10px;margin:10px 0}
    .ep .ep-actions>*{margin:0!important}
    .rd-nav button{color:#eeeafa;font-size:14px}
    .rd-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
    .rd-head>div{min-width:0}
    .rd-head b{display:block;font-size:15px}
    .rd-head small{display:block;color:var(--muted);font-size:13px;margin-top:3px}
    .rd-head label{min-width:0;max-width:45%;flex:none}
    .rd-head label span{display:none}
    .rd-head select{min-width:0;font-size:13px}
    .rd-farm{border-top:1px solid #91ddc125;color:#9df1d2;padding-top:7px;margin-bottom:0}
    .rd-heading{font-size:14px;font-weight:700;display:flex;justify-content:space-between;gap:6px;padding:4px 3px 9px;align-items:center}
    .rd-heading span,.rd-badge{color:#cfc6e5;font-weight:500;font-size:12px}
    .rd-badge{background:#ffffff0a;border-radius:8px;min-width:0;max-width:35%;padding:5px 7px;line-height:1.4;text-align:center}
    .ep [data-goal] .ep-order{background:#41385c;color:#e1d7ff}
    .ep [data-goal][open] .ep-order{background:#a6f2d8;color:#143637}
    .ep .rd-head label select:focus-visible{outline:2px solid #a6f2d8}
    .ep .rd-head .ep-order{flex:none}
    @media(max-width:350px){.rd-head b{font-size:14px}.rd-nav button{font-size:13px}.rd-head label{max-width:43%}.rd-head select{padding-inline:3px}.rd-badge{padding:4px}.ep .ep-box summary{font-size:13px}}

    .ep .rd-find{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px}
    .ep .rd-find>input{width:100%;min-width:0;height:44px;border:1px solid #5c5277;background:#29243d;color:#fff;font:inherit;font-size:16px;border-radius:10px;padding:0 9px}
    .ep .rd-find>input::placeholder{font-size:13px;color:#b9b1d3}
    .ep .rd-find>button{background:#322d49;min-height:44px;color:#ede5ff}
    .ep .ep-fields label{min-width:0}
    .ep [data-rd-list]>.ep-pair{min-height:32px;padding:0 4px}
    .ep [data-candidate] .ep-order{width:auto;min-width:28px;padding:0 4px}
    .ep details[data-goal],.ep details[data-candidate]{scroll-margin-top:6px}
    .rd-team>div.rd-enter{background:#254141;border:1px solid #386662;color:#a0f0d5}
    .ep .rd-team>div.rd-enter small{color:#b3d8c7}
    .ep .rd-headline{flex-wrap:wrap}
    .ep .rd-headline>div:last-child b{white-space:nowrap;font-size:15px}
    .ep .rd-test{background:#2d2545;border-color:#635081}
    .ep .rd-test .ep-quiet{color:#e0d6ff;background:#493d67}
    .ep .rd-options{margin-top:0}
    .ep .rd-options select{font-size:13px}
    .ep .ep-card .ep-note:last-child{margin-bottom:0}
    .ep .rd-stone{background:#292944;border-left:3px solid #9b8fc4;padding:8px 10px;border-radius:5px;color:#e1daf7}
  `;
  // 只读游戏缓存的正式日程。日期和周次都以巴黎日历核对，未发布时不推算首领。
  const raidCalendar = new Intl.DateTimeFormat('en-CA',{
    timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'
  });
  function publishedRaid(file,now) {
    if(file?.v!==1)return null;
    const date=Object.fromEntries(raidCalendar.formatToParts(now).map(x=>[x.type,x.value]));
    const today=date.year+'-'+date.month+'-'+date.day;
    if(file.day!==today)return null;
    const ms=Date.parse(today+'T00:00:00Z');
    const days=(2-new Date(ms).getUTCDay()+7)%7;
    const week=new Date(ms+days*86400000).toISOString().slice(0,10);
    const entry=days?file.megaNext:file.mega;
    if(entry?.week!==week||!Number.isSafeInteger(entry.boss)||entry.boss<=0)return null;
    return {week,id:entry.boss,upcoming:days!==0};
  }
  function cachedSchedule() {
    try { return JSON.parse(window.localStorage.getItem('pokecatch.dayfile')); }
    catch { return null; }
  }

  function createPlanner(D) {
    'use strict';
    const api = {},
      regions = Object.keys(D.region),
      facts = D.mons;
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const count = (v) => (Number.isSafeInteger(+v) && +v > 0 ? +v : 0);
    const unique = (a) => [...new Set(a)];
    const label = { kanto: '关都', johto: '城都', hoenn: '丰缘', sinnoh: '神奥', unova: '合众', kalos: '卡洛斯' };
    function shinyBook(owned) {
      const bonus = {},
        dex = {};
      for (const k of regions) {
        const pool = D.region[k].shiny,
          total = pool.length,
          n = pool.filter((id) => owned.has(id)).length;
        const step = Math.floor((10 * n) / total);
        bonus[k] = step * 0.02;
        dex[k] = { n, total, need: step === 10 ? 0 : Math.ceil(((step + 1) * total) / 10) - n };
      }
      return { bonus, dex };
    }
    // 周二以巴黎自然日为准。只认游戏中出现的首领，不按日期推算服务器的周名单。
    const paris = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', weekday: 'short' });
    const lunarCalendar = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
    });
    function moonAt(now) {
      const d = Object.fromEntries(lunarCalendar.formatToParts(now - 8 * 3600000).map(v => [v.type, v.value]));
      const day = (Date.UTC(+d.year, +d.month - 1, +d.day) / 86400000 % 8 + 8) % 8;
      return day < 2 ? 'full' : day === 4 || day === 5 ? 'new' : '';
    }
    function ballOdds(f,tries=f.attempts||0) {
      return Math.min(1,D.chroma.catch+(D.rev41&&f.mega ? Math.max(0,tries-249)*.001 : 0));
    }
    function catchWithin(f,win,battles=100) {
      if(!win)return 0;
      if(!D.rev41||!f.mega)return 1-(1-win*ballOdds(f))**battles;
      // 第 k 项是尚未捕获且恰好赢了 k 场的概率。战败不推进投球数。
      const left=new Float64Array(battles+1);
      left[0]=1;
      for(let n=0;n<battles;n++)for(let k=n;k>=0;k--){
        left[k+1]+=left[k]*win*(1-ballOdds(f,(f.attempts||0)+k));
        left[k]*=1-win;
      }
      return clamp(1-left.reduce((a,b)=>a+b,0),0,1);
    }
    Object.assign(api,{ballOdds,catchWithin});
    function raidInfo(s, opt, now, owned, kalos) {
      if(opt.noWeekly)return {blocked:true,enabled:false,live:0,raids:[]};
      const openDay = paris.format(now) === 'Tue';
      const weekly = D.zones.filter((z) => z.mega);
      const event=opt.published;
      const announced=weekly.find(z=>z.id===event?.id);
      const next=!openDay&&event?.upcoming&&announced ? announced.id : 0;
      const current = (!event?.upcoming && announced) || weekly.find((z) => z.id === s.adv.zone?.id) || weekly.find((z) => z.id === opt.weekBoss);
      const live = openDay && current ? current.id : 0;
      const enabled = kalos || !!s.megaRaid?.ignoreLock;
      const group=D.posters?.find(ids=>ids.includes(live||next))||[live||next];
      const raids = weekly.map(({ id, base }) => {
        const progress = s.elite?.[id];
        const captured = !!progress?.mc?.caught || progress?.got?.[1] === 'capture';
        const best = captured ? count((progress?.r || progress)?.t) : 0;
        const finished = best >= 5 && !!progress?.cx?.caught;
        const step = !captured ? 7 : best < 5 ? best + 1 : finished ? 0 : 6;
        const attempts = count(step === 7 ? progress?.mc?.tries : step === 6 ? progress?.cx?.tries : 0);
        return {
          id,
          base,
          step,
          attempts,
          live: !!live && group.includes(id),
          upcoming: !!next && group.includes(id),
          ready: enabled && owned.has(base),
          need: !owned.has(base),
        };
      });
      const first=raids.find(r=>(r.live||r.upcoming)&&r.ready&&r.step&&r.id===(live||next))||
        raids.find(r=>(r.live||r.upcoming)&&r.ready&&r.step);
      return { enabled, live:live&&first?first.id:live, next:next&&first?first.id:next, date:next?event.week:'', openDay, raids };
    }
    function formOn(forms, now) {
      // UTC 周一零时的整周编号与游戏的形态轮换相同。
      const index = Math.floor((Math.floor(now / 86400000) + 3) / 7) - 1;
      return forms[((index % forms.length) + forms.length) % forms.length];
    }
    function formProgress(z, progress, foe, s) {
      if (!z.forms || !D.modern) return progress?.cx;
      if (progress?.cxf) return progress.cxf[foe];
      const prev = progress?.cx;
      if (!prev) return;
      const kept = prev.uid && s.mons.find((m) => m.uid === prev.uid)?.id;
      const previous = z.forms.includes(kept) ? kept : count(prev.won) ? formOn(z.forms, +prev.won) : 0;
      if (previous === foe) return prev;
    }
    function read(s, opt = {}) {
      if (!s?.adv || !Array.isArray(s.mons) || !s.mons.length)
        throw Error('尚未读到队伍。请先在游戏里进入冒险，再刷新。');
      const now = opt.now ?? Date.now(),
        hour = new Date(now).getHours(),
        night = opt.night ?? (hour < 8 || hour >= 20);
      const badges = new Set(s.adv.badges || []),
        unlock = count(s.adv.unlocked),
        unlocked = badges.has(D.open);
      const link = s.link?.to && D.region[s.link.to] ? { to: s.link.to, side: s.link.side, from: s.link.from } : null;
      const current = regions.filter((k) => D.region[k].start <= unlock).at(-1);
      const shop = link?.side === 'from' && D.region[link.from] ? link.from : current;
      const side = (r) => (link ? (r === link.to ? 'to' : 'from') : 'all');
      const beat = (k) => {
        const r = D.region[k];
        return unlock > r.end || badges.has(r.badge);
      };
      const cap = (k) => (beat(k) ? 100 : (D.region[k]?.caps[Math.max(0, unlock - D.region[k].start)] ?? 100));
      const caught = new Set(),
        spark = new Set();
      for (const [key, d] of Object.entries(s.dex || {})) {
        if (d) caught.add(+key);
        if (d?.shiny) {
          spark.add(+key);
          spark.add(facts[key]?.root);
        }
      }
      const { bonus, dex } = shinyBook(spark);
      const mons = [],
        byUid = new Map();
      for (const m of s.mons) {
        if (!m?.uid || m.lent || byUid.has(m.uid) || !facts[m.id] || !count(m.level)) continue;
        const reg = D.region[m.reg] ? m.reg : 'kanto';
        const u = mons.length;
        byUid.set(m.uid, u);
        mons.push({
          u,
          id: +m.id,
          lv: Math.min(100, count(m.level)),
          r: Math.min(5, count(m.rank)),
          xp: count(m.xp),
          sh: !!m.shiny,
          taste: m.taste || null,
          ban: Array.isArray(m.ban) ? m.ban.map((k) => D.moveIndex[k]).filter(Number.isInteger) : [],
          side: side(reg),
          cap: link ? cap(reg) : cap(current),
          reg,
        });
      }
      if (!mons.length) throw Error('读不到可用宝可梦。请确认已进入游戏并使用支持的版本。');
      const owned = new Set(mons.map((m) => m.id));
      for (const slot of s.pension?.mons || []) if (slot?.mon) owned.add(+slot.mon.id);
      for (const slot of s.under?.slots || []) for (const m of slot?.mons || []) if (m) owned.add(+(m.mon || m).id);
      const others = [
        ...(s.pension?.mons || []).map((o) => o.mon),
        ...(s.under?.slots || []).flatMap((o) => o.mons || []),
        s.tradeOut?.mon,
        s.tradeIn?.mon,
        ...(s.worldOuts || []).map((o) => o?.mon),
        ...(s.mktOut || []).map((o) => o.mon),
      ]
        .filter(Boolean)
        .map((m) => [m.id, !!m.shiny, side(m.reg)]);
      const targets = [],
        raid = D.modern ? raidInfo(s, opt, now, owned, beat('kalos')) : null;
      const requested = opt.scope === 'mega' && raid ? +opt.raidId || raid.live || raid.next : 0;
      const team = (key, reg) => {
        const select = (ids) =>
          (ids || []).map((u) => byUid.get(u)).filter((i) => Number.isInteger(i) && mons[i].side === side(reg));
        const live = s.adv.league;
        const playing = live && key === 'league:' + live.reg ? select(live.team) : [];
        if (playing.length) return playing;
        const custom = select(s.eventTeams?.[key]);
        return custom.length ? custom : select(s.team);
      };
      const add = (tag, id, reg, best, o) => {
        const cx = o.progress;
        const chroma =
          tag === 'zone' && best === 5 && D.chroma?.knobs[o.foe] && !cx?.caught
            ? D.directChroma || o.mega || o.drive || cx?.won
              ? 2
              : 1
            : 0;
        if (best >= 5 && !chroma) return;
        if ((opt.scope === 'chroma' && !chroma) || (opt.scope === 'regular' && chroma)) return;
        if (opt.scope === 'mega' && (!o.mega || id !== requested)) return;
        if (
          opt.scope &&
          !['all', 'regular', 'chroma', 'mega'].includes(opt.scope) &&
          opt.scope !== tag &&
          opt.scope !== reg
        )
          return;
        const name = tag + ':' + id,
          t = chroma ? 5 : best + 1;
        const { progress, ...fields } = o;
        const attempts = fields.mcap ? fields.attempts : chroma === 2 ? count(progress?.tries) : 0;
        targets.push({
          ...fields,
          cxDone: progress?.caught ? 2 : progress?.won ? 1 : 0,
          attempts,
          tag,
          reg,
          t,
          id,
          chroma,
          key: name + '/' + (o.mcap ? 'capture' : chroma ? 'cx' + chroma : t),
          team: team(name, reg),
          side: side(reg),
          night: o.moon ? true : o.when ? o.when === 'night' : night,
        });
      };
      if (unlocked) {
        for (const z of D.zones) {
          const record = s.elite?.[z.id];
          if (D.modern && z.forms && !count(s.items?.auroraticket) && !count(s.link?.stash?.items?.auroraticket))
            continue;
          if (z.mega && raid) {
            const r = raid.raids.find((r) => r.id === z.id);
            if (!r?.ready || !r.step || (!r.live && requested !== r.id && !(opt.preview && r.upcoming))) continue;
            const mcap = r.step === 7;
            add('zone', z.id, z.reg, mcap ? 0 : r.step - 1, {
              foe: z.id,
              mega: true,
              live: r.live,
              upcoming: r.upcoming,
              mcap,
              attempts: r.attempts,
              required: z.base,
              progress: record?.cx,
            });
            continue;
          }
          if (
            z.mega
              ? !beat('kalos') || !owned.has(z.base)
              : z.forms
                ? !z.forms.every((id) => caught.has(id))
                : !(caught.has(z.id) && owned.has(z.id))
          )
            continue;
          const best = count((record?.r || record)?.t),
            foe = z.forms ? formOn(z.forms, now) : z.id;
          add('zone', z.id, z.reg, best, {
            foe,
            when: z.when,
            moon: z.moon,
            mega: z.mega,
            required: z.mega ? z.base : z.forms ? null : z.id,
            progress: formProgress(z, record, foe, s),
          });
        }
        if (D.modern && s.elite?.[649]?.cx?.caught) {
          for (const z of D.drives) {
            if (!owned.has(z.id) || !caught.has(z.id)) continue;
            add('zone', z.id, z.reg, 5, { foe: z.id, required: z.id, drive: true, progress: s.elite?.[z.id]?.cx });
          }
        }
        for (const k of regions) if (beat(k)) add('league', k, k, count(s.eliteLeague?.[k]?.t), {});
      }
      const wallet = {};
      for (const k in D.gems) if (count(s.under?.gems?.[k])) wallet[k] = count(s.under.gems[k]);
      const supplies = new Set([
        'rare-candy',
        ...Object.keys(D.xpCandy[shop]),
        ...Object.values(D.evo).flatMap((ls) => ls.map((x) => x.need).filter(Boolean)),
      ]);
      for (const k of supplies) if (count(s.items?.[k])) wallet[k] = count(s.items[k]);
      for (const k in D.stones)
        for (const c of ['g', 's']) {
          const n = count(s.mega?.[c]?.[k]?.[0]);
          if (n) wallet[c + '.' + k] = n;
        }
      const godForms=[new Set(),new Set()];
      if(D.rev41)for(const m of [...s.mons,...(s.pension?.mons||[]).map(o=>o.mon),
        ...(s.under?.slots||[]).flatMap(o=>o.mons||[])]){
        if(m&&!m.lent&&m.rank>=5&&facts[m.id]?.sp===493)godForms[D.splitGod&&m.shiny?1:0].add(+m.id);
      }
      targets.sort((a, b) => Number(!!b.live) - Number(!!a.live) || b.chroma - a.chroma);
      return {
        targets,
        godBonus:godForms.map(ids=>[...ids]),
        raid,
        mons,
        others,
        bonus,
        dex,
        unlock,
        shinyIds: [...spark].filter(Number.isInteger),
        shop,
        unlocked,
        night,
        moon: moonAt(now),
        wallet,
        auto: s.autoSwitch !== false,
        link,
        unknown: s.mons.length - mons.length,
      };
    }
    Object.assign(api, { read, label });
    // read 给出每位对手的当前进度。后续关只预演，不改游戏进度，也不猜测未公布的周首领。
    function remaining(p) {
      const stages = [];
      for (const f of p.targets) {
        const wait = f.upcoming || (f.mega && f.live === false) ? 'week'
          : f.moon && (!p.night || p.moon !== f.moon) ? f.moon
          : f.when && (f.when === 'night') !== p.night ? f.when : '';
        let parent = '';
        const add = (t, chroma = 0, mcap = false) => {
          const key = f.tag + ':' + f.id + '/' + (mcap ? 'capture' : chroma ? 'cx' + chroma : t);
          stages.push({ ...f, key, t, mcap, chroma, parent, wait, now: !wait && !parent,
            attempts: key === f.key ? f.attempts : 0 });
          parent = key;
        };
        if (f.mcap) add(1, 0, true);
        if (!f.chroma) for (let t = f.mcap ? 1 : f.t; t <= 5; t++) add(t);
        if (f.tag !== 'zone' || !D.chroma?.knobs[f.foe] || f.cxDone === 2) continue;
        if (!D.directChroma && !f.mega && !f.drive && f.chroma !== 2 && !f.cxDone) add(5, 1);
        add(5, 2);
      }
      return stages;
    }
    api.remaining = remaining;
    const attributes = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
    function stats(p, m, f, health = 1) {
      const d = facts[m.id],
        lv = m.lv,
        rank = m.r <= f.t ? m.r : f.t + (m.r - f.t) * 0.1;
      let god=0;
      if(D.rev41&&d.sp===493&&!m.chroma){
        // 预演升至Ⅴ阶时，把新形态加入本次计数，不改存档或其他方案。
        const ids=p.godBonus?.[D.splitGod&&m.sh?1:0]||[];
        const forms=ids.length+Number(m.r>=5&&!ids.includes(m.id));
        god=forms>=18 ? .2 : forms*.01;
      }
      const scale = (1+god) * (1 + (m.chroma ? D.chroma.boost : m.sh ? p.bonus[d.reg] || 0 : 0)) * 1.15 ** rank;
      const values = d.stats.map((base, i) => {
        const k = attributes[i],
          n = clamp((m.taste?.up?.[k] || 0) / 25, 0, 1);
        const taste = 1 + 0.2 * (0.6 * (1 - (1 - n) ** 2) + 0.4 * n) - (m.taste?.h === k ? 0.2 : 0);
        return Math.floor((Math.floor((base * 2 * lv) / 100) + (i ? 5 : lv + 10)) * scale * (i ? taste : 1));
      });
      return { values, rank, hp: Math.floor(values[0] * (1 + 0.015 * lv) * (f.tag === 'league' ? 1.1 : 1) * health) };
    }
    api.stats = stats;
    function compatible(a, b) {
      const x = facts[a.id],
        y = facts[b.id];
      return (
        a.u !== b.u &&
        x.sp !== y.sp &&
        !(x.lg && y.lg) &&
        !D.apart.some(([id, ls]) => (a.id === id && ls.includes(b.id)) || (b.id === id && ls.includes(a.id)))
      );
    }
    const valid = (f, team) =>
      team.length > 0 &&
      team.length <= 6 &&
      team.every((a, i) => a && f.side === a.side && team.every((b, j) => j >= i || compatible(a, b)));
    api.valid = valid;
    // Independent Monte Carlo model. Randomness is local to a trial and unrelated to any save.
    function hash(text) {
      let h = 2166136261;
      for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
      return h >>> 0;
    }
    function dice(seed) {
      let v = seed | 0 || 1;
      return () => {
        v ^= v << 13;
        v ^= v >>> 17;
        v ^= v << 5;
        return (v >>> 0) / 4294967296;
      };
    }
    const effects = ['', 'burn', 'poison', 'sleep', 'freeze', 'paralysis', 'confusion'];
    const eff = (t, d) => d.types.reduce((v, k) => v * (D.chart[t]?.[k] ?? 1), 1);
    function movePower(m,a,d) {
      const hp=x=>clamp(x.h/Math.max(1,x.b.hp),0,1);
      switch(m.condition){
        case 'hex':return d.s?m.p*2:m.p;
        case 'venoshock':return d.s===2?m.p*2:m.p;
        case 'facade':return a.s===1?m.p*2/.75:a.s===2||a.s===5?m.p*2:m.p;
        case 'brine':return hp(d)<=.5?m.p*2:m.p;
        case 'wake-up-slap':case 'smelling-salts':return d.s===m.cure?m.p*2:m.p;
        case 'eruption':case 'water-spout':return Math.max(1,m.p*hp(a));
        case 'crush-grip':return Math.max(1,m.p*hp(d));
        case 'flail':case 'reversal':{
          const n=Math.floor(48*hp(a));
          return n<=1?200:n<=4?150:n<=9?100:n<=16?80:n<=32?40:20;
        }
        default:return m.p;
      }
    }
    api.movePower=movePower;
    function makeArena(p, f) {
      const zone = f.tag === 'zone',
        z = zone ? D.zones.find((z) => z.id === f.id) || D.drives?.find((z) => z.id === f.id) : null;
      const stages = zone
        ? [
            {
              ids: [f.foe],
              ...(() => {
                const [mult, power] = f.chroma ? D.chroma.knobs[f.foe] : z.knobs[f.foe][f.t - 1];
                return { power, health: 4.5 * mult };
              })(),
            },
          ]
        : D.region[f.id].stages.map((st) => (f.night && st.alt ? st.alt : st));
      const weather = z?.weatherDamage || D.weather[z?.wx] || {},
        night = D.rev332 && zone ? !!(z.night || z.when==='night' || z.moon) : f.night;
      const presets = new WeakMap(),
        copies = new Map();
      const affinity = new Map();
      function factors(d) {
        const key = d.types.join('.');
        if (affinity.has(key)) return affinity.get(key);
        const atk = Object.create(null),
          def = Object.create(null);
        for (const type in D.chart) {
          atk[type] =
            (weather[type] ?? 1) *
            (night && (type === 'dark' || type === 'ghost') ? 1.1 : 1) *
            (d.types.includes(type) ? 1.5 : 1);
          def[type] = eff(type, d);
        }
        const result = { atk, def };
        affinity.set(key, result);
        return result;
      }
      function preview(u, d) {
        const a = copy(u, d),
          co = (0.4 * a.m.lv + 2) / 50;
        const phys = (co * a.values[1]) / d.values[2],
          spec = (co * a.values[3]) / d.values[4];

        let score = 0,
          hit = 0;
        for (const i of a.mv) {
          const mv = D.moves[i];
          if (!mv.p) continue;
          const raw = ((mv.phys ? phys : spec) * mv.p + 2) * a.fx.atk[mv.type] * d.fx.def[mv.type];
          if (raw * mv.acc > score) {
            score = raw * mv.acc;
            hit = Math.max(1, Math.floor(raw * 0.925 * 1.06 ** (a.m.lv - d.m.lv))) * mv.acc;
          }
        }
        if (!score && a.mv.some((i) => D.moves[i].p))
          hit =
            Math.max(1, Math.floor((phys * 50 + 2) * 0.925 * 1.06 ** (a.m.lv - d.m.lv))) * D.moves[D.struggle].acc;
        return hit > 0 ? Math.max(1, d.hp / hit) : 1000;
      }
      const previewDuel = (u, d) => Math.log2(preview(d, u) / preview(u, d));
      let serial = 0;
      function profile(m, enemy = false, hpMult = 1) {
        const data = facts[m.id],
          { values, hp } = stats(p, m, f, hpMult);
        const learn = data.moves.filter(([level]) => level <= m.lv);
        const selected = m.ban?.length ? learn.filter(([, i]) => !m.ban.includes(i)) : learn;
        const mv = (selected.some(([, i]) => D.moves[i].p) ? selected : learn).map(([, i]) => i);
        return {
          m,
          id: m.id,
          k: ++serial,
          enemy,
          boss: enemy && zone,
          values,
          hp,
          data,
          mv,
          fx: factors(data),
          duels: new Map(),
        };
      }
      const ally = (m) => {
        if (!presets.has(m)) presets.set(m, profile(m));
        return presets.get(m);
      };
      for (const st of stages) {
        st.mul = zone ? st.power : 1.3 * st.power;
        const hm = st.health ?? st.mul * Math.max(1, 6 / st.ids.length) ** 0.7;
        st.foes = st.ids.map((id) => profile({ id, r: f.t, lv: 100, chroma: !!f.chroma }, true, hm));
      }
      function copy(a, d) {
        if (a.id !== 132 || d.id === 132) return a;
        const k = a.k + ':' + d.id;
        if (!copies.has(k)) copies.set(k, profile({ ...a.m, id: d.id }, a.enemy));
        return copies.get(k);
      }
      const off = (s, i) => (s === i ? 0.75 : 1);
      function pair(a, d, as = 0, ds = 0) {
        a = copy(a, d);
        const code = d.k * 64 + as * 8 + ds;
        let item = a.duels.get(code);
        if (item) return item;
        const gap = 1.06 ** (a.m.lv - d.m.lv);
        const factor = (0.4 * a.m.lv + 2) / 50;
        const phys = (factor * a.values[1] * off(as, 1)) / (d.values[2] * off(ds, 3));
        const spec = (factor * a.values[3] * off(as, 2)) / (d.values[4] * off(ds, 4));
        function describe(i, blank = false) {
          const m = D.moves[i],
            type = m.type;
          const stab = a.data.types.includes(type),
            mult = blank ? 1 : eff(type, d.data);
          const climate = (weather[type] ?? 1) * (night && (type === 'dark' || type === 'ghost') ? 1.1 : 1);
          const scale = blank ? 1 : (stab ? 1.5 : 1) * climate * mult,
            coef = m.phys ? phys : spec;
          const base = (m.p * coef + 2) * scale,
            raw = base * gap;
          return {
            i,
            m,
            stab,
            mult,
            raw,
            coef,
            mod: scale * gap,
            score: base * m.acc,
            blank,
            lowest: Math.max(1, Math.floor((m.multi === '2-5' ? (2 * m.hit * coef + 2) * scale * gap : raw) * 0.85)),
          };
        }
        let best = null;
        const attacks = [],
          status = [];
        for (const i of a.mv) {
          const m = D.moves[i];
          if (m.p > 0) {
            const e = describe(i);
            if (e.score > 0) {
              attacks.push(e);
              if (!best || e.score > best.score) best = e;
            }
          } else if (m.fx && eff(m.type, d.data) > 0) status.push(m);
        }
        if (!best && a.mv.some((i) => D.moves[i].p > 0)) best = describe(D.struggle, true);
        attacks.sort((x, y) => y.m.acc - x.m.acc || y.m.p - x.m.p);
        const alt =
          attacks
            .filter((x) => x.i !== best?.i)
            .sort((x, y) => Number(x.stab) - Number(y.stab) || y.m.p - x.m.p)[0] || best;
        let counter = null,
          burst = null;
        if (a.boss) {
          const common = attacks.filter((x) => x.stab).sort((x, y) => x.m.p - y.m.p);
          counter =
            z.counter != null
              ? eff(D.moves[z.counter].type, d.data)
                ? describe(z.counter)
                : alt
              : common.length
                ? common[(common.length - 1) >> 1]
                : alt;
          burst = z.burst == null ? null : eff(D.moves[z.burst].type, d.data) ? describe(z.burst) : best;
        }
        const hit = best ? Math.max(1, Math.floor(best.raw * 0.925)) * best.m.acc : 0;
        item = { best, attacks, status, counter, burst, dynamic:D.rev41&&attacks.some(x=>x.m.condition), hit, turns: hit ? Math.max(1, d.hp / hit) : 1000 };
        a.duels.set(code, item);
        return item;
      }
      function compare(a, d) {
        const v = pair(a, d),
          back = pair(d, a);
        return Math.log2(back.turns / v.turns);
      }
      function frontScore(a,foe) {
        if(!D.rev332||foe.length<2)return foe.reduce((s,v)=>s+compare(a,v.b),0)/foe.length;
        let incoming=0,out=0,weak=0;
        for(const v of foe){
          const back=pair(v.b,a);
          incoming+=1/back.turns;
          out=Math.max(out,1/pair(a,v.b).turns);
          weak=Math.max(weak,back.best?.mult||0);
        }
        return Math.log2(out/incoming)-(weak>=4?1.5:weak>=2 ? .5 : 0);
      }
      const blankUnit = (b) => ({ b, h: b.hp, s: 0, conf: 0, life: 0, cd: 0, res: 0, miss: false, rage: 0 });
      function current(a,d) {
        const q=pair(a.b,d.b,a.s<3?a.s:0,d.s===3||d.s===4?d.s:0);
        if(!q.dynamic)return q;
        const adjusted=x=>{
          if(!x?.m.condition)return x;
          const power=movePower(x.m,a,d);
          if(power===x.m.p)return x;
          const raw=(power*x.coef+2)*x.mod;
          // 唤醒和解除麻痹只在命中与斩杀判断时计算翻倍。
          const score=x.m.cure?x.score:x.score*raw/x.raw;
          return {...x,raw,score,lowest:Math.max(1,Math.floor(raw*.85))};
        };
        const attacks=q.attacks.map(adjusted);
        let best=attacks.find(x=>x.i===q.best.i);
        for(const x of attacks)if(x.score>best.score)best=x;
        return {...q,attacks,best,counter:adjusted(q.counter),burst:adjusted(q.burst)};
      }
      const can = (d, kind) => {
        if (kind === 6) return !d.conf;
        if (!kind || d.s || (d.cd && (kind === 3 || kind === 4))) return false;
        const tt = d.b.data.types;
        return !(
          (kind === 1 && tt.includes('fire')) ||
          (kind === 2 && (tt.includes('poison') || tt.includes('steel'))) ||
          (kind === 4 && tt.includes('ice')) ||
          (D.electricImmune && kind === 5 && tt.includes('electric'))
        );
      };
      function impose(d, m, rand) {
        const k = m.fx === 'tri' ? [1, 5, 4][Math.floor(rand() * 3)] : effects.indexOf(m.fx);
        if (!can(d, k)) return false;
        const lock = k >= 3 && k <= 5,
          resist = (d.b.enemy ? 1 - 0.08 * f.t : 1) * (lock ? Math.max(0.25, 0.6 ** d.res) : 1);
        if (rand() >= m.chance * resist) return false;
        if (k === 6) d.conf = 2 + Math.floor(rand() * 4);
        else {
          d.s = k;
          if (k <= 2) d.life = d.b.boss ? 4 : 5;
          if (k === 5) d.life = d.b.boss ? Math.max(1, 3 - d.res) : 3;
          if (k === 3) d.life = 1 + Math.floor(rand() * (d.b.boss ? (d.res ? 1 : 2) : 3));
          if (k === 4) d.life = d.b.boss ? (d.res ? 1 : 2) : 201;
          if (lock) d.res++;
        }
        return true;
      }
      function release(a) {
        a.s = 0;
        if (a.b.boss) a.cd = 3;
      }
      function skip(a, rand) {
        if (a.s === 3 || a.s === 4) {
          if (a.life-- > 0 && (a.s === 3 || rand() >= 0.2)) return true;
          release(a);
        }
        if (a.s === 5 && rand() < 0.25) return true;
        if (a.conf && --a.conf > 0 && rand() < 0.33) {
          a.h -= Math.max(1, Math.floor(((0.4 * a.b.m.lv + 2) * 0.8 * a.b.values[1]) / a.b.values[2] + 2));
          return true;
        }
        return false;
      }
      function after(a) {
        let lost = 0;
        if (a.s === 1 || a.s === 2) {
          lost = Math.max(1, Math.floor(a.b.hp / (a.b.boss ? 40 + 4 * f.t : 8)));
          a.h -= lost;
        }
        if ((lost || a.s === 5) && --a.life <= 0) a.s = 0;
        return lost;
      }
      function strike(a, d, mv, mul, rand, reply) {
        if (!mv || !mv.mult) return 0;
        if (!a.miss && rand() > mv.m.acc) {
          a.miss = true;
          return 0;
        }
        a.miss = false;
        const m = mv.m,
          series = m.multi;
        let n = 1;
        if (series === '2-5') {
          const r = rand();
          n = r < 0.35 ? 2 : r < 0.7 ? 3 : r < 0.85 ? 4 : 5;
        } else if (series) n = Array.isArray(series) ? series.length : series;
        let amount = 0;
        for (let i = 0; i < n && d.h > 0; i++) {
          const raw = series ? (mv.coef * (Array.isArray(series) ? series[i] : m.hit) + 2) * mv.mod : mv.raw;
          const x = Math.max(1, Math.floor(raw * (rand() < 1 / 24 ? 1.5 : 1) * (0.85 + 0.15 * rand())));
          const y = Math.max(1, Math.round(x * mul));
          if (!Number.isFinite(y)) throw Error('伤害数值异常，请检查游戏版本。');
          d.h -= y;
          amount += y;
        }
        if(m.cure&&d.s===m.cure&&amount&&d.h>0)release(d);
        if (!reply) {
          if (m.drain) a.h = Math.min(a.b.hp, a.h + Math.ceil(m.drain * a.b.hp));
          if (d.h > 0) {
            if (d.s === 4 && m.type === 'fire') release(d);
            if (m.fx) impose(d, m, rand);
          }
        }
        return amount;
      }
      function act(a, d, mul, rand) {
        const options = current(a, d);
        const fin = options.attacks.find((x) => Math.max(1, Math.round(x.lowest * mul)) >= d.h);
        if (!fin && options.status.length) {
          for (let j = options.status.length - 1; j >= 0; j--) {
            const m = options.status[j];
            if (can(d, effects.indexOf(m.fx))) {
              if (rand() < 0.3 || options.best?.blank) return impose(d, m, rand) ? -1 : 0;
              break;
            }
          }
        }
        return strike(a, d, fin || options.best, mul, rand, false);
      }
      function respond(a, all, mul, rand, stats) {
        if (a.s === 3 || a.s === 4 || (a.s === 5 && rand() < 0.2)) return;
        const alive = all.filter((b) => b.h > 0);
        if (!alive.length) return;
        stats.actions++;
        // 旧版按入场人数，新版每次反击前按仍存活的人数重新计算。
        a.rage += D.teamRage ? 6 / (D.rev354 ? alive.length : all.length) : 1;
        if (a.rage < 8 - 1e-9) {
          const d = alive[Math.floor(rand() * alive.length)];
          strike(a, d, current(a, d).counter, mul * 0.3, rand, true);
        } else {
          a.rage = 0;
          let move = null;
          if (z.burst == null) {
            let best = 0;
            const sums = new Map();
            for (const d of alive)
              for (const v of current(a, d).attacks) sums.set(v.i, (sums.get(v.i) || 0) + v.score);
            for (const [i, s] of sums)
              if (s > best) {
                best = s;
                move = i;
              }
          }
          for (const d of alive) {
            const v = current(a, d);
            strike(
              a,
              d,
              z.burst == null ? (move == null ? v.best : v.attacks.find((x) => x.i === move)) : v.burst,
              mul,
              rand,
              true,
            );
          }
        }
      }
      const speed = (x) => x.b.values[5] * (x.s === 5 ? 0.25 : 1);
      // 最多七个行动单位。固定比较次序，让同速抽签在各浏览器中消耗同一段随机序列。
      // 先保留队首已有的顺序，再二分插入剩余成员，兼容原参考表的复算顺序。
      function turnOrder(queue, rand) {
        const earlier = (a,b) => speed(a) < speed(b) || (speed(a) === speed(b) && rand() < 0.5);
        if (queue.length < 2) return queue;
        const desc = earlier(queue[1],queue[0]);
        let n = 2;
        while (n < queue.length && earlier(queue[n],queue[n-1]) === desc) n++;
        if (desc) for (let i=0,j=n-1; i<j; i++,j--) {
          const t = queue[i];
          queue[i] = queue[j];
          queue[j] = t;
        }
        for (; n < queue.length; n++) {
          const item = queue[n];
          let lo = 0, hi = n;
          while (lo < hi) {
            const mid = (lo+hi) >> 1;
            if (earlier(item,queue[mid])) hi = mid;
            else lo = mid+1;
          }
          for (let j=n; j>lo; j--) queue[j] = queue[j-1];
          queue[lo] = item;
        }
        return queue;
      }
      const faces=D.rev41?(p.mons||[]).filter(m=>facts[m.id]?.sp===493):[];
      function battle(squad, st, rand, stats) {
        const mine = squad.map(blankUnit),
          enemies = st.foes.map(blankUnit);
        let turns = 0,
          stall = 0,
          active = [],
          queue = [],
          last = '';
        const slots = zone ? 6 : st.double ? 2 : 1;
        const left = () => enemies.reduce((n, v) => n + clamp(v.h / v.b.hp, 0, 1), 0) / enemies.length;
        for (;;) {
          const foe = enemies.filter((v) => v.h > 0).slice(0, zone ? 1 : slots);
          if (!foe.length) return 1;
          const alive = mine.filter((v) => v.h > 0);
          if (!alive.length) return 1 - left();
          const key = zone ? 'z' : foe.map((u) => u.b.k).join('-');
          if (active.length === 0 || (!zone && (last !== key || active.some((v) => v.h <= 0)))) {
            if(last!==key&&faces.length){
              const god=alive.find(x=>x.b.data.sp===493);
              if(god){
                let best=god.b,score=frontScore(best,foe)+.05;
                for(const m of faces){
                  if(m.sh!==god.b.m.sh||m.side!==god.b.m.side||m.u===god.b.m.u)continue;
                  const next=ally(m),value=frontScore(next,foe);
                  if(value>score){best=next;score=value}
                }
                god.h=Math.max(1,Math.round(best.hp*(god.h/god.b.hp)));
                god.b=best;
              }
            }
            last = key;
            let front = alive;
            if (!zone && p.auto) {
              const val = (b) =>
                frontScore(b.b, foe) + (active.includes(b) ? 0.1 : 0);
              front = alive
                .map((x) => [x, val(x)])
                .sort((x, y) => y[1] - x[1])
                .map((x) => x[0]);
            }
            const next = front.slice(0, slots);
            for (const a of active) if (!next.includes(a)) a.conf = 0;
            active = next;
            queue = queue.filter((a) => a.b.enemy || active.includes(a));
          }
          if (!queue.length) {
            if (turns++ > 200 || stall++ > 8) return 1 - left();
            if (turns > 1) for (const e of foe) if (e.cd) e.cd--;
            queue = turnOrder([...active.filter((x) => x.h > 0), ...foe], rand);
          }
          const a = queue.pop();
          if (!a || a.h <= 0) continue;
          const targets = a.b.enemy ? active.filter((x) => x.h > 0) : foe;
          if (!targets.length) continue;
          stats.actions++;
          let damage = 0;
          if (!skip(a, rand)) {
            let d = targets[0];
            if (targets.length > 1) {
              if (a.b.enemy) d = targets[Math.floor(rand() * targets.length)];
              else {
                let best = -1;
                for (const x of targets) {
                  const m = current(a, x).best,
                    score = ((m ? m.m.p * m.mult : 0) * (0.95 + 0.1 * rand())) / x.h;
                  if (score > best) {
                    d = x;
                    best = score;
                  }
                }
              }
            }
            damage = act(a, d, a.b.enemy ? st.mul : 1, rand);
            if (damage) stall = 0;
            if (d.h <= 0 && !a.b.enemy && enemies.every((v) => v.h <= 0)) return 1;
          }
          if (a.h > 0 && after(a)) stall = 0;
          if (zone && !a.b.enemy && damage > 0 && foe[0].h > 0) respond(foe[0], mine, st.mul, rand, stats);
        }
      }
      const baseSeed = hash(f.key);
      function simulate(team, n = 64, seed = 0) {
        if (!valid(f, team)) return { n: 0, win: 0, progress: 0, falls: [], actions: 0 };
        const squad = team.map(ally);
        const stats = { actions: 0 };
        let won = 0,
          total = 0;
        const falls = stages.map(() => 0);
        for (let k = 0; k < n; k++) {
          const r = dice(baseSeed ^ Math.imul(k + 1 + seed, 0x9e3779b1));
          let points = 0;
          for (let j = 0; j < stages.length; j++) {
            const rate = battle(squad, stages[j], r, stats);
            points += rate;
            if (rate < 1) {
              falls[j]++;
              break;
            }
          }
          if (points === stages.length) won++;
          total += points;
        }
        return { win: won / n, n, progress: total / (n * stages.length), falls, actions: stats.actions / n };
      }
      return { simulate, stages, pair, ally, compare, previewDuel };
    }
    api.sim = (p, f, team, n, seed = 0) => makeArena(p, f).simulate(team, n, seed);
    function debit(wallet, bill) {
      const b = { ...wallet };
      for (const k in bill) {
        if ((b[k] || 0) < bill[k]) throw Error('资源不足，已停止叠加方案');
        b[k] = (b[k] || 0) - bill[k];
      }
      return b;
    }
    const addCost = (b, k, n) => {
      if (n > 0) b[k] = (b[k] || 0) + n;
    };
    function price(p, m, to, opt, material = {}, path = []) {
      const spend = { ...material },
        steps = [],
        xp = D.xp[p.shop],
        candy = D.xpCandy[p.shop];
      const hasBag = !p.link || m.side === p.link.side;
      const left = (k) => (p.wallet[k] || 0) - (spend[k] || 0);
      if (Object.keys(spend).some((k) => left(k) < 0)) return null;
      if ((to.r > m.r && !p.unlocked) || ((to.r > m.r || to.lv > m.lv) && to.lv > m.cap)) return null;
      let needXP = 0,
        missing = 0,
        stones = 0,
        gemValue = 0;
      const phases = [];
      for (let i = m.r; i <= to.r; i++) {
        const start = i === m.r ? m.lv : 5,
          end = i === to.r ? to.lv : 100;
        if (start < end) {
          const cost = xp[i].slice(start, end);
          if (i === m.r) cost[0] = Math.max(0, cost[0] - m.xp);
          const amount = cost.reduce((a, b) => a + b, 0);
          needXP += amount;
          phases.push({ rank: i, start, end, cost, xp: amount, candies: {}, rare: 0 });
        }
      }
      const canFeed = hasBag && opt.candy !== false;
      // Spend level candies on the most expensive final levels across all resets.
      if (canFeed)
        while (left('rare-candy') > 0) {
          let phase = null,
            max = 0;
          for (const q of phases) {
            const cost = q.cost.at(-1);
            if (cost > max) {
              phase = q;
              max = cost;
            }
          }
          if (!phase) break;
          const stockXP = Object.keys(candy).reduce((total, k) => total + candy[k] * left(k), 0);
          if (
            phase.start === phase.end - phase.rare - 1 &&
            Object.keys(candy).some((k) => left(k) > 0 && candy[k] >= max && candy[k] <= Math.max(1200, max * 1.1))
          )
            break;
          if (
            opt.mode === 'save' &&
            phases.reduce((total, one) => total + one.xp, 0) <= stockXP &&
            phases.length === 1
          )
            break;
          phase.xp -= phase.cost.pop();
          phase.rare++;
          addCost(spend, 'rare-candy', 1);
        }
      for (let i = m.r; i <= to.r; i++) {
        if (i > m.r) {
          const kinds = facts[to.id].rank.slice(),
            pay = {};
          let rest = i;
          // With two usable gem types, use the more plentiful half first.
          while (rest > 0) {
            kinds.sort((a, b) => left(b) - left(a));
            if (left(kinds[0]) <= 0) return null;
            addCost(pay, kinds[0], 1);
            addCost(spend, kinds[0], 1);
            rest--;
            stones++;
            gemValue += D.gemPrices[Number(kinds[0].split(':')[1])];
          }
          steps.push({ rank: i, pay });
        }
        const q = phases.find((x) => x.rank === i);
        if (!q) continue;
        let rem = q.xp;
        if (canFeed && rem) {
          const order = Object.keys(candy).sort((a, b) => candy[b] - candy[a]);
          for (const k of order) {
            const used = Math.min(left(k), Math.floor(rem / candy[k]));
            if (used > 0) {
              rem -= used * candy[k];
              addCost(q.candies, k, used);
              addCost(spend, k, used);
            }
          }
          const extra = order.reverse().find((k) => left(k) > 0 && candy[k] >= rem);
          if (extra && rem > 0 && (q.rare === 0 || candy[extra] - rem < xp[i][q.end - q.rare])) {
            addCost(q.candies, extra, 1);
            addCost(spend, extra, 1);
            rem = 0;
          }
        }
        missing += rem;
        steps.push({ rank: i, start: q.start, end: q.end, rare: q.rare, candies: q.candies, missing: rem });
      }
      if (opt.stock && missing) return null;
      // Benchmark the gems already owned against their shop price. This does not assume a purchase.
      const gemCost = opt.mode === 'max' ? stones : gemValue / D.gemPrices[0];
      const weight = 1 + gemCost + missing / 15000000 + needXP / 30000000 + Object.keys(material).length * 1.2;
      const boost = {};
      if (m.sh && path.length) {
        const next = register(p, path);
        for (const k of regions) if (next.bonus[k] > p.bonus[k]) boost[k] = next.bonus[k];
      }
      return { from: m, to, spend, steps, missing, needXP, path, stones, gemValue, weight, boost };
    }
    function changes(p, m, opt) {
      const variants = [{ m, path: [], bill: {} }];
      if (opt.evo === false) return variants;
      const owns = (id) =>
        p.mons.some((x) => x.id === id && x.sh === m.sh && x.side === m.side) ||
        p.others.some(([i, s, g]) => i === id && s === m.sh && g === m.side);
      for (const v of variants) {
        if (v.path.length >= 3) continue;
        const add = (id, key, level, kind, party) => {
          if (owns(id) || (key && (v.bill[key] || 0) >= (p.wallet[key] || 0))) return;
          const bill = { ...v.bill };
          if (key) addCost(bill, key, 1);
          variants.push({
            m: { ...v.m, id, lv: Math.max(v.m.lv, level || 1) },
            bill,
            path: [...v.path, { id, key, level, kind, party }],
          });
        };
        const lines = D.evo[v.m.id] || [];
        // 不假设天气、手势或多分支进化。需要同队的进化，先核实伙伴和升级空间。
        if (!m.r)
          for (const e of lines) {
            if (e.party && (v.m.lv >= v.m.cap || !p.mons.some((x) => x.id === e.party && x.side === v.m.side)))
              continue;
            if (e.flip || e.wx || (e.time && (e.time === 'night') !== p.night)) continue;
            if ((e.lv && lines.filter((a) => a.lv).length !== 1) || (e.need && p.link && p.link.side !== m.side))
              continue;
            if ([265, 236, 290, 677, 664, 665, 412, 41201, 41202].includes(v.m.id)) continue;
            add(e.id, e.need, e.party ? Math.max(e.lv || 1, v.m.lv + 1) : e.lv, 'evo', e.party);
          }
        for (const [key, o] of Object.entries(D.stones)) {
          if (v.m.id !== o.base || (p.link && (p.link.to === o.reg) !== (m.side === 'to'))) continue;
          add(o.id, (m.sh ? 's.' : 'g.') + key, null, 'mega');
        }
      }
      return variants;
    }
    function choices(p, m, opt = {}) {
      const list = [];
      if (opt.mode === 'free' || (opt.shiny === 'only' && !m.sh)) return list;
      const max = opt.rank === false ? m.r : Math.min(5, Math.max(m.r, opt.rankLimit ?? 5));
      for (const variant of changes(p, m, opt)) {
        const v = variant.m;
        // 升阶会锁定常规进化。长期计划保留这些分支，Mega 另算，可保留阶数。
        const protect = opt.mode === 'long' && !m.r && D.evo[v.id]?.length;
        for (let r = m.r; r <= (protect ? 0 : max); r++) {
          if (r === m.r && opt.stock && m.lv < m.cap) {
            let lo = m.lv + 1,
              hi = m.cap,
              possible = null;
            while (lo <= hi) {
              const lv = (lo + hi) >> 1;
              const a = price(p, m, { ...v, r, lv, xp: 0 }, opt, variant.bill, variant.path);
              if (a) {
                possible = a;
                lo = lv + 1;
              } else hi = lv - 1;
            }
            if (possible && possible.to.lv >= v.lv && possible.to.lv !== 100) list.push(possible);
          }
          const levels = unique([
            ...(r === m.r && variant.path.length ? [v.lv] : []),
            ...(r === m.r && m.cap < 100 ? [m.cap] : []),
            100,
          ]);
          for (const lv of levels) {
            if (lv < v.lv || (!variant.path.length && lv === m.lv && r === m.r)) continue;
            const a = price(
              p,
              m,
              { ...v, r, lv, xp: lv === m.lv && r === m.r ? m.xp : 0 },
              opt,
              variant.bill,
              variant.path,
            );
            if (a) list.push(a);
          }
        }
      }
      return list;
    }
    Object.assign(api, { choices, debit });
    const precision = (opt) =>
      opt.quality === 'deep'
        ? { probe: 24, bench: 18, refine: 6, short: 20, full: 300, try: 4 }
        : opt.quality === 'fast'
          ? { probe: 6, bench: 5, refine: 2, short: 5, full: 64, try: 1 }
          : { probe: 12, bench: 10, refine: 4, short: 10, full: 144, try: 2 };
    function scoreUnit(ar, m) {
      const u = ar.ally(m);
      if (ar.stages[0].foes.length === 1) {
        const st = ar.stages[0],
          enemy = st.foes[0],
          off = ar.pair(u, enemy),
          back = ar.pair(enemy, u);
        const factor = st.mul;
        const dur = u.hp / Math.max(1, factor * (back.hit * 0.28 + (back.counter?.raw || 0) * 0.22));
        const moves = [...off.status.map((q) => q.fx), off.best?.m.fx];
        const dot = moves.some(
          (x) =>
            (x === 'burn' && !enemy.data.types.includes('fire')) ||
            (x === 'poison' && !enemy.data.types.some((y) => ['steel', 'poison'].includes(y))),
        );
        const stuns = moves.some((x) => x==='sleep' || (x==='freeze'&&!enemy.data.types.includes('ice')) ||
          (x==='paralysis'&&!(D.electricImmune&&enemy.data.types.includes('electric'))));
        const extra = (stuns ? 0.033 : 0) + (dot ? 0.06 : 0);
        const damage = off.hit / Math.max(1, enemy.hp);
        return [
          damage * (0.7 + Math.min(22, dur)) ** 0.86 + extra,
          damage * (0.7 + Math.min(16, dur)) ** 0.35 + extra * 0.15,
          damage * Math.min(45, dur) ** 1.25 + extra * 1.5,
          damage + extra * 0.5,
        ];
      }
      let value = 0,
        last = 0;
      const scores = [];
      for (const st of ar.stages) {
        const x = st.foes.map((d) => clamp(ar.previewDuel(u, d) - Math.log2(st.mul), -5, 6));
        const gain = x.reduce((s, v) => s + Math.max(0, v + 1) ** 1.45, 0) / x.length;
        scores.push(...x);
        value += gain * Math.max(0.25, st.mul);
        last = gain;
      }
      return [value + last * 1.8, last + value * 0.08, value, Math.max(...scores) + value * 0.12, scores];
    }
    const bestFirst = (a, b) => b.win - a.win || b.progress - a.progress;
    // 不以更快落败换取更少的行动。接近的胜率下，只有明显节省行动才建议留空。
    function compareSizes(results, current) {
      const sorted = results.filter(x => x.n).sort((a,b) =>
        b.win - a.win || (a.win ? a.actions - b.actions : bestFirst(a,b)));
      const full = sorted.find(x => x.team.length === 6);
      const short = sorted.find(x => x.team.length < 6);
      if (!full || !short) return { best: sorted[0] };
      const margin = 1.96 * Math.sqrt(full.win*(1-full.win)/full.n + short.win*(1-short.win)/short.n);
      const prefer = short.win > 0 && short.win >= full.win &&
        (current?.win > full.win || short.win - full.win > margin || short.actions <= full.actions * 0.95);
      return prefer ? { best: short, other: full } : { best: full, other: short };
    }

    function search(p, f, opt, ar = makeArena(p, f)) {
      const q = precision(opt),
        isLeague = f.tag === 'league';
      const pool = p.mons.filter((m) => m.side === f.side);
      const take = (arr, first = []) => {
        const t = first.slice();
        for (const m of arr) {
          if (t.length >= 6) break;
          if (m && m.side === f.side && t.every((x) => compatible(x, m))) t.push(m);
        }
        return t;
      };
      const currentTeam = take(f.team.map((i) => p.mons[i]));
      const current = { ...ar.simulate(currentTeam, q.full), team: currentTeam };
      const candidates = pool.map((m) => ({ m, v: scoreUnit(ar, m) }));
      const orders = Array.from({ length: 4 }, (_, i) =>
        candidates
          .slice()
          .sort((a, b) => b.v[i] - a.v[i])
          .map((x) => x.m),
      );
      if (isLeague && pool.length) {
        const n = candidates[0].v[4].length;
        for (const balance of [0.25, 0.8]) {
          const team = [],
            highest = Array(n).fill(-4);
          for (let j = 0; j < 6; j++) {
            let choice = null,
              value = -Infinity;
            for (const c of candidates) {
              if (!team.every((m) => compatible(c.m, m))) continue;
              const gain =
                c.v[4].reduce((s, x, k) => s + Math.max(0, x - highest[k]) * (k >= n - 6 ? 4 : 1), 0) +
                balance * c.v[0];
              if (gain > value) {
                choice = c;
                value = gain;
              }
            }
            if (!choice) break;
            team.push(choice.m);
            for (let k = 0; k < n; k++) highest[k] = Math.max(highest[k], choice.v[4][k]);
          }
          orders.push(team);
        }
      }
      const seen = new Set(),
        runs = [];
      function submit(team) {
        const stamp = team.map((m) => m.u).join(',');
        if (seen.has(stamp) || !team.length) return;
        seen.add(stamp);
        runs.push({ team, ...ar.simulate(team, q.probe) });
      }
      for (const ord of orders) submit(take(ord));
      submit(currentTeam);
      if (currentTeam.length < 6) submit(take(orders[0], currentTeam));
      const bench = unique(orders.slice(0, 4).flatMap((o) => o.slice(0, 6 + q.bench)));
      const rounds = opt.quality === 'deep' ? 3 : 2;
      for (let round = 0; round < rounds; round++) {
        const front = runs.sort(bestFirst)[0];
        if (!front || (front.win === 1 && round > 0)) break;
        let tried = 0;
        for (const m of bench) {
          if (front.team.includes(m)) continue;
          const variants = [];
          for (let j = 0; j < front.team.length; j++) {
            const team = front.team.slice();
            team[j] = m;
            if (valid(f, team)) variants.push(team);
          }
          if (variants.length) {
            submit(variants[(tried + round * 3) % variants.length]);
            if (++tried >= q.bench) break;
          }
        }
        if (round === 0 && front.team.length >= 2) {
          submit(front.team.slice().reverse());
          for (let i = 0; i < Math.min(q.bench, 6); i++) submit(take(orders[0].filter((m) => m !== front.team[i])));
        }
      }
      const finals = runs
        .sort(bestFirst)
        .slice(0, q.refine)
        .map(({ team }) => ({ team, ...ar.simulate(team, q.full) }));
      // 先独立选满编，避免少人队在初筛时挤掉原有的六人方案。
      const fullProbe = runs.find(x => x.team.length === 6);
      if (fullProbe && !finals.some(x => x.team.length === 6))
        finals.push(record(ar, fullProbe.team, q.full));
      const ranked = [current, ...finals].filter(x=>x.n).sort(bestFirst);
      const anchor = ranked.find(x=>x.team.length===6) || ranked[0];
      if (!anchor) return { ...current, current };
      const short = [], tried = new Set();
      function probe(team) {
        if (!team.length || team.length >= 6) return;
        const id = team.map(m=>m.u).join(',');
        if (tried.has(id)) return;
        tried.add(id);
        short.push(record(ar, team, q.probe));
      }
      const base = anchor.team;
      // 单关枚举基准队的全部非空子集，并考虑其他排序中的高输出成员。
      // 批量规划减少组合数，保留逐个撤下和不同人数的候选。
      if (opt.single) {
        for (let mask=1; mask<(1<<base.length)-1; mask++)
          probe(base.filter((_,i)=>mask & (1<<i)));
      } else {
        for (let i=0;i<base.length;i++) probe(base.filter((_,j)=>j!==i));
      }
      for (const order of (opt.single ? orders : orders.slice(0,1))) {
        const team = take(order);
        for (let size=1;size<=Math.min(5,team.length);size++) probe(team.slice(0,size));
      }
      const bySpeed = (a,b) => b.win-a.win || (a.win ? a.actions-b.actions : bestFirst(a,b));
      const picks = short.sort(bySpeed).slice(0,opt.single ? q.refine : 1);
      const choices = [...ranked, ...picks.map(x=>record(ar,x.team,q.full))];
      const {best,other} = compareSizes(choices,current);
      return { ...best, current, alternate: other?.team };
    }
    api.best = search;
    // First search within the actual box. A candidate only gets credit over a team
    // that could be fielded now, including the same lineup before training it.
    const record = (ar, team, n) => ({ team, ...ar.simulate(team, n) });

    function tryTeams(f, old, to, scores, extra) {
      const fixed = old.filter((m) => compatible(m, to));
      const assemble = (team) => {
        for (const m of extra) {
          if (team.length === 6) break;
          if (team.every((x) => compatible(x, m))) team.push(m);
        }
        return team;
      };
      if (fixed.length < 6) {
        const i = old.findIndex((m) => !compatible(m, to));
        const group = fixed.slice();
        group.splice(i < 0 ? group.length : i, 0, to);
        return group.length < 6 ? [group, assemble(group.slice())] : [group];
      }
      const drops = old.map((m, i) => ({ m, i, v: scores.get(m)[0] })).sort((a, b) => a.v - b.v);
      return drops.slice(0, f.tag === 'league' ? 3 : 2).map((d) => old.map((x, i) => (i === d.i ? to : x)));
    }
    function screen(p, row, options, q, available) {
      const { f, after } = row;
      if (after.win >= options.threshold || !after.team.length) return [];
      const ar = makeArena(p, f),
        scores = new Map();
      const power = (m) => {
        if (!scores.has(m)) scores.set(m, scoreUnit(ar, m));
        return scores.get(m);
      };
      const lineup = after.team,
        inTeam = new Set(lineup.map((m) => m.u)),
        all = lineup.map((m) => power(m)[0]);
      const floor = Math.min(...all),
        scale = Math.max(0.001, Math.max(...all));
      const top = [],
        buckets = new Map();
      for (const a of available) {
        const { from, to } = a;
        if (
          to.id !== from.id &&
          p.targets.some((t) => t.required === from.id) &&
          !p.mons.some((m) => m.u !== from.u && m.id === from.id)
        )
          continue;
        if (to.side !== f.side || to.r > Math.max(f.t, from.r)) continue;
        const b = power(to)[0];
        const existing = inTeam.has(from.u);
        const cost = existing ? power(from)[0] : floor;
        const gain = (b - cost) / scale;
        if (!existing && b < floor * 0.5) continue;
        const val =
          (gain + (b / scale) * 0.34 + (existing ? 0.18 : 0)) /
          (options.mode === 'save' ? Math.sqrt(a.weight) : options.mode === 'long' ? a.weight ** 0.12 : 1);
        const pick = { a, val };
        const prev = buckets.get(to.u);
        if (!prev || val > prev.val) buckets.set(to.u, pick);
        top.push(pick);
      }
      const byVal = (x, y) => y.val - x.val;
      const ordered = [...buckets.values()].sort(byVal);
      const prefer = options.shiny === 'prefer';
      // Reserve additional simulation slots. A low-level shiny copy must get a chance
      // even if the ordinary copy already appears in a strong current team.
      const selections = unique([
        ...ordered.slice(0, q.short),
        ...(prefer ? ordered.filter((v) => v.a.to.sh).slice(0, q.try + 1) : []),
      ]);
      if (options.mode === 'long' && options.road !== false && options.merit) {
        const priority = ordered.filter((c) => longMerit(c.a.to, options) >= 0.8 && !selections.includes(c));
        if (priority.length) selections.push(priority[0]);
      }
      const ids = new Set(selections.map((c) => c.a.from.u));
      for (const o of top.sort(byVal)) {
        if (selections.length >= q.short * 1.7) break;
        if (ids.has(o.a.from.u) && !selections.includes(o)) selections.push(o);
      }
      const extra = p.mons
        .filter((m) => m.side === f.side && !inTeam.has(m.u))
        .sort((a, b) => power(b)[0] - power(a)[0])
        .slice(0, 16);
      const results = [];
      for (const { a } of selections) {
        const sim = Object.keys(a.boost).length ? makeArena({ ...p, bonus: { ...p.bonus, ...a.boost } }, f) : ar;
        const tests = tryTeams(f, lineup, a.to, scores, extra)
          .filter((t) => valid(f, t))
          .map((team) => record(sim, team, q.probe));
        if (tests.length) results.push({ a, sim, peak: tests.sort(bestFirst)[0] });
      }
      results.sort((x, y) => bestFirst(x.peak, y.peak) || x.a.weight - y.a.weight);
      const finals = unique([
        ...results.slice(0, q.try + 1),
        ...results.filter((x) => inTeam.has(x.a.from.u)).slice(0, q.try),
        ...(prefer ? results.filter((x) => x.a.to.sh).slice(0, q.try) : []),
        ...results.filter((x) => longMerit(x.a.to, options) >= 0.8).slice(0, 1),
      ]);
      const checked = [];
      for (const { a, peak, sim } of finals) {
        const beforeTeam = peak.team.map((m) => (m.u === a.from.u ? a.from : m));
        const prior = valid(f, beforeTeam) ? record(ar, beforeTeam, q.full) : null;
        const held = record(sim, peak.team, q.full);
        checked.push({ a, prior, held });
      }
      return checked;
    }
    function register(p, path) {
      const owned = new Set(p.shinyIds);
      for (const step of path) {
        owned.add(step.id);
        owned.add(facts[step.id].root);
      }
      return { ...shinyBook(owned), shinyIds: [...owned] };
    }
    function upgraded(p, a) {
      const book = a.to.sh && a.path.length ? register(p, a.path) : {};
      return {
        ...p,
        ...book,
        wallet: debit(p.wallet, a.spend),
        mons: p.mons.map((x) => (x.u === a.from.u ? a.to : x)),
      };
    }
    api.preview = upgraded;

    function pickValue(delta, options) {
      const gain = delta.wins * 4 + delta.winGain * 1.6 + delta.damage * 0.44;
      const weight = delta.action.weight;
      if (options.mode === 'save') return gain / weight;
      if (options.mode === 'long') {
        const reach = delta.cover * 0.22 + delta.high * 0.18 + delta.reuse * 0.38;
        return (gain + reach + delta.futureWins * 0.8) / weight ** 0.22;
      }
      return gain / weight ** 0.18;
    }
    function diff(row, now) {
      return {
        key: row.f.key,
        before: row.after.win,
        after: now.win,
        fromProgress: row.after.progress,
        progress: now.progress,
      };
    }
    function judge(old, newer, threshold) {
      const gained = [],
        lost = [],
        impact = [],
        futureGained = [],
        futureLost = [],
        futureImpact = [];
      const current = new Map(),
        helped = new Set();
      let winGain = 0,
        damage = 0,
        cover = 0,
        high = 0,
        reuse = 0;
      old.forEach((r, i) => {
        const x = newer[i],
          d = diff(r, x),
          win = d.after - d.before,
          pct = d.progress - d.fromProgress;
        const parent = r.f.parent,
          gate = current.get(parent);
        if (!parent) current.set(d.key, d);
        const before = d.before >= threshold && (!gate || gate.before >= threshold);
        const after = d.after >= threshold && (!gate || gate.after >= threshold);
        if (!before && after) (parent ? futureGained : gained).push(d.key);
        if (before && !after) (parent ? futureLost : lost).push(d.key);
        if (Math.abs(win) > 0.00001 || Math.abs(pct) > 0.001 || before !== after)
          (parent ? futureImpact : impact).push(d);
        if (!before || !after) {
          // A forecast behind a presently blocked tier gets partial credit for progress,
          // and cannot be counted as cleared until the prerequisite also passes.
          const share = gate && gate.after < threshold ? 0.45 : 1;
          winGain += win * share;
          damage += pct * share;
          if (win >= 0.035 || pct >= 0.03) {
            if (parent && helped.has(parent)) reuse += share;
            if (!parent) helped.add(d.key);
            cover += share;
            if (r.f.t >= 3) high += share;
          }
        }
      });
      const futureWins = futureGained.length - futureLost.length;
      return {
        wins: gained.length - lost.length + futureWins,
        winGain,
        damage,
        cover,
        high,
        reuse,
        gained,
        lost,
        impact,
        futureGained,
        futureLost,
        futureImpact,
        futureWins,
      };
    }
    function longMerit(m, opt) {
      return opt.mode === 'long' && opt.road !== false && opt.merit ? opt.merit[m.id] || 0 : 0;
    }
    function orderedIdeas(ideas, opt) {
      ideas.sort((a, b) => b.value - a.value || a.action.weight - b.action.weight);
      const first = ideas[0];
      if (opt.shiny === 'prefer' && first?.value > 0 && !first.action.to.sh) {
        // Preference is applied to the cost-adjusted benefit, never to simulated odds.
        const favorite = ideas.findIndex(
          (x) => x.action.to.sh && x.value >= first.value * 0.85 && x.wins >= first.wins,
        );
        if (favorite > 0) ideas.unshift(...ideas.splice(favorite, 1));
      }
      // 只在相近的可行方案中排序，不把全图鉴胜率叠加到实际试算中。
      const lead = ideas[0];
      if (
        opt.mode === 'long' &&
        opt.road !== false &&
        opt.merit &&
        lead?.value > 0 &&
        lead.value >= first.value * 0.9
      ) {
        let pick = 0,
          score = -Infinity;
        for (const [i, x] of ideas.entries()) {
          if (
            x.value < first.value * 0.9 ||
            x.wins < lead.wins ||
            x.gained.length < lead.gained.length ||
            x.futureWins < lead.futureWins ||
            (opt.shiny === 'prefer' && lead.action.to.sh && !x.action.to.sh)
          )
            continue;
          const adjusted = x.value * (1 + 0.12 * longMerit(x.action.to, opt));
          if (adjusted > score) {
            pick = i;
            score = adjusted;
          }
        }
        if (pick > 0) ideas.unshift(...ideas.splice(pick, 1));
      }
      return ideas;
    }
    function collect(rows, scans, opt) {
      const table = new Map();
      for (let i = 0; i < rows.length; i++)
        for (const v of scans[i]) {
          const a = v.a;
          if (!table.has(a)) table.set(a, new Map());
          if (bestFirst(v.held, rows[i].after) < 0) table.get(a).set(i, v.held);
        }
      const list = [];
      for (const [action, proposal] of table) {
        if (!proposal.size) continue;
        const score = judge(
          rows,
          rows.map((r, i) => proposal.get(i) || r.after),
          opt.threshold,
        );
        const rec = { action, proposal, ...score };
        rec.value = pickValue(rec, opt);
        list.push(rec);
      }
      return orderedIdeas(list, opt);
    }
    function evaluate(p, rows, idea, options) {
      const a = idea.action,
        q = precision(options),
        next = upgraded(p, a);
      const changed = rows.map((row, i) => {
        const { f, after } = row;
        const teams = [],
          trained = after.team.some((m) => m.u === a.from.u || (m.sh && a.boost[facts[m.id].reg]));
        const rec = idea.proposal.get(i);
        if (!trained && !rec) return after;
        const ar = makeArena(next, f);
        if (rec) teams.push(rec);
        if (!trained) teams.push(after);
        else {
          const keep = after.team.map((x) => next.mons[x.u]);
          if (valid(f, keep)) teams.push(record(ar, keep, q.full));
          const best = teams.slice().sort(bestFirst)[0];
          if (
            !best ||
            (best.win < after.win && after.win >= options.threshold && best.win < options.threshold) ||
            (a.path.length && bestFirst(best, after) > 0)
          ) {
            const fresh = search(next, f, options, ar);
            teams.push(fresh);
          }
        }
        return teams.sort(bestFirst)[0];
      });
      const result = { action: a, next, changed, ...judge(rows, changed, options.threshold) };
      result.value = pickValue(result, options);
      return result;
    }
    function agenda(p, opt) {
      if (opt.mode !== 'long') return p.targets;
      // 普通捕获战与精英Ⅰ阶强度相同。捕获前不把后续精英计入达标收益。
      const forecast = p.targets
        .filter((f) => !f.mcap && f.t < 5)
        .map((f) => ({ ...f, t: f.t + 1, parent: f.key, key: f.tag + ':' + f.id + '/' + (f.t + 1) }));
      if (opt.scope !== 'regular' && D.chroma)
        for (const f of p.targets) {
          if (f.tag !== 'zone' || f.t !== 5 || f.chroma || !D.chroma.knobs[f.foe]) continue;
          if (f.cxDone === 2) continue;
          const chroma = D.directChroma || f.mega || f.drive || f.cxDone ? 2 : 1;
          forecast.push({ ...f, chroma, parent: f.key, key: 'zone:' + f.id + '/cx' + chroma });
        }
      return [...p.targets, ...forecast];
    }
    api.agenda = agenda;
    function describeStep(a, delta) {
      const { impact, gained, lost, futureGained, futureLost, futureImpact } = delta;
      return { ...a, impact, gained, lost, futureGained, futureLost, futureImpact };
    }
    async function plan(p, options = {}, notify = () => {}) {
      const opt = { threshold: 0.5, mode: 'long', shiny: 'prefer', limit: 4, ...options };
      const q = precision(opt),
        limit = opt.mode === 'free' ? 0 : clamp(+opt.limit || 4, 1, 10);
      const rows = [],
        steps = [],
        alternatives = [];
      const baseline = p,
        history = [];
      const tell = async (phase, i, n, round, f) => notify({ phase, i, n, round, limit, key: f?.key });
      const tasks = agenda(p, opt);
      for (const f of tasks) {
        await tell('box', rows.length, tasks.length, 0, f);
        const best = search(p, f, opt);
        const { current, alternate, ...before } = best;
        rows.push({ f, current, alternate, initial: before, before, after: before });
      }
      const visited = new Set();
      for (let k = 0; k < limit; k++) {
        if (rows.every((x) => x.after.win >= opt.threshold)) break;
        const rankLimit = Math.min(5, Math.max(...rows.filter((x) => x.after.win < opt.threshold).map((x) => x.f.t)));
        const available = p.mons
          .flatMap((m) => choices(p, m, { ...opt, rankLimit }))
          .filter((a) => !visited.has(a.from.u + ':' + a.to.id + ':' + a.to.r + ':' + a.to.lv));
        if (!available.length) break;
        const scans = [];
        for (const row of rows) {
          await tell('train', scans.length, rows.length, k + 1, row.f);
          const scan = screen(p, row, opt, q, available);
          for (const v of scan)
            if (v.prior && bestFirst(v.prior, row.after) < 0) {
              row.after = v.prior;
              if (!k) row.before = v.prior;
            }
          scans.push(scan);
        }
        const ranked = collect(rows, scans, opt);
        if (!ranked.length) break;
        const selected = unique([
            ...ranked.slice(0, q.refine + 1),
            ...(opt.shiny === 'prefer' ? ranked.filter((x) => x.action.to.sh).slice(0, 2) : []),
          ]),
          checked = [];
        for (const idea of selected) {
          await tell('validate', checked.length, selected.length, k + 1);
          const res = evaluate(p, rows, idea, opt);
          checked.push(res);
        }
        const candidates = orderedIdeas(
          checked.filter(
            (r) =>
              r.wins >= 0 &&
              !r.lost.length &&
              !r.futureLost.length &&
              (r.wins || r.winGain >= 0.045 || r.damage >= 0.035),
          ),
          opt,
        );
        if (!k) for (const alt of candidates.slice(0, 5)) alternatives.push(describeStep(alt.action, alt));
        const chosen = candidates[0];
        if (!chosen) break;
        const { action, next, changed } = chosen;
        steps.push(describeStep(action, chosen));
        history.push(changed);
        p = next;
        rows.forEach((row, i) => (row.after = changed[i]));
        visited.add(action.from.u + ':' + action.to.id + ':' + action.to.r + ':' + action.to.lv);
      }
      const result = await review(baseline, rows, history, steps, alternatives, opt, tell);
      await tell('done', 1, 1, result.steps.length);
      return result;
    }
    api.plan = plan;
    // 首胜、捕获的战斗参数相同，保留两条进度，但只试算、计入培养收益一次。
    const matchup = f => [f.tag, f.id, f.foe, f.chroma ? 'cx' : f.t, f.night].join('/');
    async function scan(p, tasks, notify = () => {}) {
      const tested = new Map(), rows = [];
      for (const f of tasks) {
        const key = matchup(f);
        if (!tested.has(key)) {
          // 单关比较不受前置关的胜率影响，展示时仍保留前置关系。
          const result = await plan({ ...p, targets: [{ ...f, parent: '' }] }, {
            mode: 'free', quality: 'normal', single: true, road: false, repeats: f.now ? 1280 : 640,
          });
          const {current, before} = result.rows[0];
          tested.set(key, { current, before });
        }
        const row = {f, ...tested.get(key)};
        rows.push(row);
        await notify({ phase: 'scan', i: rows.length, n: tasks.length, row });
      }
      return rows;
    }
    api.scan = scan;
    // 针对未通关的对局逐只试练。候选来自图鉴，排序不读固定榜、预设队伍或满图鉴分数。
    async function prioritize(p, rows, choices, notify = () => {}) {
      const targets = new Map(), tally = new Map();
      for (const row of rows) {
        const key = matchup(row.f);
        if (!targets.has(key) || row.f.now) targets.set(key, row);
      }
      const todo = [...targets.values()].filter(x => x.before.n && x.before.win < 0.95);
      const pool = choices.map(c => {
        const m = p.mons[c.from], reg = m?.reg || facts[c.id].reg;
        const side = m?.side || (!p.link ? 'all' : reg === p.link.to ? 'to' : 'from');
        const unit = { ...m, u: m?.u ?? p.mons.length + c.id, reg, side, id: c.id, r: 5, lv: 100, sh: c.sh };
        return { c, unit };
      });
      for (const [i, { f, before }] of todo.entries()) {
        const ar = makeArena(p, f), team = before.team;
        const roster = team.map(m => ({ m, v: scoreUnit(ar, m)[0] })).sort((a,b) => a.v-b.v);
        const groups = [[], []], selected = new Set();
        for (const {c, unit} of pool) {
          if (unit.side !== f.side || (c.from < 0 && (c.id === f.foe || c.id === f.required))) continue;
          const entry = { c, unit, v: scoreUnit(ar, unit) };
          groups[+c.waiting].push(entry);
          if (team.some(m => m.u === c.from && m.id === c.id)) selected.add(entry);
        }
        // 分开筛选已有和缺少的成员，防止稀有或尚未入手的形态挤掉直接可练的选择。
        for (const group of groups) for (let k = 0; k < 4; k++) {
          group.sort((a,b) => b.v[k] - a.v[k] || a.c.id - b.c.id);
          for (const entry of group.slice(0, k ? 1 : 5)) selected.add(entry);
        }
        const finalists = [[], []];
        for (const {c, unit} of selected) {
          // 进化本体、传说、Mega、同种和互斥形态占用的旧位置都要腾出。
          const keep = team.filter(m => compatible(unit,m));
          const cuts = keep.length < 6 ? [null] : roster.slice(0,2).map(x => x.m);
          let best;
          for (const cut of cuts) {
            const rest = keep.filter(m => m !== cut);
            const at = team.findIndex(m => !rest.includes(m));
            const line = rest.slice();
            line.splice(at < 0 ? line.length : at, 0, unit);
            if (!valid(f,line)) continue;
            const probe = ar.simulate(line, 32, 911000);
            if (!best || bestFirst(probe,best)<0) best = {...probe, line, c, unit};
          }
          if (best && best.win > before.win + 0.025) finalists[+c.waiting].push(best);
        }
        // 用未参与初筛的同一批随机数复算。换队本身能做到的提升不归功于升阶。
        const n = 384, check = line => ar.simulate(line, n, 1281000).win;
        const base = check(team);
        for (const group of finalists) for (const {c,unit,line} of group.sort(bestFirst).slice(0,4)) {
          const probe = check(line);
          if (probe < base + 0.06) continue;
          const prior = p.mons[c.from];
          const alt = prior ? line.map(m => m === unit ? prior : m) : [];
          const free = prior && valid(f,alt) ? check(alt) : 0;
          const ref = Math.max(base,free);
          if (probe-ref < Math.max(0.06, 1.96 * Math.sqrt((probe*(1-probe)+ref*(1-ref))/n))) continue;
          // 最终展示和未通关页使用相同的基准与样本数。单独检查换上未培养成员也能取得的胜率。
          const replay = t => ar.simulate(t,before.n,750000).win;
          const win = replay(line);
          const gain = win - Math.max(before.win, free > base ? replay(alt) : 0);
          if (gain < 0.06) continue;
          if (!tally.has(c.id)) tally.set(c.id,{ ...c, gains:[] });
          const x = tally.get(c.id);
          x.gains.push({key:f.key, now:f.now, win, base:before.win, gain, team:line.map(m=>m===unit?-1:m.u)});
        }
        await notify({phase:'rank',i:i+1,n:todo.length});
      }
      // 每组内逐次扣掉前面已覆盖的提升，同一只素材的互斥进化只取一个。
      const result = [];
      for (const waiting of [false,true]) {
        const covered = new Map(), used = new Set();
        const pool = [...tally.values()].filter(x => x.waiting === waiting);
        while (pool.length) {
          let best;
          for (const x of pool) {
            if (used.has(x.from)) continue;
            const extra = x.gains.map(g => ({...g, extra:g.gain-(covered.get(g.key)||0)}))
              .filter(g => g.extra >= 0.03);
            if (!extra.length) continue;
            const score = extra.reduce((sum,g) => sum+g.extra*(g.now?1:0.5),0) * (1+0.2*(1-x.need/15));
            if (!best || score > best.score || (score === best.score && x.id < best.id))
              best = {...x,score,gains:extra};
          }
          if (!best) break;
          best.gains.sort((a,b) => +b.now - +a.now || b.extra - a.extra);
          result.push(best);
          if (best.from >= 0) used.add(best.from);
          for (const g of best.gains) covered.set(g.key,g.gain);
          pool.splice(pool.findIndex(x => x.id === best.id),1);
        }
      }
      return result;
    }
    api.prioritize = prioritize;
    function interval(win, n) {
      if (!n) return [0, 1];
      const z = 1.96,
        zn = (z * z) / n,
        d = 1 + zn,
        mid = (win + zn / 2) / d,
        half = (z / d) * Math.sqrt((win * (1 - win) + zn / 4) / n);
      return [Math.max(0, mid - half), Math.min(1, mid + half)];
    }
    api.interval = interval;
    async function review(base, rows, history, steps, alternatives, opt, tell) {
      const n = opt.repeats || precision(opt).full * 2,
        pass = (x) => x.n > 0 && x.win >= opt.threshold;
      const stages = [base];
      for (const act of steps) stages.push(upgraded(stages.at(-1), act));
      // Compare every finalist to that same lineup without any spending.
      const trials = stages.map(() => []),
        checked = [];
      for (const [i, r] of rows.entries()) {
        await tell('audit', i, rows.length, steps.length, r.f);
        const arenas = new Map(),
          memo = new Map();
        const measure = (team, p) => {
          const key = team
            .map((m) => [m.u, m.id, m.lv, m.r, m.sh ? p.bonus[facts[m.id].reg] : 0].join('-'))
            .join(',');
          if (!memo.has(key)) {
            const stamp = Object.values(p.bonus).join('/');
            if (!arenas.has(stamp)) arenas.set(stamp, makeArena(p, r.f));
            memo.set(key, { team, ...arenas.get(stamp).simulate(team, n, 750000) });
          }
          return memo.get(key);
        };
        const original = measure(r.current.team, base);
        const groups = [r.current.team, r.initial.team, r.before.team, ...history.map((stage) => stage[i].team)];
        if (r.alternate) groups.push(r.alternate);
        let alternate;
        for (const [j, p] of stages.entries()) {
          const lineups = groups.map((g) => g.map((m) => p.mons[m.u])).filter((g) => valid(r.f, g));
          const {best,other} = compareSizes(lineups.map(team=>measure(team,p)),j===0 ? original : null);
          if (j===0 && opt.single) alternate=other;
          trials[j].push(best || measure([], p));
        }
        checked.push({ f: r.f, current: original, before: trials[0][i], after: trials[0][i], alternate });
      }
      const verified = [];
      let top = 0,
        score = 0;
      for (let i = 0; i < steps.length; i++) {
        const d = judge(checked, trials[i + 1], opt.threshold);
        verified.push(describeStep(steps[i], d));
        const all = judge(
          checked.map((r) => ({ f: r.f, after: r.before })),
          trials[i + 1],
          opt.threshold,
        );
        let rank = all.wins * 100 + all.winGain + all.damage * 0.2;
        if (
          !all.lost.length &&
          !all.futureLost.length &&
          rank > score + 0.008 &&
          (all.wins || all.winGain > 0.04 || all.damage > 0.04)
        ) {
          score = rank;
          top = i + 1;
        }
        checked.forEach((r, k) => (r.after = trials[i + 1][k]));
      }
      checked.forEach((r, i) => (r.after = trials[top][i]));
      const live = checked.filter((r) => !r.f.parent),
        future = checked.filter((r) => r.f.parent);
      const current = live.filter((r) => pass(r.current)).length,
        before = live.filter((r) => pass(r.before)).length,
        after = live.filter((r) => pass(r.after)).length;
      const gained = live.filter((r) => !pass(r.before) && pass(r.after)).length;
      const parent = new Map(live.map((r) => [r.f.key, r]));
      for (const row of future) {
        const first = parent.get(row.f.parent);
        row.ready = pass(first.after);
        row.passBefore = pass(first.before) && pass(row.before);
        row.passAfter = row.ready && pass(row.after);
      }
      const futureGain = future.filter((r) => r.passAfter && !r.passBefore).length;
      return {
        bonus: stages[top].bonus,
        steps: verified.slice(0, top),
        rows: live,
        future,
        futureGain,
        alternatives: alternatives.filter((a) => !top || a.to.u !== verified[0].to.u),
        gained,
        left: stages[top].wallet,
        current,
        before,
        after,
        threshold: opt.threshold,
        n,
      };
    }

    return api;
  }

  // 全图鉴的参考阵容独立于存档。每项轮换形态先在所属挑战内平均，再对各挑战等权汇总。
  function createRoadmap(D, data, engine) {
    const { book, hints, teams, runs, tested } = data;
    const newer = D.modern ? data.revised : null;
    const names = (id) => D.mons[id].name;
    const slot = (id) =>
      D.mons[id].lg ? (D.mons[id].sp === 'mega' ? 'dual' : 'legend') : D.mons[id].sp === 'mega' ? 'mega' : 'regular';
    const flags = { regular: '常规', legend: '传说', mega: 'Mega', dual: '双占位' };
    const label = (id) => (typeof id === 'number' ? names(id) : engine.label[id] + '联盟');
    const titles = [...new Set(runs.map((r) => r[0]))].map(label);
    // 编号、日夜平均、Ⅲ阶、非异色、精英、联盟、提高至少20点的关数、是否复测、优势对局。
    const entries = newer ? [...data.candidates, newer.fairy.entry].sort((a, b) => b[1] - a[1]) : data.candidates;
    const list = entries.map(([id, score, early, plain, zone, league, ahead, reviewed, ...best]) => {
      const m = D.mons[id],
        tier = Number(m.rank[0].split(':')[1]);
      return {
        id,
        name: m.name,
        cx: (newer?.scores || data.cxScores)?.[id] ?? 0,
        score,
        early,
        plain,
        zone,
        league,
        ahead,
        reviewed,
        best: best.map((i) => titles[i]),
        slot: slot(id),
        tier,
      };
    });
    const byId = new Map(list.map((x) => [x.id, x]));
    const fights = runs.map(([id, foe, ...values]) => {
      const z = D.zones.find((x) => x.id === id);
      return {
        id,
        foe,
        title: label(foe || id),
        reg: z?.reg || id,
        when: z?.moon ? 'night' : z?.when,
        moon: z?.moon,
        mega: z?.mega,
        values,
      };
    });
    if (newer) for (const z of D.drives) fights.push({ ...z, drive: true, foe: z.id, title: label(z.id), chroma: 2 });
    function match(f, count, night) {
      const n = f.foe ? 300 : 164,
        i = ((night ? book.length - 5 : 0) + count - 6) * 2;
      const values =
        f.foe && (f.chroma || f.drive)
          ? (newer?.runs || data.cxRuns)[f.foe]
          : newer && f.mega && f.t < 5
            ? newer.tiers[f.foe + '/' + f.t]
            : f.values;
      return { team: teams[values[i]], win: values[i + 1] / n, n };
    }
    function summary(count, chroma = false) {
      const by = new Map();
      for (const f of fights) {
        if (chroma ? !f.foe : f.drive) continue;
        const prior = by.get(f.id) || [];
        for (const night of [false, true]) prior.push(match(chroma ? { ...f, chroma: 2 } : f, count, night).win);
        by.set(f.id, prior);
      }
      const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
      const rates = [...by.values()].map(mean);
      return {
        avg: mean(rates) * 100,
        total: rates.length,
        high: rates.filter((x) => x + 1e-12 >= (chroma ? 0.95 : 0.8)).length,
      };
    }
    // 只追溯游戏允许的进化边。共享图鉴编号的形态（例如两种酋雷姆）并不等于可以互转。
    const prev = new Map(),
      ancestry = new Map();
    function edge(from, to, step) {
      const a = prev.get(to) || [];
      a.push({ from, ...step });
      prev.set(to, a);
    }
    for (const [from, ls] of Object.entries(D.evo)) for (const step of ls) edge(+from, step.id, step);
    for (const [key, o] of Object.entries(D.stones)) edge(o.base, o.id, { id: o.id, mega: key, reg: o.reg });
    function paths(id) {
      if (ancestry.has(id)) return ancestry.get(id);
      const map = new Map([[id, []]]);
      for (const [to, steps] of map)
        for (const step of prev.get(to) || []) if (!map.has(step.from)) map.set(step.from, [step, ...steps]);
      ancestry.set(id, map);
      return map;
    }
    function inspect(id, p) {
      const links = paths(id);
      let shiny = null,
        normal = null,
        locked = null;
      const better = (m, x) =>
        !x ||
        links.get(m.id).length < links.get(x.id).length ||
        (links.get(m.id).length === links.get(x.id).length && (m.r > x.r || (m.r === x.r && m.lv > x.lv)));
      for (const m of p.mons) {
        const route = links.get(m.id);
        if (!route) continue;
        if (m.r && route.some((step) => !step.mega)) {
          if (m.sh && better(m, locked)) locked = m;
          continue;
        }
        if (m.sh) {
          if (better(m, shiny)) shiny = m;
        } else if (better(m, normal)) normal = m;
      }
      const path = shiny ? links.get(shiny.id) : [];
      const missing = path.map((t) => (t.mega ? 's.' + t.mega : t.need)).filter((k) => k && !p.wallet[k]);
      const r = shiny?.r || 0,
        need = 15 - (r * (r + 1)) / 2,
        done = shiny?.id === id && r === 5 && shiny.lv === 100;
      return { id, shiny, normal, locked, path, missing, done, need };
    }
    function potential(p) {
      const choices = [];
      for (const id of Object.keys(D.mons).map(Number)) {
        const s = inspect(id,p);
        if (s.done) continue;
        const source = s.shiny || (D.mons[id].lg && s.normal);
        const trained = source?.id === id && source.r === 5 && source.lv === 100;
        const m = trained ? null : source;
        const r = m?.r || 0;
        const route = m ? paths(id).get(m.id) : [];
        const missing = route.map(t => t.mega ? (m.sh ? 's.' : 'g.') + t.mega : t.need)
          .filter(k => k && !p.wallet[k]);
        const party = route.find(t => t.party && !p.mons.some(x => x.id === t.party && x.side === m.side))?.party;
        choices.push({id, from:m ? m.u : -1, sh:m ? m.sh : true, need:15-r*(r+1)/2,
          missing, party, waiting:!m || !!missing.length || !!party});
      }
      return choices;
    }
    // 成型顺序与战斗出场顺序分开。相同品级的双属性宝石可以混付。
    const priority = [103, 72481, 250, 464, 589, 609, ...book.slice(6)];
    function budget(count, p) {
      const rows = priority
        .filter((id) => book.indexOf(id) < count)
        .map((id) => ({ ...inspect(id, p), paid: {}, short: 0 }));
      const payees = new Map();
      // 为一颗宝石找位置。库存已分配时，尝试把现有收款人挪到其另一种属性。
      function place(row, seen) {
        for (const k of D.mons[row.id].rank) {
          if (seen.has(k) || !p.wallet[k]) continue;
          seen.add(k);
          if (!payees.has(k)) payees.set(k, []);
          const slot = payees.get(k);
          if (slot.length < p.wallet[k]) {
            slot.push(row);
            return true;
          }
          for (let i = 0; i < slot.length; i++) {
            if (place(slot[i], seen)) {
              slot[i] = row;
              return true;
            }
          }
        }
        return false;
      }
      let need = 0,
        short = 0,
        cost = 0;
      for (const r of rows) {
        need += r.need;
        for (let n = 0; n < r.need; n++)
          if (!place(r, new Set())) {
            r.short = r.need - n;
            break;
          }
        short += r.short;
        cost += r.short * D.gemPrices[byId.get(r.id).tier];
      }
      for (const [key, assigned] of payees) for (const r of assigned) r.paid[key] = (r.paid[key] || 0) + 1;
      return { rows, need, used: need - short, short, cost };
    }
    // 与同位置的单只基准比较，再给实测阵容成员留优先权。只用于同档选材，不参与战斗数值。
    const best = {},
      merit = {};
    for (const x of list) best[x.slot] = Math.max(best[x.slot] || 0, x.score);
    for (const x of list) {
      const i = priority.indexOf(x.id);
      const role = i < 0 ? 0 : i < 6 ? 1 : i < 8 ? 0.96 : 0.84;
      const solo = (Math.max(0, x.score) / Math.max(1, best[x.slot])) * (x.reviewed ? 0.8 : 0.64);
      merit[x.id] = Math.max(role, x.slot === 'dual' ? solo * 0.5 : solo);
    }
    // 已经进化到班基拉斯等本体时，升阶投入能带入对应 Mega。
    for (const stone of Object.values(D.stones))
      if (book.includes(stone.id)) merit[stone.base] = Math.max(merit[stone.base], merit[stone.id] * 0.96);
    // 普通野外池只用于说明地点。排除每日随机池和限时活动，不能由图鉴记录推断持有状态。
    const bySource = new Map(),
      clock = ['', '早晨', '白天', '早晨 / 白天', '夜晚', '早晨 / 夜晚', '白天 / 夜晚', ''];
    for (const [chapter, area, mask, ...ids] of data.routes) {
      const [reg, badge] = data.ch[chapter],
        name = [engine.label[reg], badge, area === badge ? '' : area].filter(Boolean).join(' · ');
      for (const source of ids) {
        if (!bySource.has(source)) bySource.set(source, []);
        bySource.get(source).push({ source, name, chapter, time: clock[mask], mask });
      }
    }
    function places(id, p) {
      const out = [];
      for (const source of paths(id).keys()) {
        for (const r of bySource.get(source) || []) out.push({ ...r, open: r.chapter <= p.unlock });
        const z = data.zones[source];
        if (z) out.push({ source, name: engine.label[z[0]] + ' · ' + z[1], time: clock[z[2]], open: null });
      }
      return out;
    }
    function lookup({ q = '', slot: role = '', owned = '', order = 'score', type = '', tier = '' } = {}, p) {
      const key = q.trim().toLowerCase(),
        number = /^#?\d+$/.test(key) ? Number(key.replace('#', '')) : null;
      const matches = list.filter((x) => {
        if (
          (role && x.slot !== role) ||
          (type && !D.mons[x.id].types.includes(type)) ||
          (tier !== '' && x.tier !== Number(tier))
        )
          return false;
        if (
          number !== null
            ? number !== x.id
            : key && ![...paths(x.id).keys()].some((i) => names(i).toLowerCase().includes(key))
        )
          return false;
        if (!owned) return true;
        const state = inspect(x.id, p);
        if (owned === 'family') return !!state.shiny;
        if (owned === 'need') return !state.shiny;
        if (owned === 'exact') return state.shiny?.id === x.id;
        if (owned === 'normal') return state.normal?.id === x.id;
        return true;
      });
      return order === 'score' ? matches : matches.sort((a, b) => b[order] - a[order]);
    }
    // 仅在一次对局内复算可替换位置。初选和最终评估使用两组互不重叠的样本。
    function trySwap(f, dark, count, incoming, profile, p) {
      const night = f.when ? f.when === 'night' : dark;
      const pick = match(f, count, night);
      const { id, foe } = f;
      const t = newer && f.mega && !f.chroma ? f.t || 5 : 5;
      const challenge = {
        id,
        foe,
        chroma: foe && (f.chroma || f.drive) ? 2 : 0,
        tag: foe ? 'zone' : 'league',
        t,
        night,
        side: 'all',
        key: (foe ? 'zone:' + id + '-' + foe : 'league:' + id) + '/' + t + (foe && (f.chroma || f.drive) ? 'cx' : ''),
      };
      const bonus = profile === 'mine' ? p.bonus : Object.fromEntries(Object.keys(D.region).map((k) => [k, 0.2]));
      const state = { auto: true, bonus };
      const unit = (i) => ({
        u: i,
        id: i,
        side: 'all',
        r: 5,
        lv: 100,
        sh: profile !== 'plain' && !(profile === 'common' && D.mons[i].lg),
        taste: null,
        ban: [],
      });
      const sim = (ids, n = pick.n, seed = 4891092) => engine.sim(state, challenge, ids.map(unit), n, seed);
      const base = { ...pick, night, win: sim(pick.team).win };
      if (!incoming) return base;
      if (pick.team.includes(incoming)) return { ...base, same: true };
      let best;
      for (const [i, out] of pick.team.entries()) {
        const changed = pick.team.slice();
        changed[i] = incoming;
        if (!engine.valid(challenge, changed.map(unit))) continue;
        const probe = sim(changed, foe ? 96 : 60, 185081);
        const score = probe.win + 0.045 * probe.progress;
        if (!best || score > best.score) best = { changed, out, score };
      }
      if (!best) return { ...base, blocked: true };
      const after = sim(best.changed);
      return { ...base, incoming, out: best.out, changed: best.changed, next: after.win };
    }
    function clues(id) {
      const out = [];
      for (const key of paths(id).keys()) for (const s of data.story[key] || []) out.push(names(key) + ' · ' + s);
      return out;
    }
    const cxMerit = {},
      peak = {};
    for (const x of list) peak[x.slot] = Math.max(1, peak[x.slot] || 0, x.cx);
    for (const x of list) cxMerit[x.id] = (Math.max(0, x.cx) / peak[x.slot]) * (x.slot === 'dual' ? 0.5 : 1);
    for (const stone of Object.values(D.stones))
      cxMerit[stone.base] = Math.max(cxMerit[stone.base] || 0, (cxMerit[stone.id] || 0) * 0.96);
    return {
      cxTrials: newer?.n || data.cxTrials,
      cxMerit,
      list,
      book,
      hints,
      byId,
      fights,
      match,
      summary,
      flags,
      tested: tested + (newer?.fairy.n || 0),
      paths,
      inspect,
      potential,
      priority,
      budget,
      merit,
      places,
      lookup,
      trySwap,
      clues,
    };
  }

  const Elite = (() => {
    // 单关配队与培养规划分开，旧版保存的筛选条件不会挡住单关试算。
    let quick = true, opponent = '';
    let root = null,
      engine = null,
      db = null,
      priceSource,
      report = null,
      view = null,
      settings = null,
      sig = '',
      who = '',
      savedAt = 0,
      problem = '',
      loading = null;
    let tab = 'train',
      filter = 'all',
      stale = false,
      checkedAt = 0,
      detailKey = '',
      cacheOK = true;
    const prefKey = 'pcgElitePrefs1',
      dataKey = 'pcgEliteLast1';
    const defaults = {
      raidId: 0,
      road: true,
      mode: 'long',
      shiny: 'prefer',
      threshold: 0.5,
      scope: 'all',
      quality: 'normal',
      limit: 4,
      candy: true,
      stock: false,
      evo: true,
      rank: true,
    };
    const text = (x) =>
      String(x ?? '').replace(
        /[&<>"']/g,
        (s) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[s],
      );
    function get(k) {
      try {
        return JSON.parse(GM_getValue(k, ''));
      } catch {
        return null;
      }
    }
    function put(k, x) {
      try {
        GM_setValue(k, JSON.stringify(x));
        return true;
      } catch {
        return false;
      }
    }
    const num = (n) => n.toLocaleString('zh-CN');
    const percent = (n) =>
      n > 0 && n < 0.01 ? '<1%' : n > 0.99 && n < 1 ? '>99%' : Number((n * 100).toFixed(1)) + '%';
    const pct = (x) => text(percent(x));
    const amount = (n) =>
      n >= 1e8 ? (n / 1e8).toFixed(2) + ' 亿' : n >= 1e4 ? (n / 1e4).toFixed(1) + ' 万' : num(n);
    const grade = (n) => ['0', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ'][n] || '?';
    const monName = (m) => (m.sh ? '✦ ' : '') + (db.mons[m.id]?.name || '未知');
    const level = (m) => 'Lv.' + m.lv + ' · ' + grade(m.r) + '阶';
    const name = (f) =>
      f.mcap
        ? db.mons[f.foe].name + ' · 普通捕获'
        : f.chroma
          ? '✦ ' + db.mons[f.foe].name + (f.chroma === 1 ? ' · 首胜' : ' · 捕获')
          : (f.tag === 'zone' ? db.mons[f.foe].name : engine.label[f.id] + '联盟') + ' ' + grade(f.t);
    const find = (k) =>
      view.targets.find((f) => f.key === k) || engine.agenda(view, settings).find((f) => f.key === k);
    const title = (k) => (find(k) ? name(find(k)) : '精英');
    const windows = (f) =>
      f.mega
        ? f.live
          ? '本周团战'
          : f.upcoming ? '下周预告' : f.live === false
            ? '轮换预演'
            : '周轮换'
        : f.id === 386
          ? '本周形态'
          : f.moon === 'full'
            ? '满月'
            : f.moon === 'new'
              ? '新月'
              : f.when === 'night'
                ? '夜晚'
                : f.when === 'day'
                  ? '白天'
                  : '';
    const button = (k, t, cls = '', more = '') =>
      '<button type="button" data-ep="' + k + '" class="' + cls + '" ' + more + '>' + t + '</button>';
    const pair = (left, right, cls = '') =>
      '<div class="ep-pair ' + cls + '"><div>' + left + '</div><div>' + right + '</div></div>';
    const note = (t, cls = '') => '<div class="ep-note ' + cls + '">' + t + '</div>';
    const more = (t, body, opened = false) =>
      '<details class="ep-box"' +
      (opened ? ' open' : '') +
      '><summary>' +
      t +
      '</summary><div class="ep-details">' +
      body +
      '</div></details>';
    const field = (k, title, opts) =>
      '<label><span>' +
      title +
      '</span><select data-key="' +
      k +
      '">' +
      opts
        .map(
          ([id, label]) =>
            '<option value="' + id + '"' + (settings[k] == id ? ' selected' : '') + '>' + label + '</option>',
        )
        .join('') +
      '</select></label>';
    const check = (k, t) =>
      '<label class="ep-check"><input type="checkbox" data-key="' +
      k +
      '"' +
      (settings[k] ? ' checked' : '') +
      '>' +
      t +
      '</label>';
    const modes = [
      ['long', '长期培养'],
      ['max', '多过几关'],
      ['save', '少花资源'],
      ['free', '只换队'],
    ];
    const priorities = [
      ['prefer', '优先异色'],
      ['only', '只练异色'],
      ['neutral', '不分颜色'],
    ];
    // 全图鉴页只读。保存独立的选项和快照，不覆盖用户上一次存档试算。
    let atlas, road, board;
    function resetRoad() {
      stopBoard();
      board = null;
      road = {
        open: false,
        tab: 'path',
        reference: false,
        query: '',
        later: false,
        waiting: false,
        showAll: false,
        count: 8,
        p: null,
        sig: '',
        q: '',
        slot: '',
        owned: '',
        order: 'score',
        type: '',
        tier: '',
        limit: 18,
        foe: '384',
        period: 'now',
        boss: 'regular',
        profile: 'full',
        tryId: null,
      };
    }
    resetRoad();
    function roadModel() {
      return (atlas ??= createRoadmap(db, readRoadData(), engine));
    }
    const pokemon = (id) => db.mons[id].name;
    const gemTiers = ['普通', '少见', '稀有', '传说', '至尊'];
    const elemental = {
      normal: '一般',
      fire: '火',
      water: '水',
      grass: '草',
      electric: '电',
      ice: '冰',
      fighting: '格斗',
      poison: '毒',
      ground: '地面',
      flying: '飞行',
      psychic: '超能力',
      bug: '虫',
      rock: '岩石',
      ghost: '幽灵',
      dragon: '龙',
      dark: '恶',
      steel: '钢',
      fairy: '妖精',
    };
    const rdTypes = (id) => db.mons[id].types.map((k) => elemental[k]).join(' / ');
    const rdGems = (id) =>
      gemTiers[atlas.byId.get(id).tier] + ' · ' + db.mons[id].rank.map((k) => elemental[k.split(':')[0]]).join('或');
    const rdField = (key, label, opts, extra = '') =>
      '<label><span>' +
      label +
      '</span><select aria-label="' +
      label +
      '" data-road="' +
      key +
      '" ' +
      extra +
      '>' +
      opts
        .map(
          ([k, t]) =>
            '<option value="' +
            text(k) +
            '"' +
            (String(road[key]) === String(k) ? ' selected' : '') +
            '>' +
            text(t) +
            '</option>',
        )
        .join('') +
      '</select></label>';
    const rdCount = () =>
      rdField(
        'count',
        '培养规模',
        Array.from({ length: 9 }, (_, i) => [i + 6, i ? i + 6 + ' 只 · ' + i + ' 替补' : '6 只 · 主力']),
      );
    const rdNav = (k, title, on) => button(k, title, '', 'aria-pressed="' + on + '"');
    const roadSwitch = () =>
      '<div class="ep-tabs rd-switch">' +
      rdNav('quick', '打精英', quick && !road.open) +
      rdNav('mine', '未通关', road.open ? road.tab === 'pending' : !quick) +
      rdNav('atlas', '全图鉴', road.open && road.tab !== 'pending') +
      '</div>';
    const goalMark = (id) => {
      const a = roadModel(),
        i = a.book.indexOf(id);
      if (i >= 0) return '固定参考 · ' + (i < 6 ? '主力' : i < 8 ? '核心替补' : '专项替补');
      if (Object.values(db.stones).some((s) => s.base === id && a.book.includes(s.id)))
        return '固定参考 · 后续可转 Mega，保留阶数';
      return '';
    };
    function roadKey(p) {
      const assets = Object.entries(p.wallet).filter(([k]) => !k.includes('candy'));
      const prog = CACHE.rows;
      const stones = prog
        ? [...prog.ch, ...prog.wild, ...prog.spot, ...prog.other].map((r) => [
            r.key,
            r.s,
            r.line,
            r.ownS,
            r.unconfirmed,
          ])
        : [];
      return fingerprint([
        p.unlock,
        p.unlocked,
        stones,
        p.night,
        rdPhase(),
        p.link,
        p.bonus,
        assets,
        p.mons.map((m) => [m.id, m.sh, m.side, m.r, m.lv, m.cap]),
      ]);
    }
    // 两页共用一轮只读计算。切换对手、普通经验和背包变化不用重跑战斗。
    function stopBoard() {
      if (!board?.job) return;
      clearTimeout(board.job.timer);
      board.job.worker?.terminate();
      board.job = null;
    }
    function boardKeys(p) {
      const roster = fingerprint([who, p.bonus, p.godBonus, p.link, p.auto,
        p.mons.map(({xp, ...unit}) => unit)]);
      const progress = fingerprint([p.unlocked,p.night,p.moon,p.raid?.date,p.bonus,p.godBonus,p.link,p.auto,
        p.targets.map(({attempts, ...f}) => f),
        p.mons.map(({xp,lv, ...m})=>[m,lv===100 && m.r===5]),
        Object.entries(p.wallet).filter(([k]) => !k.includes('candy') && !(k in db.gems))]);
      return {roster,progressKey:progress,rank:roster+'/'+progress};
    }
    function prepareBoard(p) {
      const keys = boardKeys(p);
      if (board?.rank === keys.rank) return;
      const tasks = engine.remaining(p).sort((a,b) => +b.now - +a.now || +!!a.parent - +!!b.parent);
      const rows = new Map();
      if (board?.roster === keys.roster) {
        for (const f of tasks) {
          const row = board.rows.get(f.key);
          if (row && row.f.foe === f.foe && row.f.night === f.night && row.f.side === f.side &&
            row.f.team.join() === f.team.join() && (!f.now || row.before.n >= 1280)) {
            rows.set(f.key, {...row,f});
          }
        }
      }
      const paused = !!board?.paused;
      stopBoard();
      board = {...keys,p,tasks,rows,byKey:new Map(tasks.map(f => [f.key,f])),job:null,paused,
        wantRank:false,picks:null,error:'',progress:null};
      if (!tasks.some(f=>f.now)) road.later = true;
      else if (!tasks.some(f=>!f.now)) road.later = false;
    }
    function runBoard() {
      const b = board;
      if (!b || !road.open || !b.tasks.length || !root.querySelector('[data-board-status]')) return;
      if (road.tab === 'path') b.wantRank = true;
      if (b.job || b.paused || b.error) return;
      const tasks = b.tasks.filter(f => !b.rows.has(f.key));
      const ranking = !tasks.length;
      if (ranking && (!b.wantRank || b.picks)) return;
      const work = b.job = {ranking};
      const active = () => b === board && work === b.job;
      const planner = engine;
      const payload = ranking ? [b.p, b.tasks.map(f=>b.rows.get(f.key)), atlas.potential(b.p)] : [b.p,tasks];
      const method = ranking ? 'prioritize' : 'scan';
      b.progress = null;
      refreshStatus();
      function progress(x) {
        if (!active()) return;
        if (x.row) b.rows.set(x.row.f.key, x.row);
        b.progress = x;
        const now = performance.now();
        if (!work.last || now-work.last > 250 || x.i === x.n) {
          work.last = now;
          refreshStatus();
          if (!ranking && road.tab === 'pending' && (road.later === !x.row.f.now || !x.row.f.now && !work.pastNow)) {
            refreshRoster();
            work.pastNow = !x.row.f.now;
          }
        }
      }
      function finish(picks) {
        if (!active()) return;
        stopBoard();
        b.progress = null;
        if (ranking) {
          b.picks = picks;
          road.waiting = !picks.some(x=>!x.waiting) && picks.some(x=>x.waiting);
          road.showAll = false;
        }
        refreshStatus();
        if (road.tab === 'path') refreshGrowth();
        else if (!ranking) refreshRoster();
        if (!ranking) runBoard();
      }
      async function fallback() {
        if (!active() || work.fallback) return;
        work.fallback = true;
        clearTimeout(work.timer);
        work.worker?.terminate();
        if (!ranking) payload[1] = tasks.filter(f=>!b.rows.has(f.key));
        const pause = () => new Promise(done=>setTimeout(done,12));
        try {
          await pause();
          if (!active()) return;
          const result = await planner[method](...payload,async x=>{
            if (!active()) throw Error('已暂停');
            progress(x);
            await pause();
            if (!active()) throw Error('已暂停');
          });
          finish(result);
        } catch (err) {
          if (!active()) return;
          stopBoard();
          b.error = err.message || '计算中断';
          refreshStatus();
        }
      }
      let url;
      try {
        const src = createPlanner.toString() +
          '\nself.onmessage=async({data:[db,method,args]})=>{try{' +
          'const result=await createPlanner(db)[method](...args,x=>self.postMessage({x}));' +
          'self.postMessage({done:true,picks:method==="scan"?null:result})}catch(e){self.postMessage({error:true})}}';
        url = URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
        const worker = work.worker = new Worker(url);
        worker.onmessage = ({data:m})=>{
          if (!active() || work.fallback) return;
          clearTimeout(work.timer);
          if (m.error) fallback();
          else if (m.done) finish(m.picks);
          else {
            progress(m.x);
            work.timer = setTimeout(fallback,30000);
          }
        };
        worker.onerror = ev=>{ ev.preventDefault(); fallback(); };
        worker.onmessageerror = fallback;
        work.timer = setTimeout(fallback,12000);
        worker.postMessage([db,method,payload]);
      } catch { fallback(); }
      finally { if (url) URL.revokeObjectURL(url); }
    }
    function boardClick(k) {
      if (!board || !road.open) return true;
      if (k === 'board-now' || k === 'board-later') {
        road.later = k === 'board-later';
        refreshRoster(true);
      } else if (k === 'board-pause') {
        stopBoard();
        board.paused = true;
        refreshStatus();
        refreshRoster();
      } else if (k === 'board-play') {
        board.paused = false;
        board.error = '';
        runBoard();
      } else if (k === 'board-refresh') {
        stopBoard();
        board = null;
        if (roadRefresh()) paint();
      } else if (k === 'board-clear') {
        road.query = '';
        const input = root.querySelector('[data-board-query]');
        if (input) input.value = '';
        refreshRoster(true);
      } else if (k === 'board-ready' || k === 'board-waiting' || k === 'board-more') {
        if (k === 'board-more') road.showAll = !road.showAll;
        else {
          road.waiting = k === 'board-waiting';
          road.showAll = false;
        }
        refreshGrowth();
      }
      return true;
    }
    function roadRefresh(current) {
      try {
        const { owner, data } = current || snapshot(true);
        if (owner !== who) {
          resetRoad();
          update();
          return false;
        }
        road.p = data;
        road.sig = roadKey(data);
        roadModel();
        prepareBoard(data);
        road.open = true;
        problem = '';
        return true;
      } catch {
        resetRoad();
        update();
        return false;
      }
    }
    function roadClick(k, target) {
      if (k === 'atlas' || k === 'mine' || k === 'rd-refresh') {
        if (roadRefresh()) {
          if (k !== 'rd-refresh') road.tab = k === 'mine' ? 'pending' : 'path';
          paint();
        }
        return true;
      }
      if (k.startsWith('board-')) return boardClick(k);
      if (k === 'quick' || k === 'advanced') {
        road.open = false;
        stopBoard();
        if (quick !== (k === 'quick')) {
          quick = k === 'quick';
          update();
          return true;
        }
        if (!report) {
          try {
            pull(false);
          } catch {
            update();
            return true;
          }
        }
        if (report) {
          try { stale = snapshot().key !== sig; }
          catch { update(); return true; }
        }
        paint();
        return true;
      }
      if (!k.startsWith('rd-')) return false;
      if (k === 'rd-reference') {
        if (roadRefresh()) {
          road.foe = target.dataset.id;
          road.boss = target.dataset.boss || 'regular';
          road.tryId = null;
          road.tab = 'battle';
          paint();
        }
        return true;
      }
      if (!road.open) return true;
      if (k === 'rd-try' || k === 'rd-clear') {
        if (road.tab === 'list') {
          road.boss = road.order === 'cx' ? 'cx' : 'regular';
          if (road.boss === 'cx' && !atlas.fights.find((f) => String(f.foe) === road.foe)) road.foe = '384';
        }
        road.tryId = k === 'rd-clear' ? null : Number(target.dataset.id);
        road.tab = 'battle';
        paint();
        return true;
      }
      if (k === 'rd-reset') {
        Object.assign(road, { q: '', slot: '', type: '', owned: '', tier: '', order: 'score', limit: 18 });
        paint();
        return true;
      }
      if (k === 'rd-next') {
        const start = road.limit;
        road.limit += 18;
        target.outerHTML = rdRows(atlas.lookup(road, road.p), start);
        root.querySelectorAll('[data-candidate]>summary')[start]?.focus({ preventScroll: true });
        return true;
      }
      if (k === 'rd-list' && road.tab === 'battle' && road.boss === 'cx') {
        road.order = 'cx';
        road.limit = 18;
      }
      if (['rd-path', 'rd-list', 'rd-battle'].includes(k)) {
        road.tab = k.slice(3);
        paint();
      }
      return true;
    }
    function roadChange(el) {
      if (!road.open) return;
      const key = el.dataset.road;
      if (road.tab === 'list') {
        if (['slot', 'order', 'owned', 'type', 'tier'].includes(key) && road[key] !== el.value) {
          road[key] = el.value;
          rdUpdateList();
        }
        return;
      }
      if (key === 'count') {
        // change 可能先于异步 toggle 到达，重绘前读取面板的实际展开状态。
        road.reference = el.closest('[data-reference]')?.open ?? road.reference;
        road.count = Number(el.value);
      }
      if (['profile', 'foe', 'period', 'boss'].includes(key)) road[key] = el.value;
      paint();
      root.querySelector('[data-road="' + key + '"]')?.focus({ preventScroll: true });
    }
    const rdOrders = [
      ['score', '长期 · 日夜平均'],
      ['cx', '异色首领 · 日夜平均'],
      ['early', '中期 · Ⅲ阶'],
      ['plain', '普通版 · Ⅴ阶'],
      ['zone', '只看精英'],
      ['league', '只看联盟'],
    ];
    const rdDelta = (x) => (x > 0 ? '+' : '') + x.toFixed(1);
    function rdCandidate(x, i) {
      const id = x.id,
        s = atlas.inspect(id, road.p),
        score = x[road.order];
      const state = s.shiny || s.locked || s.normal ? ' · ' + rdStatus(s) : '';
      const h =
        '<span class="ep-order">' +
        (i + 1) +
        '</span><div class="ep-title"><b>' +
        x.name +
        '</b><small>' +
        atlas.flags[x.slot] +
        ' · ' +
        rdTypes(id) +
        state +
        '</small></div><span class="' +
        (score > 0 ? 'ok' : 'ep-soft') +
        '">' +
        rdDelta(score) +
        '</span>';
      return more(h, '').replace('<details ', '<details data-candidate="' + id + '" ');
    }
    function rdCandidateBody(id) {
      const x = atlas.byId.get(id),
        s = atlas.inspect(id, road.p),
        h = atlas.hints[id];
      const header = pair(
        '#' + id + ' · ' + engine.label[db.mons[id].reg],
        road.order === 'cx' ? '异色对照' : x.reviewed ? '已复测' : '初筛参考',
        'ep-small',
      );
      const noteRole =
        x.slot === 'dual' ? note('双占位，同时占用传说和 Mega 名额。评分未扣除放弃另一个名额的影响。', 'warm') : '';
      const mark = goalMark(id);
      const alt = rdOrders.map(([k, t]) => pair(t, rdDelta(x[k]) + ' 点', 'ep-amount')).join('');
      return (
        header +
        button('rd-try', '试换 · ' + x.name, 'ep-light', 'data-id="' + id + '"') +
        (mark ? note(mark, 'ok') : '') +
        noteRole +
        (h ? note(h[3]) : '') +
        note('普通精英与联盟优势对局　' + x.best.join('、')) +
        rdPossession(s) +
        rdBill(s) +
        rdWhere(id) +
        more('比较各场景', alt + note('长期对照中，有 ' + x.ahead + ' 项挑战的平均胜率提升至少 20 个百分点。'))
      );
    }
    function rdRows(rows, start = 0) {
      return (
        rows
          .slice(start, road.limit)
          .map((x, i) => rdCandidate(x, start + i))
          .join('') +
        (rows.length > road.limit
          ? button('rd-next', '再看 ' + Math.min(18, rows.length - road.limit) + ' 只', 'ep-light')
          : '')
      );
    }
    function rdResults() {
      const rows = atlas.lookup(road, road.p);
      const count = pair('<b>' + rows.length + ' 个结果</b>', '对照增益 · 百分点', 'ep-small');
      return count + (rdRows(rows) || note('未找到匹配的宝可梦。可以清空筛选后再搜。'));
    }
    function rdList() {
      const tiers = gemTiers.map((v, i) => [i, v]);
      return (
        '<div class="rd-find"><input type="search" data-road="q" maxlength="46" placeholder="名称、进化前名称或编号" aria-label="按名称、进化前名称或编号查找" value="' +
        text(road.q) +
        '">' +
        button('rd-reset', '重置', 'ep-quiet') +
        '</div>' +
        '<div class="ep-fields">' +
        rdField('slot', '队伍位置', [['', '全部位置'], ...Object.entries(atlas.flags)]) +
        rdField('order', '比较场景', rdOrders) +
        '</div>' +
        more(
          '按持有、属性和宝石筛选',
          '<div class="ep-fields">' +
            rdField('owned', '我的仓库', [
              ['', '不限持有'],
              ['exact', '已有目标异色'],
              ['family', '异色含前身'],
              ['need', '缺异色及前身'],
              ['normal', '已有目标普通'],
            ]) +
            rdField('type', '宝可梦属性', [['', '全部属性'], ...Object.entries(elemental)]) +
            rdField('tier', '宝石品级', [['', '全部品级'], ...tiers]) +
            '</div>',
          !!(road.owned || road.type || road.tier),
        ) +
        more(
          '怎么看单只评分',
          note(
            '固定五位队友，更换第六位。分数表示相对常规最终形态基准的胜率变化，单位为百分点。位置限制和整队搭配请看培养路线。',
          ) +
            note(
              '长期按Ⅴ阶、100 级、全员异色 +20% 计算，日夜平均。中期按Ⅲ阶、异色 +6%，普通版按Ⅴ阶无异色，均以白天为主，限时关按开放时段。',
            ) +
            note(
              '异色首领单独比较 ' +
                (db.modern ? 72 : 68) +
                ' 项挑战，不含联盟。日夜等权，轮换形态在同一关内平均，共 ' +
                num(atlas.cxTrials) +
                ' 场。',
            ) +
            note(
              '普通对照共 ' +
                num(atlas.tested) +
                ' 场单只对照，覆盖 ' +
                atlas.list.length +
                ' 个候选。其中 ' +
                atlas.list.filter((x) => x.reviewed).length +
                ' 个加样复测。接近的分数会受抽样影响。',
            ),
        ) +
        '<div data-rd-list>' +
        rdResults() +
        '</div>'
      );
    }
    function rdUpdateList() {
      road.limit = 18;
      const node = root.querySelector('[data-rd-list]');
      if (node) node.innerHTML = rdResults();
    }
    function roadInput(ev) {
      if (road.open && ev.target.hasAttribute?.('data-board-query')) {
        road.query = ev.target.value;
        if (!ev.isComposing) refreshRoster(true);
        return;
      }
      if (road.open && ev.target.dataset.road === 'q') {
        road.q = ev.target.value;
        if (!ev.isComposing) rdUpdateList();
      }
    }
    function roadExpand(ev) {
      const el = ev.target;
      if (road.open && el.hasAttribute?.('data-reference')) road.reference = el.open;
      if (road.open && el.open && el.dataset.pending) {
        const row = board?.rows.get(el.dataset.pending);
        const detail = el.querySelector('.ep-details');
        if (row && detail && !detail.childElementCount) detail.innerHTML = pendingTeam(row);
      }
      if (!road.open || !el.open) return;
      if (el.dataset.candidate) {
        const details = el.querySelector('.ep-details');
        if (!details.childElementCount) details.innerHTML = rdCandidateBody(Number(el.dataset.candidate));
      }
      if (el.dataset.candidate || el.dataset.goal) {
        const top = root.getBoundingClientRect().top;
        if (el.getBoundingClientRect().top > top + root.clientHeight * 0.45) el.scrollIntoView({ block: 'start' });
      }
    }
    function roadPanel() {
      if (road.tab === 'pending') return pendingPanel();
      const nav =
        '<div class="ep-filters rd-nav">' +
        rdNav('rd-path', '培养路线', road.tab === 'path') +
        rdNav('rd-list', '固定评分', road.tab === 'list') +
        rdNav('rd-battle', '参考换人', road.tab === 'battle') +
        '</div>';
      const notice =
        '<div class="ep-note warm" data-road-fresh hidden>存档或时段有变化。' +
        button('rd-refresh', '更新持有状态', 'ep-quiet') +
        '</div>';
      return nav + notice + (road.tab === 'list' ? rdList() : road.tab === 'battle' ? rdBattle() : rdPath());
    }
    function roadSources() {
      const c = clientFor(bundlePath());
      return c.elite && routesOk(c) && c.prediction;
    }
    const rdPlaces = (id) => (roadSources() ? atlas.places(id, road.p) : []);
    function rdPhase() {
      const hour = new Date().getHours();
      return hour < 8 || hour >= 20 ? 4 : hour < 10 ? 1 : 2;
    }
    function rdStatus(s) {
      if (s.done) return '已练满';
      if (s.shiny) return s.shiny.id === s.id ? '异色 ' + grade(s.shiny.r) + '阶' : '有异色前身';
      if (s.locked) return '进化锁定';
      if (s.normal) return '有普通版';
      return '待收集';
    }
    function rdSummary(s) {
      const badge = s.shiny?.id === s.id && s.shiny.r === 5 && !s.done
        ? '<span role="img" aria-label="异色">✦</span>Ⅴ阶 ' + s.shiny.lv + '级'
        : rdStatus(s);
      return '<span class="rd-badge ' + (s.shiny ? 'ok' : s.locked ? 'warm' : '') + '">' + badge + '</span>';
    }
    function rdPossession(s) {
      const id = s.id,
        m = s.shiny;
      let html = '';
      if (m) {
        html += note('在库　' + monName(m) + ' · ' + level(m), 'ok');
        if (s.path.length) {
          const steps = s.path.map(
            (t) =>
              pokemon(t.id) +
              (t.mega
                ? '（' + resource('s.' + t.mega) + '）'
                : t.need
                  ? '（' + resource(t.need) + '）'
                  : t.party
                    ? '（与' + pokemon(t.party) + '同队升级）'
                    : t.lv
                      ? '（' + t.lv + ' 级）'
                      : ''),
          );
          html += note('进化到 ' + steps.join(' → '));
          if (s.path.some((t) => !t.mega)) html += note('先完成常规进化，再升阶。', 'warm');
          if (s.missing.length) html += note('缺少 ' + s.missing.map(resource).join('、'), 'warm');
          const party = s.path.find((t) => t.party)?.party;
          if (party && !road.p.mons.some((x) => x.id === party && x.side === m.side))
            html += note('还要准备 ' + pokemon(party) + ' 同队。', 'warm');
        }
      } else {
        if (s.locked) html += note(monName(s.locked) + ' 已升阶，不能继续常规进化。另找未升阶的异色。', 'warm');
        if (s.normal)
          html += note(
            '普通版　' +
              pokemon(s.normal.id) +
              ' · ' +
              level(s.normal) +
              (db.mons[id].lg ? '，可先过渡。' : '，优先把宝石留给异色。'),
          );
        if (!s.locked && !s.normal) html += note('仓库暂无目标或可进化的前身。');
      }
      return html;
    }
    function rdStone(id) {
      const entry = Object.entries(db.stones).find(([, v]) => v.id === id);
      if (!entry || !roadSources()) return '';
      const key = entry[0],
        c = clientFor(bundlePath()),
        rows = CACHE.rows;
      if (
        !c.prediction ||
        !rows ||
        CACHE.bundle !== c.path ||
        fingerprint(CACHE.profile) !== who ||
        rows.progress.problem
      )
        return note('闪光进化石进度请在「进度」页核对。');
      const row = [...rows.ch, ...rows.wild, ...rows.spot, ...rows.other].find((r) => r.key === key);
      if (!row) return '';
      const src = { ch: '章节团战', wild: '野外掉落', spot: '隐藏点', other: '其他来源' }[row.kind];
      const detail =
        row.notice || row.unconfirmed
          ? '待核对掉落'
          : road.p.wallet['s.' + key]
            ? '背包已有'
            : row.ownS
              ? '已获得，背包暂无可用石头'
              : !rows.progress.unlocked
                ? '通关卡洛斯联盟后解锁'
                : row.kind === 'other'
                  ? row.line
                  : row.s === '—'
                    ? row.status
                    : row.s;
      const where = [row.farm?.best?'推荐 '+row.farm.best.where:row.where, row.when, row.team ? '同队带' + row.team : '', row.kind === 'other' ? row.src : '']
        .filter(Boolean)
        .join(' · ');
      return note(
        '闪光进化石进度 · ' + text(src) + '<br>' + text(detail || '请看进度页') + (where ? '<br>' + text(where) : ''),
        'rd-stone',
      );
    }
    function rdWhere(id) {
      if (!roadSources()) return note('获取规则有变化，暂不显示地点和条件。', 'warm');
      const h = atlas.hints[id],
        places = rdPlaces(id);
      if (db.modern && db.drives.some((z) => z.id === id))
        return note('先捕获异色盖诺赛克特，再持有对应卡带形态，即可挑战该形态的异色捕获战。');
      const flat = places
        .filter((r) => r.open !== null)
        .sort(
          (a, b) =>
            Number(b.open) - Number(a.open) ||
            Number(!!(b.mask & rdPhase())) - Number(!!(a.mask & rdPhase())) ||
            a.chapter - b.chapter,
        );
      const zone = places.find((r) => r.open === null);
      let out = '';
      if (h) out = note('获取 ' + h[0] + ' · ' + h[1]) + note(h[2]);
      else if (zone) out = note(zone.name + (zone.time ? ' · ' + zone.time : '') + ' · 需满足区域挑战条件');
      if (flat.length) {
        const items = flat.map((r) =>
          note(
            pokemon(r.source) + ' · ' + r.name + (r.time ? ' · ' + r.time : '') + (!r.open ? ' · 未解锁' : ''),
            r.open && r.mask & rdPhase() ? 'ok' : '',
          ),
        );
        out += more(
          '主线路段 · ' + flat.length + ' 处',
          items.join('') + note('按常规遇敌表列出，天气和活动可能改变结果。'),
          !h && flat.length < 4,
        );
      }
      const tips = atlas.clues(id);
      if (tips.length)
        out += more(
          '剧情与特殊来源',
          tips.map((t) => note(text(t))).join('') + note('剧情不一定可重复，获得异色还要满足游戏条件。'),
          !h && !flat.length,
        );
      out += rdStone(id);
      return out || note('暂无已核对的来源，请以游戏内的特殊活动和图鉴说明为准。');
    }
    function rdBill(s) {
      const id = s.id,
        rc = atlas.byId.get(id),
        amt = s.need;
      let html = pair('升到Ⅴ阶还需 ' + amt + ' 颗', rdGems(id), 'ep-small');
      if (!amt) return note('已达Ⅴ阶，无需再投宝石。', 'ok');
      if (s.paid) {
        const used = bill(s.paid);
        if (used) html += note('预留 ' + used);
        if (s.short)
          html += note('还缺 ' + s.short + ' 颗，参考价 ' + num(s.short * db.gemPrices[rc.tier]) + ' 碎片。', 'warm');
      } else {
        const stock = db.mons[id].rank.reduce((n, k) => n + (road.p.wallet[k] || 0), 0);
        html += note(
          '可用 ' + stock + ' 颗。' + (stock >= amt ? '单独培养够用。' : '单独培养还缺 ' + (amt - stock) + ' 颗。'),
        );
      }
      return html;
    }
    function rdMember(s, i) {
      const id = s.id,
        h = atlas.hints[id];
      const title =
        '<span class="ep-order">' +
        (i + 1) +
        '</span><div class="ep-title"><b>' +
        pokemon(id) +
        '</b><small>' +
        (atlas.byId.get(id).slot === 'legend' ? '' : atlas.flags[atlas.byId.get(id).slot] + ' · ') +
        rdGems(id) +
        '</small></div>' +
        rdSummary(s);
      const info = note(h[3]) + rdPossession(s) + rdBill(s) + rdWhere(id);
      return more(title, info).replace('<details ', '<details data-goal="' + id + '" ');
    }
    function rdNext(b) {
      let pending;
      for (const x of b.rows) {
        const r = x.shiny;
        if (!r || x.done) continue;
        const first = x.path[0],
          target = '已有异色' + pokemon(r.id);
        function wait(action) {
          pending ??= [target, action];
        }
        if (first) {
          if (first.mega && road.p.link && (road.p.link.to === first.reg) !== (r.side === 'to')) {
            wait('等地区连通后再转 Mega');
            continue;
          }
          const key = first.mega ? 's.' + first.mega : first.need;
          if (key && !road.p.wallet[key]) {
            wait('还缺' + resource(key));
            continue;
          }
          if (first.party && !road.p.mons.some((m) => m.id === first.party && m.side === r.side)) {
            wait('同队还需' + pokemon(first.party));
            continue;
          }
          if (first.time && (first.time === 'night') !== road.p.night) {
            wait('等' + (first.time === 'night' ? '夜晚' : '白天') + '再进化');
            continue;
          }
          if ((first.lv && first.lv > r.cap) || (first.party && r.lv >= r.cap)) {
            wait('先确认升级上限和进化条件');
            continue;
          }
          const why = first.need
            ? '用' + resource(key)
            : first.mega
              ? '用闪光进化石'
              : first.party
                ? '带' + pokemon(first.party) + '升级'
                : first.lv > r.lv
                  ? '练到 ' + first.lv + ' 级'
                  : '先进化';
          return [target, why + ' → ' + pokemon(first.id)];
        }
        if (r.lv < r.cap) return [target, '先练到 ' + r.cap + ' 级'];
        if (r.cap < 100) {
          wait('已达当前等级上限，先推进主线');
          continue;
        }
        if (!road.p.unlocked) {
          wait('先解锁地下大洞窟');
          continue;
        }
        if (x.need - x.short < r.r + 1) {
          wait('先补升阶宝石');
          continue;
        }
        return [target, '可准备升到 ' + grade(r.r + 1) + ' 阶'];
      }
      if (pending) return pending;
      if (b.rows.every((x) => x.done)) return ['本组已练满', '去参考换人查对局'];
      return ['先补齐异色目标', '点开成员查看进化条件'];
    }
    function rdFarm(b) {
      if (!roadSources()) return '';
      const groups = new Map();
      for (const [i, s] of b.rows.entries()) {
        if (s.shiny) continue;
        for (const r of rdPlaces(s.id)) {
          if (!r.open || !(r.mask & rdPhase())) continue;
          if (!groups.has(r.name)) groups.set(r.name, { name: r.name, targets: new Map(), i });
          const picked = groups.get(r.name).targets;
          if (!picked.has(s.id)) picked.set(s.id, r.source);
        }
      }
      const best = [...groups.values()].sort((a, b) => b.targets.size - a.targets.size || a.i - b.i)[0];
      return best
        ? note('可刷 ' + [...best.targets.values()].map(pokemon).join('、') + '<br>' + best.name, 'rd-farm')
        : '';
    }
    function rdBattle() {
      const idOf = (f) => String(f.foe || f.id),
        p = road.p;
      const selected = atlas.fights.find((v) => idOf(v) === road.foe) || atlas.fights[0];
      const tiered = selected.mega && db.modern;
      const mode = selected.drive ? 'cx' : !tiered && !['regular', 'cx'].includes(road.boss) ? 'regular' : road.boss;
      road.boss = mode;
      const f =
        selected.foe && mode === 'cx'
          ? { ...selected, chroma: 2 }
          : tiered
            ? { ...selected, mcap: mode === 'capture', t: mode === 'capture' ? 1 : Number(mode.slice(1)) || 5 }
            : selected;
      const boss = f.drive
        ? note('卡带形态仅开放异色捕获战。')
        : f.foe
          ? rdField('boss', tiered ? '团战阶段' : '首领形态', [
              ...(tiered ? [['capture', '普通捕获'], ...[1, 2, 3, 4].map((t) => ['t' + t, '精英 ' + grade(t)])] : []),
              ['regular', tiered ? '精英 Ⅴ' : '普通Ⅴ阶'],
              ['cx', tiered ? '异色捕获' : '异色首领'],
            ])
          : '';
      const enemy = rdField(
        'foe',
        '精英 / 联盟',
        atlas.fights.map((v) => [idOf(v), (v.foe ? engine.label[v.reg] + ' · ' : '') + v.title]),
      );
      const forced = f.when === 'night' ? '夜晚' : '白天';
      const time = f.when
        ? '<label><span>限定时段</span><select data-road="period" disabled><option>' +
          forced +
          '</option></select></label>'
        : rdField('period', '对战时段', [
            ['now', '当前 · ' + (p.night ? '夜晚' : '白天')],
            ['day', '白天'],
            ['night', '夜晚'],
          ]);
      const profile = rdField('profile', '培养假设', [
        ['full', '全异色 +20%'],
        ['mine', '当前图鉴加成'],
        ['common', '传说普通版'],
        ['plain', '全员普通版'],
      ]);
      const head = '<div class="ep-fields rd-options">' + enemy + rdCount() + time + profile + boss + '</div>';
      const night = f.when ? f.when === 'night' : road.period === 'now' ? p.night : road.period === 'night';
      const calc = (count, candidate) =>
        !db.rev332 && road.profile === 'full' && !candidate
          ? atlas.match(f, count, night)
          : atlas.trySwap(f, night, count, candidate, road.profile, p);
      const base = calc(6, null),
        pick = calc(road.count, road.tryId),
        extra = road.tryId;
      const made = pick.team.filter((id) => !base.team.includes(id)),
        dropped = base.team.filter((id) => !pick.team.includes(id));
      const say = (ids) => ids.map(pokemon).join('、');
      const transition = made.length ? say(dropped) + ' → ' + say(made) : '保留 6 只主力';
      const same = road.count === 6;
      const meta =
        road.profile === 'mine'
          ? '全员异色 · 只套用当前图鉴加成'
          : road.profile === 'common'
            ? '普通传说 · 其余异色 +20%'
            : road.profile === 'plain'
              ? '全员普通版'
              : '全员异色 +20%';
      const label = f.id === 386 ? '形态轮换' : windows(f);
      const title =
        (f.chroma ? '✦ 异色 ' + f.title : f.title + (f.mcap ? ' · 普通捕获' : ' ' + grade(f.t || 5))) +
        (label ? ' · ' + label : '');
      const rates = same ? pct(base.win) : pct(base.win) + ' → ' + pct(pick.win);
      const summary =
        '<div class="ep-card hero">' +
        pair('<b>' + title + '</b>', '<b class="ok">' + rates + '</b>', 'rd-headline') +
        note(transition, base.win > pick.win ? 'warm' : 'ok') +
        note((same ? '主力胜率' : '主力 → 轮换') + ' · ' + meta) +
        (base.win > pick.win ? note('这个假设下轮换效果更差，建议先保留主力。', 'warm') : '') +
        '</div>';
      let test = '';
      if (extra) {
        const name = pokemon(extra);
        let outcome;
        if (pick.same) outcome = note(name + ' 已在参考队伍中。');
        else if (pick.blocked)
          outcome = note(
            (atlas.byId.get(extra).slot === 'dual'
              ? '双占位需要同时空出传说和 Mega 两个名额。'
              : '队员、形态或名额冲突。') + '无法只换一只。',
            'warm',
          );
        else {
          const delta = (pick.next - pick.win) * 100;
          const before = engine.interval(pick.win, pick.n),
            after = engine.interval(pick.next, pick.n);
          const uncertain = Math.abs(delta) < 3 || (before[1] >= after[0] && after[1] >= before[0]);
          outcome =
            note(pokemon(pick.out) + ' → ' + name) +
            pair(
              '<b>' + pct(pick.win) + ' → ' + pct(pick.next) + '</b>',
              rdDelta(delta) + ' 个百分点',
              delta > 0 ? 'ok' : 'warm',
            ) +
            note(
              uncertain
                ? '差距较小或抽样区间重叠，先别为此投入资源。'
                : delta < 0
                  ? '建议保留参考阵容。'
                  : '可考虑在本关换入。',
            );
        }
        test =
          '<div class="ep-card rd-test">' +
          pair('<b>换入对照 · ' + name + '</b>', button('rd-clear', '移除', 'ep-quiet'), 'ep-small') +
          outcome +
          '</div>';
      }
      const lineup =
        '<div class="rd-heading">参考队伍 <span>出场顺序 · 100 级 Ⅴ阶</span></div><div class="ep-grid rd-team" data-squad>' +
        pick.team
          .map((id, i) => {
            const who = atlas.inspect(id, p);
            const incoming = made.includes(id);
            const bonus = road.profile === 'mine' ? ' · +' + pct(p.bonus[db.mons[id].reg]) : '';
            return (
              '<div class="' +
              (incoming ? 'rd-enter' : '') +
              '"><b>' +
              (i + 1) +
              ' ' +
              pokemon(id) +
              '</b><small>' +
              (incoming ? '换上 · ' : '') +
              rdStatus(who) +
              bonus +
              '</small></div>'
            );
          })
          .join('') +
        '</div>';
      return (
        head +
        summary +
        test +
        lineup +
        note('可到固定评分点开任意宝可梦，用「试换」对比这支队伍。') +
        button('rd-list', '去图鉴选一只试换', 'ep-light') +
        more(
          '胜率与换人说明',
          note(
            '按全异色满加成选队，其他假设只复算同一阵容。每队模拟 ' +
              pick.n +
              ' 次，均开启自动换人，无口味加成。仅改变假设，不读取队员实际等级。',
          ) +
            note(
              '试换只替换一名队员，先筛合法位置再独立复算。结果受抽样波动影响，不保证最优。限时和轮换挑战按开放时模拟。',
            ) +
            note('组队限制和培养费用请结合存档核对。不会自动换队或使用道具。'),
        )
      );
    }
    function rdGoals(rows) {
      // 按原始培养顺序分组，再隐藏完成项，避免把替补提前到主力组。
      const groups = [
        ['主力培养顺序', '4 常规 · 1 传说 · 1 Mega', rows.slice(0, 6)],
        ['核心替补', '按对手轮换', rows.slice(6, 8)],
        ['专项替补', '卡关再投入', rows.slice(8)],
      ];
      let html = '', order = 0;
      for (const [title, hint, group] of groups) {
        const pending = group.filter((r) => !r.done);
        if (!pending.length) continue;
        const label = pending.length === group.length ? hint : '还剩 ' + pending.length + ' 只';
        html += '<div class="rd-heading">' + title + ' <span>' + label + '</span></div>';
        for (const row of pending) html += rdMember(row, order++);
      }
      return html;
    }
    function boardStatus() {
      const b = board;
      if (!b.tasks.length) return '';
      const ranking = b.job?.ranking || (b.rows.size === b.tasks.length && b.wantRank && !b.picks);
      const busy = b.rows.size < b.tasks.length || ranking;
      const action = b.error || (b.paused && busy) ? button('board-play', b.error ? '重试' : '继续', 'ep-quiet')
        : busy ? button('board-pause','暂停','ep-quiet') : button('board-refresh','重新试算','ep-quiet');
      const done = ranking ? b.progress?.i || 0 : b.rows.size;
      const total = ranking ? b.progress?.n || 0 : b.tasks.length;
      const headline = b.error ? '试算中断' : b.paused && busy ? '已暂停'
        : ranking ? '正在比较培养收益' : busy ? '试算阵容' : '未通关 ' + total + ' 场';
      return pair(headline + (busy && total ? ' · ' + done + ' / ' + total : ''),action) +
        (busy && total ? '<progress aria-label="计算进度" max="'+total+'" value="'+done+'"></progress>' : '') +
        (b.levelChanged ? pair('<small class="warm">练度有变化，仍显示上次结果</small>',
          button('board-refresh','更新','ep-quiet')) : '') +
        (b.error ? note(text(b.error),'warm') : '');
    }
    function refreshStatus() {
      const el = root?.querySelector('[data-board-status]');
      if (el && road.open && (road.tab === 'pending' || road.tab === 'path')) el.innerHTML = boardStatus();
    }
    function pendingTitle(f) {
      return f.chroma ? '异色' + pokemon(f.foe) + (f.chroma === 1 ? ' · 首胜' : ' · 捕获')
        : name(f) + (f.mcap ? '' : '阶');
    }
    function pendingHint(f) {
      const prev = board.byKey.get(f.parent);
      const gate = prev ? '先过' + (prev.mcap ? '普通捕获' : prev.chroma ? '异色首胜' : grade(prev.t)+'阶') : '';
      const time = {week:'等团战开放',full:'等满月夜',new:'等新月夜',night:'等夜晚',day:'等白天'}[f.wait];
      return [time || (f.live ? '本周团战' : ''),gate].filter(Boolean).join(' · ');
    }
    function pendingTeam({f,current,before}) {
      const valid = before.n > 0;
      const other = current.n && current.team.map(m=>m.u).join() !== before.team.map(m=>m.u).join();
      return '<div class="ep-quick">' +
        (valid ? pair('<b>推荐出场顺序</b>', '<small>'+ before.n +' 场模拟</small>') +
          quickTeam(before.team) + (before.team.length < 6 ? note('留空 '+(6-before.team.length)+' 个位置。'+
            (db.teamRage&&f.tag==='zone'?(db.rev354?'存活队员越少，首领怒气涨得越快。':'已计入少人时首领怒气加速。'):'')) : '') :
          note('没有可用队员，请检查地区限制和队伍。','warm')) +
        (other ? more('原队 · '+pct(current.win),quickTeam(current.team)) :
          note(current.n ? '原队就是这套阵容。' : '原队不可用，未计原队胜率。')) +
        (db.rev41&&f.mega&&(f.chroma===2||f.mcap) ? note(weeklyOdds(f)) :
          f.chroma === 2 && db.directChroma ? note('首次击败异色首领就能投球。显示的是战斗胜率，每胜一场有 '+pct(engine.ballOdds(f))+' 机会捕获。') :
          f.chroma === 2 || f.mcap ? note('这里只计算击败首领的概率，捕获另算。') : '') +
        (f.tag === 'league' ? note('胜率按从头打完整个联盟计算。') : '') +
        (!f.now ? note('后续预演，按目前练度单独计算。') : '') + '</div>';
    }
    function weeklyOdds(f) {
      const live=view?.targets?.find(x=>x.key===f.key)||f;
      return '已投 '+(live.attempts||0)+' 球 · 下一球捕获率 '+pct(engine.ballOdds(live))+'，每胜一场投一球。';
    }
    function pendingRow(f) {
      const row = board.rows.get(f.key), hint = pendingHint(f);
      const title = '<b>' + text(pendingTitle(f)) + '</b>' + (hint ? '<small>'+hint+'</small>' : '');
      if (!row) return '<div class="ep-box" data-queued="'+text(f.key)+'"><div class="ep-pair" style="padding:10px">' +
        '<div class="ep-title">'+ title +'</div><small>待算</small></div></div>';
      const {current,before} = row;
      const rate = q => q.n ? pct(q.win) : '—';
      const team = before.n ? before.team.map(m=>text(monName(m)).replace('✦ ','✦')).join('、') : '暂无可用阵容';
      return '<details class="ep-box" data-pending="'+text(f.key)+'"><summary><div class="ep-title">'+
        pair('<div>'+title+'</div>','<span class="ep-rate">'+rate(current)+' → <b class="'+(before.win>=0.5?'ok':'warm')+'">'+
          rate(before)+'</b></span>') + '<span class="ep-squad">'+team+'</span></div></summary><div class="ep-details"></div></details>';
    }
    function boardEmpty() {
      return note(!board.p.unlocked ? '神奥森林徽章解锁精英挑战。' : '按当前持有和解锁进度，没有待打的关卡。','ok');
    }
    function pendingBody(search = false) {
      if (!board.tasks.length) return boardEmpty();
      const q = road.query.trim().toLowerCase();
      const matches = board.tasks.filter(f => !q || (pendingTitle(f)+' '+engine.label[f.reg] +
        (f.mega?' mega 团战':'')).toLowerCase().includes(q));
      const current = matches.filter(f=>f.now), later = matches.filter(f=>!f.now);
      if (search && matches.length && !(road.later ? later : current).length) road.later = !road.later;
      const list = road.later ? later : current;
      if (!road.later && list.every(f=>board.rows.has(f.key)))
        list.sort((a,b)=>board.rows.get(b.key).before.win-board.rows.get(a.key).before.win);
      if (road.later) {
        const order = new Map(board.p.targets.map((f,i)=>[f.tag+f.id,i]));
        list.sort((a,b)=>order.get(a.tag+a.id)-order.get(b.tag+b.id));
      }
      return '<div class="ep-filters">'+rdNav('board-now','当前 '+current.length,!road.later)+
        rdNav('board-later','后续 '+later.length,road.later)+'</div>'+
        (list.length ? '<div class="rd-heading"><span>点开查看顺序和练度</span><span>原队 → 推荐胜率</span></div>'+
          '<div data-board-list>'+list.map(pendingRow).join('')+'</div>' :
          note(q?'没有匹配的未通关挑战。':road.later?'没有后续关卡。':'目前没有可直接打的关卡。')+
          (q ? button('board-clear','清空搜索','ep-quiet') : ''));
    }
    function refreshRoster(reset = false) {
      const el = root?.querySelector('[data-board-body]');
      if (!el || !road.open || road.tab !== 'pending') return;
      if (reset) { el.innerHTML = pendingBody(true); return; }
      const queued = el.querySelectorAll('[data-queued]');
      if (!queued.length) return;
      for (const node of queued) {
        const row = board.rows.get(node.dataset.queued);
        if (row) node.outerHTML = pendingRow(row.f);
      }
      if (!road.later && root.scrollTop < 60 && !el.querySelector('[data-queued],details[open]'))
        el.innerHTML = pendingBody();
    }
    function pendingPanel() {
      return '<div class="ep-board"><div data-board-status>'+boardStatus()+'</div>' +
        (board.tasks.length ? '<input data-board-query type="search" aria-label="搜索未通关挑战" placeholder="搜索对手、地区或异色" value="'+
          text(road.query)+'">' : '') +
        '<div data-board-body>'+pendingBody()+'</div>' +
        button('advanced','更多 · 资源规划','ep-quiet ep-back') + '</div>';
    }
    function growthRow(x,i) {
      const m = road.p.mons[x.from], s = atlas.inspect(x.id,road.p);
      const gains = x.gains, top = gains[0];
      const stage = g => pendingTitle(board.byKey.get(g.key));
      const detail = m ? (m.id === x.id ? '' : pokemon(m.id)+' → ') + level(m) +
        (x.missing.length ? ' · 缺进化道具' : x.party ? ' · 缺同队成员' : '') : '待获取异色';
      const caption = '<div class="ep-title"><b>'+(i+1)+'. '+(x.sh?'✦ ':'普通 ')+text(pokemon(x.id))+'</b>'+
        '<small>'+text(detail)+'</small><small class="ok">'+text(stage(top))+' '+pct(top.base)+' → '+pct(top.win)+'</small></div>'+
        '<span class="ep-side">收益 '+gains.length+' 关</span>';
      const examples = gains.map(g => pair('<span class="ep-side '+(g.now?'ok':'')+'">'+(g.now?'当前':'后续')+
        '</span> '+text(stage(g)), '<span class="ep-rate">'+pct(g.base)+' → '+pct(g.win)+'</span>', 'ep-small'));
      const line = top.team.map(u=>u < 0 ? {id:x.id,sh:x.sh,r:5,lv:100} : road.p.mons[u]);
      const source = m && !x.sh ? note('在库普通版　'+text(monName(m))+' · '+level(m))+
        (x.missing.length ? note('缺少 '+x.missing.map(resource).join('、'),'warm') : '') : rdPossession(s);
      return '<details class="ep-box" data-grow="'+x.id+'"><summary>'+caption+'</summary><div class="ep-details">'+
        source + rdBill({...s,need:x.need}) + examples.slice(0,3).join('') +
        more(text(stage(top))+' · 练成后阵容','<div class="ep-quick">'+quickTeam(line)+'</div>') +
        (examples.length > 3 ? more('其余 '+(examples.length-3)+' 关',examples.slice(3).join('')) : '') +
        (x.waiting ? more('获取途径',rdWhere(x.id)) : '')+'</div></details>';
    }
    function growthBody() {
      if (!board.tasks.length) return boardEmpty();
      if (!board.picks) return note('先试算剩余关卡，再比较练满每只的收益。') +
        button('mine','先看阵容','ep-light');
      if (!board.picks.length) return note('暂时没有找到能明显提高胜率的培养目标。可以先用现有阵容。','ok');
      const count = board.picks.filter(x=>!x.waiting).length;
      const rows = board.picks.filter(x=>x.waiting === road.waiting);
      return '<div class="ep-filters">'+rdNav('board-ready','已有 '+count,!road.waiting)+
        rdNav('board-waiting','待补齐 '+(board.picks.length-count),road.waiting)+'</div>'+
        (rows.length ? rows.slice(0,road.showAll?rows.length:8).map(growthRow).join('') : note('这一组暂无明显提升。'))+
        (rows.length > 8 ? button('board-more',road.showAll?'收起':'再看 '+(rows.length-8)+' 只','ep-quiet ep-back') : '')+
        more('怎么算的',note('用当前图鉴加成，逐只预演到 100 级Ⅴ阶。先筛选对局合适的候选，再复算换人前后的胜率。单项收益不能相加。')+
          note('只看推荐队胜率低于 95% 的未通关对局。每组内当前关权重是后续的两倍，已覆盖的提升扣除后再排下一只。'+(db.directChroma?'':'相同难度的首胜和捕获只算一次。'))+
          note('先独立复算 384 场，入围后按原关卡场次复测。提升至少 6 个百分点才计入。宝石需求越少，优先级略高。待补齐包括缺异色、道具或同队成员。'));
    }
    function refreshGrowth() {
      const el = root?.querySelector('[data-growth]');
      if (el && road.open && road.tab === 'path') el.innerHTML = growthBody();
    }
    function rdPath() {
      return '<div class="ep-board">'+pair('<b>按剩余关卡培养</b>','<small>目标 100 级 · Ⅴ阶</small>','ep-small')+
        '<div data-board-status>'+boardStatus()+'</div><div data-growth>'+growthBody()+'</div></div>'+
        '<details class="ep-box" data-reference'+(road.reference?' open':'')+'><summary>原培养路线 · 固定参考</summary>'+
        '<div class="ep-details">'+rdReference()+'</div></details>';
    }
    function rdReference() {
      const b = atlas.budget(road.count, road.p),
        t = atlas.summary(road.count),
        cx = atlas.summary(road.count, true);
      const done = b.rows.filter((r) => r.done).length,
        have = b.rows.filter((r) => r.shiny).length;
      const [title, action] = rdNext(b);
      const hero =
        '<div class="ep-card hero"><div class="rd-head"><div><b>' +
        title +
        '</b><small>' +
        action +
        '</small></div>' +
        rdCount() +
        '</div>' +
        rdFarm(b) +
        '</div>';
      const overview = more(
        '<div class="ep-title"><b>异色进度　' +
          have +
          ' / ' +
          road.count +
          '</b><small>含前身 · 练满 ' +
          done +
          ' 只 · 宝石预算</small></div><span>' +
          (b.short ? '升满缺 ' + b.short + ' 颗' : '宝石够用') +
          '</span>',
        note('以全员异色Ⅴ阶为目标，已扣除已有阶数。普通版可过渡，单独保留。') +
          note(
            '还需 ' +
              b.need +
              ' 颗，库存可分配 ' +
              b.used +
              ' 颗。差额折合 ' +
              num(b.cost) +
              ' 碎片，不计经验和进化道具。',
          ) +
          note('前四只常规主力用的宝石属性互不重叠。同一颗宝石只预留一次，不会实际消耗。') +
          b.rows.map((r) => pair(pokemon(r.id), r.short ? '缺 ' + r.short + ' 颗' : '够用', 'ep-amount')).join(''),
      );
      const stats = more(
        '<div class="ep-title"><b>普通Ⅴ阶　' +
          t.high +
          ' / ' +
          t.total +
          ' 关</b><small>胜率达 80% · 平均 ' +
          t.avg.toFixed(1) +
          '%</small><b>✦ 异色首领　' +
          cx.high +
          ' / ' +
          cx.total +
          ' 关</b><small>胜率达 95% · 平均 ' +
          cx.avg.toFixed(1) +
          '%</small></div>',
        pair('普通Ⅴ阶 · 80%', '平均胜率　达标关数', 'ep-small') +
          Array.from({ length: 9 }, (_, j) => {
            const v = atlas.summary(6 + j);
            return pair(
              6 + j + ' 只',
              v.avg.toFixed(1) + '%　' + v.high + ' / ' + v.total,
              'ep-amount' + (j + 6 === road.count ? ' ok' : ''),
            );
          }).join('') +
          pair('异色首领 · 95%', '平均胜率　达标关数', 'ep-small') +
          Array.from({ length: 9 }, (_, j) => {
            const v = atlas.summary(6 + j, true);
            return pair(
              6 + j + ' 只',
              v.avg.toFixed(1) + '%　' + v.high + ' / ' + v.total,
              'ep-amount' + (j + 6 === road.count ? ' ok' : ''),
            );
          }).join('') +
          note(
            '异色首领独立配队，不计联盟。每关从已培养成员中选 6 只。100 级、Ⅴ阶、全异色 +20%，无口味加成，开启自动换人。68 个精英与 6 个联盟等权，昼夜平均，轮换形态合算一关。',
          ) +
          note('整队模拟供长期规划。限时和轮换首领按开放时估算。当前队伍胜率请看「我的存档」。'),
      );
      const choices = more(
        '传说和 Mega 怎么选',
        note('传说　凤王 → 焰白酋雷姆 → 帝牙卢卡') +
          note('Mega　超级班基拉斯 → 超级妙蛙花 → 超级暴鲤龙') +
          note('凤王和焰白酋雷姆分担不同对局。拿到第一只就能先用普通版，优先保留异色。') +
          note('原始盖欧卡同时占两种名额，从零升到Ⅴ阶要 15 颗至尊水属性宝石，建议后期再练。') +
          note('单只高分不代表适合同时上场。优先搭好前 6 只，再按卡关情况补第 7、8 只。'),
      ).replace('<details ', '<details data-choices ');
      return (
        hero +
        overview +
        stats +
        rdGoals(b.rows) +
        choices +
        note('优先异色，先完成常规进化再升阶。传说可先用普通版。双占位会同时用掉传说和 Mega 名额。') +
        button('rd-battle', '查看参考换人', 'ep-light')
      );
    }

    function preference() {
      if (settings.mode === 'free') return '只换队';
      return (
        modes.find((a) => a[0] === settings.mode)[1] + ' · ' + priorities.find((a) => a[0] === settings.shiny)[1]
      );
    }
    function dexTable() {
      const n = view.mons.filter((m) => m.sh).length;
      const rows = Object.entries(engine.label)
        .map(([k, title]) => {
          const d = view.dex[k];
          return (
            '<div class="ep-dex" data-dex="' +
            k +
            '"><span>' +
            title +
            ' <b>+' +
            pct(view.bonus[k]) +
            '</b></span><span>' +
            d.n +
            ' / ' +
            d.total +
            '</span><span>' +
            (d.need ? '差 ' + d.need + ' 种' : '已满') +
            '</span></div>'
          );
        })
        .join('');
      return more(
        '<span class="ep-gold">✦</span> 异色加成 <span class="ep-soft">· 仓库 ' + n + ' 只</span>',
        rows +
          note('每收集该区 10% 的计入物种，加成增加 2 个百分点，最高 20%。传说、幻之和部分任务宝可梦不计入分母。') +
          note(
            '异色神兽和异色 Mega 也享受对应地区加成。精英队最多各带 1 只传说和 1 只 Mega，传说 Mega 同时占两个名额。',
          ),
      );
    }
    function fingerprint(x) {
      let h = 2166136261,
        k = 5381;
      const str = JSON.stringify(x);
      for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i);
        h = Math.imul(h ^ c, 16777619);
        k = Math.imul(k, 33) ^ c;
      }
      return (h >>> 0).toString(36) + '.' + (k >>> 0).toString(36);
    }
    function visibleRaid() {
      // 仅使用游戏已经展示的周首领，名单未加载时由用户手选预演。
      const card = document.querySelector('.rh-hb.mr[data-raid-drawer="mega"] .mr-boss');
      const code = card?.getAttribute('src')?.match(/\/(\d+)\.(?:gif|webp|png)(?:[?#]|$)/)?.[1];
      const drawer = document.querySelector('[data-mr-go]');
      return Number(code || drawer?.getAttribute('data-mr-go')) || 0;
    }
    function snapshot(all = false) {
      const s = readSnapshot().save;
      if (!s || !seedOf(s)) throw Error('请先进入游戏，再点刷新。');
      const b = bundlePath();
      if (!b) throw Error('游戏正在加载，请稍后刷新。');
      const c = clientState(b, s);
      if (!c.elite)
        throw Error(
          c.mode === 'checked' && clientFor(b).elite ? '队伍或图鉴数据不完整，已暂停试算' : checkMessage(c, 'elite'),
        );
      if (!!db.modern !== !!c.modern || !!db.learn252!==!!c.learn252 || !!db.directChroma!==!!c.directChroma || !!db.teamRage!==!!c.teamRage || !!db.rev332!==!!c.rev332 || !!db.megaChroma!==!!c.megaChroma || !!db.rev354!==!!c.rev354 || !!db.rev41!==!!c.rev41 || !!db.splitGod!==!!c.splitGod || priceSource!==c.gemPrices) {
        db = eliteRulesFor(c);
        priceSource=c.gemPrices;
        if(priceSource)db.gemPrices=priceSource.slice();
        engine = createPlanner(db);
        atlas = null;
        resetRoad();
        if (!db.modern && settings.scope === 'mega') settings.scope = 'all';
      }
      if(c.weekly===false&&settings.scope==='mega')settings.scope='all';
      const options = quick || all ? { scope:'all', mode:'free', quality:'normal', road:false } : settings;
      const now=Date.now();
      const published=db.modern&&c.weekly!==false?publishedRaid(cachedSchedule(),now):null;
      const data = engine.read(s, { ...options, now, published, preview:quick || all, noWeekly:c.weekly===false, weekBoss: db.modern ? visibleRaid() : 0 }),
        owner = fingerprint(seedOf(s));
      if (all) return {data, owner};
      if (quick) {
        const last = who === owner ? opponent : '';
        const selected = data.targets.find(f => f.key === last) ||
          data.targets.find(f => last && f.key.split('/')[0] === last.split('/')[0]) ||
          data.targets.find(f => f.tag === 'zone' && f.id === s.adv.zone?.id) ||
          data.targets.find(f => f.live) || data.targets.find(f => f.tag === 'zone' && !f.chroma) || data.targets[0];
        data.focusKey = selected?.key || '';
      }
      // 单关试算只关心实际参战状态，背包和未升级的经验变化不使结果过期。
      const relevant = quick ? [
        data.focusKey, data.targets.find(f=>f.key===data.focusKey), data.targets.map(f=>f.key),
        data.unlocked, data.auto, data.bonus, data.godBonus, data.raid?.next, data.raid?.date,
        data.mons.map(({xp,...unit})=>unit)
      ] : data;
      const key = fingerprint([VERSION, b, owner, quick, options, relevant]);
      return { data, owner, key };
    }
    function pull(restore) {
      const { data, owner, key } = snapshot();
      if (who && who !== owner) {
        resetRoad();
        stop();
        report = null;
        problem = '';
        tab = 'train';
      }
      who = owner;
      view = data;
      if (quick) opponent = data.focusKey;
      sig = key;
      stale = false;
      checkedAt = Date.now();
      if (restore && !quick) {
        const cache = get(dataKey);
        report = null;
        if (cache?.sig === sig && Array.isArray(cache.result?.rows)) {
          report = cache.result;
          savedAt = cache.time;
          if (settings.scope === 'mega') tab = 'teams';
        }
      }
    }
    function options() {
      const free = settings.mode === 'free';
      const threshold = field('threshold', '达标胜率', [
        [0.3, '30%'],
        [0.5, '50%'],
        [0.8, '80%'],
        [0.95, '95%'],
      ]);
      const goal =
        '<div class="ep-fields">' +
        field('mode', '培养目标', modes) +
        (free
          ? threshold
          : field('shiny', '投入偏好', priorities) +
            threshold +
            field('limit', '最多培养', [
              [1, '只看第一步'],
              [2, '2 步'],
              [4, '4 步'],
              [6, '6 步'],
              [10, '10 步'],
            ])) +
        '</div>';
      const scope = field('scope', '关卡范围', [
        ['all', '全部精英'],
        ...(db.modern&&!view.raid?.blocked ? [['mega', '传说超级团战']] : []),
        ['chroma', '仅异色首领'],
        ['regular', '普通精英与联盟'],
        ['zone', '传说与超级'],
        ['league', '仅联盟'],
        ...Object.entries(engine.label),
      ]);
      const quality = field('quality', '复算次数', [
        ['fast', '快速 · 128 次'],
        ['normal', '标准 · 288 次'],
        ['deep', '精细 · 600 次'],
      ]);
      const controls =
        '<div class="ep-fields">' +
        scope +
        quality +
        (!free
          ? field('stock', '经验来源', [
              [0, '允许刷经验'],
              [1, '仅背包道具'],
            ])
          : '') +
        '</div>' +
        (free
          ? ''
          : '<div class="ep-checks">' +
            check('candy', '用糖果') +
            check('rank', '升阶') +
            check('evo', '进化 / Mega') +
            (settings.mode === 'long' ? check('road', '参考固定评分') : '') +
            '</div>') +
        note('按当前等级、背包与组队限制试算。限时关按开放时估算。') +
        (free
          ? ''
          : note(
              settings.shiny === 'only'
                ? '只把资源分给异色，普通队员仍可上场。'
                : settings.shiny === 'prefer'
                  ? '达标收益相近时先养异色，保留明显更强的普通选择。'
                  : '所有队员按试算收益排序。',
            ));
      return goal + more('范围与资源', controls);
    }
    function raidPanel() {
      const group = view.raid;
      if (!group || !view.unlocked) return '';
      if(group.blocked)return note('本周首领规则有变，暂停周团战进度识别。其他精英可照常试算。','warm');
      const focused = settings.scope === 'mega';
      const r = group.raids.find((t) => t.id === ((focused && settings.raidId) || group.live || group.next));
      const roster=group.raids.filter(t=>t.live||t.upcoming).map(t=>pokemon(t.id)).join('、');
      const announced=group.live?'本周 · '+roster:group.next?group.date.slice(5)+' 预告 · '+roster:'';
      const stage = (t) =>
        t.step === 7 ? '普通捕获' : t.step === 6 ? '异色捕获' : t.step ? '精英 ' + grade(t.step) : '已完成';
      const when = group.openDay ? '打开游戏活动页识别本周首领，也可手选预演。' : '巴黎时间周二开放，可提前预演。';
      if (!focused) {
        if (!group.enabled) return '';
        const multiple=group.raids.filter(t=>t.live||t.upcoming).length>1;
        const title = r ? announced + (multiple?' · 选首领':' · '+(r.need?'需持有'+pokemon(r.base):stage(r))) : '传说超级团战 · 选首领预演';
        return button('mega-scope', title, 'ep-light');
      }
      const list = field('raidId', '团战首领', [
        [0, announced || '自动识别首领'],
        ...group.raids.map((t) => [t.id, (t.live?'开放 · ':t.upcoming?'预告 · ':'')+pokemon(t.id) + ' · ' + stage(t)]),
      ]);
      const message = !group.enabled
        ? '通关卡洛斯联盟后解锁。'
        : !r
          ? when
          : r.need
            ? '需持有 ' + pokemon(r.base) + '。'
            : !r.step
              ? '已完成普通和异色捕获。'
              : (r.live ? '本周开放' : r.upcoming ? '下周预告' : '轮换预演') +
                ' · ' +
                stage(r) +
                ([6, 7].includes(r.step) ? ' · 已投 ' + r.attempts + ' 球' : '');
      const steps = more(
        '团战怎么打',
        note(db.rev41?'同组可任选，进度独立。普通捕获 → 精英Ⅰ至Ⅴ → 异色捕获。普通和异色分开累计，失败 250 球后每球增加 0.1 个百分点。':'普通捕获 → 精英Ⅰ至Ⅴ → 异色捕获。两次捕获战每胜一场投一球，单球机会 1%。') +
          note('普通捕获战使用精英Ⅰ阶的战斗参数。捕获成功后再刷新试算。未开放时仅作预演。'),
      );
      return (
        '<div class="ep-card">' +
        pair('<b>传说超级团战</b>', button('all-scope', '返回全部', 'ep-quiet')) +
        '<div class="ep-fields" style="grid-template-columns:1fr">' +
        list +
        '</div>' +
        note(message, r?.live && r.ready ? 'ok' : '') +
        steps +
        '</div>'
      );
    }
    function quickLabel(f) {
      return name(f) + (windows(f) ? ' · ' + windows(f) : '');
    }
    function quickTeam(team) {
      return '<div class="ep-grid">' + team.map((m,i) =>
        '<div><i>'+(i+1)+'</i><b class="'+(m.sh?'spark':'')+'">'+text(monName(m))+
        '</b><small>Lv.'+m.lv+(m.r?' · '+grade(m.r)+'阶':'')+'</small></div>'
      ).join('')+'</div>';
    }
    function quickPanel() {
      const target = view.targets.find(f=>f.key===opponent);
      const preview=view.raid?.raids.filter(r=>r.upcoming)||[];
      const next=preview.find(r=>r.id===view.raid.next)||preview[0];
      const announced=preview.map(r=>{
        const info=r.need?'需持有'+pokemon(r.base):!r.step?'已完成':'';
        return pokemon(r.id)+(!info?'':preview.length===1?' · '+info:'（'+info+'）');
      }).join('、');
      const weekly = view.raid?.blocked ? note('周团战进度识别暂停，其他精英可照常试算。','warm') :
        next&&view.raid.enabled ? note(view.raid.date.slice(5)+' 预告 · '+announced+
          (next.need||!next.step?'':target?.upcoming?' · 提前试算':' · 可在上方选择对手')) : '';
      if (!target) {
        return '<div class="ep-quick">'+weekly+
          note(!view.unlocked ? '获得神奥森林徽章后才能挑战精英。' :
            '没有可试算的下一关。请确认已持有对应宝可梦，或已解锁新的精英挑战。','warm')+
          button('refresh','重新读取存档','ep-light')+'</div>';
      }
      const groups = new Map();
      for (const f of view.targets) {
        const group = f.live?'本周团战':f.upcoming?'下周预告':f.tag==='league'?'联盟':f.chroma?'异色首领':engine.label[f.reg]||'精英';
        if (!groups.has(group)) groups.set(group,[]);
        groups.get(group).push(f);
      }
      const select = '<label><span>选择对手</span><select data-opponent aria-label="选择对手">'+
        [...groups].map(([group,list])=>'<optgroup label="'+text(group)+'">'+
          list.map(f=>'<option value="'+text(f.key)+'"'+(f.key===opponent?' selected':'')+'>'+
            text(quickLabel(f))+'</option>').join('')+'</optgroup>').join('')+'</select></label>';
      const row = report?.rows?.find(r=>r.f.key===target.key);
      let content = '';
      if (!row) {
        const team=target.team.map(i=>view.mons[i]).filter(Boolean);
        content=button('start','开始试算','ep-primary')+
          (team.length?'<div><b>当前队伍</b>'+quickTeam(team)+'</div>':'')+
          note('比较 1～6 只的队伍，不升级、不消耗道具。');
      } else {
        const {current,before:best}=row;
        const same = best.team.map(m=>m.u).join()===current.team.map(m=>m.u).join();
        const heading = same?'沿用当前队伍':'推荐出场顺序';
        content='<div class="ep-note warm" data-stale'+(stale?'':' hidden')+'>存档有变化，请重新试算。</div>';
        if (!best.n || !best.team.length) {
          content+=note('没有符合本关限制的队员。请检查队伍和地区解锁进度。','warm');
        } else {
          const capture=target.mcap||target.chroma===2;
          const hint=best.win===0?'这次没打赢，可以去「全图鉴」看先练谁。':
            capture?'这里显示战斗胜率，获胜后另算捕获概率。':target.tag==='league'?'胜率按打完整个联盟计算。':'';
          const alt=row.alternate;
          const size=q=>q.team.length===6?'满编':q.team.length+' 只';
          const compare=alt?'<details class="ep-box" data-size-compare><summary>'+
            size(alt)+'方案 · 胜率 '+pct(alt.win)+'</summary><div class="ep-details">'+
            pair(size(best)+' · 推荐',best.actions.toFixed(1)+' 次行动 / 场')+
            pair(size(alt)+' · 对照',alt.actions.toFixed(1)+' 次行动 / 场')+
            '<small>按双方行动机会和反击估算，含败局。群攻计一次，实际用时会受动画影响。</small>'+
            quickTeam(alt.team)+'</div></details>':'';
          content+='<div class="ep-card hero" data-fight="'+text(target.key)+'"><div class="ep-stats">'+
            '<div>原队胜率<b>'+(current.n?pct(current.win):'—')+'</b></div>'+
            '<div>推荐胜率<b class="ok">'+pct(best.win)+'</b></div></div></div>'+
            '<div data-recommended>'+pair('<b>'+heading+' · '+size(best)+'</b>','<small>模拟 '+best.n+' 次</small>')+quickTeam(best.team)+'</div>'+
            (best.team.length<6 && alt && best.win>0 ? note('留空 '+(6-best.team.length)+' 个位置，按上方顺序出场。'):'')+
            compare+(hint?note(hint):'');
        }
        content+=button('start','重新试算','ep-quiet');
      }
      const odds=db.rev41&&target.mega&&(target.mcap||target.chroma===2) ? note(weeklyOdds(target)) : '';
      return '<div class="ep-quick">'+select+odds+content+weekly+'</div>';
    }
    function home() {
      const all = view.mons.length,
        areas = view.targets.length,
        cx = view.targets.filter((f) => f.chroma).length;
      const meta =
        pair('<b>精英培养</b>', '<span class="ep-pill">只读试算</span>', 'ep-lead') +
        '<div class="ep-stats"><div><b>' +
        all +
        '</b>可选队员</div><div><b>' +
        areas +
        '</b>待打关卡</div><div><b>' +
        Object.keys(db.gems).reduce((s, k) => s + (view.wallet[k] || 0), 0) +
        '</b>宝石</div></div>';
      let info = !view.unlocked
        ? '尚未解锁地下大洞窟，获得神奥森林徽章后再来。'
        : !areas
          ? '当前范围没有可试算的下一阶。请检查关卡范围或解锁进度。'
          : '';
      const focus = settings.scope === 'chroma';
      if (view.unlocked && focus && !areas)
        info = '当前没有待挑战的异色首领。先通关普通Ⅴ阶，已捕获的首领会自动移除。';
      const shortcut =
        settings.scope === 'mega'
          ? ''
          : focus
            ? button('all-scope', '查看全部精英', 'ep-light')
            : cx
              ? button('cx-scope', '✦ 专攻异色首领 · ' + cx + ' 关 · 目标 95%', 'ep-light')
              : '';
      const hint =
        settings.mode === 'free'
          ? '用现有仓库找队伍，不考虑任何培养。'
          : settings.mode === 'long'
            ? settings.road
              ? '兼顾当前和后一阶。收益相近时，优先全图鉴主力和替补。'
              : '兼顾当前和后一阶，优先能多次上场的队员。'
            : settings.mode === 'save'
              ? '优先用较少的资源提高胜率。'
              : '先找不花资源的队伍，再比较培养收益。';
      return (
        '<div class="ep-card hero">' +
        meta +
        '</div>' +
        '<div class="ep-actions">'+raidPanel()+shortcut+'</div>' +
        options() +
        (settings.scope === 'mega' && view.unlocked ? '' : note(info || hint, info ? 'warm' : '')) +
        (info ? (view.unlocked&&!['mega','all','chroma'].includes(settings.scope) ? button('all-scope','查看全部待打关卡','ep-light') : '') :
          button('start', '开始试算', 'ep-primary')) +
        note(
          focus
            ? '显示战斗胜率。每胜一场投一球，基础捕获率 ' + pct(db.chroma.catch) + '。'
            : '只读存档，不换队、不消耗道具。',
        ) +
        dexTable() +
        (!view.auto ? note('游戏的自动换人已关闭，联盟按上场顺序计算。', 'warm') : '') +
        (view.unknown ? note('有 ' + view.unknown + ' 只资料不全，已排除。', 'warm') : '') +
        (view.link ? note('地区尚未连通，已按队员所属地区分组。') : '') +
        button('refresh', '刷新存档', 'ep-quiet')
      );
    }
    function stage(x) {
      if (!loading || !root) return;
      const line = {
        box: '正在挑选队员',
        train: '比较培养方案',
        validate: '检查培养收益',
        audit: '独立复算',
        done: '已完成',
      };
      const ratio = x.i / Math.max(1, x.n);
      const v =
        x.phase === 'box'
          ? ratio * (x.limit ? 0.2 : 0.5)
          : x.phase === 'audit'
            ? (x.limit ? 0.8 : 0.5) + ratio * (x.limit ? 0.2 : 0.5)
            : x.phase === 'done'
              ? 1
              : 0.2 +
                (0.6 * (x.round - 1 + (x.phase === 'validate' ? 0.9 + ratio * 0.1 : 0.9 * ratio))) /
                  Math.max(1, x.limit);
      const bar = root.querySelector('progress');
      if (!bar) return;
      bar.value = v;
      root.querySelector('[data-stage]').textContent =
        line[x.phase] + (x.round && ['train', 'validate'].includes(x.phase) ? ' · 第 ' + x.round + ' 步' : '');
      root.querySelector('[data-now]').textContent =
        (x.key ? title(x.key) + '  ' : '') + Math.min(x.n, x.i + 1) + ' / ' + x.n;
    }
    function stop() {
      if (!loading) return;
      loading.stop = true;
      clearTimeout(loading.timer);
      loading.worker?.terminate();
      loading = null;
    }
    function start() {
      stop();
      const selected=opponent;
      problem = '';
      tab = 'train';
      filter = 'all';
      detailKey = '';
      try {
        pull(false);
      } catch (e) {
        problem = e.message;
        report = null;
        view = null;
        paint();
        return;
      }
      if (!view.targets.length || (quick && selected !== opponent)) {
        report = null;
        if (quick && view.targets.length) problem='关卡进度已更新，请确认对手再试算。';
        paint();
        return;
      }
      const work = (loading = { stop: false }),
        data = quick ? {...view, targets:view.targets.filter(f=>f.key===opponent)} : view,
        id = sig,
        user = who,
        opts = quick ? {mode:'free',quality:'normal',road:false,single:true,
          repeats:engine.remaining(data)[0]?.now ? 1280 : 640} : { ...settings };
      report = null;
      paint();
      const fail = (err) => {
        if (loading === work) {
          stop();
          problem = '试算未完成。' + (err?.message || err || '请重新试算。');
          paint();
        }
      };
      try {
        if (opts.mode === 'long' && opts.road)
          opts.merit = data.targets.every((f) => f.chroma) ? roadModel().cxMerit : roadModel().merit;
      } catch (e) {
        fail(e);
        return;
      }
      function finish(r) {
        if (work !== loading) return;
        if (!r?.rows?.length) return fail('没有得到可用的队伍结果。');
        stop();
        let here;
        try {
          here = snapshot();
        } catch {
          here = null;
        }
        if (!here || user !== here.owner) {
          view = null;
          problem = '存档或账号已切换，结果已丢弃。';
          paint();
          return;
        }
        stale = id !== here.key;
        report = r;
        if (!quick && settings.scope === 'mega') tab = 'teams';
        savedAt = Date.now();
        if (!quick) cacheOK = put(dataKey, { sig: id, result: r, time: savedAt });
        paint();
      }
      async function fallback() {
        if (loading !== work || work.fallback) return;
        work.fallback = true;
        clearTimeout(work.timer);
        work.worker?.terminate();
        const now=root.querySelector('[data-now]');
        if(now)now.textContent='正在本机直接试算…';
        try {
          await new Promise(done=>setTimeout(done,16));
          if(work.stop)return;
          const r = await engine.plan(data, opts, async (progress) => {
            if (work.stop) throw Error('已取消');
            stage(progress);
            if (performance.now() - (work.last || 0) > 18) {
              work.last = performance.now();
              await new Promise((done) => setTimeout(done, 2));
            }
          });
          finish(r);
        } catch (e) {
          fail(e);
        }
      }
      let url;
      try {
        const src =
          createPlanner.toString() +
          '\nself.onmessage=async({data:[db,p,o]})=>{try{const result=await createPlanner(db).plan(p,o,x=>self.postMessage({x}));self.postMessage({result})}catch(e){self.postMessage({error:e.message})}}';
        url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        const worker = (work.worker = new Worker(url));
        worker.onmessage = ({ data: m }) => {
          if (loading !== work || work.fallback) return;
          clearTimeout(work.timer);
          if (m.error) fallback();
          else if (m.x) {
            stage(m.x);
            work.timer=setTimeout(fallback,30000);
          }
          else finish(m.result);
        };
        worker.onerror = (ev) => {
          ev.preventDefault();
          fallback();
        };
        worker.onmessageerror = fallback;
        work.timer=setTimeout(fallback,4000);
        worker.postMessage([db, data, opts]);
      } catch {
        fallback();
      } finally {
        if (url) URL.revokeObjectURL(url);
      }
    }
    const itemNames = {
      'rare-candy': '神奇糖果',
      'exp-candy-s': '经验糖果 S',
      'exp-candy-m': '经验糖果 M',
      'exp-candy-xl': '经验糖果 XL',
      'exp-candy-big': '大经验糖果',
      'thunder-stone': '雷之石',
      'moon-stone': '月之石',
      'fire-stone': '火之石',
      'soothe-bell': '安抚之铃',
      'leaf-stone': '叶之石',
      'sun-stone': '日之石',
      'water-stone': '水之石',
      'kings-rock': '王者之证',
      'link-cable': '联系绳',
      'metal-coat': '金属膜',
      protector: '护具',
      'dragon-scale': '龙之鳞片',
      electirizer: '电力增幅器',
      magmarizer: '熔岩增幅器',
      'ice-stone': '冰之石',
      'shiny-stone': '光之石',
      'dusk-stone': '暗之石',
      'razor-fang': '锐利之牙',
      'razor-claw': '锐利之爪',
      'dawn-stone': '觉醒之石',
      'shed-shell': '美丽空壳',
      'prism-scale': '美丽鳞片',
      'reaper-cloth': '灵界之布',
      'deep-sea-tooth': '深海之牙',
      'deep-sea-scale': '深海鳞片',
      'oval-stone': '浑圆之石',
      sachet: '香袋',
      'whipped-dream': '泡沫奶油',
    };
    function resource(k) {
      if (k[1] === '.' && db.stones[k.slice(2)]) {
        const stone = db.stones[k.slice(2)];
        return (
          (k[0] === 's' ? '闪光' : '普通') +
          db.mons[stone.base].name +
          '进化石' +
          (/-[xy]$/.test(k) ? ' ' + k.at(-1).toUpperCase() : '')
        );
      }
      return db.gems[k] || itemNames[k] || text(k);
    }
    const bill = (x) =>
      Object.entries(x)
        .filter(([, n]) => n > 0)
        .map(([k, n]) => resource(k) + ' × ' + num(n))
        .join('、');
    const cutoff = (rate) => rate >= report.threshold;
    const critical = (q) => {
      const [lo, hi] = engine.interval(q.win, q.n);
      return q.n > 0 && lo < report.threshold && hi >= report.threshold;
    };
    function changesLine(a) {
      let lines = [];
      if (a.from.id !== a.to.id) lines.push(monName(a.to).replace(/^✦ /, ''));
      if (a.from.r !== a.to.r) lines.push(grade(a.from.r) + ' → ' + grade(a.to.r) + ' 阶');
      if (a.from.lv !== a.to.lv) lines.push(a.from.lv + ' → ' + a.to.lv + ' 级');
      else if (a.from.r !== a.to.r) lines.push('回练至 100 级');
      return lines.join(' · ');
    }
    function stepsOf(a) {
      const todo = [];
      if (a.path.length)
        todo.push(
          '进化到 ' +
            a.path
              .map(
                (x) =>
                  db.mons[x.id].name +
                  (x.party
                    ? '（与' + db.mons[x.party].name + '同队升到 ' + x.level + ' 级）'
                    : x.level
                      ? '（需 ' + x.level + ' 级）'
                      : x.key
                        ? '（' + resource(x.key) + '）'
                        : ''),
              )
              .join(' → '),
        );
      for (const step of a.steps) {
        if (step.pay) {
          todo.push('用' + bill(step.pay) + '，升到 ' + grade(step.rank) + ' 阶，回到 5 级');
          continue;
        }
        const tasks = [];
        if (Object.keys(step.candies).length) tasks.push(bill(step.candies));
        if (step.missing) tasks.push('另刷 ' + num(step.missing) + ' 经验');
        if (step.rare) tasks.push('最后用 ' + step.rare + ' 颗神奇糖果');
        todo.push(step.start + ' → ' + step.end + ' 级' + (tasks.length ? '，' + tasks.join('，') : ''));
      }
      return '<ol class="ep-list">' + todo.map((s) => '<li>' + s + '</li>').join('') + '</ol>';
    }
    function traits(m, bonus) {
      const d = db.mons[m.id];
      const sh = m.sh ? '<span class="ep-gold">异色 +' + pct(bonus[d.reg] || 0) + '</span>' : '';
      return [sh, d.lg ? '传说' : '', d.sp === 'mega' ? 'Mega' : ''].filter(Boolean).join(' · ');
    }
    function action(a, i, other = false) {
      const added = a.gained.length,
        next = a.futureGained.length;
      const bonus = { ...view.bonus };
      if (!other) for (const prior of report.steps.slice(0, i)) Object.assign(bonus, prior.boost);
      Object.assign(bonus, a.boost);
      const used = (rows) => rows.filter((row) => row.after.team.some((m) => m.u === a.to.u)).length;
      const reuse = other
        ? ''
        : note(
            '计划上场 · 当前 ' +
              used(report.rows) +
              ' 关' +
              (report.future.length ? ' · 后阶 ' + used(report.future) + ' 关' : ''),
          );
      const types = traits(a.to, bonus);
      const kind = types
        ? types +
          (a.to.sh ? ' · ' + engine.label[db.mons[a.to.id].reg] : '') +
          (Object.keys(a.boost).length ? ' · 图鉴升档' : '')
        : '';
      const delta = [added ? '+' + added + ' 关' : '', next ? '后阶 +' + next : ''].filter(Boolean).join('<br>');
      const headline =
        '<span class="ep-order">' +
        (other ? '↗' : i + 1) +
        '</span><div class="ep-title"><b>' +
        monName(a.from) +
        '</b><small>' +
        changesLine(a) +
        '</small></div><span class="' +
        (delta ? 'ok' : 'ep-soft') +
        '">' +
        (delta || '提升进度') +
        '</span>';
      const mark =
        settings.mode === 'long' && settings.road && !report.rows.every((r) => r.f.chroma) ? goalMark(a.to.id) : '';
      const addedCx = a.gained.filter((key) => find(key)?.chroma).length;
      const info =
        (addedCx ? note('✦ 异色首领新增达标 ' + addedCx + ' 关', 'ok') : '') +
        (mark ? note(mark, 'ok') : '') +
        pair('当前 ' + level(a.from), kind ? kind : engine.label[a.from.reg] || '', 'ep-small') +
        reuse +
        (a.missing
          ? note('用完计划内糖果，还需 ' + amount(a.missing) + ' 经验', 'warm')
          : note('现有资源够用', 'ok')) +
        (other
          ? '<div class="ep-cost">' + (bill(a.spend) || '只需练级') + '</div>'
          : '<details class="ep-recipe"><summary>材料和练级顺序</summary>' +
            (a.gemValue ? note('宝石参考价 ' + num(a.gemValue) + ' 碎片，使用库存即可。') : '') +
            stepsOf(a) +
            '</details>');
      function links(data, wins) {
        const best = data
          .slice()
          .sort(
            (x, y) =>
              Number(wins.includes(y.key)) - Number(wins.includes(x.key)) ||
              y.after - y.before - (x.after - x.before) ||
              y.progress - y.fromProgress - (x.progress - x.fromProgress),
          );
        const items = best.filter(
          (x) => wins.includes(x.key) || x.before !== x.after || Math.abs(x.progress - x.fromProgress) > 0.03,
        );
        return items
          .slice(0, Math.max(3, wins.length))
          .map((x) => {
            const value =
              x.before === 0 && x.after === 0
                ? '进度 ' + pct(x.fromProgress) + ' → ' + pct(x.progress)
                : pct(x.before) + ' → ' + pct(x.after);
            return button(
              'focus',
              '<span>' +
                title(x.key) +
                '</span><span class="' +
                (wins.includes(x.key) ? 'ok' : '') +
                '">' +
                value +
                ' ›</span>',
              'ep-link',
              'data-id="' + x.key + '"',
            );
          })
          .join('');
      }
      const list = links(a.impact, a.gained),
        fore = links(a.futureImpact, a.futureGained);
      const lost = [...a.lost, ...a.futureLost];
      const hint = lost.length ? note('此步可能暂时失去 ' + lost.map(title).join('、'), 'warm') : '';
      return more(
        headline,
        info +
          hint +
          (!other && list ? note('当前关卡') + list : '') +
          (!other && fore ? note('后阶预演') + fore : ''),
        i === 0 && !other,
      );
    }
    function training() {
      let t = '';
      if (report.steps.length) {
        if (report.future.length) t += note('按顺序培养。后阶预计新增 ' + report.futureGain + ' 关，单独统计。');
        else t += note('按顺序培养，资源已逐步扣除。');
        t += report.steps.map((a, i) => action(a, i)).join('');
      } else if (settings.mode === 'free') {
        t += note('只换队模式不分配资源。到「配队」查看各关阵容。');
      } else if (report.before === report.rows.length) {
        t += note('当前关卡都能达标，先不用投入。', 'ok');
      } else {
        t += note('当前条件下没有找到值得优先投入的步骤。先看「配队」里能直接打的关。');
        if (settings.shiny === 'only') t += note('只练异色会跳过普通队员的培养，可以改为优先异色。');
        if (settings.stock) t += note('可以允许刷经验后再算一次。');
      }
      const free = report.rows.filter((r) => cutoff(r.before.win) && !cutoff(r.current.win));
      if (free.length) t += button('filter-free', '只换队也能多过 ' + free.length + ' 关 ›', 'ep-light');
      if (report.alternatives.length && report.steps.length) {
        const seen = new Set();
        const choices = report.alternatives.filter((a) => !seen.has(a.from.u) && seen.add(a.from.u));
        t += more(
          '其他起步选择',
          note('以下按各自单独投入初筛，不与上方方案叠加。') + choices.map((a, i) => action(a, i, true)).join(''),
        );
      }
      return t;
    }
    function lineup(title, q, bonus = view.bonus) {
      if (!q.team.length) return note(title + ' · 还没设置可用队伍');
      return (
        '<div class="ep-lineup">' +
        pair('<b>' + title + (q.team.length<6?' · '+q.team.length+' 只':'') + '</b>', pct(q.win)) +
        '<div class="ep-grid">' +
        q.team
          .map(
            (m) =>
              '<div><b>' +
              monName(m) +
              '</b><small>' +
              level(m) +
              '</small>' +
              (traits(m, bonus) ? '<small>' + traits(m, bonus) + '</small>' : '') +
              '</div>',
          )
          .join('') +
        '</div></div>'
      );
    }
    function encounter(r) {
      const v = r.after,
        f = r.f,
        ok = cutoff(v.win),
        newWin = ok && !cutoff(r.before.win);
      const tags = [
        windows(f),
        !v.n
          ? '无可用队员'
          : f.parent
            ? !r.ready
              ? '前一阶未达标'
              : r.passAfter
                ? '后阶达标'
                : '后阶未达标'
            : newWin
              ? '培养后达标'
              : cutoff(r.before.win)
                ? '现在可打'
                : f.tag === 'zone'
                  ? '平均打掉 ' + pct(v.progress)
                  : '整轮进度 ' + pct(v.progress),
        critical(v) ? '临界' : '',
      ].filter(Boolean);
      const header =
        '<div class="ep-title"><b>' +
        name(f) +
        '</b><small>' +
        tags.join(' · ') +
        '</small></div><span class="' +
        (ok && (!f.parent || r.ready) ? 'ok' : 'ep-soft') +
        '">' +
        (v.n
          ? (report.steps.length ? pct(r.before.win) : r.current.n ? pct(r.current.win) : '—') + ' → ' + pct(v.win)
          : '—') +
        '</span>';
      let info =
        (f.parent ? note('后阶预演 · 先通过 ' + title(f.parent) + ' 才能挑战。') : '') +
        pair('原阵容', r.current.n ? pct(r.current.win) : '未配置', 'ep-small') +
        lineup('不培养，直接组队', r.before);
      const key = (q) => q.team.map((m) => [m.u, m.id, m.r, m.lv].join('_')).join(',');
      if (
        key(v) !== key(r.before) ||
        v.team.some((m) => m.sh && view.bonus[db.mons[m.id].reg] !== report.bonus[db.mons[m.id].reg])
      )
        info += lineup('按计划培养后', v, report.bonus);
      if (v.n) {
        const bounds = engine.interval(v.win, v.n);
        info += note(
          '复算 ' +
            v.n +
            ' 次，胜 ' +
            Math.round(v.n * v.win) +
            ' 次。抽样区间约 ' +
            pct(bounds[0]) +
            ' – ' +
            pct(bounds[1]) +
            '。' +
            (critical(v) ? '接近门槛，建议精细复算。' : ''),
          critical(v) ? 'warm' : '',
        );
        if (f.tag === 'league' && v.win < 1)
          info += note(
            '同一队打完整轮，最容易在第 ' + (v.falls.indexOf(Math.max(...v.falls)) + 1) + ' 位对手处落败。',
          );
        if (f.tag === 'zone' && v.win === 0)
          info += note('这轮没试出胜场，平均还剩 ' + pct(1 - v.progress) + ' 血量。');
      }
      if (f.mcap || f.chroma === 2) {
        const prob = engine.ballOdds(f),
          rate = v.win * prob;
        info += note(
          '已投 ' +
            (f.attempts || 0) +
            ' 球 · 每胜一场投一球，下一球捕获率 ' +
            pct(prob) +
            '。' +
            (rate > 0
              ? '按推荐胜率估算，接下来 100 场至少捕获一次的概率约 ' + pct(engine.catchWithin(f,v.win)) + '。'
              : ''),
        );
      }
      if (f.mcap) info += note('捕获后解锁精英Ⅰ阶，首领强度相同。');
      if (f.chroma === 1) info += note('异色首胜后才能进入捕获战。两阶段首领强度相同。');
      const stage = f.chroma
        ? 'cx'
        : f.mega && db.modern
          ? f.mcap
            ? 'capture'
            : f.t < 5
              ? 't' + f.t
              : 'regular'
          : 'regular';
      info += button(
        'rd-reference',
        f.mega && db.modern ? '查看团战换人参考' : f.chroma ? '查看异色首领换人参考' : '查看全图鉴Ⅴ阶换人参考',
        'ep-light',
        'data-id="' + (f.foe || f.id) + '" data-boss="' + stage + '"',
      );
      return more(header, info).replace('<details ', '<details data-fight="' + f.key + '" ');
    }
    function teams() {
      const rules = {
        all: () => true,
        cx: (r) => !!r.f.chroma,
        stable: (r) => r.f.chroma && r.before.win >= 0.95,
        free: (r) => !cutoff(r.current.win) && cutoff(r.before.win),
        new: (r) => !cutoff(r.before.win) && cutoff(r.after.win),
        now: (r) => cutoff(r.before.win),
        low: (r) => !cutoff(r.after.win),
      };
      const future = filter === 'future';
      const list = (future ? report.future.slice() : report.rows.filter(rules[filter])).sort(
        (a, b) =>
          Number(!!b.f.live) - Number(!!a.f.live) ||
          Number(b.passAfter && !b.passBefore) - Number(a.passAfter && !a.passBefore) ||
          Number(!!b.f.chroma) - Number(!!a.f.chroma) ||
          b.after.win - a.after.win ||
          b.after.progress - a.after.progress,
      );
      const cx = report.rows.filter((r) => r.f.chroma);
      const fast = cx.length
        ? '<div class="ep-filters">' +
          [
            ...(cx.length < report.rows.length ? [['cx', '✦ 异色 ' + cx.length]] : []),
            ['stable', '换队 ≥95% · ' + cx.filter(rules.stable).length],
          ]
            .map(([k, v]) => button('filter', v, '', 'aria-pressed="' + (k === filter) + '" data-id="' + k + '"'))
            .join('') +
          '</div>'
        : '';
      return (
        fast +
        (filter === 'free' ? note('只展示靠换队新达标的关卡。') : '') +
        '<div class="ep-filters">' +
        [
          ['all', '当前'],
          ['now', '能打'],
          ['new', '新增'],
          ['low', '未达标'],
          ...(report.future.length ? [['future', '后阶']] : []),
        ]
          .map(([k, v]) => button('filter', v, '', 'aria-pressed="' + (k === filter) + '" data-id="' + k + '"'))
          .join('') +
        '</div>' +
        note(
          future
            ? '后阶预演 · ' + list.length + ' 关，预计新增 ' + report.futureGain + ' 关，需前一阶也达标。'
            : (report.steps.length ? '换队后 → 培养后' : '原阵容 → 换队后') + ' · 点开看阵容。限时关按开放时估算。',
        ) +
        (list.map(encounter).join('') || note('这组暂时没有关卡。'))
      );
    }
    function costs() {
      const cash = view.wallet,
        keys = Object.keys(cash).filter((k) => cash[k] !== report.left[k]);
      const missing = report.steps.reduce((s, x) => s + x.missing, 0);
      const gems = report.steps.reduce((s, x) => s + x.gemValue, 0);
      let out = note(
        missing
          ? '另需刷 ' + num(missing) + ' 经验，已扣除计划内糖果。'
          : keys.length
            ? '按此次试算，现有资源够用。'
            : '此方案不消耗道具。',
        missing ? 'warm' : 'ok',
      );
      if (keys.length)
        out +=
          '<div class="ep-card">' +
          pair('<b>道具</b>', '使用 / 持有', 'ep-small') +
          keys
            .map((k) => pair(resource(k), '<b>' + (cash[k] - report.left[k]) + '</b> / ' + cash[k], 'ep-amount'))
            .join('') +
          '</div>';
      if (gems) out += note('所用宝石按商店价折合 ' + num(gems) + ' 碎片。只用已有宝石，无需另付碎片。');
      out +=
        dexTable() +
        more(
          '查看现有宝石与糖果',
          Object.keys(cash)
            .filter((k) => db.gems[k] || k.includes('candy') || k[1] === '.')
            .map((k) => pair(resource(k), num(cash[k]), 'ep-amount'))
            .join('') || note('没有读到这些物资。'),
        );
      return out + note('不计未来奖励、兑换或购买。升阶后需从 5 级重新练起。');
    }
    function results() {
      const r = report;
      const count = r.rows.filter((x) => cutoff(x.after.win) && !cutoff(x.before.win) && critical(x.after)).length;
      const single = settings.scope === 'mega' ? r.rows[0] : null;
      const metric = (k) => (single ? (single[k].n ? pct(single[k].win) : '—') : r[k]);
      const headline = single
        ? name(single.f)
        : r.gained
          ? '培养后新增 ' + r.gained + ' 关达标'
          : r.futureGain
            ? '后阶预计新增 ' + r.futureGain + ' 关'
            : r.steps.length
              ? '先提升进度'
              : '先试试现有队伍';
      const info =
        '<div class="ep-card hero">' +
        pair('<b>' + headline + '</b>', '<span class="ep-pill">门槛 ' + pct(r.threshold) + '</span>', 'ep-lead') +
        '<div class="ep-stats"><div><b>' +
        metric('current') +
        '</b>原阵容</div><div><b>' +
        metric('before') +
        '</b>只换队</div><div><b class="' +
        (!single || cutoff(single.after.win) ? 'ok' : '') +
        '">' +
        metric('after') +
        '</b>培养后</div></div></div>';
      const tabs =
        '<div class="ep-tabs">' +
        [
          ['train', '先练谁'],
          ['teams', '配队'],
          ['cost', '资源'],
        ]
          .map(([k, v]) => button('sub', v, '', 'data-id="' + k + '" aria-pressed="' + (k === tab) + '"'))
          .join('') +
        '</div>';
      const warning =
        '<div class="ep-note warm" data-stale' +
        (stale ? '' : ' hidden') +
        '>存档或游戏时段有变化，结果来自上次快照。' +
        button('start', '重新试算', 'ep-quiet') +
        '</div>';
      const summary = pair(
        '<span>' +
          (r.rows.every((r) => r.f.chroma) ? '✦ 异色首领 · ' : '') +
          preference() +
          '<br>' +
          r.rows.length +
          ' 关 · 每队 ' +
          r.n +
          ' 次</span>',
        button('adjust', '调整方案', 'ep-quiet'),
        'ep-small',
      );
      return (
        warning +
        info +
        summary +
        tabs +
        (count ? note('其中有 ' + count + ' 关接近门槛，先别急着投入。', 'warm') : '') +
        (tab === 'teams' ? teams() : tab === 'cost' ? costs() : training()) +
        more(
          '试算说明',
          note(
            '当前关卡是每个已解锁区域和联盟的第一道未过关卡。长期培养另算后一阶，普通Ⅴ阶之后预演异色首领。联盟止于Ⅴ阶。',
          ) +
            note(
              '使用独立模拟器。夜间、固定天气、等阶衰减、口味、闪光图鉴和禁用招式会影响结果。联盟按整轮通关计算。',
            ) +
            note(
              '分批筛选阵容与培养组合，不保证找到最优解。95% 抽样区间只反映试算波动，游戏实际表现还可能受版本和队伍设置影响。',
            ) +
            (settings.mode === 'long' || settings.mode === 'save'
              ? note('按商店碎片价衡量升阶宝石的成本，兼顾练级经验。')
              : '') +
            (settings.mode !== 'free' && settings.shiny === 'prefer'
              ? note(
                  '初选时，若异色新增达标关数不少，且综合收益达到最优选项的 85%，优先选异色。胜率只计游戏实际加成。',
                )
              : '') +
            (settings.mode === 'long' && settings.road
              ? note(
                  '全图鉴参考只影响选材。综合收益在最佳方案的 90% 以上、当前和后阶达标收益均不减少时，优先选长期常用成员。',
                )
              : '') +
            note('升级优先按当前上限估算。部分特殊进化和限时条件未纳入。操作前请在游戏中核对材料。'),
        ) +
        note(
          (cacheOK ? '本机快照' : '缓存不可用') +
            ' · ' +
            new Date(savedAt).toLocaleString('zh-CN', { hour12: false }) +
            ' · ' +
            clientFor(bundlePath()).label,
        ) +
        button('start', '按最新存档重算', 'ep-light')
      );
    }
    function paint(keep = false) {
      if (!root) return;
      const top = keep ? root.scrollTop : 0;
      const useRoad = road.open && view && !loading;
      const body = useRoad
        ? roadPanel()
        : loading
          ? '<div class="ep-card hero" role="status"><b data-stage>正在准备队伍</b><progress max="1" value="0"></progress><div data-now>计算只在本机进行</div></div>' +
            button('cancel', '取消计算', 'ep-light') +
            note('可以先去看进化石。刷新游戏会中断计算。')
          : !view
            ? button('refresh', '刷新存档', 'ep-light')
            : quick ? quickPanel()
            : report
              ? results()
              : home();
      root.innerHTML = (view && !loading ? roadSwitch() : '') + (problem ? note(text(problem), 'warm') : '') + body;
      if (useRoad && (road.tab === 'pending' || road.tab === 'path')) runBoard();
      if (!quick && report && settings.scope === 'mega' && tab === 'teams' && !road.open && filter === 'all') {
        const detail = root.querySelector('[data-fight]');
        if (detail) detail.open = true;
      }
      root.scrollTop = top;
    }
    function update() {
      problem = '';
      report = null;
      tab = 'train';
      filter = 'all';
      try {
        pull(true);
      } catch (e) {
        view = null;
        problem = e.message;
      }
      paint();
    }
    function click(ev) {
      const target = ev.target.closest('[data-ep]');
      if (!target) return;
      const k = target.dataset.ep;
      if (roadClick(k, target)) return;
      if (k === 'mega-scope') {
        settings.scope = 'mega';
        settings.raidId = 0;
        settings.threshold = 0.95;
        put(prefKey, settings);
        update();
        return;
      }
      if (k === 'cx-scope' || k === 'all-scope') {
        const cx = k === 'cx-scope';
        settings.scope = cx ? 'chroma' : 'all';
        if (cx) {
          settings.threshold = 0.95;
          settings.mode = 'long';
        }
        put(prefKey, settings);
        update();
        return;
      }
      if (k === 'start') start();
      if (k === 'cancel') {
        stop();
        paint();
      }
      if (k === 'refresh') {
        clientFor(bundlePath(), true);
        update();
      }
      if (k === 'adjust') {
        report = null;
        problem = '';
        try {
          pull(false);
        } catch (e) {
          problem = e.message;
          view = null;
        }
        paint();
      }
      if (k === 'filter-free') {
        tab = 'teams';
        filter = 'free';
        paint();
      }
      if (k === 'sub') {
        tab = target.dataset.id;
        paint();
      }
      if (k === 'filter') {
        filter = target.dataset.id;
        paint();
      }
      if (k === 'focus') {
        detailKey = target.dataset.id;
        filter = find(detailKey)?.parent ? 'future' : 'all';
        tab = 'teams';
        paint();
        const item = root.querySelector('[data-fight="' + detailKey + '"]');
        if (item) {
          item.open = true;
          item.scrollIntoView({ block: 'nearest' });
        }
        detailKey = '';
      }
    }
    function optionChanged(ev) {
      const el = ev.target,
        k = el.dataset.key;
      if (el.hasAttribute('data-opponent') && quick && !loading) {
        opponent=el.value;
        update();
        root.querySelector('[data-opponent]')?.focus({preventScroll:true});
        return;
      }
      if (el.dataset.road) {
        roadChange(el);
        return;
      }
      if (!Object.hasOwn(defaults, k)) return;
      const value =
        el.type === 'checkbox'
          ? el.checked
          : k === 'stock'
            ? !!Number(el.value)
            : typeof defaults[k] === 'number'
              ? Number(el.value)
              : el.value;
      settings[k] = value;
      if (k === 'scope' && ['chroma', 'mega'].includes(value)) settings.threshold = 0.95;
      if (k === 'scope' && value === 'mega') settings.raidId = 0;
      put(prefKey, settings);
      const open = el.closest('details') != null;
      try {
        pull(false);
        problem = '';
      } catch (e) {
        view = null;
        problem = e.message;
      }
      paint(true);
      if (open) {
        const section = root.querySelector('[data-key=scope]')?.closest('details');
        if (section) section.open = true;
      }
      root.querySelector('[data-key="' + k + '"]')?.focus({ preventScroll: true });
    }
    let lastCheck = '';
    function sync(force = false) {
      const here = sr.querySelector('.ep');
      const show = VIEW.page === 'elite' && !CFG.folded && CFG.hud;
      bodyEl.hidden = CFG.folded || VIEW.page === 'elite';
      here.hidden = !show;
      if (!show) return;
      const status = clientFor(bundlePath());
      const checkKey = status.path + '|' + status.mode;
      if (root !== here) {
        lastCheck = checkKey;
        root = here;
        if (!db) {
          db = eliteRulesFor(status);
          engine = createPlanner(db);
          const stored = get(prefKey) || {};
          settings = { ...defaults, ...stored };
          if (!db.modern && settings.scope === 'mega') settings.scope = 'all';
          if (!priorities.some((x) => x[0] === stored.shiny)) {
            settings.mode = 'long';
            settings.shiny = 'prefer';
          }
          if (!modes.some((x) => x[0] === settings.mode)) settings.mode = 'long';
        }
        root.addEventListener('click', click);
        root.addEventListener('change', optionChanged);
        root.addEventListener('input', roadInput);
        root.addEventListener('compositionend', roadInput);
        root.addEventListener('toggle', roadExpand, true);
        root.addEventListener('keydown', (e) => e.stopPropagation());
        if (!loading && !report) update();
        else paint();
        return;
      }
      if (lastCheck !== checkKey) {
        lastCheck = checkKey;
        resetRoad();
        stop();
        update();
        return;
      }
      if (!force && Date.now() - checkedAt < 3500) return;
      checkedAt = Date.now();
      let hereData;
      try {
        hereData = snapshot(road.open);
      } catch {
        hereData = null;
      }
      if (!hereData && !view) return;
      if (!hereData || hereData.owner !== who) {
        resetRoad();
        stop();
        update();
        return;
      }
      if (road.open) {
        const changed = road.sig !== roadKey(hereData.data);
        if (road.tab === 'path' || road.tab === 'pending') {
          const keys = boardKeys(hereData.data);
          if (!board || board.progressKey !== keys.progressKey) {
            if (roadRefresh(hereData)) paint(true);
            return;
          }
          // 挂机练级时不能因普通队员升一级就反复清空整轮计算。
          if (board.rank !== keys.rank) {
            if (!board.levelChanged) { board.levelChanged = true; refreshStatus(); }
            const hint = root.querySelector('[data-road-fresh]');
            if (hint) hint.hidden = true;
            return;
          }
        }
        const hint = root.querySelector('[data-road-fresh]');
        if (hint) hint.hidden = !changed;
        return;
      }
      if (report && hereData.key !== sig && !stale) {
        stale = true;
        const node = root.querySelector('[data-stale]');
        if (node) node.hidden = false;
      }
      if (
        !report &&
        !loading &&
        hereData.key !== sig &&
        (quick || force ||
          !view ||
          JSON.stringify(hereData.data.raid) !== JSON.stringify(view.raid) ||
          hereData.data.targets.length !== view.targets.length ||
          hereData.data.targets.some((f, i) => f.key !== view.targets[i]?.key) ||
          hereData.data.mons.length !== view.mons.length ||
          Object.keys(view.dex).some((k) => hereData.data.dex[k].n !== view.dex[k].n))
      )
        update();
    }
    return { sync };
  })();

  // 全图鉴各候选的对照结果、参考阵容复测记录和获取地点。打开精英培养时按需初始化。
  function readRoadData(){return {"ch":[["kanto","灰色徽章"],
      ["kanto","蓝色徽章"],
      ["kanto","橙色徽章"],
      ["kanto","彩虹徽章"],
      ["kanto","粉红徽章"],
      ["kanto","金色徽章"],
      ["kanto","深红徽章"],
      ["kanto","绿色徽章"],
      ["kanto","冠军之路"],
      ["kanto","四天王：科拿"],
      ["kanto","四天王：希巴"],
      ["kanto","四天王：菊子"],
      ["kanto","四天王：阿渡"],
      ["kanto","联盟冠军"],
      ["johto","飞翼徽章"],
      ["johto","昆虫徽章"],
      ["johto","平原徽章"],
      ["johto","雾徽章"],
      ["johto","冲击徽章"],
      ["johto","钢铁徽章"],
      ["johto","愤怒之湖"],
      ["johto","冰河徽章"],
      ["johto","广播塔"],
      ["johto","升龙徽章"],
      ["johto","冠军之路"],
      ["johto","四天王：一树"],
      ["johto","四天王：阿桔"],
      ["johto","四天王：希巴"],
      ["johto","四天王：梨花"],
      ["johto","联盟冠军"],
      ["johto","白银山"],
      ["hoenn","原石徽章"],
      ["hoenn","拳头徽章"],
      ["hoenn","发电徽章"],
      ["hoenn","热量徽章"],
      ["hoenn","烟囱山"],
      ["hoenn","平衡徽章"],
      ["hoenn","羽毛徽章"],
      ["hoenn","送神山"],
      ["hoenn","心灵徽章"],
      ["hoenn","危机"],
      ["hoenn","雨滴徽章"],
      ["hoenn","冠军之路"],
      ["hoenn","四天王：花月"],
      ["hoenn","四天王：芙蓉"],
      ["hoenn","四天王：波妮"],
      ["hoenn","四天王：源治"],
      ["hoenn","联盟冠军"],
      ["sinnoh","煤炭徽章"],
      ["sinnoh","森林徽章"],
      ["sinnoh","遗迹徽章"],
      ["sinnoh","铺石徽章"],
      ["sinnoh","湿地徽章"],
      ["sinnoh","矿山徽章"],
      ["sinnoh","三座湖"],
      ["sinnoh","冰河徽章"],
      ["sinnoh","银河队基地"],
      ["sinnoh","毁坏的世界"],
      ["sinnoh","灯塔徽章"],
      ["sinnoh","冠军之路"],
      ["sinnoh","四天王：阿柳"],
      ["sinnoh","四天王：菊野"],
      ["sinnoh","四天王：大叶"],
      ["sinnoh","四天王：悟松"],
      ["sinnoh","联盟冠军"],
      ["sinnoh","严酷山"],
      ["unova","三元徽章"],
      ["unova","基础徽章"],
      ["unova","甲虫徽章"],
      ["unova","古代城"],
      ["unova","伏特徽章"],
      ["unova","震动徽章"],
      ["unova","喷射徽章"],
      ["unova","冰柱徽章"],
      ["unova","龙螺旋之塔"],
      ["unova","传说徽章"],
      ["unova","冠军之路"],
      ["unova","四天王：婉龙"],
      ["unova","四天王：越橘"],
      ["unova","四天王：嘉德丽雅"],
      ["unova","四天王：连武"],
      ["unova","N的城堡"],
      ["unova","魁奇思"],
      ["unova","巨人洞窟"],
      ["kalos","虫虫徽章"],
      ["kalos","密阿雷市"],
      ["kalos","巴尔法姆香殿"],
      ["kalos","岩壁徽章"],
      ["kalos","战斗徽章"],
      ["kalos","植物徽章"],
      ["kalos","电压徽章"],
      ["kalos","妖精徽章"],
      ["kalos","超能徽章"],
      ["kalos","闪焰队"],
      ["kalos","冰山徽章"],
      ["kalos","冠军之路"],
      ["kalos","四天王：帕琦拉"],
      ["kalos","四天王：志米"],
      ["kalos","四天王：雁铠"],
      ["kalos","四天王：朵拉塞娜"],
      ["kalos","联盟冠军"],
      ["kalos","打败联盟后"]],"routes":[[0,"1号道路",3,16],
      [0,"1号道路",7,19],
      [0,"2号道路",3,10,13,16],
      [0,"2号道路",4,43],
      [0,"2号道路",7,19,50],
      [0,"常青森林",3,1,10,11,13,14],
      [0,"常青森林",4,43,48],
      [0,"常青森林",7,25],
      [1,"3号道路",3,16,21],
      [1,"3号道路",4,4,35],
      [1,"3号道路",7,27,39,74],
      [1,"月见山",7,35,41,46,74],
      [1,"4号道路",3,21],
      [1,"4号道路",4,43],
      [1,"4号道路",7,19,23,27],
      [1,"金球大桥",3,10,11,13,14,16,69],
      [1,"金球大桥",4,43,48],
      [1,"金球大桥",7,54,63,118,129],
      [2,"5号道路",3,16,69],
      [2,"5号道路",4,43,52],
      [2,"5号道路",7,56,63],
      [2,"6号道路",3,16,69],
      [2,"6号道路",4,43,52],
      [2,"6号道路",7,56,129],
      [2,"11号道路",3,21],
      [2,"11号道路",4,96,104],
      [2,"11号道路",7,23,27,118,129],
      [2,"地鼠洞穴",7,50,51],
      [3,"9号道路",3,21],
      [3,"9号道路",4,4,35],
      [3,"9号道路",7,19,23,27,74],
      [3,"10号道路",3,21],
      [3,"10号道路",4,35,92],
      [3,"10号道路",7,23,27,74,100,118,129],
      [3,"洞窟",7,41,66,74,95],
      [3,"8号道路",3,16,58,69],
      [3,"8号道路",4,37,43,52,88,92],
      [3,"8号道路",7,23,27,56],
      [3,"7号道路",3,16,58,69],
      [3,"7号道路",4,37,43,52,88,92],
      [3,"7号道路",7,23,27,56],
      [4,"宝可梦塔",7,92,93,104,105],
      [4,"12-13号道路",3,16,69,70],
      [4,"12-13号道路",4,43,44,48,92],
      [4,"12-13号道路",7,72,98,118,129,132],
      [4,"14-15号道路",3,16,17,69,70,128],
      [4,"14-15号道路",4,43,44,48,49,92],
      [4,"14-15号道路",7,132],
      [4,"狩猎地带",3,84,128],
      [4,"狩猎地带",4,48,49,92],
      [4,"狩猎地带",7,29,30,32,33,46,47,102,111,113,115,118,123,127,129,147],
      [5,"自行车道",3,21,22,84],
      [5,"自行车道",7,19,20,72,98,118,129],
      [5,"7-8号道路",3,16,58,69,128],
      [5,"7-8号道路",4,37,43,52,88,92],
      [5,"7-8号道路",7,23,27,56],
      [6,"19-20号道路",4,120],
      [6,"19-20号道路",7,72,118,129],
      [6,"无人发电厂",7,25,26,81,82,100,125],
      [6,"双子岛",7,41,42,54,55,79,80,86,87,98,99,131],
      [6,"宝可梦屋",7,4,6,37,58,77,88,89,109,110,126],
      [7,"21号道路",3,16,17],
      [7,"21号道路",4,120],
      [7,"21号道路",7,19,20,72,90,114,116,118,129],
      [7,"1号道路",3,16],
      [7,"1号道路",7,19],
      [7,"常青森林",3,1,10,11,13,14],
      [7,"常青森林",4,43,48],
      [7,"常青森林",7,25],
      [7,"22号道路",3,21,128],
      [7,"22号道路",4,43],
      [7,"22号道路",7,19,29,32,129],
      [8,"23号道路",3,21,22],
      [8,"23号道路",4,35],
      [8,"23号道路",7,23,24,27,28,74,118,129,132],
      [8,"冠军之路",7,41,42,48,49,66,67,74,75,95,104,105],
      [14,"29号道路",3,16,161,165],
      [14,"29号道路",4,155,163,167],
      [14,"29号道路",7,19,102,204],
      [14,"30-31号道路",3,10,13,16,69,152],
      [14,"30-31号道路",4,19,163,167],
      [14,"30-31号道路",7,129,204,206],
      [14,"喇叭芽之塔",7,19,92],
      [15,"32号道路",3,69,187],
      [15,"32号道路",4,41,163,194],
      [15,"32号道路",7,19,23,72,129,179,211],
      [15,"阿露福遗迹",3,20110,20111,20112,20113,20114],
      [15,"阿露福遗迹",4,20115,20116,20117,20118,20119],
      [15,"阿露福遗迹",7,177,201,235,20101,20102,20103,20104,20105,20106,20107,20108,20109],
      [15,"连接洞窟",7,27,41,74,95,118,131,194,195],
      [15,"33号道路",3,21,187,214],
      [15,"33号道路",4,41,163],
      [15,"33号道路",7,19,23,190],
      [15,"呆呆兽之井",7,41,79,118,129],
      [16,"桐树林",3,10,13,152],
      [16,"桐树林",4,41,43,92,163,167],
      [16,"桐树林",7,46,54,129,204],
      [16,"34号道路",4,96,120,163],
      [16,"34号道路",7,19,63,72,98,102,132,204],
      [16,"35号道路",3,165,193],
      [16,"35号道路",4,96,163,167],
      [16,"35号道路",7,29,32,54,63,132],
      [17,"自然公园",3,10,11,12,13,14,15,165,191],
      [17,"自然公园",4,48,49,163,167],
      [17,"自然公园",7,46,123,127,193],
      [17,"36号道路",3,16,58],
      [17,"36号道路",4,37,163,167],
      [17,"36号道路",7,29,32,204,234],
      [17,"37号道路",3,16,17,58],
      [17,"37号道路",4,37,163,167,168],
      [17,"37号道路",7,204,234],
      [17,"烧焦塔",7,19,41,109,126,218],
      [18,"38号道路",3,83,128,209],
      [18,"38号道路",4,20,52,163],
      [18,"38号道路",7,19,81,102,241],
      [18,"39号道路",3,83,128],
      [18,"39号道路",4,20,52,163],
      [18,"39号道路",7,19,81,241],
      [18,"40-41号道路",3,222],
      [18,"40-41号道路",4,120,211],
      [18,"40-41号道路",7,72,73,90,98,129,170,226],
      [19,"漩涡列岛",7,41,72,86,98,99,116,117],
      [19,"39号道路",3,83,128],
      [19,"39号道路",4,20,52,163],
      [19,"39号道路",7,19,81,241],
      [19,"浅葱灯塔",7,72,81,82,98,164,179],
      [20,"42号道路",3,21,22,214],
      [20,"42号道路",4,41],
      [20,"42号道路",7,56,74,118,179,190],
      [20,"擂钵山",7,19,41,66,67,74,118,119,183],
      [20,"43号道路",3,162,203],
      [20,"43号道路",4,48,49,163,164],
      [20,"43号道路",7,129,179,180],
      [20,"愤怒之湖",4,48,163],
      [20,"愤怒之湖",7,102,129,130,204],
      [21,"43号道路",3,162,203],
      [21,"43号道路",4,48,49,163,164],
      [21,"43号道路",7,129,179,180],
      [21,"火箭队基地",7,74,100,101,109],
      [21,"火箭队基地B2",7,74,100,101,109],
      [22,"满金市",4,52,198],
      [22,"满金市",7,19,20,81,88,100,109],
      [22,"地下室",7,19,52,53,88,100,228],
      [22,"广播塔",7,19,88,89,109,110,198,228],
      [23,"44号道路",3,21,69,70,152],
      [23,"44号道路",4,43,44,164],
      [23,"44号道路",7,108,114,223],
      [23,"冰之小径",7,41,42,124,220,225],
      [23,"45-46号道路",3,21],
      [23,"45-46号道路",4,19,39],
      [23,"45-46号道路",7,74,75,207,216,227,231],
      [23,"龙之洞",7,129,148],
      [24,"26号道路",3,77,84,85],
      [24,"26号道路",4,19,20,163],
      [24,"26号道路",7,27,28,72,74],
      [24,"27号道路",3,77,84],
      [24,"27号道路",4,163,194,195],
      [24,"27号道路",7,23,24,72,74,90],
      [24,"冠军之路",7,42,74,75,95,111,217,232],
      [30,"22号道路",3,21,84,154,182],
      [30,"22号道路",4,43],
      [30,"22号道路",7,19,29,32,77,129],
      [30,"28号道路",3,84,216],
      [30,"28号道路",4,215,217],
      [30,"28号道路",7,77,78,114,231],
      [30,"白银山",7,42,55,75,95,195,215,246],
      [30,"山顶",4,200],
      [30,"山顶",7,55,75,95,195,215,246],
      [31,"101号道路",3,252,265],
      [31,"101号道路",7,261,263],
      [31,"102-103号道路",3,265,273,278],
      [31,"102-103号道路",4,255],
      [31,"102-103号道路",7,129,183,261,263,270,280],
      [31,"104号道路",3,265,276,278],
      [31,"104号道路",7,129,183,261,263],
      [31,"橙华森林",3,265,276],
      [31,"橙华森林",7,261,263,285,287],
      [32,"116号道路",3,276,300],
      [32,"116号道路",7,39,63,261,263,290,293],
      [32,"卡绿隧道",7,74,293],
      [32,"105-106号道路",3,278],
      [32,"105-106号道路",7,72,129,320],
      [32,"石之洞窟",7,41,63,74,296,299,302,303,304],
      [33,"107-108号道路",3,278,279],
      [33,"107-108号道路",7,72,129,320],
      [33,"弃船",7,72,129],
      [33,"109号道路",3,278,279],
      [33,"109号道路",7,72,129,320,341],
      [33,"110号道路",3,278],
      [33,"110号道路",4,43],
      [33,"110号道路",7,72,129,261,263,309,311,312,316],
      [34,"117号道路",3,315],
      [34,"117号道路",4,43,313,314],
      [34,"117号道路",7,118,129,183,261,263,341],
      [34,"112号道路",7,66,74,183,322],
      [34,"火焰小径",7,37,66,88,109,255,322,324],
      [34,"113号道路",4,37],
      [34,"113号道路",7,27,74,227,327],
      [34,"凹凸山道",7,66,74,322,325],
      [35,"114号道路",3,333,335],
      [35,"114号道路",4,336],
      [35,"114号道路",7,74,129,183,270,273,339],
      [35,"流星瀑布",3,338],
      [35,"流星瀑布",4,337],
      [35,"流星瀑布",7,41,118,129,339,371],
      [36,"111号道路沙漠",3,331],
      [36,"111号道路沙漠",7,27,74,328,343],
      [36,"幻影之塔",7,27,328],
      [36,"新紫堇",7,81,100],
      [36,"卡绿隧道",7,74,293],
      [36,"104号道路",3,265,276,278,279],
      [36,"104号道路",7,129,183,261,263],
      [37,"118号道路",3,278],
      [37,"118号道路",4,261],
      [37,"118号道路",7,72,129,263,309,318],
      [37,"123号道路",3,203,278],
      [37,"123号道路",4,43,44,353,355],
      [37,"123号道路",7,72,129,261,263,352],
      [37,"119号道路",3,252,278,357],
      [37,"119号道路",4,43],
      [37,"119号道路",7,72,129,263,318,352],
      [37,"120号道路",3,254],
      [37,"120号道路",4,43],
      [37,"120号道路",7,118,129,183,261,263,339,352],
      [38,"121号道路",3,203,278],
      [38,"121号道路",4,43,44,353,355],
      [38,"121号道路",7,72,129,261,263,320],
      [38,"狩猎地带",3,84,127,214],
      [38,"狩猎地带",4,43,44],
      [38,"狩猎地带",7,25,54,74,111,177,202,203],
      [38,"122号道路",3,278,279],
      [38,"122号道路",7,72,129,318,320],
      [38,"送神山",7,37,307,353,355],
      [38,"送神山山顶",3,278],
      [38,"送神山山顶",4,353,355],
      [38,"送神山山顶",7,37,74,307,358],
      [38,"海洋队基地",7,81,100],
      [39,"124号道路",3,278,279],
      [39,"124号道路",4,170],
      [39,"124号道路",7,72,129,318,320],
      [39,"125号道路",3,278,279],
      [39,"125号道路",4,120,170],
      [39,"125号道路",7,72,129,318,320,341],
      [39,"浅滩洞穴",7,41,72,129,320,363],
      [39,"冰之间",7,41,361,363],
      [40,"熔岩队基地",7,74,322,324],
      [40,"128号道路",3,278,279],
      [40,"128号道路",4,170],
      [40,"128号道路",7,72,116,129,320,370],
      [40,"海底",7,170,366,369],
      [40,"海底洞窟",7,41,72,129,320],
      [41,"126号道路",3,278,279],
      [41,"126号道路",4,170],
      [41,"126号道路",7,72,129,318,320],
      [41,"觉醒祠堂",7,41,302,303],
      [41,"127号道路",3,278,279],
      [41,"127号道路",4,170],
      [41,"127号道路",7,72,129,318,320],
      [41,"129-131号道路",3,278,279],
      [41,"129-131号道路",4,170],
      [41,"129-131号道路",7,72,129,318,320],
      [41,"132-134号道路",3,278,279],
      [41,"132-134号道路",4,170],
      [41,"132-134号道路",7,72,116,129,318,320],
      [42,"彩幽市",3,278,279],
      [42,"彩幽市",4,170],
      [42,"彩幽市",7,72,116,129,320,370],
      [42,"冠军之路",7,41,74,118,257,293,296,302,303,304,307,339],
      [48,"201号道路",3,387,396],
      [48,"201号道路",4,390,401],
      [48,"201号道路",7,399],
      [48,"心齐湖",3,396],
      [48,"心齐湖",4,401],
      [48,"心齐湖",7,54,118,129,399],
      [48,"202号道路",3,387,396],
      [48,"202号道路",4,401],
      [48,"202号道路",7,399,403],
      [48,"203号道路",3,396],
      [48,"203号道路",4,41,390,401],
      [48,"203号道路",7,54,63,118,129,399,403],
      [48,"黑金闸口",7,41,54,74],
      [48,"黑金炭坑",7,41,74,95],
      [49,"204号道路",3,265,387,396],
      [49,"204号道路",4,41,390,401],
      [49,"204号道路",7,54,118,129,315,399,403],
      [49,"花苑花田",3,267,396],
      [49,"花苑花田",4,268,269,401],
      [49,"花苑花田",7,315,399,417,427],
      [49,"205号道路（南）",3,278],
      [49,"205号道路（南）",4,401],
      [49,"205号道路（南）",7,72,399,417,418,422],
      [49,"山谷发电厂",3,278],
      [49,"山谷发电厂",4,425],
      [49,"山谷发电厂",7,72,399,403,417,418,422],
      [49,"百代森林",3,267],
      [49,"百代森林",4,92,163,198,200,269,401],
      [49,"百代森林",7,266,268,315,399,427],
      [49,"森之洋馆",4,200,355],
      [49,"森之洋馆",7,92],
      [49,"205号道路（东）",3,265],
      [49,"205号道路（东）",4,163,401],
      [49,"205号道路（东）",7,54,129,268,315,339,399,417,418,422],
      [50,"206号道路",4,41,434],
      [50,"206号道路",7,66,74,77,207,402,436],
      [50,"迷幻洞窟",7,41,74,95,436,443],
      [50,"207号道路",4,41,401],
      [50,"207号道路",7,66,74,77],
      [50,"天冠山",7,35,41,66,74,75,129,299,307,339,358,436],
      [50,"208号道路",4,41],
      [50,"208号道路",7,54,66,129,280,307,315,339,399,400],
      [50,"互动广场",4,425],
      [50,"互动广场",7,25,35,54,417,427],
      [51,"209号道路",3,396,397],
      [51,"209号道路",4,41,92,355],
      [51,"209号道路",7,54,113,118,129,185,280,315,400],
      [51,"迷失塔",7,41,42,92,198,200,355],
      [51,"随意遗迹",3,20110,20111,20112,20113,20114],
      [51,"随意遗迹",4,20115,20116,20117,20118,20119],
      [51,"随意遗迹",7,41,63,201,436,20101,20102,20103,20104,20105,20106,20107,20108,20109],
      [51,"210号道路（南）",3,397],
      [51,"210号道路（南）",4,163,164],
      [51,"210号道路（南）",7,74,77,113,122,123,315,402],
      [51,"215号道路",3,397],
      [51,"215号道路",4,41],
      [51,"215号道路",7,63,74,77,108,123,183,402],
      [52,"214号道路",4,41,228,434],
      [52,"214号道路",7,54,74,75,77,111,118,129,185,203,402],
      [52,"遗迹迷隧道",7,41,74,449],
      [52,"立志湖畔",3,397],
      [52,"立志湖畔",7,74,75,203,228,400,402],
      [52,"213号道路",3,278,279,441],
      [52,"213号道路",7,72,223,418,419,42201],
      [52,"大湿地",3,193],
      [52,"大湿地",4,163,164,451],
      [52,"大湿地",7,54,79,114,183,194,195,400,453,454,455,42301],
      [52,"212号道路（南）",4,163],
      [52,"212号道路（南）",7,72,194,195,223,315,339,400,402,418,453,42201],
      [52,"自豪的后院",3,396,397],
      [52,"自豪的后院",4,163],
      [52,"自豪的后院",7,25,35,39,52,77,113,183,311,312,315,352,402,417,427],
      [52,"212号道路（北）",3,280,396,397],
      [52,"212号道路（北）",7,54,118,129,183,281,315,402],
      [53,"210号道路（北）",4,92,163,164,200,355],
      [53,"210号道路（北）",7,54,66,67,123,129,307,333,339,400],
      [53,"211号道路",3,77],
      [53,"211号道路",4,41,163,164],
      [53,"211号道路",7,66,67,74,75,307,358,399,436],
      [53,"天冠山（211号道路）",7,41,66,74,299,307,436],
      [53,"218号道路",3,278,431,441],
      [53,"218号道路",7,72,122,129,419,422,423,456],
      [54,"钢铁岛海岸",3,90],
      [54,"钢铁岛海岸",7,72,73,129,130,211,278,279,456,457],
      [54,"钢铁岛",7,41,42,74,75,95,208],
      [54,"干涸的立志湖",3,397],
      [54,"干涸的立志湖",4,164],
      [54,"干涸的立志湖",7,54,55,118,129,358,400],
      [54,"心齐湖",3,396],
      [54,"心齐湖",4,164,401],
      [54,"心齐湖",7,54,118,129,399],
      [55,"天冠山（216号道路）",7,35,41,42,66,67,74,75,299,307,436],
      [55,"216号道路",4,41,164,361],
      [55,"216号道路",7,67,75,215,307,459],
      [55,"217号道路",3,307],
      [55,"217号道路",4,41,164,361],
      [55,"217号道路",7,67,215,220,308,459],
      [55,"睿智湖畔",3,74],
      [55,"睿智湖畔",4,35,41,163,164,200,361],
      [55,"睿智湖畔",7,66,67,215,220,307,308,459],
      [55,"睿智湖",4,164,361],
      [55,"睿智湖",7,54,55,118,129,215,358,400,459],
      [57,"天冠山",7,35,41,42,67,75,299,308,358,436,437],
      [57,"积雪的天冠山",4,35,42,164,359],
      [57,"积雪的天冠山",7,67,299,308,358,437,459,460],
      [57,"送行之泉",4,41,42,163,164,211],
      [57,"送行之泉",7,54,55,74,75,118,119,129,130,355,356,358,396,397,399,400],
      [58,"219号道路",3,90],
      [58,"219号道路",4,170],
      [58,"219号道路",7,72,73,129,130,278,279,366,456,457],
      [58,"220号水路",4,211],
      [58,"220号水路",7,72,73,129,130,170,171,278,279,456,457],
      [58,"221号道路",3,90,389],
      [58,"221号道路",4,170],
      [58,"221号道路",7,72,73,129,130,185,203,278,279,315,366,418,419,422,423,434,435,456,457],
      [58,"222号道路",3,278,431,441],
      [58,"222号道路",4,392,434],
      [58,"222号道路",7,72,81,122,125,223,419,42201,42301],
      [59,"223号水路",3,279],
      [59,"223号水路",7,73,129,130,223,224,226,456,457],
      [59,"冠军之路",7,42,64,67,75,82,95,111,112,184,208,308,419],
      [65,"225号道路",3,22],
      [65,"225号道路",4,354,435],
      [65,"225号道路",7,20,55,61,67,75,129,315,339],
      [65,"226号水路",3,22,278,279],
      [65,"226号水路",4,354],
      [65,"226号水路",7,20,67,73,75,86,116,363,369],
      [65,"227号道路",3,22],
      [65,"227号道路",4,42,354],
      [65,"227号道路",7,61,75,110,111,112,227,322,323],
      [65,"228号道路",3,331],
      [65,"228号道路",7,50,51,111,112,332,449,450],
      [65,"严酷山",7,42,67,75,95,110,112,126,218,219,227,322,323],
      [66,"1号道路",3,55001],
      [66,"1号道路",4,550],
      [66,"1号道路",7,504,506],
      [66,"2号道路",7,504,506,509],
      [66,"梦的遗址",7,504,509,517],
      [67,"3号道路",3,55001],
      [67,"3号道路",4,550],
      [67,"3号道路",7,504,506,509,519,522],
      [67,"泉源洞穴",7,524,527,550,55001],
      [67,"3号道路（东）",3,55001],
      [67,"3号道路（东）",4,550],
      [67,"3号道路（东）",7,504,506,509,519,522],
      [68,"矢车森林",3,495,548,55001],
      [68,"矢车森林",4,546,550,570],
      [68,"矢车森林",7,519,520,532,535,538,539,540,541,543,544],
      [68,"矢车森林（东）",3,495,548,55001],
      [68,"矢车森林（东）",4,546,550,570],
      [68,"矢车森林（东）",7,519,520,532,535,538,539,540,541,543,544],
      [69,"4号道路",7,551,554,559,592],
      [69,"荒野名胜区",7,551,554,557,559,561],
      [69,"古代城",7,551,552,562],
      [70,"4号道路（北）",7,551,554,559,592],
      [70,"16号道路",3,577],
      [70,"16号道路",4,574],
      [70,"16号道路",7,510,568,572],
      [70,"5号道路",3,577],
      [70,"5号道路",4,574],
      [70,"5号道路",7,510,568,572],
      [71,"帆巴吊桥",7,580],
      [71,"冷冻仓库",7,507,532,572,582],
      [72,"6号道路",3,55001],
      [72,"6号道路",4,550],
      [72,"6号道路",7,520,541,582,588,590],
      [72,"6号道路（北）",3,55001],
      [72,"6号道路（北）",4,550],
      [72,"6号道路（北）",7,520,541,582,588,590],
      [72,"电气石洞穴",7,525,595,597,599,602],
      [72,"吹寄洞穴",7,525,527],
      [73,"7号道路",7,505,520,523,590,613],
      [73,"天堂之塔",7,605,607],
      [73,"7号道路（北）",7,505,520,523,590,613],
      [73,"罗斯山",7,525,527,533,613,615],
      [74,"雪花湿地",7,536,616,618],
      [74,"8号道路",7,536,616,618],
      [74,"龙螺旋之塔",7,520,550,582,583,613,614,619,621,622,55001],
      [75,"9号道路",3,577,578],
      [75,"9号道路",4,574,575],
      [75,"9号道路",7,510,569,572,624],
      [75,"9号道路（东）",3,577,578],
      [75,"9号道路（东）",4,574,575],
      [75,"9号道路（东）",7,510,569,572,624],
      [76,"10号道路",3,627],
      [76,"10号道路",4,629],
      [76,"10号道路",7,507,538,539,590,591,626],
      [76,"冠军之路",7,497,500,503,525,527,550,619,627,629,631,632,633,55001],
      [76,"冠军之路",7,497,500,503,525,527,550,619,627,629,631,632,633,55001],
      [83,"11号道路",3,627,628,55001],
      [83,"11号道路",4,550,629,630],
      [83,"11号道路",7,55,118,207,335,336,418,588,591,624,625],
      [83,"村庄桥",3,627,628,55001],
      [83,"村庄桥",4,550,629,630],
      [83,"村庄桥",7,55,318,335,336,400],
      [83,"12号道路",3,11],
      [83,"12号道路",4,14],
      [83,"12号道路",7,78,127,191,206,214,415,421,520],
      [83,"13号道路",7,42,90,98,114,120,277,278,279,337,338,359,370,426],
      [83,"涟漪湾",7,90,223,278,279,363,370],
      [83,"14号道路",3,55001],
      [83,"14号道路",4,550],
      [83,"14号道路",7,39,55,118,213,334,357,418,426,606,619,620],
      [83,"15号道路",7,22,105,115,207,247,505,538,539],
      [83,"白森林",3,39,43,114,127,183,187,191,270,285,300,315,333,427],
      [83,"16号道路",3,577],
      [83,"16号道路",4,574],
      [83,"16号道路",7,510,568,572],
      [83,"迷幻森林",3,548,55001],
      [83,"迷幻森林",4,546,550],
      [83,"迷幻森林",7,118,520,541,543,571],
      [83,"巨人洞窟",7,35,42,60,61,86,114,124,132,215,221,225,277,337,338,359,375,426,525,550,55001],
      [84,"2号道路",3,10,16,650,661],
      [84,"2号道路",4,13,163,353],
      [84,"2号道路",7,263,659,664],
      [84,"白檀森林",3,10,11,661],
      [84,"白檀森林",4,13,14,353,513],
      [84,"白檀森林",7,25,511,664],
      [84,"3号道路",3,16,661],
      [84,"3号道路",4,163,167,425],
      [84,"3号道路",7,118,129,183,283,399,412,659],
      [84,"22号道路",3,83],
      [84,"22号道路",4,353],
      [84,"22号道路",7,54,118,129,206,318,399,400,659,667],
      [85,"4号道路",3,165,415],
      [85,"4号道路",4,43,167,353],
      [85,"4号道路",7,280,300,669,66901],
      [86,"5号道路",3,84],
      [86,"5号道路",4,353],
      [86,"5号道路",7,63,311,312,316,559,659,672,674,676],
      [86,"6号道路",4,677,679],
      [86,"6号道路",7,43,161,290,352,531,543],
      [86,"巴尔法姆香殿",4,353],
      [86,"巴尔法姆香殿",7,118,129,130,341],
      [86,"7号道路",3,165,187,315,415,682,684],
      [86,"7号道路",4,43,163,167,353],
      [86,"7号道路",7,235,313,314,412,453,664,665,66902,66904],
      [86,"串连地洞",7,41,293,307],
      [87,"8号道路",4,90,120,425,686],
      [87,"8号道路",7,72,276,278,320,325,335,336,359,371,557,619,688],
      [87,"古香镇",4,211],
      [87,"古香镇",7,72,116,320,369,370,557,688],
      [87,"9号道路",4,43,425],
      [87,"9号道路",7,449,551,694],
      [87,"闪耀洞窟",7,66,95,104,111,115,303,337,338,527,597],
      [87,"遥香市",4,211],
      [87,"遥香市",7,72,95,116,117,320,369,370,557,688],
      [88,"10号道路",3,193],
      [88,"10号道路",4,43,228],
      [88,"10号道路",7,133,209,299,561,587,622,701],
      [88,"11号道路",3,396,397,539],
      [88,"11号道路",4,43,228,353,538],
      [88,"11号道路",7,29,30,32,33,296,297,434,702],
      [88,"镜穴",7,122,202,302,524,527,577,597,703],
      [88,"娑罗市",4,211],
      [88,"娑罗市",7,72,170,171,223,224,370,594],
      [89,"12号道路",4,120,170,214,425],
      [89,"12号道路",7,72,131,179,222,241,278,417,557,688],
      [89,"蔚蓝湾",4,120,425,686],
      [89,"蔚蓝湾",7,72,79,102,223,278,441,557,594,688],
      [90,"13号道路",3,128],
      [90,"13号道路",4,43,228,425],
      [90,"13号道路",7,50,51,74,75,218,328,443],
      [90,"13号道路（北）",3,128],
      [90,"13号道路（北）",4,43,228,425],
      [90,"13号道路（北）",7,50,51,74,75,218,328,443],
      [91,"14号道路",4,92,93,170,211],
      [91,"14号道路",7,23,69,194,195,340,451,455,618,704],
      [91,"香薰市",3,55001],
      [91,"香薰市",4,170,211,550],
      [91,"香薰市",7,60,61],
      [92,"15号道路",3,55001],
      [92,"15号道路",4,92,261,262,509,510,550],
      [92,"15号道路",7,60,198,270,271,451,504,505,590,624],
      [92,"16号道路",3,55001],
      [92,"16号道路",4,43,228,550,708,710,71001,71002,71003],
      [92,"16号道路",7,60,61,198,270,271,451,590],
      [92,"荒废酒店",7,81,82,100,101,568,569,607],
      [92,"冰结洞窟",7,61,93,124,220,221,582,613,614,615,712],
      [92,"17号道路",3,74],
      [92,"17号道路",4,361,478],
      [92,"17号道路",7,215,225,459,460],
      [94,"18号道路",3,305],
      [94,"18号道路",4,246,247,425],
      [94,"18号道路",7,74,75,324,532,533,631,632],
      [94,"风絮镇",3,55001],
      [94,"风絮镇",4,170,211,550],
      [94,"风絮镇",7,60,61,270,271,418,419],
      [94,"19号道路",4,92,93,170,211,452],
      [94,"19号道路",7,24,69,70,186,194,195,207,339,588,616,618,704,705],
      [94,"19号道路（西）",4,92,93,170,211,452],
      [94,"19号道路（西）",7,24,69,70,186,194,195,207,339,588,616,618,704,705],
      [95,"20号道路",3,123,127],
      [95,"20号道路",4,92,167,570,571,708,709],
      [95,"20号道路",7,39,164,185,574,575,590,591],
      [95,"宝可梦村",4,92,167,353,354,570,571],
      [95,"宝可梦村",7,61,132,270,271,568,569,590],
      [95,"21号道路",3,333,334,55001],
      [95,"21号道路",4,43,163,228,425,550],
      [95,"21号道路",7,60,61,147,148,216,217,270,271,327],
      [95,"冠军之路",7,21,22,61,62,74,75,108,168,227,621,633,634,635,714],
      [95,"冠军之路（山顶）",7,21,22,61,62,74,75,108,168,227,621,633,634,635,714],
      [101,"终结洞窟",7,27,28,74,75,168,213,304,305,632,714],
      [101,"终结洞窟（深处）",7,27,28,74,75,168,213,304,305,632,714]],"zones":{"144":["kanto","双子岛",7],"145":["kanto","无人发电厂",7],"146":["kanto","炽热洞窟",7],"150":["kanto","华蓝洞窟",7],"151":["kanto","遥远的孤岛",7],"249":["johto","漩涡列岛",7],"250":["johto","铃铛塔",7],"251":["johto","桐树林",7],"377":["hoenn","沙漠遗迹",7],"378":["hoenn","小岛横穴",7],"379":["hoenn","古代墓穴",7],"382":["hoenn","海洋洞穴",7],"383":["hoenn","大地洞穴",7],"384":["hoenn","天空柱",7],"385":["hoenn","许愿山顶",7],"386":["hoenn","诞生之岛",7],"480":["sinnoh","睿智洞窟",7],"482":["sinnoh","立志洞窟",7],"483":["sinnoh","枪之柱",3],"484":["sinnoh","枪之柱",4],"485":["sinnoh","严酷山深处",7],"486":["sinnoh","雪峰神殿",7],"487":["sinnoh","归途洞窟",7],"488":["sinnoh","满月岛",7],"491":["sinnoh","新月岛",7],"492":["sinnoh","花之乐园",4],"494":["unova","自由庭园岛",7],"638":["unova","吹寄洞穴",7],"639":["unova","试练之室",7],"640":["unova","矢车森林",7],"643":["unova","龙螺旋之塔",3],"644":["unova","龙螺旋之塔",4],"645":["unova","丰饶之祠",7],"646":["unova","巨人洞窟",7],"647":["unova","雪花湿地",7],"648":["unova","雷文市音乐剧剧场",3],"649":["unova","P2实验室",7],"716":["kalos","闪焰队秘密基地",3],"717":["kalos","闪焰队秘密基地",4],"718":["kalos","终结洞窟",7],"719":["kalos","镜穴",7],"720":["kalos","奇楠市",7],"721":["kalos","17号道路",7],"48701":["sinnoh","毁坏的世界",7],"49201":["sinnoh","花之乐园",3],"64101":["unova","丰饶之祠",7],"64201":["unova","丰饶之祠",7],"64501":["unova","丰饶之祠",7],"64601":["unova","巨人洞窟",7],"64602":["unova","巨人洞窟",7],"64801":["unova","雷文市音乐剧剧场",4],"64901":["unova","P2实验室",7],"64902":["unova","P2实验室",7],"64903":["unova","P2实验室",7],"64904":["unova","P2实验室",7],"72001":["kalos","奇楠市",7]},"story":{"1":["关都 · 灰色徽章 · 大木博士的研究所 · 剧情选择","城都 · 白银山 · 大木博士的研究所 · 剧情选择","卡洛斯 · 密阿雷市 · 布拉塔诺博士的研究所 · 剧情选择"],"4":["关都 · 灰色徽章 · 大木博士的研究所 · 剧情选择","城都 · 白银山 · 大木博士的研究所 · 剧情选择","卡洛斯 · 密阿雷市 · 布拉塔诺博士的研究所 · 剧情选择"],"7":["关都 · 灰色徽章 · 大木博士的研究所 · 剧情选择","城都 · 白银山 · 大木博士的研究所 · 剧情选择","卡洛斯 · 密阿雷市 · 布拉塔诺博士的研究所 · 剧情选择"],"101":["城都 · 冰河徽章 · 火箭队基地 · 剧情遭遇"],"104":["关都 · 粉红徽章 · 宝可梦塔 · 剧情赠送"],"106":["关都 · 金色徽章 · 格斗道场 · 剧情选择"],"107":["关都 · 金色徽章 · 格斗道场 · 剧情选择"],"129":["关都 · 蓝色徽章 · 宝可梦中心（4号道路） · 剧情赠送"],"130":["城都 · 愤怒之湖 · 剧情遭遇"],"131":["卡洛斯 · 植物徽章 · 12号道路 · 剧情赠送"],"133":["关都 · 彩虹徽章 · 玉虹公寓 · 剧情赠送","城都 · 平原徽章 · 正辉的家 · 剧情赠送","神奥 · 遗迹徽章 · 家缘市 · 剧情赠送"],"137":["神奥 · 铺石徽章 · 帷幕市 · 剧情赠送"],"138":["关都 · 深红徽章 · 红莲岛研究所 · 化石复活"],"140":["关都 · 深红徽章 · 红莲岛研究所 · 化石复活"],"142":["关都 · 深红徽章 · 红莲岛研究所 · 化石复活"],"143":["关都 · 粉红徽章 · 12号道路 · 剧情遭遇","卡洛斯 · 巴尔法姆香殿 · 7号道路 · 剧情遭遇"],"147":["城都 · 升龙徽章 · 龙之洞 · 剧情赠送"],"152":["城都 · 飞翼徽章 · 空木博士的研究所 · 剧情选择"],"155":["城都 · 飞翼徽章 · 空木博士的研究所 · 剧情选择"],"158":["城都 · 飞翼徽章 · 空木博士的研究所 · 剧情选择"],"172":["城都 · 平原徽章 · 34号道路培育屋 · 剧情蛋（随机）"],"173":["城都 · 平原徽章 · 34号道路培育屋 · 剧情蛋（随机）"],"174":["城都 · 平原徽章 · 34号道路培育屋 · 剧情蛋（随机）"],"175":["城都 · 飞翼徽章 · 空木博士的助手 · 剧情蛋","神奥 · 森林徽章 · 百代市 · 剧情蛋"],"185":["城都 · 雾徽章 · 36号道路 · 剧情遭遇"],"213":["城都 · 冲击徽章 · 湛蓝市的民宅 · 剧情赠送"],"233":["城都 · 满金市游戏城 · 2400 代币"],"236":["城都 · 平原徽章 · 34号道路培育屋 · 剧情蛋（随机）","城都 · 愤怒之湖 · 擂钵山 · 剧情赠送"],"238":["城都 · 平原徽章 · 34号道路培育屋 · 剧情蛋（随机）"],"239":["城都 · 平原徽章 · 34号道路培育屋 · 剧情蛋（随机）"],"240":["城都 · 平原徽章 · 34号道路培育屋 · 剧情蛋（随机）"],"243":["烧焦塔 · 游走事件"],"244":["烧焦塔 · 游走事件"],"245":["烧焦塔 · 游走事件"],"252":["丰缘 · 原石徽章 · 小田卷博士的研究所 · 剧情选择"],"255":["丰缘 · 原石徽章 · 小田卷博士的研究所 · 剧情选择"],"258":["丰缘 · 原石徽章 · 小田卷博士的研究所 · 剧情选择"],"298":["培育屋 · 孵化玛力露家族的蛋"],"345":["丰缘 · 平衡徽章 · 得文公司 · 化石复活"],"347":["丰缘 · 平衡徽章 · 得文公司 · 化石复活"],"349":["丰缘或神奥 · 特定路段每日轮换，请查看当天图鉴"],"351":["丰缘 · 羽毛徽章 · 天气研究所 · 剧情赠送"],"360":["培育屋 · 孵化果然翁家族的蛋"],"374":["丰缘 · 心灵徽章 · 大吾的家 · 剧情赠送"],"380":["南方孤岛 · 游走事件"],"381":["南方孤岛 · 游走事件"],"387":["神奥 · 煤炭徽章 · 心齐湖 · 剧情选择"],"390":["神奥 · 煤炭徽章 · 心齐湖 · 剧情选择"],"393":["神奥 · 煤炭徽章 · 心齐湖 · 剧情选择"],"406":["培育屋 · 孵化毒蔷薇家族的蛋"],"408":["神奥 · 煤炭徽章 · 黑金炭坑博物馆 · 化石复活"],"410":["神奥 · 煤炭徽章 · 黑金炭坑博物馆 · 化石复活"],"420":["神奥 · 甜甜蜜树 · 地点按日轮换"],"433":["培育屋 · 孵化风铃铃家族的蛋"],"438":["培育屋 · 孵化树才怪家族的蛋"],"439":["培育屋 · 孵化魔墙人偶家族的蛋"],"440":["培育屋 · 孵化吉利蛋家族的蛋"],"442":["神奥 · 铺石徽章 · 灵魂之塔 · 剧情遭遇"],"446":["培育屋 · 孵化卡比兽家族的蛋","神奥 · 甜甜蜜树 · 地点按日轮换"],"447":["神奥 · 三座湖 · 钢铁岛 · 剧情蛋"],"448":["卡洛斯 · 植物徽章 · 精练之塔 · 剧情赠送"],"458":["培育屋 · 孵化巨翅飞鱼家族的蛋"],"460":["卡洛斯 · 超能徽章 · 冰结洞窟 · 剧情遭遇"],"474":["神奥 · 帷幕市游戏城 · 3000 代币"],"479":["神奥 · 森林徽章 · 森之洋馆的电视 · 剧情遭遇"],"481":["心齐洞窟 · 游走事件"],"489":["培育屋 · 孵化玛纳霏家族的蛋"],"490":["神奥 · 先在培育屋孵化 20 颗蛋，再完成后续任务"],"493":["神奥 · 周五世界首领团体战"],"495":["合众 · 三元徽章 · 鹿子镇 · 剧情选择"],"498":["合众 · 三元徽章 · 鹿子镇 · 剧情选择"],"501":["合众 · 三元徽章 · 鹿子镇 · 剧情选择"],"515":["卡洛斯 · 白檀森林 · 下雨或雷暴"],"529":["合众 · 尘土飞扬现象"],"530":["合众 · 尘土飞扬现象"],"556":["合众 · 雷文市游戏城 · 1000 代币"],"564":["合众 · 基础徽章 · 七宝博物馆 · 化石复活"],"566":["合众 · 基础徽章 · 七宝博物馆 · 化石复活"],"585":["合众 · 喷射徽章 · 6号道路 · 春季"],"610":["合众 · 喷射徽章 · 吹寄洞穴 · 剧情遭遇"],"636":["合众联盟后 · 大晴天去荒野名胜区寻找剧情蛋"],"641":["7号道路 · 游走事件"],"642":["7号道路 · 游走事件"],"650":["卡洛斯 · 虫虫徽章 · 朝香镇 · 剧情选择"],"653":["卡洛斯 · 虫虫徽章 · 朝香镇 · 剧情选择"],"656":["卡洛斯 · 虫虫徽章 · 朝香镇 · 剧情选择"],"690":["卡洛斯 · 岩壁徽章 · 8号道路、古香镇或遥香市 · 下雨、雷暴或大晴天"],"692":["卡洛斯 · 岩壁徽章 · 8号道路、古香镇或遥香市 · 下雨、雷暴或大晴天"],"696":["卡洛斯 · 岩壁徽章 · 闪耀洞窟 · 剧情选择"],"698":["卡洛斯 · 岩壁徽章 · 闪耀洞窟 · 剧情选择"],"707":["卡洛斯 · 密阿雷市游戏城 · 1200 代币"],"20120":["城都 · 阿露福遗迹 · 下雨或雷暴"],"20121":["城都 · 阿露福遗迹 · 下雨或雷暴"],"20122":["城都 · 阿露福遗迹 · 下雨或雷暴"],"20123":["城都 · 阿露福遗迹 · 下雨或雷暴"],"20124":["城都 · 阿露福遗迹 · 雷暴"],"20125":["城都 · 阿露福遗迹 · 雷暴"],"20126":["城都 · 阿露福遗迹 · 雷暴"],"20127":["城都 · 阿露福遗迹 · 雷暴"],"35101":["培育屋 · 在大晴天时孵化飘浮泡泡的蛋"],"35102":["培育屋 · 在下雨或雷暴时孵化飘浮泡泡的蛋"],"35103":["培育屋 · 在下雪时孵化飘浮泡泡的蛋"],"38601":["丰缘 · 诞生之岛 · 船票及对应周的轮换形态"],"38602":["丰缘 · 诞生之岛 · 船票及对应周的轮换形态"],"38603":["丰缘 · 诞生之岛 · 船票及对应周的轮换形态"],"41201":["神奥 · 甜甜蜜树 · 地点按日轮换"],"41202":["神奥 · 甜甜蜜树 · 地点按日轮换"],"42101":["合众 · 巨人洞窟 · 12号道路 · 大晴天"],"47901":["神奥 · 严酷山 · 227号道路 · 剧情遭遇"],"47902":["神奥 · 湿地徽章 · 213号道路 · 剧情遭遇"],"47903":["神奥 · 冰河徽章 · 217号道路 · 剧情遭遇"],"47904":["神奥 · 森林徽章 · 山谷发电厂 · 剧情遭遇"],"47905":["神奥 · 湿地徽章 · 自豪的后院 · 剧情遭遇"],"49301":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49302":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49303":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49304":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49305":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49306":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49307":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49308":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49309":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49310":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49311":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49312":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49313":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49314":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49315":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"49316":["先获得阿尔宙斯，再给予对应属性的石板。每种形态限一只"],"52101":["留意高傲雉鸡家族的雌性形态，普通形态不能直接视作本形态"],"58501":["合众 · 喷射徽章 · 6号道路 · 夏季"],"58502":["合众 · 喷射徽章 · 6号道路 · 秋季"],"58503":["合众 · 喷射徽章 · 6号道路 · 冬季"],"59201":["留意轻飘飘家族的雌性形态，普通形态不能直接视作本形态"],"59301":["留意胖嘟嘟家族的雌性形态，普通形态不能直接视作本形态"],"66601":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66602":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66603":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66604":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66605":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66606":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66607":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66608":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66609":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66610":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66611":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66612":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66613":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66614":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66615":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66616":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66617":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66618":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66619":["卡洛斯 · 花纹随地区变化，其他花纹可尝试交换"],"66801":["留意火炎狮家族的雌性形态，普通形态不能直接视作本形态"],"66903":["卡洛斯 · 巴尔法姆香殿 · 7号道路 · 下雨"],"67003":["卡洛斯 · 巴尔法姆香殿 · 7号道路 · 下雨"],"67601":["卡洛斯 · 5号道路可找多丽米亚，造型取决于口味组合"],"67602":["卡洛斯 · 5号道路可找多丽米亚，造型取决于口味组合"],"67603":["卡洛斯 · 5号道路可找多丽米亚，造型取决于口味组合"],"67604":["卡洛斯 · 5号道路可找多丽米亚，造型取决于口味组合"],"67605":["卡洛斯 · 5号道路可找多丽米亚，造型取决于口味组合"],"67606":["卡洛斯 · 5号道路可找多丽米亚，造型取决于口味组合"],"67607":["卡洛斯 · 5号道路可找多丽米亚，造型取决于口味组合"],"67608":["卡洛斯 · 5号道路可找多丽米亚，造型取决于口味组合"],"67609":["卡洛斯 · 5号道路可找多丽米亚，造型取决于口味组合"],"71501":["每周 Mega 团战 · 华蓝洞窟 · 需有超梦本体"],"71502":["每周 Mega 团战 · 华蓝洞窟 · 需有超梦本体"],"73801":["每周 Mega 团战 · 南方孤岛 · 需有拉帝亚斯本体"],"73811":["每周 Mega 团战 · 南方孤岛 · 需有拉帝欧斯本体"],"73821":["每周 Mega 团战 · 觉醒祠堂 · 需有盖欧卡本体"],"73831":["每周 Mega 团战 · 觉醒祠堂 · 需有固拉多本体"],"73841":["每周 Mega 团战 · 天空柱 · 需有烈空坐本体"],"77191":["每周 Mega 团战 · 镜穴 · 需有蒂安希本体"]},"book":[103,589,464,609,250,72481,64602,70031,697,437,445,55501,382,435],"tested":24480440,"hints":{"3":["妙蛙种子","关都 · 灰色徽章 · 常青森林（早晨 / 白天）","16 级妙蛙草，32 级妙蛙花。","先留异色，等配套的进化石。"],"89":["臭泥","关都 · 深红徽章 · 宝可梦屋","38 级进化。关都 · 金色徽章 · 火箭队基地也能刷。","获取早，适合临时补位。和坦克臭鼬先练一只就好。"],"103":["蛋蛋","关都 · 粉红徽章 · 狩猎地带","叶之石进化。也能去城都 · 冲击徽章 · 38号道路。","首批培养。和独角犀牛同地刷，单只测试中对固拉多、梦幻很有帮助。"],"130":["鲤鱼王","城都 · 愤怒之湖","20 级进化成暴鲤龙。","常规形态和 Mega 分开评估，后者的平均表现明显更高。"],"248":["幼基拉斯","城都 · 白银山，或卡洛斯 · 冰山徽章 · 18号道路（夜间）","30 级沙基拉斯，55 级进化成班基拉斯。","不占 Mega 位。本体表现很好，建议先抓异色，后续再转 Mega。"],"250":["凤王","城都 · 铃铛塔","先拥有雷公、炎帝、水君。可用非异色开荒，挑战更高阶后再追异色。","第一只重点养的传说。和焰白酋雷姆轮换，优先看谁更早到手。"],"282":["拉鲁拉丝","神奥 · 遗迹徽章 · 208号道路","20 级奇鲁莉安，30 级沙奈朵。","可作为打龙系的候选，通用投入顺序在核心四只之后。"],"382":["盖欧卡","丰缘 · 海洋洞穴","按游戏内区域要求推进水、冰属性收集。先用常规盖欧卡，预留 Mega 位。","补雷吉洛克和部分火系对局。与凤王、焰白酋雷姆三选一。"],"435":["臭鼬噗","神奥 · 遗迹徽章 · 206号道路（夜间）","34 级进化。白天可在卡洛斯 · 战斗徽章 · 11号道路找。","补胡帕和达克莱伊。只想先练一只毒系时，也可以看手上的臭臭泥。"],"437":["铜镜怪","神奥 · 铺石徽章 · 随意遗迹","33 级进化。神奥 · 遗迹徽章 · 迷幻洞窟也能刷，还能同时找圆陆鲨。","单只表现和椰蛋树接近，补胡帕和哲尔尼亚斯。主队有骑士蜗牛时可晚些升满。"],"445":["圆陆鲨","神奥 · 遗迹徽章 · 迷幻洞窟","24 级尖牙陆鲨，48 级烈咬陆鲨。也可去卡洛斯 · 电压徽章 · 13号道路，沙暴时权重更高。","卡雷公、席多蓝恩时优先。这里测试的是常规形态，无需占 Mega 位。"],"464":["独角犀牛","关都 · 粉红徽章 · 狩猎地带","42 级成为钻角犀兽，再用护具。也能去丰缘 · 送神山 · 狩猎地带。","补电系和飞行系对局。打闪电鸟、雷电云时尤其值得带。"],"477":["夜巡灵","丰缘 · 送神山","37 级彷徨夜灵，再用灵界之布。","少见宝石的备选，和已有幽灵系错开投入。"],"483":["帝牙卢卡","神奥 · 时间裂缝（白天）","先有由克希、艾姆利多、亚克诺姆，并找到天冠山的金刚宝珠。","传说第三选择。单只表现很强，需要补钢、龙时再投入。"],"589":["盖盖虫","合众 · 喷射徽章 · 6号道路","把小嘴蜗放进队伍，再让盖盖虫升级。小嘴蜗可在合众 · 龙螺旋之塔 · 雪花湿地找。","补钢和虫。想同时碰到两种，可去卡洛斯 · 冰山徽章 · 19号道路。"],"609":["烛光灵","合众 · 冰柱徽章 · 天堂之塔","41 级变成灯火幽灵，再用暗之石。","针对勾帕路翁和部分钢系精英。与超甲狂犀搭配比再堆一只同定位成员更合适。"],"644":["捷克罗姆","合众 · 龙螺旋之塔（夜间）","先通关合众联盟并在古代城找到黑暗石。","获取酋雷姆的重要前置，也能用来补水系对局。"],"697":["宝宝暴龙","卡洛斯 · 岩壁徽章 · 闪耀洞窟","剧情化石二选一。建议选宝宝暴龙，白天到 39 级进化。地下卡洛斯化石需先登记该家族。","专门对付炎帝和凤王。先把化石选对，稀有宝石可以等到卡关再投。"],"55501":["达摩狒狒（达摩模式）","合众 · 古代城 · 荒野名胜区（沙暴）","该路段的沙暴遇敌表有达摩模式。火红不倒翁通常升级只会得到常规达摩狒狒。","盖诺赛克特的好选择。要看清形态，两个形态分开评分。"],"64602":["焰白酋雷姆","合众 · 巨人洞窟","先有莱希拉姆和捷克罗姆以获取酋雷姆。拥有酋雷姆并通过莱希拉姆精英Ⅰ后，追焰白形态。","第一只传说替补。与凤王轮换，优先打烈空坐、土地云。不能和莱希拉姆同队。"],"70031":["妙蛙种子","关都 · 灰色徽章 · 常青森林（早晨 / 白天）","16 级妙蛙草，32 级妙蛙花。完成卡洛斯后，可在关都常青森林刷家族掉落的进化石。","第二个 Mega。配合焰白酋雷姆或凤王，补代拉基翁、哲尔尼亚斯等对局。"],"71301":["鲤鱼王","城都 · 愤怒之湖","20 级暴鲤龙。进化石来源为城都 · 愤怒之湖的雷暴章节团战，需等对应团战开放。","第二高分的单 Mega。缺班基拉斯时可顶上，已有超级班基拉斯时先补超级妙蛙花。"],"72481":["幼基拉斯","城都 · 白银山，或卡洛斯 · 冰山徽章 · 18号道路（夜间）","30 级沙基拉斯，55 级班基拉斯。完成卡洛斯后，野外遇到该家族有机会获得对应进化石。异色需要闪光进化石。","首个 Mega。先把班基拉斯练起来，转 Mega 保留阶数。没有石头时，本体也有很高的通用收益。"],"73821":["盖欧卡","卡洛斯通关后 · 每周 Mega 团战 · 觉醒祠堂","先有盖欧卡，再等原始盖欧卡的每周团战开放。","单只增益很高，同时占用传说和 Mega 两个位置。对应至尊宝石很贵，适合后期专项投入。"]},"candidates":[[73821,42.6,26.4,14.2,43.6,31.1,66,1,46,13,67],
      [250,40.1,29.5,19.6,41.1,29.1,58,1,13,41,15],
      [64602,40,29,17,40.6,32.4,58,1,0,42,46],
      [483,38.6,21.2,11.4,39,33,57,1,62,51,43],
      [643,36,19.9,10.5,36.7,27.9,59,1,13,28,49],
      [48701,34.2,15,7.1,34.8,26.8,60,1,46,4,61],
      [64601,33.9,22.3,12,34.1,32.6,49,1,0,41,51],
      [72481,33.9,24.2,14.3,34.4,27.6,49,1,15,44,14],
      [382,33.8,18.3,9.2,34.3,28.4,59,1,46,67,21],
      [487,32.9,13.9,6.7,33.5,25.7,60,1,61,4,46],
      [73841,32.6,19.4,10.6,32.7,31.2,53,1,46,30,60],
      [71301,32.5,18.4,8.7,32.7,30.6,49,1,15,44,13],
      [717,31.2,17.8,9.2,31.5,27.8,49,1,15,44,4],
      [73831,31.2,19,11.1,31.6,25.7,50,1,13,28,31],
      [484,30.1,16,7.6,30.3,27,51,1,46,67,21],
      [73801,29.8,14.1,7.1,30.1,25.9,54,1,46,35,4],
      [70031,28.9,23,11.6,29.8,19,47,1,49,40,35],
      [644,28.8,17.3,9.5,28.9,27.1,42,1,46,41,0],
      [486,28.7,14.6,6.7,29.4,21.2,54,1,51,17,64],
      [74451,28,14.1,7.7,28,27.5,49,1,21,38,59],
      [72821,27.8,18.8,8.7,29.1,13.4,45,1,62,60,63],
      [73341,27.8,19,9.2,28.3,22.1,53,1,30,55,48],
      [71502,27.5,14.7,7.6,28.1,21.5,46,1,35,60,28],
      [73811,27.4,12.7,6.3,27.6,25.4,49,1,46,35,4],
      [72601,26.5,13,6.5,27.3,17.6,46,1,13,21,10],
      [71811,26.2,15.1,7,26.3,24.6,40,1,46,0,41],
      [73761,25.7,15.5,9.1,25.2,31.9,42,1,43,65,40],
      [716,25.1,13.1,7.7,24.7,29.7,42,1,48,55,45],
      [646,24.7,12.5,6.1,24.3,29.2,41,1,50,36,0],
      [72081,24.5,14.4,6.7,24.8,21.5,44,1,43,65,40],
      [437,24.4,14.2,6.2,25.5,11.4,43,1,43,65,57],
      [103,24.3,15.8,7.2,25.5,11.1,39,1,4,11,8],
      [485,24.3,13,7.1,24.3,24.4,41,1,13,49,50],
      [71501,24.1,16.1,10,24.6,18.7,36,1,9,26,28],
      [248,24.1,13.4,5.4,24.6,18.5,41,1,15,44,14],
      [77191,23.2,15,7.7,23.1,23.8,36,1,41,51,2],
      [249,22.7,12,6,22.6,24.2,38,1,60,30,67],
      [589,22.5,13.7,5.7,22.5,22.9,32,1,62,56,33],
      [49316,22.5,11.8,7.3,21.7,31.5,40,0,43,65,26],
      [384,22.5,11.2,6.5,22.1,26.5,38,1,46,30,35],
      [55501,22.4,11.8,5.8,22.6,19.7,35,1,13,28,31],
      [72141,22.2,13.6,8.7,22.4,20.2,40,1,48,26,29],
      [244,22.2,13.6,8,22.2,22.3,38,0,13,9,31],
      [89,22,12.7,6,22.4,18.1,37,1,40,41,0],
      [49315,22,10.8,5.2,21.6,27,35,0,15,14,4],
      [49313,21.7,7.9,4.5,21.3,25.6,39,0,4,60,3],
      [72121,21.1,12.2,6.3,20.8,24.4,36,1,33,40,49],
      [435,20.9,12.1,7.3,21.1,18.4,39,1,4,7,57],
      [385,20.8,12,6.2,20,29.2,36,0,43,65,40],
      [64904,20.7,11,5.8,20,29,35,0,50,45,7],
      [74601,20.6,12.4,7,20.3,24.3,31,1,42,66,50],
      [477,20.2,10.2,5,20.8,13.2,36,1,4,47,34],
      [74751,19.9,13.5,7.9,20.1,17.6,30,0,28,29,17],
      [150,19.8,9.6,4.7,19.9,19.1,36,1,29,60,34],
      [494,19.5,11,5.2,19.5,19.5,38,0,13,28,9],
      [49305,19.5,10.8,5.6,18.8,26.7,29,0,42,51,64],
      [131,19.2,10.2,3.6,20,10.8,31,1,67,51,64],
      [282,19.1,12,4.5,20.2,7.4,27,1,62,60,55],
      [442,19,10.5,3.7,20.5,2.4,28,1,4,33,61],
      [378,18.9,8.2,3.4,18.8,19.8,34,0,51,0,41],
      [655,18.8,9.6,5.1,19.1,15.9,29,1,28,13,10],
      [376,18.5,9.3,3.9,17.6,28.4,32,1,65,43,26],
      [3,18.4,14.9,6,19.4,7.4,25,1,49,40,35],
      [73731,18.4,8.7,5.1,17.7,25.4,32,0,30,20,19],
      [71421,18.3,11.9,5.1,18.4,17.3,28,0,2,41,58],
      [73061,18.1,8.7,5.4,17.4,25.9,31,0,43,65,26],
      [648,18.1,10.8,4.6,18.9,8.7,30,0,57,21,4],
      [70801,17.9,10.1,5.9,17.5,22.3,30,0,67,29,32],
      [518,17.8,9.1,3.1,19,4.1,33,1,28,67,29],
      [609,17.6,9,4.6,18,13.2,26,1,28,13,30],
      [70941,17.5,10.1,4.3,17.7,14.8,26,0,40,30,50],
      [49312,17.4,9.4,4.7,16.8,24,28,0,41,2,1],
      [464,17.4,10,3.6,17.8,13.4,29,1,38,0,59],
      [70062,17.4,9.8,5,17.1,20.6,26,0,13,28,49],
      [719,16.9,8.8,4.2,17.1,15.1,32,0,41,51,2],
      [49304,16.8,7.6,3.7,15.9,27.9,28,0,41,37,58],
      [709,16.1,8.1,5.1,16.4,13.2,30,1,35,12,11],
      [462,16.1,6.8,2.7,15.7,20.2,27,1,41,43,58],
      [73231,16.1,7.1,3.1,16.2,14.8,26,0,13,31,21],
      [72001,16.1,7.4,3.9,15.8,19.2,23,0,4,15,61],
      [383,16,10.2,5.6,15.6,20.4,27,0,21,52,29],
      [49311,15.9,7,4.3,16,15.6,27,0,7,4,49],
      [49302,15.9,6.7,4.2,15.2,23.4,26,0,67,21,46],
      [64903,15.8,8.1,3.3,15,24.8,30,0,45,7,4],
      [49314,15.5,5.2,3,14.9,22,26,0,46,21,19],
      [289,15.3,6.6,3,14.3,26.8,21,1,69,17,18],
      [64901,15.3,7.8,3.5,14.1,28.1,25,0,45,7,4],
      [73541,15.2,7.3,4.6,15.4,13.4,28,0,55,47,44],
      [49310,15.1,5.1,3.6,14.1,25.6,31,0,29,60,17],
      [64501,14.9,7.8,3.8,14.3,22,26,0,28,38,8],
      [687,14.8,9,3.4,15.7,4.2,25,1,4,61,3],
      [691,14.7,6.1,2.5,15.2,9,25,1,46,50,0],
      [381,14.4,4.7,2,14.3,15.4,25,0,46,35,4],
      [635,14.3,6,2.7,13.5,23.8,24,1,57,15,32],
      [409,14.3,9,3.6,14.7,9.9,21,1,41,1,2],
      [70061,14.3,7,3.3,13.9,18.4,21,0,49,31,50],
      [445,14.2,6.5,2.9,13.5,21.3,20,1,21,52,32],
      [649,14,7.2,3.2,12.9,25.9,25,0,45,7,4],
      [380,13.9,4.6,2.3,13.8,14.8,20,0,35,46,16],
      [64902,13.9,7,3.1,12.8,25.9,25,0,45,7,4],
      [144,13.8,7.6,3.8,13.2,21.2,25,0,50,64,51],
      [62,13.4,9.8,3.9,13.8,8.8,23,1,21,17,48],
      [591,13.4,8.2,3.1,14.7,-1.1,18,1,49,40,35],
      [97,13.4,6.6,4,14.8,-3.3,23,0,3,4,15],
      [338,13.2,8,3.1,14.6,-3.5,24,0,32,1,5],
      [452,13.1,8,4.3,13.1,14.1,20,0,4,7,44],
      [465,13.1,9.7,3.2,13.6,7.9,22,0,8,29,11],
      [49301,13,5.2,3.5,12.4,20.4,21,0,13,31,21],
      [182,13,6.7,3.9,13.2,10.8,21,1,11,67,12],
      [720,13,7.8,4.2,13.2,10.9,21,0,15,4,61],
      [143,12.9,4.8,2.4,13.2,9.7,22,1,17,21,9],
      [317,12.9,6.4,3.7,13.7,4,24,0,40,41,0],
      [49308,12.7,5.9,4.4,12.3,17,24,0,21,8,17],
      [49309,12.7,5,3.6,11.8,22.9,19,0,60,49,11],
      [31,12.6,7,2.5,12.8,10.1,20,0,29,40,38],
      [186,12.6,8.1,2.5,13.5,1.7,20,0,21,67,32],
      [260,12.5,4.4,2.2,13.1,5.8,18,0,21,8,23],
      [130,12.5,4.1,2.9,11.5,23,20,1,67,23,18],
      [45,12.3,6.3,2.4,13,3.7,19,0,35,49,40],
      [491,12.3,7.7,3,13.1,2.6,22,0,44,57,14],
      [149,12.2,4.1,2.6,12.4,11,20,1,30,19,20],
      [416,12,6.2,3.7,12.5,6.5,22,0,30,49,45],
      [639,11.9,7.1,3.9,11.6,15.4,26,0,48,22,5],
      [124,11.8,8.2,2.9,13.3,-5,21,1,63,61,16],
      [245,11.8,5.1,2.7,10.8,23.1,18,0,67,21,39],
      [72291,11.5,4.6,2.8,10.7,20.9,23,0,13,15,31],
      [645,11.5,6,3.3,10.5,22.9,21,0,28,17,8],
      [334,11.5,7.8,2.4,12.2,3.5,20,0,30,67,35],
      [721,11.5,5.3,2.7,11,16.7,22,0,13,53,21],
      [697,11.4,5.8,3.3,11,16.6,17,0,5,2,0],
      [70091,11.3,4.9,2.1,10.6,20.1,21,0,67,21,46],
      [475,11.3,9.6,3.4,12.4,-1.3,18,0,17,9,21],
      [356,11.3,5.2,3.1,11.5,9.2,17,0,34,17,47],
      [154,11.3,5.9,2.8,11.2,12,20,0,66,12,11],
      [598,11.3,5.7,2.1,10.6,18.9,27,1,65,12,43],
      [530,11.2,4.4,1.5,11.1,11.5,19,0,43,65,13],
      [471,11.1,5.1,2.4,10.1,22.8,21,0,42,51,64],
      [73021,11.1,6,3.1,11.7,4,13,0,4,33,60],
      [569,11.1,5.4,2,11.7,3.4,20,0,40,41,0],
      [365,11,5,2.2,10.2,20.2,19,1,67,51,64],
      [560,10.6,5,1.4,10.7,9.7,18,0,48,44,14],
      [212,10.6,5.1,1.7,10.1,16.7,24,1,45,55,7],
      [623,10.6,4.5,3.4,10.8,8.1,21,0,29,21,47],
      [337,10.5,7.3,2.5,12.2,-8.8,22,0,32,23,53],
      [73031,10.5,4.7,2.7,10.2,14.5,22,0,55,56,25],
      [675,10.5,5.3,2.3,10.6,9.7,20,0,44,48,57],
      [72571,10.5,7.9,3.5,10.3,12.3,22,0,48,9,10],
      [112,10.3,4.8,2.6,10.6,7,19,0,59,5,38],
      [71151,10.2,4.6,2,9.3,21.2,19,0,18,19,20],
      [34,10.2,5.1,1.7,10.2,9.8,18,0,29,38,40],
      [49307,10.1,4.3,2.8,8.8,25.4,19,0,40,49,50],
      [647,10.1,6.9,4,9.7,14.5,21,0,67,48,21],
      [576,10,5.9,1.2,11.5,-7.1,16,0,60,67,44],
      [706,9.9,3.6,0.5,9.7,12.6,19,0,12,46,18],
      [146,9.8,6.5,3.2,8.8,22,17,0,28,49,30],
      [468,9.6,4.9,2.4,9.9,6.2,18,0,48,42,18],
      [373,9.6,4.1,2.5,8.7,19.5,14,1,30,20,35],
      [64801,9.5,7.4,2.7,9.7,6.7,18,0,48,17,26],
      [493,9.4,2,1.7,8.3,21.9,12,1,17,21,69],
      [407,9.4,5.8,1.7,9.7,5.9,17,0,49,40,35],
      [461,9.4,3.3,3,8.5,19.5,20,0,57,44,15],
      [492,9.2,4.9,2.4,8.9,13.7,15,0,11,8,12],
      [49303,9.2,4.2,2.8,8.4,18.1,19,0,11,8,54],
      [181,9.2,3.8,1.7,8.8,14.2,15,0,41,58,37],
      [369,9.2,6.4,2.1,9,11,18,0,53,1,5],
      [625,9.1,4.5,1.8,9.2,8.4,23,0,15,14,57],
      [195,9.1,4.9,2.8,9.3,6.7,12,0,21,52,8],
      [226,9,3.1,1.4,9.4,5.4,12,0,67,11,35],
      [199,9,2.5,1.9,8.7,12.6,14,0,35,67,32],
      [526,9,4.8,2.7,9,8.6,21,0,5,58,1],
      [377,9,5.4,2.6,8.5,14.8,20,0,5,58,22],
      [476,9,4.9,1.7,9.5,3.1,17,0,2,65,26],
      [478,9,4.6,3.8,8.6,12.9,17,0,42,39,64],
      [395,8.9,3.7,1.4,8.7,11.8,19,1,43,65,25],
      [74481,8.6,6.6,4.2,7.9,16.6,15,1,26,65,43],
      [145,8.6,3.5,2.1,7.7,19,18,0,41,58,37],
      [718,8.6,2.3,0.6,8.1,14,16,0,21,32,20],
      [490,8.5,4.6,0.9,8.4,10.4,14,0,67,21,8],
      [71271,8.5,6.3,4,7.4,20.9,15,0,30,49,45],
      [73,8.4,6.3,1.9,8.9,2.9,12,1,40,54,9],
      [286,8.3,7.3,2.5,8.9,2,13,1,48,17,22],
      [637,8.3,3.8,3,8.3,8.7,17,0,13,49,28],
      [553,8.3,4,1.6,7.7,15,17,0,52,44,57],
      [379,8.3,2.8,1.9,7.3,18.7,17,0,65,43,26],
      [38,8.2,4,2.4,8.7,2,14,0,13,10,9],
      [36,8.1,4.2,1.3,8.5,2.7,9,0,48,18,56],
      [251,7.9,4.7,3,7.1,16.5,18,0,11,12,66],
      [80,7.9,2.8,2.8,7.1,16.7,15,0,67,29,32],
      [164,7.8,4.7,1.8,9.4,-9.8,13,0,67,50,11],
      [197,7.7,2.4,1,9.3,-9.9,16,0,44,57,15],
      [76,7.7,3.5,1,7.9,5.7,18,1,59,5,38],
      [72541,7.7,4.5,2.6,7,16.2,14,0,11,46,20],
      [699,7.4,3.4,1.1,8.4,-3.7,19,0,51,64,1],
      [110,7.4,4.1,2,7.9,1.7,14,0,40,30,41],
      [500,7.4,3,2.6,7.3,8.8,18,0,9,10,48],
      [49306,7.3,4.9,3.6,6.3,18.1,20,0,48,8,22],
      [454,7.2,3.8,1.5,7,9.5,9,0,48,8,29],
      [94,7.1,4.6,2.2,7.6,1.8,8,1,40,30,50],
      [230,7.1,3.2,0.7,6.4,15.5,15,0,21,67,53],
      [306,6.9,3.4,1.9,6.8,8.1,19,0,43,65,1],
      [563,6.9,2.7,3.1,6.5,11.2,12,0,8,17,29],
      [346,6.8,2.3,0.7,7.1,2.6,9,0,2,38,59],
      [71103,6.6,2.5,1.4,6.9,3.1,8,0,29,66,12],
      [614,6.4,2.3,1.7,6.1,10.4,20,0,69,64,9],
      [561,6.3,4,2.3,7,-1.7,10,1,30,34,60],
      [549,6.3,5.8,1.8,6.8,0.6,8,0,11,8,67],
      [593,6.3,1.2,1.1,5.7,12.1,13,0,67,32,28],
      [47903,6.2,1.6,1.3,5.3,16.5,17,0,64,51,0],
      [214,6.1,3.8,1.9,5.6,12.5,15,0,48,17,45],
      [59301,6.1,0.9,1,5.7,10.9,11,0,67,32,28],
      [683,6,3.3,0.3,6.3,3.4,12,0,48,56,18],
      [73621,5.8,3.9,1.7,4.7,18.4,17,0,64,51,39],
      [171,5.7,0.4,0.1,5.4,9.2,13,0,46,41,58],
      [185,5.7,2.8,1.7,6.2,-0.2,17,0,5,58,37],
      [534,5.6,4,1.7,4.9,14.6,15,0,48,22,29],
      [615,5.5,4.1,0.6,6.4,-5.2,14,0,0,63,56],
      [142,5.5,3.6,1.5,5.6,4.8,10,0,2,58,41],
      [75311,5.5,0.9,2,4.2,19.5,13,0,19,20,69],
      [59,5.5,2.7,1.4,4.2,20,13,0,9,13,10],
      [24,5.3,2.8,0.8,6.2,-4.1,12,0,40,41,0],
      [547,5.3,3.9,2.1,5.4,4.5,12,0,24,18,48],
      [211,5.3,3.7,1.9,5.4,4,9,0,54,40,12],
      [348,5.2,2.4,1.3,5.3,4.9,15,0,2,45,1],
      [473,5.2,2.9,1.2,4.3,15.1,14,0,38,69,51],
      [621,5.2,0.8,0.8,5,7.6,6,0,18,59,23],
      [467,5,2,0.5,5.3,1.8,12,0,13,31,10],
      [73191,4.8,2.5,0.3,3.8,15.6,13,0,67,44,57],
      [2,4.8,4,0.2,6.6,-15.5,8,0,49,35,50],
      [537,4.7,2.1,0.6,5,1.5,13,0,21,8,17],
      [47901,4.7,1.9,0,4.6,6.2,16,0,13,31,58],
      [12,4.7,4.5,0.6,6.5,-16,8,0,50,49,30],
      [208,4.7,2.4,0.9,4.4,7.3,13,0,65,43,52],
      [169,4.6,2.9,1.7,4.9,1.2,7,0,30,49,34],
      [47902,4.5,0.8,-0.6,3.6,14.8,16,0,46,58,41],
      [671,4.5,1.2,0.8,3.8,12,18,0,48,56,55],
      [584,4.5,2.6,1,3.6,14.7,15,0,51,69,36],
      [567,4.3,2.7,1.1,3.8,10.9,11,0,2,58,5],
      [67101,4.3,1.6,0.4,3.8,10.1,18,0,48,56,55],
      [67102,4.3,1.6,0.4,3.8,10.1,18,0,48,56,55],
      [67103,4.3,1.6,0.4,3.8,10.1,18,0,48,56,55],
      [67104,4.3,1.6,0.4,3.8,10.1,18,0,48,56,55],
      [134,4.2,0,0.9,3.3,14.4,10,0,21,67,46],
      [689,4.1,1.6,0.5,3.8,6.6,14,0,1,5,53],
      [612,4.1,2.6,1,3.2,13.7,10,0,20,19,18],
      [114,4,3.6,1.1,4.8,-4.9,8,1,8,67,11],
      [463,4,1.1,-0.1,4.7,-4.7,3,0,47,45,54],
      [715,3.8,1.8,0.3,4.1,0.1,10,0,50,35,11],
      [630,3.7,0.8,0.4,2.8,14.2,14,0,57,44,19],
      [430,3.7,2,1.1,3.1,10.9,13,0,57,44,4],
      [700,3.7,1,1.1,3.3,8.1,17,0,48,56,55],
      [49201,3.7,3,1.6,3.2,9.2,7,0,35,11,49],
      [450,3.6,1.7,0.5,3.1,9.3,11,1,29,52,8],
      [460,3.6,1.9,0.7,2.8,12.6,13,0,42,54,66],
      [71102,3.5,1,1.3,3.2,5.9,8,0,29,66,12],
      [68101,3.4,1.8,1.4,3.2,5.6,9,0,34,47,17],
      [565,3.4,2.6,0.2,2.8,9.9,12,0,1,5,53],
      [64201,3.4,2.1,1.6,1.9,20.1,10,0,41,58,37],
      [389,3.3,2.2,1.1,2.4,12.8,11,0,8,52,29],
      [136,3.2,1.3,0.5,3.2,2.9,9,0,9,13,31],
      [330,3.2,2.2,0.2,3.7,-2.4,6,0,21,52,32],
      [70651,3.2,-0.2,0.9,2.2,14,7,0,60,35,3],
      [545,3.1,1.6,1.4,2.9,5.4,5,0,49,30,40],
      [82,3,0,-0.3,2.5,8.4,14,0,6,41,58],
      [121,2.6,1.1,0.3,2.8,0.6,8,0,67,32,21],
      [640,2.5,3.7,2.1,1.7,11.5,14,0,48,12,17],
      [49,2.5,5.6,-0.1,4.1,-16.6,6,0,49,40,50],
      [555,2.4,0.8,1.3,1.7,10.1,9,0,9,31,13],
      [160,2.4,0.2,0.7,1.1,17.6,5,0,71,22,32],
      [626,2.3,-0.5,0.9,1.8,8.6,3,0,45,7,68],
      [210,2.3,0.7,0.9,1.6,10.4,12,0,55,20,18],
      [680,2.3,1.6,1.1,2,4.8,7,0,29,26,34],
      [74281,2.2,3,1.3,1.5,10.6,12,0,48,17,9],
      [354,2.2,1,1.2,2.1,3.4,2,0,47,44,61],
      [628,2.2,0.8,0.3,1.4,10.9,7,0,30,71,60],
      [618,2.2,0.6,0.1,1.6,8.9,13,1,58,17,37],
      [297,2.2,1.6,1.4,1.8,5.7,12,0,48,17,22],
      [68,2.1,2.3,1.4,1.3,11.2,10,0,48,17,22],
      [604,2.1,-1,-0.4,1.2,13.1,12,0,58,37,69],
      [40,2.1,1.3,0.9,3,-7.1,7,0,20,19,56],
      [469,2.1,4.5,2,2.5,-2.4,5,0,30,49,3],
      [652,2,1.1,1.1,1,13.7,13,0,22,29,66],
      [423,2,-0.6,0.1,1.6,6.2,10,0,21,8,17],
      [42301,1.9,-0.4,0.1,1.6,6.2,10,0,21,8,17],
      [642,1.9,1.1,1.4,0.6,17.3,10,0,41,58,37],
      [257,1.8,0.3,-0.3,1.2,8.6,10,0,9,48,10],
      [436,1.8,0.2,-0.7,4.1,-24.4,4,1,57,44,7],
      [44,1.7,-1,-0.1,2.5,-7.4,7,0,49,35,50],
      [579,1.7,0.3,0,1.3,6.2,5,0,29,34,60],
      [707,1.6,-1.3,0.3,0.9,9.8,11,0,55,56,25],
      [6,1.6,0.9,1.7,0.7,12,11,1,49,28,50],
      [141,1.5,-0.1,-0.6,1.5,0.9,9,0,5,1,53],
      [448,1.4,1.2,1.2,0.9,7.7,13,1,17,26,25],
      [488,1.2,-1.7,0,0.2,13.1,6,0,29,34,69],
      [711,1.2,0.5,0.8,0.9,5.4,5,0,29,12,35],
      [275,1.2,-1.2,-0.3,0.9,4.9,10,0,57,11,20],
      [70181,1.1,2.1,0.8,0,14,7,0,60,50,11],
      [47905,1.1,-0.8,-0.7,0.4,8.4,7,0,11,8,12],
      [332,1,-0.9,1,1.1,-0.2,12,0,45,44,20],
      [47,1,0.7,0,2.4,-15,6,1,45,7,49],
      [242,1,2.8,0.8,3.8,-31.3,10,0,0,3,56],
      [323,0.9,0,0.5,1,0.1,9,0,31,21,10],
      [693,0.8,-0.3,0,-0.2,12.6,9,0,67,21,32],
      [42,0.6,0.4,-0.5,1,-4.6,7,0,30,40,49],
      [227,0.6,-1.3,0.3,-0.9,17,7,0,71,49,50],
      [243,0.5,-1,0.2,-1.1,19.2,12,0,41,58,37],
      [681,0.5,-1.3,0.3,-0.1,8.1,8,0,43,65,34],
      [73591,0.5,1,0.5,0.3,2.3,9,0,57,44,15],
      [638,0.4,1.1,1.6,0,5.1,14,0,26,22,17],
      [87,0.3,-0.9,-0.2,-0.3,7,8,0,69,64,42],
      [411,0.2,0.5,0.1,0.4,-1.3,10,0,1,43,26],
      [151,0.2,-1,-0.1,-0.9,12.6,4,0,29,34,73],
      [601,0,-0.5,-0.2,-0.9,10.9,12,0,43,65,26],
      [189,0,2.1,-0.5,1.1,-12.1,3,0,30,44,11],
      [350,0,-1.5,0.5,-0.7,7.9,6,0,21,67,32],
      [641,-0.1,0.5,1.4,-1.3,14,11,0,34,60,30],
      [279,-0.1,-0.6,0.4,-0.3,1.7,4,0,67,11,28],
      [9,-0.2,-2.1,-0.2,-1,9.7,5,1,67,21,32],
      [232,-0.2,-0.3,-0.1,-0.8,6.7,8,0,8,29,52],
      [224,-0.3,-0.9,-0.1,-1.4,12.1,7,0,67,69,32],
      [713,-0.3,1.1,0.3,-1,8.1,11,0,42,51,64],
      [608,-0.3,-0.1,0.7,0.5,-9.9,5,0,28,10,34],
      [205,-0.4,-1.2,0.3,-0.9,5.6,8,0,45,26,7],
      [558,-0.4,0,-0.2,-0.3,-2.5,4,0,2,45,1],
      [47904,-0.6,-1.3,-0.6,-1.6,11.2,7,0,58,41,37],
      [64101,-0.6,0.3,0.9,-1.8,12.3,6,0,34,60,11],
      [405,-0.8,-2.5,-0.5,-1.6,8.4,8,0,58,6,37],
      [139,-0.8,-1,-0.6,-1.7,8.5,9,0,53,8,5],
      [91,-0.9,1,0.2,-1.7,9.2,10,0,42,67,71],
      [538,-1,-0.3,0.1,-1.8,8.4,11,0,48,17,29],
      [673,-1.1,-0.9,-0.4,-2.1,10.4,8,0,11,12,35],
      [302,-1.3,-1.2,-0.7,-0.3,-12.7,8,0,33,57,4],
      [217,-1.4,-1.1,-0.1,-1.6,1.2,0,0,17,21,18],
      [126,-1.4,1,-0.8,-1,-6,5,0,9,31,13],
      [326,-1.4,-1.8,-0.7,-0.4,-12.7,0,0,3,60,35],
      [71101,-1.5,0.4,0,-2,4.2,4,0,12,35,29],
      [157,-1.6,-1.8,-0.4,-2.1,4.5,9,0,13,10,31],
      [215,-1.7,-2.3,-0.4,-1.7,-1.6,8,0,71,57,69],
      [342,-1.7,-1.6,-1,-1.8,0.4,6,0,32,68,20],
      [229,-1.7,-2.1,0.2,-1.5,-4.4,6,0,13,57,31],
      [321,-1.8,-1.1,0.3,-2.4,5.4,5,0,67,21,32],
      [315,-2,-0.5,-1.7,-1.2,-10.8,5,0,35,12,49],
      [70151,-2,-0.5,-0.3,-1.9,-3.5,4,0,40,49,71],
      [434,-2,-0.7,-0.4,-1.6,-7.7,4,0,4,7,57],
      [38602,-2.1,-2.9,-1,-3.1,10.4,2,0,29,34,35],
      [153,-2.2,-1,0.2,-2,-3.8,3,0,11,12,66],
      [658,-2.2,-2.3,-0.8,-2.5,1.2,9,0,32,67,68],
      [102,-2.2,0,-0.4,-0.6,-20.5,2,0,11,8,67],
      [466,-2.4,-2.4,-1.7,-3.2,6.6,8,0,58,6,41],
      [503,-2.4,-1.1,-0.3,-3.6,11.9,7,0,67,8,21],
      [221,-2.4,-1.5,-0.4,-2.9,3.1,4,0,69,52,38],
      [575,-2.4,-0.5,-1.3,-0.7,-22.1,2,0,44,67,21],
      [362,-2.5,-0.4,-0.4,-2.8,0.9,9,0,39,51,36],
      [703,-2.5,-2.1,-1.1,-2.2,-6,6,0,58,2,41],
      [481,-2.6,-2.7,-1.1,-3.3,4.8,3,0,29,34,28],
      [93,-2.7,0.9,-1,-1.3,-18.3,0,0,21,30,40],
      [606,-2.7,-2.5,-0.8,-2.7,-3,2,0,29,34,28],
      [392,-2.8,-1.6,0.2,-3.4,4.2,7,0,31,10,9],
      [73101,-2.8,-2.8,-1.2,-4.1,11.7,7,0,41,58,37],
      [88,-2.8,-0.1,-0.3,-1.5,-17.4,1,0,40,23,9],
      [272,-2.8,-1.7,-1.1,-3.3,2.9,7,0,67,54,11],
      [52101,-3.1,-0.6,-0.1,-4.1,8.7,4,0,30,34,50],
      [398,-3.1,-1.2,-0.4,-4.2,8.8,2,0,30,34,71],
      [295,-3.1,-2.2,-1.4,-2.5,-10.2,0,0,45,18,39],
      [340,-3.2,-2.6,-1,-3.5,0.4,6,0,21,8,10],
      [234,-3.2,-1,-1.6,-2,-17.7,0,0,61,12,33],
      [472,-3.3,-1.2,-0.5,-4.4,9.2,3,0,29,70,52],
      [521,-3.3,-0.4,0.1,-4.3,7.9,3,0,30,34,50],
      [573,-3.3,0.2,-0.9,-2.2,-16,0,0,67,21,27],
      [284,-3.3,-2.3,-0.8,-2.9,-8,3,0,49,30,50],
      [1,-3.3,0.1,-1.6,-1.4,-25.5,0,0,12,49,65],
      [184,-3.3,-2.5,-1.1,-4.1,5.1,3,0,18,25,67],
      [305,-3.4,-1.4,-0.4,-2.7,-11.3,6,0,1,26,65],
      [259,-3.4,-1.8,-1.3,-2.8,-11,2,0,21,17,8],
      [115,-3.5,-1.8,-1.1,-4.6,9.5,3,0,18,19,71],
      [701,-3.5,-1.8,-0.3,-3.9,1.5,3,0,30,48,22],
      [357,-3.6,-2.3,-0.4,-4.4,5.4,5,0,49,30,35],
      [429,-3.6,-1.5,-0.6,-3.4,-6.6,0,0,3,60,2],
      [489,-3.6,-2.1,-1.7,-3.2,-8.5,2,0,67,21,8],
      [119,-3.7,-2.8,-1.2,-2.8,-13.4,2,0,45,21,54],
      [106,-3.7,-1.1,-1.2,-3.7,-4.1,5,0,48,17,27],
      [499,-3.8,-2.1,-2.1,-3.4,-8.3,4,0,9,10,17],
      [96,-3.8,-1.6,-0.9,-2.2,-21.9,2,0,3,62,16],
      [359,-3.8,-3.1,-1,-3.6,-6.9,7,0,57,44,4],
      [364,-3.9,-2.4,-0.3,-3.9,-3.5,7,0,51,64,36],
      [632,-4,-0.2,0.3,-4.5,1.7,3,0,45,47,73],
      [176,-4.1,-2.3,-1.5,-3.4,-11.6,2,0,56,48,34],
      [219,-4.1,-2,0.2,-3.7,-8.2,4,0,2,53,5],
      [375,-4.1,-2.7,-0.6,-4.5,-0.5,4,0,65,43,25],
      [539,-4.2,-0.9,-2,-4.9,3.4,8,0,48,17,29],
      [690,-4.2,-1.4,-0.4,-2.9,-18.8,0,0,9,23,54],
      [344,-4.2,-2.9,-0.9,-4.9,3.4,4,0,8,29,17],
      [590,-4.2,-1.1,-1.9,-2,-29.9,0,0,49,31,0],
      [408,-4.4,-1.5,-1.3,-2.9,-21,3,0,5,1,69],
      [600,-4.4,-1.8,-1.1,-5.1,3.4,5,0,43,65,26],
      [107,-4.5,-2,-0.9,-5,1.5,2,0,48,17,8],
      [127,-4.5,-1.9,-1.1,-5.1,1.7,1,0,45,22,7],
      [367,-4.6,-3,-0.1,-5.9,10.4,3,0,67,69,53],
      [470,-4.6,-2.3,-1.1,-5.8,9.4,5,0,29,66,12],
      [41302,-4.8,-4.4,-1.4,-5.5,3.1,8,0,7,45,68],
      [581,-4.9,-2.3,-1.4,-5.7,3.8,2,0,67,11,34],
      [303,-5.1,-2.5,-1,-5.4,-1.4,3,0,55,56,25],
      [85,-5.1,-2.5,-0.8,-5.4,-1.9,1,0,30,60,34],
      [617,-5.1,-0.9,-0.4,-4.1,-16.9,2,0,45,7,16],
      [26,-5.2,-2.7,-1.9,-5.2,-4.4,4,0,41,6,58],
      [368,-5.2,-3.2,-0.7,-6.2,5.9,4,0,67,53,8],
      [178,-5.3,-0.9,-1.5,-4.8,-10.5,1,0,34,60,11],
      [71,-5.3,-2.4,-2,-5.8,0.1,2,0,12,35,49],
      [414,-5.4,-2.1,-0.9,-4.8,-11.6,0,0,45,30,44],
      [620,-5.4,-1.6,-1.5,-5.7,-1.3,5,0,48,17,29],
      [43,-5.4,-2.2,-1.4,-4.2,-19.1,0,0,12,49,31],
      [386,-5.4,-2.3,-1.2,-5.9,0.1,1,0,34,29,72],
      [708,-5.4,-2.5,-1.2,-4.7,-13.3,0,0,66,17,30],
      [607,-5.5,-2.1,-0.7,-4.2,-19.9,2,0,28,10,31],
      [663,-5.5,-3,-0.1,-6.2,3.1,6,0,30,28,49],
      [550,-5.5,-2.1,-1.9,-6,0.4,0,0,5,1,70],
      [55001,-5.5,-2.1,-1.9,-6.1,0.4,0,0,5,1,70],
      [135,-5.6,-4.9,-2.1,-6.5,4.5,7,0,41,58,6],
      [480,-5.6,-4.8,-1.8,-6.3,2.3,2,0,29,34,28],
      [75,-5.6,-2.8,-1.9,-4.4,-19.4,2,0,59,5,31],
      [634,-5.6,-3.5,-1.8,-5.3,-9.4,1,0,32,57,44],
      [559,-5.7,-2.4,-1.8,-4.6,-18.8,1,0,48,44,45],
      [533,-5.8,-2.6,-0.9,-5.8,-5.8,4,0,22,29,8],
      [222,-5.8,-2.5,-1.4,-5.5,-9.7,3,0,5,53,1],
      [269,-5.8,-3,-1.8,-4.4,-21.9,1,0,49,50,30],
      [73081,-5.9,-1.7,-0.4,-6.6,1.2,4,0,29,17,8],
      [479,-6,-4.2,-1.9,-6.3,-2.7,1,0,28,31,6],
      [568,-6,-2.6,-1.4,-4.5,-23.3,0,0,41,0,2],
      [122,-6,-3.7,-2,-6,-6,3,0,56,55,60],
      [247,-6,-2.7,-2,-4.9,-19.4,3,0,0,5,38],
      [233,-6.1,-4,-1.2,-6.5,-1.2,0,0,2,21,6],
      [113,-6.1,-1.5,-1.7,-3,-40.5,6,0,56,27,45],
      [78,-6.1,-3.8,-1,-6.6,-1,4,0,9,13,31],
      [544,-6.1,-3.3,-1.5,-4.8,-21,2,0,49,30,23],
      [542,-6.2,-3.7,-1.4,-7,3.5,4,0,45,68,66],
      [55,-6.2,-3.8,-1.5,-7,2.9,2,0,67,21,32],
      [336,-6.2,-3.3,-1.2,-5.6,-13.8,1,0,40,30,37],
      [654,-6.3,-1.8,-0.3,-5.7,-13,5,0,10,13,17],
      [319,-6.3,-2.9,-1.6,-6.2,-6.8,0,0,4,68,57],
      [301,-6.4,-1.4,-1.1,-4.6,-26.9,0,0,31,21,67],
      [35103,-6.4,-3.9,-1.1,-6.8,-2.1,5,0,69,71,51],
      [426,-6.4,-2.5,-0.3,-7.4,4.5,1,0,30,34,70],
      [196,-6.4,-4.8,-1.6,-6.3,-8,0,0,34,60,35],
      [508,-6.5,-3.2,-1.5,-7.2,1.3,0,0,73,20,19],
      [432,-6.5,-1.7,-1.4,-5.7,-16,0,0,44,67,27],
      [413,-6.6,-3.9,-1.8,-6.8,-3.5,2,0,35,11,12],
      [33,-6.6,-2.5,-1.4,-5.4,-19.6,0,0,0,44,40],
      [355,-6.6,-3.5,-1.3,-6.1,-13.3,0,0,44,39,34],
      [285,-6.7,-2,-2,-4.2,-34.1,0,0,31,67,44],
      [30,-6.7,-2.2,-1.2,-5.6,-18.3,0,0,41,37,44],
      [316,-6.7,-2.5,-1.2,-5.3,-23,0,0,23,50,0],
      [402,-6.7,-1.5,-2.3,-4.7,-29.9,2,0,45,7,67],
      [631,-6.7,-3.7,-1.2,-7.1,-3,4,0,9,10,31],
      [474,-6.8,-3.7,-1.7,-7.9,6.5,0,0,69,70,68],
      [324,-6.8,-2.7,-0.3,-6.8,-6.3,6,0,28,10,31],
      [128,-6.8,-4.1,-1.5,-8,6.2,1,0,69,71,18],
      [668,-6.8,-3.9,-0.8,-7.2,-2.1,3,0,31,13,10],
      [61,-6.8,-1.8,-1.5,-5.1,-26.9,1,0,21,67,5],
      [111,-6.9,-3.9,-1.5,-5.4,-24.1,2,0,59,5,31],
      [419,-6.9,-3.6,-1.5,-7.3,-2.7,0,0,21,32,52],
      [66801,-6.9,-3.9,-0.8,-7.3,-2.7,3,0,31,13,10],
      [57,-6.9,-2.4,-2.3,-6.8,-8,1,0,48,17,22],
      [517,-6.9,-2.9,-2.2,-5,-28.5,0,0,31,44,67],
      [254,-7,-3.5,-1.1,-7.7,1.5,4,0,11,35,12],
      [685,-7,-3.7,-1.2,-8.1,5.4,4,0,73,56,55],
      [193,-7,-1.3,-1.4,-5.4,-24.9,0,0,30,31,44],
      [38603,-7.1,-4.4,-1.2,-7.6,-0.5,0,0,29,34,72],
      [99,-7.1,-3.6,-0.9,-7.9,2.5,2,0,53,29,70],
      [482,-7.1,-3.4,-1,-7.9,1.2,2,0,34,29,60],
      [18,-7.2,-3.2,-1.2,-7.7,-1.6,0,0,50,30,72],
      [48,-7.2,-1.5,-1.8,-4.4,-38.3,0,0,30,49,31],
      [109,-7.2,-2.1,-1.5,-5.9,-21.9,0,0,23,72,2],
      [441,-7.2,-1.9,-2.2,-5.5,-26.9,0,0,21,67,31],
      [237,-7.3,-3,-2.1,-7.6,-3,2,0,48,17,8],
      [611,-7.3,-3.8,-2.4,-7.7,-2.1,0,0,20,70,18],
      [67,-7.3,-2.9,-1.7,-7,-10.5,3,0,29,48,22],
      [65,-7.3,-4.6,-1.3,-7.6,-4.4,0,0,35,60,72],
      [313,-7.3,-3.2,-2.2,-6.7,-14.6,1,0,45,7,42],
      [586,-7.4,-3.7,-2.5,-8.1,1.2,1,0,12,66,73],
      [58601,-7.4,-3.7,-2.5,-8.1,1.2,1,0,12,66,73],
      [58602,-7.4,-3.7,-2.5,-8.1,1.2,1,0,12,66,73],
      [58603,-7.4,-3.7,-2.5,-8.1,1.2,1,0,12,66,73],
      [28,-7.4,-3.2,-1.2,-7.8,-3.5,3,0,29,8,52],
      [180,-7.5,-3.6,-2.5,-6.7,-15.8,3,0,58,2,41],
      [192,-7.5,-4.2,-1.9,-7.4,-8,3,0,11,12,35],
      [525,-7.5,-3.1,-1.6,-6.4,-20.5,1,0,5,69,31],
      [188,-7.6,-0.7,-1.3,-5.4,-32.1,0,0,44,7,31],
      [35102,-7.6,-4,-1.1,-8.6,3.4,0,0,67,72,70],
      [200,-7.6,-2.9,-1.9,-7.4,-10.5,0,0,2,70,72],
      [123,-7.6,-3.1,-0.6,-8,-3.8,3,0,30,45,49],
      [327,-7.7,-2.5,-1.9,-5.6,-31.3,0,0,21,67,44],
      [696,-7.7,-3.7,-1.8,-6.4,-22.7,3,0,5,53,2],
      [66601,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66602,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66603,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66604,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66605,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66606,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66607,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66608,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66609,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66610,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66611,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66612,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66613,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66614,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66615,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66616,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66617,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66618,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [66619,-7.7,-2.4,-2.1,-7.1,-14.6,0,0,49,50,60],
      [705,-7.7,-4.3,-2.5,-7,-16.6,0,0,12,46,63],
      [281,-7.8,-3.1,-3.1,-5.7,-31.3,1,0,56,55,44],
      [455,-7.8,-4,-2.1,-8.2,-3.3,2,0,12,66,68],
      [682,-7.8,-3.2,-2.1,-7,-16.9,1,0,24,55,56],
      [556,-7.9,-4.8,-1.8,-8.2,-3.5,2,0,11,8,35],
      [35101,-7.9,-3,-1.2,-8.2,-3.8,0,0,10,70,69],
      [446,-7.9,-4.1,-1.4,-7.1,-16.3,0,0,45,63,56],
      [132,-7.9,-3.3,-1.8,-6.7,-21.9,1,0,18,26,24],
      [152,-8,-3.7,-1.9,-6.9,-19.6,0,0,12,66,11],
      [686,-8,-3.7,-2.6,-5.9,-31.9,0,0,31,57,4],
      [35,-8,-3,-1.7,-6.7,-23.5,0,0,56,24,55],
      [458,-8.1,-5.2,-2.8,-6.3,-27.7,1,0,67,11,21],
      [262,-8.1,-4.6,-1.4,-7.8,-10.8,3,0,57,20,44],
      [444,-8.1,-4.2,-2.3,-8,-9.1,1,0,21,52,70],
      [372,-8.1,-4.2,-1.7,-8.2,-7.1,0,0,70,72,19],
      [666,-8.1,-3,-2.5,-7.5,-14.9,0,0,30,72,49],
      [523,-8.2,-4.8,-3,-8.6,-4.2,3,0,58,41,6],
      [238,-8.2,-2.6,-2.3,-5.6,-38.3,0,0,31,42,51],
      [548,-8.3,-2.8,-1.9,-6.3,-31.9,0,0,11,31,67],
      [46,-8.4,-3.1,-2.2,-6,-35.2,0,0,31,45,67],
      [198,-8.4,-4.8,-2.3,-8.5,-7.7,0,0,72,57,44],
      [105,-8.4,-4.9,-1.8,-8.7,-5.8,0,0,70,52,29],
      [505,-8.4,-3.4,-2.2,-6.8,-26.6,0,0,44,13,12],
      [92,-8.5,-3.1,-2.5,-6.7,-28.3,0,0,44,30,12],
      [22,-8.6,-3,-1.6,-8.9,-5.2,0,0,50,34,30],
      [702,-8.6,-5.7,-2.6,-9.1,-3.3,3,0,41,24,58],
      [335,-8.6,-3.4,-2.5,-8.7,-7.7,0,0,45,73,10],
      [566,-8.6,-3.6,-2.1,-7.8,-18.3,1,0,2,58,69],
      [81,-8.6,-4.5,-2.6,-7.7,-19.4,1,0,6,41,43],
      [571,-8.7,-4.1,-1.8,-8.5,-10.5,1,0,57,20,19],
      [583,-8.7,-4.5,-1.7,-7.9,-17.4,1,0,51,42,64],
      [679,-8.8,-4,-1.2,-8.8,-9.1,0,0,70,65,43],
      [695,-8.8,-6,-2.5,-8.7,-9.4,2,0,41,6,46],
      [453,-8.8,-3.2,-2.8,-6.9,-29.9,0,0,48,8,56],
      [108,-8.8,-5,-1.9,-7.4,-24.4,0,0,36,66,64],
      [536,-8.9,-4.6,-2.4,-7.9,-20.2,1,0,8,21,70],
      [451,-9,-4.7,-2,-7.7,-24.1,1,0,30,50,44],
      [117,-9,-3.3,-2.1,-9.7,-1.6,2,0,67,70,8],
      [564,-9.1,-4.1,-2.1,-8.3,-18.3,1,0,5,1,53],
      [603,-9.3,-5.8,-2.2,-9.6,-5.2,1,0,58,69,37],
      [574,-9.3,-3.8,-2.9,-7.4,-30.8,0,0,31,21,44],
      [23,-9.3,-3.3,-1.7,-7.5,-29.1,0,0,23,2,56],
      [125,-9.4,-6.5,-2.8,-10.1,-1.3,3,0,6,58,41],
      [358,-9.4,-6,-2.2,-9.5,-8.5,0,0,72,29,34],
      [546,-9.5,-3.7,-2.6,-8.1,-24.4,0,0,24,55,67],
      [622,-9.5,-4.5,-1.9,-8.9,-15.5,0,0,72,30,29],
      [72,-9.5,-4.5,-1.8,-7.4,-32.7,1,0,9,27,12],
      [497,-9.5,-4.8,-1.9,-10.3,-0.2,1,0,11,8,12],
      [624,-9.5,-4.8,-2.5,-8.3,-23.3,1,0,57,14,15],
      [241,-9.5,-4.7,-2.3,-10.3,-0.8,0,0,70,52,40],
      [333,-9.6,-3.7,-2.2,-7.6,-32.4,0,0,21,67,31],
      [159,-9.7,-4.7,-2.4,-10.2,-3.5,0,0,69,70,42],
      [578,-9.7,-5.1,-2.4,-9.2,-14.9,0,0,29,72,34],
      [38601,-9.7,-3.9,-1.9,-8.9,-19.1,0,0,34,72,29],
      [345,-9.7,-4.4,-2.7,-8.3,-26.6,0,0,2,8,54],
      [15,-9.8,-4.7,-2.3,-8.7,-22.7,0,0,40,50,37],
      [459,-9.9,-5.3,-2.4,-9,-20.2,0,0,42,71,36],
      [514,-10,-4.4,-1.4,-10.3,-6.3,3,0,31,10,13],
      [512,-10,-4.6,-1.8,-10.4,-4.6,1,0,11,8,66],
      [698,-10,-4.4,-2.2,-8.1,-31.3,2,0,51,64,31],
      [83,-10,-4.7,-2.1,-9.6,-14.4,0,0,30,60,49],
      [163,-10.1,-4.7,-2.7,-7.6,-39.4,0,0,31,44,21],
      [596,-10.2,-5.6,-2.5,-10.8,-3.5,0,0,70,72,68],
      [510,-10.3,-5.1,-2.4,-10,-14.4,0,0,57,44,4],
      [207,-10.3,-5.1,-2.3,-11,-3,0,0,70,72,29],
      [170,-10.3,-6,-2.8,-9.3,-21.9,0,0,21,6,54],
      [594,-10.4,-5.4,-2.5,-11,-3.5,0,0,70,52,5],
      [39,-10.4,-4.4,-2.6,-7.9,-39.4,2,0,56,24,31],
      [592,-10.4,-4.9,-2.3,-9.7,-18.3,0,0,28,53,21],
      [59201,-10.4,-4.9,-2.3,-9.7,-18.3,0,0,28,53,21],
      [329,-10.5,-4.5,-2.5,-8.7,-31,0,0,21,60,43],
      [256,-10.5,-5.2,-2.4,-9.7,-19.6,1,0,9,10,17],
      [168,-10.5,-4.9,-2.1,-9.9,-17.4,2,0,30,40,49],
      [353,-10.6,-4.7,-2.2,-9.5,-23.5,0,0,31,30,47],
      [310,-10.6,-6.2,-2.6,-11.1,-5.2,2,0,58,6,41],
      [662,-10.7,-4.9,-2.1,-10.8,-9.4,1,0,30,28,31],
      [552,-10.7,-5.3,-3,-9.2,-26.9,1,0,52,31,57],
      [37,-10.7,-5.3,-2,-9,-29.4,0,0,10,13,31],
      [636,-10.8,-5.1,-2.3,-10.3,-16.3,0,0,31,70,50],
      [516,-10.8,-5.8,-2.1,-11,-8.3,1,0,67,70,39],
      [629,-10.8,-5,-2.8,-10.9,-9.9,0,0,70,4,20],
      [32,-10.8,-4.1,-2.6,-9,-31.3,0,0,44,56,0],
      [187,-10.9,-4.3,-2.9,-8.4,-39.6,0,0,44,31,45],
      [209,-10.9,-5.9,-2.7,-10.6,-14.6,0,0,31,56,72],
      [203,-10.9,-5.5,-2.8,-11.1,-9.4,0,0,72,34,29],
      [74,-10.9,-5.3,-3.1,-9,-32.7,0,0,59,31,5],
      [325,-11,-4.7,-2.3,-9.2,-30.5,0,0,31,35,37],
      [562,-11,-4.5,-1.4,-10.9,-12.1,0,0,70,72,30],
      [391,-11.1,-5.7,-3.1,-10.4,-18.5,0,0,31,28,10],
      [60,-11.1,-3.1,-2.5,-8.9,-36.3,1,0,21,67,31],
      [351,-11.2,-6.3,-1.9,-11.5,-7.4,0,0,64,71,42],
      [421,-11.2,-5.2,-2.6,-11.8,-4,1,0,11,71,12],
      [240,-11.2,-5.7,-2.5,-9.9,-26.3,0,0,31,9,13],
      [274,-11.3,-5.2,-2.9,-10.1,-24.9,0,0,31,66,4],
      [304,-11.3,-5.5,-2.1,-10.1,-25.8,0,0,43,26,65],
      [554,-11.4,-5.4,-1.7,-10.5,-20.8,0,0,10,9,31],
      [320,-11.4,-5.8,-2.4,-11.1,-14.4,0,0,67,70,53],
      [42101,-11.4,-5.2,-2.7,-12,-4.4,1,0,11,71,12],
      [388,-11.4,-5.3,-2.9,-11.8,-7.4,0,0,68,11,66],
      [670,-11.4,-5.4,-2.9,-10.6,-20.5,0,0,24,72,56],
      [67001,-11.4,-5.4,-2.9,-10.6,-20.5,0,0,24,72,56],
      [67002,-11.4,-5.4,-2.9,-10.6,-20.5,0,0,24,72,56],
      [67003,-11.4,-5.4,-2.9,-10.6,-20.5,0,0,24,72,56],
      [67004,-11.4,-5.4,-2.9,-10.6,-20.5,0,0,24,72,56],
      [148,-11.5,-6.1,-2.7,-10.8,-19.4,0,0,5,62,21],
      [138,-11.5,-4.7,-2.6,-10.7,-20.5,1,0,53,5,8],
      [156,-11.5,-5.9,-2,-11.1,-15.5,2,0,70,31,10],
      [428,-11.5,-5.8,-2.6,-11.6,-10.5,0,0,73,17,47],
      [352,-11.5,-6,-2.5,-10.8,-19.4,0,0,44,62,56],
      [29,-11.5,-4.9,-2.7,-10.1,-28,0,0,55,7,44],
      [674,-11.6,-5.1,-2.5,-10.5,-23.3,0,0,22,29,48],
      [71003,-11.7,-6,-2.8,-10.8,-21.9,0,0,66,31,12],
      [532,-11.7,-5.3,-2.7,-10.3,-27.4,0,0,29,22,48],
      [206,-11.7,-6.6,-2.3,-10.9,-21,0,0,45,21,53],
      [438,-11.8,-5.3,-2.4,-10.4,-27.7,0,0,5,31,1],
      [120,-11.8,-5.4,-3.2,-10.1,-31.6,0,0,67,39,65],
      [363,-11.8,-5.3,-2.3,-10.8,-23.3,0,0,71,64,51],
      [502,-11.9,-6.2,-2.6,-11.8,-12.4,0,0,70,67,36],
      [653,-11.9,-5.1,-2.3,-10.4,-29.1,0,0,10,13,31],
      [457,-11.9,-7.6,-2.9,-12.2,-8.3,1,0,67,21,70],
      [394,-11.9,-6,-2.7,-11.7,-14.9,0,0,67,21,36],
      [280,-11.9,-4.9,-3.5,-9.5,-39.9,0,0,56,24,31],
      [71002,-12,-6.2,-2.9,-11,-23,0,0,66,31,42],
      [424,-12,-5.6,-2.2,-12,-12.9,0,0,73,3,39],
      [498,-12.1,-6.2,-2.5,-10.9,-25.5,0,0,1,49,5],
      [70,-12.1,-6,-3.3,-11.6,-17.7,0,0,66,72,12],
      [431,-12.1,-3.6,-2.5,-9.8,-37.7,0,0,67,44,29],
      [543,-12.1,-4.8,-3,-10.2,-33.8,0,0,44,55,56],
      [328,-12.2,-5.2,-2.6,-10.7,-28.8,0,0,21,52,17],
      [173,-12.3,-5.3,-3.2,-9.9,-38.5,0,0,24,31,56],
      [400,-12.3,-6,-2.6,-11.9,-16.5,0,0,31,10,5],
      [331,-12.3,-5.6,-2.6,-11,-26.3,0,0,31,11,42],
      [194,-12.3,-4.6,-2.7,-10.4,-34.1,0,0,5,67,0],
      [77,-12.3,-5.9,-2.5,-12,-16,0,0,31,9,70],
      [651,-12.3,-5.8,-2.5,-12.5,-10.5,0,0,66,68,12],
      [8,-12.4,-6.1,-2.8,-12.3,-13.5,0,0,70,67,21],
      [710,-12.5,-6.5,-3.1,-11.3,-25.8,0,0,66,12,31],
      [140,-12.5,-5.3,-2.1,-10.9,-30.5,1,0,5,53,1],
      [41,-12.6,-5.9,-3.2,-10.5,-36.6,0,0,31,44,49],
      [449,-12.6,-5.6,-2.8,-11.6,-23.8,0,0,59,8,43],
      [246,-12.6,-6.4,-2.9,-10.5,-36,0,0,31,5,38],
      [277,-12.6,-6,-2.2,-12.5,-14.8,0,0,30,72,52],
      [582,-12.7,-6,-2.6,-11,-31.3,0,0,39,42,36],
      [225,-12.7,-5.2,-2.7,-11.5,-25.5,0,0,64,36,51],
      [520,-12.7,-6.2,-2.4,-11.9,-21.9,0,0,30,72,60],
      [294,-12.7,-5.9,-2.9,-10.9,-33,0,0,60,36,42],
      [627,-12.8,-5.8,-2.5,-12.3,-18.8,0,0,72,30,60],
      [504,-12.8,-5.2,-2.7,-10.4,-40.5,0,0,31,44,21],
      [443,-12.9,-6.2,-3.2,-11.2,-32.1,0,0,21,42,53],
      [179,-12.9,-5.6,-3,-11.4,-29.9,0,0,31,41,21],
      [64,-12.9,-5.3,-2.5,-12.1,-21.9,0,0,72,35,31],
      [58,-12.9,-5.8,-2,-12,-23.8,0,0,70,9,1],
      [66,-13,-5.8,-2.8,-11.1,-33.8,0,0,22,48,8],
      [71001,-13,-5.4,-3.3,-11.7,-27.1,0,0,31,37,65],
      [308,-13,-5.8,-3,-12.7,-16,0,0,29,8,72],
      [84,-13,-5.4,-2.8,-12,-24.9,0,0,31,60,30],
      [98,-13,-5.6,-2.7,-11.7,-27.7,0,0,31,67,29],
      [300,-13.1,-5.1,-2.7,-10.7,-40.2,0,0,31,67,17],
      [410,-13.1,-6.6,-2.4,-11.9,-26.3,0,0,1,43,73],
      [253,-13.1,-6.4,-3.3,-12.5,-19.9,0,0,11,12,39],
      [299,-13.1,-7,-2.8,-11.7,-28.5,0,0,5,53,1],
      [166,-13.1,-5.7,-3,-11.4,-33,0,0,49,33,50],
      [267,-13.1,-6.5,-3.1,-12.2,-24.1,0,0,45,31,72],
      [531,-13.1,-7.1,-2.5,-12.6,-18.8,0,0,66,53,18],
      [292,-13.1,-6.4,-3.1,-10.9,-38.3,0,0,31,36,44],
      [610,-13.1,-5.8,-3.4,-11.9,-27.4,0,0,42,51,44],
      [41301,-13.2,-6.7,-3.1,-13,-14.9,0,0,45,72,11],
      [278,-13.2,-5.5,-3.5,-11.5,-32.7,0,0,39,31,67],
      [572,-13.2,-4.3,-3.1,-10.8,-40.5,0,0,7,67,21],
      [347,-13.2,-6.2,-2.8,-11.4,-34.1,0,0,45,1,33],
      [361,-13.2,-6.7,-3,-11.6,-31.3,0,0,51,42,36],
      [258,-13.2,-5.8,-3.2,-11.2,-36,0,0,36,30,1],
      [118,-13.3,-5.5,-2.9,-11.2,-36.6,0,0,31,52,5],
      [177,-13.3,-5.8,-3.2,-11.9,-29.1,0,0,42,60,43],
      [51,-13.3,-5.8,-2.9,-12.9,-18.5,0,0,21,70,17],
      [174,-13.3,-5.1,-3.4,-10.8,-42.4,0,0,56,24,31],
      [619,-13.3,-6.4,-3.2,-12,-28.8,0,0,48,17,29],
      [712,-13.4,-6.1,-2.6,-12.3,-26,0,0,31,71,36],
      [322,-13.5,-7,-3,-12,-30.2,0,0,31,28,53],
      [633,-13.5,-6.8,-2.8,-11.6,-35.2,0,0,31,66,44],
      [613,-13.5,-6.1,-2.6,-11.8,-33.8,0,0,36,42,31],
      [271,-13.6,-6.9,-3.4,-12.8,-22.4,0,0,54,67,12],
      [439,-13.6,-7,-3.4,-12.4,-26.9,0,0,56,72,55],
      [541,-13.6,-5.9,-3.2,-12.8,-22.4,0,0,45,66,49],
      [137,-13.7,-6.7,-3,-12.7,-24.1,0,0,31,46,21],
      [17,-13.7,-6.5,-2.9,-13,-21,0,0,30,52,49],
      [5,-13.7,-6.3,-2.4,-13.1,-19.9,0,0,31,70,28],
      [101,-13.7,-8.7,-3,-14.6,-3.3,2,0,41,58,70],
      [660,-13.7,-6.8,-3.2,-13.4,-16.9,0,0,52,70,43],
      [90,-13.7,-5.9,-3.2,-11.9,-33.5,0,0,31,65,42],
      [524,-13.7,-6.4,-2.8,-11.7,-36.9,0,0,31,5,39],
      [175,-13.7,-5.6,-3.4,-12.2,-31.3,0,0,24,36,48],
      [551,-13.8,-6.7,-3.3,-11.7,-36.9,0,0,52,31,44],
      [312,-13.8,-7.5,-3.7,-12.9,-23.8,0,0,41,6,58],
      [397,-13.8,-6.7,-3.2,-12.9,-24.4,0,0,30,34,12],
      [69,-13.8,-6.5,-3.2,-12.1,-33,0,0,43,42,56],
      [228,-13.8,-6.6,-3,-11.9,-35.5,0,0,31,49,1],
      [158,-13.9,-6.1,-3.1,-12.7,-26.9,0,0,36,52,43],
      [657,-13.9,-6.9,-3.2,-13.7,-16.3,0,0,67,39,30],
      [714,-13.9,-6.3,-3.2,-11.9,-37.1,0,0,49,30,60],
      [529,-13.9,-5.9,-3,-12.9,-25.8,0,0,52,30,21],
      [318,-14,-6.6,-3.2,-12,-37.4,0,0,42,36,31],
      [56,-14.1,-6.3,-3.6,-12.5,-32.1,0,0,48,5,65],
      [288,-14.1,-5.9,-3.2,-14.2,-13,0,0,44,34,62],
      [577,-14.1,-6.7,-2.7,-12.9,-28.5,0,0,72,43,35],
      [79,-14.1,-6.2,-2.9,-13.8,-17.4,0,0,72,52,5],
      [371,-14.2,-6.3,-2.9,-12.6,-31.9,0,0,31,44,42],
      [417,-14.2,-7.2,-3.5,-13,-27.7,0,0,41,6,44],
      [688,-14.2,-6.3,-3,-12.4,-34.9,0,0,5,53,1],
      [535,-14.3,-6.3,-3.1,-12.2,-38.5,0,0,31,5,42],
      [669,-14.3,-6.5,-3.1,-13.1,-28.5,0,0,72,55,43],
      [66901,-14.3,-6.5,-3.1,-13.1,-28.5,0,0,72,55,43],
      [66902,-14.3,-6.5,-3.1,-13.1,-28.5,0,0,72,55,43],
      [66903,-14.3,-6.5,-3.1,-13.1,-28.5,0,0,72,55,43],
      [66904,-14.3,-6.5,-3.1,-13.1,-28.5,0,0,72,55,43],
      [597,-14.3,-7.3,-2.8,-13.8,-20.2,0,0,65,43,7],
      [672,-14.4,-7,-3.2,-13.4,-25.2,0,0,11,12,66],
      [291,-14.4,-5.6,-2.9,-13.6,-23,0,0,52,45,48],
      [588,-14.4,-6.4,-3.2,-12.7,-33.5,0,0,45,7,63],
      [20,-14.4,-5.8,-3.1,-13.9,-19.9,0,0,39,42,73],
      [25,-14.4,-7,-3.5,-12.8,-33.3,0,0,39,42,31],
      [231,-14.4,-6.2,-3.3,-13.4,-26.3,0,0,21,31,43],
      [311,-14.4,-7.7,-3.6,-13.8,-21.6,0,0,6,41,0],
      [650,-14.5,-6.9,-3.4,-13.5,-26.3,0,0,31,66,35],
      [387,-14.5,-6.8,-3.7,-13.5,-26,0,0,31,66,35],
      [440,-14.6,-6.4,-3.5,-12,-43.5,0,0,31,0,54],
      [95,-14.6,-6.5,-3.2,-12.9,-33,0,0,31,5,59],
      [587,-14.6,-6.9,-3.4,-14.9,-11,0,0,58,70,37],
      [27,-14.6,-5.9,-3.3,-13.2,-30.2,0,0,30,8,5],
      [404,-14.7,-7.4,-3.2,-13.3,-30.2,0,0,37,58,6],
      [216,-14.7,-6.7,-3,-13.3,-29.9,0,0,5,42,60],
      [162,-14.7,-6.8,-3.2,-14.3,-19.2,0,0,33,42,60],
      [667,-14.7,-7.3,-2.8,-13.7,-26,0,0,31,70,10],
      [528,-14.7,-6.7,-2.8,-14.3,-20.2,0,0,72,34,52],
      [218,-14.7,-7.1,-3.4,-13.3,-31.3,0,0,31,53,28],
      [519,-14.8,-7.1,-3.5,-13.3,-31.9,0,0,31,30,60],
      [116,-14.8,-6.3,-3.4,-13.5,-29.6,0,0,31,67,1],
      [366,-14.8,-6.8,-3.8,-14,-24.4,0,0,67,39,36],
      [86,-14.9,-7.2,-3.4,-13.6,-29.4,0,0,36,51,64],
      [496,-14.9,-7.5,-3.5,-14.8,-16.3,0,0,11,68,12],
      [557,-14.9,-6.3,-2.6,-13.1,-36,0,0,31,50,45],
      [223,-15,-6.4,-3.3,-13.1,-35.5,0,0,31,39,51],
      [370,-15,-6,-3.2,-13.1,-36.3,0,0,67,31,42],
      [684,-15,-7.1,-3.7,-14.2,-24.1,0,0,24,72,55],
      [422,-15.1,-7.4,-3.1,-13.9,-28.3,0,0,67,31,46],
      [42201,-15.1,-7.4,-3.1,-13.9,-28.3,0,0,67,31,46],
      [341,-15.1,-6,-3.1,-13.7,-30.8,0,0,30,5,36],
      [165,-15.1,-7.1,-3.5,-12.9,-39.9,0,0,52,2,37],
      [296,-15.1,-6.8,-3.4,-12.9,-40.2,0,0,36,28,65],
      [570,-15.1,-7.5,-3.5,-13.4,-34.9,0,0,57,31,4],
      [580,-15.2,-7.1,-3,-14,-28.8,0,0,31,49,24],
      [374,-15.2,-7,-2.7,-14.5,-22.7,0,0,43,73,25],
      [501,-15.2,-6.7,-3.6,-13.6,-33,0,0,30,43,52],
      [293,-15.2,-6.6,-3.4,-12.8,-42.4,0,0,49,42,31],
      [54,-15.2,-6.8,-3.2,-13.7,-33,0,0,30,52,53],
      [104,-15.2,-7.1,-3.6,-14,-28.8,0,0,13,39,42],
      [585,-15.2,-7.3,-3.3,-13.9,-30.5,0,0,31,66,42],
      [58501,-15.2,-7.3,-3.3,-13.9,-30.5,0,0,31,66,42],
      [58502,-15.2,-7.3,-3.3,-13.9,-30.5,0,0,31,66,42],
      [58503,-15.2,-7.3,-3.3,-13.9,-30.5,0,0,31,66,42],
      [447,-15.3,-6.6,-3.6,-13.3,-38.3,0,0,10,43,26],
      [314,-15.3,-7.9,-3.5,-15,-18.8,0,0,7,47,68],
      [220,-15.3,-7.2,-3.1,-13.5,-35.5,0,0,31,43,5],
      [406,-15.3,-7.2,-3.6,-13,-41,0,0,0,36,5],
      [418,-15.4,-7,-3.7,-13.7,-34.4,0,0,31,30,39],
      [21,-15.4,-7.4,-3.6,-13.6,-35.8,0,0,31,49,42],
      [425,-15.4,-7.7,-3.6,-14.6,-24.1,0,0,30,72,31],
      [678,-15.4,-8.4,-3.3,-15.4,-15.5,0,0,72,29,39],
      [67801,-15.4,-8.4,-3.3,-15.4,-15.5,0,0,72,29,39],
      [53,-15.4,-7.2,-3,-14.8,-22.7,0,0,15,36,48],
      [167,-15.5,-6.4,-3.5,-13.4,-39.6,0,0,56,23,36],
      [507,-15.7,-6.9,-2.8,-14.9,-23.8,0,0,62,44,36],
      [147,-15.7,-7.1,-3.4,-13.8,-36.9,0,0,5,31,42],
      [540,-15.7,-7.2,-4,-14.1,-33.8,0,0,31,36,43],
      [261,-15.7,-6.7,-3.4,-13.5,-40.8,0,0,31,52,49],
      [692,-15.8,-7.1,-3.5,-14.6,-29.1,0,0,43,67,53],
      [704,-15.9,-6.5,-3.6,-13.8,-38.8,0,0,66,42,60],
      [264,-15.9,-7.4,-3.4,-15.4,-21.9,0,0,45,60,64],
      [599,-15.9,-5.9,-2.6,-15.1,-24.9,0,0,65,73,43],
      [16,-15.9,-7.7,-3.8,-14,-37.7,0,0,31,30,7],
      [255,-15.9,-8,-3.6,-14.6,-31.3,0,0,28,13,31],
      [390,-16,-8.4,-3.3,-14.7,-30.8,0,0,70,28,1],
      [7,-16,-7.3,-3.5,-14.6,-31.6,0,0,42,43,53],
      [339,-16,-7.4,-3.2,-14.2,-36.3,0,0,43,10,28],
      [605,-16.1,-7.8,-3.7,-15.1,-27.4,0,0,72,31,42],
      [393,-16.1,-7.3,-3.7,-14.8,-31.3,0,0,30,53,67],
      [204,-16.2,-7.1,-3.2,-14.6,-34.1,0,0,45,42,65],
      [155,-16.2,-8.1,-3,-14.9,-30.8,0,0,31,10,28],
      [396,-16.2,-7.1,-3.6,-14.2,-39.1,0,0,31,49,24],
      [63,-16.3,-7.3,-3.8,-14.4,-37.1,0,0,31,30,39],
      [172,-16.3,-7.5,-4.1,-14.1,-42.1,0,0,31,42,39],
      [17201,-16.3,-7.5,-4.1,-14.1,-42.1,0,0,31,42,39],
      [676,-16.3,-7.7,-3.1,-15.7,-23.3,0,0,39,28,42],
      [67601,-16.3,-7.7,-3.1,-15.7,-23.3,0,0,39,28,42],
      [67602,-16.3,-7.7,-3.1,-15.7,-23.3,0,0,39,28,42],
      [67603,-16.3,-7.7,-3.1,-15.7,-23.3,0,0,39,28,42],
      [67604,-16.3,-7.7,-3.1,-15.7,-23.3,0,0,39,28,42],
      [67605,-16.3,-7.7,-3.1,-15.7,-23.3,0,0,39,28,42],
      [67606,-16.3,-7.7,-3.1,-15.7,-23.3,0,0,39,28,42],
      [67607,-16.3,-7.7,-3.1,-15.7,-23.3,0,0,39,28,42],
      [67608,-16.3,-7.7,-3.1,-15.7,-23.3,0,0,39,28,42],
      [67609,-16.3,-7.7,-3.1,-15.7,-23.3,0,0,39,28,42],
      [511,-16.4,-6.8,-3.9,-14.9,-33,0,0,31,11,42],
      [420,-16.4,-7.5,-3.7,-14.8,-34.9,0,0,31,66,42],
      [283,-16.5,-7.2,-3.5,-14.5,-39.1,0,0,36,31,46],
      [527,-16.5,-7.6,-3.8,-15.5,-28,0,0,52,72,31],
      [276,-16.6,-7.5,-3.8,-14.7,-37.7,0,0,31,24,34],
      [509,-16.6,-7.6,-3.7,-14.7,-38.5,0,0,31,44,4],
      [595,-16.7,-8.5,-3.8,-15.5,-29.9,0,0,31,44,7],
      [343,-16.7,-7.9,-3.8,-15.5,-29.6,0,0,30,31,72],
      [403,-16.7,-7.8,-3.6,-14.7,-39.4,0,0,31,36,65],
      [661,-16.7,-7.7,-3.6,-15,-36.6,0,0,31,49,30],
      [191,-16.7,-7.7,-3.8,-14.5,-41.6,0,0,31,36,42],
      [290,-16.8,-7,-3.4,-14.9,-38,0,0,30,3,43],
      [307,-16.8,-8.5,-4.2,-15.2,-34.6,0,0,36,66,63],
      [252,-16.8,-7.8,-3.8,-15.1,-36.6,0,0,31,11,12],
      [190,-16.8,-7.9,-3.4,-15.7,-29.9,0,0,12,10,66],
      [513,-16.9,-7.1,-3.2,-15.7,-30.8,0,0,70,28,1],
      [273,-17,-7.3,-3.9,-15.1,-38.5,0,0,31,42,39],
      [4,-17,-8.4,-3.1,-15.8,-31.3,0,0,70,10,28],
      [161,-17,-8.4,-3.9,-14.9,-41.9,0,0,36,5,31],
      [433,-17.1,-7.8,-4.1,-15.9,-30.2,0,0,72,43,31],
      [133,-17.1,-8.3,-3.6,-15.5,-36,0,0,49,60,66],
      [656,-17.2,-7.9,-3.5,-15.6,-35.5,0,0,52,1,36],
      [270,-17.2,-8.3,-3.7,-15.1,-41,0,0,31,36,39],
      [515,-17.3,-6.8,-3.4,-15.4,-38,0,0,30,52,31],
      [287,-17.3,-7.7,-3.2,-15.6,-36,0,0,5,30,36],
      [50,-17.3,-7.5,-3.7,-15.4,-39.6,0,0,46,30,31],
      [183,-17.4,-7.8,-4,-15.9,-34.6,0,0,24,52,30],
      [506,-17.5,-8.7,-3.5,-15.5,-39.1,0,0,43,44,48],
      [427,-17.5,-7.6,-3.4,-16,-33.5,0,0,12,43,44],
      [495,-17.5,-7.7,-3.9,-16.2,-32.4,0,0,43,42,31],
      [309,-17.6,-8.9,-4.2,-16,-35.5,0,0,31,36,42],
      [202,-17.6,-9.5,-4,-16.7,-27.7,0,0,72,31,53],
      [522,-17.6,-8.8,-3.8,-15.8,-38.5,0,0,36,42,44],
      [19,-17.7,-7.3,-3.7,-15.7,-40.2,0,0,31,36,42],
      [13,-17.7,-8.6,-4,-15.5,-43,0,0,56,42,36],
      [694,-17.7,-9,-4,-16,-37.1,0,0,36,44,42],
      [399,-17.8,-8.3,-3.6,-15.7,-40.8,0,0,28,43,31],
      [456,-17.8,-8.6,-3.7,-16.5,-32.7,0,0,5,28,46],
      [265,-17.9,-8,-4,-15.8,-41.3,0,0,49,42,66],
      [10,-17.9,-7.7,-4,-15.8,-42.7,0,0,5,7,3],
      [129,-18,-8.3,-4.1,-15.9,-41.6,0,0,31,39,36],
      [236,-18,-8,-3.7,-15.8,-42.7,0,0,36,44,39],
      [239,-18,-9.7,-4,-16.9,-31.6,0,0,31,44,42],
      [616,-18.1,-8.1,-3.3,-16.5,-36,0,0,49,4,65],
      [266,-18.1,-8.2,-3.5,-16.1,-41,0,0,49,65,43],
      [268,-18.1,-8.2,-3.5,-16.1,-41,0,0,49,65,43],
      [14,-18.3,-8.2,-3.6,-16.2,-42.4,0,0,56,42,44],
      [401,-18.3,-8,-3.8,-16.3,-41.3,0,0,1,42,49],
      [415,-18.4,-9,-4.2,-16.5,-40.2,0,0,31,5,42],
      [52,-18.4,-7.7,-3.9,-16.8,-36.9,0,0,30,42,43],
      [90025,-18.4,-9.1,-4,-17,-34.6,0,0,46,31,44],
      [90225,-18.4,-9.1,-4,-17,-34.6,0,0,46,31,44],
      [263,-18.5,-8.9,-3.8,-16.5,-41.6,0,0,43,28,42],
      [298,-18.6,-8.5,-4.3,-16.6,-41.9,0,0,31,55,56],
      [664,-18.7,-8.3,-3.6,-16.6,-42.4,0,0,31,44,49],
      [665,-18.7,-8.7,-4.3,-16.7,-41.6,0,0,31,65,46],
      [677,-18.8,-9.1,-4.1,-18,-28.8,0,0,72,31,66],
      [659,-18.9,-8.8,-3.9,-16.8,-41.9,0,0,66,5,28],
      [11,-19.2,-8.4,-3.9,-17.2,-42.1,0,0,44,49,66],
      [412,-19.3,-8.4,-4.2,-17.3,-42.1,0,0,42,39,15],
      [41201,-19.3,-8.4,-4.2,-17.3,-42.1,0,0,42,39,15],
      [41202,-19.3,-8.4,-4.2,-17.3,-42.1,0,0,42,39,15],
      [349,-19.6,-8.3,-4,-17.6,-42.7,0,0,31,39,13],
      [602,-20,-9.5,-4.1,-18.1,-40.5,0,0,44,31,46],
      [201,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20101,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20102,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20103,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20104,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20105,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20106,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20107,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20108,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20109,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20110,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20111,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20112,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20113,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20114,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20115,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20116,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20117,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20118,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20119,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20120,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20121,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20122,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20123,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20124,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20125,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20126,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [20127,-20.1,-9.2,-4.5,-18.3,-39.9,0,0,31,43,5],
      [100,-20.4,-10.7,-4.4,-19.7,-29.1,0,0,5,31,65],
      [213,-20.5,-10.8,-4.6,-18.9,-38.8,0,0,5,65,53],
      [235,-20.9,-11,-4.7,-19,-42.4,0,0,36,31,28],
      [360,-21.2,-10,-4.7,-19.5,-40.2,0,0,31,53,5]],"teams":[[103,589,464,609,250,72481],
      [103,589,464,609,64602,72481],
      [103,589,464,697,250,72481],
      [103,464,609,697,250,72481],
      [103,464,697,445,250,72481],
      [464,697,437,55501,250,72481],
      [103,464,697,445,382,72481],
      [103,589,464,609,64602,70031],
      [103,464,609,697,64602,70031],
      [103,464,697,437,64602,70031],
      [103,589,464,609,250,70031],
      [103,589,609,697,64602,70031],
      [103,589,697,437,64602,70031],
      [103,589,437,435,64602,70031],
      [464,609,697,445,250,72481],
      [464,697,445,55501,250,72481],
      [103,464,609,437,64602,70031],
      [103,464,609,697,250,70031],
      [103,464,609,437,250,70031],
      [103,609,437,445,250,70031],
      [103,464,609,55501,250,72481],
      [103,589,464,697,250,70031],
      [103,589,697,437,250,70031],
      [103,589,437,445,250,70031],
      [103,697,437,55501,250,70031],
      [103,437,55501,435,250,70031],
      [103,609,697,445,64602,70031],
      [103,437,445,55501,64602,70031],
      [103,609,697,437,64602,70031],
      [589,464,609,697,64602,72481],
      [103,589,609,445,64602,70031],
      [103,589,464,437,64602,70031],
      [103,589,464,437,445,70031],
      [103,589,464,437,382,70031],
      [103,589,609,697,250,72481],
      [103,589,697,437,250,72481],
      [103,589,437,445,250,72481],
      [103,589,437,435,250,72481],
      [103,589,609,437,250,72481],
      [103,697,437,445,64602,70031],
      [103,697,437,445,382,70031],
      [103,697,445,435,382,70031],
      [103,589,464,445,250,72481],
      [589,464,609,435,250,72481],
      [103,464,609,697,64602,72481],
      [103,589,464,697,64602,70031],
      [103,589,609,437,64602,70031],
      [103,589,609,697,250,70031],
      [103,589,609,437,250,70031],
      [103,589,609,437,55501,250],
      [103,437,445,435,64602,70031],
      [103,464,437,445,64602,70031],
      [103,464,437,445,382,70031],
      [103,589,464,697,64602,72481],
      [103,464,697,437,250,72481],
      [464,697,445,55501,382,72481],
      [464,697,445,435,382,72481],
      [103,589,609,697,64602,72481],
      [103,589,464,609,437,250],
      [103,464,609,445,250,72481],
      [103,589,464,445,382,72481],
      [103,464,609,445,64602,70031],
      [103,609,697,437,250,70031],
      [103,609,445,55501,250,70031],
      [103,589,437,435,250,70031],
      [589,464,609,437,250,70031],
      [464,609,697,437,64602,72481],
      [464,697,55501,435,64602,72481],
      [103,437,445,435,250,72481],
      [103,437,445,435,382,70031],
      [103,589,55501,435,382,72481],
      [103,464,697,437,64602,72481],
      [103,589,464,445,64602,72481],
      [464,609,697,55501,250,72481],
      [103,589,437,55501,64602,70031],
      [103,609,437,55501,250,70031],
      [103,589,464,437,250,72481],
      [103,589,609,437,64602,72481],
      [103,589,437,445,64602,72481],
      [589,437,445,435,64602,72481],
      [589,609,437,445,64602,72481],
      [464,609,437,445,64602,72481],
      [103,589,464,437,250,70031],
      [103,589,437,445,382,70031],
      [103,464,697,445,64602,70031],
      [103,437,445,55501,382,70031],
      [589,464,609,437,64602,72481],
      [103,589,697,437,64602,72481],
      [103,589,464,609,55501,250],
      [103,589,437,445,64602,70031],
      [103,697,445,435,64602,70031],
      [103,589,464,445,382,70031],
      [103,609,445,435,382,70031],
      [103,609,445,55501,64602,70031],
      [103,464,697,445,382,70031],
      [103,609,697,437,55501,250],
      [464,609,437,445,250,70031],
      [103,464,609,437,55501,250],
      [464,609,697,437,250,70031],
      [589,609,445,55501,250,72481],
      [103,464,609,697,437,250],
      [103,589,609,437,445,250],
      [103,589,464,609,697,70031],
      [103,464,609,445,382,70031],
      [589,464,609,55501,250,72481]],"runs":[[145,145,0,254,1,300,1,300,1,300,1,300,1,300,1,300,1,300,1,300,0,254,1,300,1,300,1,300,1,300,1,300,1,300,1,300,1,300],
      [144,144,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299],
      [146,146,0,222,1,246,1,246,2,300,2,300,2,300,2,300,2,300,2,300,0,225,1,251,1,251,2,300,2,300,2,300,2,300,2,300,2,300],
      [150,150,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [151,151,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [250,250,0,23,0,23,0,23,3,278,3,278,4,279,5,273,6,293,6,293,0,23,0,23,0,23,3,279,3,279,4,279,5,273,6,293,6,293],
      [249,249,0,289,1,296,1,296,1,296,1,296,1,296,1,296,1,296,1,296,0,289,0,289,0,289,0,289,0,289,0,289,0,289,0,289,0,289],
      [251,251,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [377,377,0,0,1,39,7,275,8,265,9,296,9,296,9,296,9,296,9,296,0,0,1,43,7,276,8,267,9,296,9,296,9,296,9,296,9,296],
      [378,378,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [379,379,0,276,0,276,10,282,10,282,10,282,10,282,10,282,10,282,10,282,0,276,0,276,10,282,10,282,10,282,10,282,10,282,10,282,10,282],
      [383,383,0,202,1,290,10,297,10,297,10,297,10,297,10,297,10,297,10,297,0,206,1,291,10,297,10,297,10,297,10,297,10,297,10,297,10,297],
      [382,382,0,0,1,0,7,60,11,90,12,131,12,131,12,131,12,131,13,212,0,0,1,0,7,63,11,92,12,131,12,131,12,131,12,131,13,212],
      [385,385,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299],
      [386,386,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [386,38601,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [386,38602,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [386,38603,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [480,480,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [482,482,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [483,483,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [484,484,0,269,1,285,7,298,7,298,7,298,7,298,7,298,7,298,7,298,0,269,1,285,7,298,7,298,7,298,7,298,7,298,7,298,7,298],
      [487,487,0,286,1,299,1,299,1,299,1,299,1,299,1,299,1,299,1,299,0,279,1,299,1,299,1,299,1,299,1,299,1,299,1,299,1,299],
      [48701,48701,0,291,1,300,1,300,1,300,1,300,1,300,1,300,1,300,1,300,0,290,1,300,1,300,1,300,1,300,1,300,1,300,1,300,1,300],
      [485,485,0,1,0,1,0,1,3,7,3,7,14,211,15,285,15,285,15,285,0,1,0,1,0,1,3,7,3,7,14,211,15,285,15,285,15,285],
      [486,486,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [643,643,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [644,644,0,190,1,295,1,295,1,295,1,295,1,295,1,295,1,295,1,295,0,190,1,295,1,295,1,295,1,295,1,295,1,295,1,295,1,295],
      [646,646,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [64601,64601,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [64602,64602,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,295],
      [638,638,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296],
      [639,639,0,6,1,55,7,282,7,282,16,288,16,288,16,288,16,288,16,288,0,6,1,58,7,284,7,284,16,289,16,289,16,289,16,289,16,289],
      [640,640,0,273,0,273,10,300,10,300,10,300,10,300,10,300,10,300,10,300,0,273,0,273,10,300,10,300,10,300,10,300,10,300,10,300,10,300],
      [649,649,0,63,0,63,10,159,17,148,18,186,19,264,20,287,20,287,20,287,0,68,0,68,10,159,17,148,18,186,19,264,20,291,20,291,20,291],
      [494,494,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [648,648,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [64801,64801,0,229,0,229,10,299,10,299,10,299,10,299,10,299,10,299,10,299,0,229,0,229,10,299,10,299,10,299,10,299,10,299,10,299,10,299],
      [647,647,0,0,0,0,10,71,21,88,22,168,23,198,24,235,24,235,25,272,0,0,0,0,10,72,21,88,22,168,23,198,24,235,24,235,25,272],
      [645,645,0,0,1,212,7,270,11,258,11,258,26,268,27,276,27,276,27,276,0,0,1,212,7,270,11,258,11,258,26,268,27,276,27,276,27,276],
      [64101,64101,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297],
      [64201,64201,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299],
      [64501,64501,0,0,1,222,7,243,8,264,28,269,28,269,28,269,28,269,28,269,0,0,1,225,7,243,8,264,28,269,28,269,28,269,28,269,28,269],
      [716,716,0,174,0,174,10,300,10,300,10,300,10,300,10,300,10,300,10,300,0,174,0,174,10,300,10,300,10,300,10,300,10,300,10,300,10,300],
      [717,717,0,210,1,260,1,260,29,299,29,299,29,299,29,299,29,299,29,299,0,210,1,260,1,260,29,299,29,299,29,299,29,299,29,299,29,299],
      [718,718,0,0,1,45,7,111,11,115,11,115,30,166,30,166,30,166,30,166,0,0,1,44,7,106,11,119,11,119,30,167,30,167,30,167,30,167],
      [719,719,0,0,1,0,7,0,7,0,31,11,32,13,32,13,33,62,33,62,0,0,1,0,7,0,7,0,31,11,32,13,32,13,33,62,33,62],
      [720,720,0,97,0,97,0,97,34,112,35,214,36,247,36,247,36,247,37,291,0,105,0,105,0,105,34,120,38,228,36,255,36,255,36,255,37,294],
      [72001,72001,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [721,721,0,0,1,0,7,0,11,0,9,6,39,28,39,28,40,95,41,146,0,0,1,0,7,0,11,1,9,6,39,28,39,28,40,95,41,146],
      [488,488,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [491,491,0,19,0,19,0,19,2,28,2,28,42,46,42,46,42,46,43,103,0,19,0,19,0,19,2,28,2,28,42,46,42,46,42,46,43,103],
      [492,492,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [49201,49201,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297],
      [384,384,0,27,1,293,1,293,44,293,44,293,44,293,44,293,44,293,44,293,0,32,1,293,1,293,44,293,44,293,44,293,44,293,44,293,44,293],
      [243,243,0,39,1,283,1,283,45,294,45,294,45,294,45,294,45,294,45,294,0,40,1,277,1,277,45,293,45,293,45,293,45,293,45,293,45,293],
      [244,244,0,5,0,5,0,5,3,286,3,286,3,286,3,286,3,286,3,286,0,6,0,6,0,6,3,291,3,291,14,299,14,299,14,299,14,299],
      [245,245,0,0,1,37,7,277,11,293,46,293,46,293,46,293,46,293,46,293,0,0,1,44,7,275,11,292,46,294,46,294,46,294,46,294,46,294],
      [380,380,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [381,381,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [481,481,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [641,641,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299],
      [642,642,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298],
      [71501,71501,0,135,0,135,10,213,47,209,48,274,48,274,49,296,49,296,49,296,0,150,0,150,10,220,47,217,48,277,48,277,49,299,49,299,49,299],
      [71502,71502,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],
      [73801,73801,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,295,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299],
      [73811,73811,0,296,1,299,1,299,1,299,1,299,1,299,1,299,1,299,1,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299],
      [73841,73841,0,51,1,297,1,297,1,297,1,297,1,297,1,297,1,297,1,297,0,58,1,297,1,297,1,297,1,297,1,297,1,297,1,297,1,297],
      [77191,77191,0,0,0,0,7,0,45,8,31,118,32,140,32,140,33,219,33,219,0,0,0,0,7,0,45,8,31,118,32,140,32,140,33,219,33,219],
      [73821,73821,0,0,1,0,7,23,45,24,12,55,12,55,12,55,12,55,50,101,0,0,1,0,7,23,45,24,12,55,12,55,12,55,12,55,50,101],
      [73831,73831,0,0,1,0,7,0,7,0,7,0,51,1,51,1,52,214,52,214,0,0,1,0,7,0,7,0,7,0,51,1,51,1,52,214,52,214],
      ["kanto",0,0,99,1,164,1,164,1,164,1,164,1,164,1,164,1,164,1,164,0,109,1,164,1,164,1,164,1,164,1,164,1,164,1,164,1,164],
      ["johto",0,0,149,1,164,1,164,1,164,1,164,1,164,1,164,1,164,1,164,0,152,1,164,1,164,1,164,1,164,1,164,1,164,1,164,1,164],
      ["hoenn",0,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164],
      ["sinnoh",0,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164],
      ["unova",0,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164],
      ["kalos",0,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164,0,164]],"cxRuns":{"144":[0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296],"145":[0,53,1,279,1,279,44,300,44,300,44,300,44,300,44,300,44,300,0,53,1,279,1,279,44,300,44,300,44,300,44,300,44,300,44,300],"146":[0,168,1,202,1,202,53,300,53,300,53,300,53,300,53,300,53,300,0,172,1,211,1,211,53,300,53,300,53,300,53,300,53,300,53,300],"150":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"151":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"243":[0,5,1,180,7,205,45,238,45,238,72,300,72,300,72,300,72,300,0,4,1,179,7,200,45,236,45,236,72,300,72,300,72,300,72,300],"244":[0,2,0,2,0,2,3,252,3,252,3,252,73,297,73,297,73,297,0,2,0,2,0,2,3,241,3,241,14,274,15,288,15,288,15,288],"245":[0,0,1,2,7,173,11,220,46,268,46,268,74,253,74,253,13,298,0,0,1,5,7,178,11,224,46,269,46,269,46,269,46,269,13,297],"249":[0,273,1,290,1,290,57,298,57,298,57,298,57,298,57,298,57,298,0,281,1,295,1,295,1,295,1,295,1,295,1,295,1,295,1,295],"250":[0,12,0,12,0,12,3,228,54,227,14,253,14,253,55,278,56,288,0,12,0,12,0,12,3,229,54,227,14,256,14,256,55,278,56,288],"251":[0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"377":[0,0,1,13,7,233,7,233,31,288,31,288,31,288,31,288,31,288,0,0,1,13,7,234,7,234,31,288,31,288,31,288,31,288,31,288],"378":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"379":[0,279,0,279,10,285,10,285,58,291,58,291,58,291,58,291,58,291,0,279,0,279,10,285,10,285,58,291,58,291,58,291,58,291,58,291],"380":[0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"381":[0,293,0,293,0,293,2,287,2,287,2,287,2,287,2,287,2,287,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297],"382":[0,0,1,0,7,41,45,71,12,105,39,106,39,106,39,106,13,167,0,0,1,0,7,42,45,71,12,105,39,106,39,106,39,106,13,167],"383":[0,40,1,207,7,295,45,289,45,289,45,289,45,289,45,289,45,289,0,43,1,211,7,295,45,289,45,289,45,289,45,289,45,289,45,289],"384":[0,6,1,260,1,260,44,276,71,295,71,295,71,295,71,295,71,295,0,10,1,261,1,261,44,276,86,292,86,292,86,292,86,292,86,292],"385":[0,283,0,283,0,283,0,283,0,283,0,283,0,283,0,283,0,283,0,289,0,289,0,289,0,289,0,289,0,289,0,289,0,289,0,289],"386":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"480":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"481":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"482":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"483":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"484":[0,226,1,266,10,271,11,290,11,290,11,290,11,290,11,290,11,290,0,226,1,266,10,271,11,290,11,290,11,290,11,290,11,290,11,290],"485":[0,0,0,0,0,0,3,1,3,1,59,189,15,264,60,299,60,299,0,0,0,0,0,0,3,1,3,1,59,189,15,264,60,299,60,299],"486":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"487":[0,239,1,297,1,297,1,297,1,297,1,297,1,297,1,297,1,297,0,215,1,296,1,296,1,296,1,296,1,296,1,296,1,296,1,296],"488":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"491":[0,5,0,5,0,5,0,5,0,5,0,5,0,5,0,5,70,25,0,5,0,5,0,5,0,5,0,5,0,5,0,5,0,5,70,25],"492":[0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298],"494":[0,262,0,262,0,262,2,293,2,293,2,293,2,293,2,293,2,293,0,286,0,286,0,286,3,300,3,300,3,300,3,300,3,300,3,300],"638":[0,271,0,271,10,285,10,285,10,285,10,285,10,285,10,285,10,285,0,271,0,271,10,285,10,285,10,285,10,285,10,285,10,285,10,285],"639":[0,2,1,37,7,268,7,268,16,285,61,292,61,292,61,292,61,292,0,3,1,39,7,268,7,268,16,285,61,292,61,292,61,292,61,292],"640":[0,235,0,235,10,300,10,300,10,300,10,300,10,300,10,300,10,300,0,235,0,235,10,300,10,300,10,300,10,300,10,300,10,300,10,300],"641":[0,274,0,274,0,274,53,298,53,298,53,298,53,298,53,298,53,298,0,278,1,272,1,272,2,300,2,300,2,300,2,300,2,300,2,300],"642":[0,283,0,283,0,283,0,283,0,283,0,283,0,283,0,283,0,283,0,283,1,300,1,300,1,300,1,300,1,300,1,300,1,300,1,300],"643":[0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299],"644":[0,157,1,278,1,278,1,278,1,278,1,278,1,278,1,278,1,278,0,157,1,278,1,278,1,278,1,278,1,278,1,278,1,278,1,278],"645":[0,0,1,166,7,234,7,234,46,252,30,229,30,229,30,229,30,229,0,0,1,166,7,234,7,234,46,252,30,229,30,229,30,229,30,229],"646":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"647":[0,0,0,0,10,49,17,32,62,117,23,180,24,187,24,187,64,202,0,0,0,0,10,50,17,33,62,120,23,180,24,187,24,187,64,202],"648":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"649":[0,39,0,39,10,69,47,75,62,107,19,172,63,296,63,296,63,296,0,36,0,36,10,69,47,75,62,107,19,173,63,296,63,296,63,296],"716":[0,11,0,11,10,201,10,201,65,276,65,276,65,276,65,276,65,276,0,11,0,11,10,201,10,201,65,276,65,276,65,276,65,276,65,276],"717":[0,12,1,33,1,33,29,104,66,139,66,139,66,139,66,139,67,225,0,12,1,33,1,33,29,104,66,139,66,139,66,139,66,139,67,225],"718":[0,0,1,0,7,7,7,7,7,7,26,19,26,19,26,19,26,19,0,0,1,0,7,5,11,9,11,9,26,19,26,19,26,19,26,19],"719":[0,0,0,0,7,0,7,0,31,0,31,0,31,0,33,0,33,0,0,0,0,0,7,0,7,0,31,0,31,0,31,0,33,0,33,0],"720":[0,1,0,1,0,1,34,2,35,17,35,17,35,17,35,17,68,113,0,2,0,2,0,2,2,2,38,19,38,19,38,19,38,19,68,123],"721":[0,0,1,0,7,0,11,0,9,0,39,0,39,0,40,3,69,3,0,0,1,0,7,0,11,0,28,0,39,0,39,0,40,3,69,3],"38601":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"38602":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"38603":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"48701":[0,246,1,299,1,299,1,299,1,299,1,299,1,299,1,299,1,299,0,234,1,298,1,298,1,298,1,298,1,298,1,298,1,298,1,298],"49201":[0,258,0,258,10,299,10,299,10,299,10,299,10,299,10,299,10,299,0,258,0,258,10,299,10,299,10,299,10,299,10,299,10,299,10,299],"64101":[0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298],"64201":[0,289,0,289,0,289,0,289,0,289,0,289,0,289,0,289,0,289,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296],"64501":[0,0,1,196,7,232,8,239,8,239,8,239,27,257,27,257,27,257,0,0,1,198,7,232,8,239,8,239,26,250,27,257,27,257,27,257],"64601":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"64602":[0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278],"64801":[0,159,0,159,10,289,10,289,10,289,10,289,10,289,10,289,10,289,0,159,0,159,10,289,10,289,10,289,10,289,10,289,10,289,10,289],"71501":[0,7,0,7,10,16,10,16,48,68,48,68,75,170,75,170,75,170,0,8,0,8,10,16,10,16,48,74,48,74,49,190,49,190,49,190],"71502":[0,280,0,280,0,280,0,280,76,300,76,300,76,300,76,300,76,300,0,286,0,286,0,286,2,276,76,300,76,300,76,300,76,300,76,300],"72001":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"73801":[0,74,1,156,1,156,57,135,77,235,78,282,78,282,78,282,79,267,0,112,1,194,1,194,1,194,77,265,78,289,78,289,78,289,79,276],"73811":[0,99,1,150,1,150,57,145,77,245,80,269,80,269,80,269,79,277,0,127,1,189,1,189,1,189,87,269,80,286,80,286,80,286,80,286],"73821":[0,0,1,0,7,0,7,0,12,1,12,1,12,1,12,1,12,1,0,0,1,0,7,0,7,0,12,1,12,1,12,1,12,1,12,1],"73831":[0,0,1,0,7,0,7,0,7,0,84,0,84,0,85,22,85,22,0,0,1,0,7,0,7,0,7,0,84,0,84,0,85,22,85,22],"73841":[0,0,1,170,1,170,44,216,66,281,81,272,81,272,81,272,81,272,0,0,1,172,1,172,44,219,66,279,81,273,81,273,81,273,81,273],"77191":[0,0,0,0,7,0,7,0,82,2,82,2,82,2,83,12,83,12,0,0,0,0,7,0,7,0,82,2,82,2,82,2,83,12,83,12]},"cxTrials":8462916,"cxScores":{"1":-0.95,"2":5.9,"3":18.97,"4":-12.93,"5":-11.35,"6":1.64,"7":-12.22,"8":-9.52,"9":-1.85,"10":-12.91,"11":-14.18,"12":5.93,"13":-12.82,"14":-13.36,"15":-7.84,"16":-11.68,"17":-11.03,"18":-6.61,"19":-12.11,"20":-11.43,"21":-10.88,"22":-7.83,"23":-4.85,"24":5.57,"25":-11.22,"26":-4.89,"27":-10.06,"28":-6.88,"29":-7.76,"30":-3.66,"31":11.51,"32":-7.02,"33":-3.98,"34":8.79,"35":-5.42,"36":6.97,"37":-6.1,"38":8.74,"39":-5.92,"40":2.6,"41":-8.27,"42":0.95,"43":-2.94,"44":1.61,"45":11.88,"46":-5.32,"47":1.36,"48":-3.22,"49":5.16,"50":-12.43,"51":-9.98,"52":-13.87,"53":-12.35,"54":-11.42,"55":-7.42,"56":-10.2,"57":-5.62,"58":-9.89,"59":4.43,"60":-6.46,"61":-2.76,"62":13.5,"63":-11.18,"64":-8.55,"65":-5.36,"66":-8.88,"67":-4.54,"68":3.41,"69":-10.05,"70":-9.12,"71":-4.2,"72":-6.18,"73":8.49,"74":-8,"75":-3.7,"76":6.36,"77":-9.24,"78":-5.44,"79":-11.53,"80":6.62,"81":-6.56,"82":1.69,"83":-7.74,"84":-9.63,"85":-5.02,"86":-11.74,"87":-1.75,"88":0.12,"89":20.01,"90":-9.62,"91":0.1,"92":-5.19,"93":-0.21,"94":7.35,"95":-11.03,"96":-1.75,"97":13.65,"98":-10.1,"99":-6.43,"100":-16.2,"101":-13.15,"102":-0.17,"103":21.03,"104":-11.9,"105":-7.45,"106":-3.75,"107":-2.93,"108":-6.77,"109":-4.25,"110":7.54,"111":-4.14,"112":9,"113":-1.47,"114":3.37,"115":-4.59,"116":-10.42,"117":-8.48,"118":-9.01,"119":-3.16,"120":-9.03,"121":2.95,"122":-5.83,"123":-6.18,"124":11.35,"125":-8.35,"126":-0.4,"127":-5.02,"128":-7.69,"129":-13.33,"130":8.2,"131":15.1,"132":-4.74,"133":-11.61,"134":1.9,"135":-6.23,"136":3.37,"137":-10.96,"138":-8.11,"139":-1.12,"140":-8.03,"141":0.42,"142":5.8,"143":10.74,"144":10.12,"145":5.86,"146":8.33,"147":-11.15,"148":-8.93,"149":8.45,"150":16.32,"151":-1.01,"152":-5.87,"153":-1.76,"154":8.21,"155":-12.33,"156":-10.47,"157":-0.8,"158":-10.9,"159":-8.89,"160":0.76,"161":-12.42,"162":-12.45,"163":-5.53,"164":6.57,"165":-10.08,"166":-9.07,"167":-11.01,"168":-7.66,"169":5.2,"170":-7.07,"171":4.75,"172":-12.32,"173":-8.09,"174":-8.7,"175":-9.52,"176":-4.04,"177":-9.86,"178":-3.85,"179":-9.87,"180":-6.03,"181":7.73,"182":11.56,"183":-13.28,"184":-3.82,"185":4.68,"186":10.64,"187":-7.13,"188":-2.91,"189":0.63,"190":-13.2,"191":-11.93,"192":-6.29,"193":-3.62,"194":-7.55,"195":9.41,"196":-5.75,"197":7.14,"198":-7.31,"199":7.55,"200":-5.82,"201":-14.52,"202":-14.12,"203":-9.25,"204":-12.06,"205":-1.43,"206":-9.45,"207":-9.15,"208":4.33,"209":-8.93,"210":-0.45,"211":5.81,"212":7.86,"213":-16.34,"214":4.59,"215":-2.35,"216":-10.91,"217":-1.4,"218":-11.11,"219":-1.71,"220":-10.96,"221":-2.58,"222":-4.54,"223":-11.13,"224":-2.01,"225":-9.44,"226":5.95,"227":-2.22,"228":-9.15,"229":-1.14,"230":3.33,"231":-11.68,"232":-0.3,"233":-6.11,"234":-1.09,"235":-16.57,"236":-12.9,"237":-4.75,"238":-3.51,"239":-14.16,"240":-8.48,"241":-9.15,"242":3.37,"243":-1.29,"244":21.03,"245":7.8,"246":-8.62,"247":-4.31,"248":20.6,"249":19.02,"250":37.92,"251":6.21,"252":-12.24,"253":-11.16,"254":-5.79,"255":-11.69,"256":-6.35,"257":1.76,"258":-9.13,"259":-2.39,"260":11.56,"261":-11.11,"262":-6.54,"263":-13.89,"264":-13.39,"265":-13.18,"266":-13.61,"267":-9.84,"268":-13.61,"269":-3.17,"270":-11.82,"271":-10.14,"272":-3.42,"273":-12.7,"274":-8.54,"275":-0.66,"276":-12.17,"277":-10.53,"278":-8.71,"279":0.82,"280":-7.39,"281":-4.6,"282":17.94,"283":-11.59,"284":-2.62,"285":-3.53,"286":8.34,"287":-12.58,"288":-12.13,"289":10.51,"290":-11.92,"291":-10.71,"292":-9.27,"293":-10.28,"294":-9.46,"295":-2.4,"296":-10.07,"297":2.54,"298":-13.72,"299":-10.7,"300":-8.45,"301":-3.43,"302":-0.47,"303":-4.85,"304":-8.29,"305":-2.09,"306":5.51,"307":-12.74,"308":-10.64,"309":-13.45,"310":-9.74,"311":-11.5,"312":-11.89,"313":-6.17,"314":-13.4,"315":0.46,"316":-4.32,"317":12.64,"318":-9.66,"319":-4.48,"320":-8.14,"321":-0.58,"322":-10.1,"323":1.36,"324":-4.69,"325":-8.09,"326":-0.54,"327":-5.15,"328":-8.27,"329":-7.3,"330":2.82,"331":-9.02,"332":0.82,"333":-6.47,"334":11.43,"335":-7.24,"336":-4.1,"337":10.55,"338":12.48,"339":-11.64,"340":-2.17,"341":-10.27,"342":-1.39,"343":-13.23,"344":-4.08,"345":-6.13,"346":4.84,"347":-9.75,"348":3.63,"349":-14.07,"350":-1.92,"351":-10.54,"352":-8.66,"353":-7.75,"354":2.89,"355":-4.15,"356":10.31,"357":-3.68,"358":-7.87,"359":-2.73,"360":-16.33,"361":-10.54,"362":-3.33,"363":-8.97,"364":-4.14,"365":7.07,"366":-12.16,"367":-4.92,"368":-4.32,"369":9.17,"370":-10.1,"371":-10.49,"372":-7,"373":6.64,"374":-12.59,"375":-4.75,"376":13.98,"377":7.61,"378":14.84,"379":5.28,"380":9.3,"381":10.69,"382":28.36,"383":13.8,"384":17.07,"385":16.78,"386":-3.63,"387":-12.71,"388":-9.66,"389":2.78,"390":-12.59,"391":-8.6,"392":-1.42,"393":-11.74,"394":-9.54,"395":6.99,"396":-11.25,"397":-11.53,"398":-4.58,"399":-12.75,"400":-9.53,"401":-13.62,"402":-4.13,"403":-12.06,"404":-11.11,"405":-2.79,"406":-10.4,"407":7.53,"408":-1.61,"409":14.07,"410":-9.72,"411":0.03,"412":-14.26,"413":-6.61,"414":-3.32,"415":-13.7,"416":9.93,"417":-10.84,"418":-11.83,"419":-6.87,"420":-11.58,"421":-10.33,"422":-12.17,"423":1.25,"424":-9.54,"425":-12.63,"426":-6.49,"427":-12.66,"428":-10.25,"429":-2.05,"430":2.83,"431":-7,"432":-4.27,"433":-11.78,"434":0.11,"435":19.13,"436":2.79,"437":20.52,"438":-8.02,"439":-11.12,"440":-9.88,"441":-4.12,"442":16.97,"443":-9.91,"444":-6.98,"445":9.36,"446":-7.08,"447":-10.69,"448":0.62,"449":-10.53,"450":2.49,"451":-6,"452":11.98,"453":-4.57,"454":6.68,"455":-6.84,"456":-13.36,"457":-11.14,"458":-6.28,"459":-7.34,"460":2,"461":6.65,"462":12.8,"463":3.35,"464":15.39,"465":11.19,"466":-3.67,"467":4.3,"468":6.14,"469":3.8,"470":-5.13,"471":8.37,"472":-3.04,"473":3.19,"474":-7.18,"475":12.59,"476":7.49,"477":17.77,"478":7.02,"479":-5.32,"480":-5.49,"481":-3.13,"482":-6.93,"483":32.82,"484":25.24,"485":20.8,"486":23.42,"487":27.7,"488":-0.69,"489":-3.58,"490":6.91,"491":12.02,"492":6.06,"493":6.06,"494":18.35,"495":-13.08,"496":-12.85,"497":-9.55,"498":-8.79,"499":-1.53,"500":8.73,"501":-11.01,"502":-9.71,"503":-3.28,"504":-8.88,"505":-5.83,"506":-12.93,"507":-11.83,"508":-7.61,"509":-11.53,"510":-7.94,"511":-12.02,"512":-8.67,"513":-13.11,"514":-7.7,"515":-13.09,"516":-9.23,"517":-3.96,"518":15.33,"519":-10.81,"520":-9.51,"521":-3.43,"522":-13.1,"523":-8.82,"524":-9.16,"525":-4.7,"526":8.11,"527":-12.91,"528":-11.48,"529":-10.63,"530":7.98,"531":-10.73,"532":-8.33,"533":-3.71,"534":4.73,"535":-9.48,"536":-7.13,"537":3.91,"538":-1.9,"539":-3.7,"540":-11.51,"541":-11.06,"542":-6.42,"543":-8.29,"544":-4.09,"545":2.69,"546":-5.7,"547":5.97,"548":-4.88,"549":6.32,"550":-5.25,"551":-9.05,"552":-7.63,"553":5.85,"554":-7.46,"555":2.41,"556":-6.05,"557":-10.1,"558":-0.12,"559":-2.66,"560":10.13,"561":7.35,"562":-8.26,"563":5.85,"564":-5.84,"565":2.98,"566":-6.37,"567":2.35,"568":-3.32,"569":11.39,"570":-10.91,"571":-6.71,"572":-8.25,"573":-1.98,"574":-5.86,"575":-0.91,"576":8.88,"577":-10.01,"578":-7.11,"579":1.71,"580":-11.48,"581":-4.81,"582":-9.29,"583":-6.79,"584":2.86,"585":-11.76,"586":-6.44,"587":-12.9,"588":-10.17,"589":19.86,"590":-1.9,"591":12.56,"592":-8.1,"593":5.02,"594":-9.49,"595":-11.76,"596":-8.32,"597":-11.43,"598":7.45,"599":-11.65,"600":-4.97,"601":-2.42,"602":-14.34,"603":-7.98,"604":0.1,"605":-12.21,"606":-2.4,"607":-2.28,"608":1.38,"609":17.4,"610":-9.45,"611":-6.68,"612":2.12,"613":-9.69,"614":4.63,"615":5.16,"616":-14,"617":-2.09,"618":0.99,"619":-9.04,"620":-3.74,"621":3.34,"622":-7.43,"623":9.56,"624":-6.73,"625":8.01,"626":1.86,"627":-9.9,"628":0.43,"629":-8.95,"630":0.7,"631":-4.48,"632":-3.62,"633":-9.41,"634":-4.64,"635":10.22,"636":-7.79,"637":8.28,"638":0.31,"639":9.61,"640":0.97,"641":-0.14,"642":0.06,"643":31.48,"644":24.69,"645":8.64,"646":19.27,"647":9.22,"648":18.2,"649":10.55,"650":-11.63,"651":-10.05,"652":1.12,"653":-7.8,"654":-2.58,"655":17.51,"656":-12.62,"657":-11.72,"658":-2.17,"659":-13.23,"660":-11.37,"661":-11.96,"662":-8.66,"663":-4.12,"664":-13.65,"665":-13.52,"666":-5.28,"667":-11.89,"668":-5.13,"669":-11.19,"670":-9.92,"671":1.58,"672":-10.79,"673":-1,"674":-8.14,"675":9.34,"676":-13.11,"677":-14.42,"678":-13.31,"679":-7.34,"680":1.25,"681":-0.4,"682":-5.21,"683":4.43,"684":-12.13,"685":-7.38,"686":-4,"687":14.24,"688":-9.57,"689":3.9,"690":-1.54,"691":11.93,"692":-11.91,"693":0.94,"694":-13.21,"695":-7.63,"696":-4.88,"697":9.8,"698":-6.11,"699":6.46,"700":1.02,"701":-2.49,"702":-8.04,"703":-2.39,"704":-11.29,"705":-6.74,"706":5.52,"707":-1.09,"708":-3.1,"709":13.79,"710":-9.08,"711":0.17,"712":-10.19,"713":-1.22,"714":-10.22,"715":3.11,"716":19.94,"717":26.01,"718":5.2,"719":13.77,"720":11.1,"721":11.23,"17201":-12.32,"20101":-14.52,"20102":-14.52,"20103":-14.52,"20104":-14.52,"20105":-14.52,"20106":-14.52,"20107":-14.52,"20108":-14.52,"20109":-14.52,"20110":-14.52,"20111":-14.52,"20112":-14.52,"20113":-14.52,"20114":-14.52,"20115":-14.52,"20116":-14.52,"20117":-14.52,"20118":-14.52,"20119":-14.52,"20120":-14.52,"20121":-14.52,"20122":-14.52,"20123":-14.52,"20124":-14.52,"20125":-14.52,"20126":-14.52,"20127":-14.52,"35101":-6.56,"35102":-7.48,"35103":-6.24,"38601":-6.06,"38602":-2.83,"38603":-6.64,"41201":-14.26,"41202":-14.26,"41301":-11.22,"41302":-4.88,"42101":-10.44,"42201":-12.17,"42301":1.28,"47901":3.59,"47902":2.47,"47903":4.05,"47904":-1.08,"47905":-1.34,"48701":28.64,"49201":2.71,"49301":12.91,"49302":12.92,"49303":7.3,"49304":13.81,"49305":16.16,"49306":6.09,"49307":8.38,"49308":10.94,"49309":9.99,"49310":11.37,"49311":13.53,"49312":15.85,"49313":17.77,"49314":11.69,"49315":17.89,"49316":18.55,"52101":-3.57,"55001":-5.25,"55501":21.67,"58501":-11.76,"58502":-11.76,"58503":-11.76,"58601":-6.48,"58602":-6.48,"58603":-6.48,"59201":-8.1,"59301":4.79,"64101":-1.22,"64201":1.67,"64501":12.11,"64601":29.04,"64602":35.82,"64801":9.68,"64901":11.87,"64902":10.42,"64903":12.99,"64904":17.08,"66601":-4.67,"66602":-4.67,"66603":-4.67,"66604":-4.67,"66605":-4.67,"66606":-4.67,"66607":-4.67,"66608":-4.67,"66609":-4.67,"66610":-4.67,"66611":-4.67,"66612":-4.67,"66613":-4.67,"66614":-4.67,"66615":-4.67,"66616":-4.67,"66617":-4.67,"66618":-4.67,"66619":-4.67,"66801":-5.06,"66901":-11.19,"66902":-11.19,"66903":-11.19,"66904":-11.19,"67001":-9.92,"67002":-9.92,"67003":-9.92,"67004":-9.92,"67101":1.53,"67102":1.53,"67103":1.53,"67104":1.53,"67601":-13.11,"67602":-13.11,"67603":-13.11,"67604":-13.11,"67605":-13.11,"67606":-13.11,"67607":-13.11,"67608":-13.11,"67609":-13.11,"67801":-13.31,"68101":2.73,"70031":28.18,"70061":12.21,"70062":14.54,"70091":8.28,"70151":-1.7,"70181":1.18,"70651":1.72,"70801":16.16,"70941":16.22,"71001":-9.72,"71002":-9.22,"71003":-9.27,"71101":-1.36,"71102":1.89,"71103":5.58,"71151":7.41,"71271":7.44,"71301":27.11,"71421":15.57,"71501":21.93,"71502":23.94,"71811":22.48,"72001":12.64,"72081":21.66,"72121":18.21,"72141":20.1,"72291":10.45,"72481":31.56,"72541":4.69,"72571":10.25,"72601":22.81,"72821":24.54,"73021":10.77,"73031":5.62,"73061":14.06,"73081":-5.51,"73101":-3.14,"73191":3.29,"73231":15.02,"73341":24.67,"73541":13.98,"73591":0.98,"73621":3.3,"73731":13.91,"73761":21.46,"73801":23.24,"73811":21.84,"73821":37.46,"73831":27.51,"73841":26.33,"74281":2.71,"74451":22.34,"74481":6.91,"74601":17.08,"74751":18,"75311":1.8,"77191":20.1,"90025":-14.06,"90225":-14.06},"revised":{"runs":{"144":[0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296],"145":[0,53,1,279,1,279,44,300,44,300,44,300,44,300,44,300,44,300,0,53,1,279,1,279,44,300,44,300,44,300,44,300,44,300,44,300],"146":[0,168,1,202,1,202,53,300,53,300,53,300,53,300,53,300,53,300,0,172,1,211,1,211,53,300,53,300,53,300,53,300,53,300,53,300],"150":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"151":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"243":[0,5,1,180,7,205,45,238,45,238,72,300,72,300,72,300,72,300,0,4,1,179,7,200,45,236,45,236,72,300,72,300,72,300,72,300],"244":[0,2,0,2,0,2,3,252,3,252,3,252,73,297,73,297,73,297,0,2,0,2,0,2,3,241,3,241,14,274,15,288,15,288,15,288],"245":[0,0,1,2,7,173,11,220,46,268,46,268,74,253,74,253,13,298,0,0,1,5,7,178,11,224,46,269,46,269,46,269,46,269,13,297],"249":[0,273,1,290,1,290,57,298,57,298,57,298,57,298,57,298,57,298,0,281,1,295,1,295,1,295,1,295,1,295,1,295,1,295,1,295],"250":[0,12,0,12,0,12,3,228,54,227,14,253,14,253,55,278,56,288,0,12,0,12,0,12,3,229,54,227,14,256,14,256,55,278,56,288],"251":[0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"377":[0,0,1,13,7,233,7,233,31,288,31,288,31,288,31,288,31,288,0,0,1,13,7,234,7,234,31,288,31,288,31,288,31,288,31,288],"378":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"379":[0,279,0,279,10,285,10,285,58,291,58,291,58,291,58,291,58,291,0,279,0,279,10,285,10,285,58,291,58,291,58,291,58,291,58,291],"380":[0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"381":[0,293,0,293,0,293,2,287,2,287,2,287,2,287,2,287,2,287,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297],"382":[0,0,1,0,7,41,45,71,12,105,39,106,39,106,39,106,13,167,0,0,1,0,7,42,45,71,12,105,39,106,39,106,39,106,13,167],"383":[0,40,1,207,7,295,45,289,45,289,45,289,45,289,45,289,45,289,0,43,1,211,7,295,45,289,45,289,45,289,45,289,45,289,45,289],"384":[0,6,1,260,1,260,44,276,71,295,71,295,71,295,71,295,71,295,0,10,1,261,1,261,44,276,86,292,86,292,86,292,86,292,86,292],"385":[0,283,0,283,0,283,0,283,0,283,0,283,0,283,0,283,0,283,0,289,0,289,0,289,0,289,0,289,0,289,0,289,0,289,0,289],"386":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"480":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"481":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"482":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"483":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"484":[0,226,1,266,10,271,11,290,11,290,11,290,11,290,11,290,11,290,0,226,1,266,10,271,11,290,11,290,11,290,11,290,11,290,11,290],"485":[0,0,0,0,0,0,3,1,3,1,59,189,15,264,60,299,60,299,0,0,0,0,0,0,3,1,3,1,59,189,15,264,60,299,60,299],"486":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"487":[0,239,1,297,1,297,1,297,1,297,1,297,1,297,1,297,1,297,0,215,1,296,1,296,1,296,1,296,1,296,1,296,1,296,1,296],"488":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"491":[0,5,0,5,0,5,0,5,0,5,0,5,0,5,0,5,70,25,0,5,0,5,0,5,0,5,0,5,0,5,0,5,0,5,70,25],"492":[0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298],"494":[0,262,0,262,0,262,2,293,2,293,2,293,2,293,2,293,2,293,0,286,0,286,0,286,3,300,3,300,3,300,3,300,3,300,3,300],"638":[0,271,0,271,10,285,10,285,10,285,10,285,10,285,10,285,10,285,0,271,0,271,10,285,10,285,10,285,10,285,10,285,10,285,10,285],"639":[0,2,1,37,7,268,7,268,16,285,61,292,61,292,61,292,61,292,0,3,1,39,7,268,7,268,16,285,61,292,61,292,61,292,61,292],"640":[0,235,0,235,10,300,10,300,10,300,10,300,10,300,10,300,10,300,0,235,0,235,10,300,10,300,10,300,10,300,10,300,10,300,10,300],"641":[0,274,0,274,0,274,53,298,53,298,53,298,53,298,53,298,53,298,0,278,1,272,1,272,2,300,2,300,2,300,2,300,2,300,2,300],"642":[0,283,0,283,0,283,0,283,0,283,0,283,0,283,0,283,0,283,0,283,1,300,1,300,1,300,1,300,1,300,1,300,1,300,1,300],"643":[0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299],"644":[0,157,1,278,1,278,1,278,1,278,1,278,1,278,1,278,1,278,0,157,1,278,1,278,1,278,1,278,1,278,1,278,1,278,1,278],"645":[0,0,1,166,7,234,7,234,46,252,30,229,30,229,30,229,30,229,0,0,1,166,7,234,7,234,46,252,30,229,30,229,30,229,30,229],"646":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"647":[0,0,0,0,10,49,17,32,62,117,23,180,24,187,24,187,64,202,0,0,0,0,10,50,17,33,62,120,23,180,24,187,24,187,64,202],"648":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"649":[0,39,0,39,10,69,47,75,62,107,19,172,63,296,63,296,63,296,0,36,0,36,10,69,47,75,62,107,19,173,63,296,63,296,63,296],"716":[0,11,0,11,10,201,10,201,65,276,65,276,65,276,65,276,65,276,0,11,0,11,10,201,10,201,65,276,65,276,65,276,65,276,65,276],"717":[0,12,1,33,1,33,29,104,66,139,66,139,66,139,66,139,67,225,0,12,1,33,1,33,29,104,66,139,66,139,66,139,66,139,67,225],"718":[0,0,1,0,7,7,7,7,7,7,26,19,26,19,26,19,26,19,0,0,1,0,7,5,11,9,11,9,26,19,26,19,26,19,26,19],"719":[0,0,0,0,7,0,7,0,31,0,31,0,31,0,33,0,33,0,0,0,0,0,7,0,7,0,31,0,31,0,31,0,33,0,33,0],"720":[0,1,0,1,0,1,34,2,35,17,35,17,35,17,35,17,68,113,0,2,0,2,0,2,2,2,38,19,38,19,38,19,38,19,68,123],"721":[0,0,1,0,7,0,11,0,9,0,39,0,39,0,40,3,69,3,0,0,1,0,7,0,11,0,28,0,39,0,39,0,40,3,69,3],"38601":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"38602":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"38603":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"48701":[0,246,1,299,1,299,1,299,1,299,1,299,1,299,1,299,1,299,0,234,1,298,1,298,1,298,1,298,1,298,1,298,1,298,1,298],"49201":[0,258,0,258,10,299,10,299,10,299,10,299,10,299,10,299,10,299,0,258,0,258,10,299,10,299,10,299,10,299,10,299,10,299,10,299],"64101":[0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298],"64201":[0,289,0,289,0,289,0,289,0,289,0,289,0,289,0,289,0,289,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296,0,296],"64501":[0,0,1,196,7,232,8,239,8,239,8,239,27,257,27,257,27,257,0,0,1,198,7,232,8,239,8,239,26,250,27,257,27,257,27,257],"64601":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"64602":[0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278,0,278],"64801":[0,159,0,159,10,289,10,289,10,289,10,289,10,289,10,289,10,289,0,159,0,159,10,289,10,289,10,289,10,289,10,289,10,289,10,289],"64901":[0,3,0,3,10,7,47,13,62,21,62,21,95,109,95,109,95,109,0,3,0,3,10,7,47,13,62,21,62,21,95,109,95,109,95,109],"64902":[0,36,0,36,10,70,17,81,18,118,96,202,97,287,97,287,97,287,0,35,0,35,10,70,17,81,18,118,96,202,97,287,97,287,97,287],"64903":[0,34,0,34,0,34,0,34,98,88,19,135,99,292,99,292,99,292,0,32,0,32,0,32,0,32,98,88,19,135,104,285,104,285,104,285],"64904":[0,34,0,34,10,48,10,48,100,94,100,94,97,283,97,283,97,283,0,36,0,36,10,48,10,48,100,94,100,94,97,283,97,283,97,283],"71501":[0,7,0,7,10,16,10,16,48,68,48,68,75,170,75,170,75,170,0,8,0,8,10,16,10,16,48,74,48,74,49,190,49,190,49,190],"71502":[0,280,0,280,0,280,0,280,76,300,76,300,76,300,76,300,76,300,0,286,0,286,0,286,2,276,76,300,76,300,76,300,76,300,76,300],"72001":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"73801":[0,74,1,156,1,156,57,135,77,235,78,282,78,282,78,282,79,267,0,112,1,194,1,194,1,194,77,265,78,289,78,289,78,289,79,276],"73811":[0,99,1,150,1,150,57,145,77,245,80,269,80,269,80,269,79,277,0,127,1,189,1,189,1,189,87,269,80,286,80,286,80,286,80,286],"73821":[0,0,1,0,7,0,7,0,12,1,12,1,12,1,12,1,12,1,0,0,1,0,7,0,7,0,12,1,12,1,12,1,12,1,12,1],"73831":[0,0,1,0,7,0,7,0,7,0,84,0,84,0,85,22,85,22,0,0,1,0,7,0,7,0,7,0,84,0,84,0,85,22,85,22],"73841":[0,0,1,170,1,170,44,216,66,281,81,272,81,272,81,272,81,272,0,0,1,172,1,172,44,219,66,279,81,273,81,273,81,273,81,273],"77191":[0,0,0,0,7,0,7,0,82,2,82,2,82,2,83,12,83,12,0,0,0,0,7,0,7,0,82,2,82,2,82,2,83,12,83,12]},"scores":{"1":-0.26,"2":6.3,"3":19.03,"4":-12.36,"5":-10.24,"6":2.2,"7":-12.02,"8":-9.48,"9":-2.29,"10":-12.37,"11":-13.67,"12":6.16,"13":-12.27,"14":-12.87,"15":-7.9,"16":-11.3,"17":-10.84,"18":-6.55,"19":-11.99,"20":-11.41,"21":-10.59,"22":-7.65,"23":-5.04,"24":4.85,"25":-10.46,"26":-3.9,"27":-9.34,"28":-6.13,"29":-7.86,"30":-4.08,"31":10.85,"32":-7.13,"33":-4.4,"34":8.31,"35":-5.23,"36":6.65,"37":-5.63,"38":10.15,"39":-5.33,"40":2.76,"41":-8.23,"42":0.62,"43":-2.28,"44":2.27,"45":12.12,"46":-4.55,"47":1.93,"48":-2.65,"49":5.81,"50":-11.76,"51":-9.68,"52":-13.61,"53":-12.19,"54":-11.29,"55":-7.44,"56":-10.11,"57":-5.8,"58":-9.28,"59":6.17,"60":-6.05,"61":-2.44,"62":13.39,"63":-10.56,"64":-8.32,"65":-4.94,"66":-8.79,"67":-4.74,"68":2.9,"69":-9.44,"70":-8.55,"71":-4.1,"72":-6.26,"73":7.89,"74":-7.35,"75":-2.72,"76":6.87,"77":-8.48,"78":-3.92,"79":-11.33,"80":5.72,"81":-5.8,"82":2.38,"83":-7.79,"84":-9.39,"85":-5.05,"86":-11.59,"87":-2.23,"88":-0.42,"89":18.1,"90":-9.34,"91":-0.22,"92":-5.09,"93":-0.34,"94":6.82,"95":-10.07,"96":-0.97,"97":13.51,"98":-9.76,"99":-6.45,"100":-15.47,"101":-12.34,"102":0.27,"103":20.89,"104":-11.1,"105":-7.42,"106":-3.54,"107":-2.78,"108":-6.79,"109":-4.63,"110":6.48,"111":-3.4,"112":9.33,"113":-0.72,"114":4.01,"115":-4.99,"116":-10.14,"117":-8.48,"118":-8.72,"119":-3.34,"120":-8.9,"121":2.49,"122":-5.88,"123":-6.41,"124":11.44,"125":-7.38,"126":1.03,"127":-5.06,"128":-7.85,"129":-13,"130":7.23,"131":14.37,"132":-4.83,"133":-11.64,"134":1.34,"135":-5.25,"136":5.52,"137":-10.53,"138":-8.04,"139":-1.48,"140":-7.82,"141":-0.08,"142":5.2,"143":9.83,"144":9.07,"145":6.06,"146":9.03,"147":-10.64,"148":-8.72,"149":8.09,"150":15.4,"151":-1.47,"152":-5.51,"153":-1.96,"154":7.58,"155":-11.63,"156":-9.16,"157":1.49,"158":-10.81,"159":-8.88,"160":0.31,"161":-12.16,"162":-12.35,"163":-5.09,"164":6.77,"165":-9.87,"166":-8.97,"167":-10.86,"168":-7.89,"169":4.65,"170":-6.45,"171":5.19,"172":-11.33,"173":-7.47,"174":-8.05,"175":-9.15,"176":-4.18,"177":-9.68,"178":-4.04,"179":-9.23,"180":-5.36,"181":8.36,"182":11.88,"183":-13.06,"184":-4.15,"185":4.35,"186":10.66,"187":-6.29,"188":-2.08,"189":1.6,"190":-13.07,"191":-11.06,"192":-5.85,"193":-3.35,"194":-6.83,"195":9.04,"196":-5.64,"197":6.76,"198":-7.32,"199":6.71,"200":-5.79,"201":-13.77,"202":-13.57,"203":-9.05,"204":-11.65,"205":-1.27,"206":-9.26,"207":-8.55,"208":4.19,"209":-8.43,"210":-0.32,"211":4.99,"212":7.13,"213":-16.1,"214":3.99,"215":-2.46,"216":-10.93,"217":-1.85,"218":-10.48,"219":-0.89,"220":-10.29,"221":-1.67,"222":-4.87,"223":-10.81,"224":-2.35,"225":-9.42,"226":5.24,"227":-2.57,"228":-8.58,"229":0.25,"230":2.82,"231":-10.71,"232":0.04,"233":-5.69,"234":-1.02,"235":-16.11,"236":-12.66,"237":-5,"238":-3.14,"239":-13.4,"240":-7.71,"241":-9.41,"242":4.17,"243":-0.76,"244":22.79,"245":6.83,"246":-7.78,"247":-3.67,"248":19.33,"249":17.81,"250":38.98,"251":6.11,"252":-11.51,"253":-10.54,"254":-5.65,"255":-11.05,"256":-5.51,"257":3.27,"258":-8.88,"259":-1.82,"260":11.62,"261":-10.39,"262":-6.42,"263":-13.58,"264":-13.3,"265":-12.78,"266":-13.14,"267":-9.43,"268":-13.14,"269":-3.61,"270":-11.04,"271":-9.69,"272":-3.5,"273":-11.81,"274":-7.81,"275":-0.32,"276":-11.88,"277":-10.36,"278":-8.31,"279":0.51,"280":-6.8,"281":-4.25,"282":17.6,"283":-11.39,"284":-2.52,"285":-2.68,"286":8.91,"287":-12.37,"288":-12.09,"289":9.38,"290":-11.2,"291":-10.55,"292":-8.99,"293":-10.04,"294":-9.25,"295":-2.55,"296":-9.83,"297":2.01,"298":-13.1,"299":-10.29,"300":-7.9,"301":-2.9,"302":-0.75,"303":-5.02,"304":-8.34,"305":-2.59,"306":4.66,"307":-12.62,"308":-10.61,"309":-12.69,"310":-9.14,"311":-10.96,"312":-11.38,"313":-6.18,"314":-13.23,"315":0.33,"316":-4.84,"317":11.36,"318":-9.38,"319":-4.65,"320":-8.19,"321":-0.92,"322":-8.49,"323":4.22,"324":-3.17,"325":-7.33,"326":-0.52,"327":-4.45,"328":-7.53,"329":-6.67,"330":3.26,"331":-8.21,"332":1.04,"333":-5.91,"334":11.54,"335":-7.31,"336":-4.12,"337":10.56,"338":13.06,"339":-10.92,"340":-1.95,"341":-9.97,"342":-1.69,"343":-12.11,"344":-4.04,"345":-5.86,"346":4.57,"347":-9.34,"348":3.28,"349":-13.76,"350":-2.34,"351":-10.09,"352":-8.93,"353":-7.63,"354":2.75,"355":-4.2,"356":9.93,"357":-3.49,"358":-7.84,"359":-2.77,"360":-15.58,"361":-10.23,"362":-3.67,"363":-9.04,"364":-4.43,"365":6.15,"366":-12.02,"367":-5.12,"368":-4.51,"369":8.26,"370":-9.85,"371":-9.9,"372":-6.6,"373":6.84,"374":-12.41,"375":-5.1,"376":12.87,"377":6.83,"378":14.01,"379":4.8,"380":8.64,"381":9.98,"382":26.8,"383":15.01,"384":16.26,"385":15.37,"386":-3.57,"387":-11.54,"388":-8.98,"389":3.54,"390":-11.99,"391":-7.88,"392":0.17,"393":-11.58,"394":-9.5,"395":6.07,"396":-10.9,"397":-11.38,"398":-4.71,"399":-12.51,"400":-9.56,"401":-13.23,"402":-3.46,"403":-11.53,"404":-10.72,"405":-2.38,"406":-9.9,"407":6.96,"408":-1.29,"409":13.34,"410":-9.8,"411":-0.43,"412":-14,"413":-6.61,"414":-3.66,"415":-13.42,"416":9.16,"417":-9.98,"418":-11.59,"419":-6.88,"420":-10.61,"421":-10.02,"422":-11.97,"423":1.38,"424":-9.56,"425":-12.46,"426":-6.72,"427":-12.56,"428":-10.41,"429":-2.46,"430":2.29,"431":-6.52,"432":-3.89,"433":-11.07,"434":-0.45,"435":17.79,"436":3.26,"437":20.19,"438":-7.65,"439":-10.84,"440":-9.18,"441":-3.83,"442":16.87,"443":-9.14,"444":-6.47,"445":9.18,"446":-7.15,"447":-10.59,"448":0.22,"449":-9.63,"450":2.78,"451":-6.05,"452":10.68,"453":-4.77,"454":5.87,"455":-6.68,"456":-13.12,"457":-10.96,"458":-6.09,"459":-6.86,"460":1.78,"461":6.13,"462":13.51,"463":2.94,"464":15.55,"465":11.44,"466":-3.18,"467":6.3,"468":5.38,"469":3.71,"470":-4.91,"471":7.49,"472":-2.65,"473":3.77,"474":-6.71,"475":12.88,"476":7.3,"477":17.27,"478":6.75,"479":-4.46,"480":-5.73,"481":-3.37,"482":-6.82,"483":31.18,"484":23.83,"485":22.48,"486":24.05,"487":26.47,"488":-1.06,"489":-3.76,"490":6.39,"491":12.2,"492":5.77,"493":5.36,"494":20.11,"495":-11.94,"496":-12.42,"497":-9.27,"498":-8.25,"499":-0.62,"500":10.24,"501":-10.9,"502":-9.73,"503":-3.55,"504":-8.35,"505":-5.69,"506":-12.77,"507":-11.85,"508":-7.83,"509":-10.77,"510":-7.63,"511":-11.08,"512":-8.3,"513":-12.47,"514":-6.36,"515":-12.84,"516":-9.18,"517":-3.25,"518":15.42,"519":-10.46,"520":-9.42,"521":-3.59,"522":-12.64,"523":-8.36,"524":-8.43,"525":-4.33,"526":7.46,"527":-12.68,"528":-11.27,"529":-9.72,"530":7.88,"531":-10.74,"532":-8.32,"533":-4.03,"534":4.21,"535":-9.17,"536":-6.39,"537":4.26,"538":-2.07,"539":-3.74,"540":-10.76,"541":-10.64,"542":-6.22,"543":-8.21,"544":-4.47,"545":2.21,"546":-5.12,"547":5.77,"548":-3.99,"549":6.91,"550":-5.4,"551":-8.58,"552":-6.71,"553":6.39,"554":-6.73,"555":4.23,"556":-5.69,"557":-9.48,"558":-0.27,"559":-3.07,"560":9.15,"561":7.12,"562":-8.31,"563":5.37,"564":-6.06,"565":2.43,"566":-6.47,"567":1.97,"568":-3.78,"569":10.11,"570":-10.33,"571":-6.72,"572":-7.85,"573":-1.67,"574":-5.11,"575":-0.32,"576":9.08,"577":-9.23,"578":-6.97,"579":1.32,"580":-11.12,"581":-4.96,"582":-9.09,"583":-6.75,"584":2.32,"585":-10.76,"586":-6.26,"587":-12.68,"588":-9.96,"589":18.55,"590":-1.27,"591":12.92,"592":-8.13,"593":4.27,"594":-9.52,"595":-10.99,"596":-7.72,"597":-11.13,"598":6.73,"599":-11.25,"600":-4.92,"601":-2.32,"602":-13.59,"603":-7.36,"604":0.92,"605":-11.69,"606":-2.56,"607":-1.72,"608":2.2,"609":18.86,"610":-8.87,"611":-6.55,"612":1.41,"613":-9.35,"614":4.21,"615":4.75,"616":-13.82,"617":-2.47,"618":1.32,"619":-8.99,"620":-3.94,"621":2.64,"622":-6.7,"623":9.34,"624":-6.64,"625":7.19,"626":1.19,"627":-9.83,"628":0.01,"629":-8.95,"630":0.05,"631":-2.97,"632":-3.73,"633":-8.44,"634":-4.41,"635":9.49,"636":-7.05,"637":10.51,"638":0.11,"639":9,"640":0.69,"641":-0.43,"642":0,"643":33.4,"644":24.2,"645":8.33,"646":18.18,"647":8.26,"648":18.01,"649":10,"650":-10.53,"651":-9.2,"652":0.79,"653":-7.14,"654":-1.46,"655":18.74,"656":-12.32,"657":-11.55,"658":-2.32,"659":-12.93,"660":-10.89,"661":-11.63,"662":-8.17,"663":-3.64,"664":-13.16,"665":-13.18,"666":-5.09,"667":-11.01,"668":-3.28,"669":-10.88,"670":-9.75,"671":1.14,"672":-9.87,"673":-0.81,"674":-8.2,"675":8.45,"676":-13.18,"677":-13.94,"678":-13.06,"679":-7.24,"680":0.69,"681":-0.85,"682":-5.05,"683":3.93,"684":-11.81,"685":-7.31,"686":-3.29,"687":14.35,"688":-9.53,"689":3.29,"690":-1.94,"691":10.69,"692":-11.76,"693":0.51,"694":-12.49,"695":-6.99,"696":-4.03,"697":9.69,"698":-5.44,"699":6.61,"700":0.59,"701":-2.57,"702":-7.72,"703":-2.35,"704":-11.14,"705":-6.96,"706":4.66,"707":-1.5,"708":-2.9,"709":13.59,"710":-8.58,"711":0.22,"712":-9.5,"713":-1.25,"714":-9.7,"715":3.24,"716":18.68,"717":24.3,"718":5.85,"719":13.01,"720":10.11,"721":11.85,"17201":-11.33,"20101":-13.77,"20102":-13.77,"20103":-13.77,"20104":-13.77,"20105":-13.77,"20106":-13.77,"20107":-13.77,"20108":-13.77,"20109":-13.77,"20110":-13.77,"20111":-13.77,"20112":-13.77,"20113":-13.77,"20114":-13.77,"20115":-13.77,"20116":-13.77,"20117":-13.77,"20118":-13.77,"20119":-13.77,"20120":-13.77,"20121":-13.77,"20122":-13.77,"20123":-13.77,"20124":-13.77,"20125":-13.77,"20126":-13.77,"20127":-13.77,"35101":-5.91,"35102":-7.2,"35103":-5.88,"38601":-5.72,"38602":-3.22,"38603":-6.55,"41201":-14,"41202":-14,"41301":-11.03,"41302":-4.95,"42101":-10.11,"42201":-11.97,"42301":1.41,"47901":6.01,"47902":2.76,"47903":4.24,"47904":-0.82,"47905":-0.67,"48701":27.53,"49201":2.62,"49301":14.8,"49302":11.97,"49303":6.88,"49304":13.17,"49305":14.98,"49306":5.69,"49307":7.52,"49308":10.49,"49309":9.17,"49310":10.6,"49311":12.5,"49312":14.82,"49313":16.9,"49314":10.69,"49315":17.01,"49316":17.42,"49317":15.17,"52101":-3.72,"55001":-5.4,"55501":23.2,"58501":-10.76,"58502":-10.76,"58503":-10.76,"58601":-6.29,"58602":-6.29,"58603":-6.29,"59201":-8.13,"59301":4.05,"64101":-1.42,"64201":1.4,"64501":11.89,"64601":27.54,"64602":35.52,"64801":10.23,"64901":11.24,"64902":9.87,"64903":13.2,"64904":16.16,"66601":-4.51,"66602":-4.51,"66603":-4.51,"66604":-4.51,"66605":-4.51,"66606":-4.51,"66607":-4.51,"66608":-4.51,"66609":-4.51,"66610":-4.51,"66611":-4.51,"66612":-4.51,"66613":-4.51,"66614":-4.51,"66615":-4.51,"66616":-4.51,"66617":-4.51,"66618":-4.51,"66619":-4.51,"66801":-3.36,"66901":-10.88,"66902":-10.88,"66903":-10.88,"66904":-10.88,"67001":-9.75,"67002":-9.75,"67003":-9.75,"67004":-9.75,"67101":1.1,"67102":1.1,"67103":1.1,"67104":1.1,"67601":-13.18,"67602":-13.18,"67603":-13.18,"67604":-13.18,"67605":-13.18,"67606":-13.18,"67607":-13.18,"67608":-13.18,"67609":-13.18,"67801":-13.06,"68101":2.2,"70031":27.76,"70061":14.42,"70062":15.46,"70091":7.44,"70151":-2.17,"70181":0.88,"70651":1.41,"70801":14.81,"70941":15.46,"71001":-9.22,"71002":-8.73,"71003":-8.76,"71101":-1.4,"71102":1.95,"71103":5.34,"71151":6.31,"71271":6.75,"71301":25.08,"71421":14.61,"71501":21.34,"71502":22.77,"71811":22.8,"72001":12.33,"72081":20.88,"72121":16.91,"72141":19.08,"72291":12.38,"72481":29.79,"72541":4.76,"72571":12.26,"72601":22.6,"72821":23.57,"73021":9.82,"73031":4.79,"73061":12.83,"73081":-5.78,"73101":-2.58,"73191":2.66,"73231":17.13,"73341":24.13,"73541":13.39,"73591":0.71,"73621":2.69,"73731":13.81,"73761":20.06,"73801":21.95,"73811":20.66,"73821":35.77,"73831":28.92,"73841":25.08,"74281":2.2,"74451":21.93,"74481":6.45,"74601":15.92,"74751":18.39,"75311":1.13,"77191":19.28,"90025":-13.3,"90225":-13.3},"tiers":{"71501/1":[0,279,0,279,10,295,10,295,10,295,10,295,10,295,10,295,10,295,0,284,0,284,10,296,10,296,10,296,10,296,10,296,10,296,10,296],"71501/2":[0,264,0,264,10,284,10,284,48,299,48,299,48,299,48,299,48,299,0,268,0,268,10,287,47,286,47,286,47,286,47,286,47,286,47,286],"71501/3":[0,242,0,242,10,269,10,269,48,299,48,299,48,299,48,299,48,299,0,250,0,250,10,276,10,276,48,300,48,300,48,300,48,300,48,300],"71501/4":[0,197,0,197,10,254,47,252,48,290,48,290,88,294,88,294,88,294,0,213,0,213,10,258,47,259,48,291,101,292,101,292,101,292,101,292],"71502/1":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"71502/2":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"71502/3":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"71502/4":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"73801/1":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"73801/2":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"73801/3":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"73801/4":[0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,297,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"73811/1":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"73811/2":[0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"73811/3":[0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300,0,300],"73811/4":[0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,298,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299,0,299],"73841/1":[0,247,1,300,1,300,1,300,1,300,1,300,1,300,1,300,1,300,0,251,1,300,1,300,1,300,1,300,1,300,1,300,1,300,1,300],"73841/2":[0,201,1,299,1,299,1,299,1,299,1,299,1,299,1,299,1,299,0,205,1,299,1,299,1,299,1,299,1,299,1,299,1,299,1,299],"73841/3":[0,156,1,299,1,299,1,299,1,299,1,299,1,299,1,299,1,299,0,163,1,299,1,299,1,299,1,299,1,299,1,299,1,299,1,299],"73841/4":[0,103,1,300,1,300,1,300,1,300,1,300,1,300,1,300,1,300,0,106,1,300,1,300,1,300,1,300,1,300,1,300,1,300,1,300],"77191/1":[0,13,1,39,7,140,45,167,31,271,32,288,32,288,32,288,32,288,0,14,1,39,7,142,45,167,31,271,32,288,32,288,32,288,32,288],"77191/2":[0,2,1,12,7,85,45,97,31,264,32,274,32,274,33,285,33,285,0,2,1,12,7,85,45,97,31,264,32,274,32,274,33,285,33,285],"77191/3":[0,1,1,1,7,51,7,51,31,220,32,255,32,255,83,280,83,280,0,1,1,1,7,52,7,52,31,220,32,255,32,255,83,280,83,280],"77191/4":[0,0,0,0,7,12,7,12,31,178,32,202,32,202,33,258,33,258,0,0,0,0,7,12,102,11,31,178,32,202,32,202,33,258,33,258],"73821/1":[0,1,1,7,7,200,45,237,12,278,89,277,89,277,89,277,90,281,0,1,1,6,7,202,45,237,12,278,89,277,89,277,89,277,90,281],"73821/2":[0,0,1,2,7,145,11,193,12,229,89,249,89,249,89,249,13,278,0,0,1,2,7,147,11,197,12,229,89,249,89,249,89,249,13,278],"73821/3":[0,0,1,0,7,86,11,119,12,181,89,195,89,195,89,195,13,236,0,0,1,0,7,87,11,119,12,181,89,195,89,195,89,195,13,236],"73821/4":[0,0,1,0,7,32,11,66,12,114,39,115,39,115,39,115,13,186,0,0,1,0,7,33,11,66,12,114,39,115,39,115,39,115,13,186],"73831/1":[0,0,1,0,7,2,8,10,8,10,51,30,51,30,91,277,92,282,0,0,1,0,7,2,8,10,8,10,51,30,51,30,91,277,92,284],"73831/2":[0,0,1,0,1,0,1,0,31,0,84,13,84,13,52,284,52,284,0,0,1,0,1,0,1,0,31,0,84,13,84,13,52,284,52,284],"73831/3":[0,0,1,0,7,0,7,0,9,0,39,0,93,1,94,259,94,259,0,0,1,0,7,0,7,0,7,0,39,0,93,1,94,259,94,259],"73831/4":[0,0,1,0,7,0,8,0,8,0,51,1,51,1,52,248,69,223,0,0,1,0,7,0,8,0,8,0,51,1,51,1,103,250,69,223]},"fairy":{"entry":[49317,21,10.7,6.1,20.3,29,33,0,48,41,26],"n":19464},"n":8949600}};}

  // 0.6.231 – 0.6.233 共用数值表。仅物种名、属性、战斗参数与升级条件，无存档和远程依赖。
  function readEliteData() { return {
    open: "Forêt",
    apart: [[643,[64602]],[644,[64601]]],
    chart: {
      "normal":{"rock":0.5,"ghost":0,"steel":0.5},
      "fire":{"fire":0.5,"water":0.5,"grass":2,"ice":2,"bug":2,"rock":0.5,"dragon":0.5,"steel":2},
      "water":{"fire":2,"water":0.5,"grass":0.5,"ground":2,"rock":2,"dragon":0.5},
      "electric":{"water":2,"electric":0.5,"grass":0.5,"ground":0,"flying":2,"dragon":0.5},
      "grass":{"fire":0.5,"water":2,"grass":0.5,"poison":0.5,"ground":2,"flying":0.5,"bug":0.5,"rock":2,"dragon":0.5,"steel":0.5},
      "ice":{"fire":0.5,"water":0.5,"grass":2,"ice":0.5,"ground":2,"flying":2,"dragon":2,"steel":0.5},
      "fighting":{"normal":2,"ice":2,"poison":0.5,"flying":0.5,"psychic":0.5,"bug":0.5,"rock":2,"ghost":0,"dark":2,"steel":2,"fairy":0.5},
      "poison":{"grass":2,"poison":0.5,"ground":0.5,"rock":0.5,"ghost":0.5,"steel":0,"fairy":2},
      "ground":{"fire":2,"electric":2,"grass":0.5,"poison":2,"flying":0,"bug":0.5,"rock":2,"steel":2},
      "flying":{"electric":0.5,"grass":2,"fighting":2,"bug":2,"rock":0.5,"steel":0.5},
      "psychic":{"fighting":2,"poison":2,"psychic":0.5,"dark":0,"steel":0.5},
      "bug":{"fire":0.5,"grass":2,"fighting":0.5,"poison":0.5,"flying":0.5,"psychic":2,"ghost":0.5,"dark":2,"steel":0.5,"fairy":0.5},
      "rock":{"fire":2,"ice":2,"fighting":0.5,"ground":0.5,"flying":2,"bug":2,"steel":0.5},
      "ghost":{"normal":0,"psychic":2,"ghost":2,"dark":0.5},
      "dragon":{"dragon":2,"steel":0.5,"fairy":0},
      "dark":{"fighting":0.5,"psychic":2,"ghost":2,"dark":0.5,"fairy":0.5},
      "steel":{"fire":0.5,"water":0.5,"electric":0.5,"ice":2,"rock":2,"steel":0.5,"fairy":2},
      "fairy":{"fire":0.5,"fighting":2,"poison":0.5,"dragon":2,"dark":2,"steel":0.5}
    },
    weather: {"rain":{"water":1.1,"fire":0.9},"storm":{"water":1.1,"electric":1.1,"fire":0.9},"sun":{"fire":1.1,"water":0.9},"sand":{},"snow":{},"ash":{},"fog":{"ghost":1.1},"blizzard":{"ice":1.1,"fire":0.9},"breeze":{},"gale":{"flying":1.1}},
    gems: {
      "grass:2":"稀有草属性宝石",
      "poison:2":"稀有毒属性宝石",
      "fire:2":"稀有火属性宝石",
      "flying:2":"稀有飞行属性宝石",
      "water:2":"稀有水属性宝石",
      "bug:0":"普通虫属性宝石",
      "bug:1":"少见虫属性宝石",
      "flying:1":"少见飞行属性宝石",
      "poison:0":"普通毒属性宝石",
      "poison:1":"少见毒属性宝石",
      "normal:0":"普通一般属性宝石",
      "flying:0":"普通飞行属性宝石",
      "normal:1":"少见一般属性宝石",
      "electric:0":"普通电属性宝石",
      "electric:1":"少见电属性宝石",
      "ground:0":"普通地面属性宝石",
      "ground:1":"少见地面属性宝石",
      "fairy:0":"普通妖精属性宝石",
      "fairy:1":"少见妖精属性宝石",
      "fire:0":"普通火属性宝石",
      "fire:1":"少见火属性宝石",
      "grass:0":"普通草属性宝石",
      "grass:1":"少见草属性宝石",
      "water:0":"普通水属性宝石",
      "water:1":"少见水属性宝石",
      "fighting:0":"普通格斗属性宝石",
      "fighting:1":"少见格斗属性宝石",
      "psychic:0":"普通超能力属性宝石",
      "psychic:1":"少见超能力属性宝石",
      "psychic:2":"稀有超能力属性宝石",
      "rock:0":"普通岩石属性宝石",
      "rock:1":"少见岩石属性宝石",
      "steel:0":"普通钢属性宝石",
      "steel:1":"少见钢属性宝石",
      "ice:1":"少见冰属性宝石",
      "ice:2":"稀有冰属性宝石",
      "ghost:0":"普通幽灵属性宝石",
      "ghost:1":"少见幽灵属性宝石",
      "ghost:2":"稀有幽灵属性宝石",
      "fighting:2":"稀有格斗属性宝石",
      "normal:2":"稀有一般属性宝石",
      "bug:2":"稀有虫属性宝石",
      "electric:2":"稀有电属性宝石",
      "rock:2":"稀有岩石属性宝石",
      "ice:3":"传说冰属性宝石",
      "flying:3":"传说飞行属性宝石",
      "electric:3":"传说电属性宝石",
      "fire:3":"传说火属性宝石",
      "dragon:2":"稀有龙属性宝石",
      "psychic:3":"传说超能力属性宝石",
      "fairy:2":"稀有妖精属性宝石",
      "dark:2":"稀有恶属性宝石",
      "dark:0":"普通恶属性宝石",
      "steel:2":"稀有钢属性宝石",
      "ground:2":"稀有地面属性宝石",
      "ice:0":"普通冰属性宝石",
      "dragon:1":"少见龙属性宝石",
      "water:3":"传说水属性宝石",
      "grass:3":"传说草属性宝石",
      "dark:1":"少见恶属性宝石",
      "rock:3":"传说岩石属性宝石",
      "steel:3":"传说钢属性宝石",
      "dragon:3":"传说龙属性宝石",
      "ground:3":"传说地面属性宝石",
      "normal:3":"传说一般属性宝石",
      "ghost:3":"传说幽灵属性宝石",
      "dark:3":"传说恶属性宝石",
      "fighting:3":"传说格斗属性宝石",
      "bug:3":"传说虫属性宝石",
      "fairy:3":"传说妖精属性宝石",
      "poison:3":"传说毒属性宝石",
      "psychic:4":"至尊超能力属性宝石",
      "fighting:4":"至尊格斗属性宝石",
      "dragon:4":"至尊龙属性宝石",
      "water:4":"至尊水属性宝石",
      "ground:4":"至尊地面属性宝石",
      "fire:4":"至尊火属性宝石",
      "flying:4":"至尊飞行属性宝石",
      "rock:4":"至尊岩石属性宝石",
      "fairy:4":"至尊妖精属性宝石"
    },
    gemPrices: [100,170,340,1000,5000],
    region: {
      "kanto":{"start":0,"end":13,"badge":"Maître","shiny":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,127,128,129,130,131,132,133,134,135,136,137,138,139,140,141,142,143,147,148,149],"stages":[{"power":0.36,"double":false,"ids":[87,91,73,80,124,131]},{"power":0.48,"double":false,"ids":[95,107,57,106,95,68]},{"power":0.73,"double":false,"ids":[94,42,110,93,24,94]},{"power":0.57,"double":false,"ids":[130,148,117,148,142,149]},{"power":1.72,"double":false,"ids":[18,65,112,103,59,9]}],"caps":[20,24,30,38,46,54,62,70,75,83,88,93,95,100]},
      "johto":{"start":14,"end":29,"badge":"Maître Johto","shiny":[152,153,154,155,156,157,158,159,160,161,162,163,164,165,166,167,168,169,170,171,172,173,174,175,176,177,178,179,180,181,182,183,184,185,186,187,188,189,190,191,192,193,194,195,196,197,198,199,200,201,202,203,204,205,206,207,208,209,210,211,212,213,214,215,216,217,218,219,220,221,222,223,224,225,226,227,228,229,230,231,232,233,234,235,236,237,238,239,240,241,242,246,247,248],"stages":[{"power":0.4,"double":false,"ids":[178,203,124,103,80,178]},{"power":0.57,"double":false,"ids":[168,49,73,205,89,169]},{"power":0.75,"double":false,"ids":[237,106,107,95,214,68]},{"power":0.82,"double":false,"ids":[197,45,215,198,94,229]},{"power":1.2,"double":false,"ids":[130,149,149,142,6,149]}],"caps":[18,24,30,38,46,54,62,62,66,70,75,83,88,93,95,100,100]},
      "hoenn":{"start":31,"end":47,"badge":"Maître Hoenn","shiny":[252,253,254,255,256,257,258,259,260,261,262,263,264,265,266,267,268,269,270,271,272,273,274,275,276,277,278,279,280,281,282,283,284,285,286,287,288,289,290,291,292,293,294,295,296,297,298,299,300,301,302,303,304,305,306,307,308,309,310,311,312,313,314,315,316,317,318,319,320,321,322,323,324,325,326,327,328,329,330,331,332,333,334,335,336,337,338,339,340,341,342,343,344,345,346,347,348,349,350,351,352,353,354,355,356,357,358,359,360,361,362,363,364,365,366,367,368,369,370,371,372,373,374,375,376],"stages":[{"power":0.42,"double":false,"ids":[262,275,332,342,302,359]},{"power":0.47,"double":false,"ids":[356,354,302,355,354,356]},{"power":0.63,"double":false,"ids":[364,362,364,362,365,365]},{"power":0.52,"double":false,"ids":[372,334,330,230,330,373]},{"power":1.11,"double":false,"ids":[227,344,306,346,348,376]}],"caps":[18,22,27,32,37,42,47,52,57,62,67,72,83,88,93,95,100]},
      "sinnoh":{"start":48,"end":64,"badge":"Maître Sinnoh","shiny":[387,388,389,390,391,392,393,394,395,396,397,398,399,400,401,402,403,404,405,406,407,408,409,410,411,412,413,414,415,416,417,418,419,420,421,422,423,424,425,426,427,428,429,430,431,432,433,434,435,436,437,438,439,440,441,443,444,445,446,447,448,449,450,451,452,453,454,455,456,457,458,459,460,461,462,463,464,465,466,467,468,469,470,471,472,473,474,475,476,477,478],"stages":[{"power":0.48,"double":false,"ids":[269,267,416,214,452]},{"power":0.72,"double":false,"ids":[340,472,76,464,450]},{"power":0.8,"double":false,"ids":[229,136,78,392,467]},{"power":0.85,"double":false,"ids":[122,203,308,65,437]},{"power":1.15,"double":false,"ids":[442,407,468,448,350,445]}],"caps":[18,22,27,32,37,42,47,52,57,62,67,72,83,88,93,95,100,100]},
      "unova":{"start":66,"end":82,"badge":"Maître Unys","shiny":[495,496,497,498,499,500,501,502,503,504,505,506,507,508,509,510,511,512,513,514,515,516,517,518,519,520,521,522,523,524,525,526,527,528,529,530,531,532,533,534,535,536,537,538,539,540,541,542,543,544,545,546,547,548,549,550,551,552,553,554,555,556,557,558,559,560,561,562,563,564,565,566,567,568,569,570,571,572,573,574,575,576,577,578,579,580,581,582,583,584,585,586,587,588,589,590,591,592,593,594,595,596,597,598,599,600,601,602,603,604,605,606,607,608,609,613,614,615,616,617,618,619,620,621,622,623,624,625,626,627,628,629,630,631,632,633,634,635],"stages":[{"power":0.89,"double":false,"ids":[563,593,623,609]},{"power":1,"double":false,"ids":[560,510,553,625]},{"power":0.86,"double":false,"ids":[579,518,561,576]},{"power":0.86,"double":false,"ids":[538,539,534,620]},{"power":0.78,"double":false,"ids":[565,584,567,571,601,643],"alt":{"power":0.78,"double":false,"ids":[565,584,567,571,601,644]}},{"power":0.83,"double":false,"ids":[563,626,537,625,604,635]}],"caps":[18,22,27,32,38,43,48,55,58,63,70,83,88,93,95,100,100,100]},
      "kalos":{"start":84,"end":100,"badge":"Maître Kalos","shiny":[650,651,652,653,654,655,656,657,658,659,660,661,662,663,664,665,666,667,668,669,670,671,672,673,674,675,676,677,678,679,680,681,682,683,684,685,686,687,688,689,690,691,692,693,694,695,696,697,698,699,700,701,702,703,704,705,706,707,708,709,710,711,712,713,714,715],"stages":[{"power":0.55,"double":false,"ids":[668,324,609,663,72291]},{"power":0.48,"double":false,"ids":[693,130,121,689,72601]},{"power":0.55,"double":false,"ids":[707,476,227,681,72121]},{"power":0.55,"double":false,"ids":[691,621,330,715,73341]},{"power":1,"double":false,"ids":[701,697,699,711,706,72821]}],"caps":[18,22,27,32,37,42,47,52,57,62,67,72,83,88,93,95,100,100]}
    },
    zones: [
      {"id":145,"reg":"kanto","wx":"storm","counter":null,"burst":null,"knobs":{"145":[[5.4,1.05],[5.4,1.05],[5.4,1.05],[5.4,1.05],[5.4,1.05]]}},
      {"id":144,"reg":"kanto","wx":"snow","counter":null,"burst":null,"knobs":{"144":[[6,1.4],[6,1.4],[6,1.4],[6,1.4],[6,1.4]]}},
      {"id":146,"reg":"kanto","wx":"ash","counter":null,"burst":null,"knobs":{"146":[[6,1.01],[6,1.01],[6,1.01],[6,1.01],[6,1.01]]}},
      {"id":150,"reg":"kanto","counter":null,"burst":474,"knobs":{"150":[[6,0.6],[6,0.6],[6,0.6],[6,0.6],[6,0.6]]}},
      {"id":151,"reg":"kanto","counter":null,"burst":null,"knobs":{"151":[[6,1],[6,1],[6,1],[6,1],[6,1]]}},
      {"id":250,"reg":"johto","counter":null,"burst":532,"knobs":{"250":[[6.12,1.43],[6.12,1.43],[6.12,1.43],[6.12,1.43],[6.12,1.43]]}},
      {"id":249,"reg":"johto","counter":null,"burst":534,"knobs":{"249":[[3.7800000000000002,1],[3.7800000000000002,1],[3.7800000000000002,1],[3.7800000000000002,1],[3.7800000000000002,1]]}},
      {"id":251,"reg":"johto","counter":null,"burst":null,"knobs":{"251":[[6,1.5],[6,1.5],[6,1.5],[6,1.5],[6,1.5]]}},
      {"id":377,"reg":"hoenn","counter":null,"burst":316,"knobs":{"377":[[6.779999999999999,1.05],[6.66,1.05],[6.6000000000000005,1.05],[6.6000000000000005,1.05],[5.64,1.17]]}},
      {"id":378,"reg":"hoenn","counter":null,"burst":353,"knobs":{"378":[[7.14,1.1],[7.02,1.1],[7.08,1.1],[7.08,1.1],[7.02,1.1]]}},
      {"id":379,"reg":"hoenn","counter":null,"burst":462,"knobs":{"379":[[8.76,1.19],[8.7,1.19],[8.58,1.19],[8.459999999999999,1.2],[7.5,1.29]]}},
      {"id":383,"reg":"hoenn","wx":"sun","counter":null,"burst":568,"knobs":{"383":[[3.12,1],[3.12,1],[3.12,1],[3.12,1],[3.12,1]]}},
      {"id":382,"reg":"hoenn","wx":"storm","counter":null,"burst":567,"knobs":{"382":[[4.9799999999999995,0.78],[4.92,0.77],[4.800000000000001,0.78],[4.62,0.77],[4.62,0.75]]}},
      {"id":385,"reg":"hoenn","wx":null,"counter":null,"burst":570,"knobs":{"385":[[6.84,1.12],[6.779999999999999,1.11],[6.779999999999999,1.11],[6.720000000000001,1.1],[6.720000000000001,1.1]]}},
      {"id":386,"reg":"hoenn","forms":[386,38601,38602,38603],"counter":null,"burst":571,"knobs":{"386":[[12,1.03],[12,1.03],[12,1.03],[12,1.03],[12,1.03]],"38601":[[10.2,2.39],[10.2,2.39],[10.2,2.39],[10.2,2.39],[10.2,2.39]],"38602":[[3.54,2.4],[3.54,2.4],[3.54,2.4],[3.54,2.4],[3.54,2.4]],"38603":[[6.779999999999999,1.51],[6.779999999999999,1.51],[6.779999999999999,1.51],[6.779999999999999,1.51],[6.779999999999999,1.51]]}},
      {"id":480,"reg":"sinnoh","wx":"snow","counter":null,"burst":591,"knobs":{"480":[[5.9399999999999995,2],[5.9399999999999995,2],[5.9399999999999995,2],[5.9399999999999995,2],[5.9399999999999995,2]]}},
      {"id":482,"reg":"sinnoh","counter":null,"burst":591,"knobs":{"482":[[6.959999999999999,1.41],[6.959999999999999,1.41],[6.959999999999999,1.41],[6.959999999999999,1.41],[6.959999999999999,1.41]]}},
      {"id":483,"reg":"sinnoh","when":"day","counter":null,"burst":592,"knobs":{"483":[[3.4799999999999995,0.5],[3.4799999999999995,0.5],[3.4799999999999995,0.5],[3.4799999999999995,0.5],[3.4799999999999995,0.5]]}},
      {"id":484,"reg":"sinnoh","when":"night","counter":null,"burst":593,"knobs":{"484":[[3.7199999999999998,0.55],[3.7199999999999998,0.55],[3.7199999999999998,0.55],[3.7199999999999998,0.55],[3.7199999999999998,0.55]]}},
      {"id":487,"reg":"sinnoh","counter":null,"burst":597,"knobs":{"487":[[1.3800000000000001,1.46],[1.3800000000000001,1.46],[1.3800000000000001,1.46],[1.3800000000000001,1.46],[1.3800000000000001,1.46]]}},
      {"id":48701,"reg":"sinnoh","counter":null,"burst":597,"knobs":{"48701":[[1.8599999999999999,1.06],[1.8599999999999999,1.06],[1.8599999999999999,1.06],[1.8599999999999999,1.06],[1.8599999999999999,1.06]]}},
      {"id":485,"reg":"sinnoh","wx":"ash","counter":null,"burst":594,"knobs":{"485":[[6.24,1.04],[6.24,1.04],[6.24,1.02],[6.24,1.02],[6.18,1]]}},
      {"id":486,"reg":"sinnoh","wx":null,"counter":null,"burst":440,"knobs":{"486":[[2.16,1.06],[2.16,1.06],[2.16,1.06],[2.16,1.06],[2.16,1.06]]}},
      {"id":643,"reg":"unova","when":"day","counter":null,"burst":null,"knobs":{"643":[[3.7199999999999998,0.62],[3.5999999999999996,0.6],[3.54,0.59],[3.54,0.59],[3.4799999999999995,0.58]]}},
      {"id":644,"reg":"unova","when":"night","counter":null,"burst":null,"knobs":{"644":[[4.800000000000001,0.7],[4.74,0.69],[4.74,0.69],[4.68,0.68],[4.14,0.76]]}},
      {"id":646,"reg":"unova","wx":"snow","counter":null,"burst":null,"knobs":{"646":[[3.5999999999999996,0.94],[3.5999999999999996,0.93],[3.5999999999999996,0.93],[3.54,0.93],[3.54,0.93]]}},
      {"id":64601,"reg":"unova","wx":"snow","counter":null,"burst":null,"knobs":{"64601":[[3.5999999999999996,0.72],[3.5999999999999996,0.72],[3.5999999999999996,0.72],[3.5999999999999996,0.72],[3.5999999999999996,0.72]]}},
      {"id":64602,"reg":"unova","wx":"snow","counter":null,"burst":null,"knobs":{"64602":[[3,0.68],[3,0.66],[3,0.67],[3,0.64],[3,0.64]]}},
      {"id":638,"reg":"unova","counter":null,"burst":null,"knobs":{"638":[[6,1.7],[6,1.71],[6,1.7],[5.9399999999999995,1.68],[5.88,1.67]]}},
      {"id":639,"reg":"unova","counter":null,"burst":null,"knobs":{"639":[[6,1],[5.9399999999999995,0.99],[5.9399999999999995,0.99],[5.88,0.98],[5.82,0.97]]}},
      {"id":640,"reg":"unova","counter":null,"burst":null,"knobs":{"640":[[10.2,1.74],[10.14,1.73],[10.14,1.73],[10.08,1.72],[10.02,1.7]]}},
      {"id":649,"reg":"unova","counter":null,"burst":null,"knobs":{"649":[[6.42,2.16],[6.42,2.16],[6.42,2.16],[6.42,2.16],[6.42,2.16]]}},
      {"id":494,"reg":"unova","counter":null,"burst":null,"knobs":{"494":[[4.74,0.99],[4.800000000000001,0.99],[4.74,0.98],[4.68,0.98],[4.68,0.97]]}},
      {"id":648,"reg":"unova","wx":null,"when":"day","counter":null,"burst":null,"knobs":{"648":[[4.86,1.33],[4.86,1.33],[4.86,1.33],[4.86,1.33],[4.86,1.33]]}},
      {"id":64801,"reg":"unova","wx":null,"when":"night","counter":null,"burst":null,"knobs":{"64801":[[6,1.36],[6,1.35],[6,1.35],[6,1.33],[5.28,1.46]]}},
      {"id":647,"reg":"unova","wx":null,"counter":null,"burst":null,"knobs":{"647":[[6.24,1.32],[6.18,1.3],[6.0600000000000005,1.28],[6.12,1.28],[5.9399999999999995,1.26]]}},
      {"id":645,"reg":"unova","counter":null,"burst":null,"knobs":{"645":[[6.18,1.27],[6.18,1.28],[6.18,1.23],[6.18,1.2],[6.18,1.17]]}},
      {"id":64101,"reg":"unova","counter":null,"burst":null,"knobs":{"64101":[[6.12,1.2],[6.12,1.18],[6.12,1.17],[6.12,1.17],[6.12,1.15]]}},
      {"id":64201,"reg":"unova","counter":null,"burst":null,"knobs":{"64201":[[6.12,1],[6.12,1],[6.12,1],[6.12,1],[6.12,1]]}},
      {"id":64501,"reg":"unova","counter":null,"burst":null,"knobs":{"64501":[[5.9399999999999995,1.25],[5.9399999999999995,1.16],[5.9399999999999995,1.17],[5.9399999999999995,1.13],[5.9399999999999995,1.09]]}},
      {"id":716,"reg":"kalos","wx":null,"when":"day","counter":null,"burst":193,"knobs":{"716":[[6,0.97],[6,0.97],[6,0.97],[6,0.97],[6,0.97]]}},
      {"id":717,"reg":"kalos","wx":null,"when":"night","counter":null,"burst":652,"knobs":{"717":[[6,0.76],[6,0.76],[6,0.76],[6,0.76],[6,0.76]]}},
      {"id":718,"reg":"kalos","wx":null,"counter":null,"burst":653,"knobs":{"718":[[6,1.64],[6,1.64],[6,1.64],[6,1.64],[6,1.64]]}},
      {"id":719,"reg":"kalos","wx":null,"counter":null,"burst":657,"knobs":{"719":[[6,2.18],[6,2.18],[6,2.18],[6,2.18],[6,2.18]]}},
      {"id":720,"reg":"kalos","wx":null,"counter":null,"burst":658,"knobs":{"720":[[11.34,1.69],[11.34,1.69],[11.34,1.69],[11.34,1.69],[11.34,1.69]]}},
      {"id":72001,"reg":"kalos","wx":null,"counter":null,"burst":658,"knobs":{"72001":[[6,1],[6,1],[6,1],[6,1],[6,1]]}},
      {"id":721,"reg":"kalos","wx":"snow","counter":null,"burst":659,"knobs":{"721":[[6,0.95],[6,0.95],[6,0.95],[6,0.95],[6,0.95]]}},
      {"id":488,"reg":"sinnoh","wx":null,"moon":"full","counter":null,"burst":193,"knobs":{"488":[[5.64,1.35],[5.699999999999999,1.35],[5.699999999999999,1.35],[5.58,1.35],[4.86,1.5]]}},
      {"id":491,"reg":"sinnoh","wx":null,"moon":"new","counter":null,"burst":369,"knobs":{"491":[[6,1.54],[6,1.53],[6,1.51],[6,1.5],[6,1.59]]}},
      {"id":492,"reg":"sinnoh","when":"night","counter":null,"burst":603,"knobs":{"492":[[5.9399999999999995,2.47],[5.88,2.46],[5.88,2.45],[5.82,2.44],[5.82,2.43]]}},
      {"id":49201,"reg":"sinnoh","when":"day","counter":null,"burst":603,"knobs":{"49201":[[6,2.03],[6,2.07],[6,2],[6,2],[6,1.96]]}},
      {"id":384,"reg":"hoenn","counter":null,"burst":569,"knobs":{"384":[[5.16,0.95],[5.1,0.94],[4.92,0.97],[4.9799999999999995,0.92],[4.800000000000001,0.93]]}},
      {"id":243,"reg":"johto","wx":"storm","counter":null,"burst":null,"knobs":{"243":[[6,1.5],[6,1.5],[6,1.5],[6,1.5],[6,1.5]]}},
      {"id":244,"reg":"johto","wx":"sun","counter":null,"burst":null,"knobs":{"244":[[6.12,1],[6.12,1],[6.12,1],[6.12,1],[6.12,1]]}},
      {"id":245,"reg":"johto","wx":"rain","counter":null,"burst":null,"knobs":{"245":[[4.800000000000001,0.97],[4.800000000000001,0.97],[4.800000000000001,0.97],[4.800000000000001,0.97],[4.800000000000001,0.97]]}},
      {"id":380,"reg":"hoenn","wx":"breeze","counter":null,"burst":null,"knobs":{"380":[[5.82,1],[5.699999999999999,0.98],[5.699999999999999,0.98],[5.5200000000000005,0.99],[5.46,0.98]]}},
      {"id":381,"reg":"hoenn","wx":"breeze","counter":null,"burst":null,"knobs":{"381":[[5.82,0.97],[5.76,0.97],[5.699999999999999,0.95],[5.58,0.96],[5.58,0.93]]}},
      {"id":481,"reg":"sinnoh","counter":null,"burst":null,"knobs":{"481":[[6,1.66],[5.9399999999999995,1.66],[5.88,1.64],[5.82,1.63],[4.5,2.04]]}},
      {"id":641,"reg":"unova","wx":"gale","counter":null,"burst":null,"knobs":{"641":[[6.0600000000000005,1.06],[6.0600000000000005,1.06],[6.0600000000000005,1.06],[6.0600000000000005,1.06],[6.0600000000000005,1.06]]}},
      {"id":642,"reg":"unova","wx":"storm","counter":null,"burst":null,"knobs":{"642":[[6,1.09],[6,1.07],[6,1.07],[6,1.06],[6,1.05]]}},
      {"id":71501,"reg":"kalos","mega":true,"base":150,"wx":null,"counter":null,"burst":474,"knobs":{"71501":[[3.5999999999999996,0.95],[3.5999999999999996,0.95],[3.5999999999999996,0.95],[3.5999999999999996,0.95],[3.5999999999999996,0.95]]}},
      {"id":71502,"reg":"kalos","mega":true,"base":150,"wx":null,"counter":null,"burst":474,"knobs":{"71502":[[4.5,0.75],[4.5,0.75],[4.5,0.75],[4.5,0.75],[4.5,0.75]]}},
      {"id":73801,"reg":"kalos","mega":true,"base":380,"wx":"breeze","counter":null,"burst":564,"knobs":{"73801":[[4.5,0.83],[4.5,0.83],[4.5,0.83],[4.5,0.83],[4.5,0.83]]}},
      {"id":73811,"reg":"kalos","mega":true,"base":381,"wx":"breeze","counter":null,"burst":565,"knobs":{"73811":[[4.5,0.87],[4.5,0.87],[4.5,0.87],[4.5,0.87],[4.5,0.87]]}},
      {"id":73841,"reg":"kalos","mega":true,"base":384,"wx":"gale","counter":null,"burst":569,"knobs":{"73841":[[4.5,0.68],[4.5,0.68],[4.5,0.68],[4.5,0.68],[4.5,0.68]]}},
      {"id":77191,"reg":"kalos","mega":true,"base":719,"wx":null,"counter":null,"burst":657,"knobs":{"77191":[[6,1.68],[6,1.68],[6,1.68],[6,1.68],[6,1.68]]}},
      {"id":73821,"reg":"kalos","mega":true,"base":382,"wx":"storm","counter":null,"burst":567,"knobs":{"73821":[[4.5,0.71],[4.5,0.71],[4.5,0.71],[4.5,0.71],[4.5,0.71]]}},
      {"id":73831,"reg":"kalos","mega":true,"base":383,"wx":"sun","counter":null,"burst":568,"knobs":{"73831":[[4.5,0.79],[4.5,0.79],[4.5,0.79],[4.5,0.79],[4.5,0.79]]}}
    ],
    mons: {
      "1":{"name":"妙蛙种子","types":["grass","poison"],"stats":[45,49,49,65,65,45],"sp":"sp:1","root":1,"reg":"kanto","rank":["grass:2","poison:2"],"moves":[[1,1],[6,3],[12,6],[16,7],[20,8],[25,10],[30,12],[34,14],[38,15],[43,16],[48,17],[52,18],[56,19],[65,20],[85,21],[89,22],[93,23]]},
      "2":{"name":"妙蛙草","types":["grass","poison"],"stats":[60,62,63,80,80,60],"sp":"sp:2","root":2,"reg":"kanto","rank":["grass:2","poison:2"],"moves":[[1,1],[5,3],[12,6],[17,7],[21,8],[25,10],[30,12],[35,14],[39,15],[43,16],[48,17],[53,18],[57,19],[65,21],[85,20],[89,22],[93,23]]},
      "3":{"name":"妙蛙花","types":["grass","poison"],"stats":[80,82,83,100,100,80],"sp":"sp:3","root":3,"reg":"kanto","rank":["grass:2","poison:2"],"moves":[[1,1],[5,3],[12,6],[17,7],[22,8],[26,10],[30,12],[35,14],[40,15],[44,24],[48,16],[53,25],[57,17],[61,18],[66,19],[71,20],[85,21],[89,26],[94,22],[99,23]]},
      "4":{"name":"小火龙","types":["fire"],"stats":[39,52,43,60,50,65],"sp":"sp:4","root":4,"reg":"kanto","rank":["fire:2"],"moves":[[1,27],[6,28],[12,30],[16,32],[21,33],[26,34],[30,36],[34,37],[39,38],[44,39],[64,40],[84,41]]},
      "5":{"name":"火恐龙","types":["fire"],"stats":[58,64,58,80,65,80],"sp":"sp:5","root":5,"reg":"kanto","rank":["fire:2"],"moves":[[1,27],[6,28],[12,30],[16,32],[20,34],[25,36],[29,37],[33,38],[50,39],[65,40],[85,41]]},
      "6":{"name":"喷火龙","types":["fire","flying"],"stats":[78,84,78,109,85,100],"sp":"sp:6","root":6,"reg":"kanto","rank":["fire:2","flying:2"],"moves":[[1,27],[5,28],[12,30],[16,32],[20,34],[25,36],[30,37],[34,38],[50,42],[65,39],[70,43],[74,40],[85,41]]},
      "7":{"name":"杰尼龟","types":["water"],"stats":[44,48,65,50,64,43],"sp":"sp:7","root":7,"reg":"kanto","rank":["water:2"],"moves":[[1,1],[5,45],[10,47],[15,48],[19,50],[23,52],[28,54],[36,56],[56,57],[76,58],[85,59]]},
      "8":{"name":"卡咪龟","types":["water"],"stats":[59,63,80,65,80,58],"sp":"sp:8","root":8,"reg":"kanto","rank":["water:2"],"moves":[[1,1],[5,45],[9,47],[14,48],[19,50],[23,52],[30,54],[36,56],[56,57],[76,59],[85,58]]},
      "9":{"name":"水箭龟","types":["water"],"stats":[79,83,100,85,105,78],"sp":"sp:9","root":9,"reg":"kanto","rank":["water:2"],"moves":[[1,1],[6,45],[10,47],[14,48],[19,50],[24,52],[30,54],[36,56],[41,60],[56,57],[76,59],[85,58]]},
      "10":{"name":"绿毛虫","types":["bug"],"stats":[45,30,35,20,20,45],"sp":"sp:10","root":10,"reg":"kanto","rank":["bug:0"],"moves":[[1,1],[9,62]]},
      "11":{"name":"铁甲蛹","types":["bug"],"stats":[50,20,55,25,25,30],"sp":"sp:11","root":11,"reg":"kanto","rank":["bug:1"],"moves":[[1,1],[9,62]]},
      "12":{"name":"巴大蝶","types":["bug","flying"],"stats":[60,45,50,90,80,70],"sp":"sp:12","root":12,"reg":"kanto","rank":["bug:1","flying:1"],"moves":[[1,1],[5,64],[9,65],[14,62],[18,12],[22,67],[27,14],[32,69],[36,70],[40,73],[45,76],[50,42],[54,77],[58,43]]},
      "13":{"name":"独角虫","types":["bug","poison"],"stats":[40,35,30,20,20,50],"sp":"sp:13","root":13,"reg":"kanto","rank":["bug:0","poison:0"],"moves":[[1,78],[9,62]]},
      "14":{"name":"铁壳蛹","types":["bug","poison"],"stats":[45,25,50,25,25,35],"sp":"sp:14","root":14,"reg":"kanto","rank":["bug:1","poison:1"],"moves":[[1,78],[9,62]]},
      "15":{"name":"大针蜂","types":["bug","poison"],"stats":[65,90,40,45,80,75],"sp":"sp:15","root":15,"reg":"kanto","rank":["bug:1","poison:1"],"moves":[[1,78],[6,79],[11,62],[15,81],[19,82],[24,10],[29,84],[33,86],[37,87],[42,25],[55,90]]},
      "16":{"name":"波波","types":["normal","flying"],"stats":[40,45,40,35,35,56],"sp":"sp:16","root":16,"reg":"kanto","rank":["normal:0","flying:0"],"moves":[[1,1],[9,73],[15,93],[20,94],[24,95],[29,97],[34,56],[45,99],[49,16],[65,21],[85,100]]},
      "17":{"name":"比比鸟","types":["normal","flying"],"stats":[63,60,55,50,50,71],"sp":"sp:17","root":17,"reg":"kanto","rank":["normal:1","flying:1"],"moves":[[1,1],[9,73],[15,93],[20,94],[25,95],[29,97],[33,56],[45,99],[49,16],[65,43],[85,21],[90,100]]},
      "18":{"name":"大比鸟","types":["normal","flying"],"stats":[83,80,75,70,70,101],"sp":"sp:18","root":18,"reg":"kanto","rank":["normal:1","flying:1"],"moves":[[1,1],[9,73],[15,93],[19,94],[24,95],[29,97],[45,99],[50,16],[65,43],[85,21],[89,100]]},
      "19":{"name":"小拉达","types":["normal"],"stats":[30,56,35,25,35,72],"sp":"sp:19","root":19,"reg":"kanto","rank":["normal:0"],"moves":[[1,1],[10,48],[15,101],[19,16],[24,102],[29,103],[48,21],[68,59]]},
      "20":{"name":"拉达","types":["normal"],"stats":[55,81,60,50,70,97],"sp":"sp:20","root":20,"reg":"kanto","rank":["normal:1"],"moves":[[1,1],[10,48],[15,101],[19,16],[24,102],[34,103],[54,21],[74,59]]},
      "21":{"name":"烈雀","types":["normal","flying"],"stats":[40,60,30,31,31,70],"sp":"sp:21","root":21,"reg":"kanto","rank":["normal:0","flying:0"],"moves":[[1,104],[8,84],[13,81],[18,105],[22,16],[36,106],[45,99],[65,21],[85,100]]},
      "22":{"name":"大嘴雀","types":["normal","flying"],"stats":[65,90,65,61,61,100],"sp":"sp:22","root":22,"reg":"kanto","rank":["normal:1","flying:1"],"moves":[[1,104],[8,84],[12,81],[17,105],[23,16],[41,106],[45,107],[50,99],[65,21],[85,100]]},
      "23":{"name":"阿柏蛇","types":["poison"],"stats":[35,60,44,40,54,55],"sp":"sp:23","root":23,"reg":"kanto","rank":["poison:0"],"moves":[[1,108],[6,78],[10,48],[14,109],[19,111],[24,25],[28,115],[33,116],[38,118],[53,121]]},
      "24":{"name":"阿柏怪","types":["poison"],"stats":[60,95,69,65,79,80],"sp":"sp:24","root":24,"reg":"kanto","rank":["poison:1"],"moves":[[1,108],[6,78],[11,48],[15,109],[19,102],[24,111],[29,25],[33,115],[38,116],[43,118],[53,121]]},
      "25":{"name":"皮卡丘","types":["electric"],"stats":[35,55,40,50,50,90],"sp":"sp:25","root":25,"reg":"kanto","rank":["electric:0"],"moves":[[1,123],[5,125],[10,127],[14,128],[18,130],[23,132],[28,133],[32,134],[36,135],[41,137],[46,93],[50,115],[54,138],[59,139],[64,140],[68,141],[72,142],[85,143]]},
      "26":{"name":"雷丘","types":["electric"],"stats":[60,90,55,90,80,110],"sp":"sp:26","root":26,"reg":"kanto","rank":["electric:1"],"moves":[[1,123],[5,138],[10,125],[15,139],[19,127],[23,128],[28,130],[33,132],[37,93],[41,115],[48,141],[65,142],[85,143]]},
      "27":{"name":"穿山鼠","types":["ground"],"stats":[50,75,85,20,30,40],"sp":"sp:27","root":27,"reg":"kanto","rank":["ground:0"],"moves":[[1,27],[5,78],[9,145],[14,146],[19,147],[23,47],[27,148],[32,36],[37,37],[41,150],[45,152],[50,153],[56,154]]},
      "28":{"name":"穿山王","types":["ground"],"stats":[75,100,110,45,55,65],"sp":"sp:28","root":28,"reg":"kanto","rank":["ground:1"],"moves":[[1,27],[6,78],[10,145],[14,146],[19,147],[24,47],[28,148],[32,36],[37,150],[42,107],[46,37],[50,155],[55,153],[65,154]]},
      "29":{"name":"尼多兰","types":["poison"],"stats":[55,47,52,40,40,41],"sp":"sp:29","root":29,"reg":"kanto","rank":["poison:0"],"moves":[[1,78],[6,1],[15,10],[19,36],[25,130],[30,103],[35,48],[39,25],[43,118],[50,102],[55,158]]},
      "30":{"name":"尼多娜","types":["poison"],"stats":[70,62,67,55,55,56],"sp":"sp:30","root":30,"reg":"kanto","rank":["poison:1"],"moves":[[1,78],[5,1],[15,36],[20,10],[27,103],[31,130],[36,25],[41,48],[50,118],[56,102],[71,158]]},
      "31":{"name":"尼多后","types":["poison","ground"],"stats":[90,92,87,75,85,76],"sp":"sp:31","root":31,"reg":"kanto","rank":["poison:1","ground:1"],"moves":[[1,78],[5,1],[15,159],[20,160],[25,161],[29,10],[34,36],[39,148],[43,162],[47,103],[52,130],[57,150],[61,152],[65,25],[70,48],[75,163],[79,118],[83,102],[88,154],[93,164]]},
      "32":{"name":"尼多朗","types":["poison"],"stats":[46,57,40,40,40,50],"sp":"sp:32","root":32,"reg":"kanto","rank":["poison:0"],"moves":[[1,78],[6,1],[10,104],[15,10],[20,81],[25,130],[30,166],[40,118],[45,19],[50,25],[55,158]]},
      "33":{"name":"尼多力诺","types":["poison"],"stats":[61,72,57,55,55,65],"sp":"sp:33","root":33,"reg":"kanto","rank":["poison:1"],"moves":[[1,78],[6,1],[10,104],[15,81],[20,10],[29,130],[36,166],[45,19],[50,118],[64,25],[71,158]]},
      "34":{"name":"尼多王","types":["poison","ground"],"stats":[81,102,77,85,75,85],"sp":"sp:34","root":34,"reg":"kanto","rank":["poison:1","ground:1"],"moves":[[1,78],[6,1],[11,104],[15,159],[19,160],[24,161],[29,81],[33,10],[37,148],[42,130],[47,150],[51,152],[55,25],[60,166],[65,163],[69,118],[74,154],[85,167],[89,168]]},
      "35":{"name":"皮皮","types":["fairy"],"stats":[70,45,48,60,65,35],"sp":"sp:35","root":35,"reg":"kanto","rank":["fairy:0"],"moves":[[1,169],[5,172],[10,175],[15,128],[19,179],[23,182],[28,185],[33,8],[37,187],[41,162],[46,190],[51,192],[55,193]]},
      "36":{"name":"皮可西","types":["fairy"],"stats":[95,70,73,95,90,60],"sp":"sp:36","root":36,"reg":"kanto","rank":["fairy:1"],"moves":[[1,169],[5,172],[9,175],[14,128],[19,179],[23,182],[27,185],[32,8],[37,187],[41,162],[46,190],[51,192],[55,193]]},
      "37":{"name":"六尾","types":["fire"],"stats":[38,41,40,50,65,65],"sp":"sp:37","root":37,"reg":"kanto","rank":["fire:0"],"moves":[[1,1],[6,28],[15,33],[19,34],[24,197],[29,199],[33,200],[38,202],[43,203],[47,204],[51,205],[56,207],[61,38],[65,208],[69,39],[74,40],[85,41]]},
      "38":{"name":"九尾","types":["fire"],"stats":[73,76,75,81,100,100],"sp":"sp:38","root":38,"reg":"kanto","rank":["fire:1"],"moves":[[1,1],[6,28],[15,33],[19,34],[24,197],[29,199],[33,200],[37,202],[42,203],[47,204],[51,205],[55,207],[60,38],[65,208],[69,39],[73,40],[85,41]]},
      "39":{"name":"胖丁","types":["normal","fairy"],"stats":[115,45,20,45,25,20],"sp":"sp:39","root":39,"reg":"kanto","rank":["normal:0","fairy:0"],"moves":[[1,169],[6,175],[11,210],[15,128],[19,182],[24,185],[29,145],[33,162],[37,187],[42,190],[47,153],[51,213],[55,214],[60,21],[80,59]]},
      "40":{"name":"胖可丁","types":["normal","fairy"],"stats":[140,70,45,85,50,45],"sp":"sp:40","root":40,"reg":"kanto","rank":["normal:1","fairy:1"],"moves":[[1,169],[5,175],[10,215],[15,214],[19,210],[23,128],[28,93],[33,145],[37,162],[41,187],[46,190],[51,216],[55,153],[59,213],[64,21],[76,59]]},
      "41":{"name":"超音蝠","types":["poison","flying"],"stats":[40,45,35,30,40,55],"sp":"sp:41","root":41,"reg":"kanto","rank":["poison:0","flying:0"],"moves":[[1,217],[5,64],[9,218],[14,220],[19,93],[23,222],[28,118],[33,48],[45,19],[49,99],[53,199],[58,223],[75,224]]},
      "42":{"name":"大嘴蝠","types":["poison","flying"],"stats":[75,80,70,65,75,90],"sp":"sp:42","root":42,"reg":"kanto","rank":["poison:1","flying:1"],"moves":[[1,217],[6,64],[10,218],[14,220],[19,93],[24,222],[28,118],[34,48],[39,102],[45,19],[49,99],[55,199],[65,223],[85,224]]},
      "43":{"name":"走路草","types":["grass","poison"],"stats":[45,50,55,75,65,30],"sp":"sp:43","root":43,"reg":"kanto","rank":["grass:0","poison:0"],"moves":[[1,217],[6,225],[12,226],[16,12],[20,8],[25,10],[30,67],[34,14],[39,17],[44,118],[48,193],[52,19],[65,26],[85,23]]},
      "44":{"name":"臭臭花","types":["grass","poison"],"stats":[60,65,70,85,75,40],"sp":"sp:44","root":44,"reg":"kanto","rank":["grass:1","poison:1"],"moves":[[1,217],[5,225],[12,226],[17,12],[21,8],[26,10],[31,67],[35,14],[39,17],[44,118],[49,193],[53,19],[65,26],[85,23]]},
      "45":{"name":"霸王花","types":["grass","poison"],"stats":[75,80,85,110,90,50],"sp":"sp:45","root":45,"reg":"kanto","rank":["grass:1","poison:1"],"moves":[[1,217],[5,225],[12,226],[17,12],[21,8],[25,10],[30,67],[35,24],[39,14],[43,17],[48,118],[53,193],[57,19],[61,229],[66,26],[85,23]]},
      "46":{"name":"派拉斯","types":["bug","grass"],"stats":[35,70,55,45,55,25],"sp":"sp:46","root":46,"reg":"kanto","rank":["bug:0","grass:0"],"moves":[[1,27],[5,14],[9,12],[14,67],[19,217],[23,226],[27,69],[32,230],[37,36],[41,146],[45,232],[50,223],[55,37],[59,233]]},
      "47":{"name":"派拉斯特","types":["bug","grass"],"stats":[60,95,80,60,80,30],"sp":"sp:47","root":47,"reg":"kanto","rank":["bug:1","grass:1"],"moves":[[1,27],[6,14],[10,12],[14,67],[19,217],[24,226],[28,69],[32,230],[37,36],[42,146],[46,232],[50,223],[55,37],[60,233]]},
      "48":{"name":"毛球","types":["bug","poison"],"stats":[60,55,50,40,55,45],"sp":"sp:48","root":48,"reg":"kanto","rank":["bug:0","poison:0"],"moves":[[1,69],[6,1],[11,64],[15,65],[19,12],[24,7],[29,10],[33,235],[37,62],[42,70],[47,67],[51,226],[55,77],[60,14],[64,236],[68,237],[73,238],[78,222],[82,19]]},
      "49":{"name":"摩鲁蛾","types":["bug","poison"],"stats":[70,65,60,90,75,90],"sp":"sp:49","root":49,"reg":"kanto","rank":["bug:1","poison:1"],"moves":[[1,1],[5,69],[10,64],[15,65],[19,12],[23,7],[28,76],[33,10],[37,70],[42,67],[47,226],[51,77],[55,14],[60,42],[65,19],[69,229],[73,239]]},
      "50":{"name":"地鼠","types":["ground"],"stats":[10,55,25,35,45,95],"sp":"sp:50","root":50,"reg":"kanto","rank":["ground:0"],"moves":[[1,27],[8,220],[12,159],[17,147],[22,36],[26,148],[31,240],[36,37],[40,150],[44,152],[52,154]]},
      "51":{"name":"三地鼠","types":["ground"],"stats":[35,100,50,50,70,120],"sp":"sp:51","root":51,"reg":"kanto","rank":["ground:1"],"moves":[[1,27],[8,220],[12,242],[17,159],[22,160],[26,147],[30,36],[35,148],[40,240],[44,37],[48,150],[53,152],[58,154]]},
      "52":{"name":"喵喵","types":["normal"],"stats":[40,45,35,40,40,90],"sp":"sp:52","root":52,"reg":"kanto","rank":["normal:0"],"moves":[[4,244],[9,27],[13,245],[17,101],[22,93],[27,48],[31,36],[35,56],[40,216],[45,214],[49,162],[53,16],[58,248],[69,21],[85,59]]},
      "53":{"name":"猫老大","types":["normal"],"stats":[65,70,60,65,65,115],"sp":"sp:53","root":53,"reg":"kanto","rank":["normal:1"],"moves":[[4,244],[9,27],[14,245],[18,101],[22,93],[27,48],[32,249],[36,56],[40,216],[45,162],[50,16],[54,248],[58,214],[74,21],[85,59]]},
      "54":{"name":"可达鸭","types":["water"],"stats":[50,52,48,65,50,55],"sp":"sp:54","root":54,"reg":"kanto","rank":["water:0"],"moves":[[1,27],[5,45],[10,65],[15,36],[19,50],[23,52],[28,238],[33,54],[37,70],[41,254],[46,255],[56,57]]},
      "55":{"name":"哥达鸭","types":["water"],"stats":[80,82,78,95,80,85],"sp":"sp:55","root":55,"reg":"kanto","rank":["water:1"],"moves":[[1,27],[5,45],[9,65],[14,36],[19,50],[23,52],[27,238],[32,54],[37,254],[41,255],[56,57]]},
      "56":{"name":"猴怪","types":["fighting"],"stats":[40,80,35,35,45,70],"sp":"sp:56","root":56,"reg":"kanto","rank":["fighting:0"],"moves":[[1,27],[6,210],[10,159],[14,256],[19,82],[24,257],[28,258],[32,260],[37,84],[41,86],[45,150],[60,262],[80,168],[85,263],[89,90],[94,59]]},
      "57":{"name":"火暴猴","types":["fighting"],"stats":[65,105,60,60,70,95],"sp":"sp:57","root":57,"reg":"kanto","rank":["fighting:1"],"moves":[[1,264],[6,27],[11,210],[15,159],[19,256],[24,82],[28,257],[32,258],[37,260],[42,84],[46,86],[50,265],[55,150],[65,262],[85,168],[89,263],[94,90],[99,59]]},
      "58":{"name":"卡蒂狗","types":["fire"],"stats":[55,70,45,70,50,60],"sp":"sp:58","root":58,"reg":"kanto","rank":["fire:0"],"moves":[[1,28],[8,48],[13,268],[24,269],[28,208],[33,260],[38,102],[42,16],[48,214],[53,270],[72,90],[85,271],[89,41]]},
      "59":{"name":"风速狗","types":["fire"],"stats":[90,110,80,100,80,95],"sp":"sp:59","root":59,"reg":"kanto","rank":["fire:1"],"moves":[[1,28],[5,38],[10,48],[24,208],[28,260],[32,272],[37,102],[42,16],[48,214],[52,270],[72,90],[85,41],[89,271]]},
      "60":{"name":"蚊香蝌蚪","types":["water"],"stats":[40,50,40,40,40,90],"sp":"sp:60","root":60,"reg":"kanto","rank":["water:0"],"moves":[[1,45],[5,273],[9,169],[14,161],[19,274],[23,50],[27,179],[32,52],[37,256],[41,275],[45,162],[50,187],[55,158],[59,57],[76,21]]},
      "61":{"name":"蚊香君","types":["water"],"stats":[65,65,65,50,50,90],"sp":"sp:61","root":61,"reg":"kanto","rank":["water:1"],"moves":[[1,45],[6,273],[10,169],[14,161],[19,274],[24,50],[28,179],[32,52],[37,256],[42,275],[46,162],[50,187],[55,158],[59,277],[65,21]]},
      "62":{"name":"蚊香泳士","types":["water","fighting"],"stats":[90,95,95,70,90,70],"sp":"sp:62","root":62,"reg":"kanto","rank":["water:1","fighting:1"],"moves":[[1,45],[6,273],[11,169],[15,161],[19,274],[24,50],[29,52],[33,179],[37,256],[42,275],[46,162],[50,187],[55,158],[60,277],[65,279],[85,164],[90,21]]},
      "63":{"name":"凯西","types":["psychic"],"stats":[25,20,15,105,55,90],"sp":"sp:63","root":63,"reg":"kanto","rank":["psychic:0"],"moves":[[15,281],[30,282],[45,239]]},
      "64":{"name":"勇基拉","types":["psychic"],"stats":[40,35,30,120,70,105],"sp":"sp:64","root":64,"reg":"kanto","rank":["psychic:1"],"moves":[[1,65],[5,70],[15,281],[20,287],[30,282],[35,239],[55,295]]},
      "65":{"name":"胡地","types":["psychic"],"stats":[55,50,45,135,95,120],"sp":"sp:65","root":65,"reg":"kanto","rank":["psychic:2"],"moves":[[1,65],[5,70],[15,281],[20,287],[30,282],[35,239],[55,295]]},
      "66":{"name":"腕力","types":["fighting"],"stats":[70,80,50,35,35,35],"sp":"sp:66","root":66,"reg":"kanto","rank":["fighting:0"],"moves":[[1,256],[8,296],[12,258],[16,297],[21,298],[26,299],[30,300],[34,301],[40,257],[60,279],[80,164],[85,21]]},
      "67":{"name":"豪力","types":["fighting"],"stats":[80,100,70,50,60,45],"sp":"sp:67","root":67,"reg":"kanto","rank":["fighting:1"],"moves":[[1,256],[8,296],[13,258],[17,297],[21,298],[26,299],[31,300],[36,301],[48,257],[65,279],[85,21],[89,164]]},
      "68":{"name":"怪力","types":["fighting"],"stats":[90,130,80,65,85,55],"sp":"sp:68","root":68,"reg":"kanto","rank":["fighting:1"],"moves":[[1,256],[8,296],[13,258],[18,297],[22,298],[26,299],[31,300],[36,301],[48,257],[65,279],[85,21],[89,164]]},
      "69":{"name":"喇叭芽","types":["grass","poison"],"stats":[50,75,35,70,30,40],"sp":"sp:69","root":69,"reg":"kanto","rank":["grass:0","poison:0"],"moves":[[1,3],[11,108],[15,14],[20,7],[25,303],[29,304],[33,8],[38,10],[42,12],[46,67],[51,297],[56,17],[60,233],[64,15],[69,25],[74,19],[78,306],[82,229],[87,115],[92,20],[96,23]]},
      "70":{"name":"口呆花","types":["grass","poison"],"stats":[65,90,50,85,45,55],"sp":"sp:70","root":70,"reg":"kanto","rank":["grass:1","poison:1"],"moves":[[1,3],[11,108],[15,14],[19,7],[24,303],[28,304],[32,8],[37,10],[42,12],[46,67],[50,297],[55,17],[60,233],[64,15],[68,19],[73,306],[78,229],[82,115],[86,20],[91,23]]},
      "71":{"name":"大食花","types":["grass","poison"],"stats":[80,105,65,100,70,70],"sp":"sp:71","root":71,"reg":"kanto","rank":["grass:1","poison:1"],"moves":[[1,3],[11,108],[15,14],[19,7],[24,303],[29,304],[33,8],[37,10],[42,12],[47,67],[51,297],[55,17],[60,233],[65,25],[69,15],[73,307],[78,19],[83,229],[87,115],[91,20],[96,23]]},
      "72":{"name":"玛瑙水母","types":["water","poison"],"stats":[40,40,35,50,100,70],"sp":"sp:72","root":72,"reg":"kanto","rank":["water:0","poison:0"],"moves":[[1,78],[6,45],[11,308],[15,225],[19,108],[24,64],[29,274],[33,311],[37,10],[42,203],[47,254],[51,255],[55,229],[64,57],[84,121]]},
      "73":{"name":"毒刺水母","types":["water","poison"],"stats":[80,70,65,80,120,100],"sp":"sp:73","root":73,"reg":"kanto","rank":["water:1","poison:1"],"moves":[[1,78],[5,45],[10,308],[15,225],[19,108],[23,64],[28,274],[33,311],[37,10],[41,203],[46,254],[51,25],[55,255],[59,229],[65,57],[85,121]]},
      "74":{"name":"小拳石","types":["rock","ground"],"stats":[40,80,100,30,30,20],"sp":"sp:74","root":74,"reg":"kanto","rank":["rock:0","ground:0"],"moves":[[1,1],[10,145],[14,148],[19,147],[24,314],[28,16],[32,316],[37,150],[42,317],[46,152],[50,154],[65,318],[85,21]]},
      "75":{"name":"隆隆石","types":["rock","ground"],"stats":[55,95,115,45,45,35],"sp":"sp:75","root":75,"reg":"kanto","rank":["rock:1","ground:1"],"moves":[[1,1],[10,145],[14,148],[18,147],[23,314],[28,16],[32,316],[36,150],[41,152],[45,317],[54,154],[65,318],[85,21]]},
      "76":{"name":"隆隆岩","types":["rock","ground"],"stats":[80,120,130,55,65,45],"sp":"sp:76","root":76,"reg":"kanto","rank":["rock:1","ground:1"],"moves":[[1,1],[10,145],[15,321],[19,147],[23,314],[28,16],[32,148],[36,316],[41,150],[46,152],[50,317],[54,322],[65,154],[70,318],[85,21]]},
      "77":{"name":"小火马","types":["fire"],"stats":[50,85,55,65,65,90],"sp":"sp:77","root":77,"reg":"kanto","rank":["fire:0"],"moves":[[1,1],[10,28],[15,33],[19,130],[25,268],[30,323],[41,16],[45,324],[65,39],[70,40],[85,271]]},
      "78":{"name":"烈焰马","types":["fire"],"stats":[65,100,70,80,80,105],"sp":"sp:78","root":78,"reg":"kanto","rank":["fire:1"],"moves":[[1,1],[10,28],[15,33],[20,130],[24,81],[28,268],[33,323],[40,325],[44,16],[48,324],[65,39],[70,40],[85,271]]},
      "79":{"name":"呆呆兽","types":["water","psychic"],"stats":[90,65,65,40,40,15],"sp":"sp:79","root":79,"reg":"kanto","rank":["water:0","psychic:0"],"moves":[[1,1],[6,45],[12,65],[17,274],[22,70],[26,52],[30,56],[35,238],[40,255],[44,275],[48,277]]},
      "80":{"name":"呆壳兽","types":["water","psychic"],"stats":[95,75,110,100,80,30],"sp":"sp:80","root":80,"reg":"kanto","rank":["water:1","psychic:1"],"moves":[[1,1],[6,45],[12,65],[16,274],[21,70],[26,52],[30,56],[34,330],[39,282],[44,255],[48,239],[56,57],[76,295]]},
      "81":{"name":"小磁怪","types":["electric","steel"],"stats":[25,35,70,95,55,45],"sp":"sp:81","root":81,"reg":"kanto","rank":["electric:0","steel:0"],"moves":[[1,1],[6,123],[11,64],[15,125],[19,331],[24,132],[29,333],[33,153],[37,334],[42,139],[47,60],[51,93],[58,142],[78,143]]},
      "82":{"name":"三合一磁怪","types":["electric","steel"],"stats":[50,60,95,120,70,70],"sp":"sp:82","root":82,"reg":"kanto","rank":["electric:1","steel:1"],"moves":[[1,1],[5,123],[10,64],[15,125],[19,331],[23,132],[28,333],[33,153],[37,334],[42,139],[47,60],[51,93],[55,242],[63,142],[83,143]]},
      "83":{"name":"大葱鸭","types":["normal","flying"],"stats":[52,90,55,58,62,60],"sp":"sp:83","root":83,"reg":"kanto","rank":["normal:0","flying:0"],"moves":[[1,244],[5,104],[9,127],[14,25],[18,146],[22,6],[27,101],[32,338],[36,94],[40,297],[45,56],[50,248],[54,162],[58,16],[63,307],[75,224],[85,21],[89,59],[94,100]]},
      "84":{"name":"嘟嘟","types":["normal","flying"],"stats":[35,85,45,35,35,75],"sp":"sp:84","root":84,"reg":"kanto","rank":["normal:0","flying:0"],"moves":[[1,104],[5,127],[9,81],[14,94],[19,82],[23,339],[36,106],[41,237],[46,99],[65,341],[85,168],[90,224],[95,59],[99,100]]},
      "85":{"name":"嘟嘟利","types":["normal","flying"],"stats":[60,110,70,60,60,110],"sp":"sp:85","root":85,"reg":"kanto","rank":["normal:1","flying:1"],"moves":[[1,104],[6,127],[10,242],[14,81],[19,82],[24,94],[28,339],[38,106],[43,237],[48,99],[65,341],[85,168],[90,224],[95,59],[99,100]]},
      "86":{"name":"小海狮","types":["water"],"stats":[65,45,55,45,70,45],"sp":"sp:86","root":86,"reg":"kanto","rank":["water:0"],"moves":[[1,56],[7,45],[12,342],[16,274],[20,50],[25,52],[30,344],[34,275],[38,16],[43,54],[48,345],[65,57],[85,21]]},
      "87":{"name":"白海狮","types":["water","ice"],"stats":[90,70,80,70,95,70],"sp":"sp:87","root":87,"reg":"kanto","rank":["water:1","ice:1"],"moves":[[1,56],[7,45],[12,348],[17,342],[21,274],[25,349],[30,50],[35,52],[39,344],[43,351],[48,275],[53,352],[57,16],[62,54],[67,345],[71,353],[75,57],[85,354],[90,21]]},
      "88":{"name":"臭泥","types":["poison"],"stats":[80,80,50,40,50,25],"sp":"sp:88","root":88,"reg":"kanto","rank":["poison:0"],"moves":[[1,169],[5,355],[9,159],[15,356],[20,161],[24,116],[28,357],[33,118],[38,19],[42,25],[50,121]]},
      "89":{"name":"臭臭泥","types":["poison"],"stats":[105,105,75,65,100,50],"sp":"sp:89","root":89,"reg":"kanto","rank":["poison:1"],"moves":[[1,169],[6,355],[10,159],[15,356],[20,161],[25,116],[29,357],[34,118],[39,19],[43,25],[50,121]]},
      "90":{"name":"大舌贝","types":["water"],"stats":[30,65,100,45,25,40],"sp":"sp:90","root":90,"reg":"kanto","rank":["water:1"],"moves":[[1,45],[6,1],[11,360],[15,351],[20,274],[25,50],[29,52],[33,64],[38,275],[45,277]]},
      "91":{"name":"刺甲贝","types":["water","ice"],"stats":[50,95,180,85,45,70],"sp":"sp:91","root":91,"reg":"kanto","rank":["water:2","ice:2"],"moves":[[1,45],[6,1],[11,361],[15,362],[19,360],[24,64],[29,344],[33,351],[37,352],[42,275],[47,345],[51,277],[55,364],[65,353],[70,57]]},
      "92":{"name":"鬼斯","types":["ghost","poison"],"stats":[30,35,30,100,35,80],"sp":"sp:92","root":92,"reg":"kanto","rank":["ghost:0","poison:0"],"moves":[[1,365],[5,366],[10,199],[15,273],[19,355],[23,197],[28,202],[33,7],[37,10],[41,118],[46,203],[51,287],[55,240],[59,369],[64,370],[69,19],[73,229]]},
      "93":{"name":"鬼斯通","types":["ghost","poison"],"stats":[45,50,45,115,55,95],"sp":"sp:93","root":93,"reg":"kanto","rank":["ghost:1","poison:1"],"moves":[[1,365],[5,366],[9,199],[14,273],[19,355],[23,197],[27,372],[32,202],[37,7],[41,10],[45,118],[50,203],[55,287],[59,240],[64,369],[69,19],[73,229],[77,370]]},
      "94":{"name":"耿鬼","types":["ghost","poison"],"stats":[60,65,60,130,75,110],"sp":"sp:94","root":94,"reg":"kanto","rank":["ghost:2","poison:2"],"moves":[[1,365],[6,366],[10,199],[14,273],[19,355],[24,197],[28,372],[32,202],[37,7],[42,10],[46,118],[51,203],[56,287],[60,240],[64,369],[69,19],[74,229],[78,370]]},
      "95":{"name":"大岩蛇","types":["rock","ground"],"stats":[35,45,160,30,45,70],"sp":"sp:95","root":95,"reg":"kanto","rank":["rock:0","ground:0"],"moves":[[1,373],[6,1],[11,374],[15,314],[19,30],[24,159],[29,148],[33,153],[38,316],[43,150],[47,317],[51,107],[56,115],[61,154],[65,141],[69,318],[85,21]]},
      "96":{"name":"催眠貘","types":["psychic"],"stats":[60,48,45,43,90,42],"sp":"sp:96","root":96,"reg":"kanto","rank":["psychic:0"],"moves":[[1,169],[5,273],[10,65],[15,56],[19,355],[24,70],[29,187],[33,238],[37,239],[57,295]]},
      "97":{"name":"引梦貘人","types":["psychic"],"stats":[85,73,70,73,115,67],"sp":"sp:97","root":97,"reg":"kanto","rank":["psychic:1"],"moves":[[1,169],[5,273],[10,65],[15,56],[19,355],[23,70],[29,187],[34,238],[42,239],[62,295]]},
      "98":{"name":"大钳蟹","types":["water"],"stats":[30,105,90,25,25,50],"sp":"sp:98","root":98,"reg":"kanto","rank":["water:0"],"moves":[[1,45],[5,377],[9,32],[14,161],[19,50],[23,311],[27,323],[32,378],[37,379],[41,115],[56,381]]},
      "99":{"name":"巨钳蟹","types":["water"],"stats":[55,130,115,50,50,75],"sp":"sp:99","root":99,"reg":"kanto","rank":["water:1"],"moves":[[1,45],[6,377],[10,32],[14,161],[19,50],[24,311],[28,323],[32,379],[37,378],[42,115],[62,381]]},
      "100":{"name":"霹雳电球","types":["electric"],"stats":[40,30,50,55,55,100],"sp":"sp:100","root":100,"reg":"kanto","rank":["electric:0"],"moves":[[1,1],[6,123],[11,333],[15,145],[19,134],[24,135],[29,93],[33,132],[37,384],[42,139],[47,153],[65,142],[85,143]]},
      "101":{"name":"顽皮雷弹","types":["electric"],"stats":[60,50,70,80,80,150],"sp":"sp:101","root":101,"reg":"kanto","rank":["electric:1"],"moves":[[1,1],[5,123],[10,333],[15,137],[19,145],[23,134],[28,135],[33,93],[37,132],[42,384],[47,139],[51,153],[65,142],[85,143]]},
      "102":{"name":"蛋蛋","types":["grass","psychic"],"stats":[60,40,80,60,45,40],"sp":"sp:102","root":102,"reg":"kanto","rank":["grass:0","psychic:0"],"moves":[[1,217],[5,386],[9,273],[15,172],[20,226],[24,281],[29,230],[34,67],[38,12],[42,65],[47,14],[52,70],[56,233],[60,330],[65,282],[70,17],[74,387],[78,306],[83,239],[88,22],[92,23]]},
      "103":{"name":"椰蛋树","types":["grass","psychic"],"stats":[95,95,85,125,75,55],"sp":"sp:103","root":103,"reg":"kanto","rank":["grass:1","psychic:1"],"moves":[[1,217],[5,386],[9,273],[15,172],[19,226],[23,281],[27,230],[31,70],[35,67],[39,12],[43,14],[47,323],[51,233],[55,17],[59,330],[63,282],[67,239],[71,306],[75,388],[79,387],[85,389],[89,295],[93,22],[97,23]]},
      "104":{"name":"卡拉卡拉","types":["ground"],"stats":[50,50,95,40,50,35],"sp":"sp:104","root":104,"reg":"kanto","rank":["ground:0"],"moves":[[1,159],[8,390],[12,391],[16,56],[21,357],[26,150],[30,392],[34,152],[50,393],[70,168]]},
      "105":{"name":"嘎啦嘎啦","types":["ground"],"stats":[60,80,110,50,80,45],"sp":"sp:105","root":105,"reg":"kanto","rank":["ground:1"],"moves":[[1,159],[8,390],[13,391],[17,56],[21,357],[26,150],[31,152],[50,393],[70,168]]},
      "106":{"name":"飞腿郎","types":["fighting"],"stats":[50,120,53,35,110,87],"sp":"sp:106","root":106,"reg":"kanto","rank":["fighting:2"],"moves":[[1,1],[5,130],[10,256],[15,258],[19,240],[24,396],[29,397],[40,270],[44,298],[60,341],[80,398],[85,263],[89,399]]},
      "107":{"name":"快拳郎","types":["fighting"],"stats":[50,105,79,35,110,76],"sp":"sp:107","root":107,"reg":"kanto","rank":["fighting:2"],"moves":[[1,1],[5,400],[11,82],[16,402],[21,256],[25,258],[29,403],[34,404],[39,405],[43,138],[48,407],[53,408],[57,298],[61,299],[66,409],[71,263]]},
      "108":{"name":"大舌头","types":["normal"],"stats":[90,55,75,60,75,30],"sp":"sp:108","root":108,"reg":"kanto","rank":["normal:1"],"moves":[[1,365],[6,145],[10,225],[14,64],[19,264],[24,101],[28,411],[33,323],[38,56],[42,409],[46,297],[56,168],[76,20],[85,59]]},
      "109":{"name":"瓦斯弹","types":["poison"],"stats":[40,65,95,60,45,35],"sp":"sp:109","root":109,"reg":"kanto","rank":["poison:0"],"moves":[[1,1],[6,355],[11,366],[15,414],[20,10],[25,84],[29,153],[33,19],[38,118],[45,229],[65,121]]},
      "110":{"name":"双弹瓦斯","types":["poison"],"stats":[65,90,120,85,70,60],"sp":"sp:110","root":110,"reg":"kanto","rank":["poison:1"],"moves":[[1,1],[6,355],[11,366],[15,339],[19,414],[24,10],[29,84],[33,153],[37,19],[42,118],[47,229],[65,121]]},
      "111":{"name":"独角犀牛","types":["ground","rock"],"stats":[80,85,95,30,30,25],"sp":"sp:111","root":111,"reg":"kanto","rank":["ground:1","rock:1"],"moves":[[1,1],[5,415],[10,81],[15,148],[19,314],[23,166],[28,416],[33,150],[37,317],[41,152],[46,16],[60,154],[65,318],[85,167]]},
      "112":{"name":"钻角犀兽","types":["ground","rock"],"stats":[105,130,120,45,45,40],"sp":"sp:112","root":112,"reg":"kanto","rank":["ground:1","rock:1"],"moves":[[1,1],[5,415],[9,81],[14,148],[19,314],[23,166],[27,416],[32,150],[37,317],[41,152],[45,16],[60,417],[65,154],[69,318],[85,167]]},
      "113":{"name":"吉利蛋","types":["normal"],"stats":[250,5,5,35,105,50],"sp":"sp:113","root":113,"reg":"kanto","rank":["normal:2"],"moves":[[1,169],[6,210],[10,182],[14,128],[19,215],[24,411],[28,175],[32,357],[37,216],[45,387]]},
      "114":{"name":"蔓藤怪","types":["grass"],"stats":[65,55,115,100,40,60],"sp":"sp:114","root":114,"reg":"kanto","rank":["grass:0"],"moves":[[1,373],[6,217],[11,67],[15,65],[19,226],[24,230],[29,12],[33,420],[37,297],[42,17],[46,14],[50,115],[55,306],[65,22],[85,23]]},
      "115":{"name":"袋兽","types":["normal"],"stats":[105,95,80,40,80,90],"sp":"sp:115","root":115,"reg":"kanto","rank":["normal:1"],"moves":[[1,169],[5,402],[12,48],[17,323],[24,56],[28,240],[33,409],[37,102],[44,270],[49,162],[54,16],[65,90],[85,398],[90,59]]},
      "116":{"name":"墨海马","types":["water"],"stats":[30,40,70,70,25,60],"sp":"sp:116","root":116,"reg":"kanto","rank":["water:0"],"moves":[[1,45],[10,95],[15,274],[20,311],[24,30],[30,254],[40,423],[60,57]]},
      "117":{"name":"海刺龙","types":["water"],"stats":[55,65,95,95,45,85],"sp":"sp:117","root":117,"reg":"kanto","rank":["water:1"],"moves":[[1,45],[10,95],[15,274],[20,311],[25,30],[30,254],[44,423],[64,57]]},
      "118":{"name":"角金鱼","types":["water"],"stats":[45,67,60,35,50,63],"sp":"sp:118","root":118,"reg":"kanto","rank":["water:0"],"moves":[[1,104],[6,64],[10,50],[14,127],[19,52],[24,166],[30,378],[34,379],[50,167]]},
      "119":{"name":"金鱼王","types":["water"],"stats":[80,92,65,65,80,68],"sp":"sp:119","root":119,"reg":"kanto","rank":["water:1"],"moves":[[1,104],[6,64],[11,127],[15,50],[19,52],[24,166],[30,378],[34,379],[50,167]]},
      "120":{"name":"海星星","types":["water"],"stats":[30,45,55,70,55,85],"sp":"sp:120","root":120,"reg":"kanto","rank":["water:0"],"moves":[[1,1],[5,45],[10,281],[15,199],[19,47],[23,50],[28,93],[33,153],[37,70],[41,52],[46,254],[50,249],[54,239],[59,255],[64,57]]},
      "121":{"name":"宝石海星","types":["water","psychic"],"stats":[60,75,85,100,85,115],"sp":"sp:121","root":121,"reg":"kanto","rank":["water:1","psychic:1"],"moves":[[1,1],[5,45],[9,281],[14,199],[19,47],[23,50],[27,52],[32,93],[36,153],[40,70],[45,282],[50,254],[54,249],[58,239],[63,255],[68,57]]},
      "122":{"name":"魔墙人偶","types":["psychic","fairy"],"stats":[40,45,65,100,120,90],"sp":"sp:122","root":122,"reg":"kanto","rank":["psychic:1","fairy:1"],"moves":[[1,169],[11,179],[15,65],[22,8],[28,70],[32,282],[40,240],[45,190],[50,239],[68,295]]},
      "123":{"name":"飞天螳螂","types":["bug","flying"],"stats":[70,110,80,55,80,105],"sp":"sp:123","root":123,"reg":"kanto","rank":["bug:2","flying:2"],"moves":[[1,432],[6,127],[10,146],[14,82],[19,218],[24,235],[28,62],[32,339],[37,86],[42,237],[46,433],[50,248]]},
      "124":{"name":"迷唇姐","types":["ice","psychic"],"stats":[65,50,35,115,95,95],"sp":"sp:124","root":124,"reg":"kanto","rank":["ice:2","psychic:2"],"moves":[[1,365],[6,169],[11,434],[15,65],[19,342],[24,436],[29,210],[33,175],[37,162],[42,282],[47,187],[51,239],[55,128],[60,438],[65,345],[69,353],[85,168],[90,295]]},
      "125":{"name":"电击兽","types":["electric"],"stats":[65,83,57,95,85,105],"sp":"sp:125","root":125,"reg":"kanto","rank":["electric:2"],"moves":[[1,127],[5,123],[12,93],[17,133],[21,134],[25,132],[30,135],[35,125],[39,138],[43,384],[48,439],[53,256],[57,139],[64,440],[69,142],[85,143]]},
      "126":{"name":"鸭嘴火兽","types":["fire"],"stats":[65,95,57,100,85,93],"sp":"sp:126","root":126,"reg":"kanto","rank":["fire:2"],"moves":[[1,366],[5,28],[12,414],[17,200],[22,33],[26,34],[30,199],[35,204],[40,404],[44,441],[48,256],[53,208],[64,443],[68,40],[85,271],[90,41]]},
      "127":{"name":"凯罗斯","types":["bug"],"stats":[65,125,100,55,70,85],"sp":"sp:127","root":127,"reg":"kanto","rank":["bug:2"],"moves":[[1,377],[12,257],[16,146],[20,62],[25,298],[30,339],[34,87],[38,300],[44,299],[64,168],[84,164]]},
      "128":{"name":"肯泰罗","types":["normal"],"stats":[75,100,95,40,70,110],"sp":"sp:128","root":128,"reg":"kanto","rank":["normal:1"],"moves":[[1,1],[10,197],[15,84],[20,166],[30,56],[35,238],[39,300],[43,445],[55,440],[75,168],[85,90]]},
      "129":{"name":"鲤鱼王","types":["water"],"stats":[20,10,55,15,20,80],"sp":"sp:129","root":129,"reg":"kanto","rank":["water:0"],"moves":[[15,1],[25,378],[45,57]]},
      "130":{"name":"暴鲤龙","types":["water","flying"],"stats":[95,125,79,60,100,81],"sp":"sp:130","root":130,"reg":"kanto","rank":["water:2","flying:2"],"moves":[[4,446],[8,447],[13,448],[18,311],[22,1],[26,48],[31,275],[36,102],[40,378],[44,449],[49,54],[54,324],[58,443],[72,90],[85,168]]},
      "131":{"name":"拉普拉斯","types":["water","ice"],"stats":[130,85,80,85,95,60],"sp":"sp:131","root":131,"reg":"kanto","rank":["water:2","ice:2"],"moves":[[1,45],[5,175],[15,274],[20,342],[25,349],[29,52],[33,199],[38,351],[43,275],[47,162],[51,345],[56,255],[61,423],[65,57],[69,353]]},
      "132":{"name":"百变怪","types":["normal"],"stats":[48,48,48,48,48,48],"sp":"sp:132","root":132,"reg":"kanto","rank":["normal:2"],"moves":[]},
      "133":{"name":"伊布","types":["normal"],"stats":[55,55,50,45,65,55],"sp":"sp:133","root":133,"reg":"kanto","rank":["normal:1"],"moves":[[1,1],[6,210],[11,130],[25,48],[30,56],[40,16],[60,21],[80,59]]},
      "134":{"name":"水伊布","types":["water"],"stats":[130,65,60,110,95,65],"sp":"sp:134","root":134,"reg":"kanto","rank":["water:2"],"moves":[[1,1],[5,210],[10,130],[15,45],[19,274],[23,52],[28,93],[32,48],[36,344],[41,254],[46,453],[60,57],[80,21],[85,59]]},
      "135":{"name":"雷伊布","types":["electric"],"stats":[65,65,60,110,95,130],"sp":"sp:135","root":135,"reg":"kanto","rank":["electric:2"],"moves":[[1,1],[5,210],[10,123],[15,133],[19,134],[23,135],[28,93],[33,125],[37,130],[41,48],[46,384],[51,454],[55,439],[59,139],[65,142],[85,21],[89,59],[93,143]]},
      "136":{"name":"火伊布","types":["fire"],"stats":[65,130,60,95,110,65],"sp":"sp:136","root":136,"reg":"kanto","rank":["fire:2"],"moves":[[1,1],[5,210],[10,28],[15,130],[20,33],[24,366],[28,48],[33,269],[38,56],[42,455],[46,16],[60,40],[80,271],[85,21],[89,59]]},
      "137":{"name":"多边兽","types":["normal"],"stats":[65,60,70,85,75,40],"sp":"sp:137","root":137,"reg":"kanto","rank":["normal:2"],"moves":[[1,1],[15,123],[19,93],[23,70],[28,125],[33,348],[37,216],[41,439],[46,443],[60,21],[80,143]]},
      "138":{"name":"菊石兽","types":["rock","water"],"stats":[35,40,100,90,55,35],"sp":"sp:138","root":138,"reg":"kanto","rank":["rock:2","water:2"],"moves":[[1,373],[6,145],[15,415],[19,314],[23,45],[28,50],[33,52],[37,48],[41,161],[46,420],[51,254],[55,166],[59,453],[65,57]]},
      "139":{"name":"多刺菊石兽","types":["rock","water"],"stats":[70,60,125,115,70,55],"sp":"sp:139","root":139,"reg":"kanto","rank":["rock:2","water:2"],"moves":[[1,373],[5,145],[15,415],[20,314],[24,45],[28,50],[33,52],[38,362],[42,48],[46,161],[51,102],[56,420],[60,254],[65,166],[70,453],[74,57]]},
      "140":{"name":"化石盔","types":["rock","water"],"stats":[30,80,90,55,45,55],"sp":"sp:140","root":140,"reg":"kanto","rank":["rock:2","water:2"],"moves":[[1,217],[5,27],[15,145],[20,460],[25,50],[29,52],[33,415],[38,314],[43,161],[47,317],[52,275],[57,226],[61,37],[65,223],[70,277],[75,318]]},
      "141":{"name":"镰刀盔","types":["rock","water"],"stats":[60,115,105,65,70,80],"sp":"sp:141","root":141,"reg":"kanto","rank":["rock:2","water:2"],"moves":[[1,217],[6,27],[10,37],[15,145],[20,50],[24,52],[28,460],[33,415],[38,314],[42,161],[46,317],[51,275],[56,226],[60,223],[64,277],[70,318],[75,248]]},
      "142":{"name":"化石翼龙","types":["rock","flying"],"stats":[80,105,65,60,75,130],"sp":"sp:142","root":142,"reg":"kanto","rank":["rock:2","flying:2"],"moves":[[1,420],[6,48],[10,461],[14,447],[19,269],[24,64],[28,218],[32,415],[37,314],[42,316],[46,317],[50,102],[55,462],[60,16],[64,99],[68,443],[73,440],[78,318],[85,100]]},
      "143":{"name":"卡比兽","types":["normal"],"stats":[160,110,65,65,110,30],"sp":"sp:143","root":143,"reg":"kanto","rank":["normal:2"],"moves":[[1,365],[6,1],[11,378],[15,357],[19,210],[24,48],[29,416],[33,102],[37,162],[42,322],[47,145],[51,163],[55,16],[60,440],[65,417],[85,21],[89,164]]},
      "144":{"name":"急冻鸟","types":["ice","flying"],"stats":[90,85,100,95,125,85],"lg":true,"sp":"sp:144","root":144,"reg":"kanto","rank":["ice:3","flying:3"],"moves":[[1,73],[5,434],[15,342],[20,467],[24,436],[28,420],[33,351],[38,352],[42,42],[46,99],[51,345],[65,43],[69,353],[85,100]]},
      "145":{"name":"闪电鸟","types":["electric","flying"],"stats":[90,90,85,125,90,100],"lg":true,"sp":"sp:145","root":145,"reg":"kanto","rank":["electric:3","flying:3"],"moves":[[1,104],[5,125],[9,123],[15,94],[20,133],[24,467],[28,135],[33,420],[38,384],[42,139],[46,99],[65,142],[70,43],[85,143]]},
      "146":{"name":"火焰鸟","types":["fire","flying"],"stats":[90,100,90,125,85,90],"lg":true,"sp":"sp:146","root":146,"reg":"kanto","rank":["fire:3","flying:3"],"moves":[[1,73],[6,28],[15,218],[19,467],[25,420],[30,34],[34,433],[38,469],[43,207],[48,38],[52,42],[57,208],[65,43],[85,100],[89,22],[94,41]]},
      "147":{"name":"迷你龙","types":["dragon"],"stats":[41,64,45,50,50,50],"sp":"sp:147","root":147,"reg":"kanto","rank":["dragon:2"],"moves":[[1,108],[6,95],[11,125],[15,448],[19,449],[25,115],[30,470],[34,54],[51,443],[65,471],[85,90]]},
      "148":{"name":"哈克龙","types":["dragon"],"stats":[61,84,65,70,70,70],"sp":"sp:148","root":148,"reg":"kanto","rank":["dragon:2"],"moves":[[1,108],[5,95],[10,125],[15,448],[19,449],[25,115],[30,470],[34,54],[53,471],[73,443],[85,90]]},
      "149":{"name":"快龙","types":["dragon","flying"],"stats":[91,134,95,100,100,80],"sp":"sp:149","root":149,"reg":"kanto","rank":["dragon:2","flying:2"],"moves":[[1,108],[5,95],[10,125],[15,448],[19,449],[25,115],[30,470],[35,472],[39,54],[45,43],[65,99],[70,471],[80,443],[85,90]]},
      "150":{"name":"超梦","types":["psychic"],"stats":[106,110,90,154,90,130],"lg":true,"sp":"sp:150","root":150,"reg":"kanto","rank":["psychic:3"],"moves":[[1,65],[5,93],[9,199],[14,420],[22,70],[30,330],[34,282],[40,473],[48,239],[68,474],[88,295]]},
      "151":{"name":"梦幻","types":["psychic"],"stats":[100,100,100,100,100,100],"lg":true,"sp":"sp:151","root":151,"reg":"kanto","rank":["psychic:3"],"moves":[[1,169],[6,65],[11,93],[15,70],[30,420],[35,475],[39,330],[43,238],[48,476],[55,409],[75,295],[90,473]]},
      "152":{"name":"菊草叶","types":["grass"],"stats":[45,49,65,49,65,45],"sp":"sp:152","root":152,"reg":"johto","rank":["grass:2"],"moves":[[1,1],[6,6],[11,12],[15,230],[20,8],[30,233],[35,15],[39,162],[54,22],[74,478],[85,23]]},
      "153":{"name":"月桂叶","types":["grass"],"stats":[60,62,80,63,80,60],"sp":"sp:153","root":153,"reg":"johto","rank":["grass:2"],"moves":[[1,1],[6,6],[11,12],[16,230],[22,8],[30,233],[35,15],[40,18],[44,162],[60,22],[80,478],[85,23]]},
      "154":{"name":"大竺葵","types":["grass"],"stats":[80,82,100,83,100,80],"sp":"sp:154","root":154,"reg":"johto","rank":["grass:2"],"moves":[[1,1],[6,6],[10,12],[15,230],[22,8],[30,233],[35,15],[40,18],[46,162],[66,26],[85,22],[90,478],[94,23]]},
      "155":{"name":"火球鼠","types":["fire"],"stats":[39,52,43,60,50,65],"sp":"sp:155","root":155,"reg":"johto","rank":["fire:2"],"moves":[[1,1],[10,28],[15,34],[30,469],[35,479],[39,93],[43,38],[48,208],[53,145],[65,39],[85,21],[90,41],[95,480]]},
      "156":{"name":"火岩鼠","types":["fire"],"stats":[58,64,58,80,65,80],"sp":"sp:156","root":156,"reg":"johto","rank":["fire:2"],"moves":[[1,1],[10,28],[15,34],[30,469],[35,479],[40,93],[45,208],[57,145],[65,39],[85,21],[89,41],[93,480]]},
      "157":{"name":"火暴兽","types":["fire"],"stats":[78,84,78,109,85,100],"sp":"sp:157","root":157,"reg":"johto","rank":["fire:2"],"moves":[[1,1],[10,28],[15,34],[30,469],[34,479],[39,93],[45,208],[61,145],[65,39],[85,21],[90,41],[94,480]]},
      "158":{"name":"小锯鳄","types":["water"],"stats":[50,65,64,44,48,43],"sp":"sp:158","root":158,"reg":"johto","rank":["water:2"],"moves":[[1,27],[6,45],[11,159],[16,48],[20,274],[24,50],[29,481],[34,447],[38,378],[42,102],[47,256],[52,416],[56,275],[61,54],[66,168],[81,164]]},
      "159":{"name":"蓝鳄","types":["water"],"stats":[65,80,80,59,63,58],"sp":"sp:159","root":159,"reg":"johto","rank":["water:2"],"moves":[[1,27],[6,45],[10,159],[15,48],[20,274],[24,50],[28,481],[33,447],[38,378],[42,256],[47,416],[52,102],[56,275],[60,54],[67,168],[85,164]]},
      "160":{"name":"大力鳄","types":["water"],"stats":[85,105,100,79,83,78],"sp":"sp:160","root":160,"reg":"johto","rank":["water:2"],"moves":[[1,27],[6,45],[10,159],[14,48],[19,274],[24,50],[28,481],[33,447],[38,378],[42,256],[46,416],[51,275],[56,102],[60,54],[72,168],[85,164]]},
      "161":{"name":"尾立","types":["normal"],"stats":[35,46,34,35,45,20],"sp":"sp:161","root":161,"reg":"johto","rank":["normal:0"],"moves":[[1,27],[13,36],[18,103],[25,115],[31,240],[42,270],[62,21]]},
      "162":{"name":"大尾立","types":["normal"],"stats":[85,76,64,45,55,90],"sp":"sp:162","root":162,"reg":"johto","rank":["normal:1"],"moves":[[1,27],[13,36],[18,103],[28,115],[36,240],[42,270],[62,21]]},
      "163":{"name":"咕咕","types":["normal","flying"],"stats":[60,30,30,36,56,50],"sp":"sp:163","root":163,"reg":"johto","rank":["normal:0","flying:0"],"moves":[[1,104],[5,1],[10,215],[15,65],[19,338],[23,93],[28,467],[33,238],[37,42],[41,205],[46,16],[51,387],[55,193],[59,273],[64,43]]},
      "164":{"name":"猫头夜鹰","types":["normal","flying"],"stats":[100,50,50,86,96,70],"sp":"sp:164","root":164,"reg":"johto","rank":["normal:1","flying:1"],"moves":[[1,104],[5,1],[9,215],[14,65],[19,338],[23,93],[27,467],[32,42],[37,205],[41,387],[45,193],[50,273],[63,43]]},
      "165":{"name":"芭瓢虫","types":["bug","flying"],"stats":[40,20,30,40,80,55],"sp":"sp:165","root":165,"reg":"johto","rank":["bug:0","flying:0"],"moves":[[1,1],[6,64],[10,93],[15,400],[20,484],[25,338],[29,105],[33,76],[38,77],[43,42]]},
      "166":{"name":"安瓢虫","types":["bug","flying"],"stats":[55,35,50,55,110,85],"sp":"sp:166","root":166,"reg":"johto","rank":["bug:1","flying:1"],"moves":[[1,1],[6,64],[11,93],[15,484],[19,400],[24,338],[29,105],[33,76],[38,77],[43,42],[62,21]]},
      "167":{"name":"圆丝蛛","types":["bug","poison"],"stats":[40,60,40,40,40,30],"sp":"sp:167","root":167,"reg":"johto","rank":["bug:0","poison:0"],"moves":[[1,308],[5,78],[10,217],[15,484],[19,7],[24,69],[29,287],[33,10],[37,235],[42,62],[47,486],[51,36],[55,240],[60,223],[65,239],[69,25]]},
      "168":{"name":"阿利多斯","types":["bug","poison"],"stats":[70,90,70,60,70,40],"sp":"sp:168","root":168,"reg":"johto","rank":["bug:1","poison:1"],"moves":[[1,308],[5,78],[10,217],[15,484],[19,7],[23,69],[28,287],[33,10],[37,235],[41,62],[46,486],[51,36],[55,240],[59,223],[64,239],[69,25]]},
      "169":{"name":"叉字蝠","types":["poison","flying"],"stats":[85,90,80,70,80,130],"sp":"sp:169","root":169,"reg":"johto","rank":["poison:1","flying:1"],"moves":[[1,217],[5,64],[9,218],[14,220],[19,93],[23,222],[28,118],[34,48],[39,102],[45,19],[49,99],[54,489],[59,199],[69,223],[85,224]]},
      "170":{"name":"灯笼鱼","types":["water","electric"],"stats":[75,38,38,56,56,67],"sp":"sp:170","root":170,"reg":"johto","rank":["water:0","electric:0"],"moves":[[1,45],[6,64],[10,132],[14,125],[19,52],[24,199],[28,137],[32,348],[37,439],[42,254],[46,378],[50,16],[55,139],[65,57],[69,142],[85,143]]},
      "171":{"name":"电灯怪","types":["water","electric"],"stats":[125,58,58,76,76,67],"sp":"sp:171","root":171,"reg":"johto","rank":["water:1","electric:1"],"moves":[[1,45],[6,64],[11,132],[15,125],[19,52],[24,199],[29,137],[33,348],[37,439],[42,254],[47,378],[51,139],[55,16],[65,57],[69,142],[85,143]]},
      "172":{"name":"皮丘","types":["electric"],"stats":[20,40,15,35,35,60],"sp":"sp:172","root":172,"reg":"johto","rank":["electric:0"],"moves":[[1,123],[8,128],[15,133],[20,134],[24,135],[28,125],[33,384],[38,138],[45,139],[49,140],[65,142],[85,143]]},
      "173":{"name":"皮宝宝","types":["fairy"],"stats":[50,25,28,45,55,15],"sp":"sp:173","root":173,"reg":"johto","rank":["fairy:0"],"moves":[[1,169],[5,175],[9,128],[14,182],[19,185],[23,8],[30,190]]},
      "174":{"name":"宝宝丁","types":["normal","fairy"],"stats":[90,30,15,40,20,15],"sp":"sp:174","root":174,"reg":"johto","rank":["normal:0","fairy:0"],"moves":[[1,169],[6,175],[10,128],[14,182],[19,215],[23,185],[27,93],[32,190],[37,216],[45,387]]},
      "175":{"name":"波克比","types":["fairy"],"stats":[35,20,65,40,65,20],"sp":"sp:175","root":175,"reg":"johto","rank":["fairy:0"],"moves":[[1,169],[6,128],[15,185],[19,420],[30,190],[50,21]]},
      "176":{"name":"波克基古","types":["fairy","flying"],"stats":[55,40,85,80,105,40],"sp":"sp:176","root":176,"reg":"johto","rank":["fairy:2","flying:2"],"moves":[[1,169],[6,128],[11,492],[15,105],[19,185],[24,420],[30,190],[45,99],[65,21]]},
      "177":{"name":"天然雀","types":["psychic","flying"],"stats":[40,50,45,70,45,70],"sp":"sp:177","root":177,"reg":"johto","rank":["psychic:0","flying:0"],"moves":[[1,104],[5,172],[15,105],[20,199],[24,287],[30,238],[35,42],[40,282],[44,239],[55,295]]},
      "178":{"name":"天然鸟","types":["psychic","flying"],"stats":[65,75,70,95,70,95],"sp":"sp:178","root":178,"reg":"johto","rank":["psychic:1","flying:1"],"moves":[[1,104],[5,172],[15,105],[20,199],[25,287],[29,42],[33,238],[38,282],[43,239],[61,295]]},
      "179":{"name":"咩利羊","types":["electric"],"stats":[55,40,40,65,45,35],"sp":"sp:179","root":179,"reg":"johto","rank":["electric:0"],"moves":[[1,1],[6,125],[10,123],[15,133],[20,134],[25,135],[29,16],[33,132],[38,199],[42,249],[46,384],[51,439],[56,348],[60,190],[64,139],[69,142],[85,143]]},
      "180":{"name":"茸茸羊","types":["electric"],"stats":[70,55,55,80,60,45],"sp":"sp:180","root":180,"reg":"johto","rank":["electric:1"],"moves":[[1,1],[6,123],[11,125],[15,133],[19,134],[24,135],[28,16],[32,132],[37,199],[42,384],[46,249],[50,439],[55,348],[60,139],[64,190],[68,142],[85,143]]},
      "181":{"name":"电龙","types":["electric"],"stats":[90,75,85,115,90,55],"sp":"sp:181","root":181,"reg":"johto","rank":["electric:2"],"moves":[[1,1],[6,123],[11,125],[15,138],[19,133],[24,134],[29,135],[33,16],[37,132],[42,199],[47,384],[51,249],[55,348],[60,439],[65,139],[69,190],[73,423],[78,142],[85,143]]},
      "182":{"name":"美丽花","types":["grass"],"stats":[75,80,95,90,100,50],"sp":"sp:182","root":182,"reg":"johto","rank":["grass:1"],"moves":[[1,217],[5,225],[12,226],[17,12],[21,8],[25,10],[30,67],[35,14],[39,17],[43,118],[48,193],[53,19],[57,24],[73,26],[85,23]]},
      "183":{"name":"玛力露","types":["water","fairy"],"stats":[70,20,50,20,50,40],"sp":"sp:183","root":183,"reg":"johto","rank":["water:0","fairy:0"],"moves":[[1,145],[5,1],[9,45],[14,52],[19,115],[23,185],[27,324],[32,54],[37,495],[41,214],[45,162],[50,16],[65,57],[85,21],[89,164]]},
      "184":{"name":"玛力露丽","types":["water","fairy"],"stats":[100,50,80,60,80,50],"sp":"sp:184","root":184,"reg":"johto","rank":["water:1","fairy:1"],"moves":[[1,145],[6,1],[10,45],[14,52],[19,115],[24,185],[28,324],[32,54],[37,214],[42,495],[46,162],[50,16],[65,57],[85,21],[89,164]]},
      "185":{"name":"树才怪","types":["rock"],"stats":[70,100,115,30,65,30],"sp":"sp:185","root":185,"reg":"johto","rank":["rock:1"],"moves":[[1,378],[6,374],[19,200],[23,314],[28,240],[33,317],[38,256],[56,417],[65,318],[80,115],[85,389],[89,21],[94,497]]},
      "186":{"name":"蚊香蛙皇","types":["water"],"stats":[90,75,75,90,100,70],"sp":"sp:186","root":186,"reg":"johto","rank":["water:1"],"moves":[[1,45],[5,273],[10,169],[15,161],[19,274],[23,50],[28,179],[32,52],[36,256],[41,275],[46,254],[50,162],[54,187],[59,324],[64,158],[68,213],[72,57],[85,21]]},
      "187":{"name":"毽子草","types":["grass","flying"],"stats":[35,35,40,35,55,50],"sp":"sp:187","root":187,"reg":"johto","rank":["grass:0","flying:0"],"moves":[[1,1],[6,217],[10,492],[15,12],[19,67],[23,14],[28,233],[33,105],[37,86],[41,15],[46,324],[51,306],[65,22],[85,23]]},
      "188":{"name":"毽子花","types":["grass","flying"],"stats":[55,45,50,45,65,80],"sp":"sp:188","root":188,"reg":"johto","rank":["grass:1","flying:1"],"moves":[[6,217],[10,1],[14,492],[19,12],[24,67],[28,14],[32,105],[37,233],[42,15],[46,86],[50,324],[55,306],[65,22],[85,23]]},
      "189":{"name":"毽子棉","types":["grass","flying"],"stats":[75,55,70,55,95,110],"sp":"sp:189","root":189,"reg":"johto","rank":["grass:1","flying:1"],"moves":[[6,217],[11,1],[15,492],[19,12],[24,67],[29,14],[33,105],[37,233],[42,15],[47,86],[51,306],[55,324],[69,22],[85,23]]},
      "190":{"name":"长尾怪手","types":["normal"],"stats":[55,70,55,40,55,85],"sp":"sp:190","root":190,"reg":"johto","rank":["normal:0"],"moves":[[1,27],[8,220],[15,101],[19,36],[30,56],[35,300],[40,357],[45,16],[65,21]]},
      "191":{"name":"向日种子","types":["grass"],"stats":[30,30,30,30,30,30],"sp":"sp:191","root":191,"reg":"johto","rank":["grass:0"],"moves":[[1,1],[7,217],[12,226],[17,303],[21,8],[25,17],[30,233],[39,15],[59,22],[79,21],[85,23]]},
      "192":{"name":"向日花怪","types":["grass"],"stats":[75,75,55,105,85,30],"sp":"sp:192","root":192,"reg":"johto","rank":["grass:1"],"moves":[[1,1],[7,217],[11,226],[16,8],[22,17],[42,26],[62,21],[82,23]]},
      "193":{"name":"蜻蜻蜓","types":["bug","flying"],"stats":[65,65,45,75,45,95],"sp":"sp:193","root":193,"reg":"johto","rank":["bug:0","flying:0"],"moves":[[1,1],[6,73],[14,333],[18,467],[23,69],[27,76],[31,64],[36,387],[41,82],[45,236],[49,223],[54,420],[59,273],[63,42],[67,77]]},
      "194":{"name":"乌波","types":["water","ground"],"stats":[55,45,45,25,25,15],"sp":"sp:194","root":194,"reg":"johto","rank":["water:0","ground:0"],"moves":[[1,45],[8,161],[15,274],[19,50],[24,148],[29,115],[33,54],[37,150],[42,152],[47,118],[51,154]]},
      "195":{"name":"沼王","types":["water","ground"],"stats":[95,85,85,65,65,35],"sp":"sp:195","root":195,"reg":"johto","rank":["water:1","ground:1"],"moves":[[1,45],[8,161],[15,274],[19,50],[23,148],[28,115],[33,54],[37,150],[41,152],[46,118],[51,154]]},
      "196":{"name":"太阳伊布","types":["psychic"],"stats":[65,65,60,130,95,110],"sp":"sp:196","root":196,"reg":"johto","rank":["psychic:2"],"moves":[[1,1],[5,210],[10,130],[20,65],[24,93],[28,48],[33,70],[38,330],[42,282],[46,239],[60,295],[80,59]]},
      "197":{"name":"月亮伊布","types":["dark"],"stats":[95,65,110,60,130,65],"sp":"sp:197","root":197,"reg":"johto","rank":["dark:2"],"moves":[[1,1],[5,210],[10,500],[15,130],[20,501],[24,199],[30,56],[35,502],[40,102],[44,16],[48,503],[65,21],[85,59]]},
      "198":{"name":"黑暗鸦","types":["dark","flying"],"stats":[60,85,42,85,42,91],"sp":"sp:198","root":198,"reg":"johto","rank":["dark:0","flying:0"],"moves":[[1,220],[6,104],[10,73],[14,82],[19,197],[24,500],[28,218],[32,501],[37,287],[42,42],[46,502],[51,369],[56,433],[60,503],[64,99],[69,43],[85,224]]},
      "199":{"name":"呆呆王","types":["water","psychic"],"stats":[95,75,80,100,110,30],"sp":"sp:199","root":199,"reg":"johto","rank":["water:1","psychic:1"],"moves":[[1,1],[6,45],[12,65],[16,274],[20,70],[25,52],[29,56],[33,330],[38,282],[43,255],[47,239],[56,57],[76,295]]},
      "200":{"name":"梦妖","types":["ghost"],"stats":[60,60,60,85,85,85],"sp":"sp:200","root":200,"reg":"johto","rank":["ghost:0"],"moves":[[1,65],[10,220],[15,199],[19,287],[23,203],[28,70],[37,197],[41,370],[50,249]]},
      "201":{"name":"未知图腾 A","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:201","root":201,"reg":"johto","rank":["psychic:0"],"moves":[[1,411]]},
      "202":{"name":"果然翁","types":["psychic"],"stats":[190,33,58,33,58,33],"sp":"sp:202","root":202,"reg":"johto","rank":["psychic:1"],"moves":[[1,65],[21,239]]},
      "203":{"name":"麒麟奇","types":["normal","psychic"],"stats":[70,80,65,90,65,85],"sp":"sp:203","root":203,"reg":"johto","rank":["normal:0","psychic:0"],"moves":[[1,220],[6,1],[10,65],[14,84],[19,323],[24,93],[28,70],[32,339],[37,300],[42,330],[46,282],[50,216],[55,507],[60,102],[64,387],[69,239],[74,21],[85,295]]},
      "204":{"name":"榛果球","types":["bug"],"stats":[50,65,90,35,35,15],"sp":"sp:204","root":204,"reg":"johto","rank":["bug:0"],"moves":[[1,1],[9,62],[14,16],[20,145],[30,237],[35,197],[42,153],[62,21]]},
      "205":{"name":"佛烈托斯","types":["bug","steel"],"stats":[75,90,140,60,60,40],"sp":"sp:205","root":205,"reg":"johto","rank":["bug:1","steel:1"],"moves":[[1,1],[9,62],[14,16],[20,145],[30,237],[34,322],[39,197],[46,153],[66,21],[85,143]]},
      "206":{"name":"土龙弟弟","types":["normal"],"stats":[100,70,70,65,65,45],"sp":"sp:206","root":206,"reg":"johto","rank":["normal:2"],"moves":[[1,378],[5,159],[9,145],[14,82],[19,109],[23,411],[28,420],[33,107],[37,56],[41,300],[46,42],[63,509],[67,471],[85,21]]},
      "207":{"name":"天蝎","types":["ground","flying"],"stats":[65,75,105,35,65,85],"sp":"sp:207","root":207,"reg":"johto","rank":["ground:0","flying:0"],"moves":[[1,78],[10,297],[14,127],[19,160],[24,105],[28,148],[32,146],[37,111],[42,37],[46,86],[50,152],[55,433],[60,87],[64,510],[68,381],[73,154]]},
      "208":{"name":"大钢蛇","types":["steel","ground"],"stats":[75,85,200,55,65,30],"sp":"sp:208","root":208,"reg":"johto","rank":["steel:2","ground:2"],"moves":[[1,373],[6,1],[10,374],[14,314],[19,30],[24,159],[28,153],[32,148],[37,316],[42,150],[46,317],[50,462],[55,107],[60,115],[64,102],[68,154],[73,141],[78,318],[85,21]]},
      "209":{"name":"布鲁","types":["fairy"],"stats":[60,80,50,40,40,30],"sp":"sp:209","root":209,"reg":"johto","rank":["fairy:0"],"moves":[[1,1],[6,461],[11,447],[15,269],[19,48],[24,365],[29,56],[33,190],[37,214],[42,16],[49,102]]},
      "210":{"name":"布鲁皇","types":["fairy"],"stats":[90,120,75,60,60,45],"sp":"sp:210","root":210,"reg":"johto","rank":["fairy:1"],"moves":[[1,1],[5,461],[10,447],[15,269],[19,48],[23,365],[28,56],[33,190],[37,16],[43,214],[59,102],[79,90]]},
      "211":{"name":"千针鱼","types":["water","poison"],"stats":[65,95,85,55,55,85],"sp":"sp:211","root":211,"reg":"johto","rank":["water:1","poison:1"],"moves":[[1,78],[5,1],[9,45],[14,511],[19,7],[23,111],[27,145],[32,311],[37,296],[41,25],[46,275],[51,454],[55,118],[59,277],[64,54],[69,16],[73,121]]},
      "212":{"name":"巨钳螳螂","types":["bug","steel"],"stats":[70,130,100,55,80,65],"sp":"sp:212","root":212,"reg":"johto","rank":["bug:2","steel:2"],"moves":[[1,432],[6,127],[10,146],[14,403],[19,82],[24,32],[28,218],[33,235],[38,62],[42,339],[46,512],[51,86],[56,237],[60,433],[64,462],[69,248]]},
      "213":{"name":"壶壶","types":["bug","rock"],"stats":[20,10,230,10,230,5],"sp":"sp:213","root":213,"reg":"johto","rank":["bug:2","rock:2"],"moves":[[1,108],[6,145],[11,69],[15,374],[20,314],[30,62],[34,317],[50,318],[101,118]]},
      "214":{"name":"赫拉克罗斯","types":["bug","fighting"],"stats":[80,125,75,40,95,85],"sp":"sp:214","root":214,"reg":"johto","rank":["bug:2","fighting:2"],"moves":[[1,1],[6,516],[11,248],[15,233],[19,81],[24,146],[29,235],[33,105],[37,256],[42,62],[47,416],[51,236],[55,298],[60,237],[65,16],[69,517],[73,168],[80,167],[85,263]]},
      "215":{"name":"狃拉","types":["dark","ice"],"stats":[55,95,55,35,75,115],"sp":"sp:215","root":215,"reg":"johto","rank":["dark:0","ice:0"],"moves":[[1,27],[10,200],[15,349],[20,297],[24,32],[30,36],[35,405],[40,502],[44,351],[48,517],[53,519],[58,503],[62,37],[80,354]]},
      "216":{"name":"熊宝宝","types":["normal"],"stats":[60,80,50,50,50,40],"sp":"sp:216","root":216,"reg":"johto","rank":["normal:0"],"moves":[[1,365],[5,27],[9,357],[14,210],[19,197],[23,200],[27,37],[32,214],[37,300],[50,168]]},
      "217":{"name":"圈圈熊","types":["normal"],"stats":[90,130,75,75,75,55],"sp":"sp:217","root":217,"reg":"johto","rank":["normal:1"],"moves":[[1,365],[6,27],[10,357],[14,210],[19,197],[24,200],[28,37],[32,214],[37,300],[48,163],[65,417],[85,168]]},
      "218":{"name":"熔岩虫","types":["fire"],"stats":[40,40,40,70,40,20],"sp":"sp:218","root":218,"reg":"johto","rank":["fire:0"],"moves":[[1,366],[6,28],[11,374],[20,414],[24,420],[29,34],[34,204],[38,441],[43,162],[48,208],[52,158],[65,40],[85,41]]},
      "219":{"name":"熔岩蜗牛","types":["fire","rock"],"stats":[60,50,120,90,80,30],"sp":"sp:219","root":219,"reg":"johto","rank":["fire:1","rock:1"],"moves":[[1,366],[6,28],[11,374],[16,314],[20,414],[25,420],[30,34],[34,204],[38,249],[43,441],[48,162],[52,208],[56,158],[65,40],[85,41]]},
      "220":{"name":"小山猪","types":["ice","ground"],"stats":[50,50,40,30,30,50],"sp":"sp:220","root":220,"reg":"johto","rank":["ice:0","ground:0"],"moves":[[1,159],[5,1],[10,434],[15,378],[19,160],[23,360],[28,349],[33,148],[37,447],[41,150],[46,351],[51,152],[55,16],[60,154]]},
      "221":{"name":"长毛猪","types":["ice","ground"],"stats":[100,100,80,60,60,50],"sp":"sp:221","root":221,"reg":"johto","rank":["ice:1","ground:1"],"moves":[[1,159],[5,1],[9,434],[14,378],[19,160],[23,360],[27,349],[32,148],[37,81],[41,447],[45,150],[50,351],[55,152],[59,16],[64,154],[84,168]]},
      "222":{"name":"太阳珊瑚","types":["water","rock"],"stats":[65,55,95,65,95,35],"sp":"sp:222","root":222,"reg":"johto","rank":["water:1","rock:1"],"moves":[[1,1],[6,520],[15,145],[19,314],[24,50],[29,311],[33,362],[37,420],[42,378],[47,316],[51,254],[55,317],[60,249],[65,158],[69,255],[73,318],[78,57]]},
      "223":{"name":"铁炮鱼","types":["water"],"stats":[35,65,35,65,35,65],"sp":"sp:223","root":223,"reg":"johto","rank":["water:0"],"moves":[[1,45],[6,50],[12,70],[16,311],[20,344],[28,233],[33,348],[37,275],[41,345],[46,443],[64,57]]},
      "224":{"name":"章鱼桶","types":["water"],"stats":[75,105,75,105,75,45],"sp":"sp:224","root":224,"reg":"johto","rank":["water:1"],"moves":[[1,45],[5,50],[10,308],[15,70],[19,311],[23,344],[28,521],[33,348],[37,233],[42,275],[47,345],[54,443],[65,57]]},
      "225":{"name":"信使鸟","types":["ice","flying"],"stats":[45,55,45,65,45,75],"sp":"sp:225","root":225,"reg":"johto","rank":["ice:0","flying:0"],"moves":[[1,522],[15,338],[19,342],[24,467],[29,436],[33,106],[38,405],[43,351],[47,352],[51,42],[56,99],[61,345],[65,353],[85,224]]},
      "226":{"name":"巨翅飞鱼","types":["water","flying"],"stats":[85,40,70,80,140,70],"sp":"sp:226","root":226,"reg":"johto","rank":["water:2","flying:2"],"moves":[[1,1],[6,218],[10,233],[15,45],[20,70],[24,64],[28,199],[33,50],[38,311],[42,56],[46,254],[51,42],[56,16],[60,255],[65,57],[70,43]]},
      "227":{"name":"盔甲鸟","types":["steel","flying"],"stats":[65,80,140,40,70,70],"sp":"sp:227","root":227,"reg":"johto","rank":["steel:1","flying:1"],"moves":[[1,104],[8,81],[12,32],[16,105],[24,37],[29,512],[33,462],[37,433],[42,197],[47,99],[53,248],[73,224]]},
      "228":{"name":"戴鲁比","types":["dark","fire"],"stats":[45,60,30,80,50,65],"sp":"sp:228","root":228,"reg":"johto","rank":["dark:0","fire:0"],"moves":[[1,28],[8,366],[15,197],[19,500],[23,34],[28,519],[33,502],[37,469],[41,369],[46,38],[51,208],[65,39],[69,40],[85,41]]},
      "229":{"name":"黑鲁加","types":["dark","fire"],"stats":[75,90,50,110,80,95],"sp":"sp:229","root":229,"reg":"johto","rank":["dark:2","fire:2"],"moves":[[1,28],[8,366],[15,33],[20,197],[24,500],[28,34],[33,519],[38,502],[42,469],[46,369],[51,208],[65,39],[69,40],[85,41]]},
      "230":{"name":"刺龙王","types":["water","dragon"],"stats":[75,95,95,95,95,85],"sp":"sp:230","root":230,"reg":"johto","rank":["water:1","dragon:1"],"moves":[[1,45],[10,95],[15,274],[20,524],[25,311],[30,470],[34,254],[44,423],[64,57],[84,58],[88,90],[93,525]]},
      "231":{"name":"小小象","types":["ground"],"stats":[90,60,60,40,40,40],"sp":"sp:231","root":231,"reg":"johto","rank":["ground:0"],"moves":[[1,1],[6,378],[10,145],[15,148],[24,115],[29,16],[33,150],[37,152],[45,163],[65,154],[85,21]]},
      "232":{"name":"顿甲","types":["ground"],"stats":[90,120,120,60,60,50],"sp":"sp:232","root":232,"reg":"johto","rank":["ground:1"],"moves":[[1,1],[6,81],[11,378],[15,47],[19,145],[24,84],[28,148],[32,297],[37,115],[42,16],[46,314],[50,150],[55,152],[60,163],[64,440],[68,154],[85,21]]},
      "233":{"name":"多边兽２型","types":["normal"],"stats":[85,80,90,105,95,60],"sp":"sp:233","root":233,"reg":"johto","rank":["normal:2"],"moves":[[1,1],[15,123],[20,93],[24,70],[28,125],[33,348],[38,216],[42,439],[60,443],[80,21],[85,143]]},
      "234":{"name":"惊角鹿","types":["normal"],"stats":[73,95,62,85,65,85],"sp":"sp:234","root":234,"reg":"johto","rank":["normal:0"],"moves":[[1,1],[7,220],[12,273],[17,323],[21,16],[25,199],[37,238],[43,237],[63,341],[83,21]]},
      "235":{"name":"图图犬","types":["normal"],"stats":[55,20,35,20,45,75],"sp":"sp:235","root":235,"reg":"johto","rank":["normal:0"],"moves":[[1,1],[21,162]]},
      "236":{"name":"无畏小子","types":["fighting"],"stats":[35,35,35,35,35,35],"sp":"sp:236","root":236,"reg":"johto","rank":["fighting:1"],"moves":[[1,1],[15,528],[19,256],[23,258],[30,298]]},
      "237":{"name":"战舞郎","types":["fighting"],"stats":[50,95,95,35,110,70],"sp":"sp:237","root":237,"reg":"johto","rank":["fighting:2"],"moves":[[1,1],[8,153],[13,82],[17,528],[21,529],[26,256],[31,258],[35,47],[39,240],[44,298],[48,152],[52,263]]},
      "238":{"name":"迷唇娃","types":["ice","psychic"],"stats":[45,30,15,85,65,65],"sp":"sp:238","root":238,"reg":"johto","rank":["ice:2","psychic:2"],"moves":[[1,365],[5,169],[10,434],[15,65],[19,342],[23,436],[28,210],[32,175],[36,282],[41,239],[46,128],[50,345],[65,353]]},
      "239":{"name":"电击怪","types":["electric"],"stats":[45,63,37,65,55,95],"sp":"sp:239","root":239,"reg":"johto","rank":["electric:2"],"moves":[[1,127],[5,123],[12,93],[17,133],[21,134],[25,132],[30,135],[35,125],[39,138],[43,439],[48,256],[53,139],[60,142],[80,143]]},
      "240":{"name":"鸭嘴宝宝","types":["fire"],"stats":[45,75,37,70,55,83],"sp":"sp:240","root":240,"reg":"johto","rank":["fire:2"],"moves":[[1,366],[5,28],[12,414],[17,200],[22,33],[26,34],[30,268],[35,199],[40,204],[44,404],[48,256],[53,38],[58,208],[65,40],[85,271],[90,41]]},
      "241":{"name":"大奶罐","types":["normal"],"stats":[95,80,105,40,70,100],"sp":"sp:241","root":241,"reg":"johto","rank":["normal:0"],"moves":[[1,1],[6,145],[15,323],[25,56],[30,238],[35,409],[40,162],[44,153],[49,214],[54,187],[58,163],[75,398]]},
      "242":{"name":"幸福蛋","types":["normal"],"stats":[255,10,10,75,135,55],"sp":"sp:242","root":242,"reg":"johto","rank":["normal:2"],"moves":[[1,169],[6,210],[11,182],[15,128],[19,215],[24,411],[29,175],[33,357],[37,216],[45,387]]},
      "243":{"name":"雷公","types":["electric"],"stats":[90,85,75,115,100,115],"lg":true,"sp":"sp:243","root":243,"reg":"johto","rank":["electric:3"],"moves":[[1,127],[5,123],[10,272],[15,137],[19,48],[23,133],[28,134],[33,135],[37,384],[42,102],[47,139],[51,205],[68,142],[85,143]]},
      "244":{"name":"炎帝","types":["fire"],"stats":[115,115,85,90,75,100],"lg":true,"sp":"sp:244","root":244,"reg":"johto","rank":["fire:3"],"moves":[[1,28],[5,323],[9,272],[14,268],[19,48],[30,269],[42,102],[48,205],[65,532],[85,480],[90,271]]},
      "245":{"name":"水君","types":["water"],"stats":[100,75,115,90,115,85],"lg":true,"sp":"sp:245","root":245,"reg":"johto","rank":["water:3"],"moves":[[1,73],[6,45],[10,52],[14,272],[19,48],[29,344],[33,275],[38,254],[43,102],[48,205],[54,255],[72,57],[78,353]]},
      "246":{"name":"幼基拉斯","types":["rock","ground"],"stats":[50,64,50,45,50,41],"sp":"sp:246","root":246,"reg":"johto","rank":["rock:2","ground:2"],"moves":[[1,1],[6,374],[10,197],[14,48],[19,416],[24,159],[28,160],[32,161],[37,148],[42,316],[46,150],[50,102],[55,317],[60,152],[64,443],[68,154],[73,318],[85,168]]},
      "247":{"name":"沙基拉斯","types":["rock","ground"],"stats":[70,84,70,65,70,51],"sp":"sp:247","root":247,"reg":"johto","rank":["rock:2","ground:2"],"moves":[[1,1],[6,374],[11,197],[15,48],[19,416],[24,159],[29,160],[33,161],[37,148],[42,316],[47,150],[51,369],[55,102],[60,317],[65,152],[69,443],[73,154],[78,318],[85,168]]},
      "248":{"name":"班基拉斯","types":["rock","dark"],"stats":[100,134,110,95,100,61],"sp":"sp:248","root":248,"reg":"johto","rank":["rock:2","dark:2"],"moves":[[1,1],[5,374],[10,197],[15,48],[19,416],[23,159],[28,160],[33,161],[37,148],[41,297],[46,316],[51,150],[55,102],[59,317],[64,152],[68,503],[72,443],[77,440],[82,154],[86,318],[90,168]]},
      "249":{"name":"洛奇亚","types":["psychic","flying"],"stats":[106,90,130,90,154,110],"lg":true,"sp":"sp:249","root":249,"reg":"johto","rank":["psychic:3","flying:3"],"moves":[[1,73],[5,533],[9,420],[15,338],[20,467],[30,42],[34,330],[39,238],[44,433],[48,93],[52,99],[57,239],[65,471],[69,534],[74,43],[79,57],[85,295],[89,224],[94,100]]},
      "250":{"name":"凤王","types":["fire","flying"],"stats":[106,130,90,110,154,90],"lg":true,"sp":"sp:250","root":250,"reg":"johto","rank":["fire:3","flying:3"],"moves":[[1,73],[6,533],[10,420],[15,535],[20,33],[25,34],[30,207],[36,205],[43,93],[47,38],[51,208],[65,532],[85,295],[89,224],[93,271],[98,100]]},
      "251":{"name":"时拉比","types":["psychic","grass"],"stats":[100,100,100,100,100,100],"lg":true,"sp":"sp:251","root":251,"reg":"johto","rank":["psychic:3","grass:3"],"moves":[[1,65],[10,8],[30,420],[34,475],[38,17],[43,15],[47,238],[51,239],[56,307],[65,295],[85,22],[89,478],[94,23]]},
      "252":{"name":"木守宫","types":["grass"],"stats":[40,45,35,65,55,70],"sp":"sp:252","root":252,"reg":"hoenn","rank":["grass:2"],"moves":[[1,169],[5,537],[10,226],[15,8],[19,82],[24,84],[29,17],[33,115],[37,306],[50,23]]},
      "253":{"name":"森林蜥蜴","types":["grass"],"stats":[50,65,45,85,65,95],"sp":"sp:253","root":253,"reg":"hoenn","rank":["grass:2"],"moves":[[1,169],[5,537],[10,226],[15,8],[19,82],[23,84],[28,17],[33,115],[37,306],[41,146],[46,87],[63,23]]},
      "254":{"name":"蜥蜴王","types":["grass"],"stats":[70,85,65,105,85,120],"sp":"sp:254","root":254,"reg":"hoenn","rank":["grass:2"],"moves":[[1,169],[5,537],[9,226],[15,8],[20,82],[24,84],[28,307],[33,17],[38,115],[42,306],[46,301],[51,146],[56,87],[63,23]]},
      "255":{"name":"火稚鸡","types":["fire"],"stats":[45,60,40,70,50,45],"sp":"sp:255","root":255,"reg":"hoenn","rank":["fire:2"],"moves":[[1,27],[6,28],[10,33],[14,104],[19,34],[24,105],[28,37],[32,324],[37,204],[42,38],[46,270],[56,40],[76,41]]},
      "256":{"name":"力壮鸡","types":["fire","fighting"],"stats":[60,85,60,85,60,55],"sp":"sp:256","root":256,"reg":"hoenn","rank":["fire:2","fighting:2"],"moves":[[1,27],[6,28],[11,33],[15,130],[19,104],[24,34],[29,258],[33,105],[37,37],[42,204],[47,298],[51,324],[56,38],[61,270],[65,510],[69,40],[85,271],[90,263],[94,41]]},
      "257":{"name":"火焰鸡","types":["fire","fighting"],"stats":[80,120,70,110,70,80],"sp":"sp:257","root":257,"reg":"hoenn","rank":["fire:2","fighting:2"],"moves":[[1,27],[5,28],[10,33],[15,130],[19,104],[23,34],[28,258],[33,105],[37,37],[42,204],[47,298],[51,38],[55,324],[60,396],[65,270],[69,510],[73,40],[85,41],[90,271],[94,224],[98,263]]},
      "258":{"name":"水跃鱼","types":["water"],"stats":[50,70,50,50,50,40],"sp":"sp:258","root":258,"reg":"hoenn","rank":["water:2"],"moves":[[1,1],[5,45],[9,528],[14,159],[18,374],[22,274],[27,64],[32,50],[36,316],[40,16],[45,255],[50,275],[54,277]]},
      "259":{"name":"沼跃鱼","types":["water","ground"],"stats":[70,85,70,60,70,50],"sp":"sp:259","root":259,"reg":"hoenn","rank":["water:2","ground:2"],"moves":[[1,1],[5,45],[9,528],[14,159],[19,374],[23,161],[27,274],[32,148],[37,64],[41,50],[45,316],[50,255],[55,152],[59,275],[63,16],[68,277],[73,154]]},
      "260":{"name":"巨沼怪","types":["water","ground"],"stats":[100,110,90,85,90,60],"sp":"sp:260","root":260,"reg":"hoenn","rank":["water:2","ground:2"],"moves":[[1,1],[6,45],[10,528],[14,159],[19,374],[24,161],[28,274],[32,481],[37,148],[42,64],[46,316],[50,255],[55,152],[60,275],[64,16],[68,277],[73,163],[78,417],[82,154]]},
      "261":{"name":"土狼犬","types":["dark"],"stats":[35,55,35,30,30,35],"sp":"sp:261","root":261,"reg":"hoenn","rank":["dark:0"],"moves":[[1,1],[10,48],[15,159],[28,56],[32,502],[37,102],[42,16],[46,214],[50,503]]},
      "262":{"name":"大狼犬","types":["dark"],"stats":[70,90,70,60,60,70],"sp":"sp:262","root":262,"reg":"hoenn","rank":["dark:1"],"moves":[[1,1],[5,500],[10,48],[15,159],[28,56],[32,502],[37,102],[45,503],[49,16],[56,214]]},
      "263":{"name":"蛇纹熊","types":["normal"],"stats":[38,30,41,30,41,60],"sp":"sp:263","root":263,"reg":"hoenn","rank":["normal:0"],"moves":[[1,1],[9,210],[13,56],[18,454],[24,16],[28,357],[32,378],[50,21]]},
      "264":{"name":"直冲熊","types":["normal"],"stats":[78,70,61,50,61,100],"sp":"sp:264","root":264,"reg":"hoenn","rank":["normal:1"],"moves":[[1,1],[9,210],[13,56],[18,454],[23,37],[28,16],[33,357],[38,378],[58,21]]},
      "265":{"name":"刺尾虫","types":["bug"],"stats":[45,45,35,20,30,20],"sp":"sp:265","root":265,"reg":"hoenn","rank":["bug:0"],"moves":[[1,1],[6,78],[15,62]]},
      "266":{"name":"甲壳茧","types":["bug"],"stats":[50,35,55,25,25,15],"sp":"sp:266","root":266,"reg":"hoenn","rank":["bug:1"],"moves":[[1,1],[6,78],[15,62]]},
      "267":{"name":"狩猎凤蝶","types":["bug","flying"],"stats":[60,70,50,100,50,65],"sp":"sp:267","root":267,"reg":"hoenn","rank":["bug:1","flying:1"],"moves":[[1,1],[5,78],[10,73],[15,217],[19,105],[23,62],[28,69],[33,67],[37,467],[41,226],[46,223],[51,76],[55,17],[59,77]]},
      "268":{"name":"盾甲茧","types":["bug"],"stats":[50,35,55,25,25,15],"sp":"sp:268","root":268,"reg":"hoenn","rank":["bug:1"],"moves":[[1,1],[5,78],[15,62]]},
      "269":{"name":"毒粉蛾","types":["bug","poison"],"stats":[60,50,70,50,90,65],"sp":"sp:269","root":269,"reg":"hoenn","rank":["bug:1","poison:1"],"moves":[[1,1],[6,78],[10,73],[14,65],[19,62],[24,12],[28,10],[32,70],[37,223],[42,118],[46,77],[51,19]]},
      "270":{"name":"莲叶童子","types":["water","grass"],"stats":[40,30,30,40,50,30],"sp":"sp:270","root":270,"reg":"hoenn","rank":["water:0","grass:0"],"moves":[[1,220],[6,217],[11,45],[15,226],[19,304],[24,274],[29,8],[33,50],[38,378],[43,52],[47,17],[51,254],[56,238],[61,306],[65,255],[69,22]]},
      "271":{"name":"莲帽小童","types":["water","grass"],"stats":[60,50,50,60,70,50],"sp":"sp:271","root":271,"reg":"hoenn","rank":["water:1","grass:1"],"moves":[[1,220],[5,217],[10,45],[15,226],[19,304],[24,274],[29,8],[33,50],[37,378],[42,36],[47,52],[51,254],[55,387],[60,297],[65,17],[69,255],[73,238],[78,306],[83,57],[87,22]]},
      "272":{"name":"乐天河童","types":["water","grass"],"stats":[80,70,70,90,100,70],"sp":"sp:272","root":272,"reg":"hoenn","rank":["water:1","grass:1"],"moves":[[1,220],[5,217],[10,45],[15,226],[19,304],[23,274],[28,8],[33,50],[37,378],[41,36],[46,52],[51,254],[55,387],[59,297],[64,17],[69,255],[73,238],[77,306],[82,57],[87,22],[91,23]]},
      "273":{"name":"橡实果","types":["grass"],"stats":[40,40,50,30,30,30],"sp":"sp:273","root":273,"reg":"hoenn","rank":["grass:0"],"moves":[[1,1],[5,217],[9,220],[14,145],[19,226],[23,303],[27,304],[32,197],[37,56],[41,17],[45,240],[50,233],[55,15],[59,22],[70,23]]},
      "274":{"name":"长鼻叶","types":["grass","dark"],"stats":[70,70,40,60,40,60],"sp":"sp:274","root":274,"reg":"hoenn","rank":["grass:1","dark:1"],"moves":[[1,1],[5,217],[9,220],[13,145],[17,519],[21,357],[25,500],[29,303],[33,304],[37,501],[41,297],[45,97],[49,56],[53,6],[57,17],[61,502],[65,233],[69,15],[73,205],[77,503],[81,307],[85,22],[89,23],[93,478]]},
      "275":{"name":"狡猾天狗","types":["grass","dark"],"stats":[90,100,60,90,60,80],"sp":"sp:275","root":275,"reg":"hoenn","rank":["grass:1","dark:1"],"moves":[[1,1],[5,217],[9,220],[13,145],[17,519],[21,357],[25,500],[29,303],[33,304],[37,501],[41,297],[45,97],[49,6],[53,17],[57,502],[61,233],[65,517],[69,15],[73,205],[77,503],[81,307],[85,43],[89,22],[93,23],[97,478]]},
      "276":{"name":"傲骨燕","types":["normal","flying"],"stats":[40,55,30,30,30,85],"sp":"sp:276","root":276,"reg":"hoenn","rank":["normal:0","flying:0"],"moves":[[1,104],[9,127],[14,218],[30,397],[45,270],[65,224]]},
      "277":{"name":"大王燕","types":["normal","flying"],"stats":[60,85,60,75,50,125],"sp":"sp:277","root":277,"reg":"hoenn","rank":["normal:1","flying:1"],"moves":[[1,104],[9,127],[13,218],[18,411],[30,397],[34,42],[53,270],[73,224]]},
      "278":{"name":"长翅鸥","types":["water","flying"],"stats":[40,30,30,55,30,85],"sp":"sp:278","root":278,"reg":"hoenn","rank":["water:0","flying:0"],"moves":[[1,45],[6,127],[10,64],[15,218],[20,274],[24,311],[28,467],[33,82],[38,42],[42,254],[46,255],[65,43],[70,57]]},
      "279":{"name":"大嘴鸥","types":["water","flying"],"stats":[60,50,100,95,70,65],"sp":"sp:279","root":279,"reg":"hoenn","rank":["water:1","flying:1"],"moves":[[1,45],[6,127],[10,64],[15,218],[20,274],[25,467],[29,311],[33,197],[38,42],[43,254],[47,357],[51,255],[65,43],[70,57]]},
      "280":{"name":"拉鲁拉丝","types":["psychic","fairy"],"stats":[28,25,25,45,35,40],"sp":"sp:280","root":280,"reg":"hoenn","rank":["psychic:1","fairy:1"],"moves":[[1,182],[6,65],[11,273],[15,185],[19,8],[24,70],[30,190],[34,239],[50,295]]},
      "281":{"name":"奇鲁莉安","types":["psychic","fairy"],"stats":[38,35,35,65,55,50],"sp":"sp:281","root":281,"reg":"hoenn","rank":["psychic:1","fairy:1"],"moves":[[1,182],[6,65],[11,273],[16,185],[20,8],[24,70],[30,190],[38,239],[58,295]]},
      "282":{"name":"沙奈朵","types":["psychic","fairy"],"stats":[68,65,65,125,115,80],"sp":"sp:282","root":282,"reg":"hoenn","rank":["psychic:2","fairy:2"],"moves":[[1,182],[6,65],[10,273],[15,185],[20,8],[24,70],[31,190],[42,239],[49,193],[69,295]]},
      "283":{"name":"溜溜糖球","types":["bug","water"],"stats":[40,30,32,50,52,65],"sp":"sp:283","root":283,"reg":"hoenn","rank":["bug:1","water:1"],"moves":[[1,45],[6,127],[15,484],[19,69],[24,274],[29,50],[33,52],[38,254],[45,255],[49,77],[65,57]]},
      "284":{"name":"雨翅蛾","types":["bug","flying"],"stats":[70,60,62,100,82,80],"sp":"sp:284","root":284,"reg":"hoenn","rank":["bug:1","flying:1"],"moves":[[1,45],[6,127],[15,484],[19,338],[24,105],[29,69],[33,274],[37,50],[42,73],[47,52],[51,467],[55,67],[60,254],[65,76],[69,42],[73,64],[78,17],[83,77],[87,255],[91,43],[96,57]]},
      "285":{"name":"蘑蘑菇","types":["grass"],"stats":[60,40,60,40,60,35],"sp":"sp:285","root":285,"reg":"hoenn","rank":["grass:0"],"moves":[[1,217],[6,1],[11,67],[15,226],[19,8],[24,56],[29,12],[33,17],[37,233],[42,118],[47,15],[51,232],[55,306],[65,22]]},
      "286":{"name":"斗笠菇","types":["grass","fighting"],"stats":[60,130,80,60,60,70],"sp":"sp:286","root":286,"reg":"hoenn","rank":["grass:1","fighting:1"],"moves":[[1,217],[5,1],[10,67],[15,400],[19,226],[23,8],[28,256],[33,258],[37,56],[41,12],[46,17],[51,408],[55,233],[59,118],[64,510],[69,232],[73,15],[77,279],[84,263]]},
      "287":{"name":"懒人獭","types":["normal"],"stats":[60,60,60,35,35,30],"sp":"sp:287","root":287,"reg":"hoenn","rank":["normal:2"],"moves":[[1,27],[14,200],[18,56],[25,517],[30,300],[34,378],[38,214],[45,162],[50,16]]},
      "288":{"name":"过动猿","types":["normal"],"stats":[80,80,80,55,55,90],"sp":"sp:288","root":288,"reg":"hoenn","rank":["normal:2"],"moves":[[1,27],[9,387],[14,200],[18,56],[27,517],[32,300],[36,378],[40,214],[45,270],[50,162],[54,16],[65,21]]},
      "289":{"name":"请假王","types":["normal"],"stats":[150,160,100,95,65,100],"sp":"sp:289","root":289,"reg":"hoenn","rank":["normal:2"],"moves":[[1,27],[9,387],[14,36],[18,200],[22,56],[27,517],[32,300],[38,214],[42,378],[47,270],[51,357],[55,162],[60,16],[65,417],[85,398]]},
      "290":{"name":"土居忍士","types":["bug","ground"],"stats":[31,45,90,30,30,40],"sp":"sp:290","root":290,"reg":"hoenn","rank":["bug:0","ground:0"],"moves":[[1,27],[5,223],[15,159],[21,217],[25,32],[30,36],[40,152]]},
      "291":{"name":"铁面忍者","types":["bug","flying"],"stats":[61,90,45,50,50,160],"sp":"sp:291","root":291,"reg":"hoenn","rank":["bug:1","flying:1"],"moves":[[1,146],[5,27],[9,223],[15,159],[19,338],[23,105],[28,217],[33,32],[37,36],[41,152],[50,37]]},
      "292":{"name":"脱壳忍者","types":["bug","ghost"],"stats":[1,90,45,30,30,40],"sp":"sp:292","root":292,"reg":"hoenn","rank":["bug:1","ghost:1"],"moves":[[1,27],[5,223],[15,159],[20,203],[25,199],[29,217],[33,32],[38,486],[43,539],[47,36],[51,152],[60,540]]},
      "293":{"name":"咕妞妞","types":["normal"],"stats":[64,51,23,51,23,28],"sp":"sp:293","root":293,"reg":"hoenn","rank":["normal:0"],"moves":[[1,220],[6,169],[15,411],[21,323],[30,397],[35,409],[39,64],[43,387],[55,398]]},
      "294":{"name":"吼爆弹","types":["normal"],"stats":[84,71,43,71,43,48],"sp":"sp:294","root":294,"reg":"hoenn","rank":["normal:1"],"moves":[[1,220],[6,169],[15,411],[20,48],[24,323],[30,397],[35,409],[39,64],[43,387],[63,398]]},
      "295":{"name":"爆音怪","types":["normal"],"stats":[104,91,63,91,73,68],"sp":"sp:295","root":295,"reg":"hoenn","rank":["normal:1"],"moves":[[1,220],[5,169],[15,411],[20,48],[24,323],[28,102],[33,397],[38,409],[42,64],[46,387],[65,443],[85,398],[89,541]]},
      "296":{"name":"幕下力士","types":["fighting"],"stats":[72,60,30,20,30,25],"sp":"sp:296","root":296,"reg":"hoenn","rank":["fighting:0"],"moves":[[1,1],[7,516],[13,542],[18,258],[23,297],[27,543],[31,544],[36,298],[40,545],[44,257],[49,270],[54,322],[66,263]]},
      "297":{"name":"铁掌力士","types":["fighting"],"stats":[144,120,60,40,60,50],"sp":"sp:297","root":297,"reg":"hoenn","rank":["fighting:1"],"moves":[[1,1],[7,516],[13,542],[17,258],[22,297],[26,543],[30,544],[35,298],[40,545],[44,257],[50,270],[55,322],[74,263],[85,546]]},
      "298":{"name":"露力丽","types":["normal","fairy"],"stats":[50,20,40,20,40,20],"sp":"sp:298","root":298,"reg":"hoenn","rank":["normal:0","fairy:0"],"moves":[[1,45],[6,52],[12,115],[16,185],[21,324],[30,495],[45,162],[49,16]]},
      "299":{"name":"朝北鼻","types":["rock"],"stats":[30,45,135,45,90,30],"sp":"sp:299","root":299,"reg":"hoenn","rank":["rock:0"],"moves":[[1,1],[10,374],[15,125],[19,314],[23,137],[28,316],[33,249],[37,439],[41,158],[57,318],[77,143],[85,547]]},
      "300":{"name":"向尾喵","types":["normal"],"stats":[50,45,45,35,35,50],"sp":"sp:300","root":300,"reg":"hoenn","rank":["normal:0"],"moves":[[4,1],[8,175],[13,182],[18,411],[22,36],[26,197],[31,200],[36,187],[40,549],[46,214],[66,21]]},
      "301":{"name":"优雅猫","types":["normal"],"stats":[70,65,65,55,55,90],"sp":"sp:301","root":301,"reg":"hoenn","rank":["normal:1"],"moves":[[4,1],[8,175],[13,182],[18,411],[23,36],[27,197],[31,200],[36,187],[41,549],[45,300],[49,214],[66,21]]},
      "302":{"name":"勾魂眼","types":["dark","ghost"],"stats":[50,75,75,65,65,50],"sp":"sp:302","root":302,"reg":"hoenn","rank":["dark:1","ghost:1"],"moves":[[1,27],[6,220],[10,199],[14,486],[19,357],[24,197],[28,203],[32,501],[37,287],[41,36],[45,297],[50,502],[55,517],[59,539],[63,249],[68,238],[73,540],[77,503],[81,550]]},
      "303":{"name":"大嘴娃","types":["steel","fairy"],"stats":[50,85,85,55,55,50],"sp":"sp:303","root":303,"reg":"hoenn","rank":["steel:1","fairy:1"],"moves":[[1,220],[6,492],[12,48],[16,185],[20,377],[25,240],[29,102],[33,60],[38,462],[48,214]]},
      "304":{"name":"可可多拉","types":["steel","rock"],"stats":[50,70,100,40,40,30],"sp":"sp:304","root":304,"reg":"hoenn","rank":["steel:0","rock:0"],"moves":[[1,1],[5,159],[10,32],[14,314],[18,56],[24,316],[29,462],[36,16],[52,322],[65,141],[85,21]]},
      "305":{"name":"可多拉","types":["steel","rock"],"stats":[60,90,140,50,50,40],"sp":"sp:305","root":305,"reg":"hoenn","rank":["steel:1","rock:1"],"moves":[[1,1],[5,159],[10,32],[15,314],[19,56],[24,316],[29,462],[34,317],[40,16],[60,322],[65,141],[70,318],[85,21]]},
      "306":{"name":"波士可多拉","types":["steel","rock"],"stats":[70,110,180,60,60,50],"sp":"sp:306","root":306,"reg":"hoenn","rank":["steel:2","rock:2"],"moves":[[1,1],[5,159],[9,32],[14,314],[19,56],[24,316],[28,462],[33,317],[40,16],[60,141],[65,318],[72,322],[85,21]]},
      "307":{"name":"玛沙那","types":["fighting","psychic"],"stats":[30,40,55,40,55,60],"sp":"sp:307","root":307,"reg":"hoenn","rank":["fighting:0","psychic:0"],"moves":[[1,169],[6,65],[10,256],[15,258],[20,411],[25,70],[29,238],[39,270],[45,239],[65,399]]},
      "308":{"name":"恰雷姆","types":["fighting","psychic"],"stats":[60,60,75,60,75,80],"sp":"sp:308","root":308,"reg":"hoenn","rank":["fighting:1","psychic:1"],"moves":[[1,169],[6,65],[11,256],[15,258],[20,411],[25,70],[30,238],[39,270],[45,239],[65,552],[85,399]]},
      "309":{"name":"落雷兽","types":["electric"],"stats":[40,45,40,65,40,65],"sp":"sp:309","root":309,"reg":"hoenn","rank":["electric:0"],"moves":[[1,1],[5,125],[13,137],[18,133],[22,132],[26,135],[31,48],[35,384],[39,439],[52,142]]},
      "310":{"name":"雷电兽","types":["electric"],"stats":[70,75,60,105,60,105],"sp":"sp:310","root":310,"reg":"hoenn","rank":["electric:1"],"moves":[[1,1],[5,125],[13,137],[18,133],[22,132],[26,135],[31,48],[36,384],[40,439],[56,142]]},
      "311":{"name":"正电拍拍","types":["electric"],"stats":[60,50,40,85,75,95],"sp":"sp:311","root":311,"reg":"hoenn","rank":["electric:1"],"moves":[[1,553],[5,127],[9,125],[14,137],[19,133],[23,134],[27,135],[32,93],[37,132],[41,384],[45,439],[51,142]]},
      "312":{"name":"負电拍拍","types":["electric"],"stats":[60,40,50,75,85,95],"sp":"sp:312","root":312,"reg":"hoenn","rank":["electric:1"],"moves":[[1,553],[6,127],[10,125],[14,137],[19,133],[24,134],[28,135],[32,93],[37,132],[42,384],[46,439],[51,142]]},
      "313":{"name":"电萤虫","types":["bug"],"stats":[65,73,75,47,85,85],"sp":"sp:313","root":313,"reg":"hoenn","rank":["bug:1"],"moves":[[1,1],[8,199],[15,69],[19,235],[23,62],[29,238],[34,86],[38,237],[42,214],[60,21]]},
      "314":{"name":"甜甜萤","types":["bug"],"stats":[65,47,75,73,85,85],"sp":"sp:314","root":314,"reg":"hoenn","rank":["bug:1"],"moves":[[1,1],[15,69],[20,76],[33,238],[40,77],[44,214],[49,210]]},
      "315":{"name":"毒蔷薇","types":["grass","poison"],"stats":[50,60,45,100,80,65],"sp":"sp:315","root":315,"reg":"hoenn","rank":["grass:0","poison:0"],"moves":[[1,217],[5,67],[9,226],[14,78],[19,8],[23,230],[27,10],[32,17],[40,118],[45,19],[50,306],[65,26],[85,23]]},
      "316":{"name":"溶食兽","types":["poison"],"stats":[70,43,53,43,53,40],"sp":"sp:316","root":316,"reg":"hoenn","rank":["poison:0"],"moves":[[1,169],[8,355],[12,356],[25,118],[30,25],[34,19],[45,229],[65,121]]},
      "317":{"name":"吞食兽","types":["poison"],"stats":[100,73,83,73,83,55],"sp":"sp:317","root":317,"reg":"hoenn","rank":["poison:1"],"moves":[[1,169],[6,162],[10,355],[14,356],[25,118],[30,25],[37,19],[45,229],[65,121]]},
      "318":{"name":"利牙鱼","types":["water","dark"],"stats":[45,90,20,65,20,65],"sp":"sp:318","root":318,"reg":"hoenn","rank":["water:0","dark:0"],"moves":[[1,460],[6,264],[11,222],[15,50],[19,311],[24,84],[29,447],[33,275],[37,102],[42,277],[47,16]]},
      "319":{"name":"巨牙鲨","types":["water","dark"],"stats":[70,120,40,95,40,95],"sp":"sp:319","root":319,"reg":"hoenn","rank":["water:1","dark:1"],"moves":[[1,460],[5,264],[10,222],[15,50],[19,311],[23,84],[28,447],[33,37],[37,369],[41,275],[46,102],[51,277],[55,16],[65,57],[85,59]]},
      "320":{"name":"吼吼鲸","types":["water"],"stats":[130,70,35,70,35,60],"sp":"sp:320","root":320,"reg":"hoenn","rank":["water:0"],"moves":[[6,220],[10,145],[14,45],[19,50],[24,322],[28,311],[32,379],[37,324],[42,162],[56,57],[76,557]]},
      "321":{"name":"吼鲸王","types":["water"],"stats":[170,90,45,90,45,60],"sp":"sp:321","root":321,"reg":"hoenn","rank":["water:1"],"moves":[[6,220],[11,145],[15,45],[19,50],[24,322],[29,311],[33,379],[37,324],[42,162],[56,57],[76,557]]},
      "322":{"name":"呆火驼","types":["fire","ground"],"stats":[60,60,40,65,45,35],"sp":"sp:322","root":322,"reg":"hoenn","rank":["fire:0","ground:0"],"moves":[[1,1],[6,28],[12,148],[16,147],[20,34],[25,204],[30,441],[34,158],[39,16],[44,38],[48,208],[65,154],[70,40],[85,21],[89,271],[93,41]]},
      "323":{"name":"喷火驼","types":["fire","ground"],"stats":[70,100,70,105,75,40],"sp":"sp:323","root":323,"reg":"hoenn","rank":["fire:1","ground:1"],"moves":[[1,1],[5,28],[12,148],[17,147],[21,34],[26,204],[31,441],[35,158],[39,16],[44,316],[49,38],[53,208],[65,154],[70,40],[85,21],[89,271],[93,41],[98,480]]},
      "324":{"name":"煤炭龟","types":["fire"],"stats":[70,85,140,85,70,20],"sp":"sp:324","root":324,"reg":"hoenn","rank":["fire:0"],"moves":[[1,366],[5,28],[10,47],[15,33],[19,34],[23,414],[28,441],[33,162],[40,38],[48,208],[65,39],[85,480]]},
      "325":{"name":"跳跳猪","types":["psychic"],"stats":[60,25,35,70,80,60],"sp":"sp:325","root":325,"reg":"hoenn","rank":["psychic:0"],"moves":[[7,65],[14,70],[22,199],[29,249],[34,558],[40,197],[44,239],[50,324],[70,295]]},
      "326":{"name":"噗噗猪","types":["psychic"],"stats":[80,45,65,90,110,80],"sp":"sp:326","root":326,"reg":"hoenn","rank":["psychic:1"],"moves":[[7,65],[14,70],[22,199],[29,249],[34,558],[46,197],[52,239],[60,324],[80,295]]},
      "327":{"name":"晃晃斑","types":["normal"],"stats":[60,60,60,60,60,60],"sp":"sp:327","root":327,"reg":"hoenn","rank":["normal:0"],"moves":[[1,1],[10,200],[15,70],[19,411],[23,273],[28,162],[33,240],[37,387],[50,378],[70,21]]},
      "328":{"name":"大颚蚁","types":["ground"],"stats":[45,100,45,45,45,10],"sp":"sp:328","root":328,"reg":"hoenn","rank":["ground:0"],"moves":[[1,220],[5,200],[12,159],[17,161],[21,316],[25,160],[30,148],[35,152],[39,102],[44,244],[49,443],[63,154],[83,164]]},
      "329":{"name":"超音波幼虫","types":["ground","dragon"],"stats":[50,70,50,50,50,70],"sp":"sp:329","root":329,"reg":"hoenn","rank":["ground:1","dragon:1"],"moves":[[1,220],[5,200],[12,159],[17,161],[22,30],[26,148],[31,316],[36,64],[40,449],[44,152],[49,77],[54,102],[58,244],[62,472],[67,443],[72,387],[76,154],[80,471],[85,541],[90,90],[94,164]]},
      "330":{"name":"沙漠蜻蜓","types":["ground","dragon"],"stats":[80,100,80,80,80,100],"sp":"sp:330","root":330,"reg":"hoenn","rank":["ground:1","dragon:1"],"moves":[[1,220],[6,200],[12,159],[17,161],[22,30],[26,148],[30,316],[35,64],[40,449],[44,152],[48,77],[53,102],[58,244],[62,443],[66,472],[71,387],[76,154],[80,471],[85,541],[90,90],[95,164]]},
      "331":{"name":"刺球仙人掌","types":["grass"],"stats":[50,85,40,85,40,35],"sp":"sp:331","root":331,"reg":"hoenn","rank":["grass:0"],"moves":[[1,78],[6,217],[15,303],[19,304],[24,8],[29,233],[33,25],[37,559],[42,200],[47,15],[51,240],[55,454],[60,306],[65,22],[82,23]]},
      "332":{"name":"梦歌仙人掌","types":["grass","dark"],"stats":[70,115,60,115,60,55],"sp":"sp:332","root":332,"reg":"hoenn","rank":["grass:1","dark:1"],"moves":[[1,78],[6,217],[15,357],[19,303],[23,304],[28,501],[33,8],[37,297],[41,233],[46,25],[51,502],[55,369],[59,15],[64,454],[69,306],[73,503],[78,22],[85,23]]},
      "333":{"name":"青绵鸟","types":["normal","flying"],"stats":[45,40,60,40,75,50],"sp":"sp:333","root":333,"reg":"hoenn","rank":["normal:0","flying:0"],"moves":[[1,104],[5,220],[10,182],[15,81],[19,338],[23,93],[28,105],[33,30],[37,175],[41,397],[46,433],[51,216],[55,16],[60,423],[65,193],[69,99],[73,43],[85,224]]},
      "334":{"name":"七夕青鸟","types":["dragon","flying"],"stats":[75,70,90,70,105,80],"sp":"sp:334","root":334,"reg":"hoenn","rank":["dragon:1","flying:1"],"moves":[[1,104],[5,220],[9,182],[14,81],[19,338],[23,93],[27,105],[32,30],[37,175],[41,397],[46,433],[51,216],[55,16],[59,193],[64,99],[69,423],[73,43],[85,90],[90,224],[95,525],[99,100]]},
      "335":{"name":"猫鼬斩","types":["normal"],"stats":[73,115,60,60,60,90],"sp":"sp:335","root":335,"reg":"hoenn","rank":["normal:0"],"moves":[[1,27],[8,146],[12,82],[16,32],[21,105],[26,37],[30,296],[35,155],[40,300],[44,87],[48,162],[53,16],[65,263],[85,21]]},
      "336":{"name":"饭匙蛇","types":["poison"],"stats":[73,100,60,100,60,65],"sp":"sp:336","root":336,"reg":"hoenn","rank":["poison:0"],"moves":[[1,108],[6,48],[11,365],[15,111],[20,244],[25,109],[29,10],[33,248],[38,25],[43,102],[47,229],[65,121]]},
      "337":{"name":"月石","types":["rock","psychic"],"stats":[90,55,65,95,85,70],"sp":"sp:337","root":337,"reg":"hoenn","rank":["rock:1","psychic:1"],"moves":[[1,1],[6,374],[11,65],[15,249],[19,193],[24,273],[29,282],[33,239],[50,295]]},
      "338":{"name":"太阳岩","types":["rock","psychic"],"stats":[90,95,85,55,65,70],"sp":"sp:338","root":338,"reg":"hoenn","rank":["rock:1","psychic:1"],"moves":[[1,65],[5,1],[10,374],[15,273],[19,316],[23,238],[30,317],[50,318],[70,271],[85,22]]},
      "339":{"name":"泥泥鳅","types":["water","ground"],"stats":[50,48,43,46,41,60],"sp":"sp:339","root":339,"reg":"hoenn","rank":["water:0","ground:0"],"moves":[[1,159],[5,45],[12,50],[17,116],[22,147],[26,54],[30,150],[50,154],[65,57],[85,295]]},
      "340":{"name":"鲶鱼王","types":["water","ground"],"stats":[110,78,73,76,71,60],"sp":"sp:340","root":340,"reg":"hoenn","rank":["water:1","ground:1"],"moves":[[1,159],[6,45],[12,50],[16,116],[21,147],[26,54],[30,150],[34,238],[50,154],[65,57],[85,295],[90,168]]},
      "341":{"name":"龙虾小兵","types":["water"],"stats":[43,80,65,50,35,35],"sp":"sp:341","root":341,"reg":"hoenn","rank":["water:0"],"moves":[[1,45],[7,377],[12,52],[16,297],[20,339],[28,248],[33,275],[40,102],[60,381]]},
      "342":{"name":"铁螯龙虾","types":["water","dark"],"stats":[63,120,85,90,55,55],"sp":"sp:342","root":342,"reg":"hoenn","rank":["water:1","dark:1"],"moves":[[1,45],[5,93],[10,377],[15,52],[19,357],[24,197],[29,501],[33,297],[37,339],[42,248],[47,502],[51,275],[55,102],[65,381]]},
      "343":{"name":"天秤偶","types":["ground","psychic"],"stats":[40,40,55,40,70,55],"sp":"sp:343","root":343,"reg":"hoenn","rank":["ground:0","psychic:0"],"moves":[[1,159],[5,47],[10,65],[15,314],[19,160],[23,148],[28,70],[33,205],[37,158],[45,239],[65,154]]},
      "344":{"name":"念力土偶","types":["ground","psychic"],"stats":[60,70,105,70,120,75],"sp":"sp:344","root":344,"reg":"hoenn","rank":["ground:1","psychic:1"],"moves":[[1,159],[5,47],[9,65],[14,314],[19,160],[23,148],[27,70],[32,205],[37,158],[41,443],[45,239],[65,154],[85,295]]},
      "345":{"name":"触手百合","types":["rock","grass"],"stats":[66,41,77,61,87,23],"sp":"sp:345","root":345,"reg":"hoenn","rank":["rock:2","grass:2"],"moves":[[1,108],[6,220],[10,225],[14,199],[19,415],[24,314],[28,230],[32,420],[37,226],[42,311],[46,17],[50,306],[64,22]]},
      "346":{"name":"摇篮百合","types":["rock","grass"],"stats":[86,81,97,81,107,43],"sp":"sp:346","root":346,"reg":"hoenn","rank":["rock:2","grass:2"],"moves":[[1,108],[6,220],[11,225],[15,199],[19,415],[24,314],[29,230],[33,226],[37,311],[42,316],[47,233],[51,317],[55,15],[60,306],[65,318],[85,22]]},
      "347":{"name":"太古羽虫","types":["rock","bug"],"stats":[45,95,50,40,50,75],"sp":"sp:347","root":347,"reg":"hoenn","rank":["rock:2","bug:2"],"moves":[[1,146],[5,27],[10,45],[15,415],[19,32],[23,314],[28,62],[33,311],[37,37],[41,316],[46,155],[50,317],[54,87]]},
      "348":{"name":"太古盔甲","types":["rock","bug"],"stats":[75,125,100,70,80,45],"sp":"sp:348","root":348,"reg":"hoenn","rank":["rock:2","bug:2"],"moves":[[1,146],[5,27],[9,45],[14,415],[19,32],[23,314],[27,62],[32,311],[36,37],[40,316],[45,155],[50,317],[54,87],[65,318]]},
      "349":{"name":"丑丑鱼","types":["water"],"stats":[20,15,20,10,55,80],"sp":"sp:349","root":349,"reg":"hoenn","rank":["water:2"],"moves":[[15,446],[20,274],[24,1],[28,50],[33,311],[37,378],[41,275]]},
      "350":{"name":"美纳斯","types":["water"],"stats":[95,60,79,100,125,81],"sp":"sp:350","root":350,"reg":"hoenn","rank":["water:2"],"moves":[[4,182],[9,108],[13,95],[17,1],[22,446],[27,274],[31,50],[35,311],[40,378],[45,254],[49,255],[60,57]]},
      "351":{"name":"飘浮泡泡","types":["normal"],"stats":[70,70,70,70,70,70],"sp":"sp:351","root":351,"reg":"hoenn","rank":["normal:2"],"moves":[[1,1],[10,28],[15,45],[19,434],[23,56],[35,57],[55,353],[65,40],[69,43]]},
      "352":{"name":"变隐龙","types":["normal"],"stats":[60,90,70,60,120,40],"sp":"sp:352","root":352,"reg":"hoenn","rank":["normal:1"],"moves":[[1,365],[5,27],[10,501],[15,486],[19,36],[23,70],[28,420],[33,37],[37,300],[41,539],[46,240],[51,503]]},
      "353":{"name":"怨影娃娃","types":["ghost"],"stats":[44,75,35,63,33,45],"sp":"sp:353","root":353,"reg":"hoenn","rank":["ghost:0"],"moves":[[1,220],[5,297],[9,287],[16,202],[21,486],[25,203],[30,370],[38,240],[48,540],[65,550]]},
      "354":{"name":"诅咒娃娃","types":["ghost"],"stats":[64,115,65,83,63,65],"sp":"sp:354","root":354,"reg":"hoenn","rank":["ghost:1"],"moves":[[1,220],[7,287],[16,202],[20,486],[25,203],[30,370],[34,539],[38,297],[43,240],[53,540],[65,550]]},
      "355":{"name":"夜巡灵","types":["ghost"],"stats":[20,40,90,30,90,25],"sp":"sp:355","root":355,"reg":"hoenn","rank":["ghost:0"],"moves":[[1,220],[8,486],[13,199],[17,287],[21,197],[26,202],[32,203],[40,370],[45,540],[65,550],[85,295]]},
      "356":{"name":"彷徨夜灵","types":["ghost"],"stats":[40,70,130,60,130,25],"sp":"sp:356","root":356,"reg":"hoenn","rank":["ghost:1"],"moves":[[1,220],[8,486],[13,199],[17,287],[21,197],[26,202],[32,203],[37,372],[42,370],[47,540],[65,550],[85,295]]},
      "357":{"name":"热带龙","types":["grass","flying"],"stats":[99,68,83,72,87,51],"sp":"sp:357","root":357,"reg":"hoenn","rank":["grass:1","flying:1"],"moves":[[1,73],[5,6],[10,323],[15,467],[19,8],[30,433],[41,162],[46,99],[65,43],[85,90],[90,22],[95,23]]},
      "358":{"name":"风铃铃","types":["psychic"],"stats":[75,50,80,95,90,65],"sp":"sp:358","root":358,"reg":"hoenn","rank":["psychic:1"],"moves":[[1,108],[5,220],[9,65],[15,70],[20,16],[24,205],[32,387],[45,239],[65,295]]},
      "359":{"name":"阿勃梭鲁","types":["dark"],"stats":[65,130,60,75,60,75],"sp":"sp:359","root":359,"reg":"hoenn","rank":["dark:1"],"moves":[[1,127],[10,297],[25,37],[30,248],[35,517],[40,475],[45,503]]},
      "360":{"name":"小果然","types":["psychic"],"stats":[95,23,48,23,48,23],"sp":"sp:360","root":360,"reg":"hoenn","rank":["psychic:0"],"moves":[[1,65]]},
      "361":{"name":"雪童子","types":["ice"],"stats":[50,50,50,50,50,50],"sp":"sp:361","root":361,"reg":"hoenn","rank":["ice:0"],"moves":[[1,220],[5,434],[10,56],[15,349],[30,351],[34,352],[39,345],[43,48],[55,102],[65,353]]},
      "362":{"name":"冰鬼护","types":["ice"],"stats":[80,80,80,80,80,80],"sp":"sp:362","root":362,"reg":"hoenn","rank":["ice:1"],"moves":[[1,220],[5,434],[9,56],[15,349],[23,562],[30,351],[35,352],[40,345],[44,48],[55,102],[68,353]]},
      "363":{"name":"海豹球","types":["ice","water"],"stats":[70,40,50,55,50,25],"sp":"sp:363","root":363,"reg":"hoenn","rank":["ice:0","water:0"],"moves":[[1,145],[8,45],[12,434],[17,342],[22,50],[26,436],[30,311],[35,344],[40,162],[44,255],[60,353]]},
      "364":{"name":"海魔狮","types":["ice","water"],"stats":[90,60,70,75,70,45],"sp":"sp:364","root":364,"reg":"hoenn","rank":["ice:1","water:1"],"moves":[[1,145],[8,45],[12,434],[16,342],[21,50],[26,436],[30,311],[34,344],[40,162],[46,255],[65,353]]},
      "365":{"name":"帝牙海狮","types":["ice","water"],"stats":[110,80,90,95,90,65],"sp":"sp:365","root":365,"reg":"hoenn","rank":["ice:1","water:1"],"moves":[[1,145],[8,45],[13,434],[17,447],[21,342],[26,50],[31,436],[35,311],[39,344],[44,351],[49,275],[53,162],[57,255],[65,353],[69,57]]},
      "366":{"name":"珍珠贝","types":["water"],"stats":[35,64,85,74,55,32],"sp":"sp:366","root":366,"reg":"hoenn","rank":["water:0"],"moves":[[1,446],[5,45],[15,50],[20,311],[30,275],[34,254],[45,255]]},
      "367":{"name":"猎斑鱼","types":["water"],"stats":[55,104,105,94,75,52],"sp":"sp:367","root":367,"reg":"hoenn","rank":["water:1"],"moves":[[1,446],[5,45],[9,48],[14,50],[19,447],[23,311],[27,240],[32,379],[36,102],[40,54],[59,57]]},
      "368":{"name":"樱花鱼","types":["water"],"stats":[55,84,105,114,75,52],"sp":"sp:368","root":368,"reg":"hoenn","rank":["water:1"],"moves":[[1,446],[6,45],[10,65],[14,185],[19,50],[23,311],[30,254],[35,239],[45,255],[65,57]]},
      "369":{"name":"古空棘鱼","types":["water","rock"],"stats":[100,90,130,45,65,55],"sp":"sp:369","root":369,"reg":"hoenn","rank":["water:1","rock:1"],"moves":[[1,1],[6,45],[10,420],[15,50],[20,311],[25,314],[29,379],[33,16],[38,316],[43,317],[47,54],[51,378],[60,21],[80,497]]},
      "370":{"name":"爱心鱼","types":["water"],"stats":[43,30,55,40,65,97],"sp":"sp:370","root":370,"reg":"hoenn","rank":["water:0"],"moves":[[1,1],[6,45],[15,481],[19,50],[23,563],[28,185],[33,311],[37,378],[41,254],[46,128],[51,16],[55,255],[65,57]]},
      "371":{"name":"宝贝龙","types":["dragon"],"stats":[45,75,60,40,30,50],"sp":"sp:371","root":371,"reg":"hoenn","rank":["dragon:2"],"moves":[[1,264],[5,28],[10,48],[15,30],[19,449],[23,56],[28,102],[33,472],[37,238],[45,38],[65,90],[85,21]]},
      "372":{"name":"甲壳龙","types":["dragon"],"stats":[65,95,100,60,50,50],"sp":"sp:372","root":372,"reg":"hoenn","rank":["dragon:2"],"moves":[[1,264],[5,28],[9,48],[14,30],[19,449],[23,56],[27,102],[33,472],[39,238],[53,38],[73,90],[85,21]]},
      "373":{"name":"暴飞龙","types":["dragon","flying"],"stats":[95,135,80,110,80,100],"sp":"sp:373","root":373,"reg":"hoenn","rank":["dragon:2","flying:2"],"moves":[[1,264],[6,28],[10,48],[14,30],[19,449],[24,56],[28,102],[33,472],[39,238],[50,99],[55,38],[75,90],[85,21]]},
      "374":{"name":"铁哑铃","types":["steel","psychic"],"stats":[40,55,80,35,60,30],"sp":"sp:374","root":374,"reg":"hoenn","rank":["steel:2","psychic:2"],"moves":[[1,1],[6,16],[21,238],[30,462]]},
      "375":{"name":"金属怪","types":["steel","psychic"],"stats":[60,75,100,55,80,50],"sp":"sp:375","root":375,"reg":"hoenn","rank":["steel:2","psychic:2"],"moves":[[1,65],[5,1],[10,238],[14,32],[18,153],[23,60],[28,82],[32,16],[36,462],[50,192],[70,443],[85,295]]},
      "376":{"name":"巨金怪","types":["steel","psychic"],"stats":[80,135,130,95,90,70],"sp":"sp:376","root":376,"reg":"hoenn","rank":["steel:2","psychic:2"],"moves":[[1,65],[5,1],[10,238],[15,32],[19,153],[23,60],[28,82],[33,16],[37,462],[45,476],[52,192],[65,417],[82,443]]},
      "377":{"name":"雷吉洛克","types":["rock"],"stats":[80,100,200,50,100,50],"lg":true,"sp":"sp:377","root":377,"reg":"hoenn","rank":["rock:3"],"moves":[[1,133],[5,374],[9,148],[15,314],[20,323],[24,316],[30,317],[50,417],[65,318],[72,443],[85,143],[90,164]]},
      "378":{"name":"雷吉艾斯","types":["ice"],"stats":[80,50,100,100,200,50],"lg":true,"sp":"sp:378","root":378,"reg":"hoenn","rank":["ice:3"],"moves":[[1,133],[6,342],[10,148],[14,420],[19,436],[24,323],[28,345],[44,417],[64,353],[72,443],[85,164],[89,143]]},
      "379":{"name":"雷吉斯奇鲁","types":["steel"],"stats":[80,75,150,75,150,50],"lg":true,"sp":"sp:379","root":379,"reg":"hoenn","rank":["steel:3"],"moves":[[1,32],[6,133],[11,148],[15,420],[19,323],[24,60],[29,462],[44,322],[64,417],[72,443],[85,164],[89,143]]},
      "380":{"name":"拉帝亚斯","types":["dragon","psychic"],"stats":[80,80,90,110,130,110],"lg":true,"sp":"sp:380","root":380,"reg":"hoenn","rank":["dragon:3","psychic:3"],"moves":[[1,172],[5,281],[15,524],[20,65],[25,30],[30,475],[35,282],[40,564],[45,423],[65,90],[85,295],[89,525]]},
      "381":{"name":"拉帝欧斯","types":["dragon","psychic"],"stats":[80,90,80,130,110,110],"lg":true,"sp":"sp:381","root":381,"reg":"hoenn","rank":["dragon:3","psychic:3"],"moves":[[1,172],[5,281],[15,524],[20,65],[25,30],[30,330],[35,282],[40,565],[45,423],[65,295],[85,525]]},
      "382":{"name":"盖欧卡","types":["water"],"stats":[100,100,90,150,140,90],"lg":true,"sp":"sp:382","root":382,"reg":"hoenn","rank":["water:3"],"moves":[[1,162],[6,420],[10,50],[21,453],[36,345],[56,567],[76,21],[90,557]]},
      "383":{"name":"固拉多","types":["ground"],"stats":[100,150,140,100,90,90],"lg":true,"sp":"sp:383","root":383,"reg":"hoenn","rank":["ground:3"],"moves":[[1,161],[6,420],[10,441],[14,158],[20,37],[40,154],[60,417],[72,40],[85,22],[90,568],[94,480]]},
      "384":{"name":"烈空坐","types":["dragon","flying"],"stats":[105,150,90,150,90,95],"lg":true,"sp":"sp:384","root":384,"reg":"hoenn","rank":["dragon:3","flying:3"],"moves":[[1,95],[6,420],[11,42],[15,102],[19,449],[24,472],[29,272],[36,423],[45,213],[63,99],[72,43],[85,569],[89,90],[94,525],[99,443]]},
      "385":{"name":"基拉祈","types":["steel","psychic"],"stats":[100,100,100,100,100,100],"lg":true,"sp":"sp:385","root":385,"reg":"hoenn","rank":["steel:3","psychic:3"],"moves":[[1,65],[7,93],[15,70],[28,238],[32,60],[42,239],[49,192],[69,295],[85,21],[98,570]]},
      "386":{"name":"代欧奇希斯","types":["psychic"],"stats":[50,150,50,150,50,150],"lg":true,"sp":386,"root":386,"reg":"hoenn","rank":["psychic:3"],"moves":[[1,108],[7,287],[15,172],[20,70],[25,297],[29,282],[33,239],[51,443],[71,571]]},
      "387":{"name":"草苗龟","types":["grass"],"stats":[55,68,64,45,55,31],"sp":"sp:387","root":387,"reg":"sinnoh","rank":["grass:2"],"moves":[[1,1],[6,537],[13,6],[21,48],[30,233],[35,15],[39,102],[57,23]]},
      "388":{"name":"树林龟","types":["grass"],"stats":[75,89,85,55,65,36],"sp":"sp:388","root":388,"reg":"sinnoh","rank":["grass:2"],"moves":[[1,1],[6,537],[13,6],[22,48],[30,233],[35,15],[42,102],[62,23]]},
      "389":{"name":"土台龟","types":["grass","ground"],"stats":[95,109,105,75,85,56],"sp":"sp:389","root":389,"reg":"sinnoh","rank":["grass:2","ground:2"],"moves":[[1,1],[6,537],[13,6],[22,48],[30,233],[35,15],[45,102],[65,154],[85,23],[90,546]]},
      "390":{"name":"小火焰猴","types":["fire"],"stats":[44,58,44,58,44,61],"sp":"sp:390","root":390,"reg":"sinnoh","rank":["fire:2"],"moves":[[1,27],[7,28],[12,572],[17,33],[21,36],[25,34],[30,469],[35,404],[39,479],[43,397],[48,338],[53,208],[65,40],[85,271],[90,41]]},
      "391":{"name":"猛火猴","types":["fire","fighting"],"stats":[64,78,52,78,52,81],"sp":"sp:391","root":391,"reg":"sinnoh","rank":["fire:2","fighting:2"],"moves":[[1,27],[7,28],[12,572],[17,400],[22,33],[26,256],[30,34],[35,258],[40,36],[44,469],[48,298],[53,404],[58,479],[62,397],[67,208],[72,338],[76,40],[85,263],[90,271],[95,41]]},
      "392":{"name":"烈焰猴","types":["fire","fighting"],"stats":[76,104,71,104,71,108],"sp":"sp:392","root":392,"reg":"sinnoh","rank":["fire:2","fighting:2"],"moves":[[1,27],[7,28],[12,572],[16,400],[21,33],[26,256],[30,34],[34,258],[39,36],[44,86],[48,469],[53,298],[58,404],[62,479],[66,397],[71,208],[76,338],[80,40],[85,263],[90,271],[95,573],[99,41]]},
      "393":{"name":"波加曼","types":["water"],"stats":[53,51,53,61,56,40],"sp":"sp:393","root":393,"reg":"sinnoh","rank":["water:2"],"moves":[[1,169],[8,45],[15,104],[19,274],[23,50],[28,52],[33,81],[37,275],[42,254],[47,106],[59,57]]},
      "394":{"name":"波皇子","types":["water"],"stats":[64,66,68,81,76,50],"sp":"sp:394","root":394,"reg":"sinnoh","rank":["water:2"],"moves":[[1,169],[8,45],[15,104],[20,274],[24,50],[29,32],[34,52],[38,81],[42,275],[47,254],[52,106],[65,57]]},
      "395":{"name":"帝王拿波","types":["water","steel"],"stats":[84,86,88,111,101,60],"sp":"sp:395","root":395,"reg":"sinnoh","rank":["water:2","steel:2"],"moves":[[1,169],[5,460],[10,45],[15,104],[19,274],[23,50],[28,52],[33,32],[37,81],[41,512],[46,60],[51,254],[55,106],[65,57]]},
      "396":{"name":"姆克儿","types":["normal","flying"],"stats":[40,55,30,30,30,60],"sp":"sp:396","root":396,"reg":"sinnoh","rank":["normal:0","flying:0"],"moves":[[1,1],[9,218],[29,16],[34,433],[50,224],[70,21]]},
      "397":{"name":"姆克鸟","types":["normal","flying"],"stats":[55,75,50,40,40,80],"sp":"sp:397","root":397,"reg":"sinnoh","rank":["normal:1","flying:1"],"moves":[[1,1],[9,218],[29,433],[33,16],[53,224],[73,21]]},
      "398":{"name":"姆克鹰","types":["normal","flying"],"stats":[85,120,70,50,60,100],"sp":"sp:398","root":398,"reg":"sinnoh","rank":["normal:1","flying:1"],"moves":[[1,1],[9,218],[29,433],[33,16],[53,263],[73,224],[85,21]]},
      "399":{"name":"大牙狸","types":["normal"],"stats":[59,45,40,35,40,31],"sp":"sp:399","root":399,"reg":"sinnoh","rank":["normal:0"],"moves":[[1,1],[9,145],[14,56],[19,574],[25,102],[29,16],[34,103],[53,164],[101,575]]},
      "400":{"name":"大尾狸","types":["normal","water"],"stats":[79,85,60,55,60,71],"sp":"sp:400","root":400,"reg":"sinnoh","rank":["normal:1","water:1"],"moves":[[1,1],[9,145],[13,45],[18,56],[23,50],[27,574],[32,102],[37,275],[41,16],[45,103],[58,164]]},
      "401":{"name":"圆法师","types":["bug"],"stats":[37,25,41,25,41,25],"sp":"sp:401","root":401,"reg":"sinnoh","rank":["bug:0"],"moves":[[1,1],[6,69],[16,62],[30,236],[35,237]]},
      "402":{"name":"音箱蟀","types":["bug"],"stats":[77,85,51,55,51,65],"sp":"sp:402","root":402,"reg":"sinnoh","rank":["bug:1"],"moves":[[1,1],[6,69],[10,146],[14,217],[19,223],[24,175],[28,37],[42,248]]},
      "403":{"name":"小猫怪","types":["electric"],"stats":[45,65,34,40,34,45],"sp":"sp:403","root":403,"reg":"sinnoh","rank":["electric:0"],"moves":[[1,1],[6,123],[12,48],[16,133],[20,134],[25,135],[30,461],[34,125],[38,102],[48,140]]},
      "404":{"name":"勒克猫","types":["electric"],"stats":[60,85,49,60,49,60],"sp":"sp:404","root":404,"reg":"sinnoh","rank":["electric:1"],"moves":[[1,1],[5,123],[12,48],[17,133],[21,134],[25,135],[30,461],[35,102],[42,125],[55,140]]},
      "405":{"name":"伦琴猫","types":["electric"],"stats":[80,120,79,95,79,70],"sp":"sp:405","root":405,"reg":"sinnoh","rank":["electric:1"],"moves":[[1,1],[5,123],[12,48],[17,133],[22,134],[26,135],[30,461],[35,139],[48,125],[55,102],[65,576]]},
      "406":{"name":"含羞苞","types":["grass","poison"],"stats":[40,30,35,50,70,55],"sp":"sp:406","root":406,"reg":"sinnoh","rank":["grass:0","poison:0"],"moves":[[1,217],[6,67],[13,226],[17,230],[22,10],[30,17],[45,19],[49,306],[65,22],[85,23]]},
      "407":{"name":"罗丝雷朵","types":["grass","poison"],"stats":[60,70,65,125,105,90],"sp":"sp:407","root":407,"reg":"sinnoh","rank":["grass:1","poison:1"],"moves":[[1,217],[6,67],[11,226],[15,78],[19,8],[24,230],[28,10],[32,17],[40,118],[45,19],[49,306],[65,26],[85,23]]},
      "408":{"name":"头盖龙","types":["rock"],"stats":[67,125,40,30,30,58],"sp":"sp:408","root":408,"reg":"sinnoh","rank":["rock:2"],"moves":[[1,56],[10,528],[15,82],[19,415],[23,314],[28,16],[33,84],[37,316],[41,317],[46,238],[57,497]]},
      "409":{"name":"战槌龙","types":["rock"],"stats":[97,165,60,65,50,58],"sp":"sp:409","root":409,"reg":"sinnoh","rank":["rock:2"],"moves":[[1,56],[10,528],[15,82],[20,415],[24,314],[28,16],[33,84],[38,316],[42,317],[46,238],[63,497]]},
      "410":{"name":"盾甲龙","types":["rock","steel"],"stats":[30,42,118,42,88,30],"sp":"sp:410","root":410,"reg":"sinnoh","rank":["rock:2","steel:2"],"moves":[[1,1],[15,415],[19,314],[24,16],[30,316],[34,317],[38,249],[43,60],[48,322],[65,141],[69,318]]},
      "411":{"name":"护城龙","types":["rock","steel"],"stats":[60,52,168,47,138,30],"sp":"sp:411","root":411,"reg":"sinnoh","rank":["rock:2","steel:2"],"moves":[[1,1],[15,415],[19,314],[23,16],[30,249],[35,60],[39,316],[43,317],[50,462],[58,322],[65,141],[69,318],[85,547]]},
      "412":{"name":"结草儿","types":["bug"],"stats":[40,29,45,29,45,36],"sp":"sp:412","root":412,"reg":"sinnoh","rank":["bug:0"],"moves":[[10,1],[15,62],[20,411]]},
      "413":{"name":"结草贵妇","types":["bug","grass"],"stats":[60,59,85,79,105,36],"sp":"sp:413","root":413,"reg":"sinnoh","rank":["bug:1","grass:1"],"moves":[[10,1],[15,62],[20,69],[25,230],[29,411],[33,65],[38,6],[42,17],[46,70],[51,378],[56,239],[60,306],[64,77],[70,23]]},
      "414":{"name":"绅士蛾","types":["bug","flying"],"stats":[70,94,50,94,50,66],"sp":"sp:414","root":414,"reg":"sinnoh","rank":["bug:1","flying:1"],"moves":[[10,1],[15,338],[19,105],[24,62],[28,411],[32,65],[37,12],[42,86],[46,70],[50,42],[55,239],[60,237],[64,77]]},
      "415":{"name":"三蜜蜂","types":["bug","flying"],"stats":[30,30,42,30,42,70],"sp":"sp:415","root":415,"reg":"sinnoh","rank":["bug:0","flying:0"],"moves":[[1,73],[5,69],[9,62],[21,77]]},
      "416":{"name":"蜂女王","types":["bug","flying"],"stats":[70,80,102,80,102,40],"sp":"sp:416","root":416,"reg":"sinnoh","rank":["bug:1","flying:1"],"moves":[[1,73],[6,69],[10,62],[14,78],[19,199],[24,82],[28,338],[32,105],[37,36],[42,37],[46,42],[50,77],[55,433],[60,249],[64,118],[68,580],[73,43]]},
      "417":{"name":"帕奇利兹","types":["electric"],"stats":[60,45,70,45,90,95],"sp":"sp:417","root":417,"reg":"sinnoh","rank":["electric:0"],"moves":[[1,123],[6,127],[13,137],[21,93],[25,132],[30,128],[35,384],[39,138],[43,125],[48,103],[53,439],[57,139],[61,574],[66,142]]},
      "418":{"name":"泳圈鼬","types":["water"],"stats":[55,65,35,60,30,85],"sp":"sp:418","root":418,"reg":"sinnoh","rank":["water:0"],"moves":[[1,1],[15,45],[20,274],[25,50],[29,481],[33,48],[38,93],[43,339],[47,275],[51,97],[56,277],[60,54],[64,57],[78,58]]},
      "419":{"name":"浮潜鼬","types":["water"],"stats":[85,105,55,85,50,115],"sp":"sp:419","root":419,"reg":"sinnoh","rank":["water:1"],"moves":[[1,1],[15,45],[19,274],[24,50],[29,481],[33,48],[37,93],[42,102],[46,339],[50,275],[55,277],[60,54],[66,58]]},
      "420":{"name":"樱花宝","types":["grass"],"stats":[45,35,45,62,53,35],"sp":"sp:420","root":420,"reg":"sinnoh","rank":["grass:1"],"moves":[[1,1],[6,537],[15,230],[20,8],[30,16],[34,17],[50,22]]},
      "421":{"name":"樱花儿","types":["grass"],"stats":[70,60,70,87,78,85],"sp":"sp:421","root":421,"reg":"sinnoh","rank":["grass:1"],"moves":[[1,1],[6,537],[15,230],[20,8],[30,17],[35,16],[54,22]]},
      "422":{"name":"无壳海兔","types":["water"],"stats":[76,48,48,57,62,34],"sp":"sp:422","root":422,"reg":"sinnoh","rank":["water:0"],"moves":[[1,159],[6,45],[11,116],[15,50],[19,311],[24,411],[29,420],[33,162],[37,275],[42,254],[47,453],[51,158],[55,57]]},
      "423":{"name":"海兔兽","types":["water","ground"],"stats":[111,83,68,92,82,39],"sp":"sp:423","root":423,"reg":"sinnoh","rank":["water:1","ground:1"],"moves":[[1,159],[5,45],[11,116],[16,50],[20,311],[24,411],[29,420],[34,162],[38,150],[42,152],[47,275],[52,254],[56,453],[60,158],[65,154],[69,57]]},
      "424":{"name":"双尾怪手","types":["normal"],"stats":[75,100,66,60,66,115],"sp":"sp:424","root":424,"reg":"sinnoh","rank":["normal:1"],"moves":[[1,27],[8,220],[15,101],[20,36],[30,56],[34,300],[38,357],[45,16],[65,21]]},
      "425":{"name":"飘飘球","types":["ghost","flying"],"stats":[90,50,34,60,44,70],"sp":"sp:425","root":425,"reg":"sinnoh","rank":["ghost:0","flying:0"],"moves":[[1,308],[6,220],[10,73],[14,197],[19,338],[24,287],[28,467],[32,203],[37,370],[41,99]]},
      "426":{"name":"随风球","types":["ghost","flying"],"stats":[150,80,44,90,54,80],"sp":"sp:426","root":426,"reg":"sinnoh","rank":["ghost:1","flying:1"],"moves":[[1,308],[6,220],[11,73],[15,197],[19,338],[24,287],[28,467],[32,203],[37,370],[42,540],[46,42],[50,99]]},
      "427":{"name":"卷卷耳","types":["normal"],"stats":[55,66,44,44,56,85],"sp":"sp:427","root":427,"reg":"sinnoh","rank":["normal:0"],"moves":[[1,169],[15,101],[20,130],[30,397],[34,409],[48,324],[65,341],[85,398]]},
      "428":{"name":"长耳兔","types":["normal"],"stats":[65,76,84,54,96,105],"sp":"sp:428","root":428,"reg":"sinnoh","rank":["normal:1"],"moves":[[1,169],[15,101],[20,130],[30,397],[34,409],[48,324],[65,341],[85,398],[89,399]]},
      "429":{"name":"梦妖魔","types":["ghost"],"stats":[60,60,60,105,105,105],"sp":"sp:429","root":429,"reg":"sinnoh","rank":["ghost:1"],"moves":[[1,65],[10,220],[14,199],[19,287],[24,203],[28,70],[32,370],[37,197],[50,249]]},
      "430":{"name":"乌鸦头头","types":["dark","flying"],"stats":[100,125,52,105,52,71],"sp":"sp:430","root":430,"reg":"sinnoh","rank":["dark:1","flying:1"],"moves":[[1,220],[6,104],[10,82],[15,500],[20,197],[25,218],[29,501],[33,287],[38,42],[43,502],[47,433],[51,99],[56,503],[65,43],[85,224]]},
      "431":{"name":"魅力喵","types":["normal"],"stats":[49,55,42,42,37,85],"sp":"sp:431","root":431,"reg":"sinnoh","rank":["normal:0"],"moves":[[5,27],[13,273],[18,101],[22,105],[26,200],[31,36],[36,397],[41,240],[50,214]]},
      "432":{"name":"东施喵","types":["normal"],"stats":[71,82,64,64,59,112],"sp":"sp:432","root":432,"reg":"sinnoh","rank":["normal:1"],"moves":[[5,27],[13,273],[18,101],[23,105],[27,200],[31,36],[36,397],[41,240],[45,162],[50,214]]},
      "433":{"name":"铃铛响","types":["psychic"],"stats":[45,30,50,65,50,45],"sp":"sp:433","root":433,"reg":"sinnoh","rank":["psychic:1"],"moves":[[1,108],[7,220],[11,65],[30,330],[34,282],[38,387],[45,239],[65,295]]},
      "434":{"name":"臭鼬噗","types":["poison","dark"],"stats":[63,63,47,41,41,74],"sp":"sp:434","root":434,"reg":"sinnoh","rank":["poison:0","dark:0"],"moves":[[1,27],[5,355],[9,7],[14,36],[19,111],[23,197],[27,501],[32,297],[37,37],[41,118],[45,240],[50,502],[55,102],[59,25],[63,503],[68,121]]},
      "435":{"name":"坦克臭鼬","types":["poison","dark"],"stats":[103,93,67,71,61,84],"sp":"sp:435","root":435,"reg":"sinnoh","rank":["poison:1","dark:1"],"moves":[[1,27],[6,355],[10,7],[14,36],[19,111],[24,197],[28,501],[32,297],[37,37],[42,118],[46,240],[50,502],[55,102],[60,25],[64,38],[68,503],[73,121]]},
      "436":{"name":"铜镜怪","types":["steel","psychic"],"stats":[57,24,86,24,86,23],"sp":"sp:436","root":436,"reg":"sinnoh","rank":["steel:0","psychic:0"],"moves":[[1,1],[6,65],[11,199],[15,197],[19,153],[24,273],[29,200],[33,205],[37,60],[42,322],[52,295]]},
      "437":{"name":"青铜钟","types":["steel","psychic"],"stats":[67,89,116,79,116,33],"sp":"sp:437","root":437,"reg":"sinnoh","rank":["steel:1","psychic:1"],"moves":[[1,1],[5,65],[10,199],[15,197],[19,70],[23,153],[28,273],[33,200],[37,205],[41,60],[46,238],[51,462],[55,322],[60,295]]},
      "438":{"name":"盆才怪","types":["rock"],"stats":[50,80,95,10,45,10],"sp":"sp:438","root":438,"reg":"sinnoh","rank":["rock:0"],"moves":[[4,378],[8,374],[15,115],[20,200],[25,314],[29,240],[33,317],[38,256],[56,318],[76,21]]},
      "439":{"name":"魔尼尼","types":["psychic","fairy"],"stats":[20,25,45,70,90,60],"sp":"sp:439","root":439,"reg":"sinnoh","rank":["psychic:0","fairy:0"],"moves":[[1,169],[11,179],[15,65],[28,70],[33,282],[40,240],[44,190],[49,239],[68,295]]},
      "440":{"name":"小福蛋","types":["normal"],"stats":[100,5,5,15,65,30],"sp":"sp:440","root":440,"reg":"sinnoh","rank":["normal:0"],"moves":[[1,169],[8,128],[13,182],[17,215],[22,411],[30,216],[45,387]]},
      "441":{"name":"聒噪鸟","types":["normal","flying"],"stats":[76,65,45,92,42,91],"sp":"sp:441","root":441,"reg":"sinnoh","rank":["normal:1","flying:1"],"moves":[[1,583],[6,213],[13,175]]},
      "442":{"name":"花岩怪","types":["ghost","dark"],"stats":[50,92,108,92,108,35],"sp":"sp:442","root":442,"reg":"sinnoh","rank":["ghost:2","dark:2"],"moves":[[1,82],[5,287],[10,199],[15,486],[19,200],[25,203],[30,502],[45,370],[49,540],[53,503],[58,273],[65,550]]},
      "443":{"name":"圆陆鲨","types":["dragon","ground"],"stats":[58,70,45,40,45,42],"sp":"sp:443","root":443,"reg":"sinnoh","rank":["dragon:2","ground:2"],"moves":[[1,160],[5,1],[9,448],[14,30],[19,449],[23,148],[27,48],[32,37],[37,470],[41,472],[45,152],[54,16],[65,471],[69,154],[85,90]]},
      "444":{"name":"尖牙陆鲨","types":["dragon","ground"],"stats":[68,90,65,50,55,82],"sp":"sp:444","root":444,"reg":"sinnoh","rank":["dragon:2","ground:2"],"moves":[[1,160],[6,1],[10,448],[14,30],[19,449],[24,148],[28,48],[32,470],[37,37],[42,472],[50,152],[58,301],[65,154],[69,16],[74,471],[85,90]]},
      "445":{"name":"烈咬陆鲨","types":["dragon","ground"],"stats":[108,130,95,80,85,102],"sp":"sp:445","root":445,"reg":"sinnoh","rank":["dragon:2","ground:2"],"moves":[[1,160],[6,1],[11,448],[15,30],[19,449],[24,148],[29,48],[33,150],[38,470],[43,102],[47,37],[51,472],[56,152],[62,301],[66,154],[72,16],[82,471],[87,90]]},
      "446":{"name":"小卡比兽","types":["normal"],"stats":[135,85,40,40,85,5],"sp":"sp:446","root":446,"reg":"sinnoh","rank":["normal:1"],"moves":[[1,365],[5,1],[12,210],[17,48],[21,416],[28,162],[33,357],[37,145],[44,378],[49,16],[65,398]]},
      "447":{"name":"利欧路","types":["fighting"],"stats":[40,70,40,35,40,60],"sp":"sp:447","root":447,"reg":"sinnoh","rank":["fighting:1"],"moves":[[1,127],[8,32],[15,572],[20,256],[24,258],[30,298],[50,270],[70,263]]},
      "448":{"name":"路卡利欧","types":["fighting","steel"],"stats":[70,110,70,115,70,90],"sp":"sp:448","root":448,"reg":"sinnoh","rank":["fighting:2","steel:2"],"moves":[[1,127],[8,32],[15,572],[20,256],[25,258],[30,298],[34,60],[39,392],[48,192],[52,423],[56,270],[61,272],[66,473],[70,141],[85,263],[90,586]]},
      "449":{"name":"沙河马","types":["ground"],"stats":[68,72,78,38,42,32],"sp":"sp:449","root":449,"reg":"sinnoh","rank":["ground:0"],"moves":[[1,1],[6,48],[12,160],[16,148],[21,152],[26,102],[30,16],[48,154],[68,21]]},
      "450":{"name":"河马兽","types":["ground"],"stats":[108,112,118,68,72,47],"sp":"sp:450","root":450,"reg":"sinnoh","rank":["ground:1"],"moves":[[1,1],[6,48],[12,160],[16,148],[20,152],[25,102],[30,16],[48,154],[68,21]]},
      "451":{"name":"钳尾蝎","types":["poison","bug"],"stats":[40,50,90,30,55,65],"sp":"sp:451","root":451,"reg":"sinnoh","rank":["poison:0","bug:0"],"moves":[[1,78],[6,511],[11,222],[16,48],[20,62],[24,297],[30,454],[35,25],[39,118],[44,248],[49,87],[53,102]]},
      "452":{"name":"龙王蝎","types":["poison","dark"],"stats":[70,90,110,60,75,95],"sp":"sp:452","root":452,"reg":"sinnoh","rank":["poison:1","dark:1"],"moves":[[1,78],[6,511],[10,222],[15,48],[20,62],[24,297],[30,454],[35,517],[39,25],[43,118],[48,87]]},
      "453":{"name":"不良蛙","types":["poison","fighting"],"stats":[48,61,40,61,40,50],"sp":"sp:453","root":453,"reg":"sinnoh","rank":["poison:0","fighting:0"],"moves":[[1,78],[6,159],[10,220],[15,82],[20,270],[24,7],[28,296],[33,258],[38,256],[42,200],[46,10],[51,240],[56,116],[60,298],[64,25],[69,118],[74,19],[78,229],[82,586],[87,121]]},
      "454":{"name":"毒骷蛙","types":["poison","fighting"],"stats":[83,106,65,86,65,85],"sp":"sp:454","root":454,"reg":"sinnoh","rank":["poison:1","fighting:1"],"moves":[[1,78],[6,159],[10,220],[15,7],[20,82],[25,270],[29,296],[33,258],[38,256],[43,200],[47,10],[51,240],[56,116],[61,489],[65,298],[69,25],[74,118],[79,586],[83,263],[87,121]]},
      "455":{"name":"尖牙笼","types":["grass"],"stats":[74,100,72,90,72,46],"sp":"sp:455","root":455,"reg":"sinnoh","rank":["grass:1"],"moves":[[1,373],[7,48],[12,3],[27,230],[31,17],[36,233],[41,102],[45,306],[65,20]]},
      "456":{"name":"荧光鱼","types":["water"],"stats":[49,49,56,49,61,66],"sp":"sp:456","root":456,"reg":"sinnoh","rank":["water:0"],"moves":[[1,169],[6,45],[15,274],[20,481],[24,311],[28,73],[33,275],[42,86],[46,324],[50,255],[65,57]]},
      "457":{"name":"霓虹鱼","types":["water"],"stats":[69,69,76,69,86,91],"sp":"sp:457","root":457,"reg":"sinnoh","rank":["water:1"],"moves":[[1,169],[6,45],[15,274],[20,481],[25,311],[29,73],[33,275],[45,255],[50,86],[54,324],[65,57]]},
      "458":{"name":"小球飞鱼","types":["water","flying"],"stats":[45,20,50,60,120,50],"sp":"sp:458","root":458,"reg":"sinnoh","rank":["water:2","flying:2"],"moves":[[1,1],[6,45],[10,64],[14,218],[19,199],[24,50],[28,52],[33,56],[38,254],[42,42],[46,16],[51,255],[65,57]]},
      "459":{"name":"雪笠怪","types":["grass","ice"],"stats":[60,62,50,62,60,40],"sp":"sp:459","root":459,"reg":"sinnoh","rank":["grass:0","ice:0"],"moves":[[1,434],[6,537],[15,303],[19,304],[24,8],[29,349],[33,405],[37,17],[42,233],[47,351],[51,15],[55,352],[60,353],[70,389],[85,23]]},
      "460":{"name":"暴雪王","types":["grass","ice"],"stats":[90,92,75,92,85,60],"sp":"sp:460","root":460,"reg":"sinnoh","rank":["grass:1","ice:1"],"moves":[[1,434],[6,537],[15,303],[19,304],[23,8],[28,349],[33,405],[37,17],[41,233],[46,351],[51,15],[55,352],[59,353],[70,389],[85,23]]},
      "461":{"name":"玛狃拉","types":["dark","ice"],"stats":[70,120,65,45,85,125],"sp":"sp:461","root":461,"reg":"sinnoh","rank":["dark:1","ice:1"],"moves":[[1,27],[10,200],[15,349],[20,297],[24,32],[30,36],[35,405],[40,502],[44,351],[48,352],[53,517],[58,519],[62,357],[66,503],[71,37],[80,354]]},
      "462":{"name":"自爆磁怪","types":["electric","steel"],"stats":[70,70,115,130,90,60],"sp":"sp:462","root":462,"reg":"sinnoh","rank":["electric:1","steel:1"],"moves":[[1,1],[5,123],[9,64],[14,125],[19,331],[23,132],[27,333],[32,153],[37,334],[41,139],[45,60],[50,93],[55,242],[63,142],[83,143]]},
      "463":{"name":"大舌舔","types":["normal"],"stats":[110,85,95,80,95,50],"sp":"sp:463","root":463,"reg":"sinnoh","rank":["normal:2"],"moves":[[1,365],[6,145],[10,225],[14,64],[19,264],[24,101],[28,411],[32,323],[37,56],[42,409],[46,297],[56,153],[76,168],[85,20],[89,59]]},
      "464":{"name":"超甲狂犀","types":["ground","rock"],"stats":[115,140,130,55,55,40],"sp":"sp:464","root":464,"reg":"sinnoh","rank":["ground:1","rock:1"],"moves":[[1,1],[6,415],[11,81],[15,148],[19,314],[24,166],[29,416],[33,150],[37,317],[42,152],[46,16],[60,417],[65,154],[70,318],[75,587],[85,167]]},
      "465":{"name":"巨蔓藤","types":["grass"],"stats":[100,100,125,110,50,50],"sp":"sp:465","root":465,"reg":"sinnoh","rank":["grass:1"],"moves":[[1,373],[5,217],[10,67],[15,65],[19,226],[23,230],[28,3],[32,12],[36,420],[41,297],[46,233],[50,15],[54,17],[59,14],[64,115],[68,306],[72,20],[85,22],[90,23]]},
      "466":{"name":"电击魔兽","types":["electric"],"stats":[75,123,67,95,85,95],"sp":"sp:466","root":466,"reg":"sinnoh","rank":["electric:2"],"moves":[[1,127],[5,123],[12,93],[17,133],[21,134],[25,132],[30,135],[35,125],[39,138],[43,256],[48,140],[64,440],[68,576]]},
      "467":{"name":"鸭嘴炎兽","types":["fire"],"stats":[75,95,67,125,95,83],"sp":"sp:467","root":467,"reg":"sinnoh","rank":["fire:2"],"moves":[[1,366],[5,28],[12,200],[17,414],[22,34],[26,199],[30,204],[35,207],[40,441],[44,256],[48,208],[64,443],[69,40],[85,41]]},
      "468":{"name":"波克基斯","types":["fairy","flying"],"stats":[85,50,95,120,115,80],"sp":"sp:468","root":468,"reg":"sinnoh","rank":["fairy:2","flying:2"],"moves":[[1,169],[6,128],[10,492],[15,105],[20,185],[25,420],[30,190],[45,99],[50,42],[70,21]]},
      "469":{"name":"远古巨蜓","types":["bug","flying"],"stats":[86,76,86,116,56,95],"sp":"sp:469","root":469,"reg":"sinnoh","rank":["bug:1","flying:1"],"moves":[[1,1],[6,73],[14,333],[18,467],[22,69],[27,76],[32,64],[36,387],[40,82],[45,42],[50,420],[54,273],[58,77]]},
      "470":{"name":"叶伊布","types":["grass"],"stats":[65,110,130,60,65,95],"sp":"sp:470","root":470,"reg":"sinnoh","rank":["grass:2"],"moves":[[1,1],[5,210],[10,130],[25,8],[29,48],[33,6],[38,56],[43,233],[47,15],[51,16],[56,307],[70,21],[85,478],[90,59]]},
      "471":{"name":"冰伊布","types":["ice"],"stats":[65,60,110,130,95,65],"sp":"sp:471","root":471,"reg":"sinnoh","rank":["ice:2"],"moves":[[1,1],[5,210],[10,130],[15,342],[20,436],[24,93],[28,48],[40,562],[45,345],[65,353]]},
      "472":{"name":"天蝎王","types":["ground","flying"],"stats":[75,95,125,45,75,95],"sp":"sp:472","root":472,"reg":"sinnoh","rank":["ground:1","flying:1"],"moves":[[1,78],[13,127],[17,160],[21,105],[26,148],[30,146],[34,111],[39,297],[44,248],[48,37],[52,86],[57,152],[62,433],[66,87],[70,510],[75,381],[80,154]]},
      "473":{"name":"象牙猪","types":["ice","ground"],"stats":[110,130,80,70,60,80],"sp":"sp:473","root":473,"reg":"sinnoh","rank":["ice:1","ground:1"],"moves":[[1,159],[6,1],[10,434],[14,378],[19,160],[24,360],[28,349],[32,148],[37,81],[42,447],[46,150],[50,351],[55,152],[60,339],[64,16],[68,154],[84,168]]},
      "474":{"name":"多边兽乙型","types":["normal"],"stats":[85,80,70,135,75,90],"sp":"sp:474","root":474,"reg":"sinnoh","rank":["normal:2"],"moves":[[1,1],[15,123],[20,93],[24,70],[28,125],[33,348],[38,216],[42,439],[46,387],[65,443],[85,143]]},
      "475":{"name":"艾路雷朵","types":["psychic","fighting"],"stats":[68,125,65,65,115,80],"sp":"sp:475","root":475,"reg":"sinnoh","rank":["psychic:2","fighting:2"],"moves":[[1,182],[6,65],[11,273],[15,70],[16,185],[19,270],[20,8],[24,256],[29,258],[30,190],[33,105],[37,37],[38,239],[42,475],[47,298],[51,238],[58,295],[62,263]]},
      "476":{"name":"大朝北鼻","types":["rock","steel"],"stats":[60,55,145,75,150,40],"sp":"sp:476","root":476,"reg":"sinnoh","rank":["rock:1","steel:1"],"moves":[[1,1],[6,242],[10,374],[15,331],[20,125],[24,314],[28,137],[33,316],[38,249],[42,60],[46,439],[51,158],[55,545],[70,143],[85,547]]},
      "477":{"name":"黑夜魔灵","types":["ghost"],"stats":[45,100,135,65,135,45],"sp":"sp:477","root":477,"reg":"sinnoh","rank":["ghost:1"],"moves":[[1,220],[8,486],[12,199],[16,287],[21,197],[26,202],[32,203],[42,370],[47,372],[51,540],[65,550],[85,295]]},
      "478":{"name":"雪妖女","types":["ice","ghost"],"stats":[70,80,70,80,70,110],"sp":"sp:478","root":478,"reg":"sinnoh","rank":["ice:1","ghost:1"],"moves":[[1,220],[6,434],[11,56],[15,349],[19,447],[24,185],[30,351],[34,352],[39,203],[44,345],[48,48],[52,199],[57,187],[62,202],[66,102],[70,370],[75,550],[80,353],[85,354]]},
      "479":{"name":"洛托姆","types":["electric","ghost"],"stats":[50,50,77,95,77,91],"sp":479,"root":479,"reg":"sinnoh","rank":["electric:2","ghost:2"],"moves":[[1,220],[5,123],[10,199],[15,133],[19,134],[24,287],[29,132],[33,125],[37,590],[42,135],[47,384],[51,370],[55,139],[60,387],[65,142]]},
      "480":{"name":"由克希","types":["psychic"],"stats":[75,75,130,75,130,95],"lg":true,"sp":"sp:480","root":480,"reg":"sinnoh","rank":["psychic:3"],"moves":[[1,65],[7,93],[21,70],[30,475],[34,591],[38,330],[49,238],[69,378],[84,239],[88,295]]},
      "481":{"name":"艾姆利多","types":["psychic"],"stats":[80,105,105,105,105,80],"lg":true,"sp":"sp:481","root":481,"reg":"sinnoh","rank":["psychic:3"],"moves":[[1,65],[7,93],[21,70],[30,475],[35,591],[39,330],[49,238],[69,239],[85,295]]},
      "482":{"name":"亚克诺姆","types":["psychic"],"stats":[75,125,70,125,70,115],"lg":true,"sp":"sp:482","root":482,"reg":"sinnoh","rank":["psychic:3"],"moves":[[1,65],[7,93],[21,70],[30,475],[35,591],[49,238],[56,387],[76,239],[85,295]]},
      "483":{"name":"帝牙卢卡","types":["steel","dragon"],"stats":[100,120,120,150,100,90],"lg":true,"sp":"sp:483","root":483,"reg":"sinnoh","rank":["steel:3","dragon:3"],"moves":[[1,32],[8,30],[16,420],[24,37],[30,470],[35,462],[40,60],[44,472],[48,423],[53,473],[57,249],[72,158],[85,90],[90,525],[94,592]]},
      "484":{"name":"帕路奇亚","types":["water","dragon"],"stats":[90,120,100,150,120,100],"lg":true,"sp":"sp:484","root":484,"reg":"sinnoh","rank":["water:3","dragon:3"],"moves":[[1,50],[8,30],[15,311],[20,420],[24,37],[30,470],[45,277],[49,423],[53,255],[58,473],[63,249],[72,158],[80,593],[85,525],[90,57]]},
      "485":{"name":"席多蓝恩","types":["fire","steel"],"stats":[91,90,106,130,106,77],"lg":true,"sp":"sp:485","root":485,"reg":"sinnoh","rank":["fire:3","steel:3"],"moves":[[1,535],[6,32],[12,420],[17,34],[30,462],[34,469],[39,60],[44,102],[48,441],[52,38],[57,158],[62,208],[66,594],[70,318],[75,40],[85,41]]},
      "486":{"name":"雷吉奇卡斯","types":["normal"],"stats":[110,160,110,80,110,100],"lg":true,"sp":"sp:486","root":486,"reg":"sinnoh","rank":["normal:3"],"moves":[[1,169],[5,407],[9,404],[14,405],[19,138],[23,199],[27,197],[32,296],[37,297],[41,300],[45,545],[50,162],[55,595],[59,238],[63,322],[68,417],[73,440],[78,596],[85,164]]},
      "487":{"name":"骑拉帝纳","types":["ghost","dragon"],"stats":[150,100,120,100,120,90],"lg":true,"sp":487,"root":487,"reg":"sinnoh","rank":["ghost:3","dragon:3"],"moves":[[1,486],[6,590],[10,30],[14,420],[21,203],[28,37],[32,370],[45,423],[50,540],[56,473],[65,550],[70,158],[85,597],[90,90],[94,525]]},
      "488":{"name":"克雷色利亚","types":["psychic"],"stats":[120,70,110,75,120,85],"lg":true,"sp":"sp:488","root":488,"reg":"sinnoh","rank":["psychic:3"],"moves":[[1,65],[12,344],[18,70],[30,37],[34,238],[39,282],[50,239],[60,193],[80,295]]},
      "489":{"name":"霏欧纳","types":["water"],"stats":[80,80,80,80,80,80],"lg":true,"sp":"sp:489","root":489,"reg":"sinnoh","rank":["water:3"],"moves":[[1,45],[15,274],[20,481],[25,311],[29,64],[33,275],[45,277],[50,255],[65,57]]},
      "490":{"name":"玛纳霏","types":["water"],"stats":[100,100,100,100,100,100],"lg":true,"sp":"sp:490","root":490,"reg":"sinnoh","rank":["water:3"],"moves":[[1,45],[15,274],[19,481],[24,311],[29,64],[33,275],[45,277],[50,255],[65,57]]},
      "491":{"name":"达克莱伊","types":["dark"],"stats":[70,90,90,135,90,125],"lg":true,"sp":"sp:491","root":491,"reg":"sinnoh","rank":["dark:3"],"moves":[[1,590],[11,127],[15,357],[19,197],[24,500],[28,273],[35,287],[45,503],[65,369]]},
      "492":{"name":"谢米","types":["grass"],"stats":[100,100,100,100,100,100],"lg":true,"sp":492,"root":492,"reg":"sinnoh","rank":["grass:3"],"moves":[[10,8],[30,17],[34,233],[38,15],[45,24],[50,214],[66,22],[82,128],[86,603],[100,23]]},
      "493":{"name":"阿尔宙斯","types":["normal"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["normal:3"],"moves":[[1,257],[15,215],[20,101],[24,93],[28,158],[33,213],[50,443],[70,295],[90,604]]},
      "494":{"name":"比克提尼","types":["psychic","fire"],"stats":[100,100,100,100,100,100],"lg":true,"sp":"sp:494","root":494,"reg":"unova","rank":["psychic:3","fire:3"],"moves":[[1,127],[4,65],[7,33],[14,34],[28,56],[31,282],[45,239],[56,270],[65,39],[68,605],[85,21],[88,271],[91,295],[94,41],[97,606]]},
      "495":{"name":"藤藤蛇","types":["grass"],"stats":[45,45,55,45,55,63],"sp":"sp:495","root":495,"reg":"unova","rank":["grass:2"],"moves":[[1,1],[7,3],[15,303],[20,304],[25,230],[29,8],[33,607],[38,115],[43,307],[48,23]]},
      "496":{"name":"青藤蛇","types":["grass"],"stats":[60,60,75,60,75,83],"sp":"sp:496","root":496,"reg":"unova","rank":["grass:2"],"moves":[[1,1],[7,3],[15,303],[19,304],[24,230],[29,8],[33,607],[37,115],[42,307],[52,23]]},
      "497":{"name":"君主蛇","types":["grass"],"stats":[75,75,95,75,95,113],"sp":"sp:497","root":497,"reg":"unova","rank":["grass:2"],"moves":[[1,1],[7,3],[15,303],[19,304],[23,230],[28,8],[33,607],[37,115],[42,307],[52,23]]},
      "498":{"name":"暖暖猪","types":["fire"],"stats":[65,63,45,45,45,45],"sp":"sp:498","root":498,"reg":"unova","rank":["fire:2"],"moves":[[1,1],[7,28],[15,33],[20,366],[24,145],[29,16],[34,404],[38,84],[51,497],[71,271]]},
      "499":{"name":"炒炒猪","types":["fire","fighting"],"stats":[90,93,55,70,55,55],"sp":"sp:499","root":499,"reg":"unova","rank":["fire:2","fighting:2"],"moves":[[1,1],[7,28],[12,516],[17,33],[21,256],[25,258],[30,366],[35,145],[39,16],[43,298],[48,404],[53,84],[57,497],[76,271],[85,263]]},
      "500":{"name":"炎武王","types":["fire","fighting"],"stats":[110,123,65,100,65,65],"sp":"sp:500","root":500,"reg":"unova","rank":["fire:2","fighting:2"],"moves":[[1,1],[7,28],[11,516],[16,33],[21,256],[25,258],[29,366],[34,145],[39,16],[43,298],[47,404],[52,545],[57,84],[61,497],[78,271],[85,263]]},
      "501":{"name":"水水獭","types":["water"],"stats":[55,55,45,63,45,45],"sp":"sp:501","root":501,"reg":"unova","rank":["water:2"],"moves":[[1,1],[7,45],[15,274],[19,481],[24,361],[29,146],[33,105],[37,296],[42,275],[47,254],[51,260],[57,57]]},
      "502":{"name":"双刃丸","types":["water"],"stats":[75,75,60,83,60,60],"sp":"sp:502","root":502,"reg":"unova","rank":["water:2"],"moves":[[1,1],[7,45],[15,274],[19,481],[23,361],[28,146],[33,296],[37,105],[41,275],[46,254],[51,54],[55,260],[65,57]]},
      "503":{"name":"大剑鬼","types":["water"],"stats":[95,100,85,108,70,70],"sp":"sp:503","root":503,"reg":"unova","rank":["water:2"],"moves":[[1,1],[7,45],[15,274],[20,481],[24,361],[28,146],[33,296],[38,105],[42,275],[47,254],[52,54],[56,260],[60,37],[65,57]]},
      "504":{"name":"探探鼠","types":["normal"],"stats":[45,55,39,35,39,42],"sp":"sp:504","root":504,"reg":"unova","rank":["normal:0"],"moves":[[1,1],[6,48],[15,101],[20,102],[25,273],[29,103],[34,397],[39,574]]},
      "505":{"name":"步哨鼠","types":["normal"],"stats":[60,85,69,60,69,77],"sp":"sp:505","root":505,"reg":"unova","rank":["normal:1"],"moves":[[1,1],[6,48],[15,101],[20,102],[25,273],[29,199],[33,103],[38,397],[43,300]]},
      "506":{"name":"小约克","types":["normal"],"stats":[45,60,45,25,45,55],"sp":"sp:506","root":506,"reg":"unova","rank":["normal:0"],"moves":[[1,1],[8,48],[12,260],[20,214],[25,102],[30,16],[36,270],[48,440]]},
      "507":{"name":"哈约克","types":["normal"],"stats":[65,80,65,35,65,60],"sp":"sp:507","root":507,"reg":"unova","rank":["normal:1"],"moves":[[1,1],[8,48],[13,260],[24,214],[30,102],[36,16],[48,270],[66,440]]},
      "508":{"name":"长毛狗","types":["normal"],"stats":[85,110,90,45,90,80],"sp":"sp:508","root":508,"reg":"unova","rank":["normal:1"],"moves":[[1,1],[8,48],[13,260],[24,214],[30,102],[38,16],[54,270],[74,440]]},
      "509":{"name":"扒手猫","types":["dark"],"stats":[41,50,37,50,37,66],"sp":"sp:509","root":509,"reg":"unova","rank":["dark:0"],"moves":[[1,27],[12,36],[16,82],[21,197],[26,500],[30,501],[34,240],[39,37],[44,369],[48,214],[53,503]]},
      "510":{"name":"酷豹","types":["dark"],"stats":[64,88,50,88,50,106],"sp":"sp:510","root":510,"reg":"unova","rank":["dark:1"],"moves":[[1,27],[12,36],[16,82],[20,197],[25,500],[30,501],[34,37],[39,369],[45,503],[52,214]]},
      "511":{"name":"花椰猴","types":["grass"],"stats":[50,53,48,53,48,64],"sp":"sp:511","root":511,"reg":"unova","rank":["grass:1"],"moves":[[1,27],[7,365],[12,3],[16,36],[21,48],[26,15],[30,357],[34,338],[39,230],[44,102],[48,306],[65,22]]},
      "512":{"name":"花椰猿","types":["grass"],"stats":[75,98,63,98,63,101],"sp":"sp:512","root":512,"reg":"unova","rank":["grass:2"],"moves":[[1,27],[7,365],[12,3],[16,36],[20,230],[25,48],[30,15],[34,357],[38,338],[43,102],[48,306],[65,22]]},
      "513":{"name":"爆香猴","types":["fire"],"stats":[50,53,48,53,48,64],"sp":"sp:513","root":513,"reg":"unova","rank":["fire:1"],"moves":[[1,27],[7,365],[12,34],[17,36],[21,48],[25,204],[30,357],[35,338],[43,102],[63,40],[83,41]]},
      "514":{"name":"爆香猿","types":["fire"],"stats":[75,98,63,98,63,101],"sp":"sp:514","root":514,"reg":"unova","rank":["fire:2"],"moves":[[1,27],[7,365],[11,34],[16,36],[21,48],[25,204],[29,357],[34,338],[43,102],[63,40],[83,41]]},
      "515":{"name":"冷水猴","types":["water"],"stats":[50,53,48,53,48,64],"sp":"sp:515","root":515,"reg":"unova","rank":["water:1"],"moves":[[1,27],[7,365],[11,45],[15,36],[20,48],[25,254],[29,357],[33,338],[43,102],[48,255]]},
      "516":{"name":"冷水猿","types":["water"],"stats":[75,98,63,98,63,101],"sp":"sp:516","root":516,"reg":"unova","rank":["water:2"],"moves":[[1,27],[7,365],[12,45],[16,36],[20,48],[25,254],[30,357],[34,338],[43,102],[48,255]]},
      "517":{"name":"食梦梦","types":["psychic"],"stats":[76,25,45,67,55,24],"sp":"sp:517","root":517,"reg":"unova","rank":["psychic:0"],"moves":[[1,172],[5,281],[10,273],[15,70],[28,282],[36,239],[41,193],[60,295]]},
      "518":{"name":"梦梦蚀","types":["psychic"],"stats":[116,55,85,107,95,29],"sp":"sp:518","root":518,"reg":"unova","rank":["psychic:1"],"moves":[[1,172],[5,281],[10,273],[15,70],[28,282],[36,239],[41,193],[60,295]]},
      "519":{"name":"豆豆鸽","types":["normal","flying"],"stats":[50,55,50,36,30,43],"sp":"sp:519","root":519,"reg":"unova","rank":["normal:0","flying:0"],"moves":[[1,73],[8,127],[15,105],[30,549],[50,100]]},
      "520":{"name":"咕咕鸽","types":["normal","flying"],"stats":[62,77,62,50,42,65],"sp":"sp:520","root":520,"reg":"unova","rank":["normal:1","flying:1"],"moves":[[1,73],[8,127],[15,105],[30,549],[50,100]]},
      "521":{"name":"高傲雉鸡","types":["normal","flying"],"stats":[80,115,80,65,55,93],"sp":"sp:521","root":521,"reg":"unova","rank":["normal:1","flying:1"],"moves":[[1,73],[8,127],[15,105],[30,549],[50,100]]},
      "522":{"name":"斑斑马","types":["electric"],"stats":[45,60,32,50,32,76],"sp":"sp:522","root":522,"reg":"unova","rank":["electric:0"],"moves":[[1,127],[11,135],[16,125],[21,33],[25,82],[29,137],[34,323],[39,439],[43,140],[55,576],[75,168]]},
      "523":{"name":"雷电斑马","types":["electric"],"stats":[75,100,63,80,63,116],"sp":"sp:523","root":523,"reg":"unova","rank":["electric:1"],"moves":[[1,127],[11,135],[15,125],[20,33],[25,82],[29,137],[33,323],[47,140],[65,576],[85,168]]},
      "524":{"name":"石丸子","types":["rock"],"stats":[55,75,85,25,25,15],"sp":"sp:524","root":524,"reg":"unova","rank":["rock:0"],"moves":[[1,1],[12,159],[16,314],[24,56],[29,316],[33,317],[52,318]]},
      "525":{"name":"地幔岩","types":["rock"],"stats":[70,105,105,50,40,20],"sp":"sp:525","root":525,"reg":"unova","rank":["rock:1"],"moves":[[1,1],[10,249],[14,159],[18,314],[24,56],[30,316],[36,317],[56,318]]},
      "526":{"name":"庞岩怪","types":["rock"],"stats":[85,135,130,60,80,25],"sp":"sp:526","root":526,"reg":"unova","rank":["rock:1"],"moves":[[1,1],[10,249],[15,159],[19,314],[24,56],[30,316],[36,317],[56,318]]},
      "527":{"name":"滚滚蝙蝠","types":["psychic","flying"],"stats":[65,45,43,55,43,72],"sp":"sp:527","root":527,"reg":"unova","rank":["psychic:0","flying:0"],"moves":[[1,73],[5,65],[15,467],[25,84],[30,475],[34,238],[39,282],[44,42],[48,239],[60,295]]},
      "528":{"name":"心蝙蝠","types":["psychic","flying"],"stats":[67,57,55,77,55,114],"sp":"sp:528","root":528,"reg":"unova","rank":["psychic:1","flying:1"],"moves":[[1,73],[5,65],[15,467],[25,84],[30,475],[34,238],[38,282],[43,42],[48,239],[60,295]]},
      "529":{"name":"螺钉地鼠","types":["ground"],"stats":[60,85,40,30,45,68],"sp":"sp:529","root":529,"reg":"unova","rank":["ground:2"],"moves":[[1,159],[6,47],[12,36],[16,160],[21,148],[26,32],[30,155],[34,316],[39,150],[43,152],[52,154]]},
      "530":{"name":"龙头地鼠","types":["ground","steel"],"stats":[110,135,60,50,65,88],"sp":"sp:530","root":530,"reg":"unova","rank":["ground:2","steel:2"],"moves":[[1,159],[6,47],[12,36],[16,160],[20,148],[25,32],[29,155],[33,316],[38,325],[43,150],[47,462],[51,152],[56,154]]},
      "531":{"name":"差不多娃娃","types":["normal"],"stats":[103,60,86,60,86,50],"sp":"sp:531","root":531,"reg":"unova","rank":["normal:2"],"moves":[[1,169],[5,182],[15,411],[19,179],[23,238],[28,549],[33,409],[37,16],[52,21]]},
      "532":{"name":"搬运小匠","types":["fighting"],"stats":[75,80,55,25,35,35],"sp":"sp:532","root":532,"reg":"unova","rank":["fighting:0"],"moves":[[1,169],[5,256],[10,374],[15,258],[20,187],[24,316],[29,115],[34,298],[50,279],[65,318],[85,164]]},
      "533":{"name":"铁骨土人","types":["fighting"],"stats":[85,105,85,40,50,40],"sp":"sp:533","root":533,"reg":"unova","rank":["fighting:1"],"moves":[[1,169],[5,256],[9,374],[15,258],[20,187],[24,316],[28,115],[33,298],[50,279],[65,318],[85,164]]},
      "534":{"name":"修建老匠","types":["fighting"],"stats":[105,140,95,55,65,45],"sp":"sp:534","root":534,"reg":"unova","rank":["fighting:1"],"moves":[[1,169],[6,256],[10,374],[15,258],[20,187],[25,316],[29,115],[33,298],[50,279],[65,318],[85,164]]},
      "535":{"name":"圆蝌蚪","types":["water"],"stats":[50,50,40,50,40,64],"sp":"sp:535","root":535,"reg":"unova","rank":["water:1"],"moves":[[1,215],[6,520],[11,225],[15,64],[19,161],[24,610],[29,52],[33,378],[37,387],[42,254],[46,453],[60,57]]},
      "536":{"name":"蓝蟾蜍","types":["water","ground"],"stats":[75,65,55,65,55,69],"sp":"sp:536","root":536,"reg":"unova","rank":["water:1","ground:1"],"moves":[[1,215],[5,520],[10,225],[15,64],[19,161],[23,148],[28,610],[32,52],[36,378],[41,254],[46,387],[50,158],[54,453],[65,57]]},
      "537":{"name":"蟾蜍王","types":["water","ground"],"stats":[105,95,75,85,75,74],"sp":"sp:537","root":537,"reg":"unova","rank":["water:1","ground:1"],"moves":[[1,215],[5,520],[9,225],[14,64],[18,161],[22,148],[27,610],[32,52],[36,378],[40,254],[45,150],[50,152],[54,379],[58,387],[63,408],[68,158],[72,277],[76,154],[81,57]]},
      "538":{"name":"投摔鬼","types":["fighting"],"stats":[120,100,85,30,85,45],"sp":"sp:538","root":538,"reg":"unova","rank":["fighting:1"],"moves":[[1,373],[10,612],[15,258],[21,162],[30,298],[40,257],[50,270],[70,164]]},
      "539":{"name":"打击鬼","types":["fighting"],"stats":[75,125,75,30,75,85],"sp":"sp:539","root":539,"reg":"unova","rank":["fighting:1"],"moves":[[1,528],[10,130],[20,258],[30,260],[35,298],[50,270],[70,263]]},
      "540":{"name":"虫宝包","types":["bug","grass"],"stats":[45,53,70,40,60,42],"sp":"sp:540","root":540,"reg":"unova","rank":["bug:1","grass:1"],"moves":[[1,1],[8,62],[15,6],[30,17],[34,236],[39,15],[44,237],[48,378],[63,22]]},
      "541":{"name":"宝包茧","types":["bug","grass"],"stats":[55,63,90,50,80,42],"sp":"sp:541","root":541,"reg":"unova","rank":["bug:1","grass:1"],"moves":[[1,1],[8,62],[15,6],[30,17],[34,236],[38,15],[43,237],[48,378],[63,22]]},
      "542":{"name":"保姆虫","types":["bug","grass"],"stats":[75,103,80,70,80,92],"sp":"sp:542","root":542,"reg":"unova","rank":["bug:1","grass:1"],"moves":[[1,1],[6,37],[10,62],[15,6],[30,236],[34,15],[38,237],[43,307],[47,378]]},
      "543":{"name":"百足蜈蚣","types":["bug","poison"],"stats":[30,45,59,30,39,57],"sp":"sp:543","root":543,"reg":"unova","rank":["bug:0","poison:0"],"moves":[[1,78],[6,145],[12,82],[16,111],[21,484],[25,69],[29,62],[34,16],[39,454],[43,25],[47,118],[52,21]]},
      "544":{"name":"车轮球","types":["bug","poison"],"stats":[40,55,99,40,79,47],"sp":"sp:544","root":544,"reg":"unova","rank":["bug:1","poison:1"],"moves":[[1,78],[6,145],[12,82],[16,111],[21,484],[26,69],[30,62],[34,454],[39,25],[44,16],[48,118],[52,21]]},
      "545":{"name":"蜈蚣王","types":["bug","poison"],"stats":[60,100,89,55,69,112],"sp":"sp:545","root":545,"reg":"unova","rank":["bug:1","poison:1"],"moves":[[1,78],[6,145],[12,82],[16,111],[20,484],[25,69],[30,62],[34,454],[38,87],[43,25],[48,16],[52,118],[56,21],[74,167]]},
      "546":{"name":"木棉球","types":["grass","fairy"],"stats":[40,27,60,37,50,66],"sp":"sp:546","root":546,"reg":"unova","rank":["grass:0","fairy:0"],"moves":[[1,217],[5,492],[10,67],[15,226],[19,6],[23,230],[28,12],[33,17],[37,190],[41,306],[56,22]]},
      "547":{"name":"风妖精","types":["grass","fairy"],"stats":[60,67,85,77,75,116],"sp":"sp:547","root":547,"reg":"unova","rank":["grass:1","fairy:1"],"moves":[[1,217],[5,492],[9,67],[14,73],[19,226],[23,6],[27,230],[32,12],[37,17],[41,190],[45,306],[50,193],[65,43],[85,22]]},
      "548":{"name":"百合根娃娃","types":["grass"],"stats":[45,35,50,70,50,30],"sp":"sp:548","root":548,"reg":"unova","rank":["grass:0"],"moves":[[1,217],[6,67],[10,226],[15,8],[20,14],[25,17],[30,306],[50,23]]},
      "549":{"name":"裙儿小姐","types":["grass"],"stats":[70,60,75,110,75,90],"sp":"sp:549","root":549,"reg":"unova","rank":["grass:1"],"moves":[[1,217],[6,8],[11,67],[18,14],[22,17],[30,306],[50,26],[70,23]]},
      "550":{"name":"野蛮鲈鱼","types":["water"],"stats":[70,92,65,80,55,98],"sp":"sp:550","root":550,"reg":"unova","rank":["water:0"],"moves":[[1,45],[5,387],[10,378],[14,460],[18,274],[23,50],[28,481],[32,48],[36,275],[41,102],[46,16],[56,58],[76,168],[85,497]]},
      "551":{"name":"黑眼鳄","types":["ground","dark"],"stats":[50,72,35,35,35,65],"sp":"sp:551","root":551,"reg":"unova","rank":["ground:0","dark:0"],"moves":[[1,559],[5,264],[10,160],[15,48],[19,148],[23,152],[28,102],[33,503],[53,154],[73,168]]},
      "552":{"name":"混混鳄","types":["ground","dark"],"stats":[60,82,45,45,45,74],"sp":"sp:552","root":552,"reg":"unova","rank":["ground:1","dark:1"],"moves":[[1,559],[5,264],[9,160],[15,48],[20,148],[24,297],[28,152],[33,102],[38,503],[55,154],[75,168]]},
      "553":{"name":"流氓鳄","types":["ground","dark"],"stats":[95,117,80,65,70,92],"sp":"sp:553","root":553,"reg":"unova","rank":["ground:1","dark:1"],"moves":[[1,559],[6,264],[10,160],[15,48],[20,148],[25,297],[29,152],[33,102],[38,503],[55,154],[75,168],[85,90]]},
      "554":{"name":"火红不倒翁","types":["fire"],"stats":[70,90,45,15,45,50],"sp":"sp:554","root":554,"reg":"unova","rank":["fire:0"],"moves":[[1,28],[6,1],[11,145],[15,48],[19,34],[24,33],[29,397],[33,269],[37,404],[48,271],[68,168],[85,164]]},
      "555":{"name":"达摩狒狒","types":["fire"],"stats":[105,140,55,30,55,95],"sp":"sp:555","root":555,"reg":"unova","rank":["fire:1"],"moves":[[1,28],[5,1],[10,145],[15,48],[19,34],[23,33],[28,397],[33,269],[37,404],[48,417],[68,271],[85,168],[89,164]]},
      "556":{"name":"沙铃仙人掌","types":["grass"],"stats":[75,86,67,106,67,60],"sp":"sp:556","root":556,"reg":"unova","rank":["grass:2"],"moves":[[1,217],[5,104],[9,226],[15,230],[20,240],[24,454],[29,613],[34,17],[44,306],[64,22],[84,23]]},
      "557":{"name":"石居蟹","types":["bug","rock"],"stats":[50,65,85,35,35,55],"sp":"sp:557","root":557,"reg":"unova","rank":["bug:0","rock:0"],"moves":[[1,146],[8,415],[12,62],[17,200],[22,314],[26,378],[30,37],[35,316],[40,317],[44,87],[56,587]]},
      "558":{"name":"岩殿居蟹","types":["bug","rock"],"stats":[70,105,125,65,75,45],"sp":"sp:558","root":558,"reg":"unova","rank":["bug:1","rock:1"],"moves":[[1,146],[8,415],[12,62],[16,200],[21,314],[26,378],[30,37],[34,316],[39,317],[44,87],[58,587]]},
      "559":{"name":"滑滑小子","types":["dark","fighting"],"stats":[50,75,70,35,70,48],"sp":"sp:559","root":559,"reg":"unova","rank":["dark:0","fighting:0"],"moves":[[1,256],[6,197],[11,56],[15,200],[19,297],[24,258],[29,519],[33,408],[37,502],[42,517],[47,595],[51,503],[65,399],[85,497]]},
      "560":{"name":"头巾混混","types":["dark","fighting"],"stats":[65,90,115,45,115,58],"sp":"sp:560","root":560,"reg":"unova","rank":["dark:1","fighting:1"],"moves":[[1,256],[5,197],[10,56],[15,200],[19,297],[23,258],[28,519],[33,408],[37,502],[41,517],[46,595],[51,503],[65,399],[85,497]]},
      "561":{"name":"象征鸟","types":["psychic","flying"],"stats":[72,58,80,103,80,97],"sp":"sp:561","root":561,"reg":"unova","rank":["psychic:0","flying:0"],"moves":[[1,73],[5,65],[10,273],[15,467],[20,70],[30,282],[35,42],[40,239],[60,100],[80,295]]},
      "562":{"name":"哭哭面具","types":["ghost"],"stats":[38,30,85,55,65,30],"sp":"sp:562","root":562,"reg":"unova","rank":["ghost:0"],"moves":[[1,220],[8,287],[16,202],[24,203],[40,370],[45,369]]},
      "563":{"name":"迭失棺","types":["ghost"],"stats":[58,50,145,95,105,30],"sp":"sp:563","root":563,"reg":"unova","rank":["ghost:1"],"moves":[[1,220],[8,287],[13,539],[17,202],[24,203],[44,370],[50,369]]},
      "564":{"name":"原盖海龟","types":["water","rock"],"stats":[54,78,103,53,45,22],"sp":"sp:564","root":564,"reg":"unova","rank":["water:2","rock:2"],"moves":[[1,45],[6,145],[11,460],[15,415],[19,48],[24,314],[29,311],[33,316],[37,102],[42,317],[47,275],[51,54],[56,318]]},
      "565":{"name":"肋骨海龟","types":["water","rock"],"stats":[74,108,133,83,65,32],"sp":"sp:565","root":565,"reg":"unova","rank":["water:2","rock:2"],"moves":[[1,45],[5,145],[10,460],[15,415],[19,48],[23,314],[28,311],[33,316],[37,102],[41,317],[46,275],[51,54],[56,318]]},
      "566":{"name":"始祖小鸟","types":["rock","flying"],"stats":[55,112,45,74,45,70],"sp":"sp:566","root":566,"reg":"unova","rank":["rock:2","flying:2"],"moves":[[1,127],[5,374],[9,218],[14,30],[19,314],[23,86],[27,316],[32,317],[37,102],[41,472],[45,324],[65,318],[85,168]]},
      "567":{"name":"始祖大鸟","types":["rock","flying"],"stats":[75,140,65,112,65,110],"sp":"sp:567","root":567,"reg":"unova","rank":["rock:2","flying:2"],"moves":[[1,127],[6,374],[10,218],[14,30],[19,314],[24,86],[28,316],[32,317],[37,102],[42,472],[46,324],[51,99],[65,318],[85,168]]},
      "568":{"name":"破破袋","types":["poison"],"stats":[50,50,62,40,62,65],"sp":"sp:568","root":568,"reg":"unova","rank":["poison:0"],"moves":[[1,169],[6,355],[11,7],[15,414],[19,179],[24,10],[29,16],[33,19],[38,118],[47,121]]},
      "569":{"name":"灰尘山","types":["poison"],"stats":[80,95,82,60,82,75],"sp":"sp:569","root":569,"reg":"unova","rank":["poison:1"],"moves":[[1,169],[5,355],[10,7],[15,414],[19,179],[24,10],[29,162],[33,16],[37,19],[42,489],[47,118],[51,121]]},
      "570":{"name":"索罗亚","types":["dark"],"stats":[40,65,40,80,40,65],"sp":"sp:570","root":570,"reg":"unova","rank":["dark:2"],"moves":[[1,27],[5,82],[12,36],[17,197],[21,500],[30,502],[35,369],[40,615]]},
      "571":{"name":"索罗亚克","types":["dark"],"stats":[60,105,60,120,60,105],"sp":"sp:571","root":571,"reg":"unova","rank":["dark:2"],"moves":[[1,27],[5,82],[12,36],[17,197],[22,500],[26,297],[30,248],[35,502],[40,369],[46,615]]},
      "572":{"name":"泡沫栗鼠","types":["normal"],"stats":[55,50,40,40,40,75],"sp":"sp:572","root":572,"reg":"unova","rank":["normal:0"],"moves":[[1,169],[12,175],[16,179],[20,103],[25,93],[30,397],[34,187],[38,616],[43,115],[48,16]]},
      "573":{"name":"奇诺栗鼠","types":["normal"],"stats":[75,95,60,65,60,115],"sp":"sp:573","root":573,"reg":"unova","rank":["normal:1"],"moves":[[1,169],[12,175],[17,179],[21,103],[30,397],[35,187],[40,616],[44,115],[48,16],[65,21]]},
      "574":{"name":"哥德宝宝","types":["psychic"],"stats":[45,30,50,55,65,45],"sp":"sp:574","root":574,"reg":"unova","rank":["psychic:0"],"moves":[[1,169],[5,65],[12,70],[17,179],[21,282],[25,200],[30,273],[36,239],[56,295]]},
      "575":{"name":"哥德小童","types":["psychic"],"stats":[60,45,70,75,85,55],"sp":"sp:575","root":575,"reg":"unova","rank":["psychic:1"],"moves":[[1,169],[5,65],[12,70],[17,179],[22,282],[26,200],[31,273],[36,239],[56,295]]},
      "576":{"name":"哥德小姐","types":["psychic"],"stats":[70,55,95,95,110,65],"sp":"sp:576","root":576,"reg":"unova","rank":["psychic:1"],"moves":[[1,169],[6,65],[12,70],[17,179],[22,282],[26,200],[30,273],[40,239],[60,295]]},
      "577":{"name":"单卵细胞球","types":["psychic"],"stats":[45,30,40,105,50,20],"sp":"sp:577","root":577,"reg":"unova","rank":["psychic:0"],"moves":[[1,65],[7,145],[12,70],[16,411],[21,282],[36,239],[56,295]]},
      "578":{"name":"双卵细胞球","types":["psychic"],"stats":[65,40,50,125,60,30],"sp":"sp:578","root":578,"reg":"unova","rank":["psychic:1"],"moves":[[1,65],[7,145],[12,70],[16,411],[20,282],[40,239],[60,295]]},
      "579":{"name":"人造细胞卵","types":["psychic"],"stats":[110,65,75,125,85,30],"sp":"sp:579","root":579,"reg":"unova","rank":["psychic:1"],"moves":[[1,65],[7,145],[12,70],[17,411],[21,282],[40,239],[45,407],[61,417],[81,295]]},
      "580":{"name":"鸭宝宝","types":["water","flying"],"stats":[62,44,50,44,50,55],"sp":"sp:580","root":580,"reg":"unova","rank":["water:2","flying:2"],"moves":[[1,45],[9,218],[13,50],[19,52],[27,42],[31,379],[45,277],[50,255],[65,43],[85,224]]},
      "581":{"name":"舞天鹅","types":["water","flying"],"stats":[75,87,63,87,63,98],"sp":"sp:581","root":581,"reg":"unova","rank":["water:2","flying:2"],"moves":[[1,45],[9,218],[13,50],[19,52],[27,42],[32,379],[45,277],[49,255],[65,43],[69,57],[85,224]]},
      "582":{"name":"迷你冰","types":["ice"],"stats":[36,50,50,65,60,44],"sp":"sp:582","root":582,"reg":"unova","rank":["ice:0"],"moves":[[1,220],[12,342],[17,436],[26,334],[30,387],[40,345],[60,353]]},
      "583":{"name":"多多冰","types":["ice"],"stats":[51,65,65,80,75,59],"sp":"sp:583","root":583,"reg":"unova","rank":["ice:1"],"moves":[[1,220],[12,342],[17,436],[24,351],[28,334],[33,387],[44,345],[64,353]]},
      "584":{"name":"双倍多多冰","types":["ice"],"stats":[71,95,85,110,95,79],"sp":"sp:584","root":584,"reg":"unova","rank":["ice:1"],"moves":[[1,220],[12,342],[17,436],[24,351],[28,334],[32,387],[44,345],[64,353]]},
      "585":{"name":"四季鹿","types":["normal","grass"],"stats":[60,60,50,40,50,75],"sp":"sp:585","root":585,"reg":"unova","rank":["normal:0","grass:0"],"moves":[[1,1],[10,130],[15,303],[20,304],[25,200],[29,233],[33,16],[38,238],[43,15],[50,341],[70,21],[85,23]]},
      "586":{"name":"萌芽鹿","types":["normal","grass"],"stats":[80,100,70,60,70,95],"sp":"sp:586","root":586,"reg":"unova","rank":["normal:1","grass:1"],"moves":[[1,1],[10,130],[15,101],[19,303],[24,304],[29,200],[33,617],[37,233],[42,16],[47,238],[51,15],[55,24],[65,341],[85,21]]},
      "587":{"name":"电飞鼠","types":["electric","flying"],"stats":[55,75,60,75,60,103],"sp":"sp:587","root":587,"reg":"unova","rank":["electric:2","flying:2"],"moves":[[1,553],[10,127],[15,123],[19,133],[23,134],[28,105],[33,132],[37,82],[41,135],[46,137],[50,42],[54,384],[59,139],[65,142]]},
      "588":{"name":"盖盖虫","types":["bug"],"stats":[50,75,45,40,45,60],"sp":"sp:588","root":588,"reg":"unova","rank":["bug:0"],"moves":[[1,104],[5,146],[12,390],[17,7],[21,81],[25,56],[30,378],[34,87],[40,16],[60,21],[80,167]]},
      "589":{"name":"骑士蜗牛","types":["bug","steel"],"stats":[70,135,105,60,105,20],"sp":"sp:589","root":589,"reg":"unova","rank":["bug:1","steel:1"],"moves":[[1,104],[5,146],[12,390],[17,79],[21,7],[25,81],[30,56],[35,270],[39,378],[43,325],[48,87],[53,462],[57,16],[61,440],[68,21],[85,167]]},
      "590":{"name":"哎呀球菇","types":["grass","poison"],"stats":[69,55,45,55,55,15],"sp":"sp:590","root":590,"reg":"unova","rank":["grass:0","poison:0"],"moves":[[1,217],[5,220],[9,67],[14,226],[19,8],[23,10],[27,200],[32,17],[37,233],[41,15],[45,118],[50,19],[55,232],[65,22],[85,23]]},
      "591":{"name":"败露球菇","types":["grass","poison"],"stats":[114,85,70,85,80,30],"sp":"sp:591","root":591,"reg":"unova","rank":["grass:1","poison:1"],"moves":[[1,217],[6,220],[10,67],[14,226],[19,8],[24,10],[28,200],[32,17],[37,233],[42,15],[46,118],[50,19],[55,232],[65,22],[85,23]]},
      "592":{"name":"轻飘飘","types":["water","ghost"],"stats":[55,40,50,65,85,40],"sp":"sp:592","root":592,"reg":"unova","rank":["water:0","ghost:0"],"moves":[[1,217],[6,45],[11,78],[15,287],[19,50],[24,52],[29,203],[33,254],[37,370],[52,57],[72,557]]},
      "593":{"name":"胖嘟嘟","types":["water","ghost"],"stats":[100,60,70,85,105,60],"sp":"sp:593","root":593,"reg":"unova","rank":["water:1","ghost:1"],"moves":[[1,217],[5,45],[10,78],[15,287],[19,50],[23,52],[28,203],[33,254],[37,370],[52,57],[72,557]]},
      "594":{"name":"保姆曼波","types":["water"],"stats":[165,75,80,40,45,65],"sp":"sp:594","root":594,"reg":"unova","rank":["water:2"],"moves":[[1,169],[9,460],[13,179],[18,481],[29,187],[33,275],[45,277]]},
      "595":{"name":"电电虫","types":["bug","electric"],"stats":[50,47,50,57,50,65],"sp":"sp:595","root":595,"reg":"unova","rank":["bug:0","electric:0"],"moves":[[1,217],[6,146],[10,223],[14,134],[19,125],[23,132],[28,240],[33,384],[38,37],[42,348],[46,439],[51,139],[56,77],[65,142]]},
      "596":{"name":"电蜘蛛","types":["bug","electric"],"stats":[70,77,60,97,60,108],"sp":"sp:596","root":596,"reg":"unova","rank":["bug:1","electric:1"],"moves":[[1,217],[6,146],[10,223],[14,134],[19,125],[24,132],[28,240],[32,384],[37,37],[42,348],[46,439],[50,139],[56,77],[65,142]]},
      "597":{"name":"种子铁球","types":["grass","steel"],"stats":[44,50,91,24,86,10],"sp":"sp:597","root":597,"reg":"unova","rank":["grass:0","steel:0"],"moves":[[1,1],[6,32],[11,145],[15,454],[25,462],[30,17],[35,233],[39,15],[45,153],[50,197]]},
      "598":{"name":"坚果哑铃","types":["grass","steel"],"stats":[74,94,131,54,116,20],"sp":"sp:598","root":598,"reg":"unova","rank":["grass:1","steel:1"],"moves":[[1,1],[5,32],[10,145],[15,454],[25,462],[30,17],[35,233],[40,15],[47,197],[51,153],[69,20]]},
      "599":{"name":"齿轮儿","types":["steel"],"stats":[40,55,70,45,60,30],"sp":"sp:599","root":599,"reg":"unova","rank":["steel:0"],"moves":[[1,123],[5,377],[12,133],[24,439],[30,60],[48,443],[65,619],[85,143]]},
      "600":{"name":"齿轮组","types":["steel"],"stats":[60,80,95,70,85,50],"sp":"sp:600","root":600,"reg":"unova","rank":["steel:1"],"moves":[[1,123],[6,377],[12,133],[24,439],[30,60],[50,443],[65,619],[85,143]]},
      "601":{"name":"齿轮怪","types":["steel"],"stats":[60,100,115,70,85,90],"sp":"sp:601","root":601,"reg":"unova","rank":["steel:1"],"moves":[[1,123],[6,377],[12,133],[24,439],[30,60],[50,443],[65,619],[85,143]]},
      "602":{"name":"麻麻小鱼","types":["electric"],"stats":[35,55,40,45,40,60],"sp":"sp:602","root":602,"reg":"unova","rank":["electric:1"],"moves":[[1,1],[5,133],[10,137],[14,125]]},
      "603":{"name":"麻麻鳗","types":["electric"],"stats":[65,85,70,75,70,40],"sp":"sp:603","root":603,"reg":"unova","rank":["electric:1"],"moves":[[1,1],[5,133],[10,137],[15,125],[19,225],[29,439],[39,102],[44,139],[59,140],[65,142],[85,143],[90,168]]},
      "604":{"name":"麻麻鳗鱼王","types":["electric"],"stats":[85,115,80,105,80,50],"sp":"sp:604","root":604,"reg":"unova","rank":["electric:2"],"moves":[[1,1],[5,133],[9,137],[14,125],[19,140],[23,225],[39,102],[59,142],[79,143],[85,168]]},
      "605":{"name":"小灰怪","types":["psychic"],"stats":[55,55,55,85,55,30],"sp":"sp:605","root":605,"reg":"unova","rank":["psychic:0"],"moves":[[1,65],[18,70],[22,411],[30,56],[35,282],[50,239]]},
      "606":{"name":"大宇怪","types":["psychic"],"stats":[75,75,75,125,95,40],"sp":"sp:606","root":606,"reg":"unova","rank":["psychic:1"],"moves":[[1,65],[18,70],[23,411],[30,56],[34,282],[50,239],[70,295]]},
      "607":{"name":"烛光灵","types":["ghost","fire"],"stats":[50,30,55,65,55,20],"sp":"sp:607","root":607,"reg":"unova","rank":["ghost:0","fire:0"],"moves":[[1,220],[5,366],[10,28],[15,199],[19,34],[23,203],[28,204],[32,202],[36,287],[41,207],[46,370],[56,39],[76,41]]},
      "608":{"name":"灯火幽灵","types":["ghost","fire"],"stats":[60,40,60,95,60,55],"sp":"sp:608","root":608,"reg":"unova","rank":["ghost:1","fire:1"],"moves":[[1,220],[5,366],[9,28],[14,199],[18,34],[22,203],[27,204],[32,202],[36,287],[40,207],[45,370],[56,39],[76,41]]},
      "609":{"name":"水晶灯火灵","types":["ghost","fire"],"stats":[60,55,90,145,90,80],"sp":"sp:609","root":609,"reg":"unova","rank":["ghost:1","fire:1"],"moves":[[1,220],[5,366],[9,28],[14,199],[19,287],[23,34],[27,203],[32,204],[37,202],[41,207],[45,370],[50,39],[70,41]]},
      "610":{"name":"牙牙","types":["dragon"],"stats":[46,87,60,30,40,57],"sp":"sp:610","root":610,"reg":"unova","rank":["dragon:2"],"moves":[[1,27],[6,48],[10,448],[15,449],[20,37],[25,472],[29,102],[44,440],[64,90]]},
      "611":{"name":"斧牙龙","types":["dragon"],"stats":[66,117,70,40,50,67],"sp":"sp:611","root":611,"reg":"unova","rank":["dragon:2"],"moves":[[1,27],[6,48],[11,448],[15,449],[19,37],[24,472],[29,102],[44,440],[64,90]]},
      "612":{"name":"双斧战龙","types":["dragon"],"stats":[76,147,90,60,70,97],"sp":"sp:612","root":612,"reg":"unova","rank":["dragon:2"],"moves":[[1,27],[5,48],[10,448],[15,449],[19,37],[23,472],[28,102],[44,440],[64,90]]},
      "613":{"name":"喷嚏熊","types":["ice"],"stats":[55,70,40,60,40,40],"sp":"sp:613","root":613,"reg":"unova","rank":["ice:0"],"moves":[[1,434],[6,36],[10,342],[15,311],[20,349],[24,447],[28,37],[33,378],[38,405],[42,351],[50,353],[70,168]]},
      "614":{"name":"冻原熊","types":["ice"],"stats":[95,130,80,70,80,50],"sp":"sp:614","root":614,"reg":"unova","rank":["ice:1"],"moves":[[1,434],[6,36],[10,342],[15,311],[20,349],[25,447],[29,37],[34,378],[39,405],[43,351],[47,364],[55,168],[75,164]]},
      "615":{"name":"几何雪花","types":["ice"],"stats":[80,50,50,95,135,105],"sp":"sp:615","root":615,"reg":"unova","rank":["ice:2"],"moves":[[1,373],[6,360],[11,199],[15,47],[20,342],[25,436],[29,420],[33,344],[38,37],[43,248],[47,562],[51,345],[65,353],[85,22]]},
      "616":{"name":"小嘴蜗","types":["bug"],"stats":[50,40,85,40,65,25],"sp":"sp:616","root":616,"reg":"unova","rank":["bug:0"],"moves":[[1,217],[6,223],[11,225],[15,226],[28,17],[36,162],[44,77]]},
      "617":{"name":"敏捷虫","types":["bug"],"stats":[80,70,40,100,60,145],"sp":"sp:617","root":617,"reg":"unova","rank":["bug:1"],"moves":[[1,217],[5,223],[10,225],[15,226],[19,127],[23,93],[28,17],[44,77],[52,118]]},
      "618":{"name":"泥巴鱼","types":["ground","electric"],"stats":[109,66,84,81,99,32],"sp":"sp:618","root":618,"reg":"unova","rank":["ground:0","electric:0"],"moves":[[1,159],[5,1],[9,45],[14,123],[19,161],[23,296],[27,134],[32,116],[37,240],[41,152],[45,324],[50,453],[55,439],[59,139],[64,158],[69,378],[73,142]]},
      "619":{"name":"功夫鼬","types":["fighting"],"stats":[45,85,50,55,50,65],"sp":"sp:619","root":619,"reg":"unova","rank":["fighting:1"],"moves":[[1,169],[10,270],[15,36],[19,256],[24,258],[30,86],[34,298],[50,324],[65,341],[85,399]]},
      "620":{"name":"师父鼬","types":["fighting"],"stats":[65,125,60,95,60,105],"sp":"sp:620","root":620,"reg":"unova","rank":["fighting:2"],"moves":[[1,169],[10,270],[15,36],[19,256],[23,258],[30,86],[35,298],[50,324],[65,341],[85,399]]},
      "621":{"name":"赤面龙","types":["dragon"],"stats":[77,120,90,60,90,48],"sp":"sp:621","root":621,"reg":"unova","rank":["dragon:1"],"moves":[[1,27],[5,48],[10,449],[15,32],[25,37],[30,472],[35,296],[40,102],[45,462],[50,595],[69,90],[85,164]]},
      "622":{"name":"泥偶小人","types":["ground","ghost"],"stats":[59,74,50,35,50,35],"sp":"sp:622","root":622,"reg":"unova","rank":["ground:0","ghost:0"],"moves":[[1,159],[5,220],[10,169],[15,145],[19,372],[23,148],[28,287],[33,150],[37,152],[41,409],[46,322],[51,540],[64,417],[68,154],[73,550]]},
      "623":{"name":"泥偶巨人","types":["ground","ghost"],"stats":[89,124,80,55,80,55],"sp":"sp:623","root":623,"reg":"unova","rank":["ground:1","ghost:1"],"moves":[[1,159],[5,220],[9,169],[14,145],[19,372],[23,148],[27,287],[32,150],[37,152],[41,409],[45,322],[50,163],[55,540],[65,417],[69,154],[74,550]]},
      "624":{"name":"驹刀小兵","types":["dark","steel"],"stats":[45,85,70,40,40,60],"sp":"sp:624","root":624,"reg":"unova","rank":["dark:0","steel:0"],"moves":[[1,27],[6,146],[10,32],[15,519],[20,357],[25,197],[29,501],[33,502],[38,37],[45,503],[55,462]]},
      "625":{"name":"劈斩司令","types":["dark","steel"],"stats":[65,125,100,60,70,70],"sp":"sp:625","root":625,"reg":"unova","rank":["dark:1","steel:1"],"moves":[[1,27],[6,146],[11,32],[15,519],[19,357],[24,197],[29,501],[33,502],[37,517],[42,37],[47,503],[57,462]]},
      "626":{"name":"爆炸头水牛","types":["normal"],"stats":[95,110,95,40,95,55],"sp":"sp:626","root":626,"reg":"unova","rank":["normal:2"],"moves":[[1,1],[5,82],[10,81],[15,101],[19,296],[25,166],[30,270],[35,397],[39,300],[44,517],[55,440],[75,620],[85,167]]},
      "627":{"name":"毛头小鹰","types":["normal","flying"],"stats":[70,83,50,37,50,60],"sp":"sp:627","root":627,"reg":"unova","rank":["normal:1","flying:1"],"moves":[[1,104],[5,81],[12,218],[17,101],[30,397],[34,300],[39,433],[45,162],[49,99],[53,16],[65,168],[85,224]]},
      "628":{"name":"勇士雄鹰","types":["normal","flying"],"stats":[100,123,75,57,75,80],"sp":"sp:628","root":628,"reg":"unova","rank":["normal:2","flying:2"],"moves":[[1,104],[6,81],[12,218],[17,101],[30,397],[34,300],[38,433],[45,162],[50,99],[54,16],[65,164],[85,168],[90,224]]},
      "629":{"name":"秃鹰丫头","types":["dark","flying"],"stats":[70,55,75,45,65,60],"sp":"sp:629","root":629,"reg":"unova","rank":["dark:1","flying:1"],"moves":[[1,73],[6,81],[12,94],[16,197],[21,501],[26,297],[30,502],[34,517],[39,433],[45,99],[49,503],[65,224]]},
      "630":{"name":"秃鹰娜","types":["dark","flying"],"stats":[110,65,105,55,95,80],"sp":"sp:630","root":630,"reg":"unova","rank":["dark:2","flying:2"],"moves":[[1,73],[6,81],[12,94],[16,197],[20,501],[25,297],[30,502],[34,517],[38,433],[45,99],[50,503],[54,392],[65,43],[85,224]]},
      "631":{"name":"熔蚁兽","types":["fire"],"stats":[85,97,66,105,66,65],"sp":"sp:631","root":631,"reg":"unova","rank":["fire:1"],"moves":[[1,365],[5,1],[10,36],[15,34],[19,62],[25,37],[30,404],[35,204],[39,621],[45,208],[65,39],[85,271],[89,41]]},
      "632":{"name":"铁蚁","types":["bug","steel"],"stats":[58,109,112,48,48,109],"sp":"sp:632","root":632,"reg":"unova","rank":["bug:0","steel:0"],"moves":[[1,146],[5,377],[9,32],[14,519],[19,62],[23,48],[28,152],[33,87],[38,102],[44,462]]},
      "633":{"name":"单首龙","types":["dark","dragon"],"stats":[52,65,50,45,50,38],"sp":"sp:633","root":633,"reg":"unova","rank":["dark:2","dragon:2"],"moves":[[1,1],[6,448],[10,30],[14,48],[19,449],[24,56],[28,115],[33,102],[44,162],[64,471],[84,90]]},
      "634":{"name":"双首暴龙","types":["dark","dragon"],"stats":[72,85,70,65,70,58],"sp":"sp:634","root":634,"reg":"unova","rank":["dark:2","dragon:2"],"moves":[[1,1],[6,448],[11,30],[15,48],[20,449],[25,56],[29,115],[33,502],[38,102],[43,423],[47,162],[64,471],[84,90]]},
      "635":{"name":"三首恶龙","types":["dark","dragon"],"stats":[92,105,90,125,90,98],"sp":"sp:635","root":635,"reg":"unova","rank":["dark:2","dragon:2"],"moves":[[1,1],[6,448],[11,30],[15,48],[19,500],[24,56],[29,115],[33,502],[37,470],[42,369],[47,423],[51,162],[55,213],[68,443],[85,90],[89,525]]},
      "636":{"name":"燃烧虫","types":["bug","fire"],"stats":[55,85,55,50,55,60],"sp":"sp:636","root":636,"reg":"unova","rank":["bug:2","fire:2"],"moves":[[1,28],[6,33],[11,217],[16,69],[20,235],[24,268],[29,62],[34,86],[38,237],[48,16],[65,40],[85,21],[89,271]]},
      "637":{"name":"火神蛾","types":["bug","fire"],"stats":[85,60,65,135,105,100],"sp":"sp:637","root":637,"reg":"unova","rank":["bug:2","fire:2"],"moves":[[1,28],[10,217],[14,69],[19,34],[24,73],[30,207],[42,77],[47,38],[52,16],[56,208],[65,43],[70,40],[85,21],[89,41]]},
      "638":{"name":"勾帕路翁","types":["steel","fighting"],"stats":[91,90,129,90,72,108],"lg":true,"sp":"sp:638","root":638,"reg":"unova","rank":["steel:3","fighting:3"],"moves":[[1,127],[7,32],[15,270],[19,296],[28,260],[33,325],[37,298],[41,473],[46,60],[51,16],[55,622],[69,263]]},
      "639":{"name":"代拉基翁","types":["rock","fighting"],"stats":[91,129,90,72,90,108],"lg":true,"sp":"sp:639","root":639,"reg":"unova","rank":["rock:3","fighting:3"],"moves":[[1,127],[7,415],[15,270],[19,296],[23,314],[28,260],[33,298],[37,317],[42,16],[49,622],[65,318],[85,263]]},
      "640":{"name":"毕力吉翁","types":["grass","fighting"],"stats":[91,90,72,90,129,108],"lg":true,"sp":"sp:640","root":640,"reg":"unova","rank":["grass:3","fighting:3"],"moves":[[1,127],[7,8],[15,270],[20,296],[28,260],[32,298],[37,233],[41,473],[45,15],[50,16],[55,306],[59,622],[69,263],[85,22],[90,478],[94,23]]},
      "641":{"name":"龙卷云","types":["flying"],"stats":[79,115,70,125,80,111],"lg":true,"sp":641,"root":641,"reg":"unova","rank":["flying:3"],"moves":[[1,220],[5,73],[13,296],[18,338],[22,48],[26,105],[31,467],[36,42],[40,102],[45,205],[50,99],[55,387],[65,417],[69,623],[74,369],[79,43],[85,168]]},
      "642":{"name":"雷电云","types":["electric","flying"],"stats":[79,115,70,125,80,111],"lg":true,"sp":642,"root":642,"reg":"unova","rank":["electric:3","flying:3"],"moves":[[1,220],[5,123],[13,296],[18,133],[23,338],[27,134],[31,48],[36,624],[41,132],[45,135],[49,138],[54,384],[59,102],[63,439],[67,99],[72,139],[77,387],[81,417],[85,625],[90,369],[94,142],[98,168]]},
      "643":{"name":"莱希拉姆","types":["dragon","fire"],"stats":[100,120,100,150,120,90],"lg":true,"sp":"sp:643","root":643,"reg":"unova","rank":["dragon:3","fire:3"],"moves":[[1,269],[6,30],[10,420],[14,37],[19,34],[24,102],[28,205],[32,470],[37,472],[42,207],[46,423],[50,38],[55,208],[60,213],[65,627],[69,40],[85,90],[89,41],[93,525],[98,628]]},
      "644":{"name":"捷克罗姆","types":["dragon","electric"],"stats":[100,150,120,120,100,90],"lg":true,"sp":"sp:644","root":644,"reg":"unova","rank":["dragon:3","electric:3"],"moves":[[1,30],[6,420],[11,461],[15,37],[19,449],[24,102],[29,238],[33,138],[37,470],[42,472],[47,140],[56,213],[65,629],[85,90],[89,630]]},
      "645":{"name":"土地云","types":["ground","flying"],"stats":[89,125,90,115,80,101],"lg":true,"sp":645,"root":645,"reg":"unova","rank":["ground:3","flying:3"],"moves":[[1,160],[5,415],[10,161],[15,148],[20,314],[30,631],[35,150],[40,152],[44,316],[48,158],[53,205],[57,99],[65,632],[70,318],[75,417],[80,154],[85,90]]},
      "646":{"name":"酋雷姆","types":["dragon","ice"],"stats":[125,130,90,130,90,95],"lg":true,"sp":646,"root":646,"reg":"unova","rank":["dragon:3","ice:3"],"moves":[[1,30],[5,420],[9,633],[14,37],[24,423],[30,562],[34,351],[40,213],[60,345],[80,353],[85,90],[90,525]]},
      "647":{"name":"凯路迪欧","types":["water","fighting"],"stats":[91,72,90,129,90,108],"lg":true,"sp":"sp:647","root":647,"reg":"unova","rank":["water:3","fighting:3"],"moves":[[1,460],[6,634],[10,52],[27,260],[32,254],[42,16],[46,255],[65,57],[85,586]]},
      "648":{"name":"美洛耶塔","types":["normal","psychic"],"stats":[100,77,77,128,128,90],"lg":true,"sp":648,"root":648,"reg":"unova","rank":["normal:3","psychic:3"],"moves":[[1,127],[6,65],[10,610],[14,175],[21,338],[30,635],[34,282],[43,86],[50,187],[55,216],[59,239],[64,213],[84,263]]},
      "649":{"name":"盖诺赛克特","types":["bug","steel"],"stats":[71,120,95,120,95,99],"lg":true,"sp":649,"root":649,"reg":"unova","rank":["bug:3","steel:3"],"moves":[[1,127],[6,146],[14,32],[18,69],[22,331],[28,33],[33,37],[37,86],[41,223],[46,60],[51,242],[56,77],[73,443],[85,143],[90,636]]},
      "650":{"name":"哈力栗","types":["grass"],"stats":[56,61,65,48,45,38],"sp":"sp:650","root":650,"reg":"kalos","rank":["grass:2"],"moves":[[1,1],[5,3],[10,145],[15,48],[19,303],[23,304],[28,454],[33,16],[37,17],[41,233],[46,15],[51,161],[55,389]]},
      "651":{"name":"胖胖哈力","types":["grass"],"stats":[61,78,95,56,58,57],"sp":"sp:651","root":651,"reg":"kalos","rank":["grass:2"],"moves":[[1,1],[5,3],[9,145],[14,48],[19,303],[23,304],[27,613],[32,15],[37,454],[41,16],[45,161],[54,389]]},
      "652":{"name":"布里卡隆","types":["grass","fighting"],"stats":[88,107,122,74,75,64],"sp":"sp:652","root":652,"reg":"kalos","rank":["grass:2","fighting:2"],"moves":[[1,1],[6,3],[10,145],[14,48],[19,270],[24,303],[28,304],[32,256],[37,258],[41,454],[45,613],[50,16],[55,298],[59,233],[63,545],[68,15],[73,161],[77,417],[81,440],[86,389],[91,263]]},
      "653":{"name":"火狐狸","types":["fire"],"stats":[40,45,40,62,60,60],"sp":"sp:653","root":653,"reg":"kalos","rank":["fire:2"],"moves":[[1,27],[6,28],[15,34],[19,70],[30,469],[35,479],[39,282],[43,38],[48,202],[53,239],[57,208],[65,40],[85,41]]},
      "654":{"name":"长尾火狐","types":["fire"],"stats":[59,59,58,90,70,73],"sp":"sp:654","root":654,"reg":"kalos","rank":["fire:2"],"moves":[[1,27],[5,28],[15,34],[19,70],[30,469],[35,479],[40,282],[44,38],[48,208],[53,202],[58,239],[65,40],[85,41]]},
      "655":{"name":"妖火红狐","types":["fire","psychic"],"stats":[75,69,72,114,100,104],"sp":"sp:655","root":655,"reg":"kalos","rank":["fire:2","psychic:2"],"moves":[[1,27],[5,28],[15,172],[20,34],[24,70],[30,469],[35,207],[40,330],[44,558],[48,479],[53,38],[58,208],[62,202],[66,239],[74,40],[85,295],[89,41]]},
      "656":{"name":"呱呱泡蛙","types":["water"],"stats":[41,56,40,62,44,71],"sp":"sp:656","root":656,"reg":"kalos","rank":["water:2"],"moves":[[1,169],[5,45],[10,365],[15,50],[21,610],[25,357],[29,415],[34,275],[39,254],[43,324],[47,255],[65,57]]},
      "657":{"name":"呱头蛙","types":["water"],"stats":[54,63,52,83,56,97],"sp":"sp:657","root":657,"reg":"kalos","rank":["water:2"],"moves":[[1,169],[6,45],[10,365],[14,50],[23,610],[28,357],[32,275],[36,254],[41,415],[46,324],[50,255],[65,57]]},
      "658":{"name":"甲贺忍蛙","types":["water","dark"],"stats":[72,95,67,103,71,122],"sp":"sp:658","root":658,"reg":"kalos","rank":["water:2","dark:2"],"moves":[[1,169],[6,45],[11,365],[15,637],[19,50],[24,357],[29,501],[33,486],[37,610],[42,275],[46,369],[50,254],[55,415],[60,105],[64,324],[68,255],[73,205],[78,57]]},
      "659":{"name":"掘掘兔","types":["normal"],"stats":[38,36,38,32,36,57],"sp":"sp:659","root":659,"reg":"kalos","rank":["normal:0"],"moves":[[1,159],[5,1],[10,179],[15,161],[19,378],[23,101],[28,411],[32,130],[36,148],[41,152],[46,324],[50,16],[54,103],[59,154]]},
      "660":{"name":"掘地兔","types":["normal","ground"],"stats":[85,56,77,50,77,78],"sp":"sp:660","root":660,"reg":"kalos","rank":["normal:1","ground:1"],"moves":[[1,159],[5,1],[10,179],[15,161],[19,378],[23,101],[28,411],[33,130],[37,148],[41,152],[46,324],[51,16],[55,103],[65,154],[70,417],[85,398]]},
      "661":{"name":"小箭雀","types":["normal","flying"],"stats":[45,50,43,40,38,62],"sp":"sp:661","root":661,"reg":"kalos","rank":["normal:0","flying:0"],"moves":[[1,104],[5,1],[10,28],[15,378],[20,93],[24,467],[28,338],[33,97],[38,105],[42,397],[46,433],[51,33],[56,512],[60,16],[64,99],[70,21],[85,224]]},
      "662":{"name":"火箭雀","types":["fire","flying"],"stats":[62,73,55,56,52,84],"sp":"sp:662","root":662,"reg":"kalos","rank":["fire:1","flying:1"],"moves":[[1,104],[6,1],[10,28],[15,378],[20,93],[25,467],[29,33],[33,338],[38,97],[43,397],[47,455],[51,433],[56,16],[61,512],[65,99],[69,40],[85,271],[90,21],[94,224]]},
      "663":{"name":"烈箭鹰","types":["fire","flying"],"stats":[78,81,71,74,69,126],"sp":"sp:663","root":663,"reg":"kalos","rank":["fire:1","flying:1"],"moves":[[1,104],[6,1],[11,28],[15,33],[19,378],[24,34],[29,93],[33,467],[37,338],[42,97],[47,455],[51,433],[55,38],[60,208],[65,16],[69,512],[74,43],[79,40],[85,224],[89,271],[94,21]]},
      "664":{"name":"粉蝶虫","types":["bug"],"stats":[38,35,40,27,25,35],"sp":"sp:664","root":664,"reg":"kalos","rank":["bug:0"],"moves":[[1,1],[6,67],[15,62]]},
      "665":{"name":"粉蝶蛹","types":["bug"],"stats":[45,22,60,27,30,29],"sp":"sp:665","root":665,"reg":"kalos","rank":["bug:1"],"moves":[[1,1],[6,67],[15,62],[20,69]]},
      "666":{"name":"彩粉蝶","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:666","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[1,1],[6,67],[10,73],[15,62],[20,69],[24,467],[28,70],[33,64],[38,185],[42,42],[46,77],[55,43]]},
      "667":{"name":"小狮狮","types":["fire","normal"],"stats":[62,50,58,73,54,72],"sp":"sp:667","root":667,"reg":"kalos","rank":["fire:1","normal:1"],"moves":[[1,1],[6,28],[11,56],[15,93],[20,16],[25,269],[30,216],[36,38],[41,102],[46,213],[50,208],[65,41]]},
      "668":{"name":"火炎狮","types":["fire","normal"],"stats":[86,68,72,109,66,106],"sp":"sp:668","root":668,"reg":"kalos","rank":["fire:2","normal:2"],"moves":[[1,1],[6,28],[11,56],[15,93],[23,269],[30,469],[35,216],[39,38],[43,102],[48,208],[53,213],[68,41]]},
      "669":{"name":"花蓓蓓","types":["fairy"],"stats":[44,38,39,61,79,42],"sp":"sp:669","root":669,"reg":"kalos","rank":["fairy:1"],"moves":[[1,1],[5,3],[10,492],[15,6],[19,185],[23,8],[30,190],[36,17],[41,193],[54,306],[74,26]]},
      "670":{"name":"花叶蒂","types":["fairy"],"stats":[54,45,47,75,98,52],"sp":"sp:670","root":670,"reg":"kalos","rank":["fairy:1"],"moves":[[1,1],[5,3],[9,492],[15,6],[20,185],[25,8],[30,190],[36,17],[46,193],[54,306],[74,26]]},
      "671":{"name":"花洁夫人","types":["fairy"],"stats":[78,65,68,112,154,75],"sp":"sp:671","root":671,"reg":"kalos","rank":["fairy:2"],"moves":[[1,1],[6,3],[10,492],[15,6],[20,185],[25,8],[30,190],[36,17],[46,193],[54,306],[74,26]]},
      "672":{"name":"坐骑小羊","types":["grass"],"stats":[66,65,48,62,57,52],"sp":"sp:672","root":672,"reg":"kalos","rank":["grass:1"],"moves":[[1,1],[7,3],[13,6],[17,8],[22,16],[27,148],[32,15],[45,307],[65,21],[85,22],[89,23]]},
      "673":{"name":"坐骑山羊","types":["grass"],"stats":[123,100,62,97,81,68],"sp":"sp:673","root":673,"reg":"kalos","rank":["grass:2"],"moves":[[1,1],[7,3],[13,6],[18,8],[22,16],[27,148],[32,15],[36,105],[52,307],[65,154],[85,22],[89,21],[93,23]]},
      "674":{"name":"顽皮熊猫","types":["fighting"],"stats":[67,82,62,46,48,43],"sp":"sp:674","root":674,"reg":"kalos","rank":["fighting:0"],"moves":[[1,1],[5,516],[12,612],[17,402],[21,258],[25,37],[30,543],[35,298],[39,102],[43,162],[48,510],[68,164]]},
      "675":{"name":"霸道熊猫","types":["fighting","dark"],"stats":[95,124,78,69,71,58],"sp":"sp:675","root":675,"reg":"kalos","rank":["fighting:1","dark:1"],"moves":[[1,1],[5,516],[12,612],[17,402],[22,258],[26,37],[30,248],[35,543],[40,298],[44,517],[48,403],[53,162],[58,639],[62,503],[66,510],[71,417],[85,164]]},
      "676":{"name":"多丽米亚","types":["normal"],"stats":[75,80,60,65,90,102],"sp":"sp:676","root":676,"reg":"kalos","rank":["normal:1"],"moves":[[1,1],[12,56],[22,48],[35,16],[42,240]]},
      "677":{"name":"妙喵","types":["psychic"],"stats":[62,48,54,63,60,68],"sp":"sp:677","root":677,"reg":"kalos","rank":["psychic:0"],"moves":[[1,27],[6,182],[11,65],[18,210],[22,70],[30,330],[35,558],[45,239]]},
      "678":{"name":"超能妙喵","types":["psychic"],"stats":[74,48,76,83,81,104],"sp":"sp:678","root":678,"reg":"kalos","rank":["psychic:1"],"moves":[[1,27],[6,182],[11,65],[18,210],[22,70],[26,240],[31,330],[36,558],[50,239]]},
      "679":{"name":"独剑鞘","types":["steel","ghost"],"stats":[45,80,100,35,37,28],"sp":"sp:679","root":679,"reg":"kalos","rank":["steel:1","ghost:1"],"moves":[[1,1],[5,146],[9,486],[14,105],[19,82],[23,153],[28,37],[33,248],[37,539],[41,462],[48,622]]},
      "680":{"name":"双剑鞘","types":["steel","ghost"],"stats":[59,110,150,45,49,35],"sp":"sp:680","root":680,"reg":"kalos","rank":["steel:1","ghost:1"],"moves":[[1,1],[6,146],[10,486],[15,105],[20,82],[24,153],[28,37],[33,248],[38,539],[42,462],[56,622]]},
      "681":{"name":"坚盾剑怪","types":["steel","ghost"],"stats":[60,50,140,50,140,60],"sp":"sp:681","root":681,"reg":"kalos","rank":["steel:2","ghost:2"],"moves":[[1,1],[6,146],[10,486],[14,105],[19,82],[24,153],[28,37],[32,248],[37,539],[42,370],[46,60],[50,622]]},
      "682":{"name":"粉香香","types":["fairy"],"stats":[78,52,60,63,65,23],"sp":"sp:682","root":682,"reg":"kalos","rank":["fairy:2"],"moves":[[1,492],[6,128],[11,215],[15,185],[21,378],[27,239],[32,190],[36,193]]},
      "683":{"name":"芳香精","types":["fairy"],"stats":[101,72,72,99,89,29],"sp":"sp:683","root":683,"reg":"kalos","rank":["fairy:2"],"moves":[[1,492],[5,128],[10,215],[15,185],[21,378],[27,239],[32,190],[37,193]]},
      "684":{"name":"绵绵泡芙","types":["fairy"],"stats":[62,48,66,59,57,49],"sp":"sp:684","root":684,"reg":"kalos","rank":["fairy:2"],"moves":[[1,1],[6,492],[12,185],[18,610],[27,306],[31,190]]},
      "685":{"name":"胖甜妮","types":["fairy"],"stats":[82,80,86,85,75,72],"sp":"sp:685","root":685,"reg":"kalos","rank":["fairy:2"],"moves":[[1,1],[6,492],[12,185],[18,610],[27,306],[32,190],[36,214]]},
      "686":{"name":"好啦鱿","types":["dark","psychic"],"stats":[53,54,53,37,46,45],"sp":"sp:686","root":686,"reg":"kalos","rank":["dark:1","psychic:1"],"moves":[[1,104],[6,1],[11,273],[15,197],[20,94],[25,281],[29,70],[33,501],[38,297],[43,37],[47,248],[51,475],[56,502],[61,503],[65,164],[73,295]]},
      "687":{"name":"乌贼王","types":["dark","psychic"],"stats":[86,92,88,68,75,73],"sp":"sp:687","root":687,"reg":"kalos","rank":["dark:2","psychic:2"],"moves":[[1,104],[6,1],[11,273],[15,197],[19,94],[24,281],[29,70],[33,501],[37,297],[42,37],[47,248],[51,475],[55,502],[60,517],[65,503],[69,164],[77,295]]},
      "688":{"name":"龟脚脚","types":["rock","water"],"stats":[42,52,67,39,56,50],"sp":"sp:688","root":688,"reg":"kalos","rank":["rock:1","water:1"],"moves":[[1,159],[5,27],[10,45],[15,146],[19,415],[23,314],[28,36],[33,642],[37,37],[41,254],[46,316],[51,317],[55,361],[59,248],[64,277],[69,262],[73,318]]},
      "689":{"name":"龟足巨铠","types":["rock","water"],"stats":[72,105,115,54,86,68],"sp":"sp:689","root":689,"reg":"kalos","rank":["rock:2","water:2"],"moves":[[1,159],[5,27],[9,45],[14,146],[19,415],[23,314],[27,36],[32,642],[37,37],[41,254],[45,316],[50,317],[55,379],[59,248],[64,277],[69,262],[73,318],[85,59]]},
      "690":{"name":"垃垃藻","types":["poison","water"],"stats":[50,60,60,60,60,30],"sp":"sp:690","root":690,"reg":"kalos","rank":["poison:0","water:0"],"moves":[[1,1],[6,225],[10,200],[14,45],[19,274],[24,481],[28,10],[32,275],[37,118],[42,423],[46,54],[51,229],[65,57],[85,121]]},
      "691":{"name":"毒藻龙","types":["poison","dragon"],"stats":[65,75,90,97,123,44],"sp":"sp:691","root":691,"reg":"kalos","rank":["poison:1","dragon:1"],"moves":[[1,1],[6,225],[11,200],[15,95],[19,45],[24,449],[29,481],[33,274],[38,10],[43,470],[47,50],[51,275],[56,118],[61,423],[65,54],[69,229],[74,57],[85,90],[89,525]]},
      "692":{"name":"铁臂枪虾","types":["water"],"stats":[50,53,62,58,63,44],"sp":"sp:692","root":692,"reg":"kalos","rank":["water:1"],"moves":[[1,45],[5,377],[10,378],[15,274],[19,481],[24,415],[29,52],[33,275],[37,254],[42,473],[47,324],[51,255],[65,381],[70,57]]},
      "693":{"name":"钢炮臂虾","types":["water"],"stats":[71,73,88,120,89,59],"sp":"sp:693","root":693,"reg":"kalos","rank":["water:2"],"moves":[[1,45],[5,377],[10,378],[15,274],[20,415],[24,52],[30,254],[42,473],[46,255],[50,324],[57,369],[63,423],[67,57]]},
      "694":{"name":"伞电蜥","types":["electric","normal"],"stats":[44,38,33,61,43,70],"sp":"sp:694","root":694,"reg":"kalos","rank":["electric:0","normal:0"],"moves":[[1,159],[5,169],[9,123],[15,101],[20,133],[24,134],[28,93],[33,132],[38,148],[42,97],[46,384],[51,125],[56,139],[60,142]]},
      "695":{"name":"光电伞蜥","types":["electric","normal"],"stats":[62,55,52,109,94,109],"sp":"sp:695","root":695,"reg":"kalos","rank":["electric:1","normal:1"],"moves":[[1,159],[6,169],[10,123],[15,101],[20,133],[25,134],[29,93],[33,132],[38,148],[43,97],[47,384],[51,125],[56,139],[61,213],[65,142]]},
      "696":{"name":"宝宝暴龙","types":["rock","dragon"],"stats":[58,89,77,45,45,48],"sp":"sp:696","root":696,"reg":"kalos","rank":["rock:2","dragon:2"],"moves":[[1,1],[8,420],[15,314],[19,48],[23,449],[28,323],[33,316],[37,317],[41,102],[46,472],[56,154],[65,318],[85,168],[90,90]]},
      "697":{"name":"怪颚龙","types":["rock","dragon"],"stats":[82,121,119,69,59,71],"sp":"sp:697","root":697,"reg":"kalos","rank":["rock:2","dragon:2"],"moves":[[1,1],[8,420],[15,524],[20,314],[24,48],[28,323],[33,316],[38,317],[42,102],[46,472],[56,440],[65,154],[69,318],[85,168],[90,90],[94,497]]},
      "698":{"name":"冰雪龙","types":["rock","ice"],"stats":[77,59,50,67,63,46],"sp":"sp:698","root":698,"reg":"kalos","rank":["rock:2","ice:2"],"moves":[[1,434],[8,420],[12,342],[17,436],[22,16],[26,344],[30,125],[35,316],[39,317],[43,562],[48,345],[56,443],[65,318],[69,353]]},
      "699":{"name":"冰雪巨龙","types":["rock","ice"],"stats":[123,77,72,99,92,58],"sp":"sp:699","root":699,"reg":"kalos","rank":["rock:2","ice:2"],"moves":[[1,434],[8,420],[12,342],[17,436],[22,16],[26,344],[30,125],[35,317],[40,562],[44,345],[62,353],[67,318],[72,443]]},
      "700":{"name":"仙子伊布","types":["fairy"],"stats":[95,65,65,110,130,60],"sp":"sp:700","root":700,"reg":"kalos","rank":["fairy:2"],"moves":[[1,1],[6,210],[10,130],[20,93],[25,48],[30,182],[34,185],[38,190],[50,193],[70,21],[85,59]]},
      "701":{"name":"摔角鹰人","types":["fighting","flying"],"stats":[78,92,75,74,63,118],"sp":"sp:701","root":701,"reg":"kalos","rank":["fighting:2","flying:2"],"moves":[[1,1],[6,644],[11,218],[15,256],[19,258],[24,357],[29,298],[33,299],[37,324],[45,99],[65,645],[85,399],[89,100]]},
      "702":{"name":"咚咚鼠","types":["electric","fairy"],"stats":[67,58,57,81,67,101],"sp":"sp:702","root":702,"reg":"kalos","rank":["electric:2","fairy:2"],"moves":[[1,553],[5,1],[15,123],[20,133],[24,185],[28,134],[33,132],[38,125],[42,646],[46,384],[51,190],[56,439],[60,139],[64,103],[69,142]]},
      "703":{"name":"小碎钻","types":["rock","fairy"],"stats":[50,50,150,50,150,50],"sp":"sp:703","root":703,"reg":"kalos","rank":["rock:2","fairy:2"],"moves":[[1,1],[5,374],[15,378],[20,314],[30,317],[34,190],[45,249],[55,193],[65,318],[85,547]]},
      "704":{"name":"黏黏宝","types":["dragon"],"stats":[45,50,35,55,75,40],"sp":"sp:704","root":704,"reg":"kalos","rank":["dragon:2"],"moves":[[1,217],[6,1],[10,520],[14,30],[20,378],[25,50],[35,423],[45,162],[50,453],[70,90],[85,525]]},
      "705":{"name":"黏美儿","types":["dragon"],"stats":[68,75,53,83,113,60],"sp":"sp:705","root":705,"reg":"kalos","rank":["dragon:2"],"moves":[[1,217],[6,1],[11,520],[15,30],[20,378],[25,50],[35,423],[40,7],[49,162],[56,453],[76,90],[85,525]]},
      "706":{"name":"黏美龙","types":["dragon"],"stats":[90,100,70,110,150,80],"sp":"sp:706","root":706,"reg":"kalos","rank":["dragon:2"],"moves":[[1,217],[5,1],[10,520],[14,30],[20,378],[25,50],[30,472],[35,423],[40,7],[45,54],[50,162],[58,453],[78,20],[85,90],[90,525]]},
      "707":{"name":"钥圈儿","types":["steel","fairy"],"stats":[57,80,91,80,87,75],"sp":"sp:707","root":707,"reg":"kalos","rank":["steel:2","fairy:2"],"moves":[[1,220],[5,1],[10,492],[24,185],[30,190],[34,334],[39,60],[44,214],[48,503]]},
      "708":{"name":"小木灵","types":["ghost","grass"],"stats":[43,70,48,50,60,38],"sp":"sp:708","root":708,"reg":"kalos","rank":["ghost:0","grass:0"],"moves":[[1,220],[5,1],[9,648],[14,199],[19,287],[23,303],[27,304],[32,202],[37,200],[41,203],[45,617],[50,539],[55,15],[59,540],[63,550],[76,389]]},
      "709":{"name":"朽木妖","types":["ghost","grass"],"stats":[85,110,76,65,82,56],"sp":"sp:709","root":709,"reg":"kalos","rank":["ghost:1","grass:1"],"moves":[[1,220],[6,1],[10,648],[14,199],[19,287],[24,303],[28,304],[32,202],[37,200],[42,203],[46,539],[50,617],[55,15],[59,540],[63,550],[76,389]]},
      "710":{"name":"南瓜精","types":["ghost","grass"],"stats":[49,66,70,44,55,51],"sp":"sp:710","root":710,"reg":"kalos","rank":["ghost:1","grass:1"],"moves":[[1,220],[6,486],[11,199],[15,6],[19,203],[24,233],[32,15],[36,370]]},
      "711":{"name":"南瓜怪人","types":["ghost","grass"],"stats":[65,90,122,58,75,84],"sp":"sp:711","root":711,"reg":"kalos","rank":["ghost:2","grass:2"],"moves":[[1,220],[5,486],[10,199],[15,6],[19,203],[23,233],[32,15],[36,370],[48,540],[68,20]]},
      "712":{"name":"冰宝","types":["ice"],"stats":[55,69,85,32,35,28],"sp":"sp:712","root":712,"reg":"kalos","rank":["ice:1"],"moves":[[1,47],[6,434],[12,342],[17,436],[21,349],[25,48],[30,447],[35,351],[39,352],[43,102],[48,16],[56,21]]},
      "713":{"name":"冰岩怪","types":["ice"],"stats":[95,117,184,44,46,28],"sp":"sp:713","root":713,"reg":"kalos","rank":["ice:2"],"moves":[[1,47],[6,434],[12,342],[17,436],[22,349],[26,162],[30,48],[35,447],[40,351],[44,352],[48,102],[53,16],[58,364],[71,21],[85,59]]},
      "714":{"name":"嗡蝠","types":["flying","dragon"],"stats":[40,30,35,45,40,55],"sp":"sp:714","root":714,"reg":"kalos","rank":["flying:1","dragon:1"],"moves":[[1,217],[6,1],[10,73],[14,223],[19,64],[24,48],[28,467],[32,472],[37,97],[42,103],[46,42],[50,423],[65,43],[85,525]]},
      "715":{"name":"音波龙","types":["flying","dragon"],"stats":[85,70,80,97,80,123],"sp":"sp:715","root":715,"reg":"kalos","rank":["flying:2","dragon:2"],"moves":[[1,217],[6,1],[11,73],[15,223],[19,64],[24,105],[29,48],[33,467],[37,472],[42,97],[47,103],[51,42],[56,423],[65,43],[85,525],[89,541]]},
      "716":{"name":"哲尔尼亚斯","types":["fairy"],"stats":[126,131,95,131,98,99],"lg":true,"sp":"sp:716","root":716,"reg":"kalos","rank":["fairy:3"],"moves":[[1,1],[10,344],[15,185],[20,248],[30,190],[35,617],[45,214],[50,16],[60,193],[80,167],[85,440],[89,263],[93,90]]},
      "717":{"name":"伊裴尔塔尔","types":["dark","flying"],"stats":[126,131,95,131,98,99],"lg":true,"sp":"sp:717","root":717,"reg":"kalos","rank":["dark:3","flying:3"],"moves":[[1,73],[5,97],[10,500],[15,338],[20,501],[24,105],[28,240],[35,42],[40,369],[45,652],[50,239],[55,99],[59,540],[63,503],[68,471],[73,43],[85,443],[89,586],[94,100]]},
      "718":{"name":"基格尔德","types":["dragon","ground"],"stats":[108,100,121,81,95,95],"lg":true,"sp":"sp:718","root":718,"reg":"kalos","rank":["dragon:3","ground:3"],"moves":[[1,373],[6,30],[10,48],[14,148],[19,653],[23,654],[27,102],[40,423],[45,655],[49,163],[56,109],[65,656],[80,154],[88,272],[92,90]]},
      "719":{"name":"蒂安希","types":["rock","fairy"],"stats":[50,100,150,100,150,50],"lg":true,"sp":"sp:719","root":719,"reg":"kalos","rank":["rock:3","fairy:3"],"moves":[[1,1],[14,415],[18,185],[22,378],[28,420],[33,190],[45,214],[49,316],[63,249],[68,657],[77,193],[85,547]]},
      "720":{"name":"胡帕","types":["psychic","ghost"],"stats":[80,110,60,150,130,70],"lg":true,"sp":720,"root":720,"reg":"kalos","rank":["psychic:3","ghost:3"],"moves":[[1,65],[6,220],[19,70],[30,330],[34,282],[39,540],[55,370],[75,658],[85,239],[90,295]]},
      "721":{"name":"波尔凯尼恩","types":["fire","water"],"stats":[80,110,120,130,90,70],"lg":true,"sp":"sp:721","root":721,"reg":"kalos","rank":["fire:3","water:3"],"moves":[[1,535],[5,45],[12,533],[17,269],[24,50],[36,34],[42,323],[47,38],[51,208],[55,162],[60,254],[65,16],[69,659],[73,40],[85,41]]},
      "17201":{"name":"皮丘 (Troizépi)","types":["electric"],"stats":[20,40,15,35,35,60],"sp":"sp:17201","root":172,"reg":"johto","rank":["electric:0"],"moves":[[1,123],[8,128],[15,133],[20,134],[25,135],[29,125],[33,384],[38,138],[45,139],[49,140],[65,142],[85,143]]},
      "20101":{"name":"未知图腾 B","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20101","root":20101,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20102":{"name":"未知图腾 C","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20102","root":20102,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20103":{"name":"未知图腾 D","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20103","root":20103,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20104":{"name":"未知图腾 E","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20104","root":20104,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20105":{"name":"未知图腾 F","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20105","root":20105,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20106":{"name":"未知图腾 G","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20106","root":20106,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20107":{"name":"未知图腾 H","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20107","root":20107,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20108":{"name":"未知图腾 I","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20108","root":20108,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20109":{"name":"未知图腾 J","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20109","root":20109,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20110":{"name":"未知图腾 K","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20110","root":20110,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20111":{"name":"未知图腾 L","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20111","root":20111,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20112":{"name":"未知图腾 M","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20112","root":20112,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20113":{"name":"未知图腾 N","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20113","root":20113,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20114":{"name":"未知图腾 O","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20114","root":20114,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20115":{"name":"未知图腾 P","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20115","root":20115,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20116":{"name":"未知图腾 Q","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20116","root":20116,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20117":{"name":"未知图腾 R","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20117","root":20117,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20118":{"name":"未知图腾 S","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20118","root":20118,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20119":{"name":"未知图腾 T","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20119","root":20119,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20120":{"name":"未知图腾 U","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20120","root":20120,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20121":{"name":"未知图腾 V","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20121","root":20121,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20122":{"name":"未知图腾 W","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20122","root":20122,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20123":{"name":"未知图腾 X","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20123","root":20123,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20124":{"name":"未知图腾 Y","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20124","root":20124,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20125":{"name":"未知图腾 Z","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20125","root":20125,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20126":{"name":"未知图腾 !","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20126","root":20126,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "20127":{"name":"未知图腾 ?","types":["psychic"],"stats":[48,72,48,72,48,48],"sp":"sp:20127","root":20127,"reg":"johto","rank":["psychic:1"],"moves":[[1,411]]},
      "35101":{"name":"飘浮泡泡 (太阳的样子)","types":["fire"],"stats":[70,70,70,70,70,70],"sp":"sp:35101","root":351,"reg":"hoenn","rank":["fire:2"],"moves":[[1,1],[10,28],[15,45],[19,434],[23,56],[35,57],[55,353],[65,40],[69,43]]},
      "35102":{"name":"飘浮泡泡 (雨水的样子)","types":["water"],"stats":[70,70,70,70,70,70],"sp":"sp:35102","root":351,"reg":"hoenn","rank":["water:2"],"moves":[[1,1],[10,28],[15,45],[20,434],[24,56],[35,57],[55,353],[65,40],[69,43]]},
      "35103":{"name":"飘浮泡泡 (雪云的样子)","types":["ice"],"stats":[70,70,70,70,70,70],"sp":"sp:35103","root":351,"reg":"hoenn","rank":["ice:2"],"moves":[[1,1],[10,28],[14,45],[19,434],[24,56],[35,57],[55,353],[65,40],[70,43]]},
      "38601":{"name":"代欧奇希斯 (攻击形态)","types":["psychic"],"stats":[50,180,20,180,20,150],"lg":true,"sp":386,"root":386,"reg":"hoenn","rank":["psychic:3"],"moves":[[1,108],[7,287],[15,172],[19,70],[23,297],[28,282],[33,239],[51,443],[71,571]]},
      "38602":{"name":"代欧奇希斯 (防御形态)","types":["psychic"],"stats":[50,70,160,70,160,90],"lg":true,"sp":386,"root":386,"reg":"hoenn","rank":["psychic:3"],"moves":[[1,108],[7,287],[15,172],[20,70],[24,297],[28,282],[33,239],[51,443],[71,571]]},
      "38603":{"name":"代欧奇希斯 (速度形态)","types":["psychic"],"stats":[50,95,90,95,90,180],"lg":true,"sp":386,"root":386,"reg":"hoenn","rank":["psychic:3"],"moves":[[1,108],[7,287],[15,172],[20,70],[25,297],[29,282],[33,239],[51,443],[71,571]]},
      "41201":{"name":"结草儿 (砂土蓑衣)","types":["bug"],"stats":[40,29,45,29,45,36],"sp":"sp:41201","root":412,"reg":"sinnoh","rank":["bug:0"],"moves":[[10,1],[15,62],[20,411]]},
      "41202":{"name":"结草儿 (垃圾蓑衣)","types":["bug"],"stats":[40,29,45,29,45,36],"sp":"sp:41202","root":412,"reg":"sinnoh","rank":["bug:0"],"moves":[[10,1],[15,62],[20,411]]},
      "41301":{"name":"结草贵妇 (砂土蓑衣)","types":["bug","ground"],"stats":[60,79,105,59,85,36],"sp":"sp:41301","root":413,"reg":"sinnoh","rank":["bug:1","ground:1"],"moves":[[10,1],[15,69],[20,230],[24,62],[28,411],[33,65],[38,6],[42,17],[47,70],[52,378],[56,239],[60,306],[65,77],[70,23]]},
      "41302":{"name":"结草贵妇 (垃圾蓑衣)","types":["bug","steel"],"stats":[60,69,95,69,95,36],"sp":"sp:41302","root":413,"reg":"sinnoh","rank":["bug:1","steel:1"],"moves":[[10,1],[15,69],[20,230],[25,62],[29,411],[34,65],[39,6],[43,17],[47,70],[52,378],[57,239],[61,306],[65,77],[70,23]]},
      "42101":{"name":"樱花儿 (晴天形态)","types":["grass"],"stats":[70,60,70,87,78,85],"sp":"sp:42101","root":421,"reg":"sinnoh","rank":["grass:1"],"moves":[[20,8],[34,16],[41,24],[61,22]]},
      "42201":{"name":"无壳海兔 (东海)","types":["water"],"stats":[76,48,48,57,62,34],"sp":"sp:42201","root":422,"reg":"sinnoh","rank":["water:0"],"moves":[[1,159],[5,45],[11,116],[16,50],[20,311],[24,411],[29,420],[34,162],[38,275],[42,254],[47,453],[51,158],[55,57]]},
      "42301":{"name":"海兔兽 (东海)","types":["water","ground"],"stats":[111,83,68,92,82,39],"sp":"sp:42301","root":423,"reg":"sinnoh","rank":["water:1","ground:1"],"moves":[[1,159],[5,45],[11,116],[16,50],[20,311],[24,411],[29,420],[34,162],[38,150],[42,152],[47,275],[52,254],[56,453],[60,158],[65,154],[70,57]]},
      "47901":{"name":"洛托姆 (加热形态)","types":["electric","fire"],"stats":[50,65,107,105,107,86],"sp":479,"root":479,"reg":"sinnoh","rank":["electric:2","fire:2"],"moves":[[1,220],[5,123],[10,199],[15,133],[19,134],[23,287],[28,132],[33,125],[37,590],[41,135],[46,384],[51,370],[55,139],[59,387],[65,142],[85,41]]},
      "47902":{"name":"洛托姆 (清洗形态)","types":["electric","water"],"stats":[50,65,107,105,107,86],"sp":479,"root":479,"reg":"sinnoh","rank":["electric:2","water:2"],"moves":[[1,220],[5,123],[10,199],[15,133],[20,134],[24,287],[28,132],[33,125],[38,590],[42,135],[46,384],[51,370],[56,139],[60,387],[65,142],[70,57]]},
      "47903":{"name":"洛托姆 (结冰形态)","types":["electric","ice"],"stats":[50,65,107,105,107,86],"sp":479,"root":479,"reg":"sinnoh","rank":["electric:2","ice:2"],"moves":[[1,220],[6,123],[10,199],[15,133],[20,134],[25,287],[29,132],[33,125],[38,590],[43,135],[47,384],[51,370],[56,139],[61,387],[65,142],[70,353]]},
      "47904":{"name":"洛托姆 (旋转形态)","types":["electric","flying"],"stats":[50,65,107,105,107,86],"sp":479,"root":479,"reg":"sinnoh","rank":["electric:2","flying:2"],"moves":[[1,220],[6,123],[11,199],[15,133],[19,134],[24,287],[29,132],[33,125],[37,590],[42,135],[47,384],[51,370],[56,139],[61,42],[65,387],[69,142]]},
      "47905":{"name":"洛托姆 (切割形态)","types":["electric","grass"],"stats":[50,65,107,105,107,86],"sp":479,"root":479,"reg":"sinnoh","rank":["electric:2","grass:2"],"moves":[[1,220],[5,123],[10,199],[15,133],[19,134],[23,287],[28,132],[33,125],[37,590],[42,135],[47,384],[51,370],[55,139],[60,387],[65,142],[85,23]]},
      "48701":{"name":"骑拉帝纳 (起源形态)","types":["ghost","dragon"],"stats":[150,120,100,120,100,90],"lg":true,"sp":487,"root":487,"reg":"sinnoh","rank":["ghost:3","dragon:3"],"moves":[[1,486],[6,590],[10,30],[15,420],[21,203],[28,37],[32,370],[45,423],[50,540],[56,473],[65,550],[70,158],[85,597],[89,90],[94,525]]},
      "49201":{"name":"谢米 (天空形态)","types":["grass","flying"],"stats":[100,103,75,120,75,127],"lg":true,"sp":492,"root":492,"reg":"sinnoh","rank":["grass:3","flying:3"],"moves":[[10,8],[30,233],[35,15],[40,17],[45,24],[49,214],[54,42],[70,306],[82,128],[87,22],[92,603],[100,23]]},
      "49301":{"name":"阿尔宙斯 (火)","types":["fire"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["fire:3"],"moves":[[1,257],[15,215],[20,101],[25,93],[29,158],[33,213],[50,443],[70,295],[90,660]]},
      "49302":{"name":"阿尔宙斯 (水)","types":["water"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["water:3"],"moves":[[1,257],[15,215],[19,101],[24,93],[29,158],[33,213],[50,443],[70,295],[90,661]]},
      "49303":{"name":"阿尔宙斯 (草)","types":["grass"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["grass:3"],"moves":[[1,257],[15,215],[19,101],[23,93],[28,158],[33,213],[50,443],[70,295],[90,662]]},
      "49304":{"name":"阿尔宙斯 (电)","types":["electric"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["electric:3"],"moves":[[1,257],[15,215],[20,101],[24,93],[28,158],[33,213],[50,443],[70,295],[90,663]]},
      "49305":{"name":"阿尔宙斯 (冰)","types":["ice"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["ice:3"],"moves":[[1,257],[15,215],[20,101],[25,93],[29,158],[33,213],[50,443],[70,295],[90,664]]},
      "49306":{"name":"阿尔宙斯 (格斗)","types":["fighting"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["fighting:3"],"moves":[[1,257],[15,215],[19,101],[24,93],[29,158],[33,213],[50,443],[70,295],[90,665]]},
      "49307":{"name":"阿尔宙斯 (毒)","types":["poison"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["poison:3"],"moves":[[1,257],[15,215],[19,101],[24,93],[29,158],[33,213],[50,443],[70,295],[90,666]]},
      "49308":{"name":"阿尔宙斯 (地面)","types":["ground"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["ground:3"],"moves":[[1,257],[15,215],[19,101],[23,93],[28,158],[33,213],[50,443],[70,295],[90,667]]},
      "49309":{"name":"阿尔宙斯 (飞行)","types":["flying"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["flying:3"],"moves":[[1,257],[15,215],[20,101],[24,93],[28,158],[33,213],[50,443],[70,295],[90,668]]},
      "49310":{"name":"阿尔宙斯 (超能力)","types":["psychic"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["psychic:3"],"moves":[[1,257],[15,215],[20,101],[25,93],[29,158],[33,213],[50,443],[70,669],[90,295]]},
      "49311":{"name":"阿尔宙斯 (虫)","types":["bug"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["bug:3"],"moves":[[1,257],[15,215],[19,101],[24,93],[29,158],[33,213],[50,443],[70,295],[90,670]]},
      "49312":{"name":"阿尔宙斯 (岩石)","types":["rock"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["rock:3"],"moves":[[1,257],[15,215],[19,101],[23,93],[28,158],[33,213],[50,443],[70,295],[90,671]]},
      "49313":{"name":"阿尔宙斯 (幽灵)","types":["ghost"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["ghost:3"],"moves":[[1,257],[15,215],[20,101],[24,93],[29,158],[34,213],[50,443],[70,295],[90,672]]},
      "49314":{"name":"阿尔宙斯 (龙)","types":["dragon"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["dragon:3"],"moves":[[1,257],[15,215],[20,101],[24,93],[28,158],[33,213],[50,443],[70,295],[90,673]]},
      "49315":{"name":"阿尔宙斯 (恶)","types":["dark"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["dark:3"],"moves":[[1,257],[15,215],[20,101],[25,93],[29,158],[33,213],[50,443],[70,295],[90,674]]},
      "49316":{"name":"阿尔宙斯 (钢)","types":["steel"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["steel:3"],"moves":[[1,257],[15,215],[19,101],[24,93],[29,158],[33,213],[50,443],[70,295],[90,675]]},
      "52101":{"name":"高傲雉鸡 (雌性的样子)","types":["normal","flying"],"stats":[80,115,80,65,55,93],"sp":"sp:52101","root":521,"reg":"unova","rank":["normal:1","flying:1"],"moves":[[16,467],[36,42],[56,100]]},
      "55001":{"name":"野蛮鲈鱼 (蓝条纹的样子)","types":["water"],"stats":[70,92,65,80,55,98],"sp":"sp:55001","root":550,"reg":"unova","rank":["water:0"],"moves":[[1,45],[5,387],[9,378],[14,460],[19,274],[23,50],[27,481],[32,48],[37,275],[41,102],[45,16],[56,58],[76,168],[85,497]]},
      "55501":{"name":"达摩狒狒 (达摩模式)","types":["fire","psychic"],"stats":[105,30,105,140,105,55],"sp":"sp:55501","root":555,"reg":"unova","rank":["fire:1","psychic:1"],"moves":[[1,65],[12,34],[20,204],[25,70],[29,205],[33,387],[38,38],[44,239],[64,40],[84,586]]},
      "58501":{"name":"四季鹿 (夏天的样子)","types":["normal","grass"],"stats":[60,60,50,40,50,75],"sp":"sp:58501","root":585,"reg":"unova","rank":["normal:0","grass:0"],"moves":[[1,1],[10,130],[15,303],[20,304],[25,200],[29,233],[33,16],[38,238],[43,15],[50,341],[70,21],[85,23]]},
      "58502":{"name":"四季鹿 (秋天的样子)","types":["normal","grass"],"stats":[60,60,50,40,50,75],"sp":"sp:58502","root":585,"reg":"unova","rank":["normal:0","grass:0"],"moves":[[1,1],[10,130],[15,303],[19,304],[24,200],[29,233],[33,16],[38,238],[43,15],[50,341],[70,21],[85,23]]},
      "58503":{"name":"四季鹿 (冬天的样子)","types":["normal","grass"],"stats":[60,60,50,40,50,75],"sp":"sp:58503","root":585,"reg":"unova","rank":["normal:0","grass:0"],"moves":[[1,1],[10,130],[15,303],[19,304],[24,200],[29,233],[33,16],[37,238],[42,15],[50,341],[70,21],[85,23]]},
      "58601":{"name":"萌芽鹿 (夏天的样子)","types":["normal","grass"],"stats":[80,100,70,60,70,95],"sp":"sp:58601","root":586,"reg":"unova","rank":["normal:1","grass:1"],"moves":[[1,1],[10,130],[15,101],[20,303],[25,304],[29,200],[33,617],[38,233],[43,16],[47,238],[51,15],[56,24],[65,341],[85,21]]},
      "58602":{"name":"萌芽鹿 (秋天的样子)","types":["normal","grass"],"stats":[80,100,70,60,70,95],"sp":"sp:58602","root":586,"reg":"unova","rank":["normal:1","grass:1"],"moves":[[1,1],[10,130],[15,101],[19,303],[24,304],[29,200],[33,617],[37,233],[42,16],[47,238],[51,15],[55,24],[65,341],[85,21]]},
      "58603":{"name":"萌芽鹿 (冬天的样子)","types":["normal","grass"],"stats":[80,100,70,60,70,95],"sp":"sp:58603","root":586,"reg":"unova","rank":["normal:1","grass:1"],"moves":[[1,1],[10,130],[15,101],[19,303],[23,304],[28,200],[33,617],[37,233],[41,16],[46,238],[51,15],[55,24],[65,341],[85,21]]},
      "59201":{"name":"轻飘飘 (雌性的样子)","types":["water","ghost"],"stats":[55,40,50,65,85,40],"sp":"sp:59201","root":592,"reg":"unova","rank":["water:0","ghost:0"],"moves":[[1,217],[5,45],[9,78],[14,287],[19,50],[23,52],[27,203],[32,254],[37,370],[52,57],[72,557]]},
      "59301":{"name":"胖嘟嘟 (雌性的样子)","types":["water","ghost"],"stats":[100,60,70,85,105,60],"sp":"sp:59301","root":593,"reg":"unova","rank":["water:1","ghost:1"],"moves":[[1,217],[5,45],[9,78],[14,287],[19,50],[23,52],[27,203],[32,254],[37,370],[52,57],[72,557]]},
      "64101":{"name":"龙卷云 (灵兽形态)","types":["flying"],"stats":[79,100,80,110,90,121],"lg":true,"sp":641,"root":641,"reg":"unova","rank":["flying:3"],"moves":[[1,220],[5,73],[13,296],[18,338],[23,48],[27,105],[31,467],[36,42],[41,102],[45,205],[50,99],[55,387],[65,417],[69,623],[74,369],[79,43],[85,168]]},
      "64201":{"name":"雷电云 (灵兽形态)","types":["electric","flying"],"stats":[79,105,70,145,80,101],"lg":true,"sp":642,"root":642,"reg":"unova","rank":["electric:3","flying:3"],"moves":[[1,220],[5,123],[13,296],[18,338],[23,48],[27,624],[31,133],[36,134],[41,132],[45,135],[49,384],[54,102],[59,99],[63,439],[67,139],[72,387],[77,417],[81,625],[85,369],[90,142]]},
      "64501":{"name":"土地云 (灵兽形态)","types":["ground","flying"],"stats":[89,145,90,105,80,91],"lg":true,"sp":645,"root":645,"reg":"unova","rank":["ground:3","flying:3"],"moves":[[1,160],[6,161],[11,415],[15,631],[20,314],[30,148],[35,632],[39,316],[45,205],[50,99],[65,150],[69,152],[73,318],[78,417],[83,154],[87,90]]},
      "64601":{"name":"暗黑酋雷姆","types":["dragon","ice"],"stats":[125,170,100,120,90,95],"lg":true,"sp":646,"root":646,"reg":"unova","rank":["dragon:3","ice:3"],"moves":[[1,30],[5,420],[10,633],[15,37],[24,423],[30,562],[50,629],[65,351],[80,353],[85,525],[90,90],[94,676]]},
      "64602":{"name":"焰白酋雷姆","types":["dragon","ice"],"stats":[125,120,90,170,100,95],"lg":true,"sp":646,"root":646,"reg":"unova","rank":["dragon:3","ice:3"],"moves":[[1,30],[5,420],[9,633],[14,37],[24,423],[32,562],[40,213],[60,627],[65,345],[80,353],[85,525],[90,677]]},
      "64801":{"name":"美洛耶塔 (舞步形态)","types":["normal","fighting"],"stats":[100,128,90,77,77,128],"lg":true,"sp":648,"root":648,"reg":"unova","rank":["normal:3","fighting:3"],"moves":[[1,65],[5,610],[9,127],[14,175],[21,338],[30,635],[34,282],[43,86],[50,216],[54,187],[59,239],[64,213],[84,263]]},
      "64901":{"name":"盖诺赛克特 (水流卡带)","types":["bug","steel"],"stats":[71,120,95,120,95,99],"lg":true,"sp":649,"root":649,"reg":"unova","rank":["bug:3","steel:3"],"moves":[[1,127],[5,146],[14,32],[19,69],[24,331],[28,33],[32,37],[37,86],[42,223],[46,60],[50,242],[56,77],[73,443],[85,143],[89,678]]},
      "64902":{"name":"盖诺赛克特 (闪电卡带)","types":["bug","steel"],"stats":[71,120,95,120,95,99],"lg":true,"sp":649,"root":649,"reg":"unova","rank":["bug:3","steel:3"],"moves":[[1,127],[6,146],[14,32],[18,69],[23,331],[28,33],[32,37],[36,86],[41,223],[46,60],[50,242],[56,77],[73,443],[85,143],[89,679]]},
      "64903":{"name":"盖诺赛克特 (火焰卡带)","types":["bug","steel"],"stats":[71,120,95,120,95,99],"lg":true,"sp":649,"root":649,"reg":"unova","rank":["bug:3","steel:3"],"moves":[[1,127],[6,146],[14,32],[18,69],[22,331],[28,33],[33,37],[37,86],[41,223],[46,60],[51,242],[56,77],[73,443],[85,143],[89,680]]},
      "64904":{"name":"盖诺赛克特 (冰冻卡带)","types":["bug","steel"],"stats":[71,120,95,120,95,99],"lg":true,"sp":649,"root":649,"reg":"unova","rank":["bug:3","steel:3"],"moves":[[1,127],[5,146],[14,32],[19,69],[23,331],[28,33],[33,37],[38,86],[42,223],[46,60],[51,242],[56,77],[73,443],[85,143],[90,681]]},
      "66601":{"name":"彩粉蝶 (群岛花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66601","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[20,70],[24,64],[28,185],[33,42],[38,77],[55,43]]},
      "66602":{"name":"彩粉蝶 (大陆花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66602","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[20,70],[25,64],[29,185],[33,42],[38,77],[55,43]]},
      "66603":{"name":"彩粉蝶 (高雅花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66603","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[19,70],[24,64],[29,185],[33,42],[37,77],[55,43]]},
      "66604":{"name":"彩粉蝶 (幻彩花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66604","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[19,70],[23,64],[28,185],[32,42],[36,77],[55,43]]},
      "66605":{"name":"彩粉蝶 (庭园花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66605","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[19,70],[23,64],[28,185],[33,42],[37,77],[55,43]]},
      "66606":{"name":"彩粉蝶 (荒野花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66606","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[20,70],[24,64],[28,185],[33,42],[38,77],[55,43]]},
      "66607":{"name":"彩粉蝶 (冰雪花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66607","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[20,70],[25,64],[29,185],[33,42],[38,77],[55,43]]},
      "66608":{"name":"彩粉蝶 (热带雨林花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66608","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[19,70],[24,64],[29,185],[33,42],[37,77],[55,43]]},
      "66609":{"name":"彩粉蝶 (大海花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66609","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[19,70],[23,64],[28,185],[33,42],[37,77],[55,43]]},
      "66610":{"name":"彩粉蝶 (摩登花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66610","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[20,70],[24,64],[28,185],[33,42],[37,77],[55,43]]},
      "66611":{"name":"彩粉蝶 (骤雨花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66611","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[20,70],[24,64],[28,185],[33,42],[38,77],[55,43]]},
      "66612":{"name":"彩粉蝶 (大洋花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66612","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[20,70],[25,64],[29,185],[33,42],[38,77],[55,43]]},
      "66613":{"name":"彩粉蝶 (球球花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66613","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[19,70],[24,64],[29,185],[33,42],[37,77],[55,43]]},
      "66614":{"name":"彩粉蝶 (雪国花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66614","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[19,70],[23,64],[28,185],[33,42],[37,77],[55,43]]},
      "66615":{"name":"彩粉蝶 (大河花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66615","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[20,70],[24,64],[28,185],[33,42],[38,77],[55,43]]},
      "66616":{"name":"彩粉蝶 (沙尘花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66616","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[20,70],[25,64],[29,185],[33,42],[38,77],[55,43]]},
      "66617":{"name":"彩粉蝶 (热带草原花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66617","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[19,70],[24,64],[29,185],[33,42],[38,77],[55,43]]},
      "66618":{"name":"彩粉蝶 (太阳花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66618","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[19,70],[24,64],[29,185],[33,42],[37,77],[55,43]]},
      "66619":{"name":"彩粉蝶 (雪原花纹)","types":["bug","flying"],"stats":[80,52,50,90,50,89],"sp":"sp:66619","root":666,"reg":"kalos","rank":["bug:1","flying:1"],"moves":[[10,73],[15,467],[19,70],[23,64],[28,185],[33,42],[37,77],[55,43]]},
      "66801":{"name":"火炎狮 (雌性的样子)","types":["fire","normal"],"stats":[86,68,72,109,66,106],"sp":"sp:66801","root":668,"reg":"kalos","rank":["fire:2","normal:2"],"moves":[[11,56],[20,16],[25,269],[30,469],[38,38],[42,102],[48,213],[68,41]]},
      "66901":{"name":"花蓓蓓 (黄花)","types":["fairy"],"stats":[44,38,39,61,79,42],"sp":"sp:66901","root":669,"reg":"kalos","rank":["fairy:1"],"moves":[[1,1],[5,3],[9,492],[15,6],[20,185],[24,8],[30,190],[41,193],[61,26]]},
      "66902":{"name":"花蓓蓓 (橙花)","types":["fairy"],"stats":[44,38,39,61,79,42],"sp":"sp:66902","root":669,"reg":"kalos","rank":["fairy:1"],"moves":[[1,1],[6,3],[10,492],[15,6],[20,185],[24,8],[30,190],[41,193],[61,26]]},
      "66903":{"name":"花蓓蓓 (蓝花)","types":["fairy"],"stats":[44,38,39,61,79,42],"sp":"sp:66903","root":669,"reg":"kalos","rank":["fairy:1"],"moves":[[1,1],[6,3],[10,492],[15,6],[20,185],[25,8],[30,190],[41,193],[61,26]]},
      "66904":{"name":"花蓓蓓 (白花)","types":["fairy"],"stats":[44,38,39,61,79,42],"sp":"sp:66904","root":669,"reg":"kalos","rank":["fairy:1"],"moves":[[1,1],[6,3],[11,492],[15,6],[19,185],[24,8],[30,190],[41,193],[61,26]]},
      "67001":{"name":"花叶蒂 (黄花)","types":["fairy"],"stats":[54,45,47,75,98,52],"sp":"sp:67001","root":670,"reg":"kalos","rank":["fairy:1"],"moves":[[1,1],[5,3],[9,492],[15,6],[20,185],[25,8],[30,190],[46,193],[66,26]]},
      "67002":{"name":"花叶蒂 (橙花)","types":["fairy"],"stats":[54,45,47,75,98,52],"sp":"sp:67002","root":670,"reg":"kalos","rank":["fairy:1"],"moves":[[1,1],[6,3],[10,492],[15,6],[20,185],[25,8],[30,190],[46,193],[66,26]]},
      "67003":{"name":"花叶蒂 (蓝花)","types":["fairy"],"stats":[54,45,47,75,98,52],"sp":"sp:67003","root":670,"reg":"kalos","rank":["fairy:1"],"moves":[[1,1],[6,3],[11,492],[15,6],[19,185],[25,8],[30,190],[46,193],[66,26]]},
      "67004":{"name":"花叶蒂 (白花)","types":["fairy"],"stats":[54,45,47,75,98,52],"sp":"sp:67004","root":670,"reg":"kalos","rank":["fairy:1"],"moves":[[1,1],[5,3],[10,492],[15,6],[19,185],[25,8],[30,190],[46,193],[66,26]]},
      "67101":{"name":"花洁夫人 (黄花)","types":["fairy"],"stats":[78,65,68,112,154,75],"sp":"sp:67101","root":671,"reg":"kalos","rank":["fairy:2"],"moves":[[1,1],[6,3],[10,193],[15,6],[25,8],[45,26]]},
      "67102":{"name":"花洁夫人 (橙花)","types":["fairy"],"stats":[78,65,68,112,154,75],"sp":"sp:67102","root":671,"reg":"kalos","rank":["fairy:2"],"moves":[[1,1],[6,3],[11,193],[15,6],[25,8],[45,26]]},
      "67103":{"name":"花洁夫人 (蓝花)","types":["fairy"],"stats":[78,65,68,112,154,75],"sp":"sp:67103","root":671,"reg":"kalos","rank":["fairy:2"],"moves":[[1,1],[5,3],[10,193],[15,6],[25,8],[45,26]]},
      "67104":{"name":"花洁夫人 (白花)","types":["fairy"],"stats":[78,65,68,112,154,75],"sp":"sp:67104","root":671,"reg":"kalos","rank":["fairy:2"],"moves":[[1,1],[5,3],[10,193],[15,6],[25,8],[45,26]]},
      "67601":{"name":"多丽米亚 (心形造型)","types":["normal"],"stats":[75,80,60,65,90,102],"sp":"sp:67601","root":676,"reg":"kalos","rank":["normal:1"],"moves":[[1,1],[12,56],[22,48],[35,16],[42,240]]},
      "67602":{"name":"多丽米亚 (星形造型)","types":["normal"],"stats":[75,80,60,65,90,102],"sp":"sp:67602","root":676,"reg":"kalos","rank":["normal:1"],"moves":[[1,1],[12,56],[22,48],[35,16],[42,240]]},
      "67603":{"name":"多丽米亚 (菱形造型)","types":["normal"],"stats":[75,80,60,65,90,102],"sp":"sp:67603","root":676,"reg":"kalos","rank":["normal:1"],"moves":[[1,1],[12,56],[22,48],[35,16],[42,240]]},
      "67604":{"name":"多丽米亚 (淑女造型)","types":["normal"],"stats":[75,80,60,65,90,102],"sp":"sp:67604","root":676,"reg":"kalos","rank":["normal:1"],"moves":[[1,1],[12,56],[22,48],[35,16],[42,240]]},
      "67605":{"name":"多丽米亚 (贵妇造型)","types":["normal"],"stats":[75,80,60,65,90,102],"sp":"sp:67605","root":676,"reg":"kalos","rank":["normal:1"],"moves":[[1,1],[12,56],[22,48],[35,16],[42,240]]},
      "67606":{"name":"多丽米亚 (绅士造型)","types":["normal"],"stats":[75,80,60,65,90,102],"sp":"sp:67606","root":676,"reg":"kalos","rank":["normal:1"],"moves":[[1,1],[12,56],[22,48],[35,16],[42,240]]},
      "67607":{"name":"多丽米亚 (女王造型)","types":["normal"],"stats":[75,80,60,65,90,102],"sp":"sp:67607","root":676,"reg":"kalos","rank":["normal:1"],"moves":[[1,1],[12,56],[22,48],[35,16],[42,240]]},
      "67608":{"name":"多丽米亚 (歌舞伎造型)","types":["normal"],"stats":[75,80,60,65,90,102],"sp":"sp:67608","root":676,"reg":"kalos","rank":["normal:1"],"moves":[[1,1],[12,56],[22,48],[35,16],[42,240]]},
      "67609":{"name":"多丽米亚 (国王造型)","types":["normal"],"stats":[75,80,60,65,90,102],"sp":"sp:67609","root":676,"reg":"kalos","rank":["normal:1"],"moves":[[1,1],[12,56],[22,48],[35,16],[42,240]]},
      "67801":{"name":"超能妙喵 (雌性的样子)","types":["psychic"],"stats":[74,48,76,83,81,104],"sp":"sp:67801","root":678,"reg":"kalos","rank":["psychic:1"],"moves":[[1,27],[6,182],[10,65],[18,210],[23,70],[28,240],[32,330],[36,558],[50,239]]},
      "68101":{"name":"坚盾剑怪 (刀剑形态)","types":["steel","ghost"],"stats":[60,140,50,140,50,60],"sp":"sp:68101","root":681,"reg":"kalos","rank":["steel:2","ghost:2"],"moves":[[1,1],[5,146],[10,486],[15,105],[19,82],[24,153],[29,37],[33,248],[37,539],[42,370],[47,60],[51,622]]},
      "70031":{"name":"超级妙蛙花","types":["grass","poison"],"stats":[80,100,123,122,120,80],"sp":"mega","root":3,"reg":"kanto","rank":["grass:2","poison:2"],"moves":[[1,1],[5,3],[12,6],[17,7],[21,8],[25,10],[30,12],[35,14],[39,15],[44,24],[49,16],[53,25],[57,17],[62,18],[67,19],[71,20],[85,21],[90,26],[95,22],[99,23]]},
      "70061":{"name":"超级喷火龙X","types":["fire","dragon"],"stats":[78,130,111,130,85,100],"sp":"mega","root":6,"reg":"kanto","rank":["fire:2","dragon:2"],"moves":[[1,27],[5,28],[12,30],[17,32],[22,33],[26,34],[30,36],[35,269],[40,37],[44,38],[48,472],[60,42],[65,39],[69,471],[73,43],[78,40],[85,271],[89,90],[94,41]]},
      "70062":{"name":"超级喷火龙Y","types":["fire","flying"],"stats":[78,104,78,159,115,100],"sp":"mega","root":6,"reg":"kanto","rank":["fire:2","flying:2"],"moves":[[1,27],[6,28],[12,30],[16,32],[21,34],[26,36],[30,37],[34,38],[50,42],[65,39],[69,43],[73,40],[85,41]]},
      "70091":{"name":"超级水箭龟","types":["water"],"stats":[79,103,120,135,115,78],"sp":"mega","root":9,"reg":"kanto","rank":["water:2"],"moves":[[0,60],[5,1],[10,45],[14,47],[19,48],[24,50],[28,52],[32,54],[37,56],[56,57],[76,59]]},
      "70151":{"name":"超级大针蜂","types":["bug","poison"],"stats":[65,150,40,15,80,145],"sp":"mega","root":15,"reg":"kanto","rank":["bug:1","poison:1"],"moves":[[0,81],[4,78],[8,79],[13,62],[18,82],[26,84],[30,86],[35,87],[40,25],[55,90]]},
      "70181":{"name":"超级大比鸟","types":["normal","flying"],"stats":[83,80,80,135,80,121],"sp":"mega","root":18,"reg":"kanto","rank":["normal:1","flying:1"],"moves":[[1,1],[9,73],[15,93],[22,95],[29,97],[45,99],[62,42],[66,43]]},
      "70651":{"name":"超级胡地","types":["psychic"],"stats":[55,50,65,175,105,150],"sp":"mega","root":65,"reg":"kanto","rank":["psychic:2"],"moves":[[1,65],[5,70],[15,281],[20,287],[30,282],[35,239],[55,295]]},
      "70801":{"name":"超级呆壳兽","types":["water","psychic"],"stats":[95,75,180,130,80,30],"sp":"mega","root":80,"reg":"kanto","rank":["water:1","psychic:1"],"moves":[[1,1],[6,45],[12,65],[16,274],[20,70],[25,52],[30,56],[34,330],[38,282],[43,255],[48,239],[56,57],[76,295]]},
      "70941":{"name":"超级耿鬼","types":["ghost","poison"],"stats":[60,65,80,170,95,130],"sp":"mega","root":94,"reg":"kanto","rank":["ghost:2","poison:2"],"moves":[[1,365],[5,366],[9,199],[14,273],[19,355],[23,197],[27,372],[32,202],[37,7],[41,10],[45,118],[50,203],[55,287],[59,240],[63,369],[68,19],[73,229],[77,370]]},
      "71001":{"name":"南瓜精 (小尺寸)","types":["ghost","grass"],"stats":[44,66,70,44,55,56],"sp":"sp:71001","root":710,"reg":"kalos","rank":["ghost:1","grass:1"],"moves":[[1,220],[5,486],[10,199],[15,6],[19,203],[23,233],[32,15],[37,370]]},
      "71002":{"name":"南瓜精 (大尺寸)","types":["ghost","grass"],"stats":[54,66,70,44,55,46],"sp":"sp:71002","root":710,"reg":"kalos","rank":["ghost:1","grass:1"],"moves":[[1,220],[5,486],[9,199],[14,6],[19,203],[23,233],[32,15],[37,370]]},
      "71003":{"name":"南瓜精 (特大尺寸)","types":["ghost","grass"],"stats":[59,66,70,44,55,41],"sp":"sp:71003","root":710,"reg":"kalos","rank":["ghost:1","grass:1"],"moves":[[1,220],[6,486],[10,199],[14,6],[19,203],[24,233],[32,15],[36,370]]},
      "71101":{"name":"南瓜怪人 (小尺寸)","types":["ghost","grass"],"stats":[55,85,122,58,75,99],"sp":"sp:71101","root":711,"reg":"kalos","rank":["ghost:2","grass:2"],"moves":[[1,220],[5,486],[9,199],[14,6],[19,203],[23,233],[32,15],[37,370],[48,540],[68,20]]},
      "71102":{"name":"南瓜怪人 (大尺寸)","types":["ghost","grass"],"stats":[75,95,122,58,75,69],"sp":"sp:71102","root":711,"reg":"kalos","rank":["ghost:2","grass:2"],"moves":[[1,220],[6,486],[10,199],[14,6],[20,233],[32,15],[36,370],[48,540],[68,20]]},
      "71103":{"name":"南瓜怪人 (特大尺寸)","types":["ghost","grass"],"stats":[85,100,122,58,75,54],"sp":"sp:71103","root":711,"reg":"kalos","rank":["ghost:2","grass:2"],"moves":[[1,220],[6,486],[10,199],[14,6],[20,233],[32,15],[36,370],[48,540],[68,20]]},
      "71151":{"name":"超级袋兽","types":["normal"],"stats":[105,125,100,60,100,100],"sp":"mega","root":115,"reg":"kanto","rank":["normal:1"],"moves":[[1,169],[6,402],[12,48],[16,323],[24,56],[29,240],[34,409],[38,102],[44,270],[49,162],[54,16],[65,90],[85,398],[90,59]]},
      "71271":{"name":"超级凯罗斯","types":["bug","flying"],"stats":[65,155,120,65,90,105],"sp":"mega","root":127,"reg":"kanto","rank":["bug:2","flying:2"],"moves":[[1,377],[12,257],[16,146],[21,62],[25,298],[29,218],[34,339],[39,87],[43,300],[47,106],[52,299],[64,168],[84,164],[88,224]]},
      "71301":{"name":"超级暴鲤龙","types":["water","dark"],"stats":[95,155,109,70,130,81],"sp":"mega","root":130,"reg":"kanto","rank":["water:2","dark:2"],"moves":[[4,446],[9,447],[13,448],[17,311],[22,1],[27,48],[31,275],[35,102],[40,378],[45,449],[49,54],[54,324],[59,443],[72,90],[85,168]]},
      "71421":{"name":"超级化石翼龙","types":["rock","flying"],"stats":[80,135,85,70,95,150],"sp":"mega","root":142,"reg":"kanto","rank":["rock:2","flying:2"],"moves":[[1,420],[6,48],[11,461],[15,447],[19,269],[24,64],[29,218],[33,415],[37,314],[42,316],[47,317],[51,102],[55,462],[60,16],[65,99],[69,443],[73,440],[78,318],[85,100]]},
      "71501":{"name":"超级超梦X","types":["psychic","fighting"],"stats":[106,190,100,154,100,130],"lg":true,"sp":"mega","root":150,"reg":"kanto","rank":["psychic:4","fighting:4"],"moves":[[1,65],[6,93],[11,199],[15,420],[19,475],[36,473],[41,510],[48,239],[68,474],[85,263],[90,295]]},
      "71502":{"name":"超级超梦Y","types":["psychic"],"stats":[106,150,70,194,120,140],"lg":true,"sp":"mega","root":150,"reg":"kanto","rank":["psychic:4"],"moves":[[1,65],[5,93],[10,199],[15,420],[19,475],[23,70],[30,330],[35,282],[40,473],[48,239],[68,474],[88,295]]},
      "71811":{"name":"超级电龙","types":["electric","dragon"],"stats":[90,95,105,165,110,45],"sp":"mega","root":181,"reg":"johto","rank":["electric:2","dragon:2"],"moves":[[1,1],[6,123],[10,125],[15,138],[20,133],[24,134],[28,135],[33,16],[38,132],[42,199],[46,30],[51,384],[56,249],[60,348],[64,439],[69,139],[73,190],[77,423],[82,142],[87,143]]},
      "72001":{"name":"解放胡帕","types":["psychic","dark"],"stats":[80,160,60,170,130,80],"lg":true,"sp":720,"root":720,"reg":"kalos","rank":["psychic:3","dark:3"],"moves":[[1,65],[6,220],[19,70],[30,330],[35,282],[40,540],[50,369],[70,658],[85,239],[90,295]]},
      "72081":{"name":"超级大钢蛇","types":["steel","ground"],"stats":[75,125,230,55,95,30],"sp":"mega","root":208,"reg":"johto","rank":["steel:2","ground:2"],"moves":[[1,373],[6,1],[10,374],[15,314],[20,30],[24,159],[28,153],[33,148],[38,316],[42,150],[46,317],[51,462],[56,107],[60,115],[64,102],[69,154],[74,141],[78,318],[85,21]]},
      "72121":{"name":"超级巨钳螳螂","types":["bug","steel"],"stats":[70,150,140,65,100,75],"sp":"mega","root":212,"reg":"johto","rank":["bug:2","steel:2"],"moves":[[1,432],[6,127],[11,146],[15,403],[19,82],[24,32],[29,218],[33,235],[37,62],[42,339],[47,512],[51,86],[55,237],[60,433],[65,462],[69,248]]},
      "72141":{"name":"超级赫拉克罗斯","types":["bug","fighting"],"stats":[80,185,115,40,105,75],"sp":"mega","root":214,"reg":"johto","rank":["bug:2","fighting:2"],"moves":[[1,1],[5,516],[10,248],[15,233],[19,81],[23,146],[28,235],[33,105],[37,256],[41,62],[46,416],[51,236],[55,298],[59,237],[64,16],[69,517],[73,168],[80,167],[85,263]]},
      "72291":{"name":"超级黑鲁加","types":["dark","fire"],"stats":[75,90,90,140,90,115],"sp":"mega","root":229,"reg":"johto","rank":["dark:2","fire:2"],"moves":[[1,28],[8,366],[15,197],[19,500],[23,34],[28,519],[33,469],[37,369],[45,208],[65,39],[70,40],[85,41]]},
      "72481":{"name":"超级班基拉斯","types":["rock","dark"],"stats":[100,164,150,95,120,71],"sp":"mega","root":248,"reg":"johto","rank":["rock:2","dark:2"],"moves":[[1,1],[5,374],[10,197],[15,48],[19,416],[23,159],[28,161],[33,160],[37,148],[42,297],[47,316],[51,150],[55,102],[60,317],[65,152],[69,503],[73,443],[78,440],[83,154],[87,318],[91,168]]},
      "72541":{"name":"超级蜥蜴王","types":["grass","dragon"],"stats":[70,110,75,145,85,145],"sp":"mega","root":254,"reg":"hoenn","rank":["grass:2","dragon:2"],"moves":[[1,169],[6,537],[11,226],[15,8],[20,82],[25,84],[29,307],[33,17],[38,115],[43,306],[47,301],[51,146],[56,423],[61,87],[65,23],[83,525]]},
      "72571":{"name":"超级火焰鸡","types":["fire","fighting"],"stats":[80,160,80,130,80,100],"sp":"mega","root":257,"reg":"hoenn","rank":["fire:2","fighting:2"],"moves":[[1,27],[5,28],[10,33],[15,130],[19,104],[23,258],[28,105],[33,37],[37,204],[41,38],[46,298],[50,324],[54,396],[59,270],[64,510],[68,40],[85,41],[90,271],[95,224],[99,263]]},
      "72601":{"name":"超级巨沼怪","types":["water","ground"],"stats":[100,150,110,95,110,70],"sp":"mega","root":260,"reg":"hoenn","rank":["water:2","ground:2"],"moves":[[1,1],[5,45],[9,528],[14,159],[19,374],[23,161],[27,274],[32,481],[37,148],[41,64],[45,316],[50,152],[55,275],[59,16],[63,277],[68,163],[73,417],[77,154]]},
      "72821":{"name":"超级沙奈朵","types":["psychic","fairy"],"stats":[68,85,65,165,135,100],"sp":"mega","root":282,"reg":"hoenn","rank":["psychic:2","fairy:2"],"moves":[[1,182],[6,65],[11,273],[15,185],[19,8],[24,70],[31,190],[42,239],[49,193],[69,295]]},
      "73021":{"name":"超级勾魂眼","types":["dark","ghost"],"stats":[50,85,125,85,115,20],"sp":"mega","root":302,"reg":"hoenn","rank":["dark:1","ghost:1"],"moves":[[1,27],[5,220],[10,199],[15,486],[19,357],[23,197],[28,501],[33,203],[37,287],[41,36],[46,297],[51,502],[55,517],[59,539],[64,249],[69,238],[73,370],[77,540],[82,503],[87,550]]},
      "73031":{"name":"超级大嘴娃","types":["steel","fairy"],"stats":[50,105,125,55,95,50],"sp":"mega","root":303,"reg":"hoenn","rank":["steel:1","fairy:1"],"moves":[[1,220],[5,492],[12,48],[17,185],[22,377],[26,240],[30,102],[35,60],[40,462],[48,214]]},
      "73061":{"name":"超级波士可多拉","types":["steel"],"stats":[70,140,230,60,80,50],"sp":"mega","root":306,"reg":"hoenn","rank":["steel:2"],"moves":[[1,1],[6,159],[10,32],[14,314],[19,56],[24,316],[28,462],[32,317],[40,16],[60,141],[65,318],[72,322],[85,21]]},
      "73081":{"name":"超级恰雷姆","types":["fighting","psychic"],"stats":[60,100,85,80,85,100],"sp":"mega","root":308,"reg":"hoenn","rank":["fighting:1","psychic:1"],"moves":[[1,65],[6,169],[11,256],[15,258],[20,411],[25,70],[30,238],[39,270],[59,552],[79,399]]},
      "73101":{"name":"超级雷电兽","types":["electric"],"stats":[70,75,80,135,80,135],"sp":"mega","root":310,"reg":"hoenn","rank":["electric:1"],"moves":[[1,1],[5,125],[13,137],[18,133],[22,132],[26,135],[31,48],[36,384],[40,439],[56,142]]},
      "73191":{"name":"超级巨牙鲨","types":["water","dark"],"stats":[70,140,70,110,65,105],"sp":"mega","root":319,"reg":"hoenn","rank":["water:1","dark:1"],"moves":[[1,460],[5,264],[10,222],[15,50],[19,311],[23,84],[28,447],[33,37],[37,369],[41,275],[46,102],[51,277],[55,16],[65,57],[85,59]]},
      "73231":{"name":"超级喷火驼","types":["fire","ground"],"stats":[70,120,100,145,105,20],"sp":"mega","root":323,"reg":"hoenn","rank":["fire:1","ground:1"],"moves":[[0,316],[5,1],[9,28],[13,148],[18,147],[23,34],[27,204],[31,441],[36,158],[41,16],[45,38],[49,208],[65,40],[85,21],[89,41],[94,480]]},
      "73341":{"name":"超级七夕青鸟","types":["dragon","fairy"],"stats":[75,110,110,110,105,80],"sp":"mega","root":334,"reg":"hoenn","rank":["dragon:1","fairy:1"],"moves":[[1,104],[6,220],[11,182],[15,81],[19,338],[24,93],[29,105],[33,30],[37,175],[42,397],[47,433],[51,216],[55,16],[60,193],[65,99],[69,423],[74,43],[85,90],[89,224],[93,525],[98,100]]},
      "73541":{"name":"超级诅咒娃娃","types":["ghost"],"stats":[64,165,75,93,83,75],"sp":"mega","root":354,"reg":"hoenn","rank":["ghost:1"],"moves":[[1,220],[7,287],[16,202],[21,486],[30,370],[34,539],[39,297],[44,240],[53,540],[65,550]]},
      "73591":{"name":"超级阿勃梭鲁","types":["dark"],"stats":[65,150,60,115,60,115],"sp":"mega","root":359,"reg":"hoenn","rank":["dark:1"],"moves":[[1,127],[10,297],[25,37],[30,248],[35,517],[40,475],[45,503],[65,295]]},
      "73621":{"name":"超级冰鬼护","types":["ice"],"stats":[80,120,80,120,80,100],"sp":"mega","root":362,"reg":"hoenn","rank":["ice:1"],"moves":[[1,220],[5,434],[10,56],[15,349],[23,562],[30,351],[35,352],[40,345],[44,48],[55,102],[68,353]]},
      "73731":{"name":"超级暴飞龙","types":["dragon","flying"],"stats":[95,145,130,120,90,120],"sp":"mega","root":373,"reg":"hoenn","rank":["dragon:2","flying:2"],"moves":[[0,99],[4,264],[8,28],[13,48],[18,30],[22,449],[26,56],[31,102],[36,472],[40,238],[55,38],[75,90],[85,21]]},
      "73761":{"name":"超级巨金怪","types":["steel","psychic"],"stats":[80,145,150,105,110,110],"sp":"mega","root":376,"reg":"hoenn","rank":["steel:2","psychic:2"],"moves":[[1,65],[6,1],[10,238],[14,32],[19,153],[24,60],[28,82],[32,16],[37,462],[45,476],[52,192],[65,417],[82,443],[87,295]]},
      "73801":{"name":"超级拉帝亚斯","types":["dragon","psychic"],"stats":[80,100,120,140,150,110],"lg":true,"sp":"mega","root":380,"reg":"hoenn","rank":["dragon:4","psychic:4"],"moves":[[1,172],[5,281],[15,524],[20,65],[25,30],[30,282],[35,564],[45,423],[65,90],[85,295],[90,525]]},
      "73811":{"name":"超级拉帝欧斯","types":["dragon","psychic"],"stats":[80,130,100,160,120,110],"lg":true,"sp":"mega","root":381,"reg":"hoenn","rank":["dragon:4","psychic:4"],"moves":[[1,172],[5,281],[15,524],[20,65],[25,30],[30,330],[35,282],[40,565],[45,423],[65,295],[85,525]]},
      "73821":{"name":"原始盖欧卡","types":["water"],"stats":[100,150,90,180,160,90],"lg":true,"sp":"mega","root":382,"reg":"hoenn","rank":["water:4"],"moves":[[1,420],[5,50],[9,162],[14,54],[27,453],[36,345],[56,567],[76,21],[90,557]]},
      "73831":{"name":"原始固拉多","types":["ground","fire"],"stats":[100,180,160,150,90,90],"lg":true,"sp":"mega","root":383,"reg":"hoenn","rank":["ground:4","fire:4"],"moves":[[1,161],[6,420],[10,441],[15,158],[20,37],[40,154],[60,417],[72,40],[85,22],[89,568],[93,480]]},
      "73841":{"name":"超级烈空坐","types":["dragon","flying"],"stats":[105,180,100,180,100,115],"lg":true,"sp":"mega","root":384,"reg":"hoenn","rank":["dragon:4","flying:4"],"moves":[[1,95],[6,420],[10,42],[14,102],[19,449],[24,472],[28,272],[36,423],[45,213],[63,99],[72,43],[85,569],[90,90],[94,525],[98,443]]},
      "74281":{"name":"超级长耳兔","types":["normal","fighting"],"stats":[65,136,94,54,96,135],"sp":"mega","root":428,"reg":"sinnoh","rank":["normal:1","fighting:1"],"moves":[[1,169],[15,101],[20,130],[30,397],[35,409],[40,408],[48,324],[65,341],[85,398],[90,399]]},
      "74451":{"name":"超级烈咬陆鲨","types":["dragon","ground"],"stats":[108,170,115,120,95,92],"sp":"mega","root":445,"reg":"sinnoh","rank":["dragon:2","ground:2"],"moves":[[1,160],[6,1],[10,448],[14,30],[19,449],[24,148],[28,48],[32,150],[37,470],[41,102],[45,37],[50,472],[55,152],[62,301],[66,154],[72,16],[82,471],[86,90]]},
      "74481":{"name":"超级路卡利欧","types":["fighting","steel"],"stats":[70,145,88,140,70,112],"sp":"mega","root":448,"reg":"sinnoh","rank":["fighting:2","steel:2"],"moves":[[1,127],[8,32],[15,572],[19,256],[23,258],[30,298],[35,60],[39,392],[48,192],[53,423],[58,270],[62,272],[66,473],[71,141],[85,586],[89,263]]},
      "74601":{"name":"超级暴雪王","types":["grass","ice"],"stats":[90,132,105,132,105,30],"sp":"mega","root":460,"reg":"sinnoh","rank":["grass:1","ice:1"],"moves":[[1,434],[5,537],[15,303],[20,304],[25,8],[29,349],[33,405],[38,17],[42,233],[46,351],[51,15],[56,352],[60,353],[70,389],[85,23]]},
      "74751":{"name":"超级艾路雷朵","types":["psychic","fighting"],"stats":[68,165,95,65,115,110],"sp":"mega","root":475,"reg":"sinnoh","rank":["psychic:2","fighting:2"],"moves":[[1,182],[6,65],[11,273],[16,185],[20,244],[25,146],[30,70],[34,270],[38,256],[43,258],[48,8],[52,105],[56,390],[61,37],[66,190],[70,298],[74,238],[79,263]]},
      "75311":{"name":"超级差不多娃娃","types":["normal","fairy"],"stats":[103,60,126,80,126,50],"sp":"mega","root":531,"reg":"unova","rank":["normal:2","fairy:2"],"moves":[[1,169],[5,182],[15,411],[20,179],[25,185],[29,238],[33,549],[38,409],[43,16],[47,190],[51,213],[56,193]]},
      "77191":{"name":"超级蒂安希","types":["rock","fairy"],"stats":[50,160,110,160,110,110],"lg":true,"sp":"mega","root":719,"reg":"kalos","rank":["rock:4","fairy:4"],"moves":[[1,1],[14,415],[19,185],[23,378],[28,420],[33,190],[45,214],[49,316],[63,249],[68,657],[77,193],[85,547]]},
      "90025":{"name":"皮卡丘","types":["electric"],"stats":[35,55,40,50,50,90],"sp":"sp:90025","root":90025,"reg":"kanto","rank":["electric:3"],"moves":[[4,125],[8,127],[12,130],[17,132],[22,137],[26,93],[30,115],[35,439],[40,139],[56,141],[65,142]]},
      "90225":{"name":"插画家皮卡丘","types":["electric"],"stats":[35,55,40,50,50,90],"sp":"sp:90225","root":90225,"reg":"kanto","rank":["electric:3"],"moves":[[4,125],[9,127],[13,130],[17,132],[22,137],[27,93],[31,115],[35,439],[40,139],[56,141],[65,142]]}
    },
    moves: [
      {"type":"normal","phys":true,"p":50,"acc":0.9818181818181819},
      {"type":"normal","phys":true,"p":40,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"grass","phys":true,"p":45,"acc":0.990909090909091},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"grass","phys":false,"p":0,"acc":0.9},
      {"type":"grass","phys":true,"p":55,"acc":0.9727272727272727},
      {"type":"poison","phys":false,"p":40,"acc":1},
      {"type":"grass","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"poison","phys":false,"p":65,"acc":0.9545454545454546},
      {"type":"grass","phys":false,"p":0,"acc":1},
      {"type":"poison","phys":false,"p":0,"acc":0.75,"fx":"poison","chance":0.75},
      {"type":"grass","phys":false,"p":0,"acc":1},
      {"type":"grass","phys":false,"p":0,"acc":0.75,"fx":"sleep","chance":0.75},
      {"type":"grass","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"normal","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"grass","phys":false,"p":75,"acc":0.9363636363636364},
      {"type":"grass","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"poison","phys":false,"p":90,"acc":0.9090909090909091,"fx":"poison","chance":0.3},
      {"type":"grass","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"normal","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"grass","phys":false,"p":120,"acc":0.8545454545454545},
      {"type":"grass","phys":false,"p":130,"acc":0.8363636363636364},
      {"type":"grass","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"poison","phys":true,"p":80,"acc":0.9272727272727272,"fx":"poison","chance":0.3},
      {"type":"grass","phys":false,"p":120,"acc":0.8545454545454545},
      {"type":"normal","phys":true,"p":40,"acc":1},
      {"type":"fire","phys":false,"p":40,"acc":1,"fx":"burn","chance":0.1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"dragon","phys":false,"p":60,"acc":0.9636363636363636,"fx":"paralysis","chance":0.3},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"steel","phys":true,"p":50,"acc":0.9818181818181819},
      {"type":"fire","phys":true,"p":50,"acc":0.9818181818181819},
      {"type":"fire","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":55.8,"acc":0.9712727272727273,"multi":"2-5","hit":18},
      {"type":"normal","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"fire","phys":false,"p":90,"acc":0.9090909090909091,"fx":"burn","chance":0.1},
      {"type":"fire","phys":false,"p":100,"acc":0.890909090909091,"fx":"burn","chance":0.75},
      {"type":"fire","phys":false,"p":110,"acc":0.8727272727272728,"fx":"burn","chance":0.1},
      {"type":"fire","phys":false,"p":130,"acc":0.8363636363636364},
      {"type":"flying","phys":false,"p":75,"acc":0.9363636363636364},
      {"type":"flying","phys":false,"p":110,"acc":0.8727272727272728,"fx":"confusion","chance":0.3},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"water","phys":false,"p":40,"acc":1},
      {"type":"water","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":50,"acc":0.9818181818181819},
      {"type":"dark","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"water","phys":false,"p":60,"acc":0.9636363636363636,"fx":"confusion","chance":0.2},
      {"type":"water","phys":false,"p":0,"acc":1},
      {"type":"water","phys":false,"p":65,"acc":0.9545454545454546},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"water","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"steel","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"water","phys":false,"p":110,"acc":0.8727272727272728},
      {"type":"water","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"normal","phys":true,"p":130,"acc":0.8363636363636364},
      {"type":"steel","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"bug","phys":false,"p":0,"acc":0.95},
      {"type":"bug","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":0.55,"fx":"confusion","chance":0.55},
      {"type":"psychic","phys":false,"p":50,"acc":0.9818181818181819,"fx":"confusion","chance":0.1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"grass","phys":false,"p":0,"acc":0.75,"fx":"paralysis","chance":0.75},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"bug","phys":false,"p":50,"acc":0.9818181818181819},
      {"type":"psychic","phys":false,"p":65,"acc":0.9545454545454546,"fx":"confusion","chance":0.1},
      {"type":"flying","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"flying","phys":false,"p":40,"acc":1},
      {"type":"bug","phys":false,"p":0,"acc":1},
      {"type":"bug","phys":false,"p":0,"acc":1},
      {"type":"bug","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"bug","phys":false,"p":90,"acc":0.9090909090909091},
      {"type":"poison","phys":true,"p":15,"acc":1,"fx":"poison","chance":0.3},
      {"type":"bug","phys":true,"p":50,"acc":0.9818181818181819,"multi":2,"hit":25,"fx":"poison","chance":0.2},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":46.49999999999999,"acc":0.9881818181818182,"multi":"2-5","hit":15},
      {"type":"dark","phys":true,"p":40,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"dark","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"poison","phys":false,"p":0,"acc":1},
      {"type":"bug","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"bug","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":0,"acc":1},
      {"type":"dragon","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"ground","phys":false,"p":0,"acc":1},
      {"type":"flying","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"flying","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"dragon","phys":false,"p":40,"acc":1},
      {"type":"flying","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"flying","phys":false,"p":0,"acc":1},
      {"type":"flying","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"flying","phys":true,"p":140,"acc":0.8181818181818181},
      {"type":"normal","phys":true,"p":50,"acc":0.9818181818181819},
      {"type":"dark","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"normal","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"flying","phys":true,"p":35,"acc":1},
      {"type":"flying","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"flying","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"ground","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"normal","phys":true,"p":15,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1,"fx":"paralysis","chance":0.75},
      {"type":"normal","phys":false,"p":0,"acc":0.85},
      {"type":"poison","phys":true,"p":50,"acc":0.9818181818181819,"fx":"poison","chance":0.1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"ground","phys":false,"p":65,"acc":0.9545454545454546},
      {"type":"poison","phys":false,"p":0,"acc":1},
      {"type":"poison","phys":false,"p":0,"acc":0.9,"fx":"poison","chance":0.75},
      {"type":"ice","phys":false,"p":0,"acc":1},
      {"type":"poison","phys":false,"p":0,"acc":1},
      {"type":"poison","phys":true,"p":120,"acc":0.8545454545454545,"fx":"poison","chance":0.3},
      {"type":"poison","phys":false,"p":0,"acc":0.8545454545454545},
      {"type":"electric","phys":false,"p":40,"acc":1,"fx":"paralysis","chance":0.1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"electric","phys":false,"p":0,"acc":0.9,"fx":"paralysis","chance":0.75},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":40,"acc":1},
      {"type":"fairy","phys":false,"p":0,"acc":0.75,"fx":"confusion","chance":0.75},
      {"type":"dark","phys":false,"p":0,"acc":1},
      {"type":"fighting","phys":true,"p":60,"acc":0.9636363636363636,"multi":2,"hit":30},
      {"type":"fairy","phys":false,"p":0,"acc":1},
      {"type":"electric","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"electric","phys":false,"p":50,"acc":0.9818181818181819},
      {"type":"electric","phys":false,"p":55,"acc":0.9727272727272727},
      {"type":"electric","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"electric","phys":true,"p":65,"acc":0.9545454545454546,"fx":"paralysis","chance":0.3},
      {"type":"electric","phys":true,"p":75,"acc":0.9363636363636364,"fx":"paralysis","chance":0.1},
      {"type":"electric","phys":false,"p":90,"acc":0.9090909090909091,"fx":"paralysis","chance":0.1},
      {"type":"electric","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"steel","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"electric","phys":false,"p":110,"acc":0.8727272727272728,"fx":"paralysis","chance":0.3},
      {"type":"electric","phys":false,"p":120,"acc":0.8545454545454545,"fx":"paralysis","chance":0.75},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"rock","phys":true,"p":30,"acc":1},
      {"type":"bug","phys":true,"p":40,"acc":1},
      {"type":"ground","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"ground","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"ground","phys":true,"p":75,"acc":0.9363636363636364},
      {"type":"rock","phys":false,"p":0,"acc":1},
      {"type":"ground","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"steel","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"ground","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"normal","phys":true,"p":75,"acc":0.9363636363636364},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"dark","phys":false,"p":0,"acc":1},
      {"type":"ground","phys":false,"p":90,"acc":0.9090909090909091},
      {"type":"ground","phys":false,"p":20,"acc":1},
      {"type":"ground","phys":true,"p":35,"acc":1},
      {"type":"ground","phys":false,"p":55,"acc":0.9727272727272727},
      {"type":"normal","phys":true,"p":85,"acc":0.9181818181818181,"fx":"paralysis","chance":0.3},
      {"type":"ground","phys":true,"p":95,"acc":0.9},
      {"type":"fighting","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"normal","phys":true,"p":0,"acc":0.3},
      {"type":"normal","phys":true,"p":65,"acc":0.9545454545454546},
      {"type":"bug","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"normal","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"normal","phys":true,"p":40,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":20,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":0.55,"fx":"sleep","chance":0.55},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"water","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":46.49999999999999,"acc":0.9881818181818182,"multi":"2-5","hit":15},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"fairy","phys":false,"p":40,"acc":1},
      {"type":"fairy","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"fairy","phys":false,"p":50,"acc":0.9818181818181819},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"fighting","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"fairy","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"steel","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"fairy","phys":false,"p":95,"acc":0.9},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"fairy","phys":false,"p":0,"acc":1},
      {"type":"ghost","phys":false,"p":0,"acc":1},
      {"type":"dark","phys":true,"p":50,"acc":0.9818181818181819},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"ghost","phys":false,"p":0,"acc":1,"fx":"confusion","chance":0.75},
      {"type":"dark","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"fire","phys":false,"p":0,"acc":0.85,"fx":"burn","chance":0.75},
      {"type":"ghost","phys":false,"p":65,"acc":0.9545454545454546},
      {"type":"fire","phys":false,"p":70,"acc":0.9454545454545454},
      {"type":"psychic","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"ghost","phys":false,"p":0,"acc":1},
      {"type":"fire","phys":false,"p":75,"acc":0.9363636363636364},
      {"type":"fire","phys":false,"p":95,"acc":0.9,"fx":"burn","chance":0.1},
      {"type":"normal","phys":true,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":90,"acc":0.9090909090909091},
      {"type":"fairy","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"normal","phys":false,"p":40,"acc":1},
      {"type":"normal","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"grass","phys":false,"p":20,"acc":1},
      {"type":"flying","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"ghost","phys":true,"p":30,"acc":1},
      {"type":"fighting","phys":false,"p":0,"acc":1},
      {"type":"poison","phys":true,"p":50,"acc":0.9818181818181819,"fx":"poison","chance":0.3},
      {"type":"bug","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"flying","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"poison","phys":false,"p":40,"acc":1},
      {"type":"grass","phys":false,"p":40,"acc":1},
      {"type":"grass","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":0,"acc":1},
      {"type":"poison","phys":false,"p":95,"acc":0.9,"fx":"poison","chance":0.1},
      {"type":"grass","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"grass","phys":false,"p":0,"acc":1},
      {"type":"grass","phys":false,"p":0,"acc":1,"fx":"sleep","chance":0.75},
      {"type":"grass","phys":true,"p":77.49999999999999,"acc":0.9318181818181819,"multi":"2-5","hit":25},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"bug","phys":true,"p":50,"acc":0.9818181818181819},
      {"type":"bug","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"bug","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"psychic","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"psychic","phys":false,"p":90,"acc":0.9090909090909091},
      {"type":"dark","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"ground","phys":true,"p":0,"acc":0.3},
      {"type":"normal","phys":false,"p":80,"acc":0.9272727272727272,"fx":"tri","chance":0.2},
      {"type":"normal","phys":true,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":30,"acc":1},
      {"type":"normal","phys":true,"p":40,"acc":1},
      {"type":"dark","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":0.85},
      {"type":"dark","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"rock","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"water","phys":false,"p":0,"acc":1},
      {"type":"water","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"water","phys":false,"p":80,"acc":0.9272727272727272,"fx":"burn","chance":0.3},
      {"type":"water","phys":false,"p":90,"acc":0.9090909090909091},
      {"type":"fighting","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"fighting","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"fighting","phys":true,"p":65,"acc":0.9545454545454546},
      {"type":"dark","phys":true,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"fighting","phys":false,"p":0,"acc":1},
      {"type":"fighting","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"fighting","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"normal","phys":true,"p":20,"acc":1},
      {"type":"ghost","phys":true,"p":50,"acc":0.9818181818181819},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"fire","phys":true,"p":60,"acc":0.9636363636363636,"fx":"burn","chance":0.1},
      {"type":"fire","phys":true,"p":65,"acc":0.9545454545454546,"fx":"burn","chance":0.1},
      {"type":"fighting","phys":true,"p":40,"acc":1},
      {"type":"fire","phys":true,"p":120,"acc":0.8545454545454545,"fx":"burn","chance":0.1},
      {"type":"normal","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"psychic","phys":false,"p":0,"acc":0.6,"fx":"sleep","chance":0.6},
      {"type":"water","phys":false,"p":50,"acc":0.9818181818181819},
      {"type":"water","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"water","phys":true,"p":85,"acc":0.9181818181818181},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"fighting","phys":true,"p":100,"acc":0.890909090909091,"fx":"confusion","chance":0.75},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":50,"acc":0.9818181818181819},
      {"type":"psychic","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":0.8},
      {"type":"ghost","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":120,"acc":0.8545454545454545},
      {"type":"fighting","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"dark","phys":true,"p":65,"acc":0.9545454545454546},
      {"type":"fighting","phys":true,"p":75,"acc":0.9363636363636364},
      {"type":"fighting","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"normal","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"dragon","phys":true,"p":80,"acc":0.9272727272727272,"multi":2,"hit":40},
      {"type":"fighting","phys":false,"p":0,"acc":1},
      {"type":"grass","phys":true,"p":50,"acc":0.9818181818181819},
      {"type":"grass","phys":true,"p":55,"acc":0.9727272727272727},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"grass","phys":false,"p":90,"acc":0.9090909090909091},
      {"type":"grass","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"normal","phys":true,"p":10,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"poison","phys":false,"p":0,"acc":1},
      {"type":"water","phys":false,"p":65,"acc":0.9545454545454546},
      {"type":"ground","phys":false,"p":0,"acc":1},
      {"type":"rock","phys":false,"p":0,"acc":1},
      {"type":"rock","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"rock","phys":false,"p":0,"acc":1},
      {"type":"rock","phys":true,"p":75,"acc":0.9363636363636364},
      {"type":"rock","phys":true,"p":77.49999999999999,"acc":0.9318181818181819,"multi":"2-5","hit":25},
      {"type":"rock","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"normal","phys":true,"p":0,"acc":0.8},
      {"type":"normal","phys":true,"p":0,"acc":0.8},
      {"type":"bug","phys":true,"p":65,"acc":0.9545454545454546},
      {"type":"steel","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"normal","phys":true,"p":65,"acc":0.9545454545454546},
      {"type":"flying","phys":true,"p":85,"acc":0.9181818181818181,"fx":"paralysis","chance":0.3},
      {"type":"steel","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"ghost","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":75,"acc":0.9363636363636364},
      {"type":"steel","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"electric","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":40,"acc":1},
      {"type":"steel","phys":false,"p":65,"acc":0.9545454545454546},
      {"type":"steel","phys":false,"p":0,"acc":0.85},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"electric","phys":false,"p":0,"acc":1},
      {"type":"flying","phys":true,"p":55,"acc":0.9727272727272727},
      {"type":"normal","phys":true,"p":70,"acc":0.9454545454545454,"multi":2,"hit":35},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"fighting","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"ice","phys":false,"p":55,"acc":0.9727272727272727},
      {"type":"water","phys":false,"p":0,"acc":1},
      {"type":"ice","phys":false,"p":65,"acc":0.9545454545454546},
      {"type":"ice","phys":false,"p":90,"acc":0.9090909090909091,"fx":"freeze","chance":0.1},
      {"type":"ice","phys":false,"p":0,"acc":1},
      {"type":"ice","phys":false,"p":0,"acc":1},
      {"type":"bug","phys":false,"p":75,"acc":0.9363636363636364,"fx":"confusion","chance":0.1},
      {"type":"ice","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"ice","phys":false,"p":0,"acc":0.3},
      {"type":"ice","phys":true,"p":77.49999999999999,"acc":0.9318181818181819,"multi":"2-5","hit":25},
      {"type":"ice","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"ice","phys":false,"p":110,"acc":0.8727272727272728,"fx":"freeze","chance":0.1},
      {"type":"ice","phys":true,"p":120,"acc":0.8545454545454545,"multi":[20,40,60],"hit":20},
      {"type":"poison","phys":false,"p":0,"acc":0.9,"fx":"poison","chance":0.75},
      {"type":"poison","phys":false,"p":65,"acc":0.9545454545454546,"fx":"poison","chance":0.3},
      {"type":"dark","phys":true,"p":40,"acc":1},
      {"type":"dark","phys":false,"p":0,"acc":1},
      {"type":"poison","phys":false,"p":0,"acc":1},
      {"type":"ice","phys":true,"p":40,"acc":1},
      {"type":"water","phys":true,"p":75,"acc":0.9363636363636364},
      {"type":"normal","phys":true,"p":61.99999999999999,"acc":0.96,"multi":"2-5","hit":20},
      {"type":"ground","phys":false,"p":0,"acc":1},
      {"type":"ice","phys":true,"p":85,"acc":0.9181818181818181},
      {"type":"ghost","phys":true,"p":30,"acc":1,"fx":"paralysis","chance":0.3},
      {"type":"poison","phys":false,"p":30,"acc":1,"fx":"poison","chance":0.3},
      {"type":"ghost","phys":false,"p":0,"acc":1},
      {"type":"ghost","phys":false,"p":0,"acc":1},
      {"type":"dark","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"ghost","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"psychic","phys":false,"p":0,"acc":0.890909090909091},
      {"type":"ghost","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"normal","phys":true,"p":15,"acc":1},
      {"type":"rock","phys":true,"p":50,"acc":0.9818181818181819},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":0.8545454545454545},
      {"type":"normal","phys":true,"p":55,"acc":0.9727272727272727},
      {"type":"normal","phys":true,"p":40,"acc":1},
      {"type":"water","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"normal","phys":true,"p":0,"acc":0.3},
      {"type":"water","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"electric","phys":false,"p":0,"acc":1},
      {"type":"electric","phys":false,"p":0,"acc":1},
      {"type":"electric","phys":false,"p":70,"acc":0.9454545454545454},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":46.49999999999999,"acc":0.9881818181818182,"multi":"2-5","hit":15},
      {"type":"normal","phys":false,"p":90,"acc":0.9090909090909091},
      {"type":"normal","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"grass","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"normal","phys":true,"p":40,"acc":1},
      {"type":"ground","phys":true,"p":65,"acc":0.9545454545454546},
      {"type":"ground","phys":true,"p":77.49999999999999,"acc":0.9318181818181819,"multi":"2-5","hit":25},
      {"type":"ground","phys":true,"p":100,"acc":0.890909090909091,"multi":2,"hit":50},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"rock","phys":false,"p":0,"acc":1},
      {"type":"fire","phys":true,"p":85,"acc":0.9181818181818181,"fx":"burn","chance":0.1},
      {"type":"normal","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"normal","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"fighting","phys":true,"p":130,"acc":0.8363636363636364},
      {"type":"fighting","phys":true,"p":40,"acc":1},
      {"type":"fighting","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":55.8,"acc":0.9712727272727273,"multi":"2-5","hit":18},
      {"type":"steel","phys":true,"p":40,"acc":1},
      {"type":"fire","phys":true,"p":75,"acc":0.9363636363636364,"fx":"burn","chance":0.1},
      {"type":"ice","phys":true,"p":75,"acc":0.9363636363636364,"fx":"freeze","chance":0.1},
      {"type":"fighting","phys":true,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":70,"acc":0.9454545454545454,"fx":"confusion","chance":0.2},
      {"type":"fighting","phys":true,"p":75,"acc":0.9363636363636364},
      {"type":"normal","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"fighting","phys":true,"p":0,"acc":0.8},
      {"type":"normal","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"poison","phys":false,"p":50,"acc":0.9818181818181819},
      {"type":"rock","phys":true,"p":50,"acc":0.9818181818181819},
      {"type":"normal","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"fighting","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":0,"acc":0.8181818181818181},
      {"type":"rock","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"grass","phys":false,"p":0,"acc":1},
      {"type":"dragon","phys":false,"p":85,"acc":0.9181818181818181},
      {"type":"dragon","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"fighting","phys":false,"p":40,"acc":1},
      {"type":"flying","phys":true,"p":80,"acc":0.9272727272727272,"multi":2,"hit":40},
      {"type":"ice","phys":false,"p":40,"acc":1,"fx":"freeze","chance":0.1},
      {"type":"dark","phys":false,"p":0,"acc":1},
      {"type":"ice","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":0.75,"fx":"sleep","chance":0.75},
      {"type":"electric","phys":false,"p":80,"acc":0.9272727272727272,"fx":"paralysis","chance":0.3},
      {"type":"normal","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"fire","phys":false,"p":80,"acc":0.9272727272727272,"fx":"burn","chance":0.3},
      {"type":"fire","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":90,"acc":0.9090909090909091},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"water","phys":false,"p":35,"acc":1},
      {"type":"ice","phys":true,"p":65,"acc":0.9545454545454546,"fx":"freeze","chance":0.1},
      {"type":"dragon","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"dragon","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"ice","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"water","phys":false,"p":90,"acc":0.9090909090909091},
      {"type":"bug","phys":true,"p":77.49999999999999,"acc":0.9318181818181819,"multi":"2-5","hit":25},
      {"type":"fire","phys":true,"p":75,"acc":0.9363636363636364},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"water","phys":true,"p":40,"acc":1},
      {"type":"electric","phys":true,"p":65,"acc":0.9545454545454546,"fx":"paralysis","chance":0.1},
      {"type":"steel","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":0.9818181818181819},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"dark","phys":false,"p":0,"acc":1},
      {"type":"flying","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"electric","phys":false,"p":0,"acc":1},
      {"type":"fire","phys":false,"p":70,"acc":0.9454545454545454},
      {"type":"dragon","phys":true,"p":77.49999999999999,"acc":0.9318181818181819,"multi":"2-5","hit":25},
      {"type":"dragon","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"dragon","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"fighting","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"psychic","phys":false,"p":130,"acc":0.8363636363636364},
      {"type":"psychic","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"psychic","phys":true,"p":85,"acc":0.9181818181818181},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"grass","phys":true,"p":125,"acc":0.8454545454545455},
      {"type":"fire","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"fire","phys":false,"p":150,"acc":0.8},
      {"type":"water","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"flying","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"bug","phys":false,"p":20,"acc":1},
      {"type":"bug","phys":false,"p":0,"acc":1},
      {"type":"ghost","phys":true,"p":40,"acc":1},
      {"type":"bug","phys":false,"p":0,"acc":1},
      {"type":"poison","phys":false,"p":0,"acc":1},
      {"type":"poison","phys":true,"p":70,"acc":0.9454545454545454,"fx":"poison","chance":0.1},
      {"type":"electric","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"fairy","phys":false,"p":40,"acc":1},
      {"type":"grass","phys":false,"p":0,"acc":1},
      {"type":"grass","phys":false,"p":0,"acc":1},
      {"type":"fairy","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"rock","phys":true,"p":150,"acc":0.8},
      {"type":"grass","phys":false,"p":0,"acc":0.55},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"dark","phys":false,"p":55,"acc":0.9727272727272727},
      {"type":"dark","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"dark","phys":true,"p":75,"acc":0.9363636363636364},
      {"type":"dark","phys":true,"p":95,"acc":0.9},
      {"type":"dark","phys":false,"p":0,"acc":1},
      {"type":"dark","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":80,"acc":0.9272727272727272,"multi":2,"hit":40},
      {"type":"steel","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"fighting","phys":true,"p":85,"acc":0.9181818181818181},
      {"type":"bug","phys":true,"p":50,"acc":0.9818181818181819},
      {"type":"steel","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"fighting","phys":true,"p":46.49999999999999,"acc":0.9881818181818182,"multi":"2-5","hit":15},
      {"type":"dark","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"dark","phys":false,"p":0,"acc":1},
      {"type":"dark","phys":true,"p":30,"acc":1},
      {"type":"water","phys":false,"p":40,"acc":1},
      {"type":"water","phys":false,"p":65,"acc":0.9545454545454546},
      {"type":"normal","phys":true,"p":40,"acc":1},
      {"type":"dark","phys":false,"p":0,"acc":1},
      {"type":"dragon","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"dragon","phys":false,"p":130,"acc":0.8363636363636364},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"fighting","phys":true,"p":40,"acc":1},
      {"type":"fighting","phys":true,"p":60,"acc":0.9636363636363636,"multi":[10,20,30],"hit":10},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"fire","phys":true,"p":160,"acc":0.8,"fx":"burn","chance":0.5},
      {"type":"normal","phys":false,"p":50,"acc":0.9818181818181819},
      {"type":"flying","phys":false,"p":150,"acc":0.8},
      {"type":"fire","phys":false,"p":35,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"grass","phys":true,"p":40,"acc":1},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"ghost","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"ghost","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"normal","phys":false,"p":140,"acc":0.8181818181818181},
      {"type":"fighting","phys":true,"p":60,"acc":0.9636363636363636,"fx":"paralysis","chance":0.3},
      {"type":"fighting","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"normal","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"fighting","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"ground","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"rock","phys":false,"p":120,"acc":0.8545454545454545},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":70,"acc":0.9454545454545454},
      {"type":"ghost","phys":true,"p":110,"acc":0.8727272727272728},
      {"type":"steel","phys":true,"p":0,"acc":1},
      {"type":"fighting","phys":true,"p":120,"acc":0.8545454545454545,"fx":"confusion","chance":0.3},
      {"type":"electric","phys":true,"p":20,"acc":1,"fx":"paralysis","chance":0.75},
      {"type":"dark","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"bug","phys":false,"p":0,"acc":1},
      {"type":"water","phys":false,"p":150,"acc":0.8},
      {"type":"psychic","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"dark","phys":true,"p":20,"acc":1},
      {"type":"grass","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"ice","phys":false,"p":70,"acc":0.9454545454545454,"fx":"freeze","chance":0.1},
      {"type":"psychic","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"psychic","phys":false,"p":130,"acc":0.8363636363636364},
      {"type":"psychic","phys":false,"p":130,"acc":0.8363636363636364},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"water","phys":false,"p":160,"acc":0.8},
      {"type":"ground","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"flying","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"steel","phys":false,"p":140,"acc":0.8181818181818181},
      {"type":"psychic","phys":false,"p":140,"acc":0.8181818181818181},
      {"type":"fighting","phys":true,"p":40,"acc":1},
      {"type":"fire","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"normal","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"normal","phys":true,"p":999,"acc":0.8},
      {"type":"electric","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"fairy","phys":false,"p":0,"acc":1},
      {"type":"bug","phys":false,"p":0,"acc":1},
      {"type":"bug","phys":false,"p":0,"acc":1},
      {"type":"bug","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"normal","phys":true,"p":0,"acc":1},
      {"type":"normal","phys":true,"p":0,"acc":1},
      {"type":"flying","phys":false,"p":65,"acc":0.9545454545454546,"fx":"confusion","chance":0.3},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"dark","phys":false,"p":0,"acc":1},
      {"type":"fighting","phys":false,"p":120,"acc":0.8545454545454545},
      {"type":"rock","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"ice","phys":false,"p":0,"acc":1},
      {"type":"ghost","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"psychic","phys":false,"p":70,"acc":0.9454545454545454},
      {"type":"dragon","phys":false,"p":140,"acc":0.8181818181818181},
      {"type":"dragon","phys":false,"p":140,"acc":0.8181818181818181},
      {"type":"fire","phys":false,"p":140,"acc":0.8181818181818181},
      {"type":"normal","phys":true,"p":90,"acc":0.9090909090909091,"fx":"confusion","chance":0.2},
      {"type":"normal","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"ghost","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"psychic","phys":false,"p":0,"acc":1},
      {"type":"dark","phys":false,"p":0,"acc":0.5},
      {"type":"grass","phys":false,"p":120,"acc":0.8545454545454545},
      {"type":"normal","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"fire","phys":false,"p":100,"acc":0.890909090909091,"fx":"burn","chance":0.3},
      {"type":"fire","phys":true,"p":180,"acc":0.8},
      {"type":"grass","phys":false,"p":65,"acc":0.9545454545454546},
      {"type":"fire","phys":true,"p":0,"acc":1},
      {"type":"fairy","phys":false,"p":0,"acc":1},
      {"type":"normal","phys":false,"p":60,"acc":0.9636363636363636},
      {"type":"fighting","phys":false,"p":0,"acc":1},
      {"type":"fighting","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"grass","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"fairy","phys":false,"p":0,"acc":1},
      {"type":"dark","phys":false,"p":85,"acc":0.9181818181818181},
      {"type":"normal","phys":true,"p":77.49999999999999,"acc":0.9318181818181819,"multi":"2-5","hit":25},
      {"type":"grass","phys":true,"p":75,"acc":0.9363636363636364},
      {"type":"steel","phys":false,"p":0,"acc":1},
      {"type":"steel","phys":true,"p":100,"acc":0.890909090909091,"multi":2,"hit":50},
      {"type":"normal","phys":true,"p":120,"acc":0.8545454545454545},
      {"type":"fire","phys":true,"p":80,"acc":0.9272727272727272},
      {"type":"fighting","phys":true,"p":130,"acc":0.8363636363636364},
      {"type":"flying","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"flying","phys":true,"p":60,"acc":0.9636363636363636},
      {"type":"electric","phys":false,"p":100,"acc":0.890909090909091,"fx":"paralysis","chance":0.2},
      {"type":"normal","phys":false,"p":0,"acc":1},
      {"type":"fire","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"fire","phys":false,"p":140,"acc":0.8181818181818181,"fx":"burn","chance":0.2},
      {"type":"electric","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"electric","phys":true,"p":130,"acc":0.8363636363636364,"fx":"paralysis","chance":0.2},
      {"type":"ground","phys":false,"p":70,"acc":0.9454545454545454,"fx":"burn","chance":0.3},
      {"type":"ground","phys":false,"p":100,"acc":0.890909090909091,"fx":"burn","chance":0.2},
      {"type":"ice","phys":false,"p":65,"acc":0.9545454545454546},
      {"type":"fighting","phys":false,"p":130,"acc":0.8363636363636364},
      {"type":"normal","phys":false,"p":75,"acc":0.9363636363636364,"fx":"sleep","chance":0.1},
      {"type":"normal","phys":false,"p":120,"acc":0.8545454545454545},
      {"type":"water","phys":false,"p":46.49999999999999,"acc":0.9881818181818182,"multi":"2-5","hit":15},
      {"type":"bug","phys":false,"p":0,"acc":1},
      {"type":"dark","phys":true,"p":85,"acc":0.9181818181818181},
      {"type":"steel","phys":false,"p":0,"acc":1},
      {"type":"dark","phys":false,"p":0,"acc":1},
      {"type":"water","phys":true,"p":35,"acc":1},
      {"type":"electric","phys":false,"p":0,"acc":1},
      {"type":"fighting","phys":true,"p":50,"acc":0.9818181818181819},
      {"type":"fighting","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"electric","phys":false,"p":65,"acc":0.9545454545454546},
      {"type":"fairy","phys":false,"p":0,"acc":1},
      {"type":"grass","phys":true,"p":40,"acc":1},
      {"type":"grass","phys":false,"p":0,"acc":1},
      {"type":"ghost","phys":false,"p":0,"acc":1},
      {"type":"fairy","phys":false,"p":0,"acc":1},
      {"type":"flying","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"ground","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"ground","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"ground","phys":true,"p":90,"acc":0.9090909090909091},
      {"type":"dragon","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"rock","phys":true,"p":100,"acc":0.890909090909091},
      {"type":"psychic","phys":false,"p":80,"acc":0.9272727272727272},
      {"type":"water","phys":false,"p":110,"acc":0.8727272727272728,"fx":"burn","chance":0.3},
      {"type":"fire","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"water","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"grass","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"electric","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"ice","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"fighting","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"poison","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"ground","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"flying","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"psychic","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"bug","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"rock","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"ghost","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"dragon","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"dark","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"steel","phys":false,"p":100,"acc":0.890909090909091},
      {"type":"ice","phys":true,"p":140,"acc":0.8181818181818181,"fx":"paralysis","chance":0.3},
      {"type":"ice","phys":false,"p":140,"acc":0.8181818181818181,"fx":"burn","chance":0.3},
      {"type":"water","phys":false,"p":120,"acc":0.8545454545454545},
      {"type":"electric","phys":false,"p":120,"acc":0.8545454545454545},
      {"type":"fire","phys":false,"p":120,"acc":0.8545454545454545},
      {"type":"ice","phys":false,"p":120,"acc":0.8545454545454545}
    ],
    stones: {
      "venusaurite":{"base":3,"id":70031,"reg":"kalos"},
      "charizardite-x":{"base":6,"id":70061,"reg":"kalos"},
      "charizardite-y":{"base":6,"id":70062,"reg":"kalos"},
      "blastoisinite":{"base":9,"id":70091,"reg":"kalos"},
      "beedrillite":{"base":15,"id":70151,"reg":"kalos"},
      "pidgeotite":{"base":18,"id":70181,"reg":"kalos"},
      "alakazite":{"base":65,"id":70651,"reg":"kalos"},
      "slowbronite":{"base":80,"id":70801,"reg":"kalos"},
      "gengarite":{"base":94,"id":70941,"reg":"kalos"},
      "kangaskhanite":{"base":115,"id":71151,"reg":"kalos"},
      "pinsirite":{"base":127,"id":71271,"reg":"kalos"},
      "gyaradosite":{"base":130,"id":71301,"reg":"kalos"},
      "aerodactylite":{"base":142,"id":71421,"reg":"kalos"},
      "ampharosite":{"base":181,"id":71811,"reg":"kalos"},
      "steelixite":{"base":208,"id":72081,"reg":"kalos"},
      "scizorite":{"base":212,"id":72121,"reg":"kalos"},
      "heracronite":{"base":214,"id":72141,"reg":"kalos"},
      "houndoominite":{"base":229,"id":72291,"reg":"kalos"},
      "tyranitarite":{"base":248,"id":72481,"reg":"kalos"},
      "sceptilite":{"base":254,"id":72541,"reg":"kalos"},
      "blazikenite":{"base":257,"id":72571,"reg":"kalos"},
      "swampertite":{"base":260,"id":72601,"reg":"kalos"},
      "gardevoirite":{"base":282,"id":72821,"reg":"kalos"},
      "sablenite":{"base":302,"id":73021,"reg":"kalos"},
      "mawilite":{"base":303,"id":73031,"reg":"kalos"},
      "aggronite":{"base":306,"id":73061,"reg":"kalos"},
      "medichamite":{"base":308,"id":73081,"reg":"kalos"},
      "manectite":{"base":310,"id":73101,"reg":"kalos"},
      "sharpedonite":{"base":319,"id":73191,"reg":"kalos"},
      "cameruptite":{"base":323,"id":73231,"reg":"kalos"},
      "altarianite":{"base":334,"id":73341,"reg":"kalos"},
      "banettite":{"base":354,"id":73541,"reg":"kalos"},
      "absolite":{"base":359,"id":73591,"reg":"kalos"},
      "glalitite":{"base":362,"id":73621,"reg":"kalos"},
      "salamencite":{"base":373,"id":73731,"reg":"kalos"},
      "metagrossite":{"base":376,"id":73761,"reg":"kalos"},
      "lopunnite":{"base":428,"id":74281,"reg":"kalos"},
      "garchompite":{"base":445,"id":74451,"reg":"kalos"},
      "lucarionite":{"base":448,"id":74481,"reg":"kalos"},
      "abomasite":{"base":460,"id":74601,"reg":"kalos"},
      "galladite":{"base":475,"id":74751,"reg":"kalos"},
      "audinite":{"base":531,"id":75311,"reg":"kalos"}
    },
    items: {},
    xp: {
      "kanto":[[0,30,42,63,96,144,204,285,381,498,630,814,1033,1291,1590,1937,2338,2799,3318,3909,4576,5326,6166,7102,8143,9300,10583,12001,13565,15285,17172,19246,21512,23991,26706,29658,32871,36364,40164,44282,48759,53592,58831,64495,70601,77199,84322,91980,100232,109116,118671,128941,139958,151781,164476,178082,192656,208272,224979,242860,261986,282414,304261,327573,352477,379027,407363,437568,469775,504102,540623,579542,620946,665032,711899,761734,814740,871032,930862,994397,1061882,1133502,1209527,1290164,1375709,1466436,1562632,1664600,1772658,1887140,2008398,2136854,2272792,2416787,2569103,2730308,2900881,3081329,3272114,3473857],[0,45,63,94,144,216,306,427,571,747,945,1221,1550,1937,2385,2906,3507,4199,4978,5864,6864,7990,9249,10654,12214,13950,15874,18002,20348,22928,25759,28869,32268,35987,40059,44487,49307,54547,60246,66424,73139,80388,88247,96742,105902,115799,126483,137971,150348,163674,178007,193412,209937,227672,246715,267124,288984,312409,337469,364290,392979,423622,456392,491360,528716,568541,611044,656352,704662,756153,810935,869313,931419,997548,1067848,1142602,1222110,1306548,1396293,1491596,1592823,1700254,1814291,1935246,2063563,2199654,2343948,2496900,2658987,2830710,3012597,3205281,3409189,3625181,3853655,4095462,4351322,4621993,4908171,5210786],[0,67,94,141,216,324,459,641,857,1120,1417,1832,2326,2905,3578,4360,5261,6298,7467,8796,10297,11985,13874,15981,18322,20925,23812,27003,30522,34392,38638,43303,48402,53980,60088,66731,73961,81820,90369,99636,109709,120582,132370,145114,158853,173699,189724,206956,225523,245511,267010,290118,314906,341509,370072,400686,433476,468613,506204,546435,589469,635433,684588,737040,793074,852812,916567,984528,1056993,1134230,1216402,1303970,1397128,1496322,1601773,1713903,1833165,1959822,2094440,2237395,2389235,2550381,2721436,2902869,3095345,3299481,3515923,3745351,3988481,4246065,4518895,4807921,5113783,5437772,5780483,6143193,6526983,6932990,7362257,7816180],[0,101,141,212,324,486,688,961,1285,1680,2126,2748,3489,4358,5367,6540,7891,9448,11201,13194,15446,17978,20812,23972,27483,31388,35718,40505,45783,51588,57958,64955,72603,80971,90133,100096,110942,122730,135554,149454,164564,180873,198556,217671,238280,260548,284586,310434,338285,368266,400516,435177,472359,512263,555108,601029,650215,702920,759306,819653,884203,953150,1026883,1105560,1189612,1279218,1374850,1476792,1585490,1701345,1824604,1955956,2095692,2244483,2402659,2570855,2749747,2939733,3141660,3356092,3583853,3825571,4082155,4354303,4643018,4949221,5273884,5618027,5982722,6369098,6778343,7211882,7670675,8156659,8670725,9214790,9790474,10399486,11043385,11724270],[0,151,212,318,486,729,1032,1442,1928,2521,3189,4122,5233,6537,8051,9810,11837,14172,16802,19791,23169,26967,31218,35958,41224,47082,53578,60758,68675,77382,86937,97433,108905,121457,135199,150145,166413,184096,203331,224182,246846,271310,297834,326507,357420,390823,426880,465652,507427,552399,600774,652766,708539,768395,832663,901544,975323,1054380,1138959,1229480,1326305,1429725,1540324,1658341,1784418,1918827,2062276,2215188,2378236,2552017,2736906,2933934,3143539,3366725,3603989,3856282,4124621,4409599,4712490,5034138,5375780,5738357,6123233,6531455,6964527,7423832,7910827,8427040,8974083,9553648,10167514,10817823,11506013,12234989,13006088,13822185,14685712,15599229,16565078,17586405],[0,227,318,478,729,1093,1549,2164,2893,3781,4784,6184,7850,9806,12076,14716,17755,21258,25203,29687,34754,40451,46828,53938,61837,70624,80367,91137,103012,116073,130406,146150,163358,182185,202799,225217,249620,276144,304996,336273,370269,406966,446751,489761,536130,586234,640320,698478,761141,828599,901161,979150,1062808,1152593,1248994,1352316,1462984,1581571,1708439,1844220,1989458,2144587,2310487,2487511,2676627,2878240,3093414,3322782,3567354,3828026,4105359,4400901,4715308,5050088,5405984,5784424,6186932,6614399,7068736,7551208,8063671,8607536,9184849,9797182,10446791,11135749,11866240,12640561,13461125,14330472,15251272,16226735,17259020,18352483,19509132,20733277,22028568,23398843,24847618,26379607]],
      "johto":[[0,37,52,78,120,180,255,356,476,622,787,1017,1292,1614,1987,2422,2922,3499,4148,4886,5720,6658,7708,8878,10178,11625,13229,15002,16956,19106,21466,24057,26890,29989,33382,37072,41089,45455,50205,55353,60949,66990,73539,80619,88251,96499,105402,114975,125290,136395,148339,161176,174947,189727,205595,222603,240820,260340,281224,303575,327482,353018,380327,409466,440597,473784,509204,546960,587218,630127,675779,724428,776182,831290,889874,952168,1018425,1088790,1163577,1242997,1327353,1416878,1511909,1612705,1719636,1833045,1953290,2080750,2215823,2358925,2510497,2671067,2840991,3020984,3211379,3412885,3626101,3851661,4090142,4342322],[0,56,78,118,180,270,382,534,714,933,1181,1526,1938,2421,2981,3633,4384,5249,6223,7330,8581,9987,11562,13318,15268,17438,19843,22503,25435,28660,32199,36086,40335,44984,50073,55609,61634,68183,75307,83030,91424,100485,110309,120928,132377,144749,158103,172463,187936,204592,222508,241765,262421,284590,308393,333905,361230,390511,421836,455362,491224,529527,570490,614200,660895,710676,763806,820440,880828,945191,1013669,1086642,1164273,1246935,1334811,1428252,1527637,1633185,1745366,1864495,1991029,2125317,2267864,2419057,2579454,2749567,2929935,3121126,3323734,3538388,3765746,4006601,4261486,4531477,4817069,5119327,5439152,5777492,6135214,6513483],[0,84,118,177,270,405,573,801,1071,1400,1771,2290,2907,3631,4472,5450,6576,7873,9334,10995,12871,14981,17343,19977,22902,26157,29765,33754,38152,42990,48298,54129,60503,67476,75110,83413,92452,102275,112961,124545,137136,150728,165463,181392,198566,217124,237155,258695,281904,306888,333763,362648,393632,426886,462590,500857,541846,585767,632755,683044,736836,794291,855736,921300,991343,1066015,1145709,1230660,1321242,1417787,1520503,1629963,1746410,1870403,2002216,2142379,2291456,2449777,2618050,2796743,2986544,3187976,3401796,3628586,3869181,4124351,4394903,4681689,4985601,5307582,5648619,6009902,6392229,6797216,7225604,7678991,8158729,8666238,9202821,9770225],[0,126,177,265,405,607,860,1202,1607,2100,2657,3435,4361,5447,6709,8175,9864,11810,14001,16492,19307,22472,26015,29965,34353,39235,44648,50632,57229,64485,72447,81194,90754,101214,112666,125120,138678,153413,169442,186818,205705,226092,248195,272089,297850,325686,355733,388043,422856,460333,500645,543972,590449,640329,693886,751286,812769,878650,949132,1024566,1105254,1191437,1283604,1381951,1487015,1599022,1718563,1845990,1981863,2126681,2280755,2444945,2619616,2805604,3003324,3213568,3437184,3674666,3927075,4195115,4479817,4781964,5102694,5442879,5803772,6186527,6592355,7022533,7478402,7961373,8472929,9014853,9588344,10195824,10838407,11518487,12238093,12999357,13804232,14655337],[0,189,265,398,607,911,1290,1803,2411,3151,3986,5153,6541,8171,10064,12263,14796,17715,21002,24739,28961,33709,39023,44948,51530,58853,66972,75948,85844,96728,108671,121792,136132,151821,168999,187681,208017,230120,254164,280228,308558,339138,372293,408134,446775,488529,533600,582065,634284,690499,750967,815958,885674,960494,1040829,1126930,1219153,1317975,1423699,1536850,1657881,1787156,1925406,2072926,2230523,2398534,2577845,2768985,2972795,3190022,3421133,3667417,3929424,4208407,4504987,4820353,5155776,5511999,5890613,6292673,6719726,7172947,7654041,8164319,8705659,9279791,9888533,10533800,11217604,11942060,12709393,13522279,14382517,15293736,16257610,17277731,18357140,19499036,20706348,21983006],[0,284,398,598,911,1366,1936,2705,3616,4727,5980,7730,9812,12257,15096,18395,22194,26573,31504,37108,43442,50563,58535,67422,77296,88280,100458,113922,128766,145092,163007,182688,204198,227732,253499,281522,312025,345180,381246,420342,462837,508708,558439,612201,670163,732793,800400,873098,951426,1035749,1126451,1223937,1328511,1440741,1561243,1690395,1828730,1976963,2135548,2305275,2486822,2680734,2888109,3109389,3345784,3597801,3866767,4153477,4459193,4785033,5131699,5501126,5894136,6312611,6757480,7230530,7733665,8267999,8835920,9439010,10079589,10759420,11481062,12246478,13058488,13919686,14832800,15800701,16826406,17913090,19064090,20283419,21573775,22940604,24386416,25916596,27535710,29248554,31059522,32974509]],
      "hoenn":[[0,37,52,78,120,180,255,356,476,622,787,1017,1292,1614,1987,2422,2922,3499,4148,4886,5720,6658,7708,8878,10178,11625,13229,15002,16956,19106,21466,24057,26890,29989,33382,37072,41089,45455,50205,55353,60949,66990,73539,80619,88251,96499,105402,114975,125290,136395,148339,161176,174947,189727,205595,222603,240820,260340,281224,303575,327482,353018,380327,409466,440597,473784,509204,546960,587218,630127,675779,724428,776182,831290,889874,952168,1018425,1088790,1163577,1242997,1327353,1416878,1511909,1612705,1719636,1833045,1953290,2080750,2215823,2358925,2510497,2671067,2840991,3020984,3211379,3412885,3626101,3851661,4090142,4342322],[0,56,78,118,180,270,382,534,714,933,1181,1526,1938,2421,2981,3633,4384,5249,6223,7330,8581,9987,11562,13318,15268,17438,19843,22503,25435,28660,32199,36086,40335,44984,50073,55609,61634,68183,75307,83030,91424,100485,110309,120928,132377,144749,158103,172463,187936,204592,222508,241765,262421,284590,308393,333905,361230,390511,421836,455362,491224,529527,570490,614200,660895,710676,763806,820440,880828,945191,1013669,1086642,1164273,1246935,1334811,1428252,1527637,1633185,1745366,1864495,1991029,2125317,2267864,2419057,2579454,2749567,2929935,3121126,3323734,3538388,3765746,4006601,4261486,4531477,4817069,5119327,5439152,5777492,6135214,6513483],[0,84,118,177,270,405,573,801,1071,1400,1771,2290,2907,3631,4472,5450,6576,7873,9334,10995,12871,14981,17343,19977,22902,26157,29765,33754,38152,42990,48298,54129,60503,67476,75110,83413,92452,102275,112961,124545,137136,150728,165463,181392,198566,217124,237155,258695,281904,306888,333763,362648,393632,426886,462590,500857,541846,585767,632755,683044,736836,794291,855736,921300,991343,1066015,1145709,1230660,1321242,1417787,1520503,1629963,1746410,1870403,2002216,2142379,2291456,2449777,2618050,2796743,2986544,3187976,3401796,3628586,3869181,4124351,4394903,4681689,4985601,5307582,5648619,6009902,6392229,6797216,7225604,7678991,8158729,8666238,9202821,9770225],[0,126,177,265,405,607,860,1202,1607,2100,2657,3435,4361,5447,6709,8175,9864,11810,14001,16492,19307,22472,26015,29965,34353,39235,44648,50632,57229,64485,72447,81194,90754,101214,112666,125120,138678,153413,169442,186818,205705,226092,248195,272089,297850,325686,355733,388043,422856,460333,500645,543972,590449,640329,693886,751286,812769,878650,949132,1024566,1105254,1191437,1283604,1381951,1487015,1599022,1718563,1845990,1981863,2126681,2280755,2444945,2619616,2805604,3003324,3213568,3437184,3674666,3927075,4195115,4479817,4781964,5102694,5442879,5803772,6186527,6592355,7022533,7478402,7961373,8472929,9014853,9588344,10195824,10838407,11518487,12238093,12999357,13804232,14655337],[0,189,265,398,607,911,1290,1803,2411,3151,3986,5153,6541,8171,10064,12263,14796,17715,21002,24739,28961,33709,39023,44948,51530,58853,66972,75948,85844,96728,108671,121792,136132,151821,168999,187681,208017,230120,254164,280228,308558,339138,372293,408134,446775,488529,533600,582065,634284,690499,750967,815958,885674,960494,1040829,1126930,1219153,1317975,1423699,1536850,1657881,1787156,1925406,2072926,2230523,2398534,2577845,2768985,2972795,3190022,3421133,3667417,3929424,4208407,4504987,4820353,5155776,5511999,5890613,6292673,6719726,7172947,7654041,8164319,8705659,9279791,9888533,10533800,11217604,11942060,12709393,13522279,14382517,15293736,16257610,17277731,18357140,19499036,20706348,21983006],[0,284,398,598,911,1366,1936,2705,3616,4727,5980,7730,9812,12257,15096,18395,22194,26573,31504,37108,43442,50563,58535,67422,77296,88280,100458,113922,128766,145092,163007,182688,204198,227732,253499,281522,312025,345180,381246,420342,462837,508708,558439,612201,670163,732793,800400,873098,951426,1035749,1126451,1223937,1328511,1440741,1561243,1690395,1828730,1976963,2135548,2305275,2486822,2680734,2888109,3109389,3345784,3597801,3866767,4153477,4459193,4785033,5131699,5501126,5894136,6312611,6757480,7230530,7733665,8267999,8835920,9439010,10079589,10759420,11481062,12246478,13058488,13919686,14832800,15800701,16826406,17913090,19064090,20283419,21573775,22940604,24386416,25916596,27535710,29248554,31059522,32974509]],
      "sinnoh":[[0,40,56,85,129,194,275,384,514,672,850,1099,1395,1743,2146,2616,3156,3779,4480,5277,6178,7191,8324,9588,10993,12555,14287,16202,18313,20635,23183,25982,29041,32388,36053,40038,44376,49092,54221,59781,65825,72349,79422,87068,95312,104219,113834,124173,135314,147306,160206,174071,188943,204905,222043,240411,260086,281168,303722,327861,353681,381260,410753,442224,475844,511687,549940,590716,634196,680538,729841,782382,838277,897793,961063,1028342,1099899,1175893,1256664,1342437,1433541,1530228,1632862,1741721,1857207,1979688,2109553,2247210,2393088,2547639,2711337,2884752,3068270,3262663,3468290,3685916,3916189,4159794,4417354,4689708],[0,60,85,127,194,291,413,577,771,1008,1275,1649,2093,2614,3220,3924,4734,5669,6720,7916,9267,10786,12487,14383,16489,18833,21431,24303,27470,30952,34775,38973,43562,48582,54079,60058,66565,73638,81332,89672,98738,108524,119133,130602,142968,156329,170752,186260,202971,220959,240309,261106,283415,307358,333065,360617,390129,421752,455583,491792,530522,571890,616129,663336,713767,767530,824910,886075,951294,1020807,1094762,1173573,1257415,1346690,1441595,1542513,1649848,1763839,1884996,2013655,2150312,2295343,2449293,2612582,2785810,2969533,3164330,3370816,3589633,3821459,4067005,4327129,4602405,4893995,5202435,5528874,5874284,6239691,6626031,7034562],[0,91,127,191,291,437,619,865,1157,1512,1913,2473,3140,3922,4830,5886,7102,8503,10081,11874,13901,16180,18731,21575,24734,28249,32146,36455,41205,46429,52162,58460,65343,72874,81119,90087,99848,110457,121998,134509,148107,162786,178700,195904,214452,234493,256128,279391,304456,331439,360464,391660,425123,461037,499597,540926,585193,632628,683375,737688,795783,857835,924194,995004,1070651,1151296,1237365,1329112,1426941,1531210,1642143,1760360,1886123,2020035,2162393,2313769,2474772,2645759,2827494,3020483,3225468,3443014,3673939,3918873,4178716,4454299,4746496,5056224,5384450,5732188,6100508,6490694,6903608,7340993,7803653,8293311,8811427,9359537,9939047,10551843],[0,136,191,287,437,656,929,1298,1735,2269,2870,3710,4710,5883,7246,8829,10653,12755,15121,17812,20852,24270,28096,32362,37102,42374,48220,54682,61807,69644,78243,87690,98015,109311,121679,135130,149772,165686,182998,201764,222161,244179,268051,293856,321678,351740,384192,419087,456684,497159,540696,587490,637685,691556,749396,811389,877790,948942,1025063,1106532,1193674,1286752,1386292,1492507,1605976,1726944,1856048,1993669,2140412,2296815,2463215,2640540,2829185,3030053,3243590,3470654,3712159,3968639,4241241,4530725,4838202,5164521,5510909,5878309,6268074,6681449,7119744,7584336,8076675,8598283,9150763,9736041,10355412,11011490,11705479,12439966,13217141,14039306,14908570,15827764],[0,205,287,430,656,984,1394,1947,2603,3403,4305,5565,7065,8825,10869,13244,15980,19132,22682,26718,31278,36406,42145,48544,55653,63561,72330,82024,92711,104466,117365,131535,147022,163967,182519,202695,224658,248530,274497,302646,333242,366269,402076,440784,482517,527611,576288,628630,685027,745739,811045,881235,956528,1037334,1124095,1217084,1316686,1423414,1537595,1659798,1790512,1930128,2079438,2238760,2408965,2590416,2784072,2990504,3210619,3445223,3694823,3960811,4243778,4545080,4865386,5205981,5568238,5952959,6361862,6796087,7257304,7746782,8266364,8817464,9402112,10022174,10679616,11376504,12115012,12897425,13726145,14604061,15533118,16517235,17558219,18659949,19825711,21058959,22362856,23741646],[0,307,430,645,984,1476,2091,2921,3905,5105,6458,8348,10598,13238,16303,19866,23970,28699,34024,40077,46917,54609,63217,72816,83480,95342,108495,123036,139067,156699,176048,197303,220534,245950,273779,304043,336987,372795,411745,453969,499864,549404,603115,661177,723776,791417,864432,942945,1027540,1118609,1216567,1321852,1434792,1556001,1686143,1825627,1975029,2135121,2306392,2489697,2685768,2895193,3119157,3358141,3613447,3885625,4176109,4485756,4815928,5167835,5542235,5941216,6365667,6817620,7298079,7808972,8352358,8929439,9542793,10194131,10885956,11620174,12399547,13226197,14103168,15033261,16019424,17064757,18172518,19346137,20589217,21906092,23299677,24775852,26337329,27989924,29738567,31588438,33544284,35612470]],
      "unova":[[0,40,56,85,129,194,275,384,514,672,850,1099,1395,1743,2146,2616,3156,3779,4480,5277,6178,7191,8324,9588,10993,12555,14287,16202,18313,20635,23183,25982,29041,32388,36053,40038,44376,49092,54221,59781,65825,72349,79422,87068,95312,104219,113834,124173,135314,147306,160206,174071,188943,204905,222043,240411,260086,281168,303722,327861,353681,381260,410753,442224,475844,511687,549940,590716,634196,680538,729841,782382,838277,897793,961063,1028342,1099899,1175893,1256664,1342437,1433541,1530228,1632862,1741721,1857207,1979688,2109553,2247210,2393088,2547639,2711337,2884752,3068270,3262663,3468290,3685916,3916189,4159794,4417354,4689708],[0,60,85,127,194,291,413,577,771,1008,1275,1649,2093,2614,3220,3924,4734,5669,6720,7916,9267,10786,12487,14383,16489,18833,21431,24303,27470,30952,34775,38973,43562,48582,54079,60058,66565,73638,81332,89672,98738,108524,119133,130602,142968,156329,170752,186260,202971,220959,240309,261106,283415,307358,333065,360617,390129,421752,455583,491792,530522,571890,616129,663336,713767,767530,824910,886075,951294,1020807,1094762,1173573,1257415,1346690,1441595,1542513,1649848,1763839,1884996,2013655,2150312,2295343,2449293,2612582,2785810,2969533,3164330,3370816,3589633,3821459,4067005,4327129,4602405,4893995,5202435,5528874,5874284,6239691,6626031,7034562],[0,91,127,191,291,437,619,865,1157,1512,1913,2473,3140,3922,4830,5886,7102,8503,10081,11874,13901,16180,18731,21575,24734,28249,32146,36455,41205,46429,52162,58460,65343,72874,81119,90087,99848,110457,121998,134509,148107,162786,178700,195904,214452,234493,256128,279391,304456,331439,360464,391660,425123,461037,499597,540926,585193,632628,683375,737688,795783,857835,924194,995004,1070651,1151296,1237365,1329112,1426941,1531210,1642143,1760360,1886123,2020035,2162393,2313769,2474772,2645759,2827494,3020483,3225468,3443014,3673939,3918873,4178716,4454299,4746496,5056224,5384450,5732188,6100508,6490694,6903608,7340993,7803653,8293311,8811427,9359537,9939047,10551843],[0,136,191,287,437,656,929,1298,1735,2269,2870,3710,4710,5883,7246,8829,10653,12755,15121,17812,20852,24270,28096,32362,37102,42374,48220,54682,61807,69644,78243,87690,98015,109311,121679,135130,149772,165686,182998,201764,222161,244179,268051,293856,321678,351740,384192,419087,456684,497159,540696,587490,637685,691556,749396,811389,877790,948942,1025063,1106532,1193674,1286752,1386292,1492507,1605976,1726944,1856048,1993669,2140412,2296815,2463215,2640540,2829185,3030053,3243590,3470654,3712159,3968639,4241241,4530725,4838202,5164521,5510909,5878309,6268074,6681449,7119744,7584336,8076675,8598283,9150763,9736041,10355412,11011490,11705479,12439966,13217141,14039306,14908570,15827764],[0,205,287,430,656,984,1394,1947,2603,3403,4305,5565,7065,8825,10869,13244,15980,19132,22682,26718,31278,36406,42145,48544,55653,63561,72330,82024,92711,104466,117365,131535,147022,163967,182519,202695,224658,248530,274497,302646,333242,366269,402076,440784,482517,527611,576288,628630,685027,745739,811045,881235,956528,1037334,1124095,1217084,1316686,1423414,1537595,1659798,1790512,1930128,2079438,2238760,2408965,2590416,2784072,2990504,3210619,3445223,3694823,3960811,4243778,4545080,4865386,5205981,5568238,5952959,6361862,6796087,7257304,7746782,8266364,8817464,9402112,10022174,10679616,11376504,12115012,12897425,13726145,14604061,15533118,16517235,17558219,18659949,19825711,21058959,22362856,23741646],[0,307,430,645,984,1476,2091,2921,3905,5105,6458,8348,10598,13238,16303,19866,23970,28699,34024,40077,46917,54609,63217,72816,83480,95342,108495,123036,139067,156699,176048,197303,220534,245950,273779,304043,336987,372795,411745,453969,499864,549404,603115,661177,723776,791417,864432,942945,1027540,1118609,1216567,1321852,1434792,1556001,1686143,1825627,1975029,2135121,2306392,2489697,2685768,2895193,3119157,3358141,3613447,3885625,4176109,4485756,4815928,5167835,5542235,5941216,6365667,6817620,7298079,7808972,8352358,8929439,9542793,10194131,10885956,11620174,12399547,13226197,14103168,15033261,16019424,17064757,18172518,19346137,20589217,21906092,23299677,24775852,26337329,27989924,29738567,31588438,33544284,35612470]],
      "kalos":[[0,40,56,85,129,194,275,384,514,672,850,1099,1395,1743,2146,2616,3156,3779,4480,5277,6178,7191,8324,9588,10993,12555,14287,16202,18313,20635,23183,25982,29041,32388,36053,40038,44376,49092,54221,59781,65825,72349,79422,87068,95312,104219,113834,124173,135314,147306,160206,174071,188943,204905,222043,240411,260086,281168,303722,327861,353681,381260,410753,442224,475844,511687,549940,590716,634196,680538,729841,782382,838277,897793,961063,1028342,1099899,1175893,1256664,1342437,1433541,1530228,1632862,1741721,1857207,1979688,2109553,2247210,2393088,2547639,2711337,2884752,3068270,3262663,3468290,3685916,3916189,4159794,4417354,4689708],[0,60,85,127,194,291,413,577,771,1008,1275,1649,2093,2614,3220,3924,4734,5669,6720,7916,9267,10786,12487,14383,16489,18833,21431,24303,27470,30952,34775,38973,43562,48582,54079,60058,66565,73638,81332,89672,98738,108524,119133,130602,142968,156329,170752,186260,202971,220959,240309,261106,283415,307358,333065,360617,390129,421752,455583,491792,530522,571890,616129,663336,713767,767530,824910,886075,951294,1020807,1094762,1173573,1257415,1346690,1441595,1542513,1649848,1763839,1884996,2013655,2150312,2295343,2449293,2612582,2785810,2969533,3164330,3370816,3589633,3821459,4067005,4327129,4602405,4893995,5202435,5528874,5874284,6239691,6626031,7034562],[0,91,127,191,291,437,619,865,1157,1512,1913,2473,3140,3922,4830,5886,7102,8503,10081,11874,13901,16180,18731,21575,24734,28249,32146,36455,41205,46429,52162,58460,65343,72874,81119,90087,99848,110457,121998,134509,148107,162786,178700,195904,214452,234493,256128,279391,304456,331439,360464,391660,425123,461037,499597,540926,585193,632628,683375,737688,795783,857835,924194,995004,1070651,1151296,1237365,1329112,1426941,1531210,1642143,1760360,1886123,2020035,2162393,2313769,2474772,2645759,2827494,3020483,3225468,3443014,3673939,3918873,4178716,4454299,4746496,5056224,5384450,5732188,6100508,6490694,6903608,7340993,7803653,8293311,8811427,9359537,9939047,10551843],[0,136,191,287,437,656,929,1298,1735,2269,2870,3710,4710,5883,7246,8829,10653,12755,15121,17812,20852,24270,28096,32362,37102,42374,48220,54682,61807,69644,78243,87690,98015,109311,121679,135130,149772,165686,182998,201764,222161,244179,268051,293856,321678,351740,384192,419087,456684,497159,540696,587490,637685,691556,749396,811389,877790,948942,1025063,1106532,1193674,1286752,1386292,1492507,1605976,1726944,1856048,1993669,2140412,2296815,2463215,2640540,2829185,3030053,3243590,3470654,3712159,3968639,4241241,4530725,4838202,5164521,5510909,5878309,6268074,6681449,7119744,7584336,8076675,8598283,9150763,9736041,10355412,11011490,11705479,12439966,13217141,14039306,14908570,15827764],[0,205,287,430,656,984,1394,1947,2603,3403,4305,5565,7065,8825,10869,13244,15980,19132,22682,26718,31278,36406,42145,48544,55653,63561,72330,82024,92711,104466,117365,131535,147022,163967,182519,202695,224658,248530,274497,302646,333242,366269,402076,440784,482517,527611,576288,628630,685027,745739,811045,881235,956528,1037334,1124095,1217084,1316686,1423414,1537595,1659798,1790512,1930128,2079438,2238760,2408965,2590416,2784072,2990504,3210619,3445223,3694823,3960811,4243778,4545080,4865386,5205981,5568238,5952959,6361862,6796087,7257304,7746782,8266364,8817464,9402112,10022174,10679616,11376504,12115012,12897425,13726145,14604061,15533118,16517235,17558219,18659949,19825711,21058959,22362856,23741646],[0,307,430,645,984,1476,2091,2921,3905,5105,6458,8348,10598,13238,16303,19866,23970,28699,34024,40077,46917,54609,63217,72816,83480,95342,108495,123036,139067,156699,176048,197303,220534,245950,273779,304043,336987,372795,411745,453969,499864,549404,603115,661177,723776,791417,864432,942945,1027540,1118609,1216567,1321852,1434792,1556001,1686143,1825627,1975029,2135121,2306392,2489697,2685768,2895193,3119157,3358141,3613447,3885625,4176109,4485756,4815928,5167835,5542235,5941216,6365667,6817620,7298079,7808972,8352358,8929439,9542793,10194131,10885956,11620174,12399547,13226197,14103168,15033261,16019424,17064757,18172518,19346137,20589217,21906092,23299677,24775852,26337329,27989924,29738567,31588438,33544284,35612470]]
    },
    evo: {
      "1":[{"id":2,"lv":16}],
      "2":[{"id":3,"lv":32}],
      "4":[{"id":5,"lv":16}],
      "5":[{"id":6,"lv":36}],
      "7":[{"id":8,"lv":16}],
      "8":[{"id":9,"lv":36}],
      "10":[{"id":11,"lv":7}],
      "11":[{"id":12,"lv":10}],
      "13":[{"id":14,"lv":7}],
      "14":[{"id":15,"lv":10}],
      "16":[{"id":17,"lv":18}],
      "17":[{"id":18,"lv":36}],
      "19":[{"id":20,"lv":20}],
      "21":[{"id":22,"lv":20}],
      "23":[{"id":24,"lv":22}],
      "25":[{"id":26,"need":"thunder-stone"}],
      "27":[{"id":28,"lv":22}],
      "29":[{"id":30,"lv":16}],
      "30":[{"id":31,"need":"moon-stone"}],
      "32":[{"id":33,"lv":16}],
      "33":[{"id":34,"need":"moon-stone"}],
      "35":[{"id":36,"need":"moon-stone"}],
      "37":[{"id":38,"need":"fire-stone"}],
      "39":[{"id":40,"need":"moon-stone"}],
      "41":[{"id":42,"lv":22}],
      "42":[{"id":169,"need":"soothe-bell"}],
      "43":[{"id":44,"lv":21}],
      "44":[{"id":45,"need":"leaf-stone"},{"id":182,"need":"sun-stone"}],
      "46":[{"id":47,"lv":24}],
      "48":[{"id":49,"lv":31}],
      "50":[{"id":51,"lv":26}],
      "52":[{"id":53,"lv":28}],
      "54":[{"id":55,"lv":33}],
      "56":[{"id":57,"lv":28}],
      "58":[{"id":59,"need":"fire-stone"}],
      "60":[{"id":61,"lv":25}],
      "61":[{"id":62,"need":"water-stone"},{"id":186,"need":"kings-rock"}],
      "63":[{"id":64,"lv":16}],
      "64":[{"id":65,"need":"link-cable"}],
      "66":[{"id":67,"lv":28}],
      "67":[{"id":68,"need":"link-cable"}],
      "69":[{"id":70,"lv":21}],
      "70":[{"id":71,"need":"leaf-stone"}],
      "72":[{"id":73,"lv":30}],
      "74":[{"id":75,"lv":25}],
      "75":[{"id":76,"need":"link-cable"}],
      "77":[{"id":78,"lv":40}],
      "79":[{"id":80,"lv":37},{"id":199,"need":"kings-rock"}],
      "81":[{"id":82,"lv":30}],
      "82":[{"id":462,"need":"thunder-stone"}],
      "84":[{"id":85,"lv":31}],
      "86":[{"id":87,"lv":34}],
      "88":[{"id":89,"lv":38}],
      "90":[{"id":91,"need":"water-stone"}],
      "92":[{"id":93,"lv":25}],
      "93":[{"id":94,"need":"link-cable"}],
      "95":[{"id":208,"need":"metal-coat"}],
      "96":[{"id":97,"lv":26}],
      "98":[{"id":99,"lv":28}],
      "100":[{"id":101,"lv":30}],
      "102":[{"id":103,"need":"leaf-stone"}],
      "104":[{"id":105,"lv":28}],
      "108":[{"id":463,"lv":33}],
      "109":[{"id":110,"lv":35}],
      "111":[{"id":112,"lv":42}],
      "112":[{"id":464,"need":"protector"}],
      "113":[{"id":242,"need":"soothe-bell"}],
      "114":[{"id":465,"lv":33}],
      "116":[{"id":117,"lv":32}],
      "117":[{"id":230,"need":"dragon-scale"}],
      "118":[{"id":119,"lv":33}],
      "120":[{"id":121,"need":"water-stone"}],
      "123":[{"id":212,"need":"metal-coat"}],
      "125":[{"id":466,"need":"electirizer"}],
      "126":[{"id":467,"need":"magmarizer"}],
      "129":[{"id":130,"lv":20}],
      "133":[{"id":134,"need":"water-stone"},{"id":135,"need":"thunder-stone"},{"id":136,"need":"fire-stone"},{"id":196,"need":"soothe-bell","time":"day"},{"id":197,"need":"soothe-bell","time":"night"},{"id":470,"need":"leaf-stone"},{"id":471,"need":"ice-stone"},{"id":700,"need":"shiny-stone"}],
      "138":[{"id":139,"lv":40}],
      "140":[{"id":141,"lv":40}],
      "147":[{"id":148,"lv":30}],
      "148":[{"id":149,"lv":55}],
      "152":[{"id":153,"lv":16}],
      "153":[{"id":154,"lv":32}],
      "155":[{"id":156,"lv":14}],
      "156":[{"id":157,"lv":36}],
      "158":[{"id":159,"lv":18}],
      "159":[{"id":160,"lv":30}],
      "161":[{"id":162,"lv":15}],
      "163":[{"id":164,"lv":20}],
      "165":[{"id":166,"lv":18}],
      "167":[{"id":168,"lv":22}],
      "170":[{"id":171,"lv":27}],
      "172":[{"id":25,"need":"soothe-bell"}],
      "173":[{"id":35,"need":"soothe-bell"}],
      "174":[{"id":39,"need":"soothe-bell"}],
      "175":[{"id":176,"need":"soothe-bell"}],
      "176":[{"id":468,"need":"shiny-stone"}],
      "177":[{"id":178,"lv":25}],
      "179":[{"id":180,"lv":15}],
      "180":[{"id":181,"lv":30}],
      "183":[{"id":184,"lv":18}],
      "187":[{"id":188,"lv":18}],
      "188":[{"id":189,"lv":27}],
      "190":[{"id":424,"lv":32}],
      "191":[{"id":192,"need":"sun-stone"}],
      "193":[{"id":469,"lv":33}],
      "194":[{"id":195,"lv":20}],
      "198":[{"id":430,"need":"dusk-stone"}],
      "200":[{"id":429,"need":"dusk-stone"}],
      "204":[{"id":205,"lv":31}],
      "207":[{"id":472,"need":"razor-fang","time":"night"}],
      "209":[{"id":210,"lv":23}],
      "215":[{"id":461,"need":"razor-claw","time":"night"}],
      "216":[{"id":217,"lv":30}],
      "218":[{"id":219,"lv":38}],
      "220":[{"id":221,"lv":33}],
      "221":[{"id":473,"lv":40}],
      "223":[{"id":224,"lv":25}],
      "228":[{"id":229,"lv":24}],
      "231":[{"id":232,"lv":25}],
      "236":[{"id":106,"lv":20},{"id":107,"lv":20},{"id":237,"lv":20}],
      "238":[{"id":124,"lv":30}],
      "239":[{"id":125,"lv":30}],
      "240":[{"id":126,"lv":30}],
      "246":[{"id":247,"lv":30}],
      "247":[{"id":248,"lv":55}],
      "252":[{"id":253,"lv":16}],
      "253":[{"id":254,"lv":36}],
      "255":[{"id":256,"lv":16}],
      "256":[{"id":257,"lv":36}],
      "258":[{"id":259,"lv":16}],
      "259":[{"id":260,"lv":36}],
      "261":[{"id":262,"lv":18}],
      "263":[{"id":264,"lv":20}],
      "265":[{"id":266,"lv":7},{"id":268,"lv":7}],
      "266":[{"id":267,"lv":10}],
      "268":[{"id":269,"lv":10}],
      "270":[{"id":271,"lv":14}],
      "271":[{"id":272,"need":"water-stone"}],
      "273":[{"id":274,"lv":14}],
      "274":[{"id":275,"need":"leaf-stone"}],
      "276":[{"id":277,"lv":22}],
      "278":[{"id":279,"lv":25}],
      "280":[{"id":281,"lv":20}],
      "281":[{"id":282,"lv":30},{"id":475,"need":"dawn-stone"}],
      "283":[{"id":284,"lv":22}],
      "285":[{"id":286,"lv":23}],
      "287":[{"id":288,"lv":18}],
      "288":[{"id":289,"lv":36}],
      "290":[{"id":291,"lv":20},{"id":292,"need":"shed-shell"}],
      "293":[{"id":294,"lv":20}],
      "294":[{"id":295,"lv":40}],
      "296":[{"id":297,"lv":24}],
      "298":[{"id":183,"need":"soothe-bell"}],
      "299":[{"id":476,"need":"thunder-stone"}],
      "300":[{"id":301,"need":"moon-stone"}],
      "304":[{"id":305,"lv":32}],
      "305":[{"id":306,"lv":42}],
      "307":[{"id":308,"lv":37}],
      "309":[{"id":310,"lv":26}],
      "315":[{"id":407,"need":"shiny-stone"}],
      "316":[{"id":317,"lv":26}],
      "318":[{"id":319,"lv":30}],
      "320":[{"id":321,"lv":40}],
      "322":[{"id":323,"lv":33}],
      "325":[{"id":326,"lv":32}],
      "328":[{"id":329,"lv":35}],
      "329":[{"id":330,"lv":45}],
      "331":[{"id":332,"lv":32}],
      "333":[{"id":334,"lv":35}],
      "339":[{"id":340,"lv":30}],
      "341":[{"id":342,"lv":30}],
      "343":[{"id":344,"lv":36}],
      "345":[{"id":346,"lv":40}],
      "347":[{"id":348,"lv":40}],
      "349":[{"id":350,"need":"prism-scale"}],
      "353":[{"id":354,"lv":37}],
      "355":[{"id":356,"lv":37}],
      "356":[{"id":477,"need":"reaper-cloth"}],
      "360":[{"id":202,"lv":15}],
      "361":[{"id":362,"lv":42},{"id":478,"need":"dawn-stone"}],
      "363":[{"id":364,"lv":32}],
      "364":[{"id":365,"lv":44}],
      "366":[{"id":367,"need":"deep-sea-tooth"},{"id":368,"need":"deep-sea-scale"}],
      "371":[{"id":372,"lv":30}],
      "372":[{"id":373,"lv":50}],
      "374":[{"id":375,"lv":20}],
      "375":[{"id":376,"lv":45}],
      "387":[{"id":388,"lv":18}],
      "388":[{"id":389,"lv":32}],
      "390":[{"id":391,"lv":14}],
      "391":[{"id":392,"lv":36}],
      "393":[{"id":394,"lv":16}],
      "394":[{"id":395,"lv":36}],
      "396":[{"id":397,"lv":14}],
      "397":[{"id":398,"lv":34}],
      "399":[{"id":400,"lv":15}],
      "401":[{"id":402,"lv":10}],
      "403":[{"id":404,"lv":15}],
      "404":[{"id":405,"lv":30}],
      "406":[{"id":315,"need":"soothe-bell","time":"day"}],
      "408":[{"id":409,"lv":30}],
      "410":[{"id":411,"lv":30}],
      "412":[{"id":413,"lv":20,"time":"day"},{"id":414,"lv":20,"time":"night"}],
      "415":[{"id":416,"lv":21}],
      "418":[{"id":419,"lv":26}],
      "420":[{"id":421,"lv":25}],
      "422":[{"id":423,"lv":30}],
      "425":[{"id":426,"lv":28}],
      "427":[{"id":428,"need":"soothe-bell"}],
      "431":[{"id":432,"lv":38}],
      "433":[{"id":358,"need":"soothe-bell","time":"night"}],
      "434":[{"id":435,"lv":34}],
      "436":[{"id":437,"lv":33}],
      "438":[{"id":185,"lv":17}],
      "439":[{"id":122,"lv":18}],
      "440":[{"id":113,"need":"oval-stone","time":"day"}],
      "443":[{"id":444,"lv":24}],
      "444":[{"id":445,"lv":48}],
      "446":[{"id":143,"need":"soothe-bell"}],
      "447":[{"id":448,"need":"soothe-bell","time":"day"}],
      "449":[{"id":450,"lv":34}],
      "451":[{"id":452,"lv":40}],
      "453":[{"id":454,"lv":37}],
      "456":[{"id":457,"lv":31}],
      "458":[{"id":226,"lv":1,"party":223}],
      "459":[{"id":460,"lv":40}],
      "495":[{"id":496,"lv":17}],
      "496":[{"id":497,"lv":36}],
      "498":[{"id":499,"lv":17}],
      "499":[{"id":500,"lv":36}],
      "501":[{"id":502,"lv":17}],
      "502":[{"id":503,"lv":36}],
      "504":[{"id":505,"lv":20}],
      "506":[{"id":507,"lv":16}],
      "507":[{"id":508,"lv":32}],
      "509":[{"id":510,"lv":20}],
      "511":[{"id":512,"need":"leaf-stone"}],
      "513":[{"id":514,"need":"fire-stone"}],
      "515":[{"id":516,"need":"water-stone"}],
      "517":[{"id":518,"need":"moon-stone"}],
      "519":[{"id":520,"lv":21}],
      "520":[{"id":521,"lv":32}],
      "522":[{"id":523,"lv":27}],
      "524":[{"id":525,"lv":25}],
      "525":[{"id":526,"need":"link-cable"}],
      "527":[{"id":528,"need":"soothe-bell"}],
      "529":[{"id":530,"lv":31}],
      "532":[{"id":533,"lv":25}],
      "533":[{"id":534,"need":"link-cable"}],
      "535":[{"id":536,"lv":25}],
      "536":[{"id":537,"lv":36}],
      "540":[{"id":541,"lv":20}],
      "541":[{"id":542,"need":"soothe-bell"}],
      "543":[{"id":544,"lv":22}],
      "544":[{"id":545,"lv":30}],
      "546":[{"id":547,"need":"sun-stone"}],
      "548":[{"id":549,"need":"sun-stone"}],
      "551":[{"id":552,"lv":29}],
      "552":[{"id":553,"lv":40}],
      "554":[{"id":555,"lv":35}],
      "557":[{"id":558,"lv":34}],
      "559":[{"id":560,"lv":39}],
      "562":[{"id":563,"lv":34}],
      "564":[{"id":565,"lv":37}],
      "566":[{"id":567,"lv":37}],
      "568":[{"id":569,"lv":36}],
      "570":[{"id":571,"lv":30}],
      "572":[{"id":573,"need":"shiny-stone"}],
      "574":[{"id":575,"lv":32}],
      "575":[{"id":576,"lv":41}],
      "577":[{"id":578,"lv":32}],
      "578":[{"id":579,"lv":41}],
      "580":[{"id":581,"lv":35}],
      "582":[{"id":583,"lv":35}],
      "583":[{"id":584,"lv":47}],
      "585":[{"id":586,"lv":34}],
      "588":[{"id":589,"lv":1,"party":616}],
      "590":[{"id":591,"lv":39}],
      "592":[{"id":593,"lv":40}],
      "595":[{"id":596,"lv":36}],
      "597":[{"id":598,"lv":40}],
      "599":[{"id":600,"lv":38}],
      "600":[{"id":601,"lv":49}],
      "602":[{"id":603,"lv":39}],
      "603":[{"id":604,"need":"thunder-stone"}],
      "605":[{"id":606,"lv":42}],
      "607":[{"id":608,"lv":41}],
      "608":[{"id":609,"need":"dusk-stone"}],
      "610":[{"id":611,"lv":38}],
      "611":[{"id":612,"lv":48}],
      "613":[{"id":614,"lv":37}],
      "616":[{"id":617,"lv":1,"party":588}],
      "619":[{"id":620,"lv":50}],
      "622":[{"id":623,"lv":43}],
      "624":[{"id":625,"lv":52}],
      "627":[{"id":628,"lv":54}],
      "629":[{"id":630,"lv":54}],
      "633":[{"id":634,"lv":50}],
      "634":[{"id":635,"lv":64}],
      "636":[{"id":637,"lv":59}],
      "650":[{"id":651,"lv":16}],
      "651":[{"id":652,"lv":36}],
      "653":[{"id":654,"lv":16}],
      "654":[{"id":655,"lv":36}],
      "656":[{"id":657,"lv":16}],
      "657":[{"id":658,"lv":36}],
      "659":[{"id":660,"lv":20}],
      "661":[{"id":662,"lv":17}],
      "662":[{"id":663,"lv":35}],
      "664":[{"id":665,"lv":9}],
      "665":[{"id":666,"lv":12}],
      "667":[{"id":668,"lv":35}],
      "669":[{"id":670,"lv":19}],
      "670":[{"id":671,"need":"shiny-stone"}],
      "672":[{"id":673,"lv":32}],
      "674":[{"id":675,"lv":32,"time":"night"}],
      "677":[{"id":678,"lv":25},{"id":67801,"lv":25}],
      "679":[{"id":680,"lv":35}],
      "680":[{"id":681,"need":"dusk-stone"},{"id":68101,"need":"dawn-stone"}],
      "682":[{"id":683,"need":"sachet"}],
      "684":[{"id":685,"need":"whipped-dream"}],
      "686":[{"id":687,"lv":30,"flip":true}],
      "688":[{"id":689,"lv":39}],
      "690":[{"id":691,"lv":48}],
      "692":[{"id":693,"lv":37}],
      "694":[{"id":695,"need":"sun-stone"}],
      "696":[{"id":697,"lv":39,"time":"day"}],
      "698":[{"id":699,"lv":39,"time":"night"}],
      "704":[{"id":705,"lv":40}],
      "705":[{"id":706,"lv":50,"wx":["rain","storm","fog"]}],
      "708":[{"id":709,"need":"link-cable"}],
      "710":[{"id":711,"need":"link-cable"}],
      "712":[{"id":713,"lv":37}],
      "714":[{"id":715,"lv":48}],
      "41201":[{"id":41301,"lv":20,"time":"day"},{"id":414,"lv":20,"time":"night"}],
      "41202":[{"id":41302,"lv":20,"time":"day"},{"id":414,"lv":20,"time":"night"}],
      "42201":[{"id":42301,"lv":30}],
      "58501":[{"id":58601,"lv":34}],
      "58502":[{"id":58602,"lv":34}],
      "58503":[{"id":58603,"lv":34}],
      "59201":[{"id":59301,"lv":40}],
      "66901":[{"id":67001,"lv":19}],
      "66902":[{"id":67002,"lv":19}],
      "66903":[{"id":67003,"lv":19}],
      "66904":[{"id":67004,"lv":19}],
      "67001":[{"id":67101,"need":"shiny-stone"}],
      "67002":[{"id":67102,"need":"shiny-stone"}],
      "67003":[{"id":67103,"need":"shiny-stone"}],
      "67004":[{"id":67104,"need":"shiny-stone"}],
      "71001":[{"id":71101,"need":"link-cable"}],
      "71002":[{"id":71102,"need":"link-cable"}],
      "71003":[{"id":71103,"need":"link-cable"}]
    },
    xpCandy: {"kanto":{"exp-candy-s":600,"exp-candy-m":9000,"exp-candy-xl":150000,"exp-candy-big":600000},"johto":{"exp-candy-s":750,"exp-candy-m":11250,"exp-candy-xl":187500,"exp-candy-big":750000},"hoenn":{"exp-candy-s":750,"exp-candy-m":11250,"exp-candy-xl":187500,"exp-candy-big":750000},"sinnoh":{"exp-candy-s":810,"exp-candy-m":12150,"exp-candy-xl":202500,"exp-candy-big":810000},"unova":{"exp-candy-s":810,"exp-candy-m":12150,"exp-candy-xl":202500,"exp-candy-big":810000},"kalos":{"exp-candy-s":810,"exp-candy-m":12150,"exp-candy-xl":202500,"exp-candy-big":810000}},
    caps: [],
    struggle: 0,
    moveIndex: {
      "struggle":0,
      "tackle":1,
      "growl":2,
      "vine-whip":3,
      "growth":4,
      "leech-seed":5,
      "razor-leaf":6,
      "acid-spray":7,
      "magical-leaf":8,
      "sweet-scent":9,
      "venoshock":10,
      "synthesis":11,
      "poison-powder":12,
      "worry-seed":13,
      "sleep-powder":14,
      "seed-bomb":15,
      "take-down":16,
      "giga-drain":17,
      "grass-pledge":18,
      "sludge-bomb":19,
      "power-whip":20,
      "double-edge":21,
      "solar-beam":22,
      "leaf-storm":23,
      "petal-blizzard":24,
      "poison-jab":25,
      "petal-dance":26,
      "scratch":27,
      "ember":28,
      "smokescreen":29,
      "dragon-breath":30,
      "leer":31,
      "metal-claw":32,
      "flame-charge":33,
      "incinerate":34,
      "scary-face":35,
      "fury-swipes":36,
      "slash":37,
      "flamethrower":38,
      "inferno":39,
      "fire-blast":40,
      "overheat":41,
      "air-slash":42,
      "hurricane":43,
      "tail-whip":44,
      "water-gun":45,
      "withdraw":46,
      "rapid-spin":47,
      "bite":48,
      "protect":49,
      "water-pulse":50,
      "rain-dance":51,
      "bubble-beam":52,
      "shell-smash":53,
      "aqua-tail":54,
      "iron-defense":55,
      "headbutt":56,
      "hydro-pump":57,
      "wave-crash":58,
      "skull-bash":59,
      "flash-cannon":60,
      "string-shot":61,
      "bug-bite":62,
      "harden":63,
      "supersonic":64,
      "confusion":65,
      "whirlwind":66,
      "stun-spore":67,
      "safeguard":68,
      "struggle-bug":69,
      "psybeam":70,
      "tailwind":71,
      "captivate":72,
      "gust":73,
      "rage-powder":74,
      "quiver-dance":75,
      "silver-wind":76,
      "bug-buzz":77,
      "poison-sting":78,
      "twineedle":79,
      "laser-focus":80,
      "fury-attack":81,
      "pursuit":82,
      "focus-energy":83,
      "assurance":84,
      "toxic-spikes":85,
      "u-turn":86,
      "x-scissor":87,
      "agility":88,
      "endeavor":89,
      "outrage":90,
      "sand-attack":91,
      "mirror-move":92,
      "swift":93,
      "pluck":94,
      "twister":95,
      "feather-dance":96,
      "razor-wind":97,
      "roost":98,
      "fly":99,
      "sky-attack":100,
      "cut":101,
      "crunch":102,
      "super-fang":103,
      "peck":104,
      "aerial-ace":105,
      "drill-peck":106,
      "drill-run":107,
      "wrap":108,
      "glare":109,
      "screech":110,
      "poison-tail":111,
      "stockpile":112,
      "spit-up":113,
      "swallow":114,
      "slam":115,
      "mud-bomb":116,
      "gastro-acid":117,
      "toxic":118,
      "haze":119,
      "coil":120,
      "gunk-shot":121,
      "belch":122,
      "thunder-shock":123,
      "play-nice":124,
      "thunder-wave":125,
      "double-team":126,
      "quick-attack":127,
      "sweet-kiss":128,
      "nasty-plot":129,
      "double-kick":130,
      "charm":131,
      "electro-ball":132,
      "charge-beam":133,
      "electroweb":134,
      "shock-wave":135,
      "light-screen":136,
      "spark":137,
      "thunder-punch":138,
      "thunderbolt":139,
      "wild-charge":140,
      "iron-tail":141,
      "thunder":142,
      "zap-cannon":143,
      "defense-curl":144,
      "rollout":145,
      "fury-cutter":146,
      "magnitude":147,
      "bulldoze":148,
      "swords-dance":149,
      "stomping-tantrum":150,
      "sandstorm":151,
      "dig":152,
      "gyro-ball":153,
      "earthquake":154,
      "crush-claw":155,
      "helping-hand":156,
      "flatter":157,
      "earth-power":158,
      "mud-slap":159,
      "sand-tomb":160,
      "mud-shot":161,
      "body-slam":162,
      "high-horsepower":163,
      "superpower":164,
      "horn-drill":165,
      "horn-attack":166,
      "megahorn":167,
      "thrash":168,
      "pound":169,
      "splash":170,
      "copycat":171,
      "stored-power":172,
      "encore":173,
      "minimize":174,
      "sing":175,
      "after-you":176,
      "life-dew":177,
      "amnesia":178,
      "double-slap":179,
      "bestow":180,
      "metronome":181,
      "disarming-voice":182,
      "moonlight":183,
      "gravity":184,
      "draining-kiss":185,
      "follow-me":186,
      "wake-up-slap":187,
      "lucky-chant":188,
      "cosmic-power":189,
      "dazzling-gleam":190,
      "healing-wish":191,
      "meteor-mash":192,
      "moonblast":193,
      "disable":194,
      "baby-doll-eyes":195,
      "spite":196,
      "payback":197,
      "roar":198,
      "confuse-ray":199,
      "feint-attack":200,
      "imprison":201,
      "will-o-wisp":202,
      "hex":203,
      "flame-burst":204,
      "extrasensory":205,
      "grudge":206,
      "mystical-fire":207,
      "heat-wave":208,
      "bide":209,
      "covet":210,
      "rest":211,
      "mimic":212,
      "hyper-voice":213,
      "play-rough":214,
      "echoed-voice":215,
      "tera-blast":216,
      "absorb":217,
      "wing-attack":218,
      "mean-look":219,
      "astonish":220,
      "quick-guard":221,
      "poison-fang":222,
      "leech-life":223,
      "brave-bird":224,
      "acid":225,
      "mega-drain":226,
      "grassy-terrain":227,
      "natural-gift":228,
      "sludge-wave":229,
      "grass-knot":230,
      "aromatherapy":231,
      "spore":232,
      "bullet-seed":233,
      "foresight":234,
      "pounce":235,
      "skitter-smack":236,
      "lunge":237,
      "zen-headbutt":238,
      "psychic":239,
      "sucker-punch":240,
      "fissure":241,
      "tri-attack":242,
      "fake-out":243,
      "feint":244,
      "pay-day":245,
      "taunt":246,
      "swagger":247,
      "night-slash":248,
      "power-gem":249,
      "water-sport":250,
      "soak":251,
      "psych-up":252,
      "wonder-room":253,
      "scald":254,
      "surf":255,
      "low-kick":256,
      "seismic-toss":257,
      "low-sweep":258,
      "punishment":259,
      "retaliate":260,
      "final-gambit":261,
      "cross-chop":262,
      "close-combat":263,
      "rage":264,
      "rage-fist":265,
      "howl":266,
      "odor-sleuth":267,
      "flame-wheel":268,
      "fire-fang":269,
      "reversal":270,
      "flare-blitz":271,
      "extreme-speed":272,
      "hypnosis":273,
      "chilling-water":274,
      "waterfall":275,
      "belly-drum":276,
      "liquidation":277,
      "mind-reader":278,
      "dynamic-punch":279,
      "teleport":280,
      "psywave":281,
      "psyshock":282,
      "reflect":283,
      "flash":284,
      "ally-switch":285,
      "kinesis":286,
      "night-shade":287,
      "miracle-eye":288,
      "recover":289,
      "substitute":290,
      "telekinesis":291,
      "role-play":292,
      "trick":293,
      "calm-mind":294,
      "future-sight":295,
      "revenge":296,
      "knock-off":297,
      "brick-break":298,
      "submission":299,
      "strength":300,
      "dual-chop":301,
      "bulk-up":302,
      "trailblaze":303,
      "grassy-glide":304,
      "wring-out":305,
      "energy-ball":306,
      "leaf-blade":307,
      "constrict":308,
      "barrier":309,
      "acid-armor":310,
      "brine":311,
      "mud-sport":312,
      "rock-polish":313,
      "rock-tomb":314,
      "stealth-rock":315,
      "rock-slide":316,
      "rock-blast":317,
      "stone-edge":318,
      "self-destruct":319,
      "explosion":320,
      "steamroller":321,
      "heavy-slam":322,
      "stomp":323,
      "bounce":324,
      "smart-strike":325,
      "curse":326,
      "yawn":327,
      "slack-off":328,
      "heal-pulse":329,
      "psychic-noise":330,
      "magnet-bomb":331,
      "magnet-rise":332,
      "sonic-boom":333,
      "mirror-shot":334,
      "metal-sound":335,
      "lock-on":336,
      "electric-terrain":337,
      "acrobatics":338,
      "double-hit":339,
      "acupressure":340,
      "jump-kick":341,
      "icy-wind":342,
      "aqua-ring":343,
      "aurora-beam":344,
      "ice-beam":345,
      "snowscape":346,
      "hail":347,
      "signal-beam":348,
      "avalanche":349,
      "sheer-cold":350,
      "icicle-spear":351,
      "ice-spinner":352,
      "blizzard":353,
      "triple-axel":354,
      "poison-gas":355,
      "sludge":356,
      "fling":357,
      "memento":358,
      "venom-drench":359,
      "ice-shard":360,
      "razor-shell":361,
      "spike-cannon":362,
      "spikes":363,
      "icicle-crash":364,
      "lick":365,
      "smog":366,
      "destiny-bond":367,
      "nightmare":368,
      "dark-pulse":369,
      "shadow-ball":370,
      "dream-eater":371,
      "shadow-punch":372,
      "bind":373,
      "rock-throw":374,
      "meditate":375,
      "synchronoise":376,
      "vice-grip":377,
      "flail":378,
      "dive":379,
      "guillotine":380,
      "crabhammer":381,
      "charge":382,
      "eerie-impulse":383,
      "volt-switch":384,
      "mirror-coat":385,
      "barrage":386,
      "uproar":387,
      "egg-bomb":388,
      "wood-hammer":389,
      "false-swipe":390,
      "bone-club":391,
      "bone-rush":392,
      "bonemerang":393,
      "endure":394,
      "wide-guard":395,
      "blaze-kick":396,
      "facade":397,
      "mega-kick":398,
      "high-jump-kick":399,
      "mach-punch":400,
      "detect":401,
      "comet-punch":402,
      "bullet-punch":403,
      "fire-punch":404,
      "ice-punch":405,
      "counter":406,
      "dizzy-punch":407,
      "drain-punch":408,
      "mega-punch":409,
      "focus-punch":410,
      "hidden-power":411,
      "me-first":412,
      "refresh":413,
      "clear-smog":414,
      "smack-down":415,
      "chip-away":416,
      "hammer-arm":417,
      "soft-boiled":418,
      "last-resort":419,
      "ancient-power":420,
      "tickle":421,
      "ingrain":422,
      "dragon-pulse":423,
      "dragon-dance":424,
      "camouflage":425,
      "reflect-type":426,
      "baton-pass":427,
      "power-swap":428,
      "guard-swap":429,
      "recycle":430,
      "teeter-dance":431,
      "vacuum-wave":432,
      "dual-wingbeat":433,
      "powder-snow":434,
      "fake-tears":435,
      "frost-breath":436,
      "perish-song":437,
      "lovely-kiss":438,
      "discharge":439,
      "giga-impact":440,
      "lava-plume":441,
      "sunny-day":442,
      "hyper-beam":443,
      "work-up":444,
      "raging-bull":445,
      "whirlpool":446,
      "ice-fang":447,
      "dragon-rage":448,
      "dragon-tail":449,
      "mist":450,
      "transform":451,
      "trump-card":452,
      "muddy-water":453,
      "pin-missile":454,
      "temper-flare":455,
      "conversion":456,
      "sharpen":457,
      "conversion-2":458,
      "magic-coat":459,
      "aqua-jet":460,
      "thunder-fang":461,
      "iron-head":462,
      "block":463,
      "snore":464,
      "sleep-talk":465,
      "snatch":466,
      "air-cutter":467,
      "magnetic-flux":468,
      "burning-jealousy":469,
      "scale-shot":470,
      "dragon-rush":471,
      "dragon-claw":472,
      "aura-sphere":473,
      "psystrike":474,
      "psycho-cut":475,
      "psychic-fangs":476,
      "nature-power":477,
      "solar-blade":478,
      "fire-pledge":479,
      "eruption":480,
      "flip-turn":481,
      "defog":482,
      "psycho-shift":483,
      "infestation":484,
      "spider-web":485,
      "shadow-sneak":486,
      "sticky-web":487,
      "toxic-thread":488,
      "cross-poison":489,
      "ion-deluge":490,
      "wish":491,
      "fairy-wind":492,
      "cotton-spore":493,
      "cotton-guard":494,
      "alluring-voice":495,
      "tearful-look":496,
      "head-smash":497,
      "grass-whistle":498,
      "morning-sun":499,
      "snarl":500,
      "thief":501,
      "lash-out":502,
      "foul-play":503,
      "torment":504,
      "quash":505,
      "pain-split":506,
      "twin-beam":507,
      "autotomize":508,
      "hyper-drill":509,
      "sky-uppercut":510,
      "fell-stinger":511,
      "steel-wing":512,
      "guard-split":513,
      "power-split":514,
      "power-trick":515,
      "arm-thrust":516,
      "throat-chop":517,
      "hone-claws":518,
      "beat-up":519,
      "bubble":520,
      "octazooka":521,
      "present":522,
      "embargo":523,
      "breaking-swipe":524,
      "draco-meteor":525,
      "entrainment":526,
      "sketch":527,
      "rock-smash":528,
      "triple-kick":529,
      "heal-bell":530,
      "milk-drink":531,
      "sacred-fire":532,
      "weather-ball":533,
      "aeroblast":534,
      "fire-spin":535,
      "heal-block":536,
      "leafage":537,
      "attract":538,
      "shadow-claw":539,
      "phantom-force":540,
      "boomburst":541,
      "force-palm":542,
      "vital-throw":543,
      "smelling-salts":544,
      "body-press":545,
      "headlong-rush":546,
      "meteor-beam":547,
      "assist":548,
      "secret-power":549,
      "poltergeist":550,
      "metal-burst":551,
      "axe-kick":552,
      "nuzzle":553,
      "switcheroo":554,
      "skill-swap":555,
      "tail-glow":556,
      "water-spout":557,
      "expanding-force":558,
      "power-trip":559,
      "spiky-shield":560,
      "magic-room":561,
      "freeze-dry":562,
      "heart-stamp":563,
      "mist-ball":564,
      "luster-purge":565,
      "simple-beam":566,
      "origin-pulse":567,
      "precipice-blades":568,
      "dragon-ascent":569,
      "doom-desire":570,
      "psycho-boost":571,
      "power-up-punch":572,
      "raging-fury":573,
      "hyper-fang":574,
      "become-god":575,
      "supercell-slam":576,
      "aromatic-mist":577,
      "heal-order":578,
      "defend-order":579,
      "attack-order":580,
      "frustration":581,
      "return":582,
      "chatter":583,
      "confide":584,
      "parting-shot":585,
      "focus-blast":586,
      "rock-wrecker":587,
      "trick-room":588,
      "aurora-veil":589,
      "ominous-wind":590,
      "mystical-power":591,
      "roar-of-time":592,
      "spacial-rend":593,
      "magma-storm":594,
      "rock-climb":595,
      "crush-grip":596,
      "shadow-force":597,
      "lunar-dance":598,
      "lunar-blessing":599,
      "take-heart":600,
      "heart-swap":601,
      "dark-void":602,
      "seed-flare":603,
      "judgment":604,
      "searing-shot":605,
      "v-create":606,
      "leaf-tornado":607,
      "heat-crash":608,
      "misty-terrain":609,
      "round":610,
      "mat-block":611,
      "circle-throw":612,
      "needle-arm":613,
      "crafty-shield":614,
      "night-daze":615,
      "tail-slap":616,
      "horn-leech":617,
      "shift-gear":618,
      "gear-grind":619,
      "head-charge":620,
      "fire-lash":621,
      "sacred-sword":622,
      "bleakwind-storm":623,
      "sky-drop":624,
      "wildbolt-storm":625,
      "noble-roar":626,
      "fusion-flare":627,
      "blue-flare":628,
      "fusion-bolt":629,
      "bolt-strike":630,
      "scorching-sands":631,
      "sandsear-storm":632,
      "glaciate":633,
      "secret-sword":634,
      "relic-song":635,
      "techno-blast":636,
      "water-shuriken":637,
      "powder":638,
      "darkest-lariat":639,
      "kings-shield":640,
      "topsy-turvy":641,
      "clamp":642,
      "electrify":643,
      "karate-chop":644,
      "flying-press":645,
      "parabolic-charge":646,
      "fairy-lock":647,
      "branch-poke":648,
      "forests-curse":649,
      "trick-or-treat":650,
      "geomancy":651,
      "oblivion-wing":652,
      "thousand-arrows":653,
      "thousand-waves":654,
      "lands-wrath":655,
      "core-enforcer":656,
      "diamond-storm":657,
      "hyperspace-hole":658,
      "steam-eruption":659,
      "judgment-fire":660,
      "judgment-water":661,
      "judgment-grass":662,
      "judgment-electric":663,
      "judgment-ice":664,
      "judgment-fighting":665,
      "judgment-poison":666,
      "judgment-ground":667,
      "judgment-flying":668,
      "judgment-psychic":669,
      "judgment-bug":670,
      "judgment-rock":671,
      "judgment-ghost":672,
      "judgment-dragon":673,
      "judgment-dark":674,
      "judgment-steel":675,
      "freeze-shock":676,
      "ice-burn":677,
      "techno-blast-water":678,
      "techno-blast-electric":679,
      "techno-blast-fire":680,
      "techno-blast-ice":681
    },
    chroma: {
      "boost":0.1,
      "catch":0.01,
      "knobs":{"144":[4.9799999999999995,1.4],"145":[4.86,1.1025],"146":[4.800000000000001,1.01],"150":[5.1,0.6],"151":[5.1,1],"243":[5.1,1.5],"244":[4.896000000000001,1],"245":[4.08,0.97],"249":[3.0240000000000005,1],"250":[4.896000000000001,1.43],"251":[4.800000000000001,1.5],"377":[5.64,0.9593999999999999],"378":[7.02,0.902],"379":[6.675,1.1481000000000001],"380":[4.368,0.98],"381":[4.5756,0.93],"382":[3.696,0.75],"383":[3.12,0.93],"384":[3.9840000000000004,0.93],"385":[5.376000000000001,1.067],"386":[11.64,0.8755],"480":[3.5639999999999996,2.6],"481":[3.8249999999999997,2.04],"482":[5.776799999999999,1.41],"483":[2.7144,0.5],"484":[2.4179999999999997,0.66],"485":[5.932799999999999,0.8],"486":[1.9224,0.9434],"487":[1.2696,1.314],"488":[3.8880000000000003,1.4849999999999999],"491":[4.9799999999999995,1.59],"492":[4.947,2.43],"494":[3.7439999999999998,0.97],"638":[4.2336,1.837],"639":[6.693,0.6789999999999999],"640":[8.9178,1.513],"641":[5.635800000000001,0.9858000000000001],"642":[5.1,0.9974999999999999],"643":[3.1319999999999997,0.5509999999999999],"644":[3.6431999999999998,0.684],"645":[4.6968,1.2285],"646":[3.1152,0.8184],"647":[4.1579999999999995,1.3860000000000001],"648":[4.131,1.33],"649":[5.136,2.16],"716":[6,0.97],"717":[6,0.76],"718":[6,1.64],"719":[6,2.18],"720":[11.34,1.69],"721":[6,0.95],"38601":[8.16,2.4856000000000003],"38602":[3.54,2.04],"38603":[6.101999999999999,1.51],"48701":[1.488,1.1130000000000002],"49201":[4.800000000000001,2.058],"64101":[5.3856,1.0234999999999999],"64201":[4.896000000000001,1],"64501":[6.6528,0.7848],"64601":[3.2039999999999997,0.6408],"64602":[2.7,0.5760000000000001],"64801":[4.3296,1.46],"71501":[3.5999999999999996,0.95],"71502":[4.5,0.75],"72001":[6,1],"73801":[4.5,0.83],"73811":[4.5,0.87],"73821":[4.5,0.71],"73831":[4.5,0.79],"73841":[4.5,0.68],"77191":[6,1.68]}
    }
  }; }

  // 新版追加形态和招式，旧版继续使用原索引。
  const FORM_MOVES_252={
    42101:[[1,1],[6,537],[15,230],[20,8],[30,17],[35,16],[54,22]],
    52101:[[1,73],[8,127],[15,105],[30,549],[50,100]],
    66601:[[1,1],[6,67],[11,73],[15,62],[19,69],[24,467],[29,70],[33,64],[37,185],[42,42],[47,77],[55,43]],
    66602:[[1,1],[6,67],[11,73],[16,62],[20,69],[24,467],[29,70],[34,64],[38,185],[42,42],[47,77],[55,43]],
    66603:[[1,1],[6,67],[10,73],[15,62],[20,69],[24,467],[28,70],[33,64],[37,185],[41,42],[46,77],[55,43]],
    66604:[[1,1],[6,67],[10,73],[15,62],[20,69],[24,467],[28,70],[33,64],[38,185],[42,42],[46,77],[55,43]],
    66605:[[1,1],[6,67],[10,73],[15,62],[20,69],[25,467],[29,70],[33,64],[38,185],[43,42],[47,77],[55,43]],
    66606:[[1,1],[6,67],[11,73],[15,62],[19,69],[24,467],[29,70],[33,64],[37,185],[42,42],[47,77],[55,43]],
    66607:[[1,1],[6,67],[11,73],[16,62],[20,69],[24,467],[29,70],[34,64],[38,185],[42,42],[47,77],[55,43]],
    66608:[[1,1],[6,67],[10,73],[15,62],[20,69],[24,467],[28,70],[33,64],[38,185],[42,42],[46,77],[55,43]],
    66609:[[1,1],[6,67],[10,73],[15,62],[20,69],[25,467],[29,70],[33,64],[38,185],[42,42],[46,77],[55,43]],
    66610:[[1,1],[6,67],[11,73],[15,62],[19,69],[24,467],[28,70],[32,64],[37,185],[42,42],[46,77],[55,43]],
    66611:[[1,1],[6,67],[11,73],[15,62],[19,69],[24,467],[29,70],[33,64],[37,185],[42,42],[47,77],[55,43]],
    66612:[[1,1],[6,67],[11,73],[16,62],[20,69],[24,467],[29,70],[34,64],[38,185],[42,42],[47,77],[55,43]],
    66613:[[1,1],[6,67],[10,73],[15,62],[20,69],[24,467],[28,70],[33,64],[38,185],[42,42],[46,77],[55,43]],
    66614:[[1,1],[6,67],[10,73],[15,62],[20,69],[25,467],[29,70],[33,64],[38,185],[43,42],[47,77],[55,43]],
    66615:[[1,1],[6,67],[11,73],[15,62],[19,69],[24,467],[29,70],[33,64],[37,185],[42,42],[47,77],[55,43]],
    66616:[[1,1],[6,67],[11,73],[16,62],[20,69],[24,467],[29,70],[34,64],[38,185],[43,42],[48,77],[55,43]],
    66617:[[1,1],[6,67],[10,73],[15,62],[20,69],[24,467],[29,70],[34,64],[38,185],[42,42],[47,77],[55,43]],
    66618:[[1,1],[6,67],[10,73],[15,62],[20,69],[24,467],[28,70],[33,64],[38,185],[42,42],[46,77],[55,43]],
    66619:[[1,1],[6,67],[10,73],[15,62],[20,69],[25,467],[29,70],[33,64],[38,185],[43,42],[47,77],[55,43]],
    66801:[[1,1],[5,28],[11,56],[16,93],[23,269],[30,469],[35,216],[40,38],[44,102],[48,208],[53,213],[68,41]],
    66901:[[1,1],[5,3],[9,492],[15,6],[20,185],[24,8],[30,190],[36,17],[41,193],[54,306],[74,26]],
    66902:[[1,1],[6,3],[10,492],[15,6],[20,185],[24,8],[30,190],[36,17],[41,193],[54,306],[74,26]],
    66903:[[1,1],[6,3],[10,492],[15,6],[20,185],[25,8],[30,190],[36,17],[41,193],[54,306],[74,26]],
    66904:[[1,1],[6,3],[11,492],[15,6],[19,185],[24,8],[30,190],[36,17],[41,193],[54,306],[74,26]],
    67001:[[1,1],[5,3],[9,492],[15,6],[20,185],[25,8],[30,190],[36,17],[46,193],[54,306],[74,26]],
    67002:[[1,1],[6,3],[10,492],[15,6],[20,185],[25,8],[30,190],[36,17],[46,193],[54,306],[74,26]],
    67003:[[1,1],[6,3],[11,492],[15,6],[19,185],[25,8],[30,190],[36,17],[46,193],[54,306],[74,26]],
    67004:[[1,1],[5,3],[10,492],[15,6],[19,185],[25,8],[30,190],[36,17],[46,193],[54,306],[74,26]],
    67101:[[1,1],[6,3],[10,492],[15,6],[20,185],[25,8],[30,190],[36,17],[46,193],[54,306],[74,26]],
    67102:[[1,1],[6,3],[11,492],[15,6],[19,185],[25,8],[30,190],[36,17],[46,193],[54,306],[74,26]],
    67103:[[1,1],[5,3],[10,492],[15,6],[19,185],[25,8],[30,190],[36,17],[46,193],[54,306],[74,26]],
    67104:[[1,1],[5,3],[10,492],[15,6],[19,185],[25,8],[30,190],[36,17],[46,193],[54,306],[74,26]],
  };
  function applyElite332(d) {
    d.rev332=true;
    d.mons[73031].stats[1]=147;
    d.mons[73081].stats[1]=140;
    const index=d.moveIndex;
    index['hyperspace-fury']=d.moves.push({type:'dark',phys:true})-1;
    for(const [key,p] of Object.entries({
      'oblivion-wing':150,'thousand-arrows':110,'thousand-waves':110,'lands-wrath':110,
      'core-enforcer':130,'diamond-storm':130,'hyperspace-hole':130,'hyperspace-fury':105
    }))Object.assign(d.moves[index[key]],{p,acc:(100-20*Math.min(1,(p-40)/110))/100});
    Object.assign(d.moves[index['dark-void']],{acc:.6,fx:'sleep',chance:.6});
    // 用招式名替换旧等级，保留同等级其他招式的顺序。
    for(const [id,levels] of Object.entries({
      99:{'hammer-arm':52},110:{'heat-wave':55},389:{'leaf-storm':70,'wood-hammer':75},
      468:{'aura-sphere':40},475:{'brick-break':46,'leaf-blade':50,'zen-headbutt':54},
      491:{hypnosis:0,'dark-void':28},503:{megahorn:75},579:{'future-sight':60,'hammer-arm':68},
      72001:{'hyperspace-fury':65,'hyperspace-hole':75,'future-sight':89},74751:{'leaf-blade':50}
    })){
      const mon=d.mons[id];
      for(const [key,lv] of Object.entries(levels)){
        mon.moves=mon.moves.filter(([,i])=>i!==index[key]);
        if(lv)mon.moves.push([lv,index[key]]);
      }
      mon.moves.sort((a,b)=>a[0]-b[0]);
    }
    d.weather.psyche={psychic:1.1};
    // 单组数值适用于全部阶级。这批首领的异色系数均与第五阶相同。
    const updates={
      717:{"knobs":[[6,0.58]],"wx":null},
      718:{"knobs":[[6,1.54]],"wx":null},
      719:{"knobs":[[6,1.92]],"wx":null},
      720:{"knobs":[[11.34,1.61]],"wx":null},
      71501:{"knobs":[[3,0.96],[3,0.95],[3,0.945],[3,0.935],[3,0.925]],"wx":"psyche","weatherDamage":{"psychic":1.1,"flying":0.75,"fairy":0.75}},
      71502:{"knobs":[[3.5999999999999996,0.925],[3.5999999999999996,0.91],[3.5999999999999996,0.9],[3.5999999999999996,0.885],[3.5999999999999996,0.87]],"wx":"psyche","weatherDamage":{"psychic":1.1,"bug":0.75,"ghost":0.75}},
      72001:{"knobs":[[6,1.19]],"wx":null},
      73801:{"knobs":[[3.9000000000000004,0.89]],"wx":"breeze","weatherDamage":{"ice":0.75,"bug":0.75}},
      73811:{"knobs":[[4.199999999999999,0.875]],"wx":"breeze","weatherDamage":{"ice":0.75,"bug":0.75}},
      73821:{"knobs":[[3.9000000000000004,0.64]],"wx":"storm","weatherDamage":{"water":1.1,"fire":0.9,"grass":0.75}},
      73831:{"knobs":[[3.5999999999999996,0.55]],"wx":"sun","weatherDamage":{"fire":1.1,"water":0.5}},
      73841:{"knobs":[[3.5999999999999996,0.615]],"wx":"gale","weatherDamage":{"flying":1.1,"ice":0.5,"rock":0.75}},
      77191:{"knobs":[[4.5,1.225]],"wx":"sand","weatherDamage":{"steel":0.5}}
    };
    for(const z of d.zones){
      const patch=updates[z.id];
      if(!patch)continue;
      z.wx=patch.wx;
      if(patch.weatherDamage)z.weatherDamage=patch.weatherDamage;
      z.knobs[z.id]=Array.from({length:5},(_,i)=>patch.knobs[i]||patch.knobs[0]);
      d.chroma.knobs[z.id]=z.knobs[z.id][4];
    }
  }

  function applyElite354(d) {
    d.rev354=true;
    d.chroma.boost=.15;
    // 每行是普通各阶伤害倍率（相同则只列一项）和异色相对Ⅴ阶的系数。生命倍率沿用上一版。
    const rates={
      144:[1.4,0.884],
      145:[0.955,0.789],
      146:[0.909,0.941],
      150:[0.559,0.929],
      151:[1,0.898],
      243:[1.5,0.868],
      244:[[0.932,0.932,0.894,0.932,0.932],0.788],
      245:[0.914,0.861],
      249:[1,0.912],
      250:[1.395,0.882],
      251:[1.371,0.905],
      377:[[0.984,0.984,0.984,0.984,1.097],0.72],
      378:[[1.1,1.1,1.074,1.1,1.1],0.753],
      379:[[1.155,1.19,1.15,1.2,1.29],0.817],
      380:[[0.956,0.937,0.917,0.947,0.937],0.849],
      381:[[0.923,0.923,0.904,0.913,0.885],0.86],
      382:[[0.75,0.77,0.749,0.77,0.723],0.9],
      383:[1,0.812],
      384:[[0.904,0.894,0.923,0.875,0.885],0.839],
      385:[[1.05,1.04,1.04,1.031,1.031],0.919],
      386:[0.895,0.812],
      480:[1.942,1.145],
      481:[[1.66,1.66,1.64,1.63,2.04],0.942],
      482:[1.355,0.886],
      483:[0.455,1.01],
      484:[0.51,1.173],
      485:[[0.965,0.965,0.946,0.946,0.928],0.764],
      486:[1.06,0.809],
      487:[[1.46,1.46,1.349,1.46,1.46],0.777],
      488:[[1.35,1.35,1.35,1.35,1.5],0.904],
      491:[[1.451,1.441,1.422,1.413,1.498],0.955],
      492:[[2.47,2.46,2.45,2.44,2.43],0.898],
      494:[[0.937,0.937,0.928,0.928,0.918],0.868],
      638:[[1.626,1.635,1.548,1.607,1.597],0.977],
      639:[[0.947,0.937,0.937,0.928,0.918],0.596],
      640:[[1.614,1.605,1.605,1.596,1.577],0.905],
      641:[0.974,0.824],
      642:[[0.991,0.973,0.973,0.964,0.955],0.817],
      643:[[0.578,0.559,0.55,0.55,0.541],0.85],
      644:[[0.658,0.663,0.663,0.654,0.73],0.824],
      645:[[1.076,1.084,1.132,1.017,0.991],0.974],
      646:[[0.913,0.903,0.861,0.903,0.903],0.809],
      647:[[1.241,1.3,1.222,1.28,1.26],0.952],
      648:[1.185,0.919],
      649:[2.004,0.895],
      716:[0.942,0.796],
      717:[0.546,0.755],
      718:[[1.452,1.54,1.471,1.54,1.54],0.677],
      719:[1.855,0.736],
      720:[1.464,0.714],
      721:[0.899,0.767],
      38601:[1.974,1.018],
      38602:[2.033,0.789],
      38603:[1.345,0.909],
      48701:[1.06,0.942],
      49201:[[2.03,2.07,2,2,1.96],0.946],
      64101:[[1.102,1.134,1.087,1.125,1.105],0.801],
      64201:[0.918,0.907],
      64501:[[1.153,1.16,1.147,1.13,1.09],0.587],
      64601:[0.665,0.804],
      64602:[[0.634,0.615,0.625,0.597,0.597],0.827],
      64801:[[1.288,1.278,1.278,1.259,1.382],0.878],
      71501:[[0.913,0.904,0.899,0.89,0.88],0.858],
      71502:[[0.885,0.87,0.861,0.846,0.832],0.869],
      72001:[1.098,0.725],
      73801:[0.838,0.863],
      73811:[0.85,0.83],
      73821:[0.609,0.86],
      73831:[0.526,0.848],
      73841:[0.594,0.836],
      77191:[1.177,0.854],
    };
    for(const z of d.zones)for(const [id,tiers] of Object.entries(z.knobs)){
      const [power,extra]=rates[id];
      z.knobs[id]=tiers.map(([hp],i)=>[hp,Array.isArray(power)?power[i]:power]);
      d.chroma.knobs[id]=[d.chroma.knobs[id][0],z.knobs[id][4][1]*extra];
    }
    for(const drive of d.drives){
      drive.bonus=d.chroma.knobs[drive.chromaOf].slice();
      d.chroma.knobs[drive.id]=drive.bonus;
    }
  }

  function applyElite41(d) {
    d.rev41=true;
    d.posters=[[71501,71502],[73801,73811],[73821,73831,73841],[77191]];
    d.mons[184].stats[1]=90;
    d.mons[308].stats[1]=100;
    d.mons[660].stats[1]=95;
    d.mons[289].stats=[150,100,100,60,65,60];
    const index=d.moveIndex;
    for(const [key,p] of Object.entries({'heat-crash':80,'crush-grip':120,geomancy:130}))
      Object.assign(d.moves[index[key]],{p,acc:(100-20*(p-40)/110)/100});
    d.zones.find(z=>z.id===716).burst=index.geomancy;
    for(const key of ['hex','venoshock','facade','brine','wake-up-slap','smelling-salts','eruption','water-spout','crush-grip','flail','reversal'])
      d.moves[index[key]].condition=key;
    d.moves[index['wake-up-slap']].cure=3;
    d.moves[index['smelling-salts']].cure=5;
    // 仅覆盖有变化的升级招式，保留同等级招式顺序和禁用索引。
    const learn={
      6:[[1,27],[5,28],[12,30],[16,32],[20,34],[25,36],[30,37],[34,38],[44,472],[50,42],[55,539],[65,39],[70,43],[74,40],[85,41]],
      168:[[1,308],[5,78],[10,217],[15,484],[19,7],[23,69],[28,287],[33,10],[37,235],[41,62],[46,486],[51,36],[55,240],[59,223],[64,239],[69,25],[85,167]],
      181:[[1,1],[6,123],[11,125],[15,138],[19,133],[24,134],[29,135],[33,16],[37,132],[42,199],[47,384],[51,249],[55,348],[60,439],[65,139],[69,190],[73,423],[78,142],[85,143],[92,404]],
      184:[[1,45],[6,145],[10,1],[14,52],[19,115],[24,185],[28,324],[32,54],[37,495],[42,214],[46,162],[50,16],[65,21],[85,164]],
      208:[[1,373],[6,1],[10,374],[14,314],[19,30],[24,159],[28,153],[32,148],[37,316],[42,150],[46,317],[50,462],[55,107],[60,115],[64,102],[68,154],[73,141],[78,318],[85,21],[89,461],[93,447],[97,269]],
      229:[[1,28],[8,366],[15,33],[20,197],[24,500],[28,34],[33,519],[38,502],[42,469],[46,369],[51,208],[56,461],[65,39],[69,40],[85,41]],
      248:[[1,1],[5,374],[10,197],[15,48],[19,416],[23,159],[28,160],[33,161],[37,148],[41,297],[46,316],[51,150],[55,102],[59,317],[64,152],[68,503],[72,443],[77,440],[82,154],[86,318],[90,168],[94,461],[97,447],[100,269]],
      254:[[1,169],[5,537],[9,226],[15,8],[20,82],[24,84],[28,307],[33,17],[38,115],[42,306],[46,301],[51,146],[56,87],[63,23],[70,248]],
      257:[[1,27],[5,28],[10,33],[15,130],[19,104],[23,34],[28,258],[33,105],[37,37],[42,204],[47,298],[51,38],[55,324],[60,396],[65,270],[69,510],[73,40],[85,41],[88,271],[92,224],[96,263],[100,399]],
      306:[[1,1],[5,159],[9,32],[14,314],[19,56],[24,316],[28,462],[33,317],[40,16],[60,141],[65,318],[72,322],[85,21],[90,497]],
      308:[[1,65],[6,169],[11,256],[15,258],[20,411],[25,70],[30,238],[39,270],[45,404],[50,405],[55,138],[59,552],[79,399]],
      310:[[1,1],[5,125],[13,137],[18,133],[22,132],[26,135],[31,48],[36,384],[40,439],[46,269],[56,142]],
      373:[[1,264],[6,28],[10,48],[14,30],[19,449],[24,56],[28,102],[33,472],[39,238],[50,99],[55,38],[65,461],[75,90],[85,21]],
      445:[[1,160],[6,1],[11,448],[15,30],[19,449],[24,148],[29,48],[33,150],[38,470],[43,102],[47,37],[51,472],[56,152],[62,301],[66,154],[72,16],[77,269],[82,471],[87,90]],
      448:[[1,127],[8,32],[15,572],[20,256],[25,258],[30,298],[34,60],[39,392],[43,369],[48,192],[52,423],[56,270],[61,272],[66,473],[70,141],[85,263],[90,586]],
      475:[[1,182],[6,65],[11,273],[15,70],[16,185],[19,270],[20,8],[24,256],[29,258],[30,190],[33,105],[37,37],[38,239],[42,475],[46,298],[50,307],[54,238],[58,295],[62,263],[68,248]],
      498:[[1,1],[7,28],[15,33],[20,366],[24,145],[29,16],[34,608],[38,404],[42,84],[51,497],[71,271]],
      499:[[1,1],[7,28],[12,516],[17,33],[21,256],[25,258],[30,366],[35,145],[39,16],[43,298],[48,404],[53,608],[57,84],[61,497],[76,271],[85,263]],
      500:[[1,1],[7,28],[11,516],[16,33],[21,256],[25,258],[29,366],[34,145],[39,16],[43,298],[47,404],[52,545],[57,608],[61,84],[65,497],[78,271],[85,263]],
      505:[[1,1],[6,48],[15,101],[20,102],[25,273],[29,199],[33,103],[38,397],[43,300],[85,21]],
      516:[[1,27],[7,365],[12,45],[16,36],[20,48],[25,254],[30,357],[34,338],[43,102],[48,255],[65,57]],
      655:[[1,27],[5,28],[15,172],[20,34],[24,70],[30,469],[35,207],[40,330],[44,558],[48,479],[53,38],[58,208],[62,202],[66,239],[70,370],[74,40],[85,295],[89,41]],
      660:[[1,159],[5,1],[10,179],[15,161],[19,411],[23,378],[28,101],[33,130],[37,148],[41,152],[46,324],[51,16],[55,103],[65,154],[70,417],[85,398]],
      676:[[1,1],[12,56],[22,48],[35,16],[42,240],[85,21]],
      716:[[1,1],[10,344],[15,185],[20,248],[30,190],[35,617],[45,214],[50,16],[60,193],[65,651],[85,440],[89,167],[93,263],[98,90]],
      70061:[[1,27],[5,28],[12,30],[17,32],[22,33],[26,34],[30,36],[35,269],[40,37],[44,38],[48,472],[55,539],[60,42],[65,39],[69,471],[73,43],[78,40],[85,271],[89,90],[94,41]],
      70062:[[1,27],[6,28],[12,30],[16,32],[21,34],[26,36],[30,37],[34,38],[50,42],[55,539],[65,39],[69,43],[73,40],[85,41]],
      71811:[[1,1],[6,123],[10,125],[15,138],[20,133],[24,134],[28,135],[33,16],[38,132],[42,199],[46,30],[51,384],[56,249],[60,348],[64,439],[69,139],[73,190],[77,423],[82,142],[87,143],[92,404]],
      72081:[[1,373],[6,1],[10,374],[15,314],[20,30],[24,159],[28,153],[33,148],[38,316],[42,150],[46,317],[51,462],[56,107],[60,115],[64,102],[69,154],[74,141],[78,318],[85,21],[89,461],[93,447],[97,269]],
      72291:[[1,28],[8,366],[15,197],[19,500],[23,34],[28,519],[33,469],[37,369],[45,208],[56,461],[65,39],[70,40],[85,41]],
      72481:[[1,1],[5,374],[10,197],[15,48],[19,416],[23,159],[28,161],[33,160],[37,148],[42,297],[47,316],[51,150],[55,102],[60,317],[65,152],[69,503],[73,443],[78,440],[83,154],[87,318],[91,168],[94,461],[97,447],[100,269]],
      72541:[[1,169],[6,537],[11,226],[15,8],[20,82],[25,84],[29,307],[33,17],[38,115],[43,306],[47,301],[51,146],[56,423],[61,87],[65,23],[70,248],[83,525]],
      72571:[[1,27],[5,28],[10,33],[15,130],[19,104],[23,258],[28,105],[33,37],[37,204],[41,38],[46,298],[50,324],[54,396],[59,270],[64,510],[68,40],[85,41],[88,271],[92,224],[96,263],[100,399]],
      73061:[[1,1],[6,159],[10,32],[14,314],[19,56],[24,316],[28,462],[32,317],[40,16],[60,141],[65,318],[72,322],[85,21],[90,497]],
      73081:[[1,65],[6,169],[11,256],[15,258],[20,411],[25,70],[30,238],[39,270],[45,404],[50,405],[55,138],[59,552],[79,399]],
      73101:[[1,1],[5,125],[13,137],[18,133],[22,132],[26,135],[31,48],[36,384],[40,439],[46,269],[56,142]],
      73731:[[0,99],[4,264],[8,28],[13,48],[18,30],[22,449],[26,56],[31,102],[36,472],[40,238],[55,38],[65,461],[75,90],[85,21]],
      73831:[[1,161],[6,420],[10,441],[15,158],[20,37],[40,154],[60,417],[66,608],[72,40],[85,22],[89,568],[93,480]],
      74451:[[1,160],[6,1],[10,448],[14,30],[19,449],[24,148],[28,48],[32,150],[37,470],[41,102],[45,37],[50,472],[55,152],[62,301],[66,154],[72,16],[77,269],[82,471],[86,90]],
      74481:[[1,127],[8,32],[15,572],[19,256],[23,258],[30,298],[35,60],[39,392],[43,369],[48,192],[53,423],[58,270],[62,272],[66,473],[71,141],[85,586],[89,263]],
      74751:[[1,182],[6,65],[11,273],[16,185],[20,244],[25,146],[30,70],[34,270],[38,256],[43,258],[48,8],[50,307],[52,105],[56,390],[61,37],[66,190],[70,298],[74,238],[79,263],[85,248]]
    };
    for(const [id,moves] of Object.entries(learn))d.mons[id].moves=moves;
    // Ⅰ至Ⅴ阶各一对生命与伤害倍率，最后一对乘到Ⅴ阶得到异色参数。
    const rates={
      144:[[2.322,0.952],[1.906,1.243],[1.763,1.499],[1.613,1.738],[1.452,1.92],[0.843,0.778]],
      145:[[1.719,0.867],[1.523,1.051],[1.354,1.263],[1.086,1.598],[0.998,1.67],[0.894,0.742]],
      146:[[2.565,0.654],[2.303,0.789],[1.889,1.09],[1.873,1.114],[1.579,1.291],[0.813,0.821]],
      150:[[1.061,1.206],[0.981,1.416],[0.922,1.328],[0.811,1.506],[0.718,1.63],[0.792,0.861]],
      151:[[1.119,1.643],[0.934,2.187],[0.885,2.341],[0.795,2.544],[0.716,2.561],[0.842,0.805]],
      243:[[1.609,1.767],[1.546,1.902],[1.403,2.313],[1.311,2.555],[1.141,2.811],[0.832,0.798]],
      244:[[1.471,1.234],[1.323,1.525],[1.153,1.919],[1.044,2.252],[0.971,2.275],[0.839,0.753]],
      245:[[1.003,1.334],[0.872,1.722],[0.777,2.133],[0.587,3.025],[0.614,2.749],[0.836,0.772]],
      249:[[0.93,1.315],[0.829,1.561],[0.808,1.762],[0.654,2.223],[0.579,2.474],[0.816,0.808]],
      250:[[3.004,0.898],[2.481,1.205],[2.269,1.536],[2.03,1.712],[1.804,1.854],[0.83,0.809]],
      251:[[1.581,1.33],[1.413,1.559],[1.292,1.888],[1.155,2.263],[1.03,2.458],[0.815,0.815]],
      377:[[1.329,1.419],[1.139,1.888],[1.041,2.315],[0.963,2.524],[0.861,2.6],[0.787,0.859]],
      378:[[1.734,1.075],[1.412,1.776],[1.278,2.138],[1.148,2.298],[1.046,2.338],[0.806,0.829]],
      379:[[1.124,2.251],[1.06,2.563],[0.963,3.038],[0.834,3.433],[0.783,3.465],[0.801,0.824]],
      380:[[1.416,1.078],[1.299,1.276],[1.015,1.808],[0.927,1.97],[0.839,2.018],[0.909,0.734]],
      381:[[1.255,1.217],[1.134,1.422],[1.026,1.77],[0.927,1.936],[0.838,2.026],[0.78,0.86]],
      382:[[1.294,0.799],[1.199,0.914],[1.084,1.117],[1.02,1.254],[0.905,1.334],[0.811,0.826]],
      383:[[1.601,0.744],[1.494,0.861],[1.325,0.966],[1.189,0.984],[1.03,1.136],[0.866,0.769]],
      384:[[1.963,0.749],[1.821,0.881],[1.63,0.993],[1.54,1.09],[1.28,1.253],[0.82,0.819]],
      385:[[1.473,1.386],[1.303,1.733],[1.136,2.098],[1.048,2.152],[0.871,2.53],[0.889,0.773]],
      386:[[3.209,1.151],[2.886,1.442],[2.574,1.867],[2.297,2.216],[2.07,2.596],[0.822,0.789]],
      480:[[1.037,3.14],[0.926,3.863],[0.802,4.574],[0.75,4.55],[0.673,4.756],[0.795,0.874]],
      481:[[1.154,2.935],[1.035,3.523],[0.927,3.871],[0.844,4.106],[0.745,4.402],[0.843,0.795]],
      482:[[1.634,2.013],[1.57,2.346],[1.417,2.876],[1.294,3.1],[1.157,3.18],[0.826,0.838]],
      483:[[1.191,0.515],[0.969,0.686],[0.933,0.701],[0.844,0.744],[0.766,0.766],[0.802,0.811]],
      484:[[1.057,0.665],[0.881,0.829],[0.783,0.972],[0.72,1.017],[0.64,1.075],[0.777,0.864]],
      485:[[1.775,1.206],[1.714,1.39],[1.527,1.621],[1.465,1.665],[1.264,1.827],[0.801,0.836]],
      486:[[1.112,0.617],[0.999,0.773],[0.901,0.984],[0.839,1.157],[0.767,1.164],[0.82,0.796]],
      487:[[0.907,0.712],[0.783,0.898],[0.753,1.074],[0.628,1.283],[0.59,1.304],[0.822,0.808]],
      488:[[0.833,2.352],[0.747,2.843],[0.611,3.714],[0.548,4.082],[0.483,4.595],[0.848,0.796]],
      491:[[1.873,1.845],[1.649,2.226],[1.475,2.705],[1.223,3.318],[1.116,3.486],[0.792,0.846]],
      492:[[1.487,3.198],[1.317,3.967],[1.19,4.111],[1.046,4.634],[1.016,4.861],[0.784,0.842]],
      494:[[1.244,1.008],[1.102,1.275],[0.983,1.686],[0.963,1.645],[0.846,1.761],[0.779,0.834]],
      638:[[2.086,1.104],[1.984,1.462],[1.833,1.756],[1.483,2.101],[1.417,2.059],[0.756,0.865]],
      639:[[1.736,1.006],[1.54,1.187],[1.369,1.496],[1.224,1.691],[1.064,1.853],[0.835,0.794]],
      640:[[3.235,1.632],[2.866,1.952],[2.619,2.349],[2.323,2.686],[2.053,2.682],[0.801,0.831]],
      641:[[2.044,0.977],[1.831,1.17],[1.805,1.31],[1.501,1.615],[1.42,1.674],[0.799,0.835]],
      642:[[1.894,0.918],[1.802,1.103],[1.623,1.347],[1.424,1.496],[1.3,1.553],[0.799,0.825]],
      643:[[1.164,0.68],[1.036,0.818],[0.936,0.999],[0.837,1.084],[0.726,1.107],[0.912,0.699]],
      644:[[1.07,0.734],[0.952,0.9],[0.88,1.097],[0.744,1.392],[0.658,1.509],[0.772,0.871]],
      645:[[3.311,0.613],[2.958,0.734],[2.579,0.892],[2.465,0.952],[2.097,1.077],[0.782,0.88]],
      646:[[0.933,1.13],[0.865,1.243],[0.78,1.519],[0.664,1.889],[0.596,2.093],[0.84,0.792]],
      647:[[1.448,1.494],[1.304,1.84],[1.175,2.087],[1.085,2.372],[0.913,2.758],[0.794,0.841]],
      648:[[1.13,1.268],[1.064,1.44],[0.942,1.759],[0.854,1.94],[0.771,2.114],[0.868,0.759]],
      649:[[4.199,0.925],[3.285,1.281],[3.451,1.344],[2.691,1.756],[2.721,1.678],[0.807,0.809]],
      716:[[1.12,1.021],[0.991,1.28],[0.864,1.595],[0.786,1.747],[0.741,1.804],[0.8,0.849]],
      717:[[1.206,0.795],[1.084,0.965],[0.947,1.262],[0.857,1.41],[0.801,1.462],[0.835,0.799]],
      718:[[2.304,0.858],[2.019,1.321],[1.931,1.45],[1.546,1.856],[1.507,1.784],[0.766,0.891]],
      719:[[2.077,1.372],[1.85,1.639],[1.68,2.018],[1.579,2.25],[1.383,2.492],[0.813,0.83]],
      720:[[4.021,1.149],[3.367,1.457],[3.03,1.776],[2.732,2.032],[2.399,2.217],[0.825,0.823]],
      721:[[1.106,1.252],[0.993,1.531],[0.843,1.957],[0.819,2.105],[0.747,2.236],[0.807,0.824]],
      38601:[[7.803,0.829],[6.681,1.031],[6.277,1.228],[5.742,1.418],[4.619,1.593],[0.864,0.765]],
      38602:[[1.098,2.506],[0.977,2.935],[0.884,3.65],[0.801,4.059],[0.709,4.142],[0.784,1.244]],
      38603:[[1.909,1.938],[1.705,2.333],[1.529,2.813],[1.37,3.081],[1.218,3.311],[0.793,1.14]],
      48701:[[1.056,0.584],[0.921,0.74],[0.883,0.88],[0.739,1.13],[0.664,1.208],[0.893,0.757]],
      49201:[[2.193,1.689],[1.956,2.087],[1.863,2.356],[1.554,2.61],[1.364,2.816],[0.812,0.816]],
      64101:[[1.908,1.009],[1.686,1.23],[1.566,1.45],[1.37,1.673],[1.194,1.868],[0.869,0.77]],
      64201:[[2.162,0.66],[1.816,0.827],[1.609,1.004],[1.434,1.182],[1.263,1.265],[0.777,0.877]],
      64501:[[4.003,0.4],[3.268,0.527],[2.92,0.638],[2.66,0.729],[2.36,0.784],[0.795,0.859]],
      64601:[[0.925,0.966],[0.814,1.178],[0.76,1.387],[0.657,1.666],[0.599,1.724],[0.812,0.813]],
      64602:[[1.477,0.374],[1.09,0.556],[0.953,0.723],[0.861,0.857],[0.874,0.813],[0.799,0.825]],
      64801:[[1.534,1.378],[1.373,1.648],[1.226,2.063],[1.076,2.363],[0.973,2.449],[0.816,0.82]],
      64901:[[4.199,0.925],[3.285,1.281],[3.451,1.344],[2.691,1.756],[2.721,1.678],[0.807,0.429]],
      64902:[[4.199,0.925],[3.285,1.281],[3.451,1.344],[2.691,1.756],[2.721,1.678],[0.807,0.809]],
      64903:[[4.199,0.925],[3.285,1.281],[3.451,1.344],[2.691,1.756],[2.721,1.678],[0.807,0.809]],
      64904:[[4.199,0.925],[3.285,1.281],[3.451,1.344],[2.691,1.756],[2.721,1.678],[0.807,0.809]],
      71501:[[1.011,0.864],[0.907,1.041],[0.819,1.269],[0.728,1.464],[0.641,1.612],[0.785,0.846]],
      71502:[[1.961,0.553],[1.746,0.663],[1.552,0.77],[1.38,0.822],[1.235,0.859],[0.782,0.858]],
      72001:[[2.581,0.74],[2.43,0.85],[2.212,1.032],[1.979,1.135],[1.839,1.181],[0.799,0.887]],
      73801:[[1.086,0.728],[0.959,0.91],[0.862,1.101],[0.754,1.279],[0.671,1.38],[0.779,0.866]],
      73811:[[1.522,0.533],[1.356,0.657],[1.222,0.869],[1.081,1.025],[0.974,1.121],[0.786,0.855]],
      73821:[[1.449,0.486],[1.304,0.572],[1.152,0.706],[1.026,0.797],[0.914,0.859],[0.793,0.837]],
      73831:[[1.563,0.393],[1.38,0.474],[1.233,0.584],[1.089,0.675],[0.966,0.721],[0.789,0.859]],
      73841:[[1.295,0.554],[1.163,0.648],[1.05,0.778],[0.937,0.916],[0.84,1.003],[0.78,0.851]],
      77191:[[1.967,0.777],[1.761,0.934],[1.582,1.1],[1.412,1.264],[1.272,1.364],[0.786,0.834]]
    };
    for(const z of d.zones)for(const id of Object.keys(z.knobs)){
      const row=rates[id];
      const tiers=row.slice(0,5).map(([hp,power])=>[2.7*hp,power]);
      z.knobs[id]=tiers;
      d.chroma.knobs[id]=tiers[4].map((v,i)=>v*row[5][i]);
    }
    for(const drive of d.drives){
      const row=rates[drive.id];
      drive.bonus=[2.7*row[4][0]*row[5][0],row[4][1]*row[5][1]];
      d.chroma.knobs[drive.id]=drive.bonus;
    }
  }

  function eliteRulesFor(c) {
    const d=eliteRules(c.modern,c.learn252,c.directChroma,c.teamRage,c.rev332,c.megaChroma,c.rev354,c.rev41);
    d.splitGod=!!c.splitGod;
    return d;
  }

  function eliteRules(modern,learn252=false,directChroma=false,teamRage=false,rev332=false,megaChroma=false,rev354=false,rev41=false) {
    const d=readEliteData();
    if (!modern) return d;
    const update={"mon":{"name":"阿尔宙斯 (妖精)","types":["fairy"],"stats":[120,120,120,120,120,120],"lg":true,"sp":493,"root":493,"reg":"sinnoh","rank":["fairy:3"],"moves":[[1,257],[15,215],[19,101],[23,93],[28,158],[33,213],[50,443],[70,295],[90,682]]},"move":{"type":"fairy","phys":false,"p":100,"acc":0.890909090909091},"drives":[{"id":64901,"reg":"unova","chromaOf":649,"bonus":[5.136,2.16]},{"id":64902,"reg":"unova","chromaOf":649,"bonus":[5.136,2.16]},{"id":64903,"reg":"unova","chromaOf":649,"bonus":[5.136,2.16]},{"id":64904,"reg":"unova","chromaOf":649,"bonus":[5.136,2.16]}]};
    d.modern=true; d.directChroma=directChroma; d.teamRage=teamRage;
    d.electricImmune=teamRage; // 只有校验同时通过的新版怒气和麻痹规则才启用。
    d.mons[49317]=update.mon;
    if(learn252){
      d.learn252=true;
      for(const [id,moves] of Object.entries(FORM_MOVES_252))d.mons[id].moves=moves;
    }
    d.moveIndex["judgment-fairy"]=d.moves.push(update.move)-1;
    d.drives=update.drives;
    for(const z of d.drives) d.chroma.knobs[z.id]=z.bonus;
    if(rev332)applyElite332(d);
    if(rev332&&megaChroma){
      d.megaChroma=true;
      // 异色原先与普通Ⅴ阶共用数组，单独创建倍率，避免污染普通战。
      const rates={71501:.965,71502:.97,73801:.97,73811:.98,73821:.96,73831:.96,73841:.96,77191:.96};
      for(const [id,rate] of Object.entries(rates)){
        const [hp,power]=d.chroma.knobs[id];
        d.chroma.knobs[id]=[hp*.8,power*rate];
      }
      if(rev354)applyElite354(d);
      if(rev41)applyElite41(d);
    }
    return d;
  }

  try { loadCfg(); } catch { /* 使用默认显示偏好。 */ }
  const launcherStyle = document.createElement('style');
  launcherStyle.textContent = launcherCSS;
  document.head.append(launcherStyle);
  window.addEventListener('resize',applyBox);
  document.addEventListener('visibilitychange',tick);
  window.PCG_MEGA = {
    VERSION,
    state() {
      const snapshot = readSnapshot();
      if (!snapshot.save) return null;
      const path = bundlePath();
      const c=clientState(path,snapshot.save),scene=c.prediction?sceneConditions():null,now=Date.now();
      const rows=buildRows(snapshot.save,path,scene);
      adviseFarm(rows,snapshot.save,displayPhase(now,scene),now,scene,c);
      return rows;
    },
    compatibility() {
      const c=clientState(bundlePath(),readSnapshot().save);
      return {build:c.path?.split('.')[1]||'',mode:c.mode,prediction:c.prediction,elite:c.elite,weekly:!!c.elite&&c.weekly!==false,
        sources:{chapter:!!(c.prediction&&c.ch),wild:!!(c.prediction&&c.wild),spot:!!(c.prediction&&c.spot),geodes:!!(c.prediction&&c.geodes)},
        routes:!!c.prediction&&routesOk(c),matched:[...(c.matched||[])],changed:[...(c.changed||[])]};
    },
    refresh() { clientFor(bundlePath(),true); render(true); return true; },
    config() { return {...CFG,fold:{...CFG.fold}}; }
  };
  mountPanel();
  fab();
  window.setInterval(tick,2500);
})();
