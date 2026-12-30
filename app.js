/**
 * Sri Covering Jewellery & Gold Smith — Storefront Logic (app.js)
 *
 * Connected Google Sheet exact tabs & columns:
 *   - Products:         ProductID, ProductName, Category, Price, StockQuantity, Description, ImageURL, Type (or CoveringType)
 *   - Orders:           OrderID, CustomerName, Phone, Items, TotalAmount, OrderStatus, OrderDate, Address
 *   - Goldsmith Orders: Customer Name, Design, Contact, Upload
 *
 * All WhatsApp orders redirect strictly to 9489577529 (919489577529).
 */
(function () {
  'use strict';

  var CFG = window.SHOP_CONFIG || {};
  var STRICT_WA_NUMBER = '919489577529';

  var state = {
    products: [],
    activeCategory: 'All',
    searchQuery: '',
    selectedProduct: null,
    selectedSize: '',
    quantity: 1,
    uploadedPhoto: null, // { name, dataUrl }
  };

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */
  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url) {
    var s = String(url || '').trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s) || /^\/[^/]/.test(s) || /^\.\//.test(s)) return s;
    if (/^data:image\/(jpeg|png|webp);base64,/i.test(s)) return s;
    return '';
  }

  function extractImageUrl(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    var imgMatch = s.match(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/i);
    if (imgMatch && imgMatch[1]) return safeUrl(imgMatch[1].trim());
    return safeUrl(s);
  }

  function parseCsv(text) {
    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    var input = String(text || '');
    for (var i = 0; i < input.length; i++) {
      var ch = input[i];
      var next = input[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows;
  }

  function mapProductRow(raw) {
    var typeVal = String(raw.type || raw.coveringType || '').trim();
    return {
      productId: String(raw.productId || '').trim(),
      name: String(raw.name || '').trim(),
      category: String(raw.category || '').trim(),
      price: Number(raw.price) || 0,
      stockQuantity: raw.stockQuantity === '' || raw.stockQuantity == null
        ? null
        : Math.max(0, Number(raw.stockQuantity) || 0),
      description: String(raw.description || '').trim(),
      imageUrl: extractImageUrl(raw.imageUrl),
      type: typeVal,
      coveringType: typeVal,
    };
  }

  function isSheetReady() {
    var url = String(CFG.SCRIPT_URL || '').trim();
    return /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(url);
  }

  function formatINR(num) {
    var sym = CFG.CURRENCY_SYMBOL || '₹';
    var n = Number(num) || 0;
    try {
      return sym + Math.round(n).toLocaleString(CFG.LOCALE || 'en-IN');
    } catch (_) {
      return sym + Math.round(n);
    }
  }

  function buildWhatsAppUrl(message) {
    var digits = String(CFG.WHATSAPP_NUMBER || STRICT_WA_NUMBER).replace(/[^\d]/g, '') || STRICT_WA_NUMBER;
    return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(String(message || ''));
  }

  function fallbackMarkup(label) {
    return (
      '<div class="img-fallback">' +
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">' +
      '<polygon points="12 2 20 9 12 22 4 9 12 2"></polygon></svg>' +
      '<span>' + esc(label || '') + '</span></div>'
    );
  }

  function bindImageFallbacks(root) {
    if (!root) return;
    root.querySelectorAll('img[data-fb]').forEach(function (img) {
      img.addEventListener('error', function () {
        var tmp = document.createElement('div');
        tmp.innerHTML = fallbackMarkup(img.getAttribute('data-fb'));
        if (img.parentNode) img.parentNode.replaceChild(tmp.firstChild, img);
      }, { once: true });
    });
  }

  function hydrateBrand() {
    document.querySelectorAll('[data-brand-name]').forEach(function (el) {
      el.textContent = CFG.SHOP_NAME || 'Sri Covering Jewellery & Gold Smith';
    });
    document.querySelectorAll('[data-brand-short]').forEach(function (el) {
      el.textContent = CFG.SHORT_NAME || 'Sri Covering';
    });
    document.querySelectorAll('[data-shop-address]').forEach(function (el) {
      if (CFG.SHOP_ADDRESS) el.textContent = CFG.SHOP_ADDRESS;
    });
    document.querySelectorAll('[data-current-year]').forEach(function (el) {
      el.textContent = String(new Date().getFullYear());
    });
  }

  function getSizesFor(product) {
    var defaults = CFG.DEFAULT_SIZES_BY_CATEGORY || {};
    var key = String(product.category || '').trim().toLowerCase();
    return Array.isArray(defaults[key]) ? defaults[key] : [];
  }

  /* ------------------------------------------------------------------------
     Screen 1: Categories & Auto-Loaded Products Catalog
     ------------------------------------------------------------------------ */
  function renderCategories() {
    var grid = document.querySelector('[data-categories-grid]');
    if (!grid) return;
    var items = Array.isArray(CFG.CATEGORIES) ? CFG.CATEGORIES : [];
    grid.innerHTML = items
      .map(function (cat) {
        if (cat.isCustomLink) {
          return (
            '<a href="' + esc(cat.href || './goldsmith.html') + '" class="cat-tile cat-tile-custom">' +
            '<span class="cat-custom-mark" aria-hidden="true">' +
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round">' +
            '<path d="M12 2l3 7h7l-5.5 4.2L18.5 21 12 16.8 5.5 21l2-7.8L2 9h7l3-7z"></path></svg></span>' +
            '<span class="cat-name">' + esc(cat.name) + '</span></a>'
          );
        }
        var active = state.activeCategory.toLowerCase() === String(cat.name).toLowerCase();
        var src = safeUrl(cat.image);
        return (
          '<button type="button" class="cat-tile' + (active ? ' is-active' : '') + '" data-cat="' + esc(cat.name) + '">' +
          (src ? '<img src="' + esc(src) + '" alt="' + esc(cat.name) + '" loading="lazy" referrerpolicy="no-referrer" />' : '') +
          '<span class="cat-scrim" aria-hidden="true"></span>' +
          '<span class="cat-name">' + esc(cat.name) + '</span></button>'
        );
      })
      .join('');
  }

  function renderSkeleton() {
    var grid = document.querySelector('[data-product-grid]');
    if (!grid) return;
    var html = '';
    for (var i = 0; i < 4; i++) {
      html +=
        '<div class="skeleton">' +
        '<div class="shimmer" style="aspect-ratio:1/1;"></div>' +
        '<div style="padding:12px 13px 14px;">' +
        '<div class="shimmer" style="height:10px;width:42%;border-radius:5px;margin-bottom:8px;"></div>' +
        '<div class="shimmer" style="height:15px;width:85%;border-radius:5px;margin-bottom:10px;"></div>' +
        '<div class="shimmer" style="height:16px;width:50%;border-radius:5px;"></div>' +
        '</div></div>';
    }
    grid.innerHTML = html;
  }

  async function loadProductsFromCsv(csvUrl) {
    var res = await fetch(csvUrl);
    if (!res.ok) throw new Error('Could not load synced sheet.');
    var text = await res.text();
    var rows = parseCsv(text);
    if (rows.length <= 1) return [];

    var headers = rows[0].map(function (h) {
      return String(h || '').trim().toLowerCase();
    });
    function idx(name, fallback) {
      var found = headers.indexOf(name.toLowerCase());
      return found !== -1 ? found : fallback;
    }
    var iId = idx('ProductID', 0);
    var iName = idx('ProductName', 1);
    var iCat = idx('Category', 2);
    var iPrice = idx('Price', 3);
    var iStock = idx('StockQuantity', 4);
    var iDesc = idx('Description', 5);
    var iImg = idx('ImageURL', 6);
    var iType = headers.indexOf('type') !== -1
      ? headers.indexOf('type')
      : idx('CoveringType', 7);

    var items = [];
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      var name = String(r[iName] || '').trim();
      if (!name) continue;
      items.push(mapProductRow({
        productId: r[iId] || 'P-' + i,
        name: name,
        category: r[iCat] || '',
        price: r[iPrice],
        stockQuantity: r[iStock],
        description: r[iDesc] || '',
        imageUrl: r[iImg] || '',
        type: r[iType] || '',
      }));
    }
    return items;
  }

  async function loadProducts() {
    var grid = document.querySelector('[data-product-grid]');
    if (!grid) return;

    renderSkeleton();
    try {
      if (isSheetReady()) {
        var res = await fetch(CFG.SCRIPT_URL);
        var data = await res.json();
        if (!data || !data.ok) {
          throw new Error((data && data.error) || 'Could not load products.');
        }
        state.products = Array.isArray(data.products) ? data.products.map(mapProductRow) : [];
        renderProducts();
        return;
      }

      if (CFG.PRODUCTS_CSV_URL) {
        state.products = await loadProductsFromCsv(CFG.PRODUCTS_CSV_URL);
        renderProducts();
        return;
      }

      grid.innerHTML =
        '<div class="empty-card">' +
        '<h3>Collection coming soon</h3>' +
        '<p>Add your deployed Google Apps Script URL to <code>config.js</code> to load live items from the Products tab.</p>' +
        '<a href="./goldsmith.html" class="btn btn-primary">Order Custom Design</a>' +
        '</div>';
    } catch (_) {
      grid.innerHTML =
        '<div class="empty-card">' +
        '<h3>Unable to load collection</h3>' +
        '<p>Please check your internet connection and open the page again.</p>' +
        '</div>';
    }
  }

  function renderProducts() {
    var grid = document.querySelector('[data-product-grid]');
    var heading = document.querySelector('[data-products-heading]');
    if (!grid) return;

    if (heading) {
      heading.textContent = state.activeCategory === 'All' ? 'All Designs' : state.activeCategory;
    }

    var q = state.searchQuery.trim().toLowerCase();
    var filtered = state.products.filter(function (p) {
      if (state.activeCategory !== 'All' && String(p.category || '').toLowerCase() !== state.activeCategory.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return [p.productId, p.name, p.category, p.coveringType, p.description]
        .join(' ')
        .toLowerCase()
        .indexOf(q) !== -1;
    });

    if (!filtered.length) {
      grid.innerHTML =
        '<div class="empty-card">' +
        '<h3>No designs found</h3>' +
        '<p>' +
        (state.products.length === 0
          ? 'New designs will appear here automatically once added.'
          : 'Try another category or search term.') +
        '</p>' +
        (state.activeCategory !== 'All' || state.searchQuery
          ? '<button type="button" class="btn btn-glass" data-reset-filter>Show All</button>'
          : '<a href="./goldsmith.html" class="btn btn-primary">Order Custom Design</a>') +
        '</div>';
      return;
    }

    grid.innerHTML = filtered
      .map(function (p) {
        var idx = state.products.indexOf(p);
        var src = safeUrl(p.imageUrl);
        var meta = [p.productId, p.coveringType].filter(Boolean).join(' · ');
        return (
          '<button type="button" class="product-card" data-open-product="' + idx + '">' +
          '<div class="product-thumb">' +
          (src
            ? '<img src="' + esc(src) + '" alt="' + esc(p.name) + '" loading="lazy" referrerpolicy="no-referrer" data-fb="' + esc(p.name) + '" />'
            : fallbackMarkup(p.name)) +
          '</div>' +
          '<div class="product-body">' +
          '<p class="product-model">' + esc(meta) + '</p>' +
          '<h3 class="product-title">' + esc(p.name) + '</h3>' +
          '<div class="product-footer">' +
          '<span class="product-price">' + esc(formatINR(p.price)) + '</span>' +
          '<span class="product-weight">' +
          (p.stockQuantity === 0 ? 'Out of stock' : esc(p.category || '')) +
          '</span>' +
          '</div></div></button>'
        );
      })
      .join('');

    bindImageFallbacks(grid);
  }

  /* ------------------------------------------------------------------------
     Screen 2: Product Detail View
     ------------------------------------------------------------------------ */
  function showCatalogView() {
    document.querySelector('[data-view="catalog"]').hidden = false;
    document.querySelector('[data-view="detail"]').hidden = true;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openProduct(productIndex) {
    var p = state.products[productIndex];
    if (!p) return;
    state.selectedProduct = p;
    var sizes = getSizesFor(p);
    state.selectedSize = sizes[0] || '';
    state.quantity = 1;
    renderProductDetail();
    document.querySelector('[data-view="catalog"]').hidden = true;
    document.querySelector('[data-view="detail"]').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderProductDetail() {
    var wrap = document.querySelector('[data-detail-container]');
    var p = state.selectedProduct;
    if (!wrap || !p) return;

    var mainImg = safeUrl(p.imageUrl);
    var sizes = getSizesFor(p);
    var isOut = p.stockQuantity === 0;

    var sizeSection = sizes.length
      ? '<span class="field-label">Size</span>' +
        '<div class="size-pills">' +
        sizes.map(function (sz) {
          return '<button type="button" class="size-pill' + (sz === state.selectedSize ? ' is-active' : '') + '" data-size="' + esc(sz) + '">' + esc(sz) + '</button>';
        }).join('') +
        '</div>'
      : '';

    var metaItems = [];
    if (p.coveringType) metaItems.push('<span>Covering: ' + esc(p.coveringType) + '</span>');
    if (p.category) metaItems.push('<span>Category: ' + esc(p.category) + '</span>');
    if (p.stockQuantity != null) {
      metaItems.push(
        isOut
          ? '<span class="stock-out">Out of stock</span>'
          : '<span class="stock-ok">In stock (' + esc(p.stockQuantity) + ')</span>'
      );
    }

    var total = (Number(p.price) || 0) * state.quantity;

    wrap.innerHTML =
      '<div class="pdp-layout">' +
      '<div class="pdp-photo-frame">' +
      (mainImg
        ? '<img src="' + esc(mainImg) + '" alt="' + esc(p.name) + '" referrerpolicy="no-referrer" data-fb="' + esc(p.name) + '" />'
        : fallbackMarkup(p.name)) +
      '</div>' +
      '<div class="glass-panel">' +
      '<p class="pdp-model">Product ID: ' + esc(p.productId || '-') + '</p>' +
      '<h1 class="pdp-name">' + esc(p.name) + '</h1>' +
      '<div class="pdp-price-bar">' +
      '<span class="pdp-price">' + esc(formatINR(p.price)) + '</span>' +
      (p.coveringType ? '<span class="pdp-weight">' + esc(p.coveringType) + '</span>' : '') +
      '</div>' +
      (metaItems.length ? '<div class="pdp-meta-row">' + metaItems.join('') + '</div>' : '') +
      sizeSection +
      (p.description ? '<p class="pdp-desc">' + esc(p.description) + '</p>' : '') +
      '<div class="qty-row">' +
      '<span class="field-label" style="margin:0;">Quantity</span>' +
      '<div class="qty-stepper">' +
      '<button type="button" class="qty-btn" data-qty-dec aria-label="Decrease quantity"' + (isOut ? ' disabled' : '') + '>&minus;</button>' +
      '<span class="qty-num">' + esc(state.quantity) + '</span>' +
      '<button type="button" class="qty-btn" data-qty-inc aria-label="Increase quantity"' + (isOut ? ' disabled' : '') + '>+</button>' +
      '</div></div>' +
      '<button type="button" class="btn btn-gold btn-full" data-open-order' + (isOut ? ' disabled' : '') + '>' +
      (isOut ? 'Out of Stock' : 'Order Now · ' + esc(formatINR(total))) +
      '</button>' +
      '</div></div>';

    bindImageFallbacks(wrap);
  }

  /* ------------------------------------------------------------------------
     Screen 3: Instant Order Form Modal ("Order Now")
     Saves to "Orders" tab & redirects strictly to WhatsApp 9489577529
     ------------------------------------------------------------------------ */
  function openOrderModal() {
    var p = state.selectedProduct;
    if (!p || p.stockQuantity === 0) return;

    var summary = document.querySelector('[data-order-summary]');
    var form = document.querySelector('[data-order-form]');
    var success = document.querySelector('[data-order-success]');
    var err = document.querySelector('[data-order-error]');
    if (form) form.hidden = false;
    if (success) success.hidden = true;
    if (err) err.hidden = true;

    var total = (Number(p.price) || 0) * state.quantity;
    var src = safeUrl(p.imageUrl);
    if (summary) {
      summary.innerHTML =
        '<div class="order-summary-mini">' +
        (src
          ? '<img src="' + esc(src) + '" alt="' + esc(p.name) + '" referrerpolicy="no-referrer" />'
          : '<div class="img-fallback" style="border-radius:10px;padding:4px;"></div>') +
        '<div>' +
        '<p class="order-summary-title">' + esc(p.name) + '</p>' +
        '<p class="order-summary-meta">ID: ' + esc(p.productId || '-') +
        (p.coveringType ? ' · ' + esc(p.coveringType) : '') +
        (state.selectedSize ? ' · Size: ' + esc(state.selectedSize) : '') +
        ' · Qty: ' + esc(state.quantity) + '</p>' +
        '<p class="order-summary-total">' + esc(formatINR(total)) + '</p>' +
        '</div></div>';
    }

    document.querySelector('[data-backdrop]').classList.add('is-open');
    document.querySelector('[data-order-modal]').classList.add('is-open');
    document.body.style.overflow = 'hidden';
  }

  function closeOrderModal() {
    var bd = document.querySelector('[data-backdrop]');
    var modal = document.querySelector('[data-order-modal]');
    if (bd) bd.classList.remove('is-open');
    if (modal) modal.classList.remove('is-open');
    document.body.style.overflow = '';
  }

  function bindOrderForm() {
    var form = document.querySelector('[data-order-form]');
    if (!form) return;

    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var p = state.selectedProduct;
      if (!p) return;

      var errEl = document.querySelector('[data-order-error]');
      var submitBtn = document.querySelector('[data-order-submit]');
      var successEl = document.querySelector('[data-order-success]');

      var customerName = String(form.elements.customerName.value || '').trim();
      var phone = String(form.elements.whatsappNumber.value || '').trim();
      var address = String(form.elements.address.value || '').trim();

      if (!customerName || !phone || !address) {
        if (errEl) {
          errEl.textContent = 'Please enter your name, WhatsApp number, and delivery address.';
          errEl.hidden = false;
        }
        return;
      }
      if (errEl) errEl.hidden = true;

      var unitPrice = Number(p.price) || 0;
      var totalAmount = unitPrice * state.quantity;
      var imageUrl = safeUrl(p.imageUrl);
      var orderId = '';

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Placing Order...';
      }

      try {
        if (isSheetReady()) {
          var res = await fetch(CFG.SCRIPT_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              action: 'submitOrder',
              customerName: customerName,
              phone: phone,
              address: address,
              productId: p.productId || '',
              productName: p.name,
              coveringType: p.coveringType || '',
              size: state.selectedSize || '',
              quantity: state.quantity,
              unitPrice: unitPrice,
              totalAmount: totalAmount,
              imageUrl: imageUrl,
            }),
          });
          var data = await res.json();
          if (!data || !data.ok) {
            throw new Error((data && data.error) || 'Could not save order.');
          }
          orderId = String(data.orderId || '');
        }

        var lines = [
          '*New Order — ' + (CFG.SHOP_NAME || 'Sri Covering Jewellery & Gold Smith') + '*',
        ];
        if (orderId) lines.push('Order ID: ' + orderId);
        lines.push('');
        lines.push('Product ID: ' + (p.productId || '-'));
        lines.push('Product Name: ' + p.name);
        if (p.coveringType) lines.push('Covering Type: ' + p.coveringType);
        if (state.selectedSize) lines.push('Size: ' + state.selectedSize);
        lines.push('Quantity: ' + state.quantity);
        lines.push('Total Amount: ' + formatINR(totalAmount));
        if (imageUrl) lines.push('ImageURL: ' + imageUrl);
        lines.push('');
        lines.push('Customer Name: ' + customerName);
        lines.push('Phone / WhatsApp: ' + phone);
        lines.push('Delivery Address: ' + address);

        var waUrl = buildWhatsAppUrl(lines.join('\n'));

        form.hidden = true;
        if (successEl) {
          successEl.innerHTML =
            '<div class="success-box">' +
            '<h2>Order Saved</h2>' +
            '<p>Redirecting to WhatsApp (9489577529) to confirm your order.</p>' +
            '<a href="' + esc(waUrl) + '" class="btn btn-primary btn-full">Open WhatsApp</a>' +
            '</div>';
          successEl.hidden = false;
        }
        form.reset();

        window.location.href = waUrl;
      } catch (err) {
        if (errEl) {
          errEl.textContent = err && err.message ? err.message : 'Unable to submit order.';
          errEl.hidden = false;
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Confirm & Open WhatsApp';
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     Screen 4: Custom Goldsmith Order Page (goldsmith.html)
     Saves strictly to "Goldsmith Orders": Customer Name, Design, Contact, Upload
     ------------------------------------------------------------------------ */
  function compressPhoto(file) {
    var limits = CFG.UPLOAD || {};
    var maxEdge = Number(limits.MAX_EDGE_PX) || 1280;
    var quality = Number(limits.JPEG_QUALITY) || 0.78;
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Could not read photo.')); };
      reader.onload = function (ev) {
        var img = new Image();
        img.onerror = function () { reject(new Error('Please select a valid image file.')); };
        img.onload = function () {
          var w = img.width;
          var h = img.height;
          if (w > maxEdge || h > maxEdge) {
            if (w >= h) { h = Math.round((h * maxEdge) / w); w = maxEdge; }
            else { w = Math.round((w * maxEdge) / h); h = maxEdge; }
          }
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve({ name: file.name, dataUrl: canvas.toDataURL('image/jpeg', quality) });
        };
        img.src = String(ev.target.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function bindGoldsmith() {
    var form = document.querySelector('[data-gs-form]');
    if (!form) return;

    var dropzone = document.querySelector('[data-dropzone]');
    var fileInput = document.querySelector('[data-gs-file]');
    var preview = document.querySelector('[data-gs-preview]');
    var errEl = document.querySelector('[data-gs-error]');
    var successEl = document.querySelector('[data-gs-success]');
    var submitBtn = document.querySelector('[data-gs-submit]');

    function renderPreview() {
      if (!preview) return;
      if (!state.uploadedPhoto) {
        preview.innerHTML = '';
        return;
      }
      preview.innerHTML =
        '<div class="preview-box">' +
        '<img src="' + esc(safeUrl(state.uploadedPhoto.dataUrl)) + '" alt="Selected design photo" />' +
        '<button type="button" class="preview-remove" data-remove-photo aria-label="Remove photo">&times;</button>' +
        '</div>';
    }

    async function handleFile(file) {
      if (!file) return;
      if (!/^image\//i.test(file.type)) {
        if (errEl) { errEl.textContent = 'Please upload a JPG, PNG, or WEBP image.'; errEl.hidden = false; }
        return;
      }
      var maxMb = (CFG.UPLOAD && Number(CFG.UPLOAD.MAX_RAW_MB)) || 10;
      if (file.size > maxMb * 1024 * 1024) {
        if (errEl) { errEl.textContent = 'Photo must be smaller than ' + maxMb + ' MB.'; errEl.hidden = false; }
        return;
      }
      if (errEl) errEl.hidden = true;
      try {
        state.uploadedPhoto = await compressPhoto(file);
        renderPreview();
      } catch (e) {
        if (errEl) { errEl.textContent = e.message || 'Could not load photo.'; errEl.hidden = false; }
      }
    }

    if (dropzone && fileInput) {
      dropzone.addEventListener('click', function () { fileInput.click(); });
      dropzone.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); fileInput.click(); }
      });
      dropzone.addEventListener('dragover', function (ev) { ev.preventDefault(); dropzone.classList.add('is-dragover'); });
      dropzone.addEventListener('dragleave', function () { dropzone.classList.remove('is-dragover'); });
      dropzone.addEventListener('drop', function (ev) {
        ev.preventDefault();
        dropzone.classList.remove('is-dragover');
        if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0]) {
          handleFile(ev.dataTransfer.files[0]);
        }
      });
      fileInput.addEventListener('change', function () {
        if (fileInput.files && fileInput.files[0]) handleFile(fileInput.files[0]);
        fileInput.value = '';
      });
    }

    if (preview) {
      preview.addEventListener('click', function (ev) {
        if (ev.target.closest('[data-remove-photo]')) {
          state.uploadedPhoto = null;
          renderPreview();
        }
      });
    }

    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var customerName = String(form.elements.customerName.value || '').trim();
      var phone = String(form.elements.whatsappNumber.value || '').trim();
      var design = form.elements.design ? String(form.elements.design.value || '').trim() : '';
      var address = String(form.elements.address.value || '').trim();

      if (!customerName || !phone || !design || !address) {
        if (errEl) {
          errEl.textContent = 'Please enter your name, WhatsApp number, design details, and delivery address.';
          errEl.hidden = false;
        }
        return;
      }
      if (!state.uploadedPhoto) {
        if (errEl) { errEl.textContent = 'Please upload a design photo from your phone or device.'; errEl.hidden = false; }
        return;
      }
      if (errEl) errEl.hidden = true;

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Uploading Photo...';
      }

      var uploadUrl = '';
      try {
        if (isSheetReady()) {
          var res = await fetch(CFG.SCRIPT_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              action: 'submitGoldsmithOrder',
              customerName: customerName,
              design: design,
              phone: phone,
              address: address,
              photo: state.uploadedPhoto,
            }),
          });
          var data = await res.json();
          if (!data || !data.ok) {
            throw new Error((data && data.error) || 'Could not upload custom order.');
          }
          uploadUrl = String(data.uploadUrl || '');
        }

        var lines = [
          '*Custom Goldsmith Order — ' + (CFG.SHOP_NAME || 'Sri Covering Jewellery & Gold Smith') + '*',
          '',
          'Customer Name: ' + customerName,
          'Design: ' + design,
          'Contact: ' + phone,
          'Delivery Address: ' + address,
        ];
        if (uploadUrl) {
          lines.push('ImageURL: ' + uploadUrl);
        }

        var waUrl = buildWhatsAppUrl(lines.join('\n'));

        form.hidden = true;
        if (successEl) {
          successEl.innerHTML =
            '<div class="success-box">' +
            '<h2>Custom Order Submitted</h2>' +
            '<p>Redirecting to WhatsApp (9489577529) with your design details.</p>' +
            (uploadUrl
              ? '<a href="' + esc(safeUrl(uploadUrl)) + '" target="_blank" rel="noopener noreferrer" class="btn btn-glass btn-full" style="margin-bottom:10px;">View Uploaded Photo</a>'
              : '') +
            '<a href="' + esc(waUrl) + '" class="btn btn-primary btn-full">Open WhatsApp</a>' +
            '</div>';
          successEl.hidden = false;
        }
        form.reset();
        state.uploadedPhoto = null;
        renderPreview();

        window.location.href = waUrl;
      } catch (err) {
        if (errEl) {
          errEl.textContent = err && err.message ? err.message : 'Unable to submit custom order.';
          errEl.hidden = false;
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Submit & Open WhatsApp';
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     Event Delegation & Init
     ------------------------------------------------------------------------ */
  function bindEvents() {
    document.addEventListener('click', function (ev) {
      var t = ev.target;

      var catBtn = t.closest('[data-cat]');
      if (catBtn) {
        var name = catBtn.getAttribute('data-cat') || 'All';
        state.activeCategory = state.activeCategory === name ? 'All' : name;
        renderCategories();
        renderProducts();
        var sec = document.getElementById('products');
        if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }

      if (t.closest('[data-reset-filter]')) {
        state.activeCategory = 'All';
        state.searchQuery = '';
        var s = document.querySelector('[data-search-input]');
        if (s) s.value = '';
        renderCategories();
        renderProducts();
        return;
      }

      if (t.closest('[data-home-link]')) {
        ev.preventDefault();
        state.activeCategory = 'All';
        renderCategories();
        renderProducts();
        showCatalogView();
        return;
      }

      var prodBtn = t.closest('[data-open-product]');
      if (prodBtn) {
        openProduct(Number(prodBtn.getAttribute('data-open-product')));
        return;
      }

      if (t.closest('[data-back-catalog]')) {
        showCatalogView();
        return;
      }

      var szBtn = t.closest('[data-size]');
      if (szBtn) {
        state.selectedSize = szBtn.getAttribute('data-size') || '';
        renderProductDetail();
        return;
      }

      if (t.closest('[data-qty-dec]')) {
        state.quantity = Math.max(1, state.quantity - 1);
        renderProductDetail();
        return;
      }

      if (t.closest('[data-qty-inc]')) {
        var maxStock = state.selectedProduct && state.selectedProduct.stockQuantity > 0
          ? state.selectedProduct.stockQuantity
          : 99;
        state.quantity = Math.min(maxStock, state.quantity + 1);
        renderProductDetail();
        return;
      }

      if (t.closest('[data-open-order]')) {
        openOrderModal();
        return;
      }

      if (t.closest('[data-close-modal]') || t.matches('[data-backdrop]')) {
        closeOrderModal();
      }
    });

    var searchInput = document.querySelector('[data-search-input]');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        state.searchQuery = searchInput.value || '';
        var detailView = document.querySelector('[data-view="detail"]');
        if (detailView && !detailView.hidden) showCatalogView();
        renderProducts();
      });
    }

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closeOrderModal();
    });
  }

  function init() {
    hydrateBrand();
    bindEvents();

    var page = document.body.getAttribute('data-page');
    if (page === 'catalog') {
      renderCategories();
      bindOrderForm();
      loadProducts();
    } else if (page === 'goldsmith') {
      bindGoldsmith();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
