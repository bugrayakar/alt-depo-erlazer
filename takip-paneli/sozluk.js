/*
 * Is Paneli - v0.5
 * Central label dictionary.
 *
 * Rules:
 * - The database and code use only canonical English keys/codes.
 * - Every visible label is resolved from this dictionary; no Turkish text
 *   is hard-coded anywhere in the UI layer.
 * - Structure is multilingual-ready; only "tr" is active for now.
 *
 * Usage in HTML:  <span data-i18n="login.title"></span>
 * Usage in JS:    t("login.title")
 */

"use strict";

const ACTIVE_LOCALE = "tr";

const LABELS = {
  tr: {
    app: {
      title: "İş Paneli",
    },

    theme: {
      switch_to_dark: "Koyu tema",
      switch_to_light: "Açık tema",
    },

    login: {
      title: "İş Paneli",
      username: "Kullanıcı adı",
      password: "Parola",
      submit: "Giriş",
      totp_code: "Doğrulama kodu",
      error_invalid: "Kullanıcı adı veya parola hatalı",
      error_passive: "Hesap pasif durumda",
      error_throttled: "Çok fazla hatalı deneme yapıldı. Lütfen daha sonra tekrar deneyin.",
      error_totp: "Doğrulama kodu hatalı",
      error_server: "Sunucuya ulaşılamadı",
    },

    device: {
      maintenance: "Site şu anda bakımda / güncelleniyor. Lütfen daha sonra tekrar deneyin.",
    },

    nav: {
      home: "Ana sayfa",
      stocks: "Stoklar",
      orders: "Siparişler",
      products: "Ürünler",
      users: "Kullanıcılar",
      logout: "Çıkış",
    },

    home: {
      all: "Tümü",
      critical_stock: "Kritik stok",
      col_company: "Firma",
      col_product: "Ürün",
      col_thickness: "Kalınlık",
      col_quantity: "Adet",
      col_quality: "Kalite",
    },

    common: {
      all: "Tümü",
      apply: "Uygula",
      cancel: "Vazgeç",
      edit: "Düzenle",
      delete: "Sil",
      print: "Yazdır",
      recent_movements: "Son hareketler",
      date: "Tarih",
      user: "Kullanıcı",
      action: "İşlem",
      prev_page: "Önceki",
      next_page: "Sonraki",
      page_info: "Sayfa {current} / {total}",
      error_generic: "İşlem gerçekleştirilemedi",
      clear: "Temizle",
      close: "Kapat",
    },

    orders: {
      active_title: "Aktif siparişler",
      archive_title: "Arşiv",
      new_order: "Yeni sipariş oluştur",
      filter_company_product: "Firma / Ürün adı",
      status: "Durum",
      start_date: "Başlangıç tarihi",
      end_date: "Bitiş tarihi",
      company: "Firma adı",
      product: "Ürün adı",
      quality: "Kalite",
      thickness: "Kalınlık",
      size: "Ölçü/ebat",
      size_col: "Ölçü/Ebat",
      quantity: "Adet",
      price: "Fiyat",
      note: "Not",
      file: "Dosya",
      files_count: "Dosyalar ({count})",
      files_title: "Dosyalar",
      deduction: "Stok düşümü",
      deduction_quality: "Ürün kalitesi",
      deduction_thickness: "Ürün kalınlığı",
      deduction_size: "Ürün ebatı",
      deduction_quantity: "Adet",
      no_deduction: "Düşüm gerekmiyor",
      undo: "← Geri al",
      next_status: "{status} →",
      confirm_delete: "Bu sipariş silinsin mi?",
      error_file_upload: "Dosya yüklenemedi (yalnızca .dxf ve .pdf, boyut sınırına dikkat)",
      movement_created: "{company} — {product} · oluşturuldu",
      movement_edited: "{company} — {product} · düzenlendi",
      movement_deleted: "{company} — {product} · silindi",
      movement_status: "{company} — {product} · Durum: {from} → {to}",
      movement_deducted: "{company} — {product} · stok düşümü yapıldı",
      movement_no_deduction: "{company} — {product} · düşüm gerekmiyor olarak işaretlendi",
    },

    stocks: {
      title: "Mevcut stoklar",
      quality: "Kalite",
      thickness: "Kalınlık",
      size: "Ölçü/Ebat",
      size_form_label: "Ölçü/ebat",
      quantity: "Adet",
      status: "Durum",
      actions: "İşlemler",
      critical: "Kritik stok",
      add_remove: "Stok ekleme/çıkarma",
      add_quality: "Kalite ekleme",
      quality_name: "Kalite adı",
      mode_add: "Ekleme",
      mode_remove: "Çıkarma",
      state_visible: "Açık",
      state_hidden: "Gizli",
      confirm_delete: "Bu stok kaydı silinsin mi?",
      error_quality_exists: "Bu kalite zaten tanımlı",
      error_duplicate: "Bu kalite, kalınlık ve ebat kaydı zaten var",
      error_not_found: "Bu stok kaydı bulunamadı",
      error_insufficient: "Stok adedi yetersiz",
      movement_added: "{quality} kalite - {thickness} mm - {quantity} adet eklendi",
      movement_removed: "{quality} kalite - {thickness} mm - {quantity} adet çıkarıldı",
    },

    validation: {
      required_field: "Lütfen bu alanı doldurun",
      caps_lock_on: "Caps Lock açık",
    },

    /* Canonical code -> visible label mappings.
       These will be used from the Stocks/Orders/Products pages onward. */
    products: {
      title: "Ürünler",
      search: "Arama",
      heat: "Isıl işlem",
      paint: "Boya",
      add: "Ekleme",
      photo: "Fotoğraf",
      code: "Kod",
      name: "Ad",
      quantity: "Adet",
      quality: "Kalite",
      code_label: "Ürün kodu",
      name_label: "Ürün adı",
      quantity_label: "Ürün adedi",
      price_label: "Fiyat",
      increase_title: "Artırma",
      decrease_title: "Azaltma",
      amount_label: "Adet",
      reason_label: "Neden",
      confirm_delete: "Bu ürün silinsin mi?",
      error_insufficient: "Ürün adedi yetersiz",
      error_photo_upload: "Fotoğraf yüklenemedi (png, jpg veya webp)",
      movement_created: "{code} — {name} · oluşturuldu",
      movement_edited: "{code} — {name} · düzenlendi",
      movement_deleted: "{code} — {name} · silindi",
      movement_increased: "{code} — {name} · {quantity} adet artırıldı — {reason}",
      movement_decreased: "{code} — {name} · {quantity} adet azaltıldı — {reason}",
    },

    users: {
      title: "Kullanıcılar",
      add: "Ekleme",
      name: "İsim",
      username: "Kullanıcı adı",
      role: "Rol",
      password: "Parola",
      state: "Durum",
      state_active: "Aktif",
      state_passive: "Pasif",
      confirm_delete: "Bu kullanıcı silinsin mi?",
      error_username_taken: "Bu kullanıcı adı zaten kullanılıyor",
    },

    role: {
      ADMIN: "Yönetici",
      STAFF: "Personel",
    },

    order_status: {
      NEW: "Yeni",
      PREPARING: "Hazırlanıyor",
      READY: "Hazır",
      DELIVERED: "Teslim edildi",
    },

    tristate: {
      YES: "Var",
      NO: "Yok",
      PARTIAL: "Kısmi",
    },
  },
};

