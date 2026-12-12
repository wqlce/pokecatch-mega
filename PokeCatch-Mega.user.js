// ==UserScript==
// @name         PokeCatch Mega 石预测
// @namespace    pcg-mega
// @version      1.13.1
// @description  查看普通和闪光 Mega 石的获取条件与剩余次数。可选自动团战、野外用果、隐藏点组队和挂机记录。
// @match        *://pokecatch-online.app/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

(() => {
  "use strict";
  // 沿用安装标识、面板入口和配置键，避免升级后出现两个面板或丢失偏好。
  if (window.PCG_MEGA != null) return;
  const VERSION = '1.13.1';
  const CFG_KEY = "pcgMegaCfgV1";
  const CAP = 50_000;
  var GAME_BUILDS = {
    '/bundle/app.221fb9ce33.js': 'v0.6.23',
    '/bundle/app.95e43dca13.js': 'v0.6.231'
  };
  var KALOS_CHAMPION = 100;
  var SPOT_GAP = 15;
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
    day:'白天', night:'夜晚', sun:'晴天', fog:'雾', rain:'雨天',
    gale:'大风', storm:'雷雨', snow:'下雪', blizzard:'暴风雪'
  });

  // 以下为 0.6.23 / 0.6.231 客户端的章节、路段、图鉴编号和判定条件。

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
    {"kind":"random","key":"alakazite","name":"胡地进化石","src":"天空玩法的随机奖励"}
  ];

  var SPOT_CHAPTER = { gengarite:4, ampharosite:19, medichamite:38, cameruptite:34, banettite:38, galladite:51 };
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
    var text = 'mraid:' + key + '|' + slot;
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

  function raidOpen(key, slot) {
    var streak = 0;
    while (streak < 16 && raidChance(key, slot - streak) < RAID_SLOT_CHANCE) streak++;
    return streak % 2 === 1;
  }

  function raidWindow(key, hour) {
    for (var slot = hour; slot < hour + RAID_LOOKAHEAD; slot++) {
      if (raidOpen(key, slot)) return { open: slot === hour, start: slot * RAID_SLOT_MS, end: (slot + 1) * RAID_SLOT_MS };
    }
    return null;
  }

  function raidTimeRange(window) {
    var day = RAID_DATE.format(window.start);
    var endDay = RAID_DATE.format(window.end);
    return day + ' ' + RAID_TIME.format(window.start) + '–' +
      (day === endDay ? '' : endDay + ' ') + RAID_TIME.format(window.end);
  }

  function raidStatus(entry, adv, window) {
    var windowLabel = window ? raidTimeRange(window) : '';
    var target = entry.boss || '该章节的超级首领';
    if (adv.zone && adv.zone.mch === entry.key) {
      return '正在挑战' + target + '，获胜才计数' + (window && window.open ? ' · 本时段 ' + windowLabel : '');
    }
    var timing = !window ? '未来 7 天内未找到团战时段' :
      (window.open ? '本团战时段 ' : '下一团战时段 ') + windowLabel + '（设备当地时间）';
    var entrance = '开放后，地图选本章节 → 超级团体战 → 挑战';
    return timing + ' · ' + entrance + '，击败' + target + '才计数' +
      (entry.when ? '。需' + CH_W[entry.when] + '，以游戏入口为准' : '。普通章节挂机不会计数');
  }

  // 每个目标维护尚缺的颜色。野外和隐藏点只会给缺少的颜色，团战按首领颜色结算。
  const STANDARD = 1, SPARKLE = 2;
  function missingColors(normal, shiny) {
    return (normal ? 0 : STANDARD) | (shiny ? 0 : SPARKLE);
  }

  function scanChapter(raid, wins, sample, ordinary, rare) {
    const result = {};
    let needed = missingColors(ordinary || raid.shiny, rare);
    const chance = raid.gem ?? 0.03;
    for (let delta = 1; needed && delta <= CAP; ++delta) {
      const beat = wins + delta;
      if (sample("mraid",raid.key,beat-1,1) < chance) {
        const color = raid.shiny || sample("mraid",raid.key,beat-1,0) < 0.1 ? SPARKLE : STANDARD;
        if (needed & color) {
          result[color === STANDARD ? "n" : "s"] = beat;
          needed ^= color;
        }
      }
    }
    return result;
  }

  // 喷火龙 X 和 Y 共用一条计数序列。某颗集齐后，从下一次抽选起排除它。
  function projectPool(source, tag, start, sample, pool, rate) {
    const drops = {};
    let remaining = pool.filter(item => item.need);
    const stop = start + CAP;
    const split = source === "gem";
    for (let step = start; remaining.length && step < stop; ++step) {
      if (sample(source,tag,step,0) >= rate) continue;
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

  function scanWild(rule, battles, sample, normal, shiny) {
    const pool = rule.gems.map(([key]) => ({key, need:missingColors(normal[key],shiny[key])}));
    return projectPool("gem",rule.tag,battles,sample,pool,rule.rate);
  }

  function scanSpot({key}, attempts, sample, normal, shiny) {
    const singleton = [{key, need:missingColors(normal,shiny)}];
    return projectPool("spot",key,attempts,sample,singleton,0.01)[key] || {};
  }

  function clearedKalos(adv) {
    return Number(adv.unlocked) > KALOS_CHAMPION ||
      (Array.isArray(adv.badges) && adv.badges.includes('Maître Kalos'));
  }

  function placeLabel(place) {
    var pair = place.split(':');
    var node = pair.pop();
    var name = PLACE_NAMES[node] || node.replace(/^Routes? ([0-9-]+)$/, '$1号道路');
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

  function battlesToSpot(save, spot) {
    var mega = save.mega || {};
    var last = countValue(mega.qb && mega.qb[spot.key]);
    var current = countValue(save.stats && save.stats.battles);
    if (last === null || current === null || current < last) return 0;
    return Math.max(0, SPOT_GAP - (current - last));
  }

  function setForecast(row, hit, reason, kind) {
    var units = { ch: '场团战胜利', wild: '场有效战斗', spot: '次有效判定' };
    function label(target, owned, pending, override) {
      if (owned) return '已拥有';
      if (pending === true) return '已生成，待拾取';
      if (pending === false) return '拾取后更新';
      if (override) return override;
      if (reason) return '—';
      if (!target) return '往后 ' + CAP.toLocaleString('zh-CN') + ' 次未找到';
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
    const sources = [available, save.pension?.mons, save.mktOut, [save.tradeIn,save.tradeOut]];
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
    const highest = countValue(tower?.top ?? tower?.best?.floor ?? tower?.prev?.floor) ?? 0;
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
    const problem = GAME_BUILDS[bundle] ? (seed ? '' : '存档缺少训练家创建时间或 ID') :
      (bundle ? '当前游戏构建尚未校验（' + bundle.split('.')[1] + '），预测与挂机暂停，请更新脚本' : '等待游戏载入');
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
      const why = invalid(cnt,'团战胜场') || (Number(adv.unlocked ?? -1) < rule.ch ? '对应章节尚未解锁' : '');
      const active = !why && !(ownS && (ownN || rule.shiny));
      const slot = active ? raidWindow(key,hour) : null;
      const forecast = active ? scanChapter(rule,cnt,sample,ownN,ownS) : {};
      return setForecast({
        key,name,where,cnt,ownN,ownS,when:CH_W[when],
        normalSource:rule.shiny ? '精练之塔剧情赠送' : '',
        raidAt:slot?.start ?? null,raidOpen:!!slot?.open,status:active ? raidStatus(rule,adv,slot) : ''
      },forecast,why,'ch');
    }

    function habitat(rule) {
      const {tag,fam,when,gems} = rule;
      const cnt = counter(mega.n,tag);
      const why = invalid(cnt,'野外有效战斗');
      const owned = prop => Object.fromEntries(gems.map(([key]) => [key,flags(key)[prop]]));
      const forecast = why ? {} : scanWild(rule,cnt,sample,owned('ownN'),owned('ownS'));
      const where = rule.at?.map(placeLabel).join(' / ') || '主线野外不限路段，仅击败目标家族计数';
      const wrongArea = route.name && rule.at && !rule.at.some(x => x === at || x === route.name);
      const tip = route.special ? '当前处于特殊玩法，请回主线野外' :
        wrongArea ? '当前路段不计入这颗石头' : unmetCondition(when,route,scene);
      return gems.map(([key,name]) => {
        const colors = flags(key);
        const status = colors.ownN && colors.ownS ? '' : tip;
        return setForecast({key,name,tag,fam,when:CH_W[when],where,cnt,status,...colors},
          forecast[key] || {},why,'wild');
      });
    }

    function hidden(rule) {
      const {key,name,when,team} = rule;
      const {ownN,ownS} = flags(key);
      const cnt = counter(mega.q,key);
      const why = invalid(cnt,'隐藏点判定');
      const pending = GAME_BUILDS[bundle] ? spotPending(mega,key) : null;
      const hints = [];
      if (pending != null) hints.push('返回指定路段拾取，当前隐藏点不会继续判定');
      else if (!ownN || !ownS) {
        hints.push(route.special ? '请回主线指定路段' :
          route.name && rule.at !== at ? '当前路段没有这个隐藏点' : unmetCondition(when,route,scene));
        const absent = team.filter(([id]) => !present.has(id)).map(pair => pair[1]);
        if (Array.isArray(lineup) && absent.length) hints.push('当前冒险队伍缺少' + absent.join('、'));
        const left = battlesToSpot(save,rule);
        if (left) hints.push('距可再次判定还需经历 ' + left + ' 场战斗');
      }
      const forecast = why || pending != null ? {} : scanSpot(rule,cnt,sample,ownN,ownS);
      return setForecast({
        key,name,cnt,ownN,ownS,pending,where:placeLabel(rule.at),spotReady:!why,
        when:CH_W[when],team:team.map(pair=>pair[1]).join(' + '),status:hints.filter(Boolean).join(' · ')
      },forecast,pending == null ? why : '','spot');
    }

    return {
      progress:{unlocked,problem}, ch:CHAPTERS.map(chapter), wild:WILDS.flatMap(habitat),
      spot:SPOTS.map(hidden), other:milestoneProgress(save,mons,gate,flags)
    };
  }

  /* ---------- 自动挂机 ---------- */
  // 候选章节和路段来自同一游戏构建的遭遇表。最终使用地图自己的显示和按钮确认。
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
    "0": {"name":"灰色徽章","steps":[15.4,15.4]},
    "1": {"name":"蓝色徽章","steps":[29.4,29.4]},
    "3": {"name":"彩虹徽章","steps":[23.7,23.7]},
    "4": {"name":"粉红徽章","steps":[28.1,28.1]},
    "7": {"name":"绿色徽章","steps":[26.1,26.1]},
    "15": {"name":"昆虫徽章","steps":[28.1,28.1]},
    "17": {"name":"雾徽章","steps":[29.4,29.4]},
    "20": {"name":"愤怒之湖","steps":[26.4,26.4]},
    "30": {"name":"白银山","steps":[24.7,24.7]},
    "31": {"name":"原石徽章","steps":[26.1,26.1]},
    "32": {"name":"拳头徽章","steps":[23.4,23.4]},
    "36": {"name":"平衡徽章","steps":[28.8,28.8]},
    "37": {"name":"羽毛徽章","steps":[31.1,31.1]},
    "38": {"name":"送神山","steps":[34.4,34.4]},
    "41": {"name":"雨滴徽章","steps":[31.4,31.4]},
    "42": {"name":"冠军之路","steps":[21.7,21.7]},
    "49": {"name":"森林徽章","steps":[45.5,45.5]},
    "50": {"name":"遗迹徽章","steps":[31.4,31.4]},
    "52": {"name":"湿地徽章","steps":[46.5,46.5]},
    "83": {"name":"巨人洞窟","steps":[35.2,35.2]},
    "87": {"name":"岩壁徽章","steps":[27.1,27.1]},
    "88": {"name":"战斗徽章","steps":[26.1,26.1]},
    "90": {"name":"电压徽章","steps":[24.4,24.4]},
    "92": {"name":"超能徽章","steps":[32.5,32.5]},
    "94": {"name":"冰山徽章","steps":[23.4,23.4]},
    "95": {"name":"冠军之路","steps":[34.8,34.8]}
  };
  var FARM_TIERS = {
    "1": 2,
    "2": 2,
    "3": 2,
    "4": 2,
    "5": 2,
    "7": 2,
    "8": 2,
    "9": 2,
    "10": 0,
    "11": 1,
    "12": 1,
    "13": 0,
    "14": 1,
    "15": 1,
    "16": 0,
    "17": 1,
    "18": 1,
    "19": 0,
    "20": 1,
    "21": 0,
    "22": 1,
    "23": 0,
    "24": 1,
    "25": 0,
    "27": 0,
    "28": 1,
    "29": 0,
    "30": 1,
    "32": 0,
    "33": 1,
    "35": 0,
    "39": 0,
    "41": 0,
    "42": 1,
    "43": 0,
    "44": 1,
    "46": 0,
    "47": 1,
    "48": 0,
    "50": 0,
    "51": 1,
    "54": 0,
    "55": 1,
    "56": 0,
    "57": 1,
    "60": 0,
    "61": 1,
    "63": 0,
    "64": 1,
    "66": 0,
    "67": 1,
    "69": 0,
    "70": 1,
    "72": 0,
    "73": 1,
    "74": 0,
    "75": 1,
    "77": 0,
    "84": 0,
    "85": 1,
    "95": 0,
    "102": 0,
    "104": 0,
    "105": 1,
    "111": 1,
    "112": 1,
    "113": 2,
    "115": 1,
    "118": 0,
    "119": 1,
    "123": 2,
    "127": 2,
    "128": 1,
    "129": 0,
    "130": 2,
    "133": 1,
    "147": 2,
    "148": 2,
    "149": 2,
    "163": 0,
    "164": 1,
    "165": 0,
    "166": 1,
    "177": 0,
    "178": 1,
    "179": 0,
    "180": 1,
    "181": 2,
    "183": 0,
    "184": 1,
    "185": 1,
    "187": 0,
    "188": 1,
    "190": 0,
    "191": 0,
    "193": 0,
    "195": 1,
    "198": 0,
    "200": 0,
    "202": 1,
    "203": 0,
    "207": 0,
    "209": 0,
    "210": 1,
    "214": 2,
    "215": 0,
    "216": 0,
    "217": 1,
    "218": 0,
    "219": 1,
    "228": 0,
    "229": 2,
    "246": 2,
    "247": 2,
    "248": 2,
    "252": 2,
    "253": 2,
    "254": 2,
    "255": 2,
    "257": 2,
    "258": 2,
    "259": 2,
    "260": 2,
    "261": 0,
    "262": 1,
    "263": 0,
    "264": 1,
    "265": 0,
    "266": 1,
    "267": 1,
    "268": 1,
    "269": 1,
    "270": 0,
    "271": 1,
    "276": 0,
    "277": 1,
    "278": 0,
    "279": 1,
    "280": 1,
    "293": 0,
    "294": 1,
    "295": 1,
    "296": 0,
    "297": 1,
    "299": 0,
    "302": 1,
    "303": 1,
    "304": 0,
    "305": 1,
    "306": 2,
    "307": 0,
    "308": 1,
    "315": 0,
    "318": 0,
    "319": 1,
    "324": 0,
    "327": 0,
    "328": 0,
    "329": 1,
    "330": 1,
    "337": 1,
    "338": 1,
    "339": 0,
    "340": 1,
    "349": 2,
    "352": 1,
    "353": 0,
    "357": 1,
    "396": 0,
    "397": 1,
    "399": 0,
    "400": 1,
    "401": 0,
    "402": 1,
    "412": 0,
    "415": 0,
    "417": 0,
    "420": 1,
    "425": 0,
    "426": 1,
    "427": 0,
    "434": 0,
    "435": 1,
    "443": 2,
    "444": 2,
    "446": 1,
    "451": 0,
    "452": 1,
    "505": 1,
    "527": 0,
    "532": 0,
    "533": 1,
    "538": 1,
    "539": 1,
    "550": 0,
    "561": 0,
    "587": 2,
    "590": 0,
    "591": 1,
    "597": 0,
    "622": 0,
    "631": 1,
    "632": 0,
    "701": 2,
    "702": 2,
    "708": 0,
    "710": 1,
    "71001": 1,
    "71002": 1,
    "71003": 1
  };
  var FARM_POOLS = [
    [16,518868,19,424528,7,56604],
    [19,921053,7,78947],
    [10,194444,11,69444,12,13889,13,194444,14,69444,15,13889,11,122807,12,43860,14,122807,15,43860,1,55556,25,55556],
    [39,483871,27,161290,74,161290,35,129032,4,47538,5,16978],
    [60,130841,16,82636,17,29513,69,82636,70,29513,10,65421,11,23364,12,4673,13,65421,14,23364,15,4673,54,93458,63,55091,64,19675,129,55091,130,19675,11,41318,12,14757,14,41318,15,14757,118,56075,7,34432,8,12297],
    [43,195308,44,69753,60,168675,63,106531,64,38047,54,120482,129,71021,130,25365,48,72289,118,72289,7,44388,8,15853],
    [19,327485,20,116959,23,122807,24,43860,27,122807,28,43860,74,81871,75,29240,35,66667,4,32749,5,11696],
    [29,95076,30,33956,32,95076,33,33956,84,63384,85,22637,102,86022,111,63384,112,22637,129,63384,130,22637,30,64516,33,64516,46,39615,47,14148,118,39615,119,14148,123,43011,127,43011,47,21505,128,21505,113,10753,115,10753,147,7923,148,2830],
    [16,363208,17,129717,18,25943,19,312810,20,111718,7,39623,8,14151,9,2830],
    [19,678670,20,242382,7,55263,8,19737,9,3947],
    [10,194444,11,69444,12,13889,13,194444,14,69444,15,13889,11,122807,12,43860,14,122807,15,43860,1,38889,2,13889,3,2778,25,55556],
    [23,206978,24,73921,187,206978,188,73921,19,124187,20,44352,21,124187,22,44352,190,56180,214,44944],
    [10,120988,11,43210,12,8642,13,120988,14,43210,15,8642,165,109162,166,38986,46,72775,47,25991,191,98765,123,61728,127,61728,11,36387,12,12995,14,36387,15,12995,193,37037,12,24691,15,24691],
    [21,171359,22,61200,56,171359,57,61200,118,128519,119,45900,179,97674,180,34884,181,6977,74,85679,75,30600,22,34884,190,34884,214,34884],
    [95,265487,75,176991,195,176991,55,141593,42,106195,215,106195,246,18584,247,6637,248,1327],
    [215,350877,55,175439,75,175439,95,140351,195,140351,246,12281,247,4386,248,877],
    [215,289855,200,173913,55,144928,75,144928,95,115942,195,115942,246,10145,247,3623,248,725],
    [263,368421,265,315789,261,263158,252,52632],
    [261,372671,263,310559,270,124224,183,74534,129,49689,255,49689,280,18634],
    [278,346154,263,144231,183,134615,261,96154,265,67308,266,24038,267,4808,276,76923,129,57692,258,48077],
    [261,384615,263,230769,183,215385,129,92308,258,76923],
    [41,300000,296,180000,304,180000,63,103158,64,36842,74,80000,299,40000,302,40000,303,40000],
    [278,212551,279,75911,263,106275,264,37955,183,99190,184,35425,261,70850,262,25304,265,67308,266,24038,267,4808,276,56680,277,20243,129,42510,130,15182,279,57692,258,33654,259,12019,260,2404],
    [261,283401,262,101215,263,170040,264,60729,183,158704,184,56680,129,68016,130,24291,258,53846,259,19231,260,3846],
    [263,251525,264,89830,72,100610,73,35932,278,100610,279,35932,129,75457,130,26949,318,75457,319,26949,357,68271,252,35842,253,12801,254,2560,352,51203,349,10070],
    [84,156037,85,55728,177,130031,178,46440,54,104025,55,37152,203,141176,111,86687,112,30960,74,43344,75,15480,25,47059,127,35294,202,35294,214,35294],
    [41,409357,42,146199,302,222222,303,222222],
    [41,192891,42,68890,296,92587,297,33067,304,73298,305,26178,306,5236,74,61725,75,22045,293,58639,294,20942,295,4188,302,83770,303,83770,307,61725,308,22045,339,38578,340,13778,118,23147,119,8267,257,5236],
    [315,205511,265,128230,266,45796,267,9159,396,103247,397,36874,417,112097,427,112097,399,68832,400,24583,412,45026,415,37459,420,29986,267,18683,190,11957,214,7473,446,2989],
    [315,223486,401,112278,402,40099,417,121902,427,121902,268,74852,269,26733,399,74852,400,26733,412,48964,415,40735,420,32609,269,30475,190,13003,214,8127,446,3251],
    [427,263158,54,210526,417,210526,25,157895,35,157895],
    [35,221239,427,221239,54,176991,417,176991,25,132743,425,70796],
    [74,89859,75,32092,228,89859,229,32092,434,121951,77,97561,41,59906,42,21395,54,59906,55,21395,75,81301,111,65041,185,65041,203,48780,402,48780,118,23962,119,8558,129,23962,130,8558],
    [203,229885,400,206897,228,135511,229,48397,74,127042,75,45372,402,137931,75,68966],
    [22,225225,105,225225,115,112112,207,112112,538,112112,539,112112,247,41304,248,14752,505,45045],
    [527,613139,597,108446,95,63608,66,26892,67,9604,104,26892,105,9604,111,36496,337,36496,338,36496,115,17727,303,14599],
    [299,421115,228,95274,229,34026,43,52444,44,18730,133,69988,209,51570,210,18418,561,69988,622,69988,701,69988,587,28470],
    [29,196587,30,70210,32,196587,33,70210,434,114795,435,40998,43,43048,44,15374,228,35874,229,12812,33,44791,538,44791,353,29211,30,22395,296,16502,297,5894,297,22395,702,17527],
    [328,309341,329,110479,50,107539,51,38407,51,145946,218,40493,219,14462,43,38502,44,13751,74,33855,75,12091,75,45946,228,32527,229,11617,425,19915,426,7112,443,13276,444,4742],
    [328,293874,329,104955,330,20991,50,107539,51,38407,51,145946,218,40493,219,14462,43,38502,44,13751,74,33855,75,12091,75,45946,228,32527,229,11617,425,19915,426,7112,443,13276,444,4742],
    [198,301179,590,129520,591,46257,270,46596,271,16641,271,63237,43,44226,44,15795,228,37119,229,13257,451,37119,452,13257,708,50375,60,33170,61,11846,61,45016,550,45016,710,27867,71001,10718,71002,9646,71003,2144],
    [632,362319,74,178255,75,63663,75,201784,324,40134,631,40134,425,24644,426,8801,246,14047,247,5017,248,1003,247,14786,248,5281,532,14786,533,5281,533,20067],
    [327,371394,270,56680,271,20243,271,76923,163,53138,164,18978,43,51366,44,18345,228,43396,229,15498,60,40739,61,14550,61,55288,550,55288,425,26569,426,9489,216,23026,217,8224,217,31250,147,3365,148,1202,149,240,148,3543,149,1265]
  ];

  var RAID_BOSSES = {
    slowbronite: 70801, gyaradosite: 71301, absolite: 73591, abomasite: 74601, pidgeotite: 70181,
    manectite: 73101, altarianite: 73341, glalitite: 73621, sharpedonite: 73191, lucarionite: 74481
  };
  var AUTO = {
    message: '', profile: '', schedule: null, farm: null, forecast: null, openedMap: false, fruitCheck: null,
    manualUntil: 0, retryAt: 0, blocked: new Map(), rain: new Set(), last: '', skip: '', raidDelay: null, berryRetry: 0, fruitNote: ''
  };

  /* ---------- 仅在本机保留最近的挂机事件 ---------- */
  var LOG_PREFIX = 'pcgMegaHistoryV1:', LOG_LIMIT = 300, LOG_PAGE = 8;
  var LOG_TYPES = { all:'全部',target:'目标',stone:'进化石',fruit:'树果',alert:'提醒',session:'统计' };
  var LOG_DATE = new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',
    minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  var JOURNAL = { owner:'', rows:[], open:false, type:'all', page:0, error:'', dirty:true };
  function loadJournal(owner,refresh) {
    if (owner === JOURNAL.owner) {
      if (!refresh || JOURNAL.error) return;
      JOURNAL.dirty = true;
    } else Object.assign(JOURNAL,{owner:owner, rows:[], open:false, type:'all', page:0, error:'', dirty:true});
    if (!owner) return;
    try {
      var list = JSON.parse(localStorage.getItem(LOG_PREFIX + owner) || '[]');
      if (!Array.isArray(list)) throw Error('记录格式异常');
      JOURNAL.rows = list.filter(function (r) {
        return r && Number.isSafeInteger(r.at) && r.at > 0 && r.at < 8640000000000000 &&
          typeof r.text === 'string' && r.text.length <= 240 &&
          Object.prototype.hasOwnProperty.call(LOG_TYPES,r.type) && r.type !== 'all';
      }).slice(0,LOG_LIMIT);
    } catch (e) { JOURNAL.error = '历史读取失败，本页新增记录仅临时保留'; }
  }
  function recordEvent(type,text,at) {
    if (!TRACK.owner || TRACK.owner !== JOURNAL.owner) return;
    JOURNAL.rows.unshift({ type:type, text:text.slice(0,240), at:at });
    if (JOURNAL.rows.length > LOG_LIMIT) JOURNAL.rows.length = LOG_LIMIT;
    JOURNAL.dirty = true;
    if (JOURNAL.error) return;
    try { localStorage.setItem(LOG_PREFIX + JOURNAL.owner,JSON.stringify(JOURNAL.rows)); }
    catch (e) { JOURNAL.error = '历史保存失败，本页新增记录仅临时保留'; }
  }
  // 只记录同一训练家在连续采样期间新增的持有状态，不把存量当成新掉落。
  function recordStones(save,now) {
    var m = save.mega, rows = CACHE.rows;
    if (!m || !rows) { TRACK.owned = null; return; }
    var before = TRACK.owned, after = new Set();
    var continuous = before && now >= TRACK.checked && now - TRACK.checked <= 90000;
    for (var row of rows.ch.concat(rows.wild,rows.spot,rows.other)) {
      for (var color of ['g','s']) {
        if (!ownedTbl(m[color],row.key)) continue;
        var key = color + ':' + row.key;
        if (after.has(key)) continue;
        after.add(key);
        if (continuous && !before.has(key)) {
          recordEvent('stone','新增持有 · ' + (color === 'g' ? '普通' : '闪光') + ' · ' + row.name,now);
        }
      }
    }
    TRACK.checked = now;
    TRACK.owned = after;
  }
  function summarizeTarget(now) {
    var t = TRACK.current;
    if (!t) return;
    if (t.ms >= 60000 || t.hits) {
      var speed = t.ms >= 60000 ? ' · ' + Number((t.hits * 3600000 / t.ms).toFixed(1)) + ' 场/小时' : '';
      recordEvent('session',t.name + ' · ' + (t.raid ? '胜利 ' : t.spot ? '有效判定 ' : '有效战斗 ') + t.hits +
        (t.spot ? ' 次 · ' : ' 场 · ') + Math.floor(t.ms/60000) + ' 分 ' + Math.floor(t.ms/1000)%60 +
        ' 秒' + (t.spot ? speed.replace('场/','次/') : speed),now);
    }
    TRACK.current = null;
    TRACK.active = false;
  }
  function showJournal() {
    if (!bodyEl || !CFG.hud || CFG.folded) return;
    var box = bodyEl.querySelector('[data-journal]');
    if (!box || (!JOURNAL.dirty && box.hasChildNodes())) return;
    JOURNAL.dirty = false;
    box.replaceChildren();
    if (!JOURNAL.owner) { box.textContent = '请先进入游戏，再查看记录。'; return; }
    function append(parent,tag,text,cls) {
      var el = document.createElement(tag);
      if (cls) el.className = cls;
      if (text) el.textContent = text;
      parent.appendChild(el);
      return el;
    }
    function button(parent,title,act) {
      var btn = append(parent,'button',title);
      btn.type = 'button';
      btn.dataset.act = act;
      return btn;
    }
    if (JOURNAL.error) append(box,'div',JOURNAL.error,'log-error');
    if (!JOURNAL.open) return;
    var filters = append(box,'div','','log-tools');
    for (var type of Object.keys(LOG_TYPES)) {
      var filter = button(filters,LOG_TYPES[type],'log-filter');
      filter.dataset.kind = type;
      filter.setAttribute('aria-pressed',String(type === JOURNAL.type));
    }
    var subset = JOURNAL.rows.filter(function (r) { return JOURNAL.type === 'all' || r.type === JOURNAL.type; });
    var pages = Math.max(1,Math.ceil(subset.length/LOG_PAGE));
    JOURNAL.page = Math.min(pages-1,Math.max(0,JOURNAL.page));
    var first = JOURNAL.page * LOG_PAGE;
    for (var r of subset.slice(first,first+LOG_PAGE)) {
      var item = append(box,'div','','log-entry');
      append(item,'time',LOG_DATE.format(r.at));
      append(item,'span',r.text,'log-' + r.type);
    }
    if (!subset.length) append(box,'div','暂无记录','mmeta');
    if (pages > 1) {
      var bar = append(box,'div','','log-tools');
      button(bar,'较新','log-prev').disabled = !JOURNAL.page;
      append(bar,'span',(JOURNAL.page+1) + ' / ' + pages);
      button(bar,'较早','log-next').disabled = JOURNAL.page >= pages-1;
    }
    append(box,'div','本机按训练家保留最近 ' + LOG_LIMIT + ' 条。时间为设备观察时间。','mmeta');
  }

  /* ---------- 实测挂机效率。单独使用现实时间，不参与选图排序。 ---------- */
  var TRACK = { owner:'', current:null, active:false, alert:'', alertKey:'' };
  function resetTracking(owner) {
    TRACK.owner = owner;
    TRACK.owned = null;
    TRACK.blocker = '';
    TRACK.current = null;
    TRACK.active = false;
    TRACK.alert = TRACK.alertKey = '';
    showAlert();
  }

  function observedCount(target,save) {
    return counter(target.raid ? save.mega?.r : target.spot ? save.mega?.q : save.mega?.n,target.key);
  }
  function remainingFor(target) {
    var rows = CACHE.rows;
    if (!rows) return Infinity;
    var list = target.raid ? rows.ch : target.spot ? rows.spot : rows.wild;
    var left = Infinity;
    for (var r of list) {
      if ((target.raid || target.spot ? r.key : r.tag) === target.key && !r.notice && !r.unconfirmed) {
        if (Math.min(r.remN,r.remS) < left) {
          left = Math.min(r.remN,r.remS);
          target.variant = r.remN <= r.remS ? '普通' : '闪光';
        }
      }
    }
    return left;
  }
  function readPoint(t,save,now) {
    var adv = save.adv || {};
    return { at:now, count:observedCount(t,save), runs:countValue(adv.runs), battles:countValue(save.stats?.battles) };
  }
  function trackingHere(t,save,now) {
    var adv = save.adv;
    if (!adv || !classicAdventure() || adv.pending || adv.event || adv.tower || adv.league ||
        document.querySelector('#modal-root.open,#evt-pick.open') || now < AUTO.manualUntil || !validLoops(adv.loops)) return false;
    return t.raid ? adv.zone?.mch === t.key && !adv.loops.length :
      !adv.zone && adv.chapter === t.ch && sameLoops(adv.loops,[t.ch]);
  }
  function trackTarget(plan,save,now) {
    var raid = !!plan.zone;
    var key = raid || plan.spot ? plan.key : plan.tag;
    var id = raid ? 'raid:' + key : plan.spot ? plan.id : 'wild:' + key + ':' + plan.ch;
    var t = TRACK.current;
    if (!t || t.id !== id) {
      summarizeTarget(now);
      t = TRACK.current = { id:id, raid:raid, key:key, name:plan.name, ch:plan.ch, ms:0, hits:0, last:null };
      var where = raid ? CHAPTERS.find(function (e) { return e.key === key; })?.where : chapterName(plan.ch);
      recordEvent('target',(raid ? '团战' : plan.spot ? '隐藏点' : '野外') + ' · ' + plan.name + ' · ' + where +
        (plan.spot && plan.pending == null ? ' · ' + plan.required : ''),now);
    }
    t.spot = !!plan.spot;
    t.pending = plan.pending;
    t.name = plan.name;
    t.left = remainingFor(t);
    TRACK.active = trackingHere(t,save,now);
    if (TRACK.active && !t.last) t.last = readPoint(t,save,now);
  }
  // 在切换前结算上个目标。页面长时间休眠、暂停或存档回退时重新取基准。
  function sampleTarget(save,now) {
    var t = TRACK.current;
    if (!t || !TRACK.active || !trackingHere(t,save,now)) { TRACK.active = false; return; }
    var last = t.last, point = readPoint(t,save,now);
    t.last = point;
    t.left = remainingFor(t);
    if (!last || point.count == null || last.count == null) return;
    var dt = now - last.at, gain = point.count - last.count;
    if (dt < 0 || gain < 0) { TRACK.current = null; TRACK.active = false; return; }
    if (dt > 90000) { resetStall(t); return; }
    if (!dt) return;
    t.ms += dt;
    t.hits += gain;
    var runs = !t.raid && point.runs != null && last.runs != null ? point.runs - last.runs : 0;
    if (runs < 0 || (point.battles != null && last.battles != null && point.battles < last.battles)) {
      resetStall(t); return;
    }
    var fought = point.battles != null && last.battles != null && point.battles > last.battles;
    t.quiet = gain || runs || fought ? 0 : (t.quiet || 0) + dt;
    t.noHit = gain ? 0 : (t.noHit || 0) + dt;
    if (gain) t.dry = 0;
    if (runs > 0) {
      if (!gain) t.dry = (t.dry || 0) + Math.max(0,runs - (t.warm ? 0 : 1));
      t.warm = true;
    }
  }
  function resetStall(t) {
    t.quiet = t.noHit = t.dry = 0;
    t.warm = false;
  }
  function pauseTracking() {
    TRACK.active = false;
    if (TRACK.current) {
      TRACK.current.last = null;
      resetStall(TRACK.current);
    }
  }
  function updateAlert(now,save) {
    var t = TRACK.current, key = '', message = '';
    var blocker = '';
    if (!AUTO.forecast && now >= AUTO.manualUntil && (classicAdventure() || document.querySelector('#screen-map.active'))) {
      blocker = document.querySelector('#modal-root.open,#evt-pick.open') ? '游戏弹窗' : save.adv?.pending ? '冒险选择' : '';
    }
    if (blocker !== TRACK.blocker) {
      TRACK.blocker = blocker;
      TRACK.blockedAt = now;
    }
    if (CACHE.rows?.warning) {
      key = 'prediction';
      message = CACHE.rows.warning;
    } else if (AUTO.fruitCheck && now - AUTO.fruitCheck.at >= 15000) {
      key = 'berry';
      message = AUTO.fruitNote;
    } else if (LOOP.retry > now) {
      key = 'loop';
      message = LOOP.message;
    } else if (blocker && now - TRACK.blockedAt >= 120000) {
      key = blocker;
      message = blocker + '已等待 2 分钟，请先处理后再继续挂机。';
    } else if (t && TRACK.active) {
      if (t.quiet >= 300000) {
        key = 'idle';
        message = t.name + ' · 5 分钟未观察到战斗或通关进度，请检查游戏是否暂停、页面是否休眠。';
      } else if (t.raid && t.noHit >= 300000) {
        key = 'raid';
        message = t.name + ' · 5 分钟没有新增团战胜场，请检查挑战结果和队伍。';
      } else if (!t.raid && t.dry >= 5) {
        key = 'dry';
        if (t.spot) key = 'spot';
        message = t.name + ' · 连续 ' + t.dry + (t.spot ? ' 轮没有新判定，请核对队伍、天气和战斗间隔。' :
          ' 轮没有新增有效战斗。请核对时段、天气和目标家族，也可能只是未遇到目标。');
      }
    }
    if (key && (key !== TRACK.alertKey || (key === 'prediction' && message !== TRACK.alert))) {
      recordEvent('alert',message,now);
    }
    TRACK.alertKey = key;
    TRACK.alert = message;
    showAlert();
  }
  function showAlert() {
    var message = CFG.auto && TRACK.owner === JOURNAL.owner ? TRACK.alert : '';
    var el = bodyEl?.querySelector('[data-track-alert]');
    var short = {dry:'连续 5 轮没遇到目标。请检查时间和天气。',idle:'5 分钟没进展，请检查游戏是否暂停。',
      raid:'5 分钟没赢团战，请检查队伍。',berry:'树果效果未确认。用果已暂停，请检查背包。',
      prediction:'掉落还没到账，已暂时跳过。'};
    var notice = message && (short[TRACK.alertKey] || message);
    if (el && el.textContent !== notice) el.textContent = notice;
    sr?.querySelector('[data-act=home]')?.toggleAttribute('data-alert',!!message);
    var btn = document.querySelector('#pcg-mega-fab');
    if (btn) {
      btn.toggleAttribute('data-alert',!!message);
      btn.title = message || (CFG.auto ? 'Mega · 自动挂机开启' : 'Mega');
    }
  }
  function etaText(ms) {
    var mins = Math.ceil(ms / 60000);
    if (mins < 60) return mins + ' 分钟';
    var hours = Math.floor(mins / 60);
    return hours + ' 小时' + (mins % 60 ? ' ' + (mins % 60) + ' 分钟' : '');
  }
  function showStats() {
    showCurrent();
    var el = bodyEl?.querySelector('[data-efficiency]');
    if (!el) return;
    var t = TRACK.current;
    el.hidden = !CFG.auto || !t || TRACK.owner !== CFG.autoOwner || TRACK.owner !== JOURNAL.owner;
    if (el.hidden) { el.textContent = ''; return; }
    var secs = Math.floor(t.ms / 1000);
    var enough = secs >= 60, rate = t.ms ? t.hits * 3600000 / t.ms : 0;
    var speed = enough ? Number(rate.toFixed(1)) + ' 场/小时' : '采样中 · 满 1 分钟显示';
    var eta = !TRACK.active ? '暂停计时' : !Number.isFinite(t.left) ? '等待下一目标' :
      !enough || !t.hits ? '等待有效样本' : '预计还需 ' + etaText(t.left * t.ms / t.hits);
    if (TRACK.active && enough && t.hits && t.raid && t.left * t.ms / t.hits >
        (raidHour(Date.now()) + 1) * RAID_SLOT_MS - Date.now()) eta += ' · 可能跨时段';
    var unit = t.raid ? '团战胜利' : t.spot ? '有效判定' : '有效战斗';
    if (t.spot) speed = speed.replace('场/','次/');
    var line = '挂机效率 · ' + t.name + '\n' + unit + ' ' + t.hits + (t.spot ? ' 次 · ' : ' 场 · ') +
      Math.floor(secs/60) + ' 分 ' + (secs%60) + ' 秒 · ' + speed + '\n' +
      '下次预测掉落 · ' + eta;
    if (el.textContent !== line) el.textContent = line;
  }

  function showCurrent() {
    var card = bodyEl?.querySelector('[data-current]');
    if (!card) return;
    var t = TRACK.owner === JOURNAL.owner && TRACK.active && CFG.auto && TRACK.current;
    var title = card.querySelector('b'), state = card.querySelector('.running');
    var detail = card.querySelector('.meta'), numbers = card.querySelector('.numbers');
    var name = '', sub = '', remaining = '', estimate = '', label = '';
    if (t) {
      label = t.raid ? '正在打团战' : t.spot ? '正在刷隐藏点' : '正在刷野外';
      if (t.raid && t.teamState) label += t.teamState === 'ok' ? ' · 队伍已优化' :
        t.teamState === 'fallback' ? ' · 未确认优化' : ' · 沿用原队伍';
      name = t.name;
      sub = t.raid ? CHAPTERS.find(function (e) { return e.key === t.key; })?.where : chapterName(t.ch);
      if (Number.isFinite(t.left)) remaining = t.variant + '还差 ' + t.left + (t.spot ? ' 次判定' : ' 场');
      if (t.spot && t.pending != null) sub += ' · 已生成，等待拾取';
      if (remaining && t.ms >= 60000 && t.hits > 0) {
        var ms = t.left * t.ms / t.hits;
        estimate = t.raid && ms > (raidHour(Date.now())+1)*RAID_SLOT_MS-Date.now() ?
          '本时段可能不够' : '预计 ' + etaText(ms);
      } else if (remaining) estimate = '正在估算时间';
    } else if (CFG.auto) {
      label = '挂机已开启';
      sub = AUTO.message || '正在找目标…';
    } else {
      sub = LOOP.pending ? LOOP.message : AUTO.message;
      if (!sub && LOOP.message.includes('已恢复')) sub = '已恢复原来的章节设置';
    }
    function fill(node,text) {
      text = text || '';
      if (node.textContent !== text) node.textContent = text;
      node.hidden = !text;
    }
    fill(state,label); fill(title,name); fill(detail,sub);
    fill(numbers.firstElementChild,remaining); fill(numbers.lastElementChild,estimate);
    numbers.hidden = !remaining;
    card.hidden = !(label || name || sub);
  }

  function setAutoStatus(message) {
    AUTO.message = message;
    showCurrent();
    var label = bodyEl && bodyEl.querySelector('[data-auto-status]');
    if (label && label.textContent !== message) label.textContent = message;
    var fruit = bodyEl && bodyEl.querySelector('[data-fruit-status]');
    if (fruit) fruit.textContent = CFG.auto && CFG.berries ? AUTO.fruitNote : '';
    var warning = bodyEl && bodyEl.querySelector('[data-auto-warning]');
    if (warning) warning.textContent = CFG.auto && CACHE.rows ? CACHE.rows.warning || '' : '';
    var history = bodyEl && bodyEl.querySelector('[data-auto-last]');
    if (history && history.textContent !== AUTO.last) history.textContent = AUTO.last;
    var note = bodyEl && bodyEl.querySelector('[data-auto-delay]');
    if (note) {
      var delay = AUTO.raidDelay;
      var detail = delay && delay.until > Date.now() && !message.includes(delay.text) ?
        delay.text + '，稍后重试' : '';
      if (note.textContent !== detail) note.textContent = detail;
    }
  }

  function selectedTarget(plan, now, message) {
    if (plan.zone) AUTO.raidDelay = null;
    AUTO.last = '上次选择 ' + RAID_TIME.format(now) + ' · ' + plan.name;
    AUTO.skip = '';
    setAutoStatus(message);
  }

  function skipTarget(plan, now, reason, seconds) {
    AUTO.blocked.set(plan.id, now + seconds * 1000);
    AUTO.skip = plan.name + ' · ' + reason;
    if (plan.zone) AUTO.raidDelay = { text: AUTO.skip, until: AUTO.blocked.get(plan.id) };
    setAutoStatus(AUTO.skip + '，检查其他目标');
  }

  function gameClick(node) {
    if (!node || node.disabled || node.getAttribute('aria-disabled') === 'true') return false;
    node.click();
    return true;
  }

  function classicAdventure() {
    return document.querySelector('#screen-adventure.active');
  }

  function leaveAutoMap() {
    if (!AUTO.openedMap) return;
    AUTO.openedMap = false;
    if (document.querySelector('#screen-map.active')) {
      gameClick(document.querySelector('#tabs [data-screen="adventure"], [data-screen="adventure"]'));
    }
  }

  function stopAuto() {
    TEAM_UI.retry = 0;
    var save = readSnapshot().save;
    var same = save && seedOf(save) && CFG.autoOwner === loopKey(save) && GAME_BUILDS[bundlePath()];
    if (same && hasControl(Date.now())) {
      recordStones(save,Date.now());
      summarizeTarget(Date.now());
      recordEvent('session','停止挂机',Date.now());
      if (AUTO.forecast) gameClick(document.querySelector('#modal-root.open .fc-modal .dc-x'));
      leaveAutoMap();
    }
    resetTracking('');
    AUTO.openedMap = false;
    AUTO.forecast = null;
    AUTO.farm = null;
    AUTO.blocked.clear();
    AUTO.rain.clear();
    AUTO.retryAt = 0;
    AUTO.last = AUTO.skip = '';
    AUTO.raidDelay = null;
    PACE.last = null;
    AUTO.fruitNote = '';
    LOOP.retry = 0;
    if (LOOP.pending) loopStatus('正在恢复原来的章节循环');
    setAutoStatus('');
  }

  // 同站点只允许一个页面操作。优先使用浏览器的排他锁，旧浏览器用带过期时间的占用记录。
  var LOCK_KEY = 'pcgMegaControlV1';
  var CONTROL = { token:'', release:null, requesting:false, retry:0, problem:'' };
  function hasControl(now) {
    if (CONTROL.release) return true;
    if (!CONTROL.token) return false;
    try {
      var lease = JSON.parse(localStorage.getItem(LOCK_KEY));
      return lease?.id === CONTROL.token && lease.until > now;
    } catch (e) { return false; }
  }
  function releaseControl() {
    if (CONTROL.release) CONTROL.release();
    CONTROL.release = null;
    if (CONTROL.token && hasControl(Date.now())) {
      try { localStorage.removeItem(LOCK_KEY); } catch (e) {}
    }
    CONTROL.token = '';
    CONTROL.retry = 0;
  }
  function takeControl(now) {
    if (CONTROL.release) return true;
    if (CONTROL.requesting || now < CONTROL.retry) return false;
    CONTROL.problem = '另一个页面正在操作，本页暂停';
    if (window.navigator?.locks?.request) {
      CONTROL.requesting = true;
      CONTROL.problem = '正在确认挂机页面';
      window.navigator.locks.request(LOCK_KEY,{ifAvailable:true},function (lock) {
        CONTROL.requesting = false;
        if (!lock) {
          CONTROL.problem = '另一个页面正在操作，本页暂停';
          CONTROL.retry = Date.now() + 4000;
          return;
        }
        if (!CFG.auto && !LOOP.pending) return;
        return new Promise(function (resolve) { CONTROL.release = resolve; });
      }).catch(function () {
        CONTROL.requesting = false;
        CONTROL.problem = '浏览器未允许页面互斥，挂机暂停';
        CONTROL.retry = Date.now() + 15000;
      });
      return false;
    }
    try {
      var lease = JSON.parse(localStorage.getItem(LOCK_KEY));
      if (lease?.until > now && lease.id !== CONTROL.token) return false;
      if (!CONTROL.token) CONTROL.token = window.crypto?.randomUUID?.() || now + '-' + Math.random();
      if (!lease || lease.id !== CONTROL.token || lease.until < now + 20000) {
        localStorage.setItem(LOCK_KEY,JSON.stringify({ id:CONTROL.token, until:now + 30000 }));
      }
      return hasControl(now);
    } catch (e) {
      CONTROL.problem = '页面占用记录不可用，挂机暂停';
      return false;
    }
  }

  // 仅用地图自身的循环开关。按训练家先备份，跨刷新保留，完成恢复后才删除。
  var LOOP_STORE = 'pcgMegaLoopsV2';
  var LOOP_REGIONS = { L:'kanto', 'L:johto':'johto', 'L:hoenn':'hoenn', 'L:sinnoh':'sinnoh',
    'L:unova':'unova', 'L:kalos':'kalos' };
  var LOOP = { message: '', retry: 0, pending: false };
  function loopRegion(key) {
    if (typeof key === 'string') return Object.prototype.hasOwnProperty.call(LOOP_REGIONS,key) ? LOOP_REGIONS[key] : '';
    return Number.isInteger(key) && key >= 0 && key <= 101 ? regionFor(key) : '';
  }
  function validLoops(list) {
    return Array.isArray(list) && list.every(loopRegion) && (new Set(list)).size === list.length;
  }
  function sameLoops(a,b) {
    return a.length === b.length && a.every(function (v) { return b.includes(v); });
  }
  function loopKey(save) { return 'user-' + Math.floor(hash(seedOf(save)) * 9007199254740992); }
  function savedLoops(save, change) {
    var backups = JSON.parse(localStorage.getItem(LOOP_STORE) || '{}');
    if (!backups || typeof backups !== 'object' || Array.isArray(backups)) throw Error('备份格式异常');
    var key = loopKey(save);
    if (change !== undefined) {
      if (change === null) delete backups[key];
      else backups[key] = change.slice();
      var raw = JSON.stringify(backups);
      localStorage.setItem(LOOP_STORE,raw);
      if (localStorage.getItem(LOOP_STORE) !== raw) throw Error('循环备份未写入');
    }
    if (backups[key] !== undefined && !validLoops(backups[key])) throw Error('无法读取循环备份');
    LOOP.pending = backups[key] !== undefined;
    return backups[key];
  }

  function regionMap(reg) {
    if (classicAdventure()) AUTO.openedMap = gameClick(document.querySelector('#chapter-btn'));
    var map = document.querySelector('#screen-map.active #map-root');
    if (!map) return null;
    var selector = '.rg.open[data-rg="' + reg + '"]';
    var btn = map.querySelector(selector);
    if (btn && !btn.classList.contains('active')) gameClick(btn);
    return map.querySelector(selector + '.active') ? map : null;
  }

  function loopStatus(message) {
    LOOP.message = message;
    showCurrent();
    var status = bodyEl && bodyEl.querySelector('[data-loop-status]');
    if (status && status.textContent !== message) status.textContent = message;
  }
  function loopError(message,now) {
    LOOP.retry = now + 15000;
    loopStatus(message + ' · 稍后重试');
    if (CFG.auto) setAutoStatus('等待章节循环同步');
    return false;
  }

  // desired 为 null 时还原原有循环。多章节分批处理，避免一次刷新过多地图。
  function syncLoops(save,desired,now) {
    if (now < LOOP.retry) return false;
    var restoring = desired === null;
    try {
      var original = savedLoops(save);
      if (restoring && original === undefined) return true;
      var current = save.adv?.loops;
      if (!validLoops(current)) return loopError('未读到有效的章节循环设置',now);
      if (restoring) desired = original;
      if (!restoring && original === undefined) original = savedLoops(save,current);
      var remove = current.filter(function (id) { return !desired.includes(id); });
      var add = desired.filter(function (id) { return !current.includes(id); });
      var changes = remove.concat(add);
      for (var id of changes.slice(0,6)) {
        var map = regionMap(loopRegion(id));
        var sel = '.pg-loop[data-loop="' + id + '"]';
        var button = map?.querySelector(sel);
        var want = desired.includes(id);
        if (!button || button.getAttribute('aria-checked') !== String(!want)) {
          return loopError('地图循环开关和存档未同步',now);
        }
        if (!gameClick(button) || map.querySelector(sel)?.getAttribute('aria-checked') !== String(want)) {
          return loopError('游戏没有确认循环切换',now);
        }
      }
      if (changes.length > 6) {
        loopStatus((restoring ? '恢复' : '调整') + '章节循环中 · 剩余 ' + (changes.length-6) + ' 项');
        return false;
      }
      if (changes.length) {
        var checked = readSnapshot().save;
        if (!checked || seedOf(checked) !== seedOf(save) || !validLoops(checked.adv?.loops) ||
            !sameLoops(checked.adv.loops,desired)) return loopError('等待游戏保存循环设置',now);
      }
      if (restoring) {
        savedLoops(save,null);
        loopStatus('已恢复原循环 · ' + original.length + ' 项');
      } else {
        loopStatus((desired.length ? '仅循环 ' + chapterName(desired[0]) : '团战中暂停章节循环') +
          ' · 已备份 ' + original.length + ' 项');
      }
      return true;
    } catch (err) {
      console.warn('[Mega] 循环同步失败',err);
      return loopError('循环备份或恢复失败，请保留脚本并检查浏览器存储',now);
    }
  }
  function restoreIfNeeded(save,bundle,now) {
    if (!save || !seedOf(save)) return;
    try {
      if (savedLoops(save) === undefined) {
        if (!teamBackup(save)) { releaseControl(); return; }
        LOOP.pending = true;
      }
    } catch (err) { loopStatus('无法读取原循环备份'); releaseControl(); return; }
    var adv = save.adv || {};
    if (!GAME_BUILDS[bundle] || (!classicAdventure() && !document.querySelector('#screen-map.active') && !teamPage(save)) ||
        adv.pending || adv.tower || adv.event || adv.league || (adv.zone && !adv.zone.mch) ||
        document.querySelector('#modal-root.open,#evt-pick.open') || now < AUTO.manualUntil) {
      loopStatus('原循环待恢复 · 请回到冒险或地图页并关闭弹窗');
      return;
    }
    if (!takeControl(now)) { loopStatus('原循环待恢复 · ' + CONTROL.problem); return; }
    if (syncSpotTeam(save,null,now) && returnFromRaid(save,now) && syncLoops(save,null,now)) {
      leaveAutoMap();
      releaseControl();
    }
  }

  function autoMap(chapter) {
    var map = regionMap(regionFor(chapter));
    if (!map) return null;
    var rowSelector = '.mp-row[data-ch="' + chapter + '"]';
    var row = map.querySelector(rowSelector);
    if (row && !row.classList.contains('sel')) gameClick(row);
    row = map.querySelector(rowSelector + '.sel');
    var detail = map.querySelector('.ch-det');
    return row && detail ? { map: map, row: row, detail: detail } : null;
  }

  function autoBlocked(plan, now) {
    return (AUTO.blocked.get(plan.id) || 0) > now;
  }

  function firstRaid(rows, now) {
    var active = rows.ch.filter(function (row) {
      return !row.notice && row.raidOpen && Number.isFinite(Math.min(row.remN, row.remS));
    }).sort(byRemaining);
    for (var row of active) {
      var entry = CHAPTERS.find(function (chapter) { return chapter.key === row.key; });
      var plan = { id: 'raid:' + row.key, key: row.key, name: row.name, ch: entry.ch, zone: 9000000 + RAID_BOSSES[row.key] };
      if (!autoBlocked(plan, now)) return plan;
    }
    return null;
  }

  function phaseForFarming(now, scene) {
    if (scene && scene.phase) return scene.phase;
    var hour = new Date(now).getHours();
    return hour < 8 || hour >= 20 ? 'night' : 'day';
  }

  var FRUIT = {
    'cheri-berry': '樱子果', 'bluk-berry': '墨莓果', 'nanab-berry': '蕉香果', 'enigma-berry': '谜芝果'
  };
  var RARITY = ['cheri-berry', 'bluk-berry', 'nanab-berry'];
  var PACE = { last: null, stats: new Map(), profile: '' };

  function regionFor(ch) {
    return REGIONS.find(function (reg) { return ch >= reg[0]; })[1];
  }

  function chapterName(ch) {
    return REGION_NAMES[regionFor(ch)] + ' · ' + (FARM_CHAPTERS[ch]?.name || SPOT_BADGE[ch]);
  }

  function buffAt(save, family, now) {
    var buff = save.buffs && save.buffs[family];
    return buff && buff.until > now && !(buff.side === 'from' && save.link?.side === 'to') ? buff.key : '';
  }

  // 按游戏的遇敌权重归一化。树果影响遇敌，不参与进化石掉落或颜色判定。
  function poolChance(pool, family, reg, dex, rarity, mystery) {
    if (!pool) return 0;
    var sum = 0, hits = 0;
    for (var i = 0; i < pool.length; i += 2) {
      var id = pool[i], weight = pool[i + 1], tier = FARM_TIERS[id];
      if (rarity === 'cheri-berry' && tier !== 0) continue;
      if (tier > 0 && RARITY[tier] && RARITY[tier] === rarity) weight *= 2;
      if (mystery && !dex?.[id]?.regs?.[reg]) weight *= 3;
      sum += weight;
      if (family.includes(id)) hits += weight;
    }
    // 没有可筛出的普通宝可梦时，游戏退回原池。
    if (!sum && rarity === 'cheri-berry') return poolChance(pool, family, reg, dex, '', false);
    return sum ? hits / sum : 0;
  }

  // 樱子果会把非普通遇敌过滤掉。不能只看当前这一颗的收益。
  function wouldBlockNext(save) {
    return WILDS.some(function (group) {
      return FARM_ROUTES[group.tag].family.every(function (id) { return FARM_TIERS[id] !== 0; }) &&
        group.gems.some(function (gem) {
          return !ownedTbl(save.mega?.g,gem[0]) || !ownedTbl(save.mega?.s,gem[0]);
        });
    });
  }

  function ratePlace(place, family, save, phase, now) {
    var ch = place.ch, reg = regionFor(ch), night = phase === 'night' ? 1 : 0;
    var rare = buffAt(save, 'rare', now), dex = buffAt(save, 'dex', now);
    function expected(rarity, mystery) {
      return place.areas.reduce(function (total, area) {
        var pool = FARM_POOLS[area[2 + night]];
        return total + area[1] * poolChance(pool, family, reg, save.dex, rarity, mystery);
      }, 0);
    }
    var base = expected(rare, dex), best = base, berry = '';
    if (CFG.berries && !AUTO.fruitCheck && base > 0) {
      var options = rare ? [] : RARITY.slice();
      if (!dex && save.dex) options.push('enigma-berry');
      for (var key of options) {
        if (!(save.items?.[key] > 0) || (key === 'cheri-berry' && wouldBlockNext(save))) continue;
        var estimate = key === 'enigma-berry' ? expected(rare,true) : expected(key,dex);
        if (estimate > best + 1e-7) { berry = key; best = estimate; }
      }
    }
    return { count: best, berry: berry, rare: rare, dex: dex, steps: FARM_CHAPTERS[ch].steps[night] };
  }

  // 只采集同一训练家、同一目标、同一增益下的整轮样本。使用游戏记录的章节用时，跳过首个残轮。
  function observePace(save, phase, now) {
    var adv = save.adv, last = PACE.last;
    if (!last) return;
    var ms = adv.chTime?.[last.ch], n = counter(save.mega?.n, last.tag);
    if (adv.zone || adv.chapter !== last.ch || last.id !== AUTO.farm || !classicAdventure() ||
        !Number.isFinite(ms) || !Number.isInteger(adv.runs) || n == null ||
        last.key !== paceKey(save,last.tag,last.ch,phase,now) || ms < last.ms || n < last.n || adv.runs < last.runs) {
      PACE.last = null; return;
    }
    var laps = adv.runs - last.runs;
    if (!laps) return;
    var elapsed = ms - last.ms;
    if (last.started && elapsed > 0 && laps <= 100) {
      var stat = PACE.stats.get(last.key) || { laps: 0, ms: 0, hits: 0, steps: last.steps };
      var scale = Math.min(1, 36 / Math.max(1,stat.laps));
      stat.laps = stat.laps * scale + laps;
      stat.ms = stat.ms * scale + elapsed;
      stat.hits = stat.hits * scale + n - last.n;
      PACE.stats.set(last.key,stat);
    }
    Object.assign(last,{ started: true, ms: ms, runs: adv.runs, n: n });
  }

  function paceKey(save, tag, ch, phase, now) {
    return [tag,ch,phase,buffAt(save,'rare',now),buffAt(save,'dex',now)].join(':');
  }

  function startPace(plan, save) {
    var adv = save.adv;
    if (PACE.last?.key === plan.key || !Number.isFinite(adv.chTime?.[plan.ch]) || !Number.isInteger(adv.runs)) return;
    PACE.last = { id: plan.id, key: plan.key, ch: plan.ch, tag: plan.tag, steps: plan.steps,
      ms: adv.chTime[plan.ch], n: counter(save.mega?.n,plan.tag), runs: adv.runs, started: false };
  }

  function plansFor(row, save, phase, now) {
    var group = WILDS.find(function (g) { return g.tag === row.tag; });
    if ((group.when === 'day' || group.when === 'night') && group.when !== phase) return [];
    var route = FARM_ROUTES[row.tag], list = [];
    var elapsed = 0, steps = 0;
    if (PACE.profile === seedOf(save)) PACE.stats.forEach(function (stat) {
      elapsed += stat.ms; steps += stat.steps * stat.laps;
    });
    var perStep = steps ? elapsed / steps : 1;
    for (var place of route.places) {
      var ch = place.ch;
      if (ch > save.adv.unlocked) continue;
      var rate = ratePlace(place,route.family,save,phase,now);
      if (rate.count <= 0) continue;
      var key = paceKey(save,row.tag,ch,phase,now);
      var sample = !rate.berry && steps && PACE.stats.get(key);
      // 8 轮先验防止一次空跑就频繁换图。有效场次 / 章节游戏时间。
      var score = (rate.count * 8 + (sample?.hits || 0)) / (rate.steps * perStep * 8 + (sample?.ms || 0));
      list.push({ id: 'wild:' + row.tag + ':' + ch, ch: ch, name: row.name, tag: row.tag, when: group.when,
        family: route.family, place: place.areas[0][0], alias: place.areas[0][0] === 'Pont Pépite' ? 'Nugget Bridge' : '',
        areas: place.areas, score: score, steps: rate.steps, key: key, sample: sample, berry: rate.berry,
        estimate: rate.count, remaining: Math.min(row.remN,row.remS) });
    }
    return list.sort(function (a,b) {
      return b.score - a.score || Number(b.ch === save.adv.chapter) - Number(a.ch === save.adv.chapter) || a.ch - b.ch;
    });
  }

  function firstFarm(rows, save, phase, now) {
    var plans = [];
    for (var row of rows.wild) {
      if (row.unconfirmed || !Number.isFinite(Math.min(row.remN,row.remS))) continue;
      for (var plan of plansFor(row,save,phase,now)) {
        if (!autoBlocked(plan,now)) plans.push(plan);
      }
    }
    plans.sort(function (a,b) {
      return a.remaining - b.remaining || b.score - a.score || Number(b.id === AUTO.farm) - Number(a.id === AUTO.farm);
    });
    return plans[0] || null;
  }

  function encounterHint(row,save,phase,now) {
    if (row.unconfirmed) return '该家族的上次掉落未确认，暂不自动刷取';
    if (!Number.isFinite(Math.min(row.remN,row.remS))) return '';
    var route = FARM_ROUTES[row.tag], plans = plansFor(row,save,phase,now);
    var available = plans.filter(function (p) { return !autoBlocked(p,now); });
    var best = available[0];
    var label = '目标 · ' + route.names;
    if (!best) return label + '<br>' + (plans.length ? '当前候选暂不可用' : '当前时段或增益下暂无适合章节');
    var needRain = best.when === 'rain' && !AUTO.rain.has(best.id);
    var names = best.areas.map(function (area) { return placeLabel(area[0]); }).join(' / ');
    label += '<br><b>' + (needRain ? '雨天候选' : '推荐') + ' · ' + chapterName(best.ch) + '</b> · ' + names +
      '<br>预计每轮 ' + best.estimate.toFixed(2) + ' 场有效战斗' + (best.berry ? '（使用' + FRUIT[best.berry] + '后）' : '');
    if (best.sample) label += '<br>本次实测 · ' + (best.sample.hits / best.sample.laps).toFixed(2) +
      ' 场/轮 · 每轮游戏用时约 ' + Math.round(best.sample.ms / best.sample.laps / 1000) + ' 秒';
    if (save.adv.chapter === best.ch && !save.adv.zone) label += '<br>当前正处于推荐章节';
    if (available.length > 1) label += '<br>备选 · ' + available.slice(1).map(function (p) { return chapterName(p.ch); }).join(' / ');
    return label;
  }

  function confirmFruit(save,now) {
    var check = AUTO.fruitCheck;
    if (!check) return;
    if (!save || loopKey(save) !== check.owner) return;
    var key = check.key, label = FRUIT[key];
    var effect = buffAt(save,key === 'enigma-berry' ? 'dex' : 'rare',now) === key ||
      document.querySelector('#buff-stack .buff-pill[data-k="' + key + '"]');
    if (effect) {
      var count = save.items?.[key];
      AUTO.fruitNote = '上次使用 ' + label + ' · ' + RAID_TIME.format(check.at) +
        (Number.isInteger(count) && count < check.count ? ' · 剩 ' + count + ' 个' : '');
      recordEvent('fruit','已使用 ' + label + (TRACK.current ? ' · ' + TRACK.current.name : ''),check.at);
      AUTO.fruitCheck = null;
    } else {
      AUTO.fruitNote = now < check.at + 15000 ? '等待确认' + label + '效果' :
        '未确认' + label + '效果，已暂停用果。请核对后关闭并重新开启用果。';
    }
  }

  function considerFruit(plan,save,now) {
    if (!CFG.berries || AUTO.fruitCheck || !plan.berry || !CFG.auto || !classicAdventure() || AUTO.farm !== plan.id ||
        save.adv.chapter !== plan.ch || save.adv.zone || now < AUTO.berryRetry) return;
    var key = plan.berry, family = key === 'enigma-berry' ? ['enigma-berry'] : RARITY;
    if (family.some(function (id) { return document.querySelector('#buff-stack .buff-pill[data-k="' + id + '"]'); })) return;
    var button = document.querySelector('#bag-panel .bag-cell.berry[data-k="' + key + '"]');
    var count = Number(button?.querySelector('.bag-qty')?.textContent.replace(/[^0-9]/g,''));
    if (!button || !(count > 0) || button.querySelector('.bag-timer') || document.querySelector('#modal-root.open')) return;
    AUTO.berryRetry = now + 15000;
    if (!gameClick(button)) return;
    AUTO.fruitCheck = { owner:loopKey(save), key:key, at:now, count:count };
    confirmFruit(readSnapshot().save,now);
    PACE.last = null;
  }

  /* ---------- 隐藏点临时队伍。存档只读，记录每次换人前后的队伍，以便中断后逆序还原。 ---------- */
  var TEAM_STORE = 'pcgMegaSpotTeamV1:';
  var TEAM_UI = { owner:'', originalQuery:'', query:'', until:0, retry:0, retryOwner:'', settle:0, message:'' };
  function teamPage(save) {
    return TEAM_UI.owner === loopKey(save) && document.querySelector('#screen-team.active');
  }
  function teamBackup(save) {
    var data = JSON.parse(localStorage.getItem(TEAM_STORE + loopKey(save)) || 'null');
    if (data && (!SPOT_CHAPTER[data.key] || !Array.isArray(data.path) || data.path.length < 2 ||
        data.path.length > 3 || !data.path.every(function (team) {
          return Array.isArray(team) && team.length && team.length <= 6 && new Set(team).size === team.length;
        }))) throw Error('无法读取原队伍备份');
    return data;
  }
  function teamHas(save,ids,sp) {
    var species = new Set((save.mons || []).filter(function (m) { return m && ids?.includes(m.uid); }).map(baseSpecies));
    return sp.team.every(function (pair) { return species.has(pair[0]); });
  }
  function spotLineup(save,sp) {
    var all = (save.mons || []).filter(function (m) { return m && m.uid; });
    var byId = new Map(all.map(function (m) { return [m.uid,m]; }));
    var original = save.team;
    if (!Array.isArray(original) || !original.length || original.length > 6 ||
        !original.every(function (uid) { return byId.has(uid); })) return {error:'请先设置冒险队伍'};
    var needed = sp.team.map(function (p) { return p[0]; });
    var path = [original.slice()], team = original.slice();
    var mega = function (uid) { var id = +byId.get(uid).id; return id >= 70000 && id < 80000; };
    var required = function (uid) { return needed.includes(baseSpecies(byId.get(uid))); };
    // 已在队里的必需成员不换。优先填空位，满队时从队尾换起，避免挤走另一只必需的超级形态。
    for (var pair of sp.team) {
      if (team.some(function (uid) { return baseSpecies(byId.get(uid)) === pair[0]; })) continue;
      var existingMega = team.findIndex(mega);
      var choices = all.filter(function (m) {
        return baseSpecies(m) === pair[0] &&
          !(mega(m.uid) && existingMega >= 0 && required(team[existingMega]));
      }).sort(function (a,b) {
        return (existingMega < 0 && sp.team.length === 1 ? 0 : Number(mega(a.uid))-Number(mega(b.uid))) ||
          (+b.level || 0) - (+a.level || 0) || (+b.rank || 0) - (+a.rank || 0);
      });
      if (!choices.length) return {error:'没有可上场的' + pair[1] + '，请检查电脑和超级形态限制'};
      var add = choices[0].uid;
      var index = mega(add) && existingMega >= 0 ? existingMega : team.length;
      if (index >= 6) {
        index = team.length - 1;
        while (index >= 0 && required(team[index])) index--;
      }
      if (index < 0) return {error:'队伍没有可替换的位置'};
      team[index] = add;
      path.push(team.slice());
    }
    return {key:sp.key, path:path, slot:save.teamSets?.on};
  }

  function inputTeamSearch(value) {
    var input = document.querySelector('#screen-team.active #pc-search');
    if (!input) return false;
    input.value = value;
    input.dispatchEvent(new Event('input',{bubbles:true}));
    return true;
  }
  function closeTeamPage(save) {
    if (!teamPage(save)) return;
    var input = document.querySelector('#pc-search');
    if (TEAM_UI.query && input?.value === TEAM_UI.query) inputTeamSearch(TEAM_UI.originalQuery);
    TEAM_UI.owner = TEAM_UI.query = '';
    gameClick(document.querySelector('#tabs [data-screen="adventure"]'));
    AUTO.openedMap = false;
  }
  function teamWait(message) {
    TEAM_UI.message = message;
    if (CFG.auto) setAutoStatus(message);
    else loopStatus(message);
    return false;
  }
  function dragMember(from,to,destination) {
    if (!from || !to || !window.PointerEvent || document.body.classList.contains('mon-sorting')) return false;
    var a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
    if (!a.width || !a.height || !b.width || !b.height) return false;
    var x = b.left + b.width/2, y = b.top + b.height/2;
    // 队伍栏刚入场时卡片有位移动画，落点仍在电脑区会被游戏当成调整电脑排序。
    var bounds = destination.getBoundingClientRect();
    if (x <= bounds.left || x >= bounds.right || y <= bounds.top || y >= bounds.bottom ||
        Math.hypot(x-a.left-a.width/2,y-a.top-a.height/2) < 7) return false;
    function pointer(node,type,cx,cy) {
      node.dispatchEvent(new PointerEvent(type,{pointerId:41,pointerType:'mouse',isPrimary:true,
        button:0,buttons:type === 'pointerup' ? 0 : 1,clientX:cx,clientY:cy,bubbles:true,cancelable:true}));
    }
    pointer(from,'pointerdown',a.left+a.width/2,a.top+a.height/2);
    try { pointer(document,'pointermove',x,y); }
    finally { pointer(document,'pointerup',x,y); }
    return true;
  }

  // 只接受本次换人路径内的阵容。用户手动换人后不覆盖新队伍。
  function syncSpotTeam(save,sp,now) {
    var owner = loopKey(save), storageKey = TEAM_STORE + owner;
    var restoring = !sp, data;
    try {
      data = teamBackup(save);
      if (!data && restoring) { closeTeamPage(save); return true; }
      if (!data) {
        data = spotLineup(save,sp);
        if (data.error) return teamWait(data.error);
        if (data.path.length === 1) return true;
        var raw = JSON.stringify(data);
        localStorage.setItem(storageKey,raw);
        if (localStorage.getItem(storageKey) !== raw) throw Error('备份写入失败');
      }
      var goal = restoring ? 0 : data.path.length - 1;
      var step = data.path.findIndex(function (ids) { return sameTeam(ids,save.team); });
      if (step < 0 || (data.slot != null && save.teamSets?.on != null && data.slot !== save.teamSets.on)) {
        closeTeamPage(save);
        if (restoring) {
          localStorage.removeItem(storageKey);
          recordEvent('alert','队伍已被手动更改，保留当前阵容',now);
          return true;
        }
        return teamWait('检测到队伍变化，已暂停自动换人。请停止后重新选择隐藏点');
      }
      if (step !== goal && TEAM_UI.retry > now && TEAM_UI.retryOwner === owner) return teamWait(TEAM_UI.message);
      if (step !== goal && !teamPage(save)) {
        if (!gameClick(document.querySelector('#tabs [data-screen="team"]')) ||
            !document.querySelector('#screen-team.active')) return teamWait('无法打开队伍页，请回到冒险页');
        TEAM_UI.owner = owner;
        TEAM_UI.originalQuery = document.querySelector('#pc-search')?.value || '';
        TEAM_UI.query = '';
        TEAM_UI.settle = 0;
        TEAM_UI.retry = 0;
        AUTO.openedMap = false;
        return teamWait(restoring ? '正在恢复原队伍…' : '正在打开队伍，准备换人…');
      }
      while (step !== goal) {
        var current = readSnapshot().save;
        if (!current || seedOf(current) !== seedOf(save) || !sameTeam(current.team,data.path[step]) ||
            !hasControl(Date.now()) || !teamPage(save) || document.querySelector('#modal-root.open,#evt-pick.open')) {
          return teamWait('等待游戏确认当前队伍');
        }
        var next = step + (restoring ? -1 : 1), want = data.path[next];
        var index = want.findIndex(function (uid,i) { return uid !== current.team[i]; });
        var slots = document.querySelector('#team-mini.show') || document.querySelector('#team-slots');
        var grid = document.querySelector('#screen-team.active #pc-grid');
        if (!grid || !slots) throw Error('队伍页未加载');
        var from, to;
        if (index < 0 && want.length < current.team.length) {
          from = slots.children[current.team.length-1];
          if (from?.dataset.uid !== current.team[current.team.length-1]) throw Error('队伍顺序未确认');
          to = grid;
        } else {
          var member = current.mons.find(function (m) { return m?.uid === want[index]; });
          if (!member) throw Error('找不到要上场的宝可梦');
          from = Array.from(grid.querySelectorAll('.pc-cell[data-uid]')).find(function (el) {
            return el.dataset.uid === member.uid;
          });
          if (!from) {
            var query = String(member.id);
            if (TEAM_UI.query !== query && inputTeamSearch(query)) {
              TEAM_UI.query = query;
              TEAM_UI.until = now + 6500;
            }
            if (TEAM_UI.query === query && now < TEAM_UI.until) return teamWait('正在电脑中查找队员…');
            throw Error('未找到队员，请清除电脑筛选条件');
          }
          if (from.matches('.away,.ug-out,[data-out]')) throw Error('队员正在外派或无法出战');
          to = slots.children[index];
          if (!to || (to.dataset.uid || '') !== (current.team[index] || '')) throw Error('队伍栏未同步');
        }
        if (!dragMember(from,to,to === grid ? grid : slots)) {
          if (++TEAM_UI.settle < 4) return teamWait('正在等待队伍栏稳定…');
          throw Error('队伍位置暂未稳定');
        }
        TEAM_UI.settle = 0;
        var result = readSnapshot().save;
        if (!result || seedOf(result) !== seedOf(save) || !sameTeam(result.team,want)) throw Error('游戏未确认换人');
        step = next;
        if (step !== goal) return teamWait(restoring ? '正在恢复原队伍…' : '正在补齐隐藏点队员…');
      }
      closeTeamPage(save);
      if (restoring) {
        localStorage.removeItem(storageKey);
        recordEvent('session','已恢复隐藏点换队前的阵容',now);
      }
      TEAM_UI.message = '';
      return true;
    } catch (err) {
      closeTeamPage(save);
      TEAM_UI.retry = now + 15000;
      TEAM_UI.retryOwner = owner;
      return teamWait((restoring ? '原队伍待恢复 · ' : '换队暂停 · ') + err.message);
    }
  }

  function familyOnMap(detail, family) {
    return family.some(function (species) {
      return Boolean(detail.querySelector('.mp-pk .mp-grid:not(.off) [data-dex="' + species + '"]'));
    });
  }

  function awaitRain(plan, detail, now) {
    if (!gameClick(detail.querySelector('[data-forecast="' + plan.ch + '"]'))) return false;
    AUTO.forecast = { plan: plan, expires: now + 8000, hour: raidHour(now) };
    setAutoStatus('正在核对' + placeLabel(plan.place) + '的天气');
    return true;
  }

  function checkForecast(now) {
    var probe = AUTO.forecast;
    var modal = document.querySelector('#modal-root.open .fc-modal');
    if (!modal && now < probe.expires) return;
    if (modal) {
      var plan = probe.plan;
      var labels = [plan.place, placeLabel(plan.place), plan.alias];
      var matched = Array.from(modal.querySelectorAll('.fc-place')).find(function (place) {
        var title = place.querySelector('.fc-place-h');
        return title && labels.includes(title.textContent.trim());
      });
      var cell = matched?.querySelector('.fc-cell.now');
      gameClick(modal.querySelector('.dc-x'));
      if (probe.hour === raidHour(now)) {
        if (!cell) skipTarget(plan, now, '天气预报未识别到目标路段', 90);
        else if (cell.classList.contains('wx-' + plan.when)) AUTO.rain.add(plan.id);
        else skipTarget(plan, now, (plan.spot ? '等待' + CH_W[plan.when] : '目标路段未下雨') +
          '，下个整点复查', ((probe.hour + 1) * RAID_SLOT_MS - now) / 1000);
      }
    } else {
      skipTarget(probe.plan, now, '天气预报未加载', 90);
    }
    AUTO.forecast = null;
  }

  // 仅追踪这个标签页从界面进入的团战。手动进入的团战不归脚本收尾。
  var RAID_STORE = 'pcgMegaRaidV1';
  var enteredRaid = null;
  function rememberRaid(record) {
    enteredRaid = record;
    try {
      if (record) sessionStorage.setItem(RAID_STORE, JSON.stringify(record));
      else sessionStorage.removeItem(RAID_STORE);
    } catch (e) { /* 浏览器禁用会话存储时仍可在本次页面中工作。 */ }
  }
  function ownRaid(save) {
    if (!enteredRaid) {
      try { enteredRaid = JSON.parse(sessionStorage.getItem(RAID_STORE)); } catch (e) {}
    }
    if (!enteredRaid || enteredRaid.owner !== loopKey(save)) return null;
    var zone = save.adv?.zone;
    if (!zone || zone.mch !== enteredRaid.key || zone.id !== enteredRaid.zone || zone.back !== enteredRaid.back) {
      rememberRaid(null);
    }
    return enteredRaid;
  }
  function chapterDetail(ch) {
    var map = autoMap(ch);
    var tab = map?.detail.querySelector('[data-ch-tab="chapter"]:not(.on)');
    if (tab) {
      gameClick(tab);
      map.detail = map.map.querySelector('.ch-det');
    }
    return map;
  }
  function returnFromRaid(save,now) {
    var raid = ownRaid(save);
    if (!raid) return true;
    if (now < LOOP.retry) return false;
    var ch = raid.back;
    if (!Number.isInteger(ch) || ch < 0 || ch > 101 || ch > save.adv.unlocked) {
      return loopError('无法确认团战前的章节，请手动回主线',now);
    }
    var map = chapterDetail(ch);
    var go = map?.detail?.querySelector('.mp-go[data-go="' + ch + '"]');
    if (gameClick(go) && classicAdventure()) {
      AUTO.openedMap = false;
      var current = readSnapshot().save;
      if (current && seedOf(current) === seedOf(save) && !current.adv?.zone && current.adv?.chapter === ch) {
        rememberRaid(null);
        return true;
      }
    }
    return loopError('游戏尚未确认返回团战前的章节',now);
  }

  // 游戏为每个首领保存独立队伍；只点该首领的组队入口和游戏本身的“一键优化”。
  function sameTeam(ids,other) {
    return Array.isArray(ids) && ids.length > 0 && Array.isArray(other) &&
      ids.length === other.length && ids.every(function (id,i) { return String(id) === String(other[i]); });
  }
  function optimizeRaidTeam(map,plan,save) {
    if (!CFG.optimizeRaid || !map || document.querySelector('#evt-pick.open,#modal-root.open')) return null;
    var edit = map.map.querySelector('.ch-det [data-lz-team="' + plan.zone + '"]:not([data-lz-tier])');
    if (!gameClick(edit)) return null;
    var picker = document.querySelector('#evt-pick.open');
    if (!picker) return null;
    try {
      var opt = picker.querySelector('#evt-opt');
      if (!gameClick(opt)) return null;
      var slots = Array.from(picker.querySelectorAll('#evt-team .slot.filled[data-uid]'),
        function (node) { return node.dataset.uid; });
      var confirmed = readSnapshot().save;
      if (!confirmed || seedOf(confirmed) !== seedOf(save)) return null;
      return sameTeam(slots,confirmed.eventTeams?.['zone:' + plan.zone]) ? slots : null;
    } finally {
      if (picker.classList.contains('open')) gameClick(picker.querySelector('[data-evt-close]'));
    }
  }

  function startAutoRaid(plan, save, now) {
    var map = autoMap(plan.ch);
    if (map && map.row.classList.contains('mr-here')) {
      var tab = map.detail.querySelector('[data-ch-tab="raid"]:not(.on)');
      if (tab) gameClick(tab);
      var go = map.map.querySelector('.mr-act .mp-go[data-zone="' + plan.zone + '"]');
      if (go && !go.disabled) {
        if (!syncLoops(save,[],now)) return;
        if (save.adv.loops.length) {
          map = autoMap(plan.ch);
          var raidTab = map?.detail.querySelector('[data-ch-tab="raid"]:not(.on)');
          if (raidTab) gameClick(raidTab);
          go = map?.map.querySelector('.mr-act .mp-go[data-zone="' + plan.zone + '"]');
        }
        if (go && !go.disabled && CFG.optimizeRaid) {
          var chosen = optimizeRaidTeam(map,plan,save);
          if (document.querySelector('#evt-pick.open,#modal-root.open')) {
            setAutoStatus('请先关闭队伍窗口');
            return;
          }
          var latest = readSnapshot().save;
          if (!latest || seedOf(latest) !== seedOf(save) || !hasControl(Date.now())) return;
          // 组队后地图可能重新渲染，必须重新定位本次首领的挑战按钮。
          go = map.map.querySelector('.mr-act .mp-go[data-zone="' + plan.zone + '"]');
        }
      }
      if (gameClick(go) && classicAdventure()) {
        AUTO.openedMap = false;
        var updated = readSnapshot().save;
        var zone = updated?.adv?.zone;
        if (!updated || seedOf(updated) !== seedOf(save) || zone?.mch !== plan.key || zone.id !== plan.zone) {
          skipTarget(plan, now, '游戏尚未确认进入团战', 15);
          return;
        }
        var teamState = !CFG.optimizeRaid ? 'original' : sameTeam(chosen,updated.road) ? 'ok' : 'fallback';
        rememberRaid({ owner:loopKey(save), key:zone.mch, zone:zone.id, back:zone.back, teamState:teamState });
        trackTarget(plan,updated,now);
        TRACK.current.teamState = teamState;
        if (teamState === 'ok') recordEvent('target','一键优化已生效 · ' + chosen.length + ' 只上场 · ' + plan.name,now);
        if (teamState === 'fallback') recordEvent('alert','未确认一键优化，按游戏当前队伍挑战 · ' + plan.name,now);
        AUTO.farm = null;
        AUTO.retryAt = now + 6000;
        AUTO.blocked.set(plan.id, now + 15 * 1000);
        selectedTarget(plan, now, '已选择章节团战 · ' + plan.name);
        return;
      }
    }
    var roaming = map && map.row.classList.contains('rm-here') && !map.row.classList.contains('mr-here');
    skipTarget(plan, now, roaming ? '游走宝可梦占用团战入口' : map ? '地图未开放挑战' : '未找到对应章节', 50);
  }

  function farmStatus(plan) {
    return '野外自动刷取 · ' + plan.name + ' · 还差 ' + plan.remaining + ' 场有效战斗 · ' + chapterName(plan.ch); 
  }

  function farmMap(plan) {
    var map = chapterDetail(plan.ch);
    return map && map.detail && familyOnMap(map.detail,plan.family) ? map : null;
  }

  function startAutoFarm(plan, save, scene, now) {
    var adv = save.adv;
    if (plan.when === 'rain') {
      var route = activeRoute(adv);
      if (adv.chapter === plan.ch && route.name === plan.place && unmetCondition('rain', route, scene)) {
        AUTO.rain.delete(plan.id);
      }
    }
    var ready = plan.when !== 'rain' || AUTO.rain.has(plan.id);
    if (ready && AUTO.farm === plan.id && adv.chapter === plan.ch && !adv.zone && classicAdventure() &&
        validLoops(adv.loops) && sameLoops(adv.loops,[plan.ch])) {
      startPace(plan,save);
      trackTarget(plan,save,now);
      considerFruit(plan,save,now);
      setAutoStatus(farmStatus(plan));
      return;
    }
    var map = farmMap(plan);
    if (!map) { skipTarget(plan,now,'地图未显示可遇到的目标',90); return; }
    if (!ready) {
      if (!awaitRain(plan,map.detail,now)) skipTarget(plan,now,'未找到天气预报',90);
      return;
    }
    var sel = '.mp-go[data-go="' + plan.ch + '"]:not([disabled])';
    if (!map.detail.querySelector(sel)) { skipTarget(plan,now,'无法进入章节',90); return; }
    if (!syncLoops(save,[plan.ch],now)) return;
    map = farmMap(plan);
    if (gameClick(map?.detail.querySelector(sel)) && classicAdventure()) {
      AUTO.openedMap = false;
      var current = readSnapshot().save;
      if (!current || seedOf(current) !== seedOf(save) || current.adv?.zone || current.adv?.chapter !== plan.ch) {
        skipTarget(plan,now,'游戏尚未确认进入章节',15);
        return;
      }
      rememberRaid(null);
      trackTarget(plan,current,now);
      AUTO.farm = plan.id;
      AUTO.retryAt = now + 4000;
      selectedTarget(plan,now,farmStatus(plan));
      return;
    }
    skipTarget(plan,now,'未能切换到目标章节',90);
  }

  function spotPlan(sp,row) {
    var plan = {spot:true, id:'spot:' + sp.key, key:sp.key, name:sp.name,
      ch:SPOT_CHAPTER[sp.key], place:sp.at.split(':')[1], when:sp.when, pending:row.pending,
      required:row.team };
    if (sp.key === 'medichamite') plan.alias = 'Mt. Pyre Summit';
    return plan;
  }
  function waitSpot(save,now,reason) {
    if (!syncSpotTeam(save,null,now)) return;
    if (!syncLoops(save,null,now)) return;
    leaveAutoMap();
    setAutoStatus(reason);
  }
  function startSpot(sp,row,save,now) {
    var plan = spotPlan(sp,row);
    var pending = row.pending != null;
    var saved;
    try { saved = teamBackup(save); }
    catch (e) { setAutoStatus('暂时无法读取原队伍备份，已暂停换人'); return; }
    if (saved && saved.key !== sp.key) {
      if (syncSpotTeam(save,null,now)) setAutoStatus('已恢复队伍，正在换目标');
      return;
    }
    if (!row.spotReady || row.notice || plan.ch > save.adv.unlocked) {
      waitSpot(save,now,row.notice || '当前无法确认隐藏点条件');
      return;
    }
    if (!pending && sp.when === 'night' && phaseForFarming(now,null) !== 'night') {
      waitSpot(save,now,'诅咒娃娃需要夜晚，入夜后继续');
      return;
    }
    if (autoBlocked(plan,now)) { waitSpot(save,now,AUTO.skip || '等待隐藏点条件'); return; }
    if (save.adv.zone) {
      if (ownRaid(save)) returnFromRaid(save,now);
      else setAutoStatus('请先退出手动进入的团战，再刷隐藏点');
      return;
    }
    if (!pending && !saved) {
      var option = spotLineup(save,sp);
      if (option.error) { waitSpot(save,now,option.error); return; }
    }
    if (!pending && (sp.when === 'fog' || sp.when === 'sun') && !AUTO.rain.has(plan.id)) {
      closeTeamPage(save);
      var probe = chapterDetail(plan.ch);
      if (!probe?.detail || !awaitRain(plan,probe.detail,now)) skipTarget(plan,now,'无法核对天气',90);
      return;
    }
    if (!syncLoops(save,[plan.ch],now)) return;
    if ((!pending || saved) && !syncSpotTeam(save,sp,now)) return;
    var live = readSnapshot().save;
    if (!live || seedOf(live) !== seedOf(save) || (!pending && !teamHas(live,live.team,sp))) {
      setAutoStatus('等待确认隐藏点队伍'); return;
    }
    if (live.adv.chapter !== plan.ch || !classicAdventure()) {
      var map = chapterDetail(plan.ch);
      var button = map?.detail?.querySelector('.mp-go[data-go="' + plan.ch + '"]');
      if (!gameClick(button) || !classicAdventure()) { skipTarget(plan,now,'未找到可进入的章节',60); return; }
      AUTO.openedMap = false;
      live = readSnapshot().save;
      if (!live || seedOf(live) !== seedOf(save) || live.adv?.zone || live.adv?.chapter !== plan.ch) {
        skipTarget(plan,now,'章节切换未确认',30); return;
      }
    }
    if (!pending && !teamHas(live,live.road?.length ? live.road : live.team,sp)) {
      setAutoStatus('已换队，等宝可梦中心让新队员上场 · ' + row.team); return;
    }
    trackTarget(plan,live,now);
    if (AUTO.farm !== plan.id) {
      AUTO.farm = plan.id;
      selectedTarget(plan,now,'已选择隐藏点 · ' + sp.name);
    }
    var gap = battlesToSpot(live,sp);
    setAutoStatus((pending ? '已生成，等待沿途拾取' : '出战队伍已确认 · ' + row.team) +
      ' · ' + chapterName(plan.ch) + (gap && !pending ? ' · 再经历 ' + gap + ' 场战斗后可重新判定' : ''));
  }

  function finishSpot(save,now) {
    if (!syncSpotTeam(save,null,now)) return;
    if (!syncLoops(save,null,now)) return;
    leaveAutoMap();
    var only = CFG.spotOnly;
    CFG.spotKey = '';
    CFG.spotOnly = false;
    AUTO.farm = null;
    summarizeTarget(now);
    if (only) {
      applyConfig({auto:false});
      releaseControl();
    }
    saveCfg(true);
    setAutoStatus(only ? '隐藏点已集齐，已恢复队伍和循环' : '隐藏点已集齐，继续原挂机');
    render(true);
    fab();
  }

  function runAuto(snapshot, bundle, scene, hour, now) {
    if (!CFG.auto || now < AUTO.retryAt) return;
    var save = snapshot.save;
    var profile = seedOf(save);
    if (AUTO.profile !== profile || AUTO.schedule !== hour) {
      if (AUTO.profile !== profile) {
        if (AUTO.fruitCheck && AUTO.fruitCheck.owner !== loopKey(save)) AUTO.fruitCheck = null;
        AUTO.forecast = null;
        AUTO.last = AUTO.fruitNote = '';
        LOOP.retry = AUTO.berryRetry = 0;
        loopStatus('');
        PACE.stats.clear();
        PACE.profile = profile;
        PACE.last = null;
      }
      PACE.last = null;
      AUTO.skip = '';
      AUTO.raidDelay = null;
      AUTO.farm = null;
      AUTO.blocked.clear();
      AUTO.rain.clear();
      AUTO.profile = profile;
      AUTO.schedule = hour;
    }
    confirmFruit(save,now);
    if (AUTO.forecast) { checkForecast(now); return; }
    var onMap = document.querySelector('#screen-map.active #map-root');
    if (!classicAdventure() && !onMap && !teamPage(save)) {
      PACE.last = null;
      setAutoStatus('暂停中 · 回到冒险或章节地图后继续');
      return;
    }
    var adv = save.adv || {};
    if (!clearedKalos(adv)) { setAutoStatus('通关卡洛斯联盟后可自动刷取'); return; }
    if (adv.event || adv.tower || adv.league || (adv.zone && !adv.zone.mch)) {
      PACE.last = null;
      setAutoStatus('当前在其他玩法，回到主线冒险后继续');
      return;
    }
    var modal = document.querySelector('#modal-root.open,#evt-pick.open');
    if (modal || adv.pending || now < AUTO.manualUntil) {
      PACE.last = null;
      setAutoStatus(modal ? '暂停中 · 请先处理游戏弹窗' : adv.pending ? '暂停中 · 请先完成冒险中的选择' :
        '手动操作后暂停 · ' + Math.ceil((AUTO.manualUntil - now) / 1000) + ' 秒后继续');
      return;
    }
    if (!(Array.isArray(save.team) && save.team.length) && !(Array.isArray(save.road) && save.road.length)) {
      setAutoStatus('请先在游戏内设置冒险队伍');
      return;
    }
    var rows = CACHE.rows;
    var selected = SPOTS.find(function (sp) { return sp.key === CFG.spotKey; });
    var spot = selected && rows.spot.find(function (r) { return r.key === selected.key; });
    var raid = CFG.spotOnly ? null : firstRaid(rows, now);
    if (spot && spot.ownN && spot.ownS) {
      finishSpot(save,now); return;
    }
    if (!spot || raid || adv.zone) {
      if (!syncSpotTeam(save,null,now)) return;
    }
    var currentRaid = adv.zone && rows.ch.find(function (row) { return row.key === adv.zone.mch; });
    if (currentRaid && !currentRaid.notice && currentRaid.raidOpen && Number.isFinite(Math.min(currentRaid.remN, currentRaid.remS))) {
      PACE.last = null;
      if (!syncLoops(save,[],now)) return;
      leaveAutoMap();
      trackTarget({zone:true,key:currentRaid.key,name:currentRaid.name},save,now);
      TRACK.current.teamState = ownRaid(save)?.teamState || 'original';
      setAutoStatus('正在挑战章节团战 · ' + currentRaid.name);
      return;
    }
    if (raid) { PACE.last = null; startAutoRaid(raid,save,now); return; }
    if (spot) {
      PACE.last = null;
      startSpot(selected,spot,save,now);
      return;
    }
    var phase = phaseForFarming(now,scene);
    observePace(save,phase,now);
    var farm = firstFarm(rows,save,phase,now);
    if (farm) { startAutoFarm(farm,save,scene,now); return; }
    PACE.last = AUTO.farm = null;
    if (!returnFromRaid(save,now) || !syncLoops(save,null,now)) return;
    summarizeTarget(now);
    leaveAutoMap();
    setAutoStatus(AUTO.skip ? '暂时跳过 · ' + AUTO.skip :
      buffAt(save,'rare',now) === 'cheri-berry' && wouldBlockNext(save) ?
        '樱子果限制遇敌，非普通目标可能需要等待效果结束' : '等待团战开放或符合条件的野外目标');
  }


  const CFG = {
    auto:false, autoOwner:'', spotKey:'', spotOnly:false, optimizeRaid:true, berries:true,
    fold:{ch:false, spot:true, done:true, wild:true, other:true},
    hud:false, folded:false, pinned:true, w:372, h:0, x:12, y:64
  };
  function applyConfig(saved,loading) {
    for (var k in saved) {
      if (k !== 'fold' && k !== 'auto' && k !== 'autoOwner' && Object.prototype.hasOwnProperty.call(CFG, k)) CFG[k] = saved[k];
    }
    if (typeof saved.auto === 'boolean' && saved.auto !== CFG.auto) {
      if (saved.auto) {
        var save = loading ? null : readSnapshot().save;
        var owner = loading ? saved.autoOwner : (save && seedOf(save) && loopKey(save));
        if (owner && /^user-\d+$/.test(owner)) {
          CFG.autoOwner = owner;
          CFG.auto = true;
          setAutoStatus('');
        } else {
          setAutoStatus(loading ? '旧版挂机未绑定训练家，请确认当前账号后重新开启' : '请等训练家存档载入后再开启');
        }
      } else {
        CFG.auto = false;
        stopAuto();
        CFG.spotKey = '';
        CFG.spotOnly = false;
        CFG.autoOwner = '';
        checkRestore = true;
      }
    }
    if (saved.fold) {
      Object.keys(CFG.fold).forEach(function (key) {
        if (typeof saved.fold[key] === 'boolean') CFG.fold[key] = saved.fold[key];
      });
    }
  }

  function readCfg() {
    try {
      const pref = typeof GM_getValue === "function" && GM_getValue(CFG_KEY);
      const decoded = JSON.parse(pref || window.localStorage.getItem(CFG_KEY) || 'null');
      if (decoded && !Array.isArray(decoded) && typeof decoded === "object") return decoded;
    } catch { /* 设置不可读时，挂机保持暂停。 */ }
    return null;
  }
  function loadCfg() {
    applyConfig(readCfg() || {},true);
  }
  function saveCfg(updateAuto = false) {
    const next = {...CFG};
    const latest = updateAuto ? null : readCfg();
    if (latest) {
      next.autoOwner = latest.autoOwner || '';
      next.auto = Boolean(next.autoOwner && latest.auto);
      next.spotOnly = Boolean(latest.spotOnly);
      next.spotKey = latest.spotKey || '';
    }
    try {
      const text = JSON.stringify(next);
      if (typeof GM_setValue !== 'function') window.localStorage.setItem(CFG_KEY,text);
      else GM_setValue(CFG_KEY,text);
    } catch {
      setAutoStatus('设置保存失败，请检查浏览器存储空间');
    }
  }

  let host, sr, bodyEl;

  var VIEW = { page:'home', item:'', extra:false, allRaids:false, html:'', offsets:{} };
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
    for (const element of shell.querySelectorAll('.nav,.rz,.body')) element.hidden = !!CFG.folded;
    const minimize = shell.querySelector('[data-act=min]');
    minimize.textContent = CFG.folded ? '展开' : '收起';
    minimize.setAttribute('aria-expanded',String(!CFG.folded));
  }

  function showPage() {
    if (!bodyEl) return;
    JOURNAL.open = VIEW.page === 'history';
    for (var view of bodyEl.querySelectorAll('[data-view]')) view.hidden = view.dataset.view !== VIEW.page;
    for (var tab of sr.querySelectorAll('.nav button')) {
      var current = tab.dataset.act === VIEW.page;
      tab.setAttribute('aria-pressed',String(current));
      if (tab.dataset.act === 'history') tab.setAttribute('aria-expanded',String(current));
    }
    showJournal();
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
        [hidden],.rows.hide,.mmeta:empty,[data-track-alert]:empty,[data-efficiency]:empty{display:none!important}
        button{color:inherit;background:none;font:inherit;font-weight:600;border:0;border-radius:11px;
          min-height:46px;min-width:44px;padding:7px 10px;cursor:pointer;touch-action:manipulation;text-align:center}
        button:focus-visible{outline:3px solid #f5d283;outline-offset:-3px}
        button:active{background:#433965}button:disabled{opacity:.45;cursor:default}
        .hd,.nav{display:flex;align-items:center;flex:none;gap:4px;padding:5px 10px;background:#242039}
        .hd{cursor:move;user-select:none;touch-action:none}
        .hd b{margin-right:auto;font-size:1.12em;color:#fff}
        .hd button{font-size:var(--small);padding:5px 9px;color:#eeeaff;background:#383052}
        .nav{padding-top:0;padding-bottom:8px;border-bottom:1px solid var(--border)}
        .nav button{flex:1;padding:6px 3px;color:var(--muted)}
        .nav button[aria-pressed=true]{background:#d5c7ff;color:#231941}
        .nav button[data-alert]::after{content:" !";color:#ff946c}
        .body{overflow:auto;overscroll-behavior:contain;padding:12px;flex:1;min-height:0;scrollbar-width:thin;
          scrollbar-color:#776b9b transparent;-webkit-overflow-scrolling:touch}
        .mauto,.setting,.sec{background:#232036;border:1px solid var(--border);border-radius:15px;margin-bottom:12px}
        .mauto,.setting{padding:13px}
        .mauto{background:linear-gradient(135deg,#2d2846,#222035);border-color:#514669}
        .main-action{width:100%;background:var(--accent);color:#112c27;font-weight:750;font-size:1.09em;min-height:50px}
        .main-action[aria-pressed=true]{background:#4a2a40;color:#ffcec0;border:1px solid #c47c7f}
        .main-action:active{filter:brightness(.86)}
        .meta,.mmeta,.mmaps,.fine,.log-entry time{color:var(--muted);font-size:var(--small)}
        .fine{margin:9px 0 0;text-align:center}
        [data-current] b{font-size:1.22em;display:block;margin:3px 0}
        .running{color:var(--accent);font-weight:700}
        [data-current]:not([hidden]){margin-bottom:10px}
        [data-act=all-raids]{color:#ddd0ff;background:#2d2844;width:100%;border-radius:0}
        .numbers{display:flex;flex-wrap:wrap;gap:5px 14px;margin:9px 0;color:var(--accent);font-weight:700}
        .numbers span:first-child{color:#fff;font-size:1.08em}
        .numbers span{align-self:center}
        [data-track-alert]:not(:empty),.warn,.log-error{border-radius:10px;background:#4b2730;
          color:#ffdebb;border:1px solid #ad6754;margin:0 0 10px;padding:9px}
        .morebtn{display:flex;width:100%;justify-content:space-between;align-items:center;color:#dfd5ff;
          font-size:var(--small);padding:6px 2px}
        .extra{padding:0 0 10px;white-space:pre-line}
        .extra>div+div,.rowdetail>div+div,.setting>div+div{margin-top:6px}
        [data-efficiency]{color:var(--accent);font-variant-numeric:tabular-nums}
        .sec{overflow:hidden}
        .foldh,.stone,.pair,.log-tools{display:flex;gap:8px;align-items:center;justify-content:space-between}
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
        .setting b{font-size:1.08em}
        .setting button,.log-tools button{background:#3d365a}
        .setting button[aria-pressed=true],.log-tools button[aria-pressed=true]{background:#b3f6de;color:#173931}
        .log-tools{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;text-align:center;margin-bottom:8px}
        .log-tools button{font-size:var(--small);padding:5px 2px}
        .log-entry{display:grid;gap:3px;border-bottom:1px solid var(--border);padding:10px 3px}
        .log-entry time{font-variant-numeric:tabular-nums}
        .log-entry:last-of-type{border:0}.log-stone{color:var(--accent)}.log-alert{color:#ffbc98}.log-fruit{color:#ffe39e}
        [data-journal] .mmeta{padding-top:10px}
        .rz{position:absolute;right:3px;bottom:3px;width:20px;height:20px;cursor:nwse-resize;touch-action:none;
          background:linear-gradient(135deg,transparent 49%,#9180ad 50% 57%,transparent 58% 68%,#9180ad 69% 75%,transparent 76%)}
        .mobile .hd{cursor:default;touch-action:auto}.mobile .rz{display:none}
        @media(max-width:350px){.hd,.nav{padding-left:5px;padding-right:5px}.hd button{padding:4px 6px}
          .hd b{font-size:1em}.body{padding:8px}.mauto,.setting{padding:10px}.nav button{font-size:.94em}}
        @media(prefers-reduced-motion:no-preference) {button{transition:background .12s,color .12s}}
      `;

  function mountPanel() {
    if (host?.isConnected) return;
    host = Object.assign(document.createElement('div'), {id:'pcg-mega-host'});
    sr = host.attachShadow({mode:"open"});
    const skin = document.createElement('style');
    skin.textContent = panelStyles;
    const shell = document.createElement('section');
    shell.classList.add('pnl');
    shell.style.position = 'relative';
    shell.setAttribute('aria-label','进化石');
    const tabs = [['home','进度'],['history','挂机记录'],['settings','设置']];
    shell.innerHTML = `
      <header data-act="drag" class="hd">
        <b>进化石</b>
        <button data-act="min" type="button">收起</button>
        <button data-act="close" type="button" title="隐藏面板，挂机仍会继续">隐藏</button>
      </header>
      <nav class="nav" aria-label="进化石菜单">${tabs.map(([page,title]) =>
        `<button data-act="${page}" type="button">${title}</button>`).join('')}</nav>
      <div class="body"></div>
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
    if (['home','history','settings'].includes(act)) {
      VIEW.offsets[VIEW.page] = bodyEl.scrollTop;
      VIEW.page = act;
      if (act === 'history') loadJournal(JOURNAL.owner,true);
      showPage();
      bodyEl.scrollTop = VIEW.offsets[act] || 0;
      return;
    }
    if (act === 'all-raids') {
      VIEW.allRaids = !VIEW.allRaids;
      render();
      if (!VIEW.allRaids) sr.querySelector('[data-fold=ch]')?.scrollIntoView?.({block:'nearest'});
      return;
    }
    if (act === 'spot') {
      var target = t.dataset.spot;
      var live = readSnapshot().save;
      if (!live || !seedOf(live) || !GAME_BUILDS[bundlePath()] || !clearedKalos(live.adv || {}) ||
          !SPOTS.some(function (sp) { return sp.key === target; })) return;
      if (CFG.auto && CFG.autoOwner !== loopKey(live)) {
        setAutoStatus('请先关闭原账号的挂机，再为当前训练家选队');
        bodyEl.scrollTop = 0;
        return;
      }
      if (CFG.auto && CFG.spotKey === target) {
        if (CFG.spotOnly) applyConfig({auto:false});
        else CFG.spotKey = '';
      } else {
        if (!CFG.auto) {
          applyConfig({auto:true});
          if (!CFG.auto) return;
          CFG.spotOnly = true;
        }
        CFG.spotKey = target;
      }
      AUTO.retryAt = 0;
      TEAM_UI.retry = 0;
      AUTO.farm = null;
      saveCfg(true); render(true); fab(); tick(); bodyEl.scrollTop = 0;
      return;
    }
    if (act === 'detail' || act === 'more') {
      var open = t.getAttribute('aria-expanded') !== 'true';
      if (act === 'detail') VIEW.item = open ? t.dataset.stone : '';
      else VIEW.extra = open;
      var offset = t.getBoundingClientRect().top;
      render();
      var ref = act === 'detail' ? '[data-stone="' + t.dataset.stone + '"]' : '[data-act=more]';
      var updated = sr.querySelector(ref);
      if (updated) {
        bodyEl.scrollTop += updated.getBoundingClientRect().top - offset;
        updated.focus({preventScroll:true});
      }
      return;
    }
    if (act.startsWith('log-')) {
      if (act === 'log-filter') { JOURNAL.type = t.dataset.kind; JOURNAL.page = 0; }
      if (act === 'log-prev') JOURNAL.page--;
      if (act === 'log-next') JOURNAL.page++;
      JOURNAL.dirty = true;
      showJournal();
      return;
    }
    if (act === 'auto') {
      applyConfig({ auto: !CFG.auto });
      saveCfg(true);
      render();
      fab();
      tick();
    }
    else if (act === 'raid-team') {
      CFG.optimizeRaid = !CFG.optimizeRaid;
      saveCfg(); render();
    }
    else if (act === 'berries') {
      CFG.berries = !CFG.berries;
      AUTO.fruitCheck = null;
      AUTO.fruitNote = '';
      saveCfg(); render(true);
    }
    else if (act === 'refresh') render(true);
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
      case 'ch': details = [r.where,condition,'累计胜场 '+times]; break;
      case 'wild': details = [r.fam,condition,'有效战斗 '+times]; break;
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
    var maps = kind === 'wild' ? '<div class="mmaps">计入路段 · ' + r.where + '</div>' : '';
    if (r.hint) maps += '<div class="mmaps">' + r.hint + '</div>';
    var status = r.status ? '<div class="mmeta">' + r.status + '</div>' : '';
    var notice = r.notice ? '<div class="mvals"><span class="soon">' + r.notice + '</span></div>' : '';
    var action = '';
    if (kind === 'spot' && r.spotReady && !(r.ownN && r.ownS)) {
      var selected = CFG.auto && CFG.spotKey === r.key;
      action = '<div class="mmeta">' + (r.pending != null ? '已生成，回到对应章节就能沿途拾取。' :
        '有空位就补上，满队从后排临时换人。集齐或停止后恢复，新队伍在宝可梦中心生效。') + '</div>' +
        '<button type="button" class="main-action" data-act="spot" data-spot="' + r.key +
        '" aria-pressed="' + selected + '">' + (selected ? '取消刷这颗' :
          r.pending != null ? '自动前往拾取' : CFG.auto ? '自动带队刷这颗' : '自动带队并开始挂机') + '</button>';
    }
    var opened = VIEW.item === r.key;
    var soon = Math.min(r.remN,r.remS), short = '', timing = '';
    if (!(r.ownN && r.ownS)) {
      if (r.notice) short = '请核对掉落';
      else if (r.pending != null) short = '可以拾取';
      else if (kind === 'other') short = r.src;
      else if (Number.isFinite(soon)) short = (r.remN <= r.remS ? '普通' : '闪光') +
        '还差 ' + soon + (kind === 'spot' ? ' 次' : ' 场');
      else short = '查看条件';
      if (kind === 'ch' && r.raidAt != null) {
        timing = r.raidOpen ? RAID_TIME.format(r.raidAt + RAID_SLOT_MS) + ' 结束' :
          RAID_DATE.format(r.raidAt) + ' ' + RAID_TIME.format(r.raidAt);
      } else if (kind !== 'other' && r.when) timing = r.when;
    }
    var glance = short ? '<small><strong>' + short + '</strong>' + (timing ? ' · ' + timing : '') + '</small>' : '';
    return '<div class="mrow"' + (r.raidAt == null ? '' : ' data-raid-at="' + r.raidAt + '"') +
      '><button type="button" class="stone" data-act="detail" data-stone="' + r.key +
      '" aria-expanded="' + opened + '"><span>' + r.name + glance +
      '</span><span class="farr" aria-hidden="true">' + (opened ? '−' : '+') + '</span></button>' +
      '<div class="rowdetail"' + (opened ? '' : ' hidden') + '>' +
      (own ? '<div class="mmeta">' + own + '</div>' : '') +
      (kind === 'other' && short === r.src ? '' : '<div class="mmeta">' + meta + '</div>') +
      '<div class="mvals">' + (kind === 'other' ? '<span>'+r.line+'</span>' :
        ['普通','闪光'].map((color,index) => '<span class="'+(index ? soonS : soonN)+'">'+color+' '+
          (index ? r.s : r.n)+'</span>').join('')) + '</div>' +
      maps + status + notice + action + '</div></div>';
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
      sectionHtml('ch', '接下来的团战', chapter.filter(function (row) { return !row.raidOpen; }).sort(byRaidTime)) +
      sectionHtml('wild', '野外掉落', rows.wild.filter(missing).sort(byRemaining)) +
      sectionHtml('spot', '隐藏点', rows.spot.filter(missing).sort(byRemaining)) +
      sectionHtml('other', '其他来源', rows.other.filter(missing).sort(byRemaining)) +
      sectionHtml('done', '已集齐', completed);
  }

  function autoControlHtml() {
    var note = CFG.auto ? '' : '<div class="fine">自动操作有账号风险' +
      (CFG.berries ? '，会用树果' : '，已关闭用果') + '</div>';
    return '<div class="mauto"><div data-track-alert role="status" aria-live="polite"></div>' +
      '<div data-current hidden><div class="running"></div><b></b><div class="meta"></div>' +
      '<div class="numbers"><span></span><span></span></div></div>' +
      '<button type="button" class="main-action" data-act="auto" aria-pressed="' + CFG.auto + '">' +
      (CFG.auto ? '停止挂机' : '开始挂机') + '</button>' + note +
      (CFG.auto || LOOP.pending ? '<button type="button" class="morebtn" data-act="more" aria-expanded="' + VIEW.extra +
        '">' + (VIEW.extra ? '收起详情' : '查看效率和详情') + '<span aria-hidden="true">' + (VIEW.extra ? '−' : '+') + '</span></button>' : '') +
      '<div class="extra"' + (VIEW.extra && (CFG.auto || LOOP.pending) ? '' : ' hidden') + '>' +
      '<div data-efficiency hidden></div><div class="mmeta" data-auto-status></div>' +
      '<div class="mmeta" data-loop-status></div><div class="mmeta" data-auto-warning></div>' +
      '<div class="mmeta" data-fruit-status></div><div class="mmeta" data-auto-delay></div>' +
      '<div class="mmeta" data-auto-last></div></div></div>';
  }

  function drawPanel(content,head) {
    var html = '<div data-view="home">' + autoControlHtml() + content + '</div>' +
      '<div data-view="history" data-journal hidden></div><div data-view="settings" hidden>' +
      '<div class="setting"><div class="pair"><b>团战一键优化</b>' +
      '<button type="button" data-act="raid-team" aria-pressed="' + CFG.optimizeRaid + '">' +
      (CFG.optimizeRaid ? '已开 · 关闭' : '已关 · 开启') + '</button></div>' +
      '<div class="mmeta">下次自动进团战前，让游戏选队。会更新这个首领的队伍，平时的冒险队伍不变。</div></div>' +
      '<div class="setting"><div class="pair"><b>自动吃树果</b>' +
      '<button type="button" data-act="berries" aria-pressed="' + CFG.berries + '">' +
      (CFG.berries ? '已开 · 关闭' : '已关 · 开启') + '</button></div>' +
      '<div class="mmeta">只在野外挂机时使用背包里的树果，帮你遇到目标。</div></div>' +
      '<div class="setting"><b>怎么用</b><div>点“开始挂机”，先打团战，再刷野外。</div>' +
      '<div>点石头名称，可以看地点和条件。</div><div>“隐藏”会继续挂机。要结束，请点“停止挂机”，等原循环恢复。</div></div>' +
      '<div class="setting"><b>请留意</b><div>游戏将部分自动游玩工具列为作弊，挂机有账号风险。</div>' +
      '<div class="mmeta">预计时间按本次速度推算。野外只算符合条件的战斗，团战只算胜利。</div></div>' +
      '<div class="setting"><div class="pair"><b>脚本 v' + VERSION + '</b>' +
      '<button type="button" data-act="refresh">刷新</button></div><div class="mmeta">' + head + '</div></div></div>';
    if (VIEW.html !== html || !bodyEl.firstChild) {
      var pos = bodyEl.scrollTop;
      var focused = sr.activeElement;
      var focusKey = focused?.dataset.stone ? '[data-stone="' + focused.dataset.stone + '"]' :
        focused?.dataset.fold ? '[data-fold="' + focused.dataset.fold + '"]' :
        focused?.dataset.act && bodyEl.contains(focused) ? '[data-act="' + focused.dataset.act + '"]' : '';
      bodyEl.innerHTML = html;
      VIEW.html = html;
      showPage();
      bodyEl.scrollTop = pos;
      if (focusKey) bodyEl.querySelector(focusKey)?.focus({preventScroll:true});
    } else showPage();
  }

  // 即使面板关闭，也用同一份预测核对有效计数。喷火龙 X/Y 共享判定计数。
  function cachedRows(snapshot,bundle,scene,hour,force) {
    var sceneKey = JSON.stringify(scene);
    if (!CACHE.rows || force || CACHE.raw !== snapshot.raw || CACHE.bundle !== bundle ||
        CACHE.scene !== sceneKey || CACHE.hour !== hour) {
      var save = snapshot.save, profile = seedOf(save);
      var next = buildRows(save, bundle, scene, hour);
      if (profile && CACHE.profile === profile && CACHE.bundle === bundle && CACHE.rows) {
        updateNotices(CACHE.rows, next);
      } else CACHE.notices.clear();
      var missed = next.ch.concat(next.wild,next.spot.filter(function (r) { return r.key === CFG.spotKey; }))
        .filter(function (row) { return row.notice; });
      var tags = new Set(missed.filter(function (r) { return r.tag; }).map(function (r) { return r.tag; }));
      next.wild.forEach(function (r) { r.unconfirmed = tags.has(r.tag); });
      if (missed.length) next.warning = '掉落未确认，暂时跳过 ' +
        missed.map(function (r) { return r.name; }).join('、') + '。存档确认后恢复。';
      Object.assign(CACHE,{raw:snapshot.raw,bundle:bundle,scene:sceneKey,hour:hour,profile:profile,rows:next});
    }
    return CACHE.rows;
  }

  function render(force = false, snapshot, bundle, scene, hour) {
    mountPanel();
    applyBox();
    if (CFG.folded || !CFG.hud) return;
    snapshot ??= readSnapshot();
    bundle ??= bundlePath();
    hour ??= raidHour(Date.now());
    if (scene === undefined) scene = GAME_BUILDS[bundle] ? sceneConditions() : null;
    const {save,raw} = snapshot;
    loadJournal(save && seedOf(save) ? loopKey(save) : '');
    if (!save) {
      CACHE = {raw,bundle,hour,scene:JSON.stringify(scene),profile:'',rows:null,notices:new Map()};
      drawPanel('<div class="warn">未读取到有效存档，请先进入游戏。</div>','等待游戏载入');
      setAutoStatus(AUTO.message);
      return;
    }
    const rows = cachedRows(snapshot,bundle,scene,hour,force);
    const now = Date.now();
    const phase = phaseForFarming(now,scene);
    for (const record of rows.wild) record.hint = encounterHint(record,save,phase,now);
    const {problem,unlocked} = rows.progress;
    const notice = problem || ('游戏 '+GAME_BUILDS[bundle]+' · '+(unlocked ? '已通关卡洛斯联盟' : '卡洛斯联盟尚未通关'));
    const warning = problem || !unlocked ? '<div class="warn">'+notice+'</div>' : '';
    drawPanel(warning+panelSections(rows),notice);
    loopStatus(LOOP.message);
    setAutoStatus(AUTO.message || (CFG.auto ? '团战优先，空档按野外剩余次数选择' : ''));
    showStats();
    showAlert();
    showJournal();
  }

  var CACHE = { raw: null, bundle: '', scene: '', hour: null, rows: null, profile: '', notices: new Map() };

  function updateNotices(before, after) {
    ['ch', 'wild', 'spot'].forEach(function (kind) {
      after[kind].forEach(function (current, index) {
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

  var checkRestore = true;
  function tick() {
    var panelVisible = CFG.hud && !CFG.folded;
    if (!panelVisible && !CFG.auto && !LOOP.pending && !checkRestore) return;
    var snapshot = readSnapshot();
    var bundle = bundlePath();
    var scene = GAME_BUILDS[bundle] ? sceneConditions() : null;
    var now = Date.now(), hour = raidHour(now);
    var stored = readCfg();
    if (CFG.auto && stored?.auto && stored.autoOwner === CFG.autoOwner) {
      CFG.spotKey = stored.spotKey || '';
      CFG.spotOnly = !!stored.spotOnly;
    }
    if (CFG.auto && stored && (!stored.auto || stored.autoOwner !== CFG.autoOwner)) {
      if (stored.auto) releaseControl();
      applyConfig({auto:false});
      setAutoStatus('其他页面已更改挂机设置，本页已停止');
      if (panelVisible) render(true,snapshot,bundle,scene,hour);
      fab();
    }
    if (panelVisible && (CACHE.raw !== snapshot.raw || CACHE.bundle !== bundle ||
        CACHE.scene !== JSON.stringify(scene) || CACHE.hour !== hour)) {
      render(false, snapshot, bundle, scene, hour);
    }
    if (CFG.auto) {
      var save = snapshot.save;
      if (!stored || !save || !seedOf(save) || !GAME_BUILDS[bundle] || CFG.autoOwner !== loopKey(save)) {
        releaseControl();
        resetTracking('');
        showStats();
        AUTO.openedMap = false;
        AUTO.profile = AUTO.last = AUTO.fruitNote = '';
        AUTO.forecast = AUTO.farm = null;
        PACE.last = null;
        LOOP.pending = false;
        loopStatus('');
        setAutoStatus(!stored ? '读取挂机设置失败，已暂停' : !bundle ? '等待游戏加载' :
          !GAME_BUILDS[bundle] ? '游戏已更新，自动挂机暂停' :
          !save || !seedOf(save) ? '等待读取训练家存档' :
          '训练家已切换，挂机暂停。要改绑当前账号，请关闭后重新开启');
        return;
      }
      cachedRows(snapshot,bundle,scene,hour);
      if (!takeControl(now)) {
        PACE.last = null;
        resetTracking('');
        showStats();
        setAutoStatus(CONTROL.problem);
        return;
      }
      if (TRACK.owner !== CFG.autoOwner) {
        loadJournal(CFG.autoOwner,true);
        resetTracking(CFG.autoOwner);
        recordEvent('session','开始记录挂机进度',now);
      }
      recordStones(save,now);
      sampleTarget(save,now);
      if (now >= AUTO.retryAt) TRACK.active = false;
      try { runAuto(snapshot, bundle, scene, hour, now); }
      finally {
        if (!TRACK.active) pauseTracking();
        updateAlert(now,save);
        showStats();
        showJournal();
      }
    }
    else if (LOOP.pending || checkRestore || panelVisible) {
      if (stored?.auto && stored.autoOwner) {
        releaseControl();
        loopStatus('其他页面已启用挂机，本页不调整循环');
        return;
      }
      if (snapshot.save && seedOf(snapshot.save)) checkRestore = false;
      restoreIfNeeded(snapshot.save,bundle,now);
    }
  }

  function noticeManualInput(event) {
    if ((!CFG.auto && !LOOP.pending) || !event.isTrusted || (host && event.composedPath().includes(host)) ||
        event.target.closest?.('#pcg-mega-fab')) return;
    PACE.last = null;
    AUTO.manualUntil = Date.now() + 12 * 1000;
    if (document.querySelector('#screen-team.active')) TEAM_UI.owner = '';
    pauseTracking();
    if (event.target.closest?.('.mp-go[data-go],.mp-go[data-zone]')) rememberRaid(null);
    AUTO.openedMap = false;
    AUTO.forecast = null;
    AUTO.farm = null;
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
    #pcg-mega-fab.auto {border-color:#83e4bf;color:#aefadc}
    #pcg-mega-fab[data-alert] {border-color:#ffac75;color:#ffe2c2}
    #pcg-mega-fab[data-alert]::after {content:"!";font-weight:900;color:#ffb269}
    @media (max-width:620px),(pointer:coarse) {
      #pcg-mega-fab {min-height:44px;padding-inline:7px;font-size:15px}
      #pcg-mega-fab::before {display:none}
    }`;

  function toggleProgress() {
    CFG.hud = !CFG.hud;
    if (CFG.hud) {
      CFG.folded = false;
      if (TRACK.alert) VIEW.page = 'home';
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
      button.setAttribute('aria-label','打开或隐藏进化石面板');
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
    button.classList.toggle('auto',!!CFG.auto);
    button.setAttribute('aria-expanded',String(!!CFG.hud));
    showAlert();
  }

  function updatePanel() {
    try {
      fab();
      if (CFG.hud && !host?.isConnected) render();
      tick();
    } catch (error) {
      if (CFG.auto) setAutoStatus('自动选择遇到异常，正在重试 · '+error.name);
      console.warn('[Mega] 刷新失败',error);
    }
  }

  try { loadCfg(); } catch (error) { console.warn('[Mega] 无法加载偏好',error); }
  const launcherStyle = document.createElement('style');
  launcherStyle.textContent = launcherCSS;
  document.head.append(launcherStyle);
  window.addEventListener('pagehide', releaseControl);
  window.addEventListener('resize',applyBox);
  window.addEventListener('storage',function (event) {
    if (JOURNAL.owner && event.key === LOG_PREFIX + JOURNAL.owner && !hasControl(Date.now())) {
      loadJournal(JOURNAL.owner,true);
      showJournal();
    }
  });
  document.addEventListener('pointerdown', noticeManualInput, true);
  document.addEventListener('keydown', noticeManualInput, true);

  window.PCG_MEGA = {
    VERSION,
    state() {
      const snapshot = readSnapshot();
      if (!snapshot.save) return null;
      const path = bundlePath();
      return buildRows(snapshot.save,path,GAME_BUILDS[path] ? sceneConditions() : null);
    },
    refresh() { render(true); return true; },
    config(patch) {
      if (patch) {
        applyConfig(patch);
        saveCfg(typeof patch.auto === 'boolean');
        render();
        updatePanel();
      }
      return CFG;
    }
  };
  fab();
  if (CFG.hud) render();
  window.__pcgMegaTimer = window.setInterval(updatePanel,2000);
})();
