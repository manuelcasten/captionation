// Genera los .mogrt de Trazos y Elementos (sueltos y como transicion) para Premiere, con el mismo motor del panel de After Effects.
// Lo llama installer/construir-plantillas-anim.ps1 con SB_OUTDIR y SB_DIR ya definidos (host_ae.jsx cargado en ambito global).
var PA_LOG = [];
function pa_err(x) { try { return x.message ? x.message.toString() + " l." + x.line : x.toString(); } catch (e) { return "?"; } }
function pa_comp(name, W, H) {
    var c = app.project.items.addComp(name, W, H, 1, 4, 30);
    c.bgColor = [0, 0, 0];
    c.openInViewer();
    return c;
}
// todo color igual al de acento pasa a depender del control "Color"
function pa_link(g, col, st) {
    for (var i = 1; i <= g.numProperties; i++) {
        var p = g.property(i);
        if (!p) continue;
        if (p.propertyType === PropertyType.PROPERTY) {
            var isC = false;
            try { isC = p.propertyValueType === PropertyValueType.COLOR; } catch (e) {}
            if (!isC || !p.canSetExpression) continue;
            var v = null;
            try { v = p.numKeys ? p.keyValue(1) : p.value; } catch (e1) { continue; }
            if (Math.abs(v[0] - col[0]) < 0.02 && Math.abs(v[1] - col[1]) < 0.02 && Math.abs(v[2] - col[2]) < 0.02 && !p.expressionEnabled) {
                try { p.expression = 'var q = thisComp.layer("CONTROL").effect(1)(1); [q[0], q[1], q[2], 1];'; st.n++; } catch (e2) {}
            } else if (p.expressionEnabled) st.x++;
        } else pa_link(p, col, st);
    }
}
function pa_make(id, anim, o, W, H) {
    var nm = "CAN " + id + (H > W ? " V" : " H"), c = pa_comp(nm, W, H), L = null, i, r, st = { n: 0, x: 0 };
    var need = o.role == "trans" || anim == "trails" ;
    if (need) { L = c.layers.addSolid([0, 0, 0], "BASE", W, H, 1, 4); }
    c.time = 0;
    for (i = 1; i <= c.numLayers; i++) c.layer(i).selected = need;
    o.color = "#0a5cff"; o.dur = 20; o.width = 1; o.stagger = 3; o.seed = 4321; o.speed = 100; o.scale = 100;
    r = cpt_run(anim, o);
    if (r.indexOf("ok") !== 0) return nm + ": " + r;
    // la capa base no se exporta: en Premiere el video de abajo hace ese papel
    for (i = c.numLayers; i >= 1; i--) if (c.layer(i).name == "BASE") { c.layer(i).enabled = false; c.layer(i).audioEnabled = false; }
    var n = c.layers.addNull(4);
    n.name = "CONTROL"; n.enabled = false;
    n.property("ADBE Effect Parade").addProperty("ADBE Color Control").name = "Color";
    n.property("ADBE Effect Parade").property(1).property(1).setValue([10 / 255, 92 / 255, 1]);
    for (i = 1; i <= c.numLayers; i++) if (c.layer(i).name != "CONTROL") pa_link(c.layer(i), [10 / 255, 92 / 255, 1], st);
    try { c.openInEssentialGraphics(); } catch (e) {}
    c.motionGraphicsTemplateName = nm;
    c.layer("CONTROL").property("ADBE Effect Parade").property(1).property(1).addToMotionGraphicsTemplateAs(c, "Color");
    PA_LOG.push(nm + " colores " + st.n + (st.x ? " con expresion " + st.x : "") + " capas " + c.numLayers);
    return null;
}
function pa_find(nm) { for (var i = 1; i <= app.project.numItems; i++) if (app.project.item(i) instanceof CompItem && app.project.item(i).name == nm) return app.project.item(i); return null; }
function pa_all() {
    var T = [["trails", "trails", { role: "free", path: "azar" }], ["streak", "streak", { role: "free", path: "ola" }], ["lines", "lines", { role: "free", dir: "l" }], ["arcs", "arcs", { role: "free" }],
        ["load", "load", { role: "free", kind: "round" }], ["wave", "wave", { role: "free" }], ["blocks", "blocks", { role: "free", dir: "lt" }], ["cursor", "cursor", { role: "free", kind: "arrow" }],
        ["burst", "burst", { role: "free", kind: "dia" }], ["slash", "slash", { role: "free", dir: "l" }], ["arrow", "arrow", { role: "free", dir: "l" }], ["mark", "mark", { role: "free", kind: "circle" }], ["wipe", "wipe", { role: "free", dir: "l" }], ["spark", "spark", { role: "free" }], ["spark_t", "spark", { role: "trans" }],
        ["trails_t", "trails", { role: "trans", path: "azar" }], ["lines_t", "lines", { role: "trans", dir: "l" }], ["arcs_t", "arcs", { role: "trans" }], ["wave_t", "wave", { role: "trans" }],
        ["blocks_t", "blocks", { role: "trans", dir: "lt" }], ["burst_t", "burst", { role: "trans", kind: "dia" }], ["slash_t", "slash", { role: "trans", dir: "l" }], ["wipe_t", "wipe", { role: "trans", dir: "l" }]];
    var F = [[1080, 1920], [1920, 1080]], i, f, names = [], e;
    for (f = 0; f < 2; f++) for (i = 0; i < T.length; i++) {
        var o = {}; for (var k in T[i][2]) if (T[i][2].hasOwnProperty(k)) o[k] = T[i][2][k];
        try { e = pa_make(T[i][0], T[i][1], o, F[f][0], F[f][1]); } catch (x) { e = T[i][0] + ": " + pa_err(x); }
        if (e) PA_LOG.push("FALLO " + e); else names.push("CAN " + T[i][0] + (f === 0 ? " V" : " H"));
    }
    var pj = new File(Folder.temp.fsName + "/sb_anim.aep"), ex;
    app.project.save(pj);
    var dir = new Folder($.global.SB_OUTDIR); if (!dir.exists) dir.create();
    for (i = 0; i < names.length; i++) {
        try {
            if ($.global.SB_SKIP && new File(dir.fsName + "/" + names[i] + ".mogrt").exists) continue;
            // exportar altera el proyecto abierto (lo reduce a esa composicion): cada una parte del archivo guardado
            app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.open(pj);
            var c = pa_find(names[i]);
            if (!c) throw new Error("no esta en el proyecto");
            c.openInViewer(); try { c.openInEssentialGraphics(); } catch (e1) {}
            app.project.save(new File(Folder.temp.fsName + "/sb_anim_x.aep"));
            var tmp = new Folder(Folder.temp.fsName + "/sbx_" + new Date().getTime() + "_" + i), ok = c.exportAsMotionGraphicsTemplate(true, tmp.fsName), made = null;
            for (var w = 0; w < 40 && !made; w++) { var fl = tmp.exists ? tmp.getFiles("*.mogrt") : []; if (fl.length) made = fl[0]; else $.sleep(300); }
            if (made) { $.sleep(400); var d = new File(dir.fsName + "/" + names[i] + ".mogrt"); if (d.exists) d.remove(); made.copy(d.fsName); } else PA_LOG.push("FALLO export " + names[i] + " " + ok);
        } catch (x2) { PA_LOG.push("FALLO " + names[i] + " " + pa_err(x2)); }
    }
}
