/**
 * Renders crisp editorial stars (supports 5 and 4.5 ratings cleanly).
 */
function renderStarsSVG(rating) {
  const fullCount = Math.floor(rating);
  const hasHalf = rating - fullCount >= 0.4;
  let html = '';
  const path =
    'M6 0.6L7.56 3.92L11.2 4.38L8.52 6.88L9.22 10.48L6 8.7L2.78 10.48L3.48 6.88L0.8 4.38L4.44 3.92L6 0.6Z';

  for (let i = 0; i < 5; i++) {
    if (i < fullCount) {
      html += `<svg width="11" height="11" viewBox="0 0 12 12" fill="#111111" aria-hidden="true"><path d="${path}"/></svg>`;
    } else if (i === fullCount && hasHalf) {
      const clipId = `half-star-${Math.random().toString(36).slice(2, 8)}`;
      html += `<svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
        <defs><clipPath id="${clipId}"><rect x="0" y="0" width="6" height="12"/></clipPath></defs>
        <path d="${path}" fill="rgba(17,17,17,0.18)"/>
        <path d="${path}" fill="#111111" clip-path="url(#${clipId})"/>
      </svg>`;
    } else {
      html += `<svg width="11" height="11" viewBox="0 0 12 12" fill="rgba(17,17,17,0.18)" aria-hidden="true"><path d="${path}"/></svg>`;
    }
  }
  return html;
}

/**
 * Splits long album titles neatly into crisp 1–2 editorial display lines.
 */
function formatTitleLines(title) {
  if (title.length <= 14) return [title];
  const words = title.split(' ');
  if (words.length <= 1) return [title];
  const mid = Math.ceil(words.length / 2);
  const line1 = words.slice(0, mid).join(' ');
  const line2 = words.slice(mid).join(' ');
  return line2 ? [line1, line2] : [line1];
}

export class EditorialUI {
  constructor(albums, actions) {
    this.albums = albums;
    this.actions = actions;
    this.currentIndex = -1;
    this.indexOpen = false;
    this.renderToken = 0;

    this.elTitleWrap = document.getElementById('meta-title-wrap');
    this.elTable = document.getElementById('meta-table');
    this.elQuotes = document.getElementById('press-quotes');
    this.elCounter = document.getElementById('hud-counter');
    this.elInspectDrawer = document.getElementById('inspect-drawer');
    this.elInspectInner = document.getElementById('inspect-inner');
    this.elInspectHint = document.getElementById('inspect-hint');
    this.elIndexOverlay = document.getElementById('index-overlay');
    this.elIndexList = document.getElementById('index-list');
    this.elPreviewImg = document.getElementById('index-preview-img');
    this.elPreviewCaption = document.getElementById('index-preview-caption');

    this.btnAlbums = document.getElementById('nav-albums');
    this.btnInspect = document.getElementById('nav-inspect');
    this.btnIndex = document.getElementById('nav-index');

    this._buildIndexList();
    this._bindControls();
  }

