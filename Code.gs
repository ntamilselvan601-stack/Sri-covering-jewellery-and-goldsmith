/**
 * Sri Covering Jewellery & Gold Smith — Google Apps Script Backend (Code.gs)
 *
 * Connected Google Sheet exact tabs & columns:
 *   - Products:         ProductID, ProductName, Category, Price, StockQuantity, Description, ImageURL, Type
 *   - Orders:           OrderID, CustomerName, Phone, Items, TotalAmount, OrderStatus, OrderDate, Address
 *   - Goldsmith Orders: Customer Name, Design, Contact, Upload
 *
 * Setup:
 *   1. Open your Google Sheet -> Extensions -> Apps Script.
 *   2. Paste this entire file into Code.gs and Save.
 *   3. Run setupSheets() once (it keeps existing data intact and only creates missing tabs/headers).
 *   4. Deploy -> New deployment -> Web app:
 *        - Execute as: Me
 *        - Who has access: Anyone
 *   5. Paste the generated Web App "/exec" URL into config.js -> SCRIPT_URL.
 */

var SHEET_NAMES = {
  PRODUCTS: 'Products',
  ORDERS: 'Orders',
  GOLDSMITH: 'Goldsmith Orders',
};

var UPLOAD_FOLDER_NAME = 'Sri Covering Goldsmith Designs';
var MAX_BASE64_LENGTH = 5 * 1024 * 1024;
var ALLOWED_MIME_TYPES = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

var PRODUCT_HEADERS = [
  'ProductID',
  'ProductName',
  'Category',
  'Price',
  'StockQuantity',
  'Description',
  'ImageURL',
  'Type',
];

var ORDER_HEADERS = [
  'OrderID',
  'CustomerName',
  'Phone',
  'Items',
  'TotalAmount',
  'OrderStatus',
  'OrderDate',
  'Address',
];

var GOLDSMITH_HEADERS = [
  'Customer Name',
  'Design',
  'Contact',
  'Upload',
];

/**
 * One-time setup: ensures all 3 exact tabs and the Drive upload folder exist.
 * Does NOT overwrite or delete existing rows.
 */
function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  getOrCreateSheet_(ss, SHEET_NAMES.PRODUCTS, PRODUCT_HEADERS);
  getOrCreateSheet_(ss, SHEET_NAMES.ORDERS, ORDER_HEADERS);
  getOrCreateSheet_(ss, SHEET_NAMES.GOLDSMITH, GOLDSMITH_HEADERS);
  getOrCreateUploadFolder_();
  return 'Ready: Products, Orders, Goldsmith Orders tabs and Drive folder verified.';
}

/**
 * GET: Reads all products from the "Products" tab using exact column headers:
 * ProductID, ProductName, Category, Price, StockQuantity, Description, ImageURL, CoveringType
 */
function doGet() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_NAMES.PRODUCTS);
    if (!sheet) {
      return jsonResponse_({
        ok: false,
        error: 'Tab "Products" not found. Run setupSheets() first.',
      });
    }

    var values = sheet.getDataRange().getValues();
    if (values.length <= 1) {
      return jsonResponse_({ ok: true, products: [] });
    }

    var headerRow = values[0].map(function (h) {
      return String(h || '').trim().toLowerCase();
    });

    function colIndex(name, fallbackIdx) {
      var idx = headerRow.indexOf(name.toLowerCase());
      return idx !== -1 ? idx : fallbackIdx;
    }

    var iId = colIndex('ProductID', 0);
    var iName = colIndex('ProductName', 1);
    var iCat = colIndex('Category', 2);
    var iPrice = colIndex('Price', 3);
    var iStock = colIndex('StockQuantity', 4);
    var iDesc = colIndex('Description', 5);
    var iImg = colIndex('ImageURL', 6);
    var iType = headerRow.indexOf('type') !== -1
      ? headerRow.indexOf('type')
      : colIndex('CoveringType', 7);

    var products = [];
    for (var i = 1; i < values.length; i++) {
      var row = values[i];
      var name = String(row[iName] || '').trim();
      if (!name) continue;

      var rawStock = row[iStock];
      var stockQty = rawStock === '' || rawStock == null ? null : Math.max(0, Number(rawStock) || 0);
      var cleanImg = extractImageUrl_(String(row[iImg] || '').trim());
      var typeVal = String(row[iType] || '').trim();

      products.push({
        productId: String(row[iId] || 'P-' + i).trim(),
        name: name,
        category: String(row[iCat] || '').trim(),
        price: Number(row[iPrice]) || 0,
        stockQuantity: stockQty,
        description: String(row[iDesc] || '').trim(),
        imageUrl: cleanImg,
        type: typeVal,
        coveringType: typeVal,
      });
    }

    return jsonResponse_({ ok: true, products: products });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : 'Error loading products.',
    });
  }
}

/**
 * POST: Saves catalog orders to "Orders" and custom orders (+ Drive photo) to "Goldsmith Orders".
 * Sent with Content-Type: text/plain;charset=utf-8 to avoid browser CORS preflight.
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);

    var rawBody = (e && e.postData && e.postData.contents) || '';
    if (!rawBody) {
      return jsonResponse_({ ok: false, error: 'Empty request.' });
    }

    var payload = JSON.parse(rawBody);
    var action = String(payload.action || '');

    if (action === 'submitOrder') {
      return handleOrder_(payload);
    }
    if (action === 'submitGoldsmithOrder') {
      return handleGoldsmith_(payload);
    }

    return jsonResponse_({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : 'Unable to save order.',
    });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

/**
 * Appends row to "Orders":
 * OrderID, CustomerName, Phone, Items, TotalAmount, OrderStatus, OrderDate, Address
 */
