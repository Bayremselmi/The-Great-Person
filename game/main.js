// Entry point: registers the three worlds (sea → forest → snow) and boots the engine.
// Online rooms (WebRTC) are only offered in the sea world.
import * as E from './engine.js';
import { createSeaWorld } from './worlds/sea.js';
import { createForestWorld } from './worlds/forest.js';
import { createSnowWorld } from './worlds/snow.js';

const { $ } = E;

E.registerWorld('sea', createSeaWorld());
E.registerWorld('forest', createForestWorld());
E.registerWorld('snow', createSnowWorld());

/* ───────── Online rooms (sea world) ───────── */
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
async function getRooms() {
  if (window.claude?.use) return within(window.claude.use('room'), 20000);
  return (await import('./peer-room.js')).default; // on your own website
}
const rooms = getRooms().catch(() => null);
const AZ = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const cleanCode = s => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

async function online(code, guest) {
  const msg = t => { $('nmsg').textContent = t; };
  const lock = v => document.querySelectorAll('#net button').forEach(b => { b.disabled = v; });
  const sea = E.getWorld('sea');
  if (E.activeWorld?.id !== 'sea') E.selectWorld('sea');
  E.audio(); lock(true); msg('قاعدين نتصلوا…');
  try {
    const api = await rooms;
    if (!api) { msg('الأونلاين موش متوفر توا. ثبّت في الأنترنات وعاود حل الصفحة.'); return; }
    const room = await within(api.join('sea-' + code.toLowerCase()), 25000);
    if (guest) {
      await new Promise(r => setTimeout(r, 1500));
      if (room.peers().filter(q => q.kind === 'viewer' && !q.sameTab && Array.isArray(q.presence?.m)).length > 1) { room.leave(); msg('الغرفة ملانة: فيها زوز لاعبين.'); return; }
    }
    let saveObj = null;
    try { saveObj = JSON.parse(localStorage.getItem('great-person-sea-room-' + code)); } catch { }
    const h = sea.setNetSession(room, code, guest, saveObj);
    try { localStorage.setItem('great-person-last-room', code); } catch { }
    try { history.replaceState(null, '', '#room-' + code); } catch { }
    $('roomc').textContent = code; $('room').hidden = false; document.body.classList.add('duo');
    E.begin(false);
    room.onPeers(c => h.onPeers(c), () => h.onDead());
  } catch (e) {
    console.warn('online', e);
    msg(e.message === 'full' ? 'الغرفة ملانة: فيها زوز لاعبين.' : 'ما نجمناش نتصلو. ثبّت في الأنترنات وعاود.');
  } finally { lock(false); }
}

$('duo').onclick = () => { $('solo').hidden = true; $('net').hidden = false; };
$('back').onclick = () => { $('solo').hidden = false; $('net').hidden = true; };
$('make').onclick = () => online(Array.from(crypto.getRandomValues(new Uint8Array(5)), b => AZ[b % AZ.length]).join(''), false);
$('joinf').onsubmit = e => {
  e.preventDefault();
  const c = cleanCode($('code').value); $('code').value = c;
  c.length === 5 ? online(c, true) : ($('nmsg').textContent = 'الكود فيه 5 حروف أو أرقام.');
};
$('room').onclick = async () => { // invite: share sheet on phones, copied link on computers
  const net = E.net; if (!net) return;
  const site = !window.claude?.use, text = site ? location.href : net.code;
  if (site && E.dev && navigator.share) {
    try { await navigator.share({ title: 'The Great Person', text: 'ألعب معايا. كود الغرفة: ' + net.code, url: text }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(text); E.say(site ? 'تنسخ رابط الدعوة' : 'تنسخ الكود', 'ابعثو لصاحبك. الكود: ' + net.code, 4); }
  catch { E.say(net.code, 'ابعث الكود هاذا لصاحبك', 5); }
};
// leaving to the home screen drops the room's save slot, so solo play uses the solo save again
for (const id of ['homeb', 'endhome', 'deadhome']) $(id).addEventListener('click', () => E.getWorld('sea').resetSaveKey?.());

{ // invite link / last room
  let c = /^#room-([A-Za-z0-9]{5})$/.exec(location.hash)?.[1]; const linked = !!c;
  try { c ||= localStorage.getItem('great-person-last-room'); } catch { }
  if (c) $('code').value = cleanCode(c);
  if (linked) $('duo').onclick();
}

E.startApp('sea');
