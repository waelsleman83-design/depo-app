// Depo işlemleri. Her işlem tek transaction: ya hepsi olur ya hiçbiri.
// Aynı uid ikinci kez gelirse (ağ koptu, telefon tekrar gönderdi) yeniden uygulanmaz.
// Uygulamadaki apply() ile aynı mantık; ikisi birlikte değiştirilmeli.

const ISCI = ["stok", "topla", "sifirla", "bitir", "yerlestir"];
const KOLON = ["shelves", "products", "stock", "orders", "invoices"];

const key = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, (c) => "~" + c.charCodeAt(0).toString(16));

function getDoc(tx, col, k) {
  try {
    return tx.findFirstRecordByFilter("docs", "col = {:c} && k = {:k}", { c: col, k: k });
  } catch (_) {
    return null;
  }
}
function oku(r) {
  if (!r) return null;
  const s = r.getString("data");
  return s ? JSON.parse(s) : null;
}

function islem(app, op, user) {
  const uid = String(op.uid || "");
  if (!uid || uid.length > 60) throw new BadRequestError("İşlem kimliği eksik");
  const rol = user.getString("rol") || "isci";
  const izin = rol === "yonetici" || ISCI.includes(op.t) || (op.t === "put" && op.col === "products");
  if (!izin) throw new ForbiddenError("Bu işlem için yetkiniz yok (yönetici gerekli)");

  const kim = user.getString("name") || user.getString("email");
  const out = [];
  const notlar = [];
  let hata = null;
  let tekrar = false;
  const dur = (m) => {
    hata = m;
    throw new Error(m);
  };

  try {
    app.runInTransaction((tx) => {
      try {
        tx.findFirstRecordByFilter("hareket", "uid = {:u}", { u: uid });
        tekrar = true;
        return;
      } catch (_) {}

      const docsC = tx.findCollectionByNameOrId("docs");
      const harC = tx.findCollectionByNameOrId("hareket");
      let sira = 0;
      const log = (h) => {
        const r = new Record(harC);
        r.set("uid", sira ? uid + "." + sira : uid);
        sira++;
        r.set("kullanici", kim);
        for (const f in h) if (h[f] !== undefined && h[f] !== null) r.set(f, h[f]);
        tx.save(r);
      };
      const yaz = (col, k, val) => {
        let r = getDoc(tx, col, k);
        if (val === null) {
          if (r) tx.delete(r);
        } else {
          if (!r) {
            r = new Record(docsC);
            r.set("col", col);
            r.set("k", k);
          }
          r.set("data", val);
          tx.save(r);
        }
        out.push({ col: col, k: k, data: val });
      };
      const stok = (raf, bc, n, tur, no) => {
        const id = key(raf + "|" + bc);
        const cur = (oku(getDoc(tx, "stock", id)) || {}).qty || 0;
        const q = Math.max(0, cur + n);
        yaz("stock", id, { shelf: raf, barcode: bc, qty: q, at: Date.now() });
        const eksik = cur + n < 0 ? -(cur + n) : 0;
        if (eksik) notlar.push(raf + " rafında " + bc + " için kayıtta " + eksik + " adet eksik vardı");
        log({ tur: tur, col: "stock", k: id, raf: raf, barkod: bc, adet: n, onceki: cur, sonra: q, eksik: eksik, no: no });
      };
      const sayi = (v) => {
        const n = parseInt(v, 10);
        if (!isFinite(n)) dur("Adet geçersiz");
        return n;
      };

      switch (op.t) {
        case "put": {
          if (!KOLON.includes(op.col) || op.col === "stock") dur("Geçersiz tablo");
          if (!op.id || op.val == null || typeof op.val !== "object") dur("Eksik veri");
          yaz(op.col, String(op.id), op.val);
          log({ tur: "put", col: op.col, k: String(op.id) });
          break;
        }
        case "sil": {
          if (!KOLON.includes(op.col)) dur("Geçersiz tablo");
          yaz(op.col, String(op.id), null);
          log({ tur: "sil", col: op.col, k: String(op.id) });
          break;
        }
        case "stok": {
          if (!op.raf || !op.bc) dur("Raf veya ürün eksik");
          stok(String(op.raf), String(op.bc), sayi(op.n), op.n < 0 ? "stok-" : "stok+");
          break;
        }
        case "topla":
        case "sifirla": {
          const k = key(op.no);
          const o = oku(getDoc(tx, "orders", k));
          if (!o) dur("Sipariş bulunamadı: " + op.no);
          if (o.status === "done") dur("Sipariş " + op.no + " zaten tamamlandı");
          if (op.t === "sifirla") {
            o.picked = {};
            yaz("orders", k, o);
            log({ tur: "sifirla", col: "orders", k: k, no: o.no });
            break;
          }
          const it = (o.items || []).find((i) => i.barcode === op.bc);
          if (!it) dur("Bu ürün siparişte yok");
          const pk = o.picked || {};
          const had = pk[op.bc] || 0;
          if (had >= it.qty) dur("Bu üründen tüm adet zaten alındı");
          pk[op.bc] = Math.min(it.qty, had + Math.max(1, sayi(op.n || 1)));
          o.picked = pk;
          yaz("orders", k, o);
          log({ tur: "topla", col: "orders", k: k, no: o.no, barkod: op.bc, adet: pk[op.bc] - had });
          break;
        }
        case "bitir": {
          const k = key(op.no);
          const o = oku(getDoc(tx, "orders", k));
          if (!o) dur("Sipariş bulunamadı: " + op.no);
          if (o.status === "done") dur("Sipariş " + op.no + " zaten tamamlandı");
          const rows = Array.isArray(op.rows) ? op.rows : [];
          const ist = {};
          for (const i of o.items || []) ist[i.barcode] = (ist[i.barcode] || 0) + i.qty;
          const al = {};
          for (const r of rows) {
            const q = sayi(r.qty);
            if (q <= 0 || !r.shelf || ist[r.barcode] === undefined) dur("Toplama listesi siparişle uyuşmuyor");
            al[r.barcode] = (al[r.barcode] || 0) + q;
            if (al[r.barcode] > ist[r.barcode]) dur("Toplanan adet siparişten fazla");
          }
          for (const r of rows) stok(String(r.shelf), String(r.barcode), -sayi(r.qty), "sevk", o.no);
          o.status = "done";
          o.doneAt = Date.now();
          o.doneBy = kim;
          o.taken = rows.map((r) => ({ shelf: String(r.shelf), barcode: String(r.barcode), qty: sayi(r.qty) }));
          yaz("orders", k, o);
          log({ tur: "bitir", col: "orders", k: k, no: o.no, adet: rows.reduce((a, r) => a + sayi(r.qty), 0) });
          break;
        }
        case "yerlestir": {
          const k = key(op.no);
          const o = oku(getDoc(tx, "invoices", k));
          if (!o) dur("Fatura bulunamadı: " + op.no);
          const n = sayi(op.n);
          if (!op.raf) dur("Önce rafı okutun");
          const l = (o.lines || []).find((x) => x.barcode === op.bc);
          if (!l) dur("Bu ürün bu faturada yok");
          if (n > 0 && l.placed + n > l.qty) dur(l.placed >= l.qty ? "Bu üründen faturadaki adedin hepsi zaten rafa kondu" : "Faturada bu üründen sadece " + (l.qty - l.placed) + " adet kaldı");
          const m = n < 0 ? Math.max(n, -l.placed) : n; // geri alma: rafa konandan fazla geri alınmaz
          if (!m) dur("Geri alınacak bir şey yok");
          l.placed += m;
          const done = o.lines.every((x) => x.placed >= x.qty);
          o.status = done ? "done" : "open";
          if (done) o.doneAt = o.doneAt || Date.now();
          else delete o.doneAt;
          stok(String(op.raf), String(op.bc), m, m > 0 ? "kabul" : "kabul-geri", o.no);
          yaz("invoices", k, o);
          break;
        }
        case "toplu": {
          if (!KOLON.includes(op.col)) dur("Geçersiz tablo");
          const items = Array.isArray(op.items) ? op.items : [];
          if (items.length > 1000) dur("Tek seferde en fazla 1000 kayıt");
          for (const it of items) {
            if (!Array.isArray(it) || !it[0] || it[1] == null || typeof it[1] !== "object") dur("Eksik veri");
            let r = getDoc(tx, op.col, String(it[0]));
            if (!r) {
              r = new Record(docsC);
              r.set("col", op.col);
              r.set("k", String(it[0]));
            }
            r.set("data", it[1]);
            tx.save(r);
          }
          log({ tur: "toplu", col: op.col, adet: items.length });
          break;
        }
        default:
          dur("Bilinmeyen işlem");
      }
    });
  } catch (err) {
    if (hata) throw new BadRequestError(hata);
    throw err;
  }
  return { ok: true, tekrar: tekrar, docs: op.t === "toplu" ? [] : out, notlar: notlar };
}

// En son yedeği OneDrive\depo-sunucu\yedek\depo-yedek.zip üzerine kopyalar (tek dosya: sadece son nüsha)
function yedekKopyala(app) {
  const od = $os.getenv("OneDrive");
  if (!od) return "OneDrive klasörü bulunamadı";
  const dir = app.dataDir() + "/backups";
  let son = null;
  let sonT = 0;
  try {
    for (const f of $os.readDir(dir)) {
      if (f.isDir() || !/\.zip$/i.test(f.name())) continue;
      const t = f.info().modTime().unixMilli();
      if (t > sonT) {
        sonT = t;
        son = f.name();
      }
    }
  } catch (_) {
    return "Yedek klasörü yok";
  }
  if (!son) return "Henüz yedek yok";
  const hedef = od + "/depo-sunucu/yedek";
  $os.mkdirAll(hedef, 0o755);
  $os.writeFile(hedef + "/depo-yedek.zip", $os.readFile(dir + "/" + son), 0o644);
  return "Kopyalandı: " + son;
}

module.exports = { islem, yedekKopyala, key };
