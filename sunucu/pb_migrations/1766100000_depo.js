/// <reference path="../pb_data/types.d.ts" />
// Depo veritabanı: tek "docs" tablosu (Supabase'deki gibi col + k + data), "hareket" kaydı
// ve kullanıcılara rol (yonetici / isci). Yazma kuralları kapalı: her yazma /api/depo/islem'den geçer.
migrate((app) => {
  const auth = '@request.auth.id != ""';

  const docs = new Collection({
    type: "base",
    name: "docs",
    listRule: auth,
    viewRule: auth,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "col", type: "text", required: true, max: 40 },
      { name: "k", type: "text", required: true, max: 500 },
      { name: "data", type: "json", maxSize: 5000000 },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_docs_col_k ON docs (col, k)",
      "CREATE INDEX idx_docs_updated ON docs (updated)",
    ],
  });
  app.save(docs);

  const har = new Collection({
    type: "base",
    name: "hareket",
    listRule: auth,
    viewRule: auth,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "uid", type: "text", required: true, max: 80 },
      { name: "tur", type: "text", max: 20 },
      { name: "col", type: "text", max: 40 },
      { name: "k", type: "text", max: 500 },
      { name: "no", type: "text", max: 200 },
      { name: "raf", type: "text", max: 100 },
      { name: "barkod", type: "text", max: 200 },
      { name: "adet", type: "number" },
      { name: "onceki", type: "number" },
      { name: "sonra", type: "number" },
      { name: "eksik", type: "number" },
      { name: "kullanici", type: "text", max: 200 },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_hareket_uid ON hareket (uid)",
      "CREATE INDEX idx_hareket_created ON hareket (created)",
      "CREATE INDEX idx_hareket_barkod ON hareket (barkod)",
    ],
  });
  app.save(har);

  const users = app.findCollectionByNameOrId("users");
  users.fields.add(new SelectField({ name: "rol", values: ["yonetici", "isci"], maxSelect: 1 }));
  users.createRule = null; // yeni hesabı sadece yönetici paneli açar
  app.save(users);

  const s = app.settings();
  s.meta.appName = "HADİSE Depo";
  s.backups.cron = "0 3 * * *"; // her gece 03:00 yedek
  s.backups.cronMaxKeep = 1; // sadece son yedek kalsın
  app.save(s);
}, (app) => {
  for (const n of ["hareket", "docs"]) {
    try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {}
  }
  const users = app.findCollectionByNameOrId("users");
  users.fields.removeByName("rol");
  app.save(users);
});
