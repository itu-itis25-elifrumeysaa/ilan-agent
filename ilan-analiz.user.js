// ==UserScript==
// @name         İlan Analiz
// @namespace    elif.local
// @version      1.0
// @description  Açık LinkedIn ilanını yerel agent'a gönderir, olumlu ve olumsuz yönlerini küçük pencerede gösterir.
// @match        https://www.linkedin.com/*
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @connect      127.0.0.1
// ==/UserScript==

(function () {
  "use strict";

  const SERVIS = "http://127.0.0.1:8765";
  const ONERI = {
    basvur: ["Başvur", "#1b7f4b"],
    dusun: ["Düşün", "#a86400"],
    gec: ["Geç", "#b3372f"],
  };

  // --- Menü ----------------------------------------------------------------

  function kodSor() {
    const k = prompt("Agent'ın eşleştirme kodu:", GM_getValue("token", ""));
    if (k === null) return false;
    GM_setValue("token", k.trim());
    return !!k.trim();
  }

  GM_registerMenuCommand("Eşleştirme kodunu değiştir", () => {
    if (kodSor()) ilanDegisti();
  });

  GM_registerMenuCommand("Kayıtları dışa aktar (JSON)", () => {
    const blob = new Blob([JSON.stringify(GM_getValue("kayitlar", []), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "ilanlar.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  });

  GM_registerMenuCommand("Kayıtları temizle (tarayıcıdaki)", () => {
    if (confirm("Tarayıcıdaki tüm kayıtlar silinsin mi?")) GM_setValue("kayitlar", []);
  });

  // 0.1 sürümü API anahtarını tarayıcıda tutuyordu, artık gerekmiyor
  if (GM_getValue("apiKey", "")) {
    GM_registerMenuCommand("Tarayıcıdaki eski API anahtarını sil", () => {
      GM_deleteValue("apiKey");
      alert("Silindi.");
    });
  }

  // --- Sayfadan ilanı al ---------------------------------------------------

  function ilanId() {
    if (!location.pathname.startsWith("/jobs")) return null;
    const yol = location.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/);
    if (yol) return yol[1];
    const p = new URLSearchParams(location.search).get("currentJobId");
    return /^\d+$/.test(p || "") ? p : null;
  }

  function ilanMetni() {
    // Elle seçilen metin her şeyden önce gelir: LinkedIn arayüzü değişirse kurtarıcı
    const secim = String(getSelection()).trim();
    if (secim.length > 200) return secim;

    for (const s of [
      "#job-details",
      ".jobs-description__content",
      ".jobs-box__html-content",
      ".jobs-description-content__text",
      ".show-more-less-html__markup",
    ]) {
      const t = document.querySelector(s)?.innerText.trim() || "";
      if (t.length > 200) return t;
    }
    // Sınıf adları değiştiyse başlıktan yola çık
    for (const h of document.querySelectorAll("h1, h2, h3")) {
      if (!/^(about the job|iş ilanı hakkında|i̇ş ilanı hakkında|ilan hakkında)/i.test(h.innerText.trim())) continue;
      for (let el = h.parentElement; el && el !== document.body; el = el.parentElement) {
        const t = el.innerText.trim();
        if (t.length > 300) return t;
      }
    }
    return "";
  }

  function ustBilgi() {
    const kart = document.querySelector(
      ".job-details-jobs-unified-top-card__container--two-pane, .jobs-unified-top-card, .top-card-layout"
    );
    return (kart?.innerText.trim().slice(0, 800) || "");
  }

  // --- Agent ile konuş -----------------------------------------------------

  function istek(method, yol, veri) {
    return new Promise((resolve, reject) => {
      const hata = () => reject(new Error("Agent'a ulaşılamadı. Bilgisayarında çalıştığından emin ol."));
      GM_xmlhttpRequest({
        method,
        url: SERVIS + yol,
        timeout: 15000,
        headers: { "content-type": "application/json", "x-ilan-token": GM_getValue("token", "") },
        data: veri && JSON.stringify(veri),
        onload: (r) => {
          let v = {};
          try { v = JSON.parse(r.responseText); } catch { /* aşağıda ele alınıyor */ }
          if (r.status >= 200 && r.status < 300) return resolve(v);
          const e = new Error(v.hata || "Agent hatası " + r.status);
          e.kod = r.status;
          reject(e);
        },
        onerror: hata,
        ontimeout: hata,
      });
    });
  }

  function kaydet(id, sonuc, tarih) {
    const kayitlar = GM_getValue("kayitlar", []);
    if (kayitlar.some((k) => k.id === id && k.tarih === tarih)) return;
    const kalan = kayitlar.filter((k) => k.id !== id);
    kalan.push({ ...sonuc, id, url: "https://www.linkedin.com/jobs/view/" + id + "/", tarih });
    GM_setValue("kayitlar", kalan);
  }

  // --- Pencere -------------------------------------------------------------
  // innerHTML kullanılmıyor: ilandan ya da modelden gelen metin sayfada kod çalıştıramaz.

  function el(tag, css, ...cocuklar) {
    const e = document.createElement(tag);
    if (css) e.style.cssText = css;
    e.append(...cocuklar.filter((c) => c !== null && c !== undefined && c !== ""));
    return e;
  }

  function dugme(yazi, tikla, ana) {
    const b = el("button",
      "padding:7px 14px;border-radius:16px;cursor:pointer;font:600 13px system-ui,sans-serif;" +
      (ana ? "background:#0a66c2;color:#fff;border:1px solid #0a66c2" : "background:#fff;color:#444;border:1px solid #bbb"),
      yazi);
    b.onmousedown = (e) => e.preventDefault(); // sayfadaki metin seçimi bozulmasın
    b.onclick = tikla;
    return b;
  }

  function bolum(baslik, maddeler, renk) {
    if (!Array.isArray(maddeler) || !maddeler.length) return null;
    return el("div", "margin-top:12px",
      el("div", "font-weight:700;color:" + (renk || "#222"), baslik),
      el("ul", "margin:4px 0 0;padding-left:18px;list-style:disc",
        ...maddeler.map((m) => el("li", "margin:3px 0;list-style:disc", String(m)))));
  }

  let kucuk = GM_getValue("kucuk", false);
  let sonIcerik = [];

  function pencere(...icerik) {
    sonIcerik = icerik;
    document.getElementById("ia-panel")?.remove();
    const ac = el("button",
      "border:0;background:none;cursor:pointer;font:600 13px system-ui,sans-serif;color:#0a66c2;padding:2px 4px",
      kucuk ? "Aç" : "Küçült");
    ac.onclick = () => {
      kucuk = !kucuk;
      GM_setValue("kucuk", kucuk);
      pencere(...sonIcerik);
    };
    const p = el("div",
      "position:fixed;right:16px;bottom:72px;z-index:99999;width:" + (kucuk ? "auto" : "340px") +
      ";max-width:calc(100vw - 32px);max-height:65vh;overflow:auto;box-sizing:border-box;background:#fff;color:#222;" +
      "border:1px solid #ccc;border-radius:10px;padding:12px 14px;font:14px/1.45 system-ui,sans-serif;" +
      "text-align:left;box-shadow:0 8px 28px rgba(0,0,0,.2)",
      el("div", "display:flex;justify-content:space-between;align-items:center;gap:12px",
        el("strong", "", "İlan Analiz"), ac),
      ...(kucuk ? [] : icerik));
    p.id = "ia-panel";
    document.body.appendChild(p);
  }

  const yazi = (t, css) => el("div", "margin:8px 0;" + (css || ""), t);

  function hazirGoster() {
    pencere(yazi("Bu ilan henüz analiz edilmedi."), dugme("İlanı analiz et", () => baslat(), true));
  }

  function hataGoster(e) {
    const kodYanlis = e.kod === 401;
    pencere(yazi(e.message, "color:#b3372f"),
      kodYanlis
        ? dugme("Kodu gir", () => { if (kodSor()) ilanDegisti(); }, true)
        : dugme("Tekrar dene", () => baslat(), true));
  }

  function sonucGoster(c) {
    const s = c.sonuc;
    const [oneri, renk] = ONERI[s.oneri] || ["?", "#444"];
    pencere(
      el("div", "display:flex;align-items:baseline;gap:10px;margin-top:8px",
        el("span", "font-size:24px;font-weight:700", s.uygunluk + "/100"),
        el("span", "font-weight:700;color:" + renk, oneri)),
      yazi(s.gerekce, "margin-top:2px"),
      el("div", "color:#555;font-size:13px",
        [s.baslik, s.sirket, s.konum, s.uzaktan ? "uzaktan" : null, s.kidem].filter(Boolean).join(" · ")),
      bolum("Olumlu", s.olumlu, "#1b7f4b"),
      bolum("Olumsuz", s.olumsuz, "#b3372f"),
      bolum("Dikkat", s.uyari_isaretleri, "#a86400"),
      bolum("Eksik beceriler", s.eksik_beceriler),
      bolum("Zorunlu", s.zorunlu_beceriler),
      bolum("Tercih edilen", s.tercih_edilen),
      s.sirket_notu ? bolum("Şirket", [s.sirket_notu]) : null,
      c.profil_degisti ? yazi("Profilin bu analizden sonra değişti.", "color:#a86400;margin-top:12px") : null,
      el("div", "margin-top:12px", dugme("Yeniden analiz et", () => baslat())));
  }

  // --- Akış ----------------------------------------------------------------

  const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
  let aktif = null; // ekrandaki ilan
  let nesil = 0; // ilan değişince eski ilanın cevapları pencereye yazılmasın
  let gonderilen = { id: null, metin: "" };

  async function takipEt(id, n) {
    while (n === nesil) {
      const c = await istek("GET", "/ilan/" + id);
      if (n !== nesil) return;
      if (c.durum === "calisiyor") {
        pencere(yazi((c.adim || "Çalışıyor") + "..."),
          yazi("Başka ilana geçebilirsin, analiz arka planda sürer.", "color:#555;font-size:13px"));
        await bekle(1500);
        continue;
      }
      if (c.durum === "bitti") {
        kaydet(id, c.sonuc, c.tarih);
        sonucGoster(c);
      } else if (c.durum === "hata") hataGoster(new Error(c.hata));
      else hazirGoster();
      return;
    }
  }

  async function baslat() {
    const id = aktif;
    const n = ++nesil;
    try {
      if (!GM_getValue("token", "") && !kodSor()) return hazirGoster();
      let metin = ilanMetni();
      // İlan değişirken açıklama bir an eski ilanınki kalabiliyor
      for (let i = 0; i < 6 && gonderilen.id !== id && metin && metin === gonderilen.metin; i++) {
        await bekle(500);
        metin = ilanMetni();
      }
      if (n !== nesil) return;
      if (metin.length < 200) {
        throw new Error("İlan metni bulunamadı. İlan açıklamasını fareyle seçip tekrar dene.");
      }
      gonderilen = { id, metin };
      pencere(yazi("Agent'a gönderiliyor..."));
      const ust = ustBilgi();
      await istek("POST", "/analiz", {
        id, url: location.href, baslik: document.title, metin: (ust ? ust + "\n\n" : "") + metin,
      });
      await takipEt(id, n);
    } catch (e) {
      if (n === nesil) hataGoster(e);
    }
  }

  function ilanDegisti() {
    const n = ++nesil;
    if (!aktif) return document.getElementById("ia-panel")?.remove();
    hazirGoster();
    // Daha önce analiz edildiyse sonucu API çağrısı yapmadan göster
    if (GM_getValue("token", "")) takipEt(aktif, n).catch((e) => n === nesil && hataGoster(e));
  }

  // LinkedIn sayfayı yenilemeden ilan değiştiriyor, adresi izle
  function kontrol() {
    const id = ilanId();
    if (id !== aktif) {
      aktif = id;
      ilanDegisti();
    } else if (id && !document.getElementById("ia-panel")) pencere(...sonIcerik);
  }
  setInterval(kontrol, 800);
  kontrol();
})();
