/*
 * Is Paneli - v0.5
 * Express application: sessions, auth routes, page guard, statics.
 */

"use strict";

const path = require("path");
const express = require("express");
const session = require("express-session");
const config = require("./ayarlar");
const db = require("./veritabani");
const SqliteSessionStore = require("./oturum-deposu");
const auth = require("./kimlik");
const usersRoutes = require("./kullanicilar-rotalari");
const stocksRoutes = require("./stoklar-rotalari");
const ordersRoutes = require("./siparisler-rotalari");
const productsRoutes = require("./urunler-rotalari");
const filesRoutes = require("./dosyalar-rotalari");
const printRoutes = require("./yazdirma-rotalari");

const app = express();

/* When a reverse proxy sits in front, the client IP arrives in
   X-Forwarded-For; trust exactly one hop. */
app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(express.json());

app.use(
  session({
    name: "ispaneli.sid",
    secret: config.session.secret,
    store: new SqliteSessionStore(db, config.session.ttlHours),
    resave: false,
    saveUninitialized: false,
    rolling: true, /* each request pushes expiry -> 24h *idle* timeout */
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: config.cookieSecure,
      maxAge: config.session.ttlHours * 60 * 60 * 1000,
    },
  })
);

app.use(auth.router);
app.use(usersRoutes.router);
app.use(stocksRoutes.router);
app.use(ordersRoutes.router);
app.use(productsRoutes.router);
app.use(filesRoutes.router);
app.use(printRoutes.router);

/* ---------- Page guard ----------
   giris.html (sign-in) and its assets are public; every other page
   requires a session. Signed-in users are sent from the sign-in page
   to the home page. */
app.use((req, res, next) => {
  if (req.method !== "GET") return next();

  const authed = Boolean(req.session && req.session.userId);
  const p = req.path;

  if (p === "/") {
    return res.redirect(authed ? "/anasayfa.html" : "/giris.html");
  }
  if (p === "/giris.html") {
    return authed ? res.redirect("/anasayfa.html") : next();
  }
  if (p.endsWith(".html") && !authed) {
    return res.redirect("/giris.html");
  }
  next();
});

/* Single-folder layout: frontend and backend files live side by side,
   so static serving MUST be allow-listed. Only the files below (plus
   the woff2 fonts) are ever served; backend sources, the database and
   uploaded files are unreachable over HTTP. */
const FRONTEND_FILES = new Set([
  "giris.html", "anasayfa.html", "stoklar.html", "siparisler.html",
  "urunler.html", "kullanicilar.html",
  "temel.css", "logo.svg",
  "sozluk.js", "tema.js", "cihaz.js", "ortak.js", "giris.js",
  "anasayfa.js", "stoklar.js", "siparisler.js", "urunler.js",
  "kullanicilar.js", "ornek-veri.js",
]);

app.use((req, res, next) => {
  if (req.method !== "GET") return next();
  const name = req.path.replace(/^\/+/, "");
  if (FRONTEND_FILES.has(name) || (/^[\w.-]+\.woff2$/.test(name))) {
    return res.sendFile(path.join(__dirname, name));
  }
  next();
});

/* Unknown API path -> JSON 404 (instead of an HTML fallthrough). */
app.use("/api", (req, res) => {
  res.status(404).json({ error: "NOT_FOUND" });
});

/* Central error handler: no stack traces to the client. */
app.use((err, req, res, next) => {
  console.error("[error]", new Date().toISOString(), err.message);
  res.status(500).json({ error: "SERVER_ERROR" });
});

module.exports = app;
