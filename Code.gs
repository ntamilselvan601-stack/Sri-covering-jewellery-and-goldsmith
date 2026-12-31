/**
 * Sri Covering Jewellery — Google Apps Script Backend (Code.gs)
 *
 * Connected Google Sheet exact tabs & columns:
 *   - Products:         ProductID, ProductName, Category, Price, StockQuantity, Description, ImageURL, Type
 *   - Orders:           OrderID, CustomerName, Phone, Items, TotalAmount, OrderStatus, OrderDate, Address
 *   - Goldsmith Orders: Customer Name, Design, Contact, Upload
 *   - Users Database:   Email, Password (in spreadsheet 1VKpLl46GiAandJe6_NgvZMmODGuSPKXhqZHd-e2NlEI)
 *
 * Setup:
 *   1. Open your Google Sheet -> Extensions -> Apps Script.
 *   2. Paste this entire file into Code.gs and Save.
 *   3. Run setupSheets() once (it keeps existing data intact and only creates missing tabs/headers).
 *   4. Deploy -> New deployment -> Web app:
 *        - Execute as: Me
 *        - Who has access: Anyone
 *   5. Paste the generated Web App "/exec" URL into config.js -> SCRIPT_URL (or USERS_SCRIPT_URL).
 */

var USERS_SHEET_ID = '1VKpLl46GiAandJe6_NgvZMmODGuSPKXhqZHd-e2NlEI';
var PASSWORD_HASH_ROUNDS = 1000;

