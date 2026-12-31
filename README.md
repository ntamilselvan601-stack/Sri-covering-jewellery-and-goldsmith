# Sri Covering Jewellery

Customer-only, mobile-first dark-themed storefront connected to your Google Sheet with automatic WhatsApp ordering to **9489577529**.

## Google Sheet Tabs & Exact Columns

- **`Products`**: `ProductID`, `ProductName`, `Category`, `Price`, `StockQuantity`, `Description`, `ImageURL`, `Type`
- **`Orders`**: `OrderID`, `CustomerName`, `Phone`, `Items`, `TotalAmount`, `OrderStatus`, `OrderDate`, `Address`
- **`Goldsmith Orders`**: `Customer Name`, `Design`, `Contact`, `Upload`
- **`Users Database`**: `Email`, `Password` (Spreadsheet ID: `1VKpLl46GiAandJe6_NgvZMmODGuSPKXhqZHd-e2NlEI`)

## Setup Steps

1. Open your Google Sheet and go to **Extensions → Apps Script**.
2. Replace `Code.gs` with the included **`Code.gs`** file and click **Save**.
3. Run **`setupSheets()`** once (approve Sheets & Drive permissions). Existing rows are preserved.
4. Click **Deploy → New deployment → Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
5. Copy the generated Web App URL (ending in **`/exec`**) and paste it into `SCRIPT_URL` in **`config.js`** (or `USERS_SCRIPT_URL` if deploying the Users Database sheet separately).

## Configured Shop Details

- **Primary WhatsApp Orders:** `9489577529` (`https://wa.me/919489577529`)
- **Shop Address (Footer):** `கம்மாளர் தெரு, ஒரத்தநாடு, தஞ்சாவூர்`
- **Secondary Contact Numbers (Footer):** `9489577539`, `996598183`
- **Uploaded Goldsmith Photos Folder:** `Sri Covering Goldsmith Designs` (Google Drive)

## Hosting

Upload `index.html`, `goldsmith.html`, `login.html`, `styles.css`, `config.js`, `app.js`, and `auth.js` together to any static host, or run `npm run build` with Vite to bundle everything into `dist/`.
