/* === LiteSkin — in-memory skin packs (textures + hit sounds) ===
 * Imports the same skin.json layout as the full build, but keeps ONE current
 * effective skin in memory. An import patches only the slots it provides:
 * missing/failed slots keep their current value, never reset to built-in.
 * A refresh returns to the built-in look. ZIP parsing reuses liteUnzip.
 * Syntax stays ES3/ES5-friendly: var only, explicit loops, no Map/Set/Promise. */
  var LiteSkin = (function () {
/* LITE_UGC_BEGIN */
    var IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'];
    var AUDIO_EXT = ['mp3', 'ogg', 'm4a', 'wav'];
    var MAP_KEYS = ['tap', 'touch', 'slide', 'projTap', 'projTouch', 'projSlide', 'projection'];
    var SOUND_KEYS = ['tap', 'touch', 'slide'];
/* LITE_UGC_END */
    var currentSkin = { maps: {}, sounds: {} };

/* LITE_UGC_BEGIN */
    function normPath(name) {
      return String(name).replace(/\\/g, '/');
    }
    function extOf(name) {
      var i = name.lastIndexOf('.');
      return i < 0 ? '' : name.slice(i + 1).toLowerCase();
    }
    function mimeFromExt(ext) {
      if (ext === 'svg') return 'image/svg+xml';
      if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
      if (ext === 'mp3') return 'audio/mpeg';
      if (ext === 'ogg') return 'audio/ogg';
      if (ext === 'm4a') return 'audio/mp4';
      if (ext === 'wav') return 'audio/wav';
      if (ext === 'png' || ext === 'webp' || ext === 'gif' || ext === 'bmp') return 'image/' + ext;
      return 'application/octet-stream';
    }
    function inList(list, ext) {
      for (var i = 0; i < list.length; i++) if (list[i] === ext) return true;
      return false;
    }
    function findEntry(entries, ref) {
      var wanted = normPath(ref);
      for (var i = 0; i < entries.length; i++) {
        var name = normPath(entries[i].name);
        if (name === wanted || name.slice(-wanted.length - 1) === '/' + wanted) return entries[i];
      }
      return null;
    }
    function findJsonEntry(entries) {
      for (var i = 0; i < entries.length; i++) {
        var name = normPath(entries[i].name);
        var parts = name.split('/');
        if (parts[parts.length - 1].toLowerCase() === 'skin.json') return entries[i];
      }
      return null;
    }
    function blobFromBytes(data, ext) {
      var parts = new Array(1);
      parts[0] = data;
      try {
        return new Blob(parts, { type: mimeFromExt(ext) });
      } catch (e) {
        /* Safari 5 / old WebKit Blob constructor takes no options. */
        return new Blob(parts);
      }
    }
    function loadImageUrl(url, cb) {
      var img = new Image();
      img.onload = function () { cb(img); };
      img.onerror = function () { cb(null); };
      img.src = url;
    }
    function loadImageBlob(blob, cb) {
      var u = window.URL || window.webkitURL;
      if (u && u.createObjectURL) {
        var url = u.createObjectURL(blob);
        loadImageUrl(url, function (img) {
          try { u.revokeObjectURL(url); } catch (err) { /* old engines lack revoke */ }
          cb(img);
        });
        return;
      }
      var fr = new FileReader();
      fr.onload = function () { loadImageUrl(String(fr.result), cb); };
      fr.readAsDataURL(blob);
    }
    function applyAudio() {
      if (typeof audio !== 'undefined' && audio && typeof audio.applySkinSounds === 'function') {
        audio.applySkinSounds();
      }
    }

    /** Parse one ZIP pack and patch currentSkin only with usable slots. */
    function importZip(file, done) {
      var finish = done || function () {};
      if (!file) { finish(false); return; }
      var fr = new FileReader();
      fr.onerror = function () { finish(false); };
      fr.onload = function () {
        var entries;
        var jsonEntry;
        var manifest;
        try {
          entries = liteUnzip(new Uint8Array(fr.result));
          jsonEntry = findJsonEntry(entries);
          if (!jsonEntry) { finish(false); return; }
          manifest = JSON.parse(liteUtf8Decode(jsonEntry.data));
        } catch (e) {
          finish(false);
          return;
        }

        var refs = [];
        var key;
        var raw;
        if (manifest.maps && typeof manifest.maps === 'object') {
          for (var m = 0; m < MAP_KEYS.length; m++) {
            key = MAP_KEYS[m];
            raw = manifest.maps[key];
            if (typeof raw === 'string' && raw) refs.push({ kind: 'image', slot: key, ref: raw });
          }
        }
        if (manifest.sounds && typeof manifest.sounds === 'object') {
          for (var s = 0; s < SOUND_KEYS.length; s++) {
            key = SOUND_KEYS[s];
            raw = manifest.sounds[key];
            if (typeof raw === 'string' && raw) refs.push({ kind: 'sound', slot: key, ref: raw });
          }
        }
        if (refs.length === 0) { finish(false); return; }

        var nextMaps = {};
        var nextSounds = {};
        var pending = 0;
        var hasAny = false;
        var finalized = false;
        function finalize() {
          if (finalized) return;
          finalized = true;
          if (!hasAny) { finish(false); return; }
          for (var mk in nextMaps) {
            if (Object.prototype.hasOwnProperty.call(nextMaps, mk)) currentSkin.maps[mk] = nextMaps[mk];
          }
          for (var sk in nextSounds) {
            if (Object.prototype.hasOwnProperty.call(nextSounds, sk)) currentSkin.sounds[sk] = nextSounds[sk];
          }
          applyAudio();
          finish(true);
        }

        for (var r = 0; r < refs.length; r++) {
          (function (item) {
            var entry = findEntry(entries, item.ref);
            var ext = extOf(item.ref);
            if (!entry || !inList(item.kind === 'image' ? IMAGE_EXT : AUDIO_EXT, ext)) return;
            var blob = blobFromBytes(entry.data, ext);
            if (item.kind === 'sound') {
              nextSounds[item.slot] = blob;
              hasAny = true;
              return;
            }
            pending++;
            loadImageBlob(blob, function (img) {
              if (img) { nextMaps[item.slot] = img; hasAny = true; }
              pending--;
              if (pending === 0) finalize();
            });
          })(refs[r]);
        }
        if (pending === 0) finalize();
      };
      fr.readAsArrayBuffer(file);
    }
/* LITE_UGC_END */

    function image(slot) { return currentSkin.maps[slot] || null; }
    function projection(type) {
      return image('proj' + type.charAt(0).toUpperCase() + type.slice(1)) || image('projection');
    }
    function soundBlob(slot) { return currentSkin.sounds[slot] || null; }

    return {
/* LITE_UGC_BEGIN */
      importZip: importZip,
/* LITE_UGC_END */
      image: image,
      projection: projection,
      soundBlob: soundBlob,
    };
  })();
