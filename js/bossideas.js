// "Suggest a boss" below the boss list: players petition for a new boss and heart the ideas they like.
import { esc, toast, icon, timeAgo, confirmClick, avatar } from './ui.js';

const MAX_PIC = 55000; // characters of data URL; the database rules allow up to 60k

export function bossIdeas(host, { online, cleanups }) {
  const me = online.me;
  let ideas = [];
  host.innerHTML = `
    <div class="bi-head">
      <h2>Boss ideas</h2>
      <p class="muted small">Who should be the next boss? Suggest one, or like the ideas you want to see.</p>
      <button class="btn btn-primary btn-sm" data-act="suggest">Suggest a boss</button>
    </div>
    <div class="bi-list"></div>`;
  const list = host.querySelector('.bi-list');

  const paint = () => {
    if (!ideas.length) { list.innerHTML = '<p class="muted">No ideas yet. Be the first to suggest a boss.</p>'; return; }
    list.innerHTML = ideas.map(i => {
      const hearts = Object.keys(i.hearts || {}).length, mine = !!i.hearts?.[me.uid];
      const canDelete = i.uid === me.uid || me.admin;
      return `<article class="bi-card">
        ${i.pic ? `<img class="bi-av" src="${esc(i.pic)}" alt="" width="56" height="56">` : avatar(i.boss, 56)}
        <div class="bi-main">
          <b>${esc(i.boss)}</b>
          ${i.elo ? `<small class="muted">Suggested rating: ${i.elo}</small>` : ''}
          ${i.notes ? `<p>${esc(i.notes)}</p>` : ''}
          <small class="muted">Suggested by <a href="#/profile/${esc(i.uid)}">${esc(i.name)}</a> · ${timeAgo(i.at)}</small>
        </div>
        <div class="bi-side">
          <button class="heart ${mine ? 'on' : ''}" data-heart="${esc(i.id)}" aria-pressed="${mine}" aria-label="${mine ? 'Unlike' : 'Like'} this idea (${hearts})">${icon('heart')}<span>${hearts}</span></button>
          ${canDelete ? `<button class="btn btn-sm btn-ghost" data-del="${esc(i.id)}">Delete</button>` : ''}
        </div>
      </article>`;
    }).join('');
  };

  cleanups.push(online.watch('bossIdeas', v => {
    ideas = Object.entries(v || {}).map(([id, i]) => ({ id, ...i })).filter(i => i.boss)
      .sort((a, b) => Object.keys(b.hearts || {}).length - Object.keys(a.hearts || {}).length || b.at - a.at);
    paint();
  }, () => { list.innerHTML = '<p class="muted">Boss ideas couldn’t load.</p>'; }));

  host.onclick = async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'suggest') openSuggest(online);
    else if (b.dataset.heart) {
      const i = ideas.find(x => x.id === b.dataset.heart);
      online.heartBoss(i.id, !i.hearts?.[me.uid]).catch(() => toast('Couldn’t save your like. Try again.'));
    } else if (b.dataset.del) {
      if (!confirmClick(b, 'Delete?')) return;
      online.deleteBossIdea(b.dataset.del).catch(() => toast('Couldn’t delete that idea.'));
    }
  };
}

function openSuggest(online) {
  const dlg = document.getElementById('dialog');
  let pic = null;
  dlg.innerHTML = `
    <form method="dialog" class="dlg bi-dlg" novalidate>
      <h2>Suggest a boss</h2>
      <p class="muted">Players can like your idea. The most liked ones might become real bosses.</p>
      <label class="field-label" for="bi-name">Name</label>
      <input id="bi-name" maxlength="24" autocomplete="off" placeholder="Who should it be?">
      <div class="bi-row">
        <div><label class="field-label">Picture <span class="opt">optional</span></label>
          <div class="bi-pic"><img alt="Picture preview" hidden><label class="btn">Choose<input type="file" accept="image/*" hidden></label></div></div>
        <div><label class="field-label" for="bi-elo">Rating <span class="opt">optional</span></label>
          <input id="bi-elo" type="number" inputmode="numeric" min="100" max="3500" step="50" placeholder="e.g. 2000"></div>
      </div>
      <label class="field-label" for="bi-notes">Notes <span class="opt">optional</span></label>
      <textarea id="bi-notes" maxlength="300" rows="2" placeholder="How should they play? What should they say?"></textarea>
      <p class="form-error" role="alert"></p>
      <div class="dlg-actions"><button class="btn" value="cancel">Cancel</button><button class="btn btn-primary" data-send>Suggest</button></div>
    </form>`;
  const $ = s => dlg.querySelector(s), err = $('.form-error');
  $('input[type=file]').onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f?.type.startsWith('image/')) { err.textContent = 'That file isn’t an image.'; return; }
    try { pic = square(await createImageBitmap(f)); $('.bi-pic img').src = pic; $('.bi-pic img').hidden = false; err.textContent = ''; }
    catch { err.textContent = 'Couldn’t read that image. Try a PNG or JPG.'; }
  };
  $('[data-send]').onclick = async e => {
    e.preventDefault();
    const boss = $('#bi-name').value.trim(), notes = $('#bi-notes').value.trim(), eloText = $('#bi-elo').value.trim();
    const elo = eloText ? Math.round(+eloText) : null;
    if (boss.length < 2) { err.textContent = 'Give your boss a name.'; $('#bi-name').focus(); return; }
    if (eloText && !(elo >= 100 && elo <= 3500)) { err.textContent = 'The rating should be a number from 100 to 3500.'; $('#bi-elo').focus(); return; }
    e.target.disabled = true; err.textContent = '';
    try {
      await online.suggestBoss({ boss, pic, elo, notes });
      dlg.close();
      toast('Thanks! Your boss idea is up.');
    } catch (ex) {
      console.error(ex);
      err.textContent = 'Couldn’t send your idea. Try again in a moment.';
      e.target.disabled = false;
    }
  };
  dlg.showModal();
}

// Center-cropped square picture, small enough for the database.
function square(img) {
  const s = Math.min(img.width, img.height), c = document.createElement('canvas');
  c.width = c.height = 200;
  c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 200, 200);
  let url = c.toDataURL('image/webp', 0.82);
  if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/jpeg', 0.82);
  for (let q = 0.7; url.length > MAX_PIC && q > 0.2; q -= 0.1) url = c.toDataURL('image/jpeg', q);
  return url;
}
