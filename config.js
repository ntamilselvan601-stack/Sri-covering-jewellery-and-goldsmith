/**
 * Sri Covering Jewellery — Configuration
 *
 * Paste your deployed Google Apps Script Web App "/exec" URL into SCRIPT_URL below.
 * All WhatsApp orders redirect strictly to 9489577529 (+91 9489577529).
 */
window.SHOP_CONFIG = {
  // Google Apps Script Web App URL (ends with /exec)
  SCRIPT_URL: '',

  // Optional separate Apps Script Web App "/exec" URL for the Users Database sheet.
  // Leave blank to reuse SCRIPT_URL above (Code.gs opens USERS_SHEET_ID directly).
  USERS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbycXovm9L19dmerySkG6WGflCpjuI2gCICLx6r55y25-51_huOU4Y0Zm4L356jZoSjG9g/exec',

  // Users Database Google Sheet ID & exact tab name (used by Code.gs)
  USERS_SHEET_ID: '1VKpLl46GiAandJe6_NgvZMmODGuSPKXhqZHd-e2NlEI',

  // Synced Google Sheet CSV snapshot (used automatically when SCRIPT_URL is blank)
  PRODUCTS_CSV_URL: './assets/aistudio/Sri_Covering_Jewelry___Store_Database_987457ec',

  // Shop Identity
  SHOP_NAME: 'Sri Covering Jewellery',
  SHORT_NAME: 'Sri Covering',

  // Primary WhatsApp order redirect number (strictly 9489577529)
  WHATSAPP_NUMBER: '919489577529',
  WHATSAPP_DISPLAY: '9489577529',

  // Shop Address & Secondary Contact Numbers (displayed in footer)
  SHOP_ADDRESS: 'கம்மாளர் தெரு, ஒரத்தநாடு, தஞ்சாவூர்',
  SECONDARY_PHONES: ['9489577539', '9965981832'],

  // Exact Google Sheet Tabs
  SHEET_TABS: {
    PRODUCTS: 'Products',
    ORDERS: 'Orders',
    GOLDSMITH: 'Goldsmith Orders',
    USERS: 'Users Database',
  },

  // Currency
  CURRENCY_SYMBOL: '₹',
  LOCALE: 'en-IN',

  // Categories displayed on the Home / Catalog screen
  CATEGORIES: [
    { name: 'Earrings', image: './src/assets/images/cat_earrings_dark_1798629648021.jpg' },
    { name: 'Rings', image: './src/assets/images/cat_rings_dark_1798629647964.jpg' },
    { name: 'Bangles', image: './src/assets/images/cat_bangles_dark_1798629649037.jpg' },
    { name: 'Necklace', image: './src/assets/images/cat_necklace_dark_1798629649228.jpg' },
    { name: 'Chains', image: './src/assets/images/cat_chains_dark_1798629649613.jpg' },
    { name: 'Custom Order', href: './goldsmith.html', isCustomLink: true },
  ],

  // Optional category size selector pills
  DEFAULT_SIZES_BY_CATEGORY: {
    rings: ['10', '12', '14', '16', '18', '20'],
    bangles: ['2-2', '2-4', '2-6', '2-8'],
    chains: ['18 in', '20 in', '22 in', '24 in'],
  },

  // Direct phone photo upload compression settings (goldsmith.html)
  UPLOAD: {
    MAX_RAW_MB: 10,
    MAX_EDGE_PX: 1280,
    JPEG_QUALITY: 0.78,
  },
};
