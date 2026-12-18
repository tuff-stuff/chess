// The Customize page: avatar (letter, emoji, piece or photo), colour, frame, banner, bio,
// board theme, accent colour and gameplay settings. Everything saves as soon as it changes.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';
import { esc, avatar, toast, confirmClick, primeLook, primePhoto, AV_COLORS, AV_EMOJI, AV_PIECES, FRAMES, BANNERS, bannerBg, bannerStyle, titleHtml, getCustomTitles } from './ui.js';
import { titleChoices } from './achievements.js';
import { BEATABLE } from './bots.js';
import { BOARDS, PIECE_SETS, ACCENTS, SPEEDS, prefs, setPref } from './prefs.js';
import { clean } from './chat.js';
import { Board } from './board.js';
import { sound } from './sound.js';

const KINDS = [['letter', 'Letter'], ['emoji', 'Emoji'], ['piece', 'Piece'], ['photo', 'Photo']];

export function customizeView(view, { online, cleanups }) {
  const me = online.me;
  const u = me.profile;
  const look = { k: 'letter', c: 'forest', f: 'none', ...(u.look || {}) };
  const custom = { bio: '', banner: 'meadow', ...(u.custom || {}) };
  let photoUrl = null;
  let bannerUrl = null;
  let tab = look.k; // the avatar tab on show; a photo tab with no photo yet doesn't change your look

  view.innerHTML = `
  <section class="customize">
    <header class="page-head cz-head">
      <div><h1>Customize</h1><p class="muted">Make your profile yours. Everything saves as you go.</p></div>
      <span class="saved" aria-live="polite"></span>
    </header>
    <div class="cz-grid">
      <div class="cz-main">
        <div class="card cz-section">
          <h2>Avatar</h2>
          <div class="seg cz-kinds" role="tablist">${KINDS.map(([k, n]) => `<button role="tab" data-kind="${k}">${n}</button>`).join('')}</div>
          <div class="cz-kind-body"></div>
          <h3>Background</h3>
          <div class="swatches cz-colors">${AV_COLORS.map(c => `<button class="swatch" data-color="${c.id}" style="--sw:${c.bg}" aria-label="${c.id}"></button>`).join('')}</div>
          <h3>Frame</h3>
          <div class="cz-frames"></div>
          <h3>Title</h3>
          <p class="muted small">Shown next to your name in games, chat and on your profile. Each badge you earn gives you its title.</p>
          <div class="cz-titles"></div>
        </div>
        <div class="card cz-section">
          <h2>Profile</h2>
          <label class="field-label" for="cz-bio">Bio</label>
          <div class="bio-field"><input id="cz-bio" maxlength="80" placeholder="e.g. Sicilian enjoyer. Bullet only." value="${esc(custom.bio)}" autocomplete="off"><span class="bio-count"></span></div>
          <h3>Banner</h3>
          <div class="cz-banners">${BANNERS.map(b => `<button class="banner-sw" data-banner="${b.id}" style="--bn:${b.bg}"><span>${b.name}</span></button>`).join('')}<button class="banner-sw banner-mine" data-banner="photo" hidden><span>Your image</span></button><label class="banner-sw banner-up"><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden><span class="up-ic">+</span><span class="up-txt">Upload image</span></label></div>
          <button class="btn btn-ghost btn-sm banner-remove" data-act="banner-remove" hidden>Remove banner image</button>
        </div>
        <div class="card cz-section">
          <h2>Board</h2>
          <div class="cz-boards">${BOARDS.map(b => `<button class="board-sw" data-board="${b.id}"><span class="mini" style="--l:${b.light};--d:${b.dark}"></span><span>${b.name}</span></button>`).join('')}</div>
          <h3>Pieces</h3>
          <div class="cz-boards cz-pieces">${PIECE_SETS.map(s => `<button class="board-sw" data-set="${s.id}"><span class="set-prev" data-pieces="${s.id}"><i class="p-wK"></i><i class="p-wN"></i><i class="p-bQ"></i><i class="p-bP"></i></span><span>${s.name}</span></button>`).join('')}</div>
          <h3>Accent colour</h3>
          <div class="swatches cz-accents">${ACCENTS.map(a => `<button class="swatch" data-accent="${a.id}" style="--sw:${a.color}" aria-label="${a.name}" title="${a.name}"></button>`).join('')}</div>
        </div>
        <div class="card cz-section cz-account">
          <h2>Account</h2>
          <form class="acct-name" novalidate>
            <label class="field-label" for="acct-name">Username</label>
            <div class="fr-row"><input id="acct-name" name="name" maxlength="16" autocomplete="off" spellcheck="false" autocapitalize="off" value="${esc(u.name)}"><button class="btn btn-primary">Change username</button></div>
            <p class="muted small">3 to 16 letters, numbers or underscores. You can change it once every 3 days. Sign in with your new username afterwards.</p>
            <p class="acct-msg" role="status"></p>
          </form>
          <form class="acct-pw" novalidate>
            <h3>Change password</h3>
            <input name="current" type="password" autocomplete="current-password" placeholder="Current password" aria-label="Current password">
            <input name="next" type="password" autocomplete="new-password" placeholder="New password" aria-label="New password">
            <input name="next2" type="password" autocomplete="new-password" placeholder="New password again" aria-label="New password again">
            <button class="btn btn-primary">Change password</button>
            <p class="acct-msg" role="status"></p>
          </form>
          <form class="acct-retire" novalidate>
            <h3>Retire account</h3>
            <p class="muted small">Your account is hidden: no one can find it in search, on the leaderboards or in friends lists, and you can’t sign in to it. Your games stay, so your opponents’ history and ratings aren’t affected. Only a site admin can bring it back.</p>
            <input name="pw" type="password" autocomplete="current-password" placeholder="Your password" aria-label="Your password">
            <button class="btn btn-danger">Retire my account</button>
            <p class="acct-msg" role="status"></p>
          </form>
        </div>
        <div class="card cz-section">
          <h2>Gameplay</h2>
          <div class="cz-toggles">
            ${toggle('dots', 'Show legal moves', 'Dots on the squares a piece can move to')}
            ${toggle('coords', 'Show coordinates', 'Letters and numbers on the board edge')}
            ${toggle('premove', 'Premoves', 'Queue one or more moves while your opponent is thinking')}
            ${toggle('autoQueen', 'Auto-queen', 'Promote straight to a queen without asking')}
          </div>
          <h3>Piece animation</h3>
          <div class="seg cz-speed">${SPEEDS.map(s => `<button data-speed="${s.id}">${s.name}</button>`).join('')}</div>
        </div>
      </div>
      <aside class="cz-side">
        <div class="card cz-preview">
          <div class="cz-banner"></div>
          <div class="cz-who"><span class="cz-av"></span><div><b>${esc(u.name)}</b><p class="cz-bio-preview muted"></p></div></div>
        </div>
        <div class="card cz-board-card">
          <div class="cz-board"></div>
          <p class="muted cz-try">Try moving a piece.</p>
        </div>
      </aside>
    </div>
  </section>`;

  const $ = s => view.querySelector(s);
  const $$ = s => view.querySelectorAll(s);

  // ---------- saving ----------
  const savedEl = $('.saved');
  let savedTimer;
  const flash = p => p.then(() => {
    savedEl.textContent = 'Saved';
    savedEl.classList.add('on');
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => savedEl.classList.remove('on'), 1400);
  }).catch(e => { console.error(e); toast('Could not save. Check your connection.'); });
  const debounce = (fn, ms) => { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; };
  const lookToSave = () => Object.fromEntries(Object.entries(look).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const saveLook = debounce(() => flash(online.saveLook(lookToSave())), 250);
  const saveBio = debounce(() => flash(online.saveCustom({ bio: clean(custom.bio.trim()).slice(0, 80) })), 600);

  const changed = () => {
    primeLook(me.uid, lookToSave());
    paint();
    saveLook();
  };

  // ---------- painting ----------
  const paint = () => {
    $$('.cz-kinds button').forEach(b => b.classList.toggle('on', b.dataset.kind === tab));
    $$('.cz-colors .swatch').forEach(b => b.classList.toggle('on', b.dataset.color === look.c));
    $$('.cz-banners .banner-sw').forEach(b => b.classList.toggle('on', b.dataset.banner === custom.banner));
    $$('.cz-boards .board-sw').forEach(b => b.classList.toggle('on', b.dataset.board === prefs.board));
    $$('.cz-pieces .board-sw').forEach(b => b.classList.toggle('on', b.dataset.set === prefs.pieces));
    $$('.cz-accents .swatch').forEach(b => b.classList.toggle('on', b.dataset.accent === prefs.accent));
    $$('.cz-speed button').forEach(b => b.classList.toggle('on', b.dataset.speed === prefs.speed));
    $$('.cz-toggles input').forEach(i => { i.checked = !!prefs[i.dataset.pref]; });
    $('.cz-av').innerHTML = avatar(u.name, 88, me.uid);
    $('.cz-banner').style.background = bannerStyle(custom.banner, bannerUrl);
    const mine = $('.banner-mine');
    mine.hidden = !bannerUrl;
    if (bannerUrl) mine.style.setProperty('--bn', bannerStyle('photo', bannerUrl));
    mine.classList.toggle('on', custom.banner === 'photo' && !!bannerUrl);
    $('.banner-up .up-txt').textContent = bannerUrl ? 'Change image' : 'Upload image';
    $('.banner-remove').hidden = !bannerUrl;
    $('.cz-bio-preview').textContent = custom.bio || 'No bio yet';
    $('.bio-count').textContent = `${custom.bio.length}/80`;
    paintFrames();
    paintTitles();
    paintKind();
  };

  let grants = {}; // custom titles an admin gave you
  const paintTitles = () => {
    const list = titleChoices(me.profile || u, BEATABLE, getCustomTitles(), grants);
    $('.cz-titles').innerHTML = `<button class="title-opt ${look.t ? '' : 'on'}" data-title="none"><span class="muted">No title</span></button>${list.sort((a, b) => b.got - a.got).map(t => `
      <button class="title-opt ${look.t === t.id ? 'on' : ''}" data-title="${esc(t.id)}" ${t.got ? '' : 'disabled'} title="${t.got ? esc(t.how) : `Locked: ${esc(t.how)}`}">
        ${titleHtml(t)}${t.got ? '' : `<small>${esc(t.how)}</small>`}</button>`).join('')}`;
  };

  const paintFrames = () => {
    const prof = me.profile || u;
    $('.cz-frames').innerHTML = FRAMES.map(f => {
      const open = f.test(prof);
      return `<button class="frame-opt ${look.f === f.id ? 'on' : ''}" data-frame="${f.id}" ${open ? '' : 'disabled'} title="${open ? f.name : `Locked: ${f.hint}`}">
        ${avatar(u.name, 44, { ...look, f: f.id, url: photoUrl || undefined })}<span>${f.name}</span>${open ? '' : `<small>${esc(f.hint)}</small>`}</button>`;
    }).join('');
  };

  let kindPainted = null;
  const paintKind = () => {
    const body = $('.cz-kind-body');
    if (kindPainted === tab && tab !== 'photo') {
      body.querySelectorAll('[data-emoji]').forEach(b => b.classList.toggle('on', b.dataset.emoji === look.e));
      body.querySelectorAll('[data-piece]').forEach(b => b.classList.toggle('on', b.dataset.piece === look.p));
      return;
    }
    kindPainted = tab;
    if (tab === 'letter') body.innerHTML = `<p class="muted">Your first initial on your colour. Classic.</p>`;
    if (tab === 'emoji') body.innerHTML = `<div class="emoji-grid">${AV_EMOJI.map(e => `<button data-emoji="${e}" class="${e === look.e ? 'on' : ''}">${e}</button>`).join('')}</div>`;
    if (tab === 'piece') body.innerHTML = `<div class="emoji-grid piece-grid">${AV_PIECES.map(p => `<button data-piece="${p}" class="${p === look.p ? 'on' : ''}" aria-label="${p}"><i class="p-${p}"></i></button>`).join('')}</div>`;
    if (tab === 'photo') {
      body.innerHTML = `<div class="photo-row">
          ${photoUrl ? `<img class="photo-now" src="${photoUrl}" alt="Your photo">` : '<div class="photo-now empty">No photo yet</div>'}
          <div class="photo-actions">
            <label class="btn btn-primary">Upload a photo<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label>
            ${photoUrl ? '<button class="btn btn-ghost" data-act="photo-remove">Remove photo</button>' : ''}
            <p class="muted small">Square crop, shrunk to a small image.</p>
          </div>
        </div>`;
      body.querySelector('input[type=file]').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) cropPhoto(f, 'avatar'); };
    }
  };

  // ---------- events ----------
  view.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.kind) {
      tab = d.kind;
      if (tab === 'emoji') look.e ||= AV_EMOJI[0];
      if (tab === 'piece') look.p ||= 'wN';
      if (tab !== 'photo' || photoUrl) look.k = tab;
      changed();
    } else if (d.emoji) { look.e = d.emoji; look.k = tab = 'emoji'; changed(); sound.play('premove'); }
    else if (d.piece) { look.p = d.piece; look.k = tab = 'piece'; changed(); sound.play('premove'); }
    else if (d.color) { look.c = d.color; changed(); }
    else if (d.frame) { look.f = d.frame; changed(); sound.play('premove'); }
    else if (d.title) { look.t = d.title === 'none' ? '' : d.title; changed(); sound.play('premove'); }
    else if (d.act === 'banner-remove') {
      bannerUrl = null;
      if (custom.banner === 'photo') custom.banner = 'meadow';
      paint();
      flash(Promise.all([online.removeBanner(), online.saveCustom({ banner: custom.banner, bv: null })]));
    }
    else if (d.banner) { custom.banner = d.banner; paint(); flash(online.saveCustom({ banner: custom.banner })); }
    else if (d.board) { setPref('board', d.board); paint(); }
    else if (d.set) { setPref('pieces', d.set); paint(); }
    else if (d.accent) { setPref('accent', d.accent); paint(); }
    else if (d.speed) { setPref('speed', d.speed); paint(); }
    else if (d.act === 'photo-remove') {
      photoUrl = null;
      online.removePhoto();
      look.k = tab = 'letter'; delete look.v;
      kindPainted = null;
      changed();
    }
  });
  view.querySelector('.cz-toggles').addEventListener('change', e => { setPref(e.target.dataset.pref, e.target.checked); board.setPosition(chess.fen(), { animate: false }); });
  const bio = $('#cz-bio');
  bio.addEventListener('input', () => { custom.bio = bio.value; $('.cz-bio-preview').textContent = clean(custom.bio) || 'No bio yet'; $('.bio-count').textContent = `${custom.bio.length}/80`; saveBio(); });

  // ---------- photo ----------
  // mode "avatar": square, 160px. mode "banner": 3:1, 900x300.
  async function cropPhoto(file, mode) {
    const ban = mode === 'banner';
    let img;
    try { img = await createImageBitmap(file); } catch { toast('That image type is not supported. Try a JPG or PNG.'); return; }
    const dlg = document.getElementById('dialog');
    dlg.innerHTML = `
      <form method="dialog" class="dlg crop-dlg">
        <h2>${ban ? 'Crop your banner' : 'Crop your photo'}</h2>
        <p class="muted">Drag to move, slide to zoom.</p>
        <div class="crop-stage ${ban ? 'wide' : ''}"><canvas width="${ban ? 900 : 560}" height="${ban ? 300 : 560}"></canvas>${ban ? '' : '<div class="crop-ring"></div>'}</div>
        <input type="range" min="1" max="4" step="0.01" value="1" aria-label="Zoom">
        <div class="dlg-actions"><button class="btn" value="cancel">Cancel</button><button class="btn btn-primary" data-go>Use photo</button></div>
      </form>`;
    const cv = dlg.querySelector('canvas'), ctx = cv.getContext('2d'), range = dlg.querySelector('input');
    const W = cv.width, H = cv.height;
    const base = Math.max(W / img.width, H / img.height);
    let zoom = 1, cx = img.width / 2, cy = img.height / 2;
    const draw = () => {
      const sc = base * zoom, hw = W / 2 / sc, hh = H / 2 / sc;
      cx = Math.min(Math.max(cx, hw), img.width - hw);
      cy = Math.min(Math.max(cy, hh), img.height - hh);
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      ctx.drawImage(img, cx - hw, cy - hh, hw * 2, hh * 2, 0, 0, W, H);
    };
    draw();
    range.oninput = () => { zoom = +range.value; draw(); };
    let drag = null;
    cv.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY, cx, cy }; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = e => {
      if (!drag) return;
      const k = (W / cv.getBoundingClientRect().width) / (base * zoom);
      cx = drag.cx - (e.clientX - drag.x) * k; cy = drag.cy - (e.clientY - drag.y) * k;
      draw();
    };
    cv.onpointerup = () => { drag = null; };
    cv.onwheel = e => { e.preventDefault(); zoom = Math.min(4, Math.max(1, zoom * (e.deltaY < 0 ? 1.08 : 0.92))); range.value = zoom; draw(); };
    dlg.querySelector('[data-go]').onclick = async e => {
      e.preventDefault();
      const out = document.createElement('canvas');
      out.width = ban ? 900 : 160; out.height = ban ? 300 : 160;
      out.getContext('2d').drawImage(cv, 0, 0, out.width, out.height);
      const limit = ban ? 140000 : 55000;
      let url = out.toDataURL('image/webp', 0.82);
      if (!url.startsWith('data:image/webp')) url = out.toDataURL('image/jpeg', 0.82);
      for (let q = 0.7; url.length > limit && q > 0.2; q -= 0.1) url = out.toDataURL('image/jpeg', q);
      e.target.disabled = true;
      const v = Date.now();
      if (ban) {
        try {
          await online.saveBanner(url, v);
          bannerUrl = url;
          custom.banner = 'photo';
          await online.saveCustom({ banner: 'photo', bv: v });
          paint();
          dlg.close();
        } catch (ex) { console.error(ex); toast(uploadError(ex)); e.target.disabled = false; }
        return;
      }
      try {
        await online.savePhoto(url, v);
        photoUrl = url;
        primePhoto(me.uid, v, url);
        look.k = tab = 'photo'; look.v = v;
        kindPainted = null;
        changed();
        dlg.close();
      } catch (ex) { console.error(ex); toast(uploadError(ex)); e.target.disabled = false; }
    };
    dlg.showModal();
  }

  // ---------- preview board ----------
  const chess = new Chess('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3');
  const board = new Board($('.cz-board'), {
    movable: () => 'both',
    dests: sq => ({ moves: chess.moves({ square: sq, verbose: true }).map(m => ({ to: m.to, promotion: m.promotion })) }),
    onMove: (f, t, p) => {
      const m = chess.move({ from: f, to: t, promotion: p });
      board.setPosition(chess.fen(), { lastMove: [m.from, m.to] });
      sound.play(m.captured ? 'capture' : 'move');
      if (chess.isGameOver()) setTimeout(() => { chess.reset(); board.setPosition(chess.fen()); }, 1200);
    },
  });
  board.setPosition(chess.fen(), { animate: false, lastMove: ['f1', 'c4'] });

  $('.banner-up input').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) cropPhoto(f, 'banner'); };

  // ---------- account ----------
  const say = (form, text, ok) => { const m = form.querySelector('.acct-msg'); m.textContent = text; m.className = `acct-msg ${ok ? 'ok' : 'err'}`; };
  $('.acct-name').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector('button');
    btn.disabled = true;
    try {
      const why = await online.renameUser(f.name.value);
      if (why) say(f, why, false);
      else { say(f, `Done! You’re now ${online.me.name}. Use this name to sign in.`, true); paint(); }
    } catch (ex) { console.error(ex); say(f, 'Couldn’t change it. Has the site owner published the latest database rules?', false); }
    btn.disabled = false;
  };
  $('.acct-retire').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector('button');
    if (!f.pw.value) return say(f, 'Type your password to retire your account.', false);
    if (!confirmClick(btn, 'Click again to retire')) return;
    btn.disabled = true;
    try {
      const fb = await import('./fb.js');
      await fb.checkPassword(f.pw.value);
      await online.retireMe();
      document.getElementById('signout-btn').click();
    } catch (ex) {
      const c = String(ex?.code || '');
      say(f, /invalid-credential|wrong-password/.test(c) ? 'That password is wrong.' : /too-many/.test(c) ? 'Too many tries. Wait a minute and try again.' : 'Couldn’t retire the account. Has the site owner published the latest database rules?', false);
      btn.disabled = false;
    }
  };
  $('.acct-pw').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector('button');
    if (!f.current.value) return say(f, 'Type your current password.', false);
    if (!f.next.value) return say(f, 'Type a new password.', false);
    if (f.next.value !== f.next2.value) return say(f, 'The new passwords don’t match.', false);
    btn.disabled = true;
    try {
      const fb = await import('./fb.js');
      await fb.changePassword(f.current.value, f.next.value);
      f.reset();
      say(f, 'Password changed.', true);
    } catch (ex) {
      const c = String(ex?.code || '');
      say(f, /invalid-credential|wrong-password/.test(c) ? 'Your current password is wrong.' : /too-many/.test(c) ? 'Too many tries. Wait a minute and try again.' : 'Couldn’t change the password. Try again.', false);
    }
    btn.disabled = false;
  };

  // ---------- load the photo, then paint ----------
  if (custom.banner === 'photo' || custom.bv) online.getOnce(`banners/${me.uid}`).then(p => { if (p?.d) { bannerUrl = p.d; paint(); } });
  if (look.v) online.getOnce(`photos/${me.uid}`).then(p => { if (p?.d) { photoUrl = p.d; kindPainted = null; paint(); } });
  paint();
  cleanups.push(() => clearTimeout(savedTimer));
  cleanups.push(online.watch(`titleGrants/${me.uid}`, v => { grants = v || {}; paintTitles(); }, () => {}));
}

// Says why an upload failed: almost always the database rules on Firebase are out of date.
function uploadError(ex) {
  const code = String(ex?.code || ex?.message || '');
  if (/permission/i.test(code)) return 'Upload blocked by the database rules. The site owner needs to publish the latest database.rules.json in Firebase.';
  return 'Could not upload the image. Check your connection and try again.';
}

function toggle(key, title, sub) {
  return `<label class="cz-toggle"><span><b>${title}</b><small>${sub}</small></span><input type="checkbox" class="switch" data-pref="${key}"></label>`;
}
