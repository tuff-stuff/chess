// "Game modes" page (#/modes): one card per game mode. To add a mode, add an entry to MODES and give it
// an href that starts it (its own route in app.js); entries without an href show as "Coming soon".
import { esc, icon } from './ui.js';

export const MODES = [
  { id: '960', name: 'Chess960', desc: 'The back row starts in one of 960 random orders. No openings to memorize.', players: '2 players', icon: 'shuffle', href: '#/960' },
  { id: 'four', name: '4-player chess', desc: 'Four armies on one big board, everyone for themselves. Last king standing wins.', players: '4 players', icon: 'four', href: '#/four' },
];

export function modesView(view) {
  view.innerHTML = `
  <section class="modes-page">
    <header class="page-head"><h1>Game modes</h1><p class="muted">Other ways to play chess. New modes will show up here.</p></header>
    <div class="modes-grid">
      ${MODES.map(m => `<${m.href ? `a href="${m.href}"` : 'div'} class="card mode-card ${m.href ? '' : 'soon'}" data-mode="${m.id}">
        <span class="mode-ic">${icon(m.icon)}</span><b>${esc(m.name)}</b><p class="muted">${esc(m.desc)}</p>
        <span class="tag">${m.href ? esc(m.players) : 'Coming soon'}</span></${m.href ? 'a' : 'div'}>`).join('')}
      <div class="card mode-card soon"><span class="mode-ic">+</span><b>More coming soon</b><p class="muted">Have an idea for a game mode? Send it with the Feedback button.</p></div>
    </div>
  </section>`;
}
