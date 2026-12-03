// Captionation en Premiere Pro: emojis, clips, corte por guion y animaciones. Mismos nombres que el lado After Effects.
var PR_TPS = 254016000000;
function pr_time(sec) { var t = new Time(); t.seconds = sec; return t; }
function pr_seq(id) {
    for (var i = 0; i < app.project.sequences.numSequences; i++) if (app.project.sequences[i].sequenceID == id) return app.project.sequences[i];
    return null;
}
function pr_fd(s) { return Number(s.timebase) / PR_TPS; }
function pr_end(s) { return Number(s.end) / PR_TPS; }
function pr_bin(name, parent) {
    var r = parent || app.project.rootItem;
    for (var i = 0; i < r.children.numItems; i++) if (r.children[i].type == ProjectItemType.BIN && r.children[i].name == name) return r.children[i];
    return r.createBin(name);
}
function pr_walk(b, fn) { for (var i = 0; i < b.children.numItems; i++) { var it = b.children[i]; if (it.type == ProjectItemType.BIN) { var r = pr_walk(it, fn); if (r) return r; } else if (fn(it)) return it; } return null; }
function pr_item(id) { return pr_walk(app.project.rootItem, function (it) { return it.nodeId == id; }); }
function pr_norm(p) { return String(p).replace(/\//g, "\\").toLowerCase(); }
function pr_byPath(path) { var p = pr_norm(path); return pr_walk(app.project.rootItem, function (it) { try { return pr_norm(it.getMediaPath()) == p; } catch (e) { return false; } }); }
function pr_import(path, bin) {
    var it = pr_byPath(path);
    if (it) return it;
    app.project.importFiles([new File(path).fsName], true, bin, false);
    return pr_byPath(path);
}
function pr_comp(clip, match) { for (var i = 0; i < clip.components.numItems; i++) if (clip.components[i].matchName == match) return clip.components[i]; return null; }
// Movimiento: 0 posicion, 1 escala, 2 ancho de escala, 3 escala uniforme, 4 rotacion
function pr_motion(clip) { return pr_comp(clip, "AE.ADBE Motion"); }
function pr_opac(clip) { var c = pr_comp(clip, "AE.ADBE Opacity"); return c ? c.properties[0] : null; }
// deja pistas de video suficientes
function pr_tracks(seq, n) {
    if (seq.videoTracks.numTracks >= n) return;
    app.enableQE();
    qe.project.getActiveSequence().addTracks(n - seq.videoTracks.numTracks, seq.videoTracks.numTracks, 0);
}
function pr_free(seq, t0, t1, from) { // primera pista libre en ese tramo
    for (var v = from; v < seq.videoTracks.numTracks; v++) {
        var tr = seq.videoTracks[v], ok = !tr.isLocked();
        for (var i = 0; ok && i < tr.clips.numItems; i++) if (tr.clips[i].start.seconds < t1 - 0.001 && tr.clips[i].end.seconds > t0 + 0.001) ok = false;
        if (ok) return v;
    }
    pr_tracks(seq, seq.videoTracks.numTracks + 1);
    return app.project.activeSequence.videoTracks.numTracks - 1;
}
function pr_at(track, sec) { for (var i = 0; i < track.clips.numItems; i++) { var c = track.clips[i]; if (Math.abs(c.start.seconds - sec) < 0.02) return c; } return null; }
function pr_sel(seq) { var out = [], s = seq.getSelection(), i; for (i = 0; s && i < s.length; i++) if (s[i] && s[i].mediaType == "Video") out.push(s[i]); return out; }

// ================================================================ emojis encima del texto
// em: [{f, px, py (0-1), h (alto en px)}]  calculado por el panel
function pr_emojis(seq, base, s, e, em) {
    var n = 0, bin = pr_bin("Emojis", pr_bin("Captionation"));
    for (var i = 0; i < em.length; i++) {
        var it = pr_import(em[i].f, bin);
        if (!it) continue;
        var t0 = Number(s) / PR_TPS, t1 = Number(e) / PR_TPS, v = pr_free(seq, t0, t1, base + 1), tr = seq.videoTracks[v];
        tr.overwriteClip(it, String(s));
        var c = pr_at(tr, t0);
        if (!c) continue;
        c.end = pr_time(t1);
        var m = pr_motion(c);
        if (m) {
            var px = em[i].h / (em[i].ih || 256) * 100, pS = m.properties[1], pP = m.properties[0];
            pP.setValue([em[i].px, em[i].py], true);
            // entra con un rebote corto
            var inn = c.inPoint.seconds, fd = pr_fd(seq);
            try {
                pS.setTimeVarying(true);
                var K = [[0, 0], [3, 1.18], [5, 0.95], [7, 1]];
                for (var k = 0; k < K.length; k++) { pS.addKey(inn + K[k][0] * fd); pS.setValueAtKey(inn + K[k][0] * fd, px * K[k][1], k == K.length - 1); }
            } catch (x) { pS.setValue(px, true); }
        }
        n++;
    }
    return n;
}

// ================================================================ clips
function clp_source() {
    try {
        var s = app.project.activeSequence, i, a = 1e9, b = -1, sel, n = 0, nm = "";
        if (!s) {
            var pv = app.getCurrentProjectViewSelection(), it = pv && pv.length ? pv[0] : null;
            if (!it || it.type != ProjectItemType.CLIP) return sb_toJSON({ ok: false, err: "Abre una secuencia (o selecciona un video en el panel Proyecto)." });
            s = app.project.createNewSequenceFromClips(it.name, [it], pr_bin("Captionation"));
            return sb_toJSON({ ok: true, kind: "item", id: s.sequenceID, name: it.name, from: 0, to: pr_end(s), layers: [], fps: 1 / pr_fd(s) });
        }
        sel = s.getSelection();
        for (i = 0; sel && i < sel.length; i++) { if (!sel[i] || sel[i].type != 1) continue; a = Math.min(a, sel[i].start.seconds); b = Math.max(b, sel[i].end.seconds); if (!nm) nm = sel[i].name; n++; }
        if (n && b - a > 0.5) return sb_toJSON({ ok: true, kind: "layer", id: s.sequenceID, name: nm, from: a, to: b, layers: [], fps: 1 / pr_fd(s) });
        var E = pr_end(s), x = 0, y = E;
        try { x = s.getInPointAsTime().seconds; y = s.getOutPointAsTime().seconds; } catch (e1) {}
        var io = (x > 0.05 || y < E - 0.05) && y > x + 0.5 && x >= 0;
        if (E < 0.5) return sb_toJSON({ ok: false, err: "La secuencia esta vacia." });
        return sb_toJSON({ ok: true, kind: io ? "area" : "comp", id: s.sequenceID, name: s.name, from: io ? x : 0, to: io ? y : E, layers: [], fps: 1 / pr_fd(s) });
    } catch (e) { return sb_toJSON({ ok: false, err: e.toString() }); }
}
function clp_print(a) {
    try {
        var s = pr_seq(a.id), r = s.name + "|" + a.from.toFixed(2) + "|" + a.to.toFixed(2);
        for (var t = 0; t < s.audioTracks.numTracks; t++) for (var i = 0; i < s.audioTracks[t].clips.numItems; i++) {
            var c = s.audioTracks[t].clips[i];
            r += "|" + c.name + "," + c.start.seconds.toFixed(2) + "," + c.end.seconds.toFixed(2) + "," + c.inPoint.seconds.toFixed(2) + (s.audioTracks[t].isMuted() ? "m" : "");
        }
        return r;
    } catch (e) { return "x" + Math.random(); }
}
function pr_wav(seq, path, from, to) {
    var dirs = [app.path, Folder.startup.fsName, Folder.startup.parent.fsName], pre = null, i, f;
    for (i = 0; i < dirs.length && !pre; i++) {
        f = new File(dirs[i] + "/MediaIO/systempresets/3F3F3F3F_57415645/Waveform Audio 48kHz 16-bit.epr");
        if (f.exists) pre = f.fsName;
    }
    if (!pre) return "err:No encontre el preset WAV de Premiere.";
    var o = new File(path), x = null, y = null;
    if (o.exists) o.remove();
    try { x = seq.getInPointAsTime().seconds; y = seq.getOutPointAsTime().seconds; } catch (e1) {}
    seq.setInPoint(from); seq.setOutPoint(to);
    var r = seq.exportAsMediaDirect(o.fsName, pre, app.encoder.ENCODE_IN_TO_OUT);
    if (x !== null && x > -1000) seq.setInPoint(x);
    if (y !== null && y > -1000) seq.setOutPoint(y);
    return o.exists ? "ok:" + o.fsName : "err:Premiere no genero el audio (" + r + ").";
}
function clp_audio(a, path) { try { var s = pr_seq(a.id); if (!s) return "err:Ya no encuentro la secuencia."; return pr_wav(s, path, a.from, a.to); } catch (e) { return "err:" + e.toString(); } }
function clp_goto(id, t) { try { var s = pr_seq(id); app.project.activeSequence = s; s.setPlayerPosition(String(Math.round(t * PR_TPS))); return "ok:1"; } catch (e) { return "err:" + e.toString(); } }
function pr_clean(s) { return String(s).replace(/[\\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").substr(0, 60); }

// de que medio sale cada tramo de la secuencia; null = hay varias pistas o velocidad cambiada (entonces se anida)
function pr_map(seq, from, to) {
    var out = [], v, i, used = -1, M = 0.002;
    for (v = 0; v < seq.videoTracks.numTracks; v++) {
        var tr = seq.videoTracks[v], mute = false;
        try { mute = tr.isMuted(); } catch (e) {}
        if (mute) continue;
        for (i = 0; i < tr.clips.numItems; i++) {
            var c = tr.clips[i];
            if (c.end.seconds <= from + M || c.start.seconds >= to - M || c.disabled) continue;
            if (used >= 0 && used != v) return null;
            used = v;
            var sp = 1; try { sp = c.getSpeed(); } catch (e2) {}
            if (!c.projectItem || Math.abs(sp - 1) > 0.001 || c.components.numItems > 2) return null;
            try { if (c.isSpeedReversed && c.isSpeedReversed()) return null; if (c.isMGT && c.isMGT()) return null; } catch (e3) {}
            var a = Math.max(from, c.start.seconds), b = Math.min(to, c.end.seconds);
            out.push({ it: c.projectItem, a: c.inPoint.seconds + a - c.start.seconds, n: b - a, t: a });
        }
    }
    out.sort(function (p, q) { return p.t - q.t; });
    var cover = 0; for (i = 0; i < out.length; i++) cover += out[i].n;
    if (!out.length || cover < to - from - 0.1) return null;
    // el audio debe ser el del mismo video
    for (v = 0; v < seq.audioTracks.numTracks; v++) for (i = 0; i < seq.audioTracks[v].clips.numItems; i++) {
        var au = seq.audioTracks[v].clips[i], okA = false;
        if (seq.audioTracks[v].isMuted() || au.disabled || au.end.seconds <= from + M || au.start.seconds >= to - M) continue;
        for (var k = 0; k < out.length; k++) if (au.projectItem && out[k].it.nodeId == au.projectItem.nodeId) okA = true;
        if (!okA) return null;
    }
    return out;
}
// tramo anidado: una subsecuencia con todas sus pistas
function pr_sub(seq, from, to, name, bin) {
    var x = null, y = null;
    try { x = seq.getInPointAsTime().seconds; y = seq.getOutPointAsTime().seconds; } catch (e1) {}
    app.project.activeSequence = seq;
    seq.setInPoint(from); seq.setOutPoint(to);
    var s = seq.createSubsequence(true);
    if (x !== null && x > -1000) seq.setInPoint(x);
    if (y !== null && y > -1000) seq.setOutPoint(y);
    if (!s || s === true) s = app.project.activeSequence;
    s.name = name;
    try { s.projectItem.moveBin(bin); } catch (e2) {}
    return s;
}
// arma una secuencia nueva poniendo tramos de medios uno detras de otro. segs: [{it, a, n}]
function pr_assemble(name, segs, bin, fd) {
    var keep = {}, i, seq = null, at = 0, first = true;
    function io(it, a, b) { it.setInPoint(a, 4); it.setOutPoint(b, 4); }
    for (i = 0; i < segs.length; i++) {
        var g = segs[i], f = Math.max(2, Math.round(g.n / fd));
        io(g.it, g.a, g.a + f * fd);
        keep[g.it.nodeId] = g.it;
        if (first) { seq = app.project.createNewSequenceFromClips(name, [g.it], bin); first = false; seq.name = name; }
        else seq.overwriteClip(g.it, String(Math.round(at * PR_TPS)), 0, 0);
        g.at = at; g.frames = f;
        // el siguiente empieza donde de verdad acabo este
        at = pr_lastEnd(seq);
        g.len = at - g.at;
    }
    for (var k in keep) if (keep.hasOwnProperty(k)) { try { keep[k].clearInPoint(); keep[k].clearOutPoint(); } catch (e) {} }
    return seq;
}
function pr_lastEnd(seq) { var m = 0, tr = seq.videoTracks[0]; for (var i = 0; i < tr.clips.numItems; i++) m = Math.max(m, tr.clips[i].end.seconds); if (!m) { tr = seq.audioTracks[0]; for (i = 0; i < tr.clips.numItems; i++) m = Math.max(m, tr.clips[i].end.seconds); } return m; }
function pr_frame(seq, W, H) {
    var w = Number(seq.frameSizeHorizontal), h = Number(seq.frameSizeVertical);
    if (w == W && h == H) return;
    var st = seq.getSettings(); st.videoFrameWidth = W; st.videoFrameHeight = H; seq.setSettings(st);
    var s = Math.max(W / w, H / h) * 100, tr = seq.videoTracks[0];
    for (var i = 0; i < tr.clips.numItems; i++) { var m = pr_motion(tr.clips[i]); if (m) m.properties[1].setValue(m.properties[1].getValue() * s / 100, true); }
}
function pr_mark(seq, t, txt, color) { try { var m = seq.markers.createMarker(t); m.name = txt.substr(0, 60); m.comments = txt; if (color !== undefined) m.setColorByIndex(color); } catch (e) {} }
function clp_build(a) {
    try {
        var src = pr_seq(a.src.id), i, j, p, done = [], flat = 0, T = 0;
        if (!src) return "err:Ya no encuentro la secuencia.";
        var bin = pr_bin("Clips - " + pr_clean(a.src.name), pr_bin("Captionation")), fd = pr_fd(src);
        for (i = 0; i < a.clips.length; i++) {
            var k = a.clips[i], nm = "Clip " + (i + 1) + " - " + pr_clean(k.title), segs = [], marks = [], nest = false;
            for (p = 0; p < k.parts.length; p++) {
                var q = k.parts[p], ps = q.pieces && q.pieces.length ? q.pieces : [[q.from, q.to]], s0 = segs.length, part = null;
                for (j = 0; j < ps.length; j++) {
                    var f0 = Math.max(q.from, ps[j][0]), f1 = Math.min(q.to, ps[j][1]);
                    if (f1 - f0 < 2 * fd) continue;
                    f0 = Math.round(f0 / fd) * fd; f1 = Math.round(f1 / fd) * fd;
                    var mp = pr_map(src, f0, f1);
                    if (mp) segs = segs.concat(mp);
                    else {
                        nest = true;
                        if (!part) part = { s: pr_sub(src, q.from, q.to, nm + (q.label ? " (" + q.label + ")" : " (base)"), bin), from: q.from };
                        segs.push({ it: part.s.projectItem, a: f0 - part.from, n: f1 - f0 });
                    }
                }
                if (q.label && segs.length > s0) marks.push([s0, q.label.toUpperCase()]);
            }
            if (!segs.length) continue;
            var seq = pr_assemble(nm, segs, bin, fd);
            if (!nest) flat++;
            if (a.format == "v") pr_frame(seq, 1080, 1920); else if (a.format == "q") pr_frame(seq, 1080, 1080);
            pr_mark(seq, 0, k.title + (k.reason ? " - " + k.reason : ""));
            for (p = 0; p < marks.length; p++) if (marks[p][0]) pr_mark(seq, segs[marks[p][0]].at, marks[p][1]); else if (seq.markers.numMarkers) { var m0 = seq.markers.getFirstMarker(); m0.name = marks[p][1]; }
            done.push(seq); T += pr_lastEnd(seq);
        }
        if (!done.length) return "err:No quedo nada para montar.";
        var show = done[0];
        if (a.all && done.length > 1) {
            var L = []; for (i = 0; i < done.length; i++) L.push({ it: done[i].projectItem, a: 0, n: pr_lastEnd(done[i]) });
            show = pr_assemble("Mejores momentos - " + pr_clean(a.src.name), L, bin, fd);
        }
        app.project.openSequence(show.sequenceID);
        return "ok:" + done.length + "|" + T.toFixed(2) + "|" + bin.name + "|" + flat;
    } catch (e) { return "err:" + e.toString() + (e.line ? " (linea " + e.line + ")" : ""); }
}

// ================================================================ corte por guion
function pr_dur(it) { var d = 0; try { d = it.getOutPoint(1).seconds - it.getInPoint(1).seconds; } catch (e) {} if (!(d > 0)) try { d = it.getOutPoint().seconds - it.getInPoint().seconds; } catch (e2) {} return d; }
function cut_list() {
    try {
        var out = [], seen = {}, tot = 0, i, sel = app.getCurrentProjectViewSelection() || [];
        function add(it) {
            if (it.type == ProjectItemType.BIN) { for (var k = 0; k < it.children.numItems; k++) add(it.children[k]); return; }
            var mp = ""; try { mp = it.getMediaPath(); } catch (e) {}
            if (it.type != ProjectItemType.CLIP || seen[it.nodeId] || !/\.(mp4|mov|mxf|mts|m4v|avi|mkv|wav|mp3|m4a)$/i.test(mp)) return;
            seen[it.nodeId] = 1; out.push({ id: it.nodeId, name: it.name, dur: pr_dur(it), path: mp });
        }
        for (i = 0; i < sel.length; i++) add(sel[i]);
        if (!out.length && app.project.activeSequence) { var tr = app.project.activeSequence.videoTracks[0]; for (i = 0; i < tr.clips.numItems; i++) if (tr.clips[i].projectItem) add(tr.clips[i].projectItem); }
        for (i = 0; i < out.length; i++) tot += out[i].dur;
        if (!out.length) return sb_toJSON({ ok: false, err: "Selecciona los videos crudos (o su carpeta) en el panel Proyecto de Premiere." });
        return sb_toJSON({ ok: true, clips: out });
    } catch (e) { return sb_toJSON({ ok: false, err: e.toString() }); }
}
function cut_audio(ids, path) {
    var s = null, prev = app.project.activeSequence;
    try {
        var L = [], i;
        for (i = 0; i < ids.length; i++) { var it = pr_item(ids[i]); if (!it) return "err:Ya no encuentro uno de los crudos en el proyecto."; L.push({ it: it, a: 0, n: pr_dur(it) }); }
        s = app.project.createNewSequenceFromClips("Captionation audio temporal", [L[0].it], pr_bin("Captionation"));
        var at = L[0].n;
        for (i = 1; i < L.length; i++) { s.overwriteClip(L[i].it, String(Math.round(at * PR_TPS)), 0, 0); at += L[i].n; }
        var r = pr_wav(s, path, 0, at);
        app.project.deleteSequence(s); s = null;
        if (prev) try { app.project.openSequence(prev.sequenceID); } catch (e1) {}
        return r;
    } catch (e) { try { if (s) app.project.deleteSequence(s); } catch (e2) {} return "err:" + e.toString() + (e.line ? " (linea " + e.line + ")" : ""); }
}
function cut_build(a) {
    try {
        var segs = [], i, first = pr_item(a.pieces[0].id), fd = 1 / 30;
        var tmp = app.project.createNewSequenceFromClips("Captionation temporal", [first], pr_bin("Captionation"));
        fd = pr_fd(tmp); app.project.deleteSequence(tmp);
        for (i = 0; i < a.pieces.length; i++) {
            var p = a.pieces[i], it = pr_item(p.id);
            if (!it) throw new Error("Ya no encuentro uno de los crudos en el proyecto.");
            var f0 = Math.max(0, Math.floor(p.from / fd + 0.001)), f1 = Math.ceil(p.to / fd - 0.001);
            if (f1 - f0 < 2) continue;
            segs.push({ src: i, it: it, a: f0 * fd, n: (f1 - f0) * fd, phrase: p.phrase, text: p.text });
        }
        if (!segs.length) throw new Error("No quedo nada para montar.");
        var seq = pr_assemble(a.name, segs, pr_bin("Captionation"), fd), last = -2, real = [], tot = pr_lastEnd(seq);
        for (i = 0; i < segs.length; i++) {
            if (segs[i].phrase >= 0 && segs[i].phrase != last) pr_mark(seq, segs[i].at, segs[i].text || "");
            last = segs[i].phrase;
            real.push(segs[i].src + "," + segs[i].a.toFixed(5) + "," + segs[i].len.toFixed(5));
        }
        for (i = 0; i < a.missing.length; i++) {
            var tm = 0; for (var k = 0; k < segs.length; k++) if (segs[k].phrase < a.missing[i].after + 1) tm = segs[k].at + segs[k].len;
            pr_mark(seq, Math.max(0, Math.min(tot - fd, tm)), "FALTA: " + a.missing[i].text, 1);
        }
        app.project.openSequence(seq.sequenceID);
        return "ok:" + segs.length + "|" + tot.toFixed(3) + "|" + real.join(";") + "|" + seq.name;
    } catch (e) { return "err:" + e.toString() + (e.line ? " (linea " + e.line + ")" : ""); }
}

// ================================================================ animaciones
// entradas nativas (fotogramas clave sobre el clip elegido, sirve para texto, imagen y video)
function pr_keys(p, inn, list, hold) {
    p.setTimeVarying(true);
    for (var i = 0; i < list.length; i++) {
        var t = inn + list[i][0];
        p.addKey(t); p.setValueAtKey(t, list[i][1], i == list.length - 1);
        try { p.setInterpolationTypeAtKey(t, hold ? 4 : 5, true); } catch (e) {}
    }
}
function pr_clear(p, v) { try { if (p.isTimeVarying()) { p.setTimeVarying(false); p.setValue(v, true); } } catch (e) {} }
function pr_fx(seq, clip, names) { // agrega un efecto por QE (el nombre depende del idioma)
    app.enableQE();
    var q = qe.project.getActiveSequence(), v, i, n0 = clip.components.numItems, j;
    for (v = 0; v < seq.videoTracks.numTracks; v++) for (i = 0; i < seq.videoTracks[v].clips.numItems; i++) if (seq.videoTracks[v].clips[i].nodeId == clip.nodeId) {
        var qt = q.getVideoTrackAt(v), it = null;
        for (j = 0; j < qt.numItems; j++) { var z = qt.getItemAt(j); if (z && z.type == "Clip" && z.start.ticks == clip.start.ticks) it = z; }
        if (!it) return null;
        for (j = 0; j < names.length; j++) { var ef = qe.project.getVideoEffectByName(names[j]); if (ef && ef.name) { it.addVideoEffect(ef); break; } }
        // el clip cambia de referencia: se vuelve a leer
        var c2 = seq.videoTracks[v].clips[i];
        if (c2.components.numItems > n0) return c2.components[2] || c2.components[c2.components.numItems - 1];
    }
    return null;
}
var PR_LAND = { trails: 0.75, streak: 0.6, lines: 0.7, arcs: 0.8, load: 2.2, wave: 0, blocks: 0, cursor: 1.15, burst: 0, slash: 0.12, arrow: 1.0, mark: 0.6, wipe: 0.5 };
// a: {name, color:[r,g,b], dur, stagger, dir, role, dir0 (carpeta de plantillas)}
function pr_anim(name, a) {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return "err:Abre una secuencia.";
        var fd = pr_fd(seq), D = Math.max(3, a.dur) * fd, sel = pr_sel(seq), ph = Number(seq.getPlayerPosition().ticks) / PR_TPS, i, n = 0, done = [];
        var W = Number(seq.frameSizeHorizontal), H = Number(seq.frameSizeVertical);
        if (/^(neon|flick|drop|stretch|write|pixel|shots)$/.test(name)) {
            if (!sel.length) return "err:Selecciona uno o mas clips (texto, imagen o video) en la linea de tiempo.";
            sel.sort(function (p, q) { return p.start.seconds - q.start.seconds; });
            for (i = 0; i < sel.length; i++) {
                var c = sel[i], m = pr_motion(c), o = pr_opac(c), inn = c.inPoint.seconds + i * a.stagger * fd, r, s0, p0, k;
                if (!m || !o) continue;
                if (ph > c.start.seconds + 0.01 && ph < c.end.seconds - 0.1) inn = c.inPoint.seconds + (ph - c.start.seconds) + i * a.stagger * fd;
                var before = inn > c.inPoint.seconds + fd / 2;
                if (name == "flick") { var V = [0, 100, 0, 35, 100, 0, 100]; r = []; for (k = 0; k < V.length; k++) r.push([k * D / V.length, V[k]]); pr_keys(o, inn, r, true); }
                else if (name == "neon") {
                    pr_keys(o, inn, [[0, 0], [D * 0.15, 80], [D * 0.25, 30], [D * 0.4, 100]]);
                    var b = pr_fx(seq, c, ["Gaussian Blur (Legacy)", "Desenfoque gaussiano (heredado)", "Gaussian Blur", "Desenfoque gaussiano"]); if (b) pr_keys(b.properties[0], inn, [[0, 40], [D, 0]]);
                } else if (name == "drop") {
                    p0 = m.properties[0].getValue(); var sgn = a.dir == "b" ? 1 : -1;
                    pr_keys(m.properties[0], inn, [[0, [p0[0], p0[1] + sgn * 1.1]], [D * 0.45, p0], [D * 0.6, [p0[0], p0[1] + sgn * 0.07]], [D * 0.75, p0], [D * 0.87, [p0[0], p0[1] + sgn * 0.02]], [D, p0]]);
                } else if (name == "stretch") {
                    s0 = m.properties[1].getValue(); var u = m.properties[3]; u.setValue(false, true); m.properties[2].setValue(s0, true);
                    pr_keys(m.properties[1], inn, [[0, s0 * 2.3], [D * 0.35, s0 * 1.3], [D, s0]]); pr_keys(o, inn, [[0, 0], [D * 0.3, 100]]);
                } else if (name == "write") {
                    var cr = pr_fx(seq, c, ["Crop", "Recortar"]); if (!cr) return "err:No encontre el efecto Recortar en tu Premiere.";
                    var IX = { l: 2, r: 0, t: 3, b: 1 }; pr_keys(cr.properties[IX[a.dir] === undefined ? 2 : IX[a.dir]], inn, [[0, 100], [D, 0]]);
                } else if (name == "pixel") {
                    var mo = pr_fx(seq, c, ["Mosaic (Legacy)", "Mosaico (heredado)", "Mosaic", "Mosaico"]); if (!mo) return "err:No encontre el efecto Mosaico en tu Premiere.";
                    pr_keys(mo.properties[0], inn, [[0, 8], [D, 190]]); pr_keys(mo.properties[1], inn, [[0, 8], [D, 190]]); pr_keys(o, inn, [[0, 0], [D * 0.3, 100]]);
                } else {
                    p0 = m.properties[0].getValue(); s0 = m.properties[1].getValue(); var sx = a.dir == "r" ? 1 : -1, rot = m.properties[4];
                    pr_keys(m.properties[0], inn, [[0, [p0[0] + sx * 0.9, p0[1] + 0.15]], [D * 0.7, [p0[0] - sx * 0.02, p0[1]]], [D, p0]]);
                    pr_keys(rot, inn, [[0, sx * 35], [D * 0.75, -sx * 3], [D, rot.getValue()]]); pr_keys(o, inn, [[0, 0], [D * 0.25, 100]]);
                }
                if (before && name != "drop" && name != "flick") try { o.setTimeVarying(true); } catch (eB) {}
                n++;
            }
            return n ? "ok:" + n : "err:Esos clips no admiten movimiento.";
        }
        // trazos y elementos: plantilla encima; como entrada, el clip aparece cuando llega
        var role = a.role || "free", f = new File(a.dir0 + "/anim/CAN " + name + (role == "trans" ? "_t" : "") + (H > W ? " V" : " H") + ".mogrt");
        if (!f.exists) return "err:No encuentro la plantilla de esa animacion. Reinstala Captionation.";
        var when = [];
        if (role == "in") { if (!sel.length) return "err:Selecciona el clip que debe aparecer."; for (i = 0; i < sel.length; i++) when.push(sel[i].start.seconds + i * a.stagger * fd); } else when.push(ph);
        for (i = 0; i < when.length; i++) {
            var base = 0, len = 4; for (var v = 0; v < seq.videoTracks.numTracks; v++) if (seq.videoTracks[v].clips.numItems) base = v;
            var t0 = when[i], tv = pr_free(seq, t0, t0 + len, Math.min(base, seq.videoTracks.numTracks - 1));
            if (seq.videoTracks.numTracks <= tv) pr_tracks(seq, tv + 1);
            var g = seq.importMGT(f.fsName, String(Math.round(t0 * PR_TPS)), tv, 0);
            if (!g) return "err:Premiere no pudo insertar la plantilla.";
            var mc = g.getMGTComponent(), pc = mc ? mc.properties.getParamForDisplayName("Color") : null;
            if (pc) pc.setColorValue(255, a.color[0], a.color[1], a.color[2], true);
            var k1 = 20 / Math.max(3, a.dur);
            try { if (Math.abs(k1 - 1) > 0.02) { app.enableQE(); var qt = qe.project.getActiveSequence().getVideoTrackAt(tv); for (var j = 0; j < qt.numItems; j++) { var z = qt.getItemAt(j); if (z && z.type == "Clip" && Math.abs(Number(z.start.ticks) / PR_TPS - t0) < 0.02) z.setSpeed(k1, "00;00;00;00", false, false, false); } } } catch (eS) {}
            if (role == "in") { var oo = pr_opac(sel[i]); if (oo) { var land = D * (PR_LAND[name] || 0); pr_keys(oo, sel[i].inPoint.seconds, [[0, 0], [Math.max(fd, land), 100]], true); } }
        }
        return "ok:" + when.length;
    } catch (e) { return "err:" + e.toString() + (e.line ? " (linea " + e.line + ")" : ""); }
}
// quita los fotogramas clave de entrada y las plantillas elegidas
function pr_unanim() {
    try {
        var seq = app.project.activeSequence, sel = pr_sel(seq), n = 0;
        if (!sel.length) return "err:Selecciona los clips animados.";
        for (var i = 0; i < sel.length; i++) {
            var c = sel[i];
            if (/^CAN /.test(c.name)) { c.remove(false, false); n++; continue; }
            var m = pr_motion(c), o = pr_opac(c), k;
            if (o) pr_clear(o, 100);
            if (m) for (k = 0; k < 5; k++) if (k != 3) { var p = m.properties[k]; try { if (p.isTimeVarying()) { var ks = p.getKeys(), lv = p.getValueAtKey(ks[ks.length - 1]); p.setTimeVarying(false); p.setValue(lv, true); } } catch (e1) {} }
            for (k = 2; k < c.components.numItems; k++) { var cc = c.components[k]; if (/Crop|Mosaic|Gaussian/i.test(cc.matchName)) { for (var q = 0; q < Math.min(4, cc.properties.numItems); q++) try { if (cc.properties[q].isTimeVarying()) { cc.properties[q].setTimeVarying(false); cc.properties[q].setValue(/Mosaic/i.test(cc.matchName) ? 190 : 0, true); } } catch (e2) {} } }
            n++;
        }
        return "ok:" + n;
    } catch (e) { return "err:" + e.toString(); }
}
