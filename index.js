// BlockCrew engine, ऐप के अंदर चलता है (Node on Android). UI से मैसेज 'ui' पर आते हैं, जवाब 'ev' पर जाते हैं।
// टेस्ट नहीं हुआ: पहली बिल्ड में बदलाव लग सकते हैं।
const { channel } = require('bridge');
const bedrock = require('bedrock-protocol');
const os = require('os');

const CFG = { owner: '', host: '', port: 19132, realm: '' };
const bots = [];                                   // इंडेक्स = ऐप का स्लॉट नंबर
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tell = o => channel.send('ev', JSON.stringify(o));
const owner = { rid: null, pos: null, yaw: 0 };
const feet = () => owner.pos && { x: owner.pos.x, y: owner.pos.y - 1.62, z: owner.pos.z };
const DATA = process.env.DATADIR || os.tmpdir();   // लॉगिन यहाँ सेव होता है (अगर ऐप डेटा फोल्डर न मिले तो tmp)

function state() { tell({ t: 'state', bots: bots.map(o => o ? { label: o.c.label, ready: o.ready } : null) }); }

function join(i, label, al) {
  if (bots[i] && bots[i].cl) return tell({ t: 'log', msg: label + ' पहले से जुड़ रहा/जुड़ा है' });
  if (!CFG.owner || (!CFG.realm && !CFG.host)) return tell({ t: 'log', msg: 'पहले अपना gamertag और वर्ल्ड का पता भरो (Crew टैब)' });
  const o = bots[i] = { c: { label, al }, q: Promise.resolve(), ready: false, go: 0, pos: { x: 0, y: 0, z: 0 } };
  const opt = { offline: false, username: label + '_' + i, profilesFolder: DATA + '/auth/' + i, raknetBackend: 'jsp-raknet',
    onMsaCode: d => tell({ t: 'code', i, msg: d.message }) };
  if (CFG.realm) opt.realms = { realmInvite: CFG.realm }; else { opt.host = CFG.host; opt.port = CFG.port; }
  try {
    const cl = o.cl = bedrock.createClient(opt);
    cl.on('start_game', p => { o.rid = String(p.runtime_entity_id); o.pos = Object.assign({}, p.player_position); });
    cl.on('add_player', p => { if (p.username === CFG.owner) { owner.rid = String(p.runtime_id); owner.pos = Object.assign({}, p.position); } });
    cl.on('move_player', p => { if (String(p.runtime_id) === owner.rid) { owner.pos = Object.assign({}, p.position); owner.yaw = p.yaw || 0; } });
    cl.on('spawn', () => { o.ready = true; tell({ t: 'log', msg: label + ' वर्ल्ड में जुड़ गया' }); state(); });
    cl.on('error', e => tell({ t: 'log', msg: label + ' error: ' + e.message }));
    cl.on('disconnect', p => { o.ready = false; tell({ t: 'log', msg: label + ' disconnect: ' + JSON.stringify(p.message || p) }); state(); });
  } catch (e) { tell({ t: 'log', msg: label + ' शुरू नहीं हुआ: ' + e.message }); }
}

