// TEMPORARY dark-theme audit (D-265). Delete after the check.
(function () {
  let W = window, D = document, probe;
  function parse(c) {
    const m = c && c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  function lum(c) {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  function blend(top, bottom) { const a = top.a; return { r: top.r * a + bottom.r * (1 - a), g: top.g * a + bottom.g * (1 - a), b: top.b * a + bottom.b * (1 - a), a: 1 }; }
  function bgOf(el) {
    const stack = [];
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const c = parse(W.getComputedStyle(e).backgroundColor);
      if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; }
    }
    let out = { r: 16, g: 20, b: 23, a: 1 };
    for (let i = stack.length - 1; i >= 0; i--) out = blend(stack[i], out);
    return out;
  }
  const inZone = (el) => !!el.closest(".light-zone, .nrf, .cq, .est, .sps, .spg-frame, .sp-svg, .em-body, .cj-mail-body > div");
  const name = (el) => (el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).slice(0, 3).join(".") : "")) + " «" + (el.textContent || "").trim().slice(0, 30) + "»";
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = W.getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.opacity !== "0"; };

  function resolve(el, prop, value) {
    el.appendChild(probe);
    probe.style.cssText = "";
    probe.style.setProperty(prop, value);
    const v = W.getComputedStyle(probe)[prop === "background" ? "backgroundColor" : prop === "background-color" ? "backgroundColor" : "color"];
    probe.remove();
    return v;
  }

  window.__darkAudit = function (win) {
    W = win || window; D = W.document; probe = D.createElement("span");
    const text = [], bright = [], hover = [];
    // Static text contrast and bright patches.
    for (const el of D.querySelectorAll("body *")) {
      if (!visible(el) || inZone(el) || el.closest("svg") || el.closest(".skip-link")) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      const bg = bgOf(el);
      const s = W.getComputedStyle(el);
      const selfBg = parse(s.backgroundColor);
      if (selfBg && selfBg.a > 0.5 && lum(selfBg) > 0.35) { const r = el.getBoundingClientRect(); if (r.width * r.height > 400) bright.push(name(el) + " bg " + s.backgroundColor); }
      if (own) {
        const fg = parse(s.color);
        if (!fg) continue;
        const cr = ratio(blend(fg, bg), bg);
        if (cr < 3) text.push(name(el) + " " + cr.toFixed(2) + " fg " + s.color);
      }
    }
    // Hover rules: what the element would look like on hover.
    const rules = [];
    const walk = (list) => { for (const r of list) { if (r.cssRules && !r.selectorText) { try { walk(r.cssRules); } catch (e) {} } else if (r.selectorText && r.selectorText.includes(":hover")) rules.push(r); } };
    for (const sh of D.styleSheets) { try { walk(sh.cssRules); } catch (e) {} }
    const seen = new Set();
    for (const r of rules) {
      for (const sel of r.selectorText.split(",")) {
        if (!sel.includes(":hover")) continue;
        const base = sel.replace(/:hover/g, "").replace(/:not\(:disabled\)|:not\(\[disabled\]\)|:not\(:focus-within\)/g, "").trim();
        let els; try { els = D.querySelectorAll(base); } catch (e) { continue; }
        const bgDecl = r.style.getPropertyValue("background-color") || r.style.getPropertyValue("background");
        const fgDecl = r.style.getPropertyValue("color");
        if (!bgDecl && !fgDecl) continue;
        for (const el of els) {
          if (!visible(el) || inZone(el) || el.disabled || /\b(active|on|current|sel)\b/.test(el.className) || seen.has(el.toString() + sel + el.textContent)) continue;
          seen.add(el.toString() + sel + el.textContent);
          const base = bgOf(el);
          let bg = base;
          if (bgDecl) { const v = parse(resolve(el.parentElement || el, "background-color", bgDecl.split(" ").length > 1 && !bgDecl.startsWith("rgb") && !bgDecl.includes("(") ? bgDecl.split(" ")[0] : bgDecl)); if (v && v.a > 0) bg = blend(v, bgOf(el.parentElement || el)); }
          const fgRaw = fgDecl ? resolve(el.parentElement || el, "color", fgDecl) : W.getComputedStyle(el).color;
          const fg = parse(fgRaw);
          if (!fg) continue;
          const cr = ratio(blend(fg, bg), bg);
          const hasText = (el.textContent || "").trim().length > 0;
          const weak = bgDecl && !fgDecl && ratio(base, bg) < 1.12;
          if (weak) hover.push("WEAK " + name(el) + " (" + sel.trim().slice(0, 60) + ")");
          else if ((hasText && cr < 3) || lum(bg) > 0.35) hover.push(name(el) + " :hover " + cr.toFixed(2) + " bg " + JSON.stringify([Math.round(bg.r), Math.round(bg.g), Math.round(bg.b)]) + " (" + sel.trim().slice(0, 60) + ")");
        }
      }
    }
    const uniq = (a) => [...new Set(a)].slice(0, 25);
    return { text: uniq(text), bright: uniq(bright), hover: uniq(hover) };
  };
})();
