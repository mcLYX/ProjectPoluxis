  /* Get current list of items to display (depends on the album stack). */
  function getCurrentListItems() {
    if (!albumStack.length) return manifestItems;
    return albumStack[albumStack.length - 1].songs || [];
  }

  /* Reset album navigation when the whole manifest is replaced. */
  function resetAlbumNav() {
    albumStack = [];
    currentAlbumId = null;
  }
  function goToRoot() {
    if (!albumStack.length) return; /* already at the root list */
    resetAlbumNav();
    currentSongItem = null;
    selectedKey = null;
    selectedItem = null;
    buildMenu(-1); /* list transition slides back from the left */
  }

  function goBack() {
    if (!albumStack.length) return;
    albumStack.pop();
    var parent = albumStack.length ? albumStack[albumStack.length - 1] : null;
    currentAlbumId = parent ? parent.id : null;
    currentSongItem = null;
    selectedKey = null;
    selectedItem = null;
    buildMenu(-1);
  }

  /* Replay the carousel slide-in so entering / leaving an album reads as a list
   * transition. `dir` is 1 when drilling in, -1 when going back.
   * The class is removed, a reflow is forced (otherwise re-adding it would be
   * ignored as a no-op class change and the animation would not restart), then
   * re-added. Browsers without CSS animations (IE9) just ignore it. */
  function playListTransition(dir) {
    if (!chartListEl) return;
    chartListEl.className = 'chart-carousel';
    void chartListEl.offsetWidth;
    chartListEl.className = 'chart-carousel ' + (dir < 0 ? 'chart-carousel--back' : 'chart-carousel--fwd');
  }

  /* Show/hide the top-left album nav and label it with the current album name. */
  function updateMenuNav(inAlbum) {
    if (menuTopEl) menuTopEl.className = 'menu-top' + (inAlbum ? ' menu-top--album' : '');
    if (!menuNavTitleEl) return;
    var name = '';
    if (inAlbum) {
      name = albumStack[albumStack.length - 1].title || '';
    }
    menuNavTitleEl.textContent = name;
  }

  function isSelected(item) {
    return !!selectedItem && selectedItem.id === item.id && selectedItem.type === item.type;
  }

  /* Selecting a card only re-applies selection state — the card elements stay
   * put, so the lift and the action-button reveal animate via CSS transition.
   * For songs this also arms the play state (currentSongItem / difficulty). */
  function selectItem(item) {
    selectedItem = item;
    if (item.type === 'song') {
      currentSongItem = item;
      selectedDiffIdx = 0;
      selectedKey = item.id;
      var scheme = (DEMO_CHARTS[item.id] && DEMO_CHARTS[item.id].metadata && DEMO_CHARTS[item.id].metadata.bgScheme) || item.bgScheme || null;
      if (scheme) Theme.apply(scheme);
    }
    syncSelection();
    clearStatus();
  }

  /* Clear the highlighted card (re-clicking a selected card deselects it). */
  function deselect() {
    selectedItem = null;
    currentSongItem = null;
    selectedKey = null;
    selectedDiffIdx = 0;
    syncSelection();
  }

  function enterAlbum(item) {
    albumStack.push(item);
    currentAlbumId = item.id;
    currentSongItem = null;
    selectedKey = null;
    selectedItem = null;
    buildMenu(1); /* different list — a real rebuild is required here */
  }

  /* Apply the current selection to the already-rendered cards. */
  function syncSelection() {
    activeStartBtn = null;
    var selEl = null;
    for (var i = 0; i < cardRefs.length; i++) {
      var el = cardRefs[i].el;
      var item = cardRefs[i].item;
      var isAlbum = item.type === 'album';
      var sel = isSelected(item);

      el.className = 'chart-card' + (isAlbum ? ' chart-card--album' : '') + (sel ? ' selected' : '');

      /* Difficulty chips live only on the selected card and are (re)built here,
       * so a freshly-selected card plays their insert animation. */
      var box = el.querySelector('.card-diffs');
      if (box && !isAlbum) {
        box.innerHTML = '';
        if (sel && item.difficulties && item.difficulties.length > 0) {
          for (var di = 0; di < item.difficulties.length; di++) {
            var diff = item.difficulties[di];
            var lvl = (typeof diff.level === 'number' && diff.level > 0) ? ' Lv.' + diff.level : '';
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'diff-btn' + (di === selectedDiffIdx ? ' active' : '');
            b.setAttribute('data-role', 'diff');
            b.setAttribute('data-idx', String(di));
            b.textContent = (diff.name || (L('diff') + (di + 1))) + lvl;
            box.appendChild(b);
          }
        }
      }
      if (sel) {
        selEl = el;
        if (!isAlbum) activeStartBtn = el.querySelector('.card-start');
      }
    }
    /* 选中卡片后不做滚动对齐：卡片原地展开，不把轮播滚到“完整可见”位置。 */
  }

  /* `dir` selects the list-transition direction (1 = drilled in, -1 = back). */
  function buildMenu(dir) {
    chartListEl.innerHTML = '';
    cardRefs = [];
    activeStartBtn = null;
    clearStatus(); /* a previous load failure no longer applies to this list */

    var items = getCurrentListItems();
    updateMenuNav(albumStack.length > 0);

    for (var i = 0; i < items.length; i++) {
      (function (item, idx) {
        var isAlbum = item.type === 'album';
        var accent = item.accentColor || CARD_ACCENTS[idx % CARD_ACCENTS.length];
        var title = item.title || 'Unknown';

        var card = document.createElement('div');
        card.className = 'chart-card' + (isAlbum ? ' chart-card--album' : '');
        card.setAttribute('data-role', isAlbum ? 'album' : 'card');

        var kindLabel, meta;
        if (isAlbum) {
          kindLabel = L('albumKw');
          meta = (item.artist || 'Various Artists') + ' · ' + (item.songs ? item.songs.length : 0) + L('songsSuffix');
        } else {
          var n = idx + 1;
          kindLabel = L('trackKw');
          meta = item.artist || 'Unknown';
        }

        /* No cover art: an accent radial glow + a bottom readability veil
         * approximate the full version's look without any image request. */
        card.innerHTML =
          '<div class="card-glow" style="background:radial-gradient(circle at 32% 26%,' +
            withAlpha(accent, 0.34) + ',transparent 68%);"></div>' +
          '<div class="card-veil"></div>' +
          /* Collapsed spine title: rotated top-to-bottom while the card is
           * narrow, cross-fading with .card-body once the card is selected.
           * Lives in the DOM from the start so selection never rebuilds DOM. */
          '<div class="card-title-v">' + title + '</div>' +
          /* Collapsed-only badge: with the narrow spine the horizontal body is
           * hidden, so albums would look exactly like songs. Mirrors the full
           * version's small 专辑 pill on its collapsed album cards. */
          '<div class="card-kind-v">' + kindLabel + '</div>' +
          '<div class="card-body">' +
            '<div class="card-kind">' + kindLabel + '</div>' +
            '<div class="chart-title">' + title + '</div>' +
            '<div class="chart-meta">' + meta + '</div>' +
            (item.bpm ? '<div class="chart-bpm">BPM ' + item.bpm + '</div>' : '') +
            '<div class="card-diffs"></div>' +
          '</div>' +
          '<button type="button" class="btn-start card-start" data-role="start">' +
            (isAlbum ? L('enterAlbum') : L('startGame')) +
          '</button>';

        card.onclick = function (e) {
          var ev = e || window.event;
          var target = ev.target || ev.srcElement;

          /* Difficulty chip: switch difficulty without touching selection. */
          var diffEl = closestRole(target, 'diff');
          if (diffEl) {
            var di = parseInt(diffEl.getAttribute('data-idx'), 10);
            if (!isNaN(di)) {
              selectedDiffIdx = di;
              syncSelection();
              clearStatus();
            }
            return;
          }
          var wasSelected = isSelected(item);
          /* In-card action: songs start the game (selecting first if needed),
           * albums drill in. The button only appears once the card is selected,
           * but this same path also covers IE9. */
          if (closestRole(target, 'start')) {
            if (isAlbum) { enterAlbum(item); return; }
            if (!wasSelected) selectItem(item);
            startGame();
            return;
          }
          /* Plain card click: select, or deselect when it is already selected. */
          if (wasSelected) deselect();
          else selectItem(item);
        };

        chartListEl.appendChild(card);
        cardRefs.push({ el: card, item: item });
      })(items[i], i);
    }

    syncSelection();
    playListTransition(dir);
  }