function handleOrder_(payload) {
  var customerName = String(payload.customerName || '').trim();
  var phone = String(payload.phone || '').trim();
  var address = String(payload.address || '').trim();
  var productId = String(payload.productId || '').trim();
  var productName = String(payload.productName || '').trim();
  var coveringType = String(payload.coveringType || '').trim();
  var size = String(payload.size || '').trim();
  var quantity = Math.max(1, Math.min(999, Math.round(Number(payload.quantity) || 1)));
  var unitPrice = Math.max(0, Number(payload.unitPrice) || 0);
  var totalAmount = unitPrice > 0 ? unitPrice * quantity : Math.max(0, Number(payload.totalAmount) || 0);
  var imageUrl = extractImageUrl_(String(payload.imageUrl || '').trim());

  if (!customerName || !phone || !address) {
    return jsonResponse_({
      ok: false,
      error: 'Customer name, phone number, and delivery address are required.',
    });
  }
  if (!productName) {
    return jsonResponse_({ ok: false, error: 'Product information is missing.' });
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = getOrCreateSheet_(ss, SHEET_NAMES.ORDERS, ORDER_HEADERS);

  var orderId = generateOrderId_('SCJ');
  var orderDate = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');

  var itemParts = [productId ? productId + ' - ' + productName : productName];
  if (coveringType) itemParts.push('Covering: ' + coveringType);
  if (size) itemParts.push('Size: ' + size);
  itemParts.push('Qty: ' + quantity);
  if (imageUrl) itemParts.push('Image: ' + imageUrl);
  var itemsText = itemParts.join(' | ');

  sheet.appendRow([
    sanitizeCell_(orderId),
    sanitizeCell_(customerName),
    sanitizeCell_(phone),
    sanitizeCell_(itemsText),
    totalAmount,
    'New',
    orderDate,
    sanitizeCell_(address),
  ]);

  return jsonResponse_({
    ok: true,
    orderId: orderId,
    totalAmount: totalAmount,
    quantity: quantity,
    orderStatus: 'New',
    orderDate: orderDate,
  });
}

/**
 * Appends row to "Goldsmith Orders":
 * Customer Name, Design, Contact, Upload
 */
function handleGoldsmith_(payload) {
  var customerName = String(payload.customerName || '').trim();
  var design = String(payload.design || '').trim();
  var phone = String(payload.phone || '').trim();
  var address = String(payload.address || '').trim();

  if (!customerName || !phone || !address) {
    return jsonResponse_({
      ok: false,
      error: 'Customer name, WhatsApp number, and delivery address are required.',
    });
  }

  var uploadUrl = '';
  if (payload.photo && payload.photo.dataUrl) {
    var folder = getOrCreateUploadFolder_();
    uploadUrl = savePhotoToDrive_(folder, customerName, payload.photo);
  }

  var contactText = address ? phone + ' | ' + address : phone;

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = getOrCreateSheet_(ss, SHEET_NAMES.GOLDSMITH, GOLDSMITH_HEADERS);

  sheet.appendRow([
    sanitizeCell_(customerName),
    sanitizeCell_(design || 'Custom Design Photo'),
    sanitizeCell_(contactText),
    sanitizeCell_(uploadUrl),
  ]);

  return jsonResponse_({
    ok: true,
    uploadUrl: uploadUrl,
  });
}

function savePhotoToDrive_(folder, customerName, photo) {
  var dataUrl = String(photo.dataUrl || '');
  var match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!match) return '';

  var mimeType = match[1];
  var base64Data = match[2];
  var ext = ALLOWED_MIME_TYPES[mimeType];
  if (!ext || base64Data.length > MAX_BASE64_LENGTH) return '';

  var safeName = String(customerName || 'customer')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 24);
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
  var blob = Utilities.newBlob(
    Utilities.base64Decode(base64Data),
    mimeType,
    'goldsmith_' + stamp + '_' + safeName + ext
  );
  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return 'https://drive.google.com/file/d/' + file.getId() + '/view?usp=sharing';
}

function getOrCreateUploadFolder_() {
  var folders = DriveApp.getFoldersByName(UPLOAD_FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(UPLOAD_FOLDER_NAME);
}

function getOrCreateSheet_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0 && headers && headers.length) {
    var range = sheet.getRange(1, 1, 1, headers.length);
    range.setValues([headers]);
    range.setFontWeight('bold');
    range.setBackground('#0B1D19');
    range.setFontColor('#DFBE6F');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function generateOrderId_(prefix) {
  var d = new Date();
  var yy = String(d.getFullYear()).slice(-2);
  var mm = ('0' + (d.getMonth() + 1)).slice(-2);
  var dd = ('0' + d.getDate()).slice(-2);
  var rand = Math.floor(1000 + Math.random() * 9000);
  return prefix + '-' + yy + mm + dd + '-' + rand;
}

function sanitizeCell_(value) {
  var str = String(value == null ? '' : value);
  if (/^[=+\-@\t\r]/.test(str)) return "'" + str;
  return str;
}

function sanitizeHttpUrl_(url) {
  if (!url) return '';
  return /^https?:\/\//i.test(url) ? url : '';
}

function extractImageUrl_(raw) {
  var str = String(raw || '').trim();
  if (!str) return '';
  var imgMatch = str.match(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/i);
  if (imgMatch && imgMatch[1]) return sanitizeHttpUrl_(imgMatch[1].trim());
  return sanitizeHttpUrl_(str);
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
