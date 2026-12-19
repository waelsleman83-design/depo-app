/// <reference path="../pb_data/types.d.ts" />
// Depo sunucusu: tüm yazmalar bu adresten geçer (giriş gerekli).

routerAdd("POST", "/api/depo/islem", (e) => {
  const lib = require(`${__hooks}/depo_lib.js`);
  const op = JSON.parse(JSON.stringify(e.requestInfo().body || {}));
  return e.json(200, lib.islem(e.app, op, e.auth));
}, $apis.requireAuth("users"), $apis.bodyLimit(20 << 20));

// giriş yapan kişinin adı ve rolü
routerAdd("GET", "/api/depo/ben", (e) => {
  const u = e.auth;
  return e.json(200, { ad: u.getString("name") || u.getString("email"), rol: u.getString("rol") || "isci" });
}, $apis.requireAuth("users"));

// gece yedeğinden sonra son yedeği OneDrive'a kopyala
cronAdd("depoYedekKopya", "30 3 * * *", () => {
  const lib = require(`${__hooks}/depo_lib.js`);
  try {
    $app.logger().info("Depo yedek: " + lib.yedekKopyala($app));
  } catch (err) {
    $app.logger().error("Depo yedek kopyalanamadı", "err", String(err));
  }
});
