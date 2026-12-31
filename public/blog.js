/* ==========================================================================
   blog.js — فهرست، جستجو، فیلتر و صفحه‌خوان بلاگ تخصصی عرفان فیکس
   ========================================================================== */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const posts = window.BLOG_POSTS || [];

  /* ---------- تم ---------- */
  const THEME_KEY = 'erfanfix-theme';
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) { /* ignore */ }
  }
  (function initTheme() {
    let saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (e) { /* ignore */ }
    const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    applyTheme(saved || (prefersLight ? 'light' : 'dark'));
  })();
  const themeToggle = $('#themeToggle');
  if (themeToggle) themeToggle.addEventListener('click', () => {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  /* ---------- منوی موبایل ---------- */
  const nav = $('#nav');
  const navToggle = $('#navToggle');
  if (navToggle) navToggle.addEventListener('click', () => nav.classList.toggle('open'));
  $$('.nav a').forEach((a) => a.addEventListener('click', () => nav && nav.classList.remove('open')));

  /* ---------- دسته‌ها ---------- */
  const categories = ['همه'].concat(Array.from(new Set(posts.map((p) => p.category))));
  let activeCat = 'همه';
  let searchTerm = '';
  const catBox = $('#blogCats');
  if (catBox) {
    catBox.innerHTML = categories.map((c, i) =>
      `<button class="chip ${i === 0 ? 'active' : ''}" data-cat="${c}">${c}</button>`).join('');
    $$('.chip', catBox).forEach((chip) => {
      chip.addEventListener('click', () => {
        $$('.chip', catBox).forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        activeCat = chip.dataset.cat;
        render();
      });
    });
  }

  const searchInput = $('#blogSearch');
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      searchTerm = searchInput.value.trim();
      render();
    });
  }

  /* ---------- رندر فهرست ---------- */
  const grid = $('#postsGrid');
  const noResults = $('#noResults');
  const reader = $('#reader');

  function filtered() {
    const term = searchTerm.toLowerCase();
    return posts.filter((p) => {
      const matchCat = activeCat === 'همه' || p.category === activeCat;
      const matchTerm = !term || (p.title + ' ' + p.excerpt + ' ' + p.body + ' ' + p.category).toLowerCase().includes(term);
      return matchCat && matchTerm;
    });
  }

  function render() {
    const list = filtered();
    showList();
    grid.innerHTML = list.map((p) => `
      <a class="post-card" href="#${p.slug}">
        <span class="badge brand" style="align-self:flex-start">${p.category}</span>
        <h4>${p.title}</h4>
        <p>${p.excerpt}</p>
        <div class="meta"><span>${p.date}</span><span>·</span><span>${p.readTime} مطالعه</span></div>
      </a>`).join('');
    if (!list.length) noResults.classList.remove('hidden');
    else noResults.classList.add('hidden');
  }

  function showList() {
    reader.classList.add('hidden');
    grid.classList.remove('hidden');
    if (searchInput) searchInput.parentElement.classList.remove('hidden');
  }

  function showReader(slug) {
    const post = posts.find((p) => p.slug === slug);
    if (!post) { showList(); return; }
    grid.classList.add('hidden');
    if (noResults) noResults.classList.add('hidden');
    reader.classList.remove('hidden');
    $('#readerCard').innerHTML = `
      <span class="badge brand">${post.category}</span>
      <h1 style="font-size:clamp(1.4rem,3vw,2rem);margin:.8rem 0 .4rem">${post.title}</h1>
      <div class="row tiny faint" style="margin-bottom:1.4rem">
        <span>${post.date}</span><span>·</span><span>${post.readTime} مطالعه</span><span>·</span>
        <span>نویسنده: تیم فنی عرفان فیکس</span>
      </div>
      <div class="post-body">${post.body}</div>
      <div class="row between" style="margin-top:2rem;padding-top:1rem;border-top:1px solid var(--line)">
        <a href="index.html#request" class="btn btn-primary btn-sm">درخواست تعمیر</a>
        <button class="btn btn-sm btn-outline" onclick="window.print()">چاپ مقاله</button>
      </div>`;
    const related = posts.filter((p) => p.slug !== post.slug &&
      (p.category === post.category || Math.random() > 0.5)).slice(0, 3);
    $('#relatedPosts').innerHTML = related.map((p) => `
      <a class="post-card" href="#${p.slug}">
        <span class="badge brand" style="align-self:flex-start">${p.category}</span>
        <h4 style="font-size:.95rem">${p.title}</h4>
        <div class="meta"><span>${p.readTime} مطالعه</span></div>
      </a>`).join('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  $('#backToList').addEventListener('click', () => {
    history.pushState(null, '', location.pathname);
    showList();
    render();
  });

  window.addEventListener('hashchange', route);
  function route() {
    const slug = location.hash.replace('#', '');
    if (slug) showReader(decodeURIComponent(slug));
    else { showList(); render(); }
  }

  render();
  route();
})();
