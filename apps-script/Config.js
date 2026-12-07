/**
 * Config.js — constants, database schema and default settings.
 *
 * SECURITY NOTE: in Apps Script, every top-level function whose name does NOT
 * end in "_" can be invoked from the browser via google.script.run. This project
 * therefore exposes only: doGet, apiCall (the authenticated router), and a few
 * editor-only functions that verify the caller is the script owner. Every other
 * function ends in "_" and is private.
 */

var APP = {
  NAME: 'Personal Inventory',
  VERSION: '1.1.0',
  SCHEMA_VERSION: 2,   // bump when SCHEMA changes; the first API call after deploy migrates the sheets
  TZ: 'Asia/Kolkata',

  // Session lifetimes
  OWNER_SESSION_HOURS: 12,
  USER_SESSION_HOURS: 8,
  SESSION_IDLE_MINUTES: 120,

  // OTP
  OTP_TTL_MINUTES: 10,
  OTP_MAX_ATTEMPTS: 5,
  OTP_MAX_SENDS_PER_HOUR: 5,
  OTP_GLOBAL_SENDS_PER_HOUR: 60,
  OTP_LOCKOUT_MINUTES: 15,

  // Invitations
  INVITE_EXPIRY_DAYS: 7,

  // Files
  MAX_UPLOAD_BYTES: 10 * 1024 * 1024,
  MAX_IMPORT_BYTES: 20 * 1024 * 1024,
  IMAGE_PREVIEW_PX: 1000,
  IMAGE_MIME: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'],
  DOC_MIME: [
    'application/pdf', 'text/plain', 'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'image/jpeg', 'image/png'
  ],

  // Backups
  BACKUP_RETENTION: 30,
  BACKUP_HOUR: 2,

  // Logs
  LOG_MAX_ROWS: 50000
};

/** Script-property keys. Values are set by setupApp() — never by the browser. */
var PROP = {
  DB_ID: 'DB_SPREADSHEET_ID',
  ROOT: 'ROOT_FOLDER_ID',
  IMAGES: 'IMAGES_FOLDER_ID',
  DOCS: 'DOCS_FOLDER_ID',
  BACKUPS: 'BACKUPS_FOLDER_ID',
  IMPORTS: 'IMPORTS_FOLDER_ID',
  EXPORTS: 'EXPORTS_FOLDER_ID',
  OWNER: 'OWNER_EMAIL',
  SECRET: 'APP_SECRET',
  GLOBAL_EPOCH: 'GLOBAL_SESSION_EPOCH',
  SCHEMA_VERSION: 'SCHEMA_VERSION'
};

/**
 * Column types: s = text, n = number, b = boolean, j = JSON text.
 * Text columns are stored with plain-text number format so Sheets never
 * re-interprets them (dates stay "yyyy-mm-dd", IDs keep leading zeros).
 */