var SHEET_NAMES = {
  PRODUCTS: 'Products',
  ORDERS: 'Orders',
  GOLDSMITH: 'Goldsmith Orders',
  USERS: 'Users Database',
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

var USER_HEADERS = [
  'Email',
  'Password',
];

/**
 * One-time setup: ensures all tabs and the Drive upload folder exist.
 * Does NOT overwrite or delete existing rows.
 */
function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  getOrCreateSheet_(ss, SHEET_NAMES.PRODUCTS, PRODUCT_HEADERS);
  getOrCreateSheet_(ss, SHEET_NAMES.ORDERS, ORDER_HEADERS);
  getOrCreateSheet_(ss, SHEET_NAMES.GOLDSMITH, GOLDSMITH_HEADERS);
  getUsersSheet_(true);
  getOrCreateUploadFolder_();
  return 'Ready: Products, Orders, Goldsmith Orders, Users Database tabs and Drive folder verified.';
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
    if (action === 'loginUser') {
      return handleLogin_(payload);
    }
    if (action === 'registerUser') {
      return handleRegister_(payload);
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

/**
 * Opens the "Users Database" sheet containing Email & Password columns.
 * Checks USERS_SHEET_ID first, then falls back to the active spreadsheet.
 */
function getUsersSheet_(createIfMissing) {
  var ss = null;
  if (USERS_SHEET_ID) {
    try {
      ss = SpreadsheetApp.openById(USERS_SHEET_ID);
    } catch (_err) {
      ss = null;
    }
  }
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  }
  if (!ss) {
    throw new Error('Unable to access the Users Database spreadsheet.');
  }

  var sheet = ss.getSheetByName(SHEET_NAMES.USERS);
  if (!sheet) {
    var allSheets = ss.getSheets();
    var targetLower = SHEET_NAMES.USERS.toLowerCase();
    for (var i = 0; i < allSheets.length; i++) {
      if (allSheets[i].getName().trim().toLowerCase() === targetLower) {
        sheet = allSheets[i];
        break;
      }
    }
    if (!sheet && allSheets.length > 0) {
      for (var j = 0; j < allSheets.length; j++) {
        var firstRow = allSheets[j].getLastRow() > 0
          ? allSheets[j].getRange(1, 1, 1, Math.max(2, allSheets[j].getLastColumn())).getValues()[0]
          : [];
        var normalized = firstRow.map(function (h) {
          return String(h || '').trim().toLowerCase();
        });
        if (normalized.indexOf('email') !== -1 && normalized.indexOf('password') !== -1) {
          sheet = allSheets[j];
          break;
        }
      }
    }
  }

  if (!sheet && createIfMissing) {
    sheet = getOrCreateSheet_(ss, SHEET_NAMES.USERS, USER_HEADERS);
  }
  if (!sheet) {
    throw new Error('Tab "Users Database" with Email and Password columns was not found.');
  }
  return sheet;
}

function getUserColumnIndexes_(headerRow) {
  var normalized = headerRow.map(function (h) {
    return String(h || '').trim().toLowerCase();
  });
  var iEmail = normalized.indexOf('email');
  var iPassword = normalized.indexOf('password');
  if (iEmail === -1 || iPassword === -1) {
    throw new Error('Users Database sheet must have exact "Email" and "Password" column headers.');
  }
  return { email: iEmail, password: iPassword, width: Math.max(headerRow.length, iEmail + 1, iPassword + 1) };
}

function isValidEmail_(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function bytesToHex_(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    if (b < 0) b += 256;
    out += ('0' + b.toString(16)).slice(-2);
  }
  return out;
}

function timingSafeEqual_(a, b) {
  var sa = String(a == null ? '' : a);
  var sb = String(b == null ? '' : b);
  var maxLen = Math.max(sa.length, sb.length);
  var diff = sa.length ^ sb.length;
  for (var i = 0; i < maxLen; i++) {
    var ca = i < sa.length ? sa.charCodeAt(i) : 0;
    var cb = i < sb.length ? sb.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

function computeSaltedHash_(password, salt, rounds) {
  var input = salt + ':' + password;
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input, Utilities.Charset.UTF_8);
  var total = Math.max(1, Number(rounds) || PASSWORD_HASH_ROUNDS);
  for (var r = 1; r < total; r++) {
    digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, digest);
  }
  return bytesToHex_(digest);
}

function hashPasswordForSheet_(password) {
  var salt = Utilities.getUuid().replace(/-/g, '');
  var hex = computeSaltedHash_(password, salt, PASSWORD_HASH_ROUNDS);
  return 'sha256i$' + PASSWORD_HASH_ROUNDS + '$' + salt + '$' + hex;
}

function verifySheetPassword_(inputPassword, storedValue) {
  var stored = String(storedValue == null ? '' : storedValue);
  if (!stored) return false;
  var match = stored.match(/^sha256i\$(\d+)\$([a-f0-9]+)\$([a-f0-9]{64})$/i);
  if (match) {
    var rounds = Number(match[1]);
    var salt = match[2];
    var expectedHex = match[3].toLowerCase();
    var actualHex = computeSaltedHash_(inputPassword, salt, rounds);
    return timingSafeEqual_(actualHex, expectedHex);
  }
  // Supports existing plaintext Password entries typed directly in the Google Sheet
  return timingSafeEqual_(inputPassword, stored);
}

/**
 * Verifies Email and Password against the "Users Database" sheet.
 * Never returns the Password column to the client.
 */
function handleLogin_(payload) {
  var email = String(payload.email || '').trim().toLowerCase();
  var password = String(payload.password || '');

  if (!email || !isValidEmail_(email) || !password) {
    return jsonResponse_({ ok: false, error: 'Please enter a valid email and password.' });
  }

  var sheet = getUsersSheet_(false);
  var values = sheet.getDataRange().getValues();
  if (values.length <= 1) {
    return jsonResponse_({ ok: false, error: 'Invalid email or password.' });
  }

  var cols = getUserColumnIndexes_(values[0]);
  var matched = false;
  var matchedEmail = email;

  for (var i = 1; i < values.length; i++) {
    var rowEmail = String(values[i][cols.email] || '').trim().toLowerCase();
    if (!rowEmail || rowEmail !== email) continue;
    var rowPassword = values[i][cols.password];
    if (verifySheetPassword_(password, rowPassword)) {
      matched = true;
      matchedEmail = rowEmail;
    }
    break;
  }

  if (!matched) {
    return jsonResponse_({ ok: false, error: 'Invalid email or password.' });
  }

  return jsonResponse_({
    ok: true,
    user: { email: matchedEmail },
  });
}

/**
 * Registers a new user row in "Users Database" using exact Email & Password columns.
 * Stores a salted multi-round SHA-256 hash instead of plaintext.
 */
function handleRegister_(payload) {
  var email = String(payload.email || '').trim().toLowerCase();
  var password = String(payload.password || '');

  if (!email || !isValidEmail_(email)) {
    return jsonResponse_({ ok: false, error: 'Please enter a valid email address.' });
  }
  if (password.length < 8) {
    return jsonResponse_({ ok: false, error: 'Password must be at least 8 characters.' });
  }

  var sheet = getUsersSheet_(true);
  var values = sheet.getDataRange().getValues();
  var cols = values.length > 0
    ? getUserColumnIndexes_(values[0])
    : { email: 0, password: 1, width: 2 };

  for (var i = 1; i < values.length; i++) {
    var existingEmail = String(values[i][cols.email] || '').trim().toLowerCase();
    if (existingEmail === email) {
      return jsonResponse_({
        ok: false,
        error: 'An account with this email already exists. Please sign in.',
      });
    }
  }

  var newRow = [];
  for (var c = 0; c < cols.width; c++) {
    newRow.push('');
  }
  newRow[cols.email] = sanitizeCell_(email);
  newRow[cols.password] = hashPasswordForSheet_(password);

  sheet.appendRow(newRow);

  return jsonResponse_({
    ok: true,
    user: { email: email },
  });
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
