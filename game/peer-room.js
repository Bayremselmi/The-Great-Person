// Online rooms for the game on its own website. Two browsers talk directly (WebRTC);
// PeerJS's free public server is only used to introduce them to each other.
// Whoever arrives first holds the room's id, the second connects to it. If either one
// drops, both keep trying, so the same code always brings them back together.
import { Peer } from 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/+esm';

const wait = ms => new Promise(r => setTimeout(r, ms));
const me = Math.random().toString(36).slice(2, 14); // this page
const PREFIX = 'the-great-person-';
const STALE = 12000;

export default {
  join(name) {
    return new Promise((resolve, reject) => {
      let mine = {}, link = null, friend = null, heardAt = 0, left = false, peer = null, settled = false, lastSend = 0;
      const subs = new Set();
      const self = () => ({ peer: me, kind: 'viewer', sameTab: true, presence: mine });
      const peers = () => friend ? [self(), friend] : [self()];
      const fire = () => { const c = { peers: peers() }; subs.forEach(f => f(c)); };
      const send = () => { if (link?.open) { lastSend = Date.now(); try { link.send({ from: me, presence: mine }); } catch { } } };
      const unlink = () => { const l = link; link = friend = null; try { l?.close(); } catch { } fire(); };
      const leave = async () => { if (left) return; left = true; clearInterval(beat); removeEventListener('pagehide', bye); bye(); link = friend = null; };
      const bye = () => { try { link?.send({ bye: 1 }); } catch { } try { peer?.destroy(); } catch { } };
      const fail = e => { if (settled) return; settled = true; reject(e); leave(); };
      const ready = () => { if (settled) return; settled = true; resolve(room); };
      const room = {
        name, peers, leave,
        presence: async p => { mine = { ...mine, ...p }; send(); },
        onPeers: f => { subs.add(f); queueMicrotask(fire); return () => subs.delete(f); },
      };
      const beat = setInterval(() => { if (Date.now() - lastSend > 900) send(); if (link && Date.now() - heardAt > STALE) unlink(); }, 1000);
      addEventListener('pagehide', bye);
      addEventListener('pageshow', e => { if (e.persisted && !left) location.reload(); });

      function attach(c) { // an open connection to the friend
        link = c; heardAt = Date.now(); send();
        c.on('data', d => {
          if (c !== link || !d || typeof d !== 'object') return;
          heardAt = Date.now();
          if (d.full) return fail(new Error('full'));
          if (d.bye) return unlink();
          if (typeof d.from === 'string' && d.presence && typeof d.presence === 'object') { friend = { peer: d.from, kind: 'viewer', sameTab: false, presence: d.presence }; fire(); }
        });
        c.on('close', () => { if (c === link) unlink(); });
        c.on('error', () => { if (c === link) unlink(); });
      }
      const host = () => new Promise(done => { // resolves with the reason it ended
        const p = peer = new Peer(PREFIX + name);
        const end = why => { clearInterval(watch); if (!p.destroyed) p.destroy(); done(why); };
        const watch = setInterval(() => { if (left) return end('left'); if (p.disconnected && !p.destroyed && p.open === false && !link && lost++ > 3) end('network'); }, 1500); let lost = 0;
        p.on('open', () => { lost = 0; ready(); });
        p.on('connection', c => c.on('open', () => {
          const same = friend && c.metadata?.me === friend.peer, quiet = Date.now() - heardAt > 6000;
          if (link?.open && !same && !quiet) { c.send({ full: 1 }); setTimeout(() => c.close(), 1500); return; }
          const old = link; link = null; try { old?.close(); } catch { } attach(c);
        }));
        p.on('disconnected', () => { if (!left && !p.destroyed) setTimeout(() => { try { if (!p.destroyed && p.disconnected) p.reconnect(); } catch { } }, 1500); });
        p.on('error', e => { if (e.type === 'unavailable-id') { if (!link) end('taken'); } else if (!p.open && !link) end('network'); });
      });
      const guest = () => new Promise(done => {
        const p = peer = new Peer(); let c = null, over = false;
        const end = () => { if (over) return; over = true; clearInterval(watch); clearTimeout(slow); if (!p.destroyed) p.destroy(); done(); };
        const slow = setTimeout(() => { if (!c?.open) end(); }, 9000);
        const watch = setInterval(() => { if (left || (c?.wasOpen && link !== c)) end(); }, 500);
        p.on('open', () => { c = p.connect(PREFIX + name, { serialization: 'json', reliable: true, metadata: { me } }); c.on('open', () => { c.wasOpen = true; attach(c); setTimeout(() => { if (link === c) ready(); }, 700); }); c.on('close', end); c.on('error', end); });
        p.on('error', () => { if (!c?.wasOpen) end(); });
      });
      (async () => {
        setTimeout(() => fail(new Error('timeout')), 24000);
        while (!left) { const why = await host(); if (left) break; if (why === 'taken') await guest(); await wait(600 + Math.random() * 900); }
      })();
    });
  }
};