var SCHEMA = {
  Config: {
    key: 'key',
    cols: [['key', 's'], ['value', 's'], ['updatedAt', 's']]
  },
  Users: {
    key: 'email',
    cols: [['email', 's'], ['name', 's'], ['role', 's'], ['status', 's'],
      ['inviteTokenHash', 's'], ['inviteExpiresAt', 's'], ['invitedAt', 's'], ['invitedBy', 's'],
      ['activatedAt', 's'], ['lastLoginAt', 's'], ['sessionEpoch', 'n'], ['notes', 's'], ['updatedAt', 's']]
  },
  Sessions: {
    key: 'tokenHash',
    cols: [['tokenHash', 's'], ['email', 's'], ['role', 's'], ['method', 's'], ['createdAt', 's'],
      ['expiresAt', 's'], ['epoch', 'n'], ['globalEpoch', 'n'], ['revoked', 'b'], ['revokedAt', 's']]
  },
  Items: {
    key: 'itemId',
    cols: [['itemId', 's'], ['category', 's'], ['country', 's'], ['denomination', 's'], ['yearSeries', 's'],
      ['title', 's'], ['serialRef', 's'], ['grade', 's'], ['collectionId', 's'], ['sellingPrice', 'n'],
      ['storageLocation', 's'], ['notes', 's'], ['createdAt', 's'], ['updatedAt', 's'], ['updatedBy', 's'],
      ['version', 'n'], ['deleted', 'b']]
  },
  Purchases: {
    key: 'purchaseId',
    cols: [['purchaseId', 's'], ['date', 's'], ['invoiceNo', 's'], ['seller', 's'], ['itemId', 's'],
      ['platform', 's'], ['qty', 'n'], ['unitCost', 'n'], ['shipping', 'n'], ['paymentMode', 's'],
      ['trackingNo', 's'], ['status', 's'], ['notes', 's'], ['createdAt', 's'], ['updatedAt', 's'],
      ['updatedBy', 's'], ['deleted', 'b'],
      // v1.1: discount ('' | 'percent' | 'amount'), the entered value, and the resulting amount
      ['discountType', 's'], ['discountValue', 'n'], ['discount', 'n']]
  },
  Sales: {
    key: 'saleId',
    cols: [['saleId', 's'], ['date', 's'], ['orderNo', 's'], ['buyer', 's'], ['itemId', 's'], ['channel', 's'],
      ['qty', 'n'], ['unitPrice', 'n'], ['shipCharged', 'n'], ['shipCost', 'n'], ['fee', 'n'],
      ['paymentStatus', 's'], ['orderStatus', 's'], ['trackingNo', 's'], ['notes', 's'], ['createdAt', 's'],
      ['updatedAt', 's'], ['updatedBy', 's'], ['deleted', 'b'],
      ['discountType', 's'], ['discountValue', 'n'], ['discount', 'n']]
  },
  // v1.1: issued invoices. Each row is a snapshot of the transaction at issue time, so the PDF never changes later.
  Invoices: {
    key: 'invoiceId',
    cols: [['invoiceId', 's'], ['invoiceNo', 's'], ['type', 's'], ['refId', 's'], ['issueDate', 's'], ['txDate', 's'],
      ['party', 's'], ['reference', 's'], ['itemId', 's'], ['itemTitle', 's'], ['itemDetails', 's'], ['qty', 'n'],
      ['unitPrice', 'n'], ['subtotal', 'n'], ['discountType', 's'], ['discountValue', 'n'], ['discount', 'n'],
      ['charges', 'n'], ['total', 'n'], ['paymentInfo', 's'], ['notes', 's'], ['status', 's'], ['createdAt', 's'],
      ['createdBy', 's'], ['cancelledAt', 's']]
  },
  // v1.1: public catalogue links (anyone with the link may VIEW the selected items' safe fields).
  PublicLinks: {
    key: 'linkId',
    cols: [['linkId', 's'], ['token', 's'], ['title', 's'], ['message', 's'], ['scopeType', 's'], ['scopeIds', 'j'],
      ['showPrice', 'b'], ['showImages', 'b'], ['showStock', 'b'], ['expiresAt', 's'], ['revoked', 'b'],
      ['revokedAt', 's'], ['createdAt', 's'], ['createdBy', 's']]
  },
  Collections: {
    key: 'collectionId',
    cols: [['collectionId', 's'], ['name', 's'], ['description', 's'], ['createdAt', 's'], ['updatedAt', 's'], ['deleted', 'b']]
  },
  Albums: {
    key: 'albumId',
    cols: [['albumId', 's'], ['name', 's'], ['description', 's'], ['itemIds', 'j'], ['createdAt', 's'],
      ['updatedAt', 's'], ['deleted', 'b']]
  },
  Files: {
    key: 'fileId',
    cols: [['fileId', 's'], ['itemId', 's'], ['kind', 's'], ['driveFileId', 's'], ['name', 's'], ['mimeType', 's'],
      ['size', 'n'], ['caption', 's'], ['createdAt', 's'], ['createdBy', 's'], ['deleted', 'b']]
  },
  Shares: {
    key: 'shareId',
    cols: [['shareId', 's'], ['token', 's'], ['granteeEmail', 's'], ['scopeType', 's'], ['scopeIds', 'j'],
      ['viewDetails', 'b'], ['viewImages', 'b'], ['downloadImages', 'b'], ['viewDocs', 'b'], ['downloadDocs', 'b'],
      ['edit', 'b'], ['expiresAt', 's'], ['revoked', 'b'], ['revokedAt', 's'], ['createdAt', 's'],
      ['createdBy', 's'], ['note', 's']]
  },
  Lists: {
    key: null,
    cols: [['category', 's'], ['grade', 's'], ['channel', 's'], ['paymentMode', 's'], ['purchaseStatus', 's'],
      ['saleStatus', 's'], ['paymentStatus', 's']]
  },
  AccessLog: {
    key: null,
    cols: [['ts', 's'], ['email', 's'], ['role', 's'], ['action', 's'], ['target', 's'], ['result', 's'], ['detail', 's']]
  },
  BackupLog: {
    key: 'backupId',
    cols: [['backupId', 's'], ['ts', 's'], ['type', 's'], ['spreadsheetFileId', 's'], ['metadataFileId', 's'],
      ['fileRefsFileId', 's'], ['name', 's'], ['status', 's'], ['detail', 's'], ['by', 's']]
  }
};