  _bindControls() {
    document.getElementById('nav-brand').addEventListener('click', () => {
      this.closeIndex();
      this.actions.onExitInspect();
      this.actions.onJumpTo(0);
    });

    this.btnAlbums.addEventListener('click', () => {
      this.closeIndex();
      this.actions.onExitInspect();
    });

    this.btnInspect.addEventListener('click', () => {
      this.closeIndex();
      this.actions.onToggleInspect();
    });

    this.btnIndex.addEventListener('click', () => {
      this.toggleIndex();
    });

    document.getElementById('index-close').addEventListener('click', () => {
      this.closeIndex();
    });

    this.elIndexOverlay.addEventListener('click', (e) => {
      if (e.target === this.elIndexOverlay) this.closeIndex();
    });

    document.getElementById('btn-prev').addEventListener('click', () => this.actions.onStep(-1));
    document.getElementById('btn-next').addEventListener('click', () => this.actions.onStep(1));

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.indexOpen) {
        this.closeIndex();
      }
    });
  }

  _buildIndexList() {
    this.elIndexList.innerHTML = this.albums
      .map(
        (a, idx) => `
        <button class="index-row" type="button" data-idx="${idx}">
          <span class="index-col-no">${a.catalogNo}</span>
          <span class="index-col-title">${a.title}</span>
          <span class="index-col-artist">${a.artist}</span>
          <span class="index-col-label">${a.label}</span>
          <span class="index-col-year">${a.year}</span>
        </button>
      `
      )
      .join('');

    this.elIndexList.querySelectorAll('.index-row').forEach((row) => {
      const idx = Number(row.dataset.idx);
      row.addEventListener('mouseenter', () => this._updateIndexPreview(idx));
      row.addEventListener('focus', () => this._updateIndexPreview(idx));
      row.addEventListener('click', () => {
        this.closeIndex();
        this.actions.onJumpTo(idx);
      });
    });
  }

  _updateIndexPreview(idx) {
    const album = this.albums[idx];
    if (!album) return;
    this.elPreviewImg.src = album.coverUrl;
    this.elPreviewImg.alt = `${album.title} by ${album.artist}`;
    this.elPreviewCaption.textContent = `${album.catalogNo} · ${album.artist} — ${album.title} (${album.year}) · ${album.runtime}`;
  }

  isIndexOpen() {
    return this.indexOpen;
  }

  toggleIndex() {
    if (this.indexOpen) this.closeIndex();
    else this.openIndex();
  }

  openIndex() {
    this.indexOpen = true;
    this.elIndexOverlay.classList.add('is-open');
    this.elIndexOverlay.setAttribute('aria-hidden', 'false');
    this.btnIndex.setAttribute('aria-expanded', 'true');
    const cur = Math.max(0, this.currentIndex);
    this._updateIndexPreview(cur);
    this.elIndexList.querySelectorAll('.index-row').forEach((row) => {
      row.classList.toggle('is-current', Number(row.dataset.idx) === cur);
    });
  }

  closeIndex() {
    if (!this.indexOpen) return;
    this.indexOpen = false;
    this.elIndexOverlay.classList.remove('is-open');
    this.elIndexOverlay.setAttribute('aria-hidden', 'true');
    this.btnIndex.setAttribute('aria-expanded', 'false');
  }

  setInspectState(active, album) {
    document.body.classList.toggle('is-inspecting', active);
    this.btnAlbums.classList.toggle('is-active', !active);
    this.btnInspect.classList.toggle('is-active', active);
    this.elInspectDrawer.setAttribute('aria-hidden', String(!active));
    this.elInspectHint.setAttribute('aria-hidden', String(!active));

    if (active && album) {
      this._renderInspectPanel(album);
    }
  }

  _renderInspectPanel(album) {
    this.elInspectInner.innerHTML = `
      <div class="inspect-kicker">CAT. NO. ${album.catalogNo} · ${album.format}</div>
      <h2 class="inspect-title">${album.title}</h2>
      <div class="inspect-sub">
        <span>${album.artist}</span>
        <span class="inspect-sub-meta">${album.year} · ${album.runtime}</span>
      </div>
      <div class="inspect-pressing">${album.label} — ${album.pressing}</div>
      <ol class="inspect-tracklist">
        ${album.tracks
          .map(
            (t) => `
          <li class="inspect-track">
            <span class="inspect-track-no">${t.no}</span>
            <span class="inspect-track-name">${t.title}</span>
            <span class="inspect-track-dur">${t.duration}</span>
          </li>
        `
          )
          .join('')}
      </ol>
      <div class="inspect-actions">
        <button class="inspect-btn inspect-btn--primary" id="inspect-flip-btn" type="button">Flip Disc 180°</button>
        <button class="inspect-btn" id="inspect-close-btn" type="button">Back to Rail</button>
      </div>
    `;

    document.getElementById('inspect-flip-btn').addEventListener('click', () => {
      this.actions.onFlipDisc();
    });
    document.getElementById('inspect-close-btn').addEventListener('click', () => {
      this.actions.onExitInspect();
    });
  }

  /**
   * Transitions editorial metadata & pull quotes with the signature
   * crisp vertical clip-mask wipe + left-to-right hairline draw animation.
   */
  showAlbum(index, immediate = false) {
    if (index === this.currentIndex && !immediate) return;
    this.currentIndex = index;
    const album = this.albums[index];
    if (!album) return;

    this.elCounter.textContent = `${album.catalogNo} / ${String(this.albums.length).padStart(2, '0')}`;
    const token = ++this.renderToken;

    const mountNew = () => {
      if (token !== this.renderToken) return;

      // 1. Title lines
      const titleLines = formatTitleLines(album.title);
      this.elTitleWrap.innerHTML = titleLines
        .map(
          (line) => `
          <div class="meta-title-line">
            <span class="meta-title-text">${line}</span>
          </div>
        `
        )
        .join('');

      // 2. Hairline-ruled metadata table
      const rows = [
        { label: 'ARTIST', values: [album.artist] },
        { label: 'YEAR', values: [album.year] },
        { label: 'LABEL', values: [album.label] },
        { label: 'PERSONNEL', values: album.credits },
      ];

      this.elTable.innerHTML = rows
        .map(
          (row) => `
          <div class="meta-rule"></div>
          <div class="meta-row">
            <div class="meta-label-mask">
              <span class="meta-label">${row.label}</span>
            </div>
            <div class="meta-val-stack">
              ${row.values
                .map(
                  (v) => `
                <div class="meta-val-mask">
                  <span class="meta-val">${v}</span>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        `
        )
        .join('');

      // 3. Bottom center press quotes
      this.elQuotes.innerHTML = album.quotes
        .map(
          (q) => `
          <article class="quote-block">
            <div class="quote-stars-mask">
              <div class="quote-stars" aria-label="${q.stars} out of 5 stars">${renderStarsSVG(q.stars)}</div>
            </div>
            <div class="quote-source-mask">
              <span class="quote-source">${q.source}</span>
            </div>
            ${q.text
              .split('\n')
              .map(
                (line) => `
              <div class="quote-line-mask">
                <span class="quote-line">${line}</span>
              </div>
            `
              )
              .join('')}
          </article>
        `
        )
        .join('');

      // Trigger staggered editorial reveal next frame
      requestAnimationFrame(() => {
        if (token !== this.renderToken) return;

        this.elTitleWrap.querySelectorAll('.meta-title-text').forEach((el, i) => {
          el.style.transitionDelay = `${i * 55}ms`;
          el.classList.add('is-visible');
        });

        this.elTable.querySelectorAll('.meta-rule').forEach((el, i) => {
          el.style.transitionDelay = `${45 + i * 50}ms`;
          el.classList.add('is-visible');
        });

        this.elTable.querySelectorAll('.meta-label').forEach((el, i) => {
          el.style.transitionDelay = `${75 + i * 48}ms`;
          el.classList.add('is-visible');
        });

        this.elTable.querySelectorAll('.meta-val').forEach((el, i) => {
          el.style.transitionDelay = `${85 + i * 32}ms`;
          el.classList.add('is-visible');
        });

        this.elQuotes.querySelectorAll('.quote-block').forEach((block, bIdx) => {
          const base = 70 + bIdx * 80;
          const stars = block.querySelector('.quote-stars');
          const src = block.querySelector('.quote-source');
          if (stars) {
            stars.style.transitionDelay = `${base}ms`;
            stars.classList.add('is-visible');
          }
          if (src) {
            src.style.transitionDelay = `${base + 40}ms`;
            src.classList.add('is-visible');
          }
          block.querySelectorAll('.quote-line').forEach((ln, lIdx) => {
            ln.style.transitionDelay = `${base + 75 + lIdx * 45}ms`;
            ln.classList.add('is-visible');
          });
        });
      });
    };

    if (immediate) {
      mountNew();
      return;
    }

    // Crisp outgoing clip-wipe before incoming cascade
    const leavingEls = document.querySelectorAll(
      '.meta-title-text, .meta-rule, .meta-label, .meta-val, .quote-stars, .quote-source, .quote-line'
    );
    leavingEls.forEach((el) => {
      el.style.transitionDelay = '0ms';
      el.classList.remove('is-visible');
      el.classList.add('is-leaving');
    });

    window.setTimeout(mountNew, 195);
  }
}