function cmd(o, c) {
  o.cl.queue('command_request', { command: c, origin: { type: 'player', uuid: '', request_id: '' }, internal: false, version: 'latest' });
}
async function walk(o, get, stop, keep) {
  const id = ++o.go;
  while (o.go === id) {
    const t = get(); if (!t) throw new Error('आप नहीं दिखे');
    const dx = t.x - o.pos.x, dz = t.z - o.pos.z, d = Math.hypot(dx, dz);
    if (d <= stop) { if (!keep) return; await sleep(200); continue; }
    const s = Math.min(1, d - stop);
    o.pos = { x: o.pos.x + dx / d * s, y: t.y, z: o.pos.z + dz / d * s };
    cmd(o, '/tp @s ' + o.pos.x.toFixed(2) + ' ' + t.y.toFixed(2) + ' ' + o.pos.z.toFixed(2) + ' facing ' + t.x.toFixed(2) + ' ' + t.y.toFixed(2) + ' ' + t.z.toFixed(2));
    await sleep(200);
  }
}
const ITEMS = [[/तलवार|sword/i, 'diamond_sword'], [/हीरा|diamond/i, 'diamond'], [/बर्फ|snowball/i, 'snowball'], [/अंडा|egg/i, 'egg'], [/धनुष|bow/i, 'bow'], [/तीर|arrow/i, 'arrow']];
const NO = async () => { throw new Error('यह काम Bedrock v0.1 में अभी नहीं है'); };
const A = {
  async stay(o) { o.go++; },
  async follow(o) { walk(o, feet, 2, true).catch(e => tell({ t: 'log', msg: o.c.label + ': ' + e.message })); },
  async come(o) { await walk(o, feet, 2, false); },
  async sneak(o) {
    const r = owner.yaw * Math.PI / 180;
    await walk(o, () => { const f = feet(); return f && { x: f.x + Math.sin(r) * 3, y: f.y, z: f.z - Math.cos(r) * 3 }; }, 0.5, false);
  },
  async hit(o) {
    await A.come(o);
    o.cl.queue('animate', { action_id: 'swing_arm', runtime_entity_id: o.rid });
    cmd(o, '/damage "' + CFG.owner + '" 1 entity_attack');
  },
  async give(o, p) { cmd(o, '/give @s ' + (ITEMS.find(x => x[0].test(p)) || [0, 'diamond_sword'])[1] + ' 1'); },
  async search(o) {
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * 6.28, y = o.pos.y, tx = o.pos.x + Math.cos(a) * 6, tz = o.pos.z + Math.sin(a) * 6;
      await walk(o, () => ({ x: tx, y, z: tz }), 0.5, false); await sleep(700);
    }
  },
  tree: NO, pick: NO, throw: NO
};
const RULES = [
  [/पेड़ के पीछे|tree/i, 'tree'], [/क्रिएटिव|creative|निकाल|take/i, 'give'], [/उठा|pick/i, 'pick'],
  [/फेंक|throw/i, 'throw'], [/खड़े रहो|रुक|stay|wait/i, 'stay'], [/पीछे आओ|follow/i, 'follow'],
  [/पीछे से|चुपके|sneak|behind me/i, 'sneak'], [/हिट|मार|attack|hit/i, 'hit'], [/भाग|दौड़|chase|run/i, 'follow'],
  [/केव|गुफा|cave/i, 'follow'], [/ढूं?ढ|खोज|search|find|look/i, 'search'], [/आओ|come/i, 'come']
];
const EX = { throw: ['hit'], follow: ['come'] };
function acts(p) {
  const a = []; RULES.forEach(r => { const m = p.match(r[0]); if (m) a.push([m.index, r[1]]); });
  const k = a.sort((x, y) => x[0] - y[0]).map(x => x[1]).filter((v, i, l) => l.indexOf(v) === i);
  const d = []; k.forEach(v => (EX[v] || []).forEach(z => d.push(z))); return k.filter(v => d.indexOf(v) < 0);
}
function who(p) {
  const all = /सब|सभी|\ball\b/i.test(p), s = [];
  bots.forEach((o, i) => { if (o && (all || new RegExp(o.c.al, 'i').test(p))) s.push(i); }); return s;
}
function say(text) {
  let tg = [], fresh = false;
  const first = bots.findIndex(Boolean);
  String(text).split(/[,।.]|\sफिर\s|\sऔर\s|\sthen\s|\sand\s/i).forEach(p => {
    const w = who(p), a = acts(p);
    if (w.length) tg = fresh ? tg.concat(w) : w;
    fresh = w.length > 0 && !a.length;
    (tg.length ? tg : (first >= 0 ? [first] : [])).forEach(i => a.forEach(k => {
      const o = bots[i];
      o.q = o.q.then(() => { if (!o.ready) throw new Error('अभी जुड़ा नहीं'); return A[k](o, p); })
               .catch(e => tell({ t: 'log', msg: o.c.label + ' ' + k + ' फेल: ' + e.message }));
    }));
  });
}

(channel.on || channel.addListener).call(channel, 'ui', raw => {
  let m; try { m = JSON.parse(raw); } catch (e) { return; }
  if (m.t === 'cfg') Object.assign(CFG, { owner: m.owner || '', host: m.host || '', port: +m.port || 19132, realm: m.realm || '' });
  else if (m.t === 'join') join(m.i, m.label, m.al);
  else if (m.t === 'say') say(m.text);
  else if (m.t === 'ping') state();
});
tell({ t: 'state', bots: [] });