/** Tables restored by default. Security tables are opt-in; Sessions never. */
var RESTORE_DATA_TABLES = ['Items', 'Purchases', 'Sales', 'Collections', 'Albums', 'Files', 'Lists', 'Config', 'Invoices'];
var RESTORE_SECURITY_TABLES = ['Users', 'Shares', 'PublicLinks'];

/** Default dropdown lists — taken from the owner's Currency_Coin_Inventory.xlsx "Lists" sheet. */
var DEFAULT_LISTS = {
  category: ['Indian Note', 'Indian Coin', 'Foreign Note', 'Foreign Coin'],
  grade: ['UNC', 'AU', 'XF', 'VF', 'F', 'Poor', 'BU', 'Proof'],
  channel: ['Instagram', 'WhatsApp', 'Facebook', 'eBay', 'OLX', 'Auction', 'Dealer / Shop', 'Exhibition', 'Offline', 'Other'],
  paymentMode: ['UPI', 'Bank Transfer', 'Cash', 'Card', 'PayPal', 'Other'],
  purchaseStatus: ['Ordered', 'In Transit', 'Received', 'Cancelled', 'Returned'],
  saleStatus: ['To Dispatch', 'Dispatched', 'Delivered', 'Returned', 'Cancelled'],
  paymentStatus: ['Paid', 'Pending', 'Refunded']
};

/** Item-ID prefixes, as suggested in the workbook's Guide sheet. */
var CATEGORY_PREFIX = {
  'Indian Note': 'INN', 'Indian Coin': 'INC', 'Foreign Note': 'FRN', 'Foreign Coin': 'FRC'
};

/** Default owner-editable settings (stored in the Config sheet). */
var DEFAULT_SETTINGS = {
  appName: APP.NAME,
  lowStockThreshold: 2,
  inviteExpiryDays: APP.INVITE_EXPIRY_DAYS,
  backupRetention: APP.BACKUP_RETENTION,
  backupHour: APP.BACKUP_HOUR,
  googleClientId: '',
  currency: '₹',
  // v1.1: printed on invoices / used by public catalogue links
  businessName: '',
  businessAddress: '',
  businessPhone: '',
  businessEmail: '',
  taxId: '',
  invoiceTerms: 'Thank you for your business.',
  whatsappNumber: ''
};

/** Fields an explicitly authorised shared editor may change. Cost/price/location/notes never. */
var SHARED_EDITABLE_FIELDS = ['country', 'denomination', 'yearSeries', 'title', 'serialRef', 'grade'];

/** Item fields a shared user with viewDetails may see. Purchase cost, profit, storage and notes are never shared. */
var SHARED_VISIBLE_FIELDS = ['itemId', 'category', 'country', 'denomination', 'yearSeries', 'title', 'serialRef', 'grade', 'sellingPrice'];

var PERM_KEYS = ['viewDetails', 'viewImages', 'downloadImages', 'viewDocs', 'downloadDocs', 'edit'];

/** v1.1: fields a PUBLIC catalogue link may show (when the link allows it). Never cost, notes, storage, documents or Drive IDs. */
var PUBLIC_ITEM_FIELDS = ['itemId', 'category', 'country', 'denomination', 'yearSeries', 'title', 'serialRef', 'grade'];
var DISCOUNT_TYPES = ['', 'percent', 'amount'];
