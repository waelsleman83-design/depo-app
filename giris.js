// Açılış hareketi (Soft UI): yumuşak, kabarık bir damla belirir ve jöle gibi esner;
// küçülüp top olur, kenara yuvarlanır, ince bir raya uzar; rayda simgeler tek tek çıkar;
// ray kenar çubuğuna dönüşürken ana panel raydan açılır, ardından içerik sırayla gelir.
// Depo uygulaması için HADİSE v2'den alındı. Kart veri yüklenene kadar bekler, sonra ~3 sn. Tıklayınca / tuşa basınca atlanır. "Hareketi azalt" açıksa hiç oynamaz.
// Yalnız transform / opacity ve tek tek küçük kutuların boyu oynar → akıcı. Veri yüklemesini bekletmez.
(function () {
  var kok = document.documentElement;
  if (!kok.classList.contains('giris')) return;
  var bitti = false, perde = null, anim = [], zaman = [];
  var YAY = 'cubic-bezier(.34, 1.56, .64, 1)';      // yaylı (hafif taşar)
  var YUM = 'cubic-bezier(.22, 1, .36, 1)';
  var GIR = 'cubic-bezier(.65, 0, .35, 1)';

  function oynat(el, kf, op) { var a = el.animate(kf, op); anim.push(a); return a; }
  function sonra(ms, f) { zaman.push(setTimeout(function () { if (!bitti) f(); }, ms)); }

  function icerikGir() {
    var ogeler = [];
    var panel = document.querySelector('main section.on') || document.querySelector('body>#login:not(.hide),body>#setup:not(.hide)');
    if (panel) [].slice.call(panel.querySelectorAll('h2,.kpi,.card')).filter(function (k) { return !k.parentElement.closest('.card') && k.offsetParent !== null && k.getBoundingClientRect().top < innerHeight; }).slice(0, 10).forEach(function (k) { ogeler.push(k); });
    ogeler.forEach(function (e, i) {
      e.animate([{ opacity: 0, transform: 'translateY(22px) scale(.97)' }, { opacity: 1, transform: 'none' }],
        { duration: 650, delay: 30 + i * 75, easing: YUM, fill: 'backwards' });
    });
    var k = document.getElementById('kenar');
    if (k && k.offsetParent !== null) k.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out', fill: 'backwards' });
  }
  function son(hemen) {
    if (bitti) return; bitti = true;
    zaman.forEach(clearTimeout);
    document.removeEventListener('pointerdown', atla, true);
    document.removeEventListener('keydown', atla, true);
    kok.classList.remove('giris');
    var p = perde; perde = null;
    if (p) {
      if (hemen) p.remove();
      else p.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: 'ease-out', fill: 'forwards' }).onfinish = function () { p.remove(); };
    }
    icerikGir();
  }
  function atla() { anim.forEach(function (a) { try { a.cancel(); } catch (e) {} }); son(true); }

  function basla() {
    if (bitti) return;
    var cs = getComputedStyle(kok), acik = kok.dataset.tema === 'acik';
    var zemin = cs.getPropertyValue('--bg').trim() || (acik ? '#e6e9e3' : '#000');
    var renk = cs.getPropertyValue('--vurgu').trim() || (acik ? '#2c4a66' : '#9dc2f5');
    // Soft UI yüzeyi: bir yanı aydınlık, öbür yanı gölgeli, kabarık
    var YUZ = acik
      ? { bg: 'linear-gradient(145deg, #fbfcfa, #dde1da)', golge: '12px 12px 28px rgba(150, 158, 146, .55), -10px -10px 26px rgba(255, 255, 255, .95), inset 0 2px 3px rgba(255, 255, 255, .9), inset 0 -3px 6px rgba(160, 168, 156, .25)', nokta: '#c9cec5', noktaG: 'inset 1px 1px 2px rgba(140,148,136,.6), inset -1px -1px 2px rgba(255,255,255,.9)' }
      : { bg: 'linear-gradient(145deg, #23281f, #0b0d0a)', golge: '12px 12px 30px rgba(0, 0, 0, .95), -8px -8px 22px rgba(255, 255, 255, .055), inset 0 1px 2px rgba(255, 255, 255, .10), inset 0 -3px 6px rgba(0, 0, 0, .5), 0 0 34px ' + renk + '1f', nokta: renk, noktaG: '0 0 8px ' + renk + '88' };

    perde = document.createElement('div');
    perde.setAttribute('aria-hidden', 'true');
    perde.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:' + zemin + ';pointer-events:none;overflow:hidden;contain:strict';
    kok.appendChild(perde);
    function kutu(css) { var d = document.createElement('div'); d.style.cssText = 'position:absolute;left:0;top:0;background:' + YUZ.bg + ';box-shadow:' + YUZ.golge + ';' + css; perde.appendChild(d); return d; }

    var W = innerWidth, H = innerHeight;

    var D = Math.round(Math.min(130, Math.max(84, Math.min(W, H) * .16)));
    // 0) giriş kartı (videodaki "Sign in" kartı): logo + karşılama + dolan çizgi; sonra kareye, sonra daireye büzülür
    var K = 1050;
    var kw = Math.min(320, W - 40), kh = 214;
    var kart = kutu('left:' + (W / 2 - kw / 2) + 'px;top:' + (H / 2 - kh / 2) + 'px;width:' + kw + 'px;height:' + kh + 'px;border-radius:20px;overflow:hidden;contain:layout paint');
    var ic = document.createElement('div');
    ic.style.cssText = 'position:absolute;left:0;top:0;width:' + kw + 'px;height:' + kh + 'px;padding:30px 30px 0;box-sizing:border-box;font:500 13px var(--font, system-ui);color:' + (acik ? '#4b5248' : '#9aa596');
    ic.innerHTML = '<b style="display:block;font-size:24px;letter-spacing:3px;color:' + (acik ? '#1b1f22' : '#f0f3f6') + '">HADİSE</b><span style="letter-spacing:2px;font-size:12px">DEPO</span>'
      + '<div style="margin-top:20px;font-size:17px;font-weight:650;color:' + (acik ? '#10140f' : '#f0f4f0') + '">Hoş geldiniz</div>'
      + '<div style="margin-top:4px">Depo hazırlanıyor…</div>'
      + '<div style="margin-top:22px;height:6px;border-radius:6px;background:' + (acik ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.07)') + ';box-shadow:' + YUZ.noktaG + ';overflow:hidden"><i style="display:block;height:100%;width:100%;border-radius:6px;transform-origin:0 50%;transform:scaleX(0);background:' + renk + '"></i></div>';
    kart.appendChild(ic);
    oynat(kart, [{ opacity: 0, transform: 'translateY(14px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 380, easing: YUM, fill: 'both' });
    var cizgi = ic.querySelector('i'), t0 = performance.now();
    var dolum = cizgi.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(.88)' }], { duration: 3200, delay: 160, easing: 'cubic-bezier(.2,.6,.3,1)', fill: 'forwards' });
    anim.push(dolum);

    // Veri gelip pano arkada çizilene ve tarayıcı boşalana kadar kart bekler (en az 1,4 sn, en çok 9 sn);
    // böylece asıl hareket veri yüklemesiyle çakışmaz, kare düşmez.
    function hazir() {
      return !!window.__depoHazir;
    }
    (function bekle() {
      if (bitti) return;
      var gecen = performance.now() - t0;
      if (!(gecen >= 9000 || (gecen >= 1400 && hazir()))) { zaman.push(setTimeout(bekle, 120)); return; }
      var bos = window.requestIdleCallback || function (f) { return setTimeout(f, 300); };
      bos(function () {
        requestAnimationFrame(function () { requestAnimationFrame(function () {
          if (bitti) return;
          var simdi = getComputedStyle(cizgi).transform;
          dolum.cancel();
          oynat(cizgi, [{ transform: simdi === 'none' ? 'scaleX(0)' : simdi }, { transform: 'scaleX(1)' }], { duration: 260, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
          sonra(380, devam);
        }); });
      }, { timeout: 700 });
    })();

    function devam() {
    var kenar = document.getElementById('kenar');
    var dikey = !!(kenar && kenar.offsetHeight > kenar.offsetWidth);
    var hedef = (kenar && kenar.offsetWidth > 40) ? kenar : document.body;
    var r = hedef.getBoundingClientRect(), hcs = getComputedStyle(hedef);
    var hRad = parseFloat(hcs.borderTopRightRadius) || 0;
    var ana = document.querySelector('body>#app:not(.hide),body>#login:not(.hide),body>#setup:not(.hide)'), ar = ana ? ana.getBoundingClientRect() : null;
    sonra(0, function () {
      oynat(ic, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.92)' }], { duration: 160, fill: 'forwards' });
      var kare = 118;
      oynat(kart, [
        { left: (W / 2 - kw / 2) + 'px', top: (H / 2 - kh / 2) + 'px', width: kw + 'px', height: kh + 'px', borderRadius: '20px' },
        { left: (W / 2 - kare / 2) + 'px', top: (H / 2 - kare / 2) + 'px', width: kare + 'px', height: kare + 'px', borderRadius: '26px', offset: .55 },
        { left: (W / 2 - D / 2) + 'px', top: (H / 2 - D / 2) + 'px', width: D + 'px', height: D + 'px', borderRadius: (D / 2) + 'px' }
      ], { duration: 330, easing: 'cubic-bezier(.6,0,.3,1)', fill: 'forwards' });
    });
    sonra(K - 720, function () { kart.remove(); damla.style.opacity = '1'; });

    // 1) damla: kart daireye dönünce jöle gibi esner, sallanır
    var cx = W / 2, cy = H / 2;
    var damla = kutu('width:' + D + 'px;height:' + D + 'px;border-radius:50%;will-change:transform;opacity:0');
    var T = function (x, y, sx, sy, rot) { return 'translate(' + (x - D / 2) + 'px,' + (y - D / 2) + 'px) rotate(' + (rot || 0) + 'deg) scale(' + sx + ',' + (sy == null ? sx : sy) + ')'; };
    oynat(damla, [
      { transform: T(cx, cy, 1) },
      { transform: T(cx, cy, 1.14, 1.06), offset: .22 },
      { transform: T(cx, cy, .9, 1.1), offset: .36 },
      { transform: T(cx, cy, 1.04, .97), offset: .48 },
      { transform: T(cx, cy, 1.32, .74, -16), offset: .66 },      // yana yatıp yassılaşır
      { transform: T(cx, cy, .88, 1.12, 6), offset: .82 },
      { transform: T(cx, cy, 1, 1, 0), offset: 1 }
    ], { duration: 620, delay: K - 720, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards' });

    // 2) küçülüp top olur, hedefe yuvarlanır (yolda uzar, varınca basılır)
    var top = 34, ks = top / D;
    var tx = dikey ? r.left + Math.min(r.width, 60) / 2 + 4 : r.left + r.width / 2;
    var ty = dikey ? r.top + r.height / 2 : r.top + r.height / 2;
    var yon = tx < cx ? -1 : 1, yol = Math.hypot(tx - cx, ty - cy), donus = yon * (yol / (Math.PI * top)) * 360;
    sonra(K - 720 + 620, function () {
      oynat(damla, [
        { transform: T(cx, cy, 1) },
        { transform: T(cx, cy, ks * 1.15, ks * .9), offset: .3 },
        { transform: T(cx, cy, ks), offset: .42 },
        { transform: T(cx + (tx - cx) * .55, cy + (ty - cy) * .55, ks * 1.3, ks * .82, donus * .55), offset: .74 },   // hızlanınca uzar
        { transform: T(tx, ty, ks * .82, ks * 1.2, donus), offset: .9 },                                            // varınca basılır
        { transform: T(tx, ty, ks, ks, donus), offset: 1 }
      ], { duration: 720, easing: GIR, fill: 'forwards' });
    });

    // 3) ince raya uzar (kenar çubuğunun boyunca), rayda simgeler tek tek çıkar
    var RAY = 22;
    var rayUzun = dikey ? Math.min(r.height - 16, H - 16) : Math.min(r.width - 16, W - 16);
    var ray = kutu('width:' + top + 'px;height:' + top + 'px;border-radius:' + top + 'px;opacity:0;display:flex;' + (dikey ? 'flex-direction:column;' : '') + 'align-items:center;justify-content:flex-start;gap:16px;padding:' + (dikey ? '64px 0' : '0 64px') + ';box-sizing:border-box;overflow:hidden;contain:layout paint');
    function rayKoy(w, h) { ray.style.width = w + 'px'; ray.style.height = h + 'px'; ray.style.transform = 'translate(' + (tx - w / 2) + 'px,' + (ty - h / 2) + 'px)'; }
    rayKoy(top, top);
    var noktalar = [];
    for (var i = 0; i < 6; i++) { var n = document.createElement('i'); n.style.cssText = 'flex:none;width:9px;height:9px;border-radius:50%;background:' + YUZ.nokta + ';box-shadow:' + YUZ.noktaG + ';transform:scale(0)'; ray.appendChild(n); noktalar.push(n); }
    sonra(K - 720 + 1340, function () {
      ray.style.opacity = '1'; damla.style.opacity = '0';
      var A = dikey ? [top, top] : [top, top], B = dikey ? [RAY, rayUzun] : [rayUzun, RAY];
      var kf = [
        { width: A[0] + 'px', height: A[1] + 'px', transform: 'translate(' + (tx - A[0] / 2) + 'px,' + (ty - A[1] / 2) + 'px)' },
        { width: B[0] + 'px', height: (dikey ? B[1] * 1.04 : B[1]) + 'px', transform: 'translate(' + (tx - B[0] / 2) + 'px,' + (ty - (dikey ? B[1] * 1.04 : B[1]) / 2) + 'px)', offset: .75 },
        { width: B[0] + 'px', height: B[1] + 'px', transform: 'translate(' + (tx - B[0] / 2) + 'px,' + (ty - B[1] / 2) + 'px)' }
      ];
      if (!dikey) { kf[1].width = (B[0] * 1.03) + 'px'; kf[1].height = B[1] + 'px'; kf[1].transform = 'translate(' + (tx - B[0] * 1.03 / 2) + 'px,' + (ty - B[1] / 2) + 'px)'; }
      oynat(ray, kf, { duration: 460, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' });
      noktalar.forEach(function (n, j) {
        oynat(n, [{ transform: 'scale(0)' }, { transform: 'scale(1.35)', offset: .6 }, { transform: 'scale(1)' }], { duration: 320, delay: 300 + j * 65, easing: 'ease-out', fill: 'forwards' });
      });
    });

    // 4) ray kenar çubuğuna dönüşür; ana panel raydan açılır
    sonra(K - 720 + 1940, function () {
      var bx = tx - (dikey ? RAY : rayUzun) / 2, by = ty - (dikey ? rayUzun : RAY) / 2;
      noktalar.forEach(function (n) { oynat(n, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }); });
      oynat(ray, [
        { width: (dikey ? RAY : rayUzun) + 'px', height: (dikey ? rayUzun : RAY) + 'px', transform: 'translate(' + bx + 'px,' + by + 'px)', borderRadius: '18px' },
        { width: r.width + 'px', height: r.height + 'px', transform: 'translate(' + r.left + 'px,' + r.top + 'px)', borderRadius: hRad + 'px' }
      ], { duration: 480, easing: YUM, fill: 'forwards' });
      if (dikey && ar && ar.width > 200) {   // ana panel: rayın sağ kenarından açılan yumuşak kart
        var pl = r.right + 10, pt = r.top + (hRad ? 0 : 10), pw = Math.max(0, ar.right - pl - 10), ph = r.height - (hRad ? 0 : 20);
        var pano = kutu('width:' + pw + 'px;height:' + ph + 'px;border-radius:22px;transform-origin:0 50%;transform:translate(' + pl + 'px,' + pt + 'px) scaleX(0);opacity:.0');
        oynat(pano, [
          { transform: 'translate(' + pl + 'px,' + pt + 'px) scaleX(.02)', opacity: 0 },
          { transform: 'translate(' + pl + 'px,' + pt + 'px) scaleX(1.01)', opacity: 1, offset: .8 },
          { transform: 'translate(' + pl + 'px,' + pt + 'px) scaleX(1)', opacity: 1 }
        ], { duration: 520, delay: 90, easing: YUM, fill: 'forwards' });
      }
    });

    // 5) gerçek pano gelir
    sonra(K - 720 + 2520, function () { son(false); });

    }

    document.addEventListener('pointerdown', atla, true);
    document.addEventListener('keydown', atla, true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { requestAnimationFrame(basla); });
  else requestAnimationFrame(basla);
})();