/* Resolve a dot-separated key ("login.title") in the active locale. */
function t(key) {
  const parts = key.split(".");
  let node = LABELS[ACTIVE_LOCALE];
  for (const part of parts) {
    if (node == null || typeof node !== "object" || !(part in node)) {
      /* Missing keys are surfaced verbatim to make gaps easy to spot. */
      return key;
    }
    node = node[part];
  }
  return typeof node === "string" ? node : key;
}

/* Resolve a key and substitute {placeholders} from params. */
function tf(key, params) {
  let text = t(key);
  Object.keys(params || {}).forEach((name) => {
    text = text.replaceAll("{" + name + "}", String(params[name]));
  });
  return text;
}

/* Resolve a key and substitute {placeholder} parameters. */
function tf(key, params) {
  let text = t(key);
  Object.entries(params).forEach(([name, value]) => {
    text = text.split("{" + name + "}").join(String(value));
  });
  return text;
}

/* Fill every element carrying a data-i18n attribute. */
function applyTranslations(root = document) {
  const elements = root.querySelectorAll("[data-i18n]");
  elements.forEach((el) => {
    el.textContent = t(el.getAttribute("data-i18n"));
  });

  const titleEl = document.querySelector("title[data-i18n-title]");
  if (titleEl) {
    document.title = t(titleEl.getAttribute("data-i18n-title"));
  }
}

document.addEventListener("DOMContentLoaded", () => applyTranslations());
