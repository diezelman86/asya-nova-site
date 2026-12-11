const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const root = path.resolve(__dirname, '../..');
const code = fs.readFileSync(path.join(root, 'assets/js/site.js'), 'utf8');

function page() {
  const dom = new JSDOM('<!doctype html><body><header class="site-header"></header><button data-dl="novogod">Скачать</button><button data-dl="devica" data-kind="minus">Минус</button></body>', { url: 'https://asyanova.ru/', runScripts: 'outside-only' });
  const w = dom.window, calls = [];
  w.ym = (...args) => calls.push(args);
  w.SONGS = {
    novogod: { t: 'Новогодний перезвон', u: 'https://asyanova.ru/music/novogodniy-perezvon/', c: '/cover.jpg', f: '/files/novogodniy-perezvon.mp3' },
    devica: { t: 'Девица-красавица', u: 'https://asyanova.ru/music/devitsa-krasavitsa/', c: '/cover.jpg', f: null }
  };
  // Keep native navigation out of this DOM test, after application handlers run.
  w.document.addEventListener('click', e => { if (e.target.closest('a[href]')) e.preventDefault(); });
  w.eval(code);
  w.document.querySelector('[data-dl="novogod"]').click();
  return { w, calls, close: () => w.close(), count: name => calls.filter(a => a[2] === name).length };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('opening and locked download clicks do not count as MP3 downloads', () => {
  const p = page();
  try {
    assert.equal(p.count('open_download'), 1);
    p.w.document.querySelector('.dl-get').click();
    assert.equal(p.count('download'), 0);
  } finally { p.close(); }
});

test('clipboard fallback selects text inside the active modal', async () => {
  const p = page();
  try {
    let focused = false;
    p.w.document.execCommand = command => {
      const active = p.w.document.activeElement;
      focused = command === 'copy' && active.tagName === 'TEXTAREA' && !!active.closest('.dl-card');
      return focused;
    };
    p.w.document.querySelector('[data-net="share"]').click();
    await tick();
    assert.equal(focused, true);
    assert.equal(p.w.document.querySelector('.dl-get').classList.contains('locked'), false);
    p.w.document.querySelector('.dl-get').click();
    assert.equal(p.count('download'), 1);
    assert.equal(p.calls.find(a => a[2] === 'download')[3].file, '/files/novogodniy-perezvon.mp3');
  } finally { p.close(); }
});

test('failed copy keeps the download locked and shows a usable alternative', async () => {
  const p = page();
  try {
    p.w.document.execCommand = () => false;
    p.w.document.querySelector('[data-net="share"]').click();
    await tick();
    assert.equal(p.w.document.querySelector('.dl-get').classList.contains('locked'), true);
    assert.match(p.w.document.querySelector('.dl-note').textContent, /не удалось/i);
    assert.equal(p.count('download'), 0);
  } finally { p.close(); }
});

test('native clipboard success unlocks once and keeps keyboard focus in modal', async () => {
  const p = page();
  try {
    Object.defineProperty(p.w.navigator, 'clipboard', { value: { writeText: () => Promise.resolve() } });
    p.w.document.querySelector('[data-net="share"]').click();
    await tick();
    assert.equal(p.w.document.querySelector('.dl-get').classList.contains('locked'), false);
    assert.equal(p.count('share'), 1);
    assert.equal(p.count('download'), 0);
    assert.ok(p.w.document.activeElement.closest('.dl-modal'));
  } finally { p.close(); }
});

test('denied native clipboard falls back without losing the download click event', async () => {
  const p = page();
  try {
    Object.defineProperty(p.w.navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('NotAllowedError')) } });
    p.w.document.execCommand = () => p.w.document.activeElement.tagName === 'TEXTAREA';
    p.w.document.querySelector('[data-net="share"]').click();
    await tick();
    assert.equal(p.w.document.querySelector('.dl-get').classList.contains('locked'), false);
    p.w.document.querySelector('.dl-get').click();
    assert.equal(p.count('download'), 1);
  } finally { p.close(); }
});

test('Escape restores background and focus after clipboard fallback', async () => {
  const p = page();
  try {
    const opener = p.w.document.querySelector('[data-dl="novogod"]');
    p.w.document.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    opener.focus(); opener.click();
    p.w.document.execCommand = () => true;
    p.w.document.querySelector('[data-net="share"]').click();
    await tick();
    p.w.document.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(p.w.document.querySelector('.dl-modal').hidden, true);
    assert.equal(p.w.document.activeElement, opener);
    assert.equal(opener.getAttribute('aria-hidden'), null);
    assert.ok(!opener.inert);
    assert.equal(p.w.document.querySelectorAll('textarea').length, 0);
  } finally { p.close(); }
});

test('minus request for the duet still goes to the label', () => {
  const p = page();
  try {
    p.w.document.querySelector('[data-kind="minus"]').click();
    const a = p.w.document.querySelector('.m-label');
    assert.ok(a.href.startsWith('mailto:song@uramusic.ru?'));
    assert.equal(a.hidden, false);
    assert.equal(p.w.document.querySelector('.m-tg').hidden, true);
    assert.equal(p.count('open_minus'), 1);
    assert.equal(p.count('minus_contact'), 0);
  } finally { p.close(); }
});
