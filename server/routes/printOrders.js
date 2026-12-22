import { Router } from 'express';
import multer from 'multer';
import { put } from '@vercel/blob';
import QRCode from 'qrcode';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { db } from '../db.js';
import { authenticate } from '../middleware/auth.js';

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const useVercelBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
const isVercel = Boolean(process.env.VERCEL);
const uploadsDir = isVercel
  ? path.join('/tmp', 'smartprint-uploads')
  : path.join(__dirname, '..', '..', 'data', 'uploads');

if (!useVercelBlob && !isVercel && !fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const ALLOWED_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx',
  '.txt', '.png', '.jpg', '.jpeg', '.webp',
]);

const storage = useVercelBlob || isVercel
  ? multer.memoryStorage()
  : multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, uploadsDir),
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin';
        cb(null, `print-${Date.now()}-${Math.round(Math.random() * 1e6)}${safeExt}`);
      },
    });

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return cb(new Error('Unsupported file type. Upload PDF, Word, PowerPoint, Excel, Image, or TXT.'));
    }
    return cb(null, true);
  },
});

function detectPdfPagesFromBuffer(buf) {
  try {
    const content = buf.toString('latin1');
    const matches = content.match(/\/Type\s*\/Page\b(?!s)/g);
    if (matches && matches.length > 0) {
      return matches.length;
    }
  } catch {
    // Fallback to 1 page if detection fails
  }
  return 1;
}

async function getShopSettingsMap() {
  const rows = await db.all('SELECT key, value FROM shop_settings');
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

async function generateOrderNumber(tx) {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const prefix = `PO-${y}${m}${d}-`;
  const row = await tx.get(
    'SELECT order_number FROM print_orders WHERE order_number LIKE ? ORDER BY id DESC LIMIT 1',
    `${prefix}%`
  );
  let seq = 1;
  if (row?.order_number) {
    const lastSeq = parseInt(row.order_number.slice(prefix.length), 10);
    if (!Number.isNaN(lastSeq)) seq = lastSeq + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

async function generateInvoiceNumber(tx) {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const prefix = `SP-${y}${m}${d}-`;
  const row = await tx.get(
    'SELECT invoice_number FROM sales WHERE invoice_number LIKE ? ORDER BY id DESC LIMIT 1',
    `${prefix}%`
  );
  let seq = 1;
  if (row?.invoice_number) {
    const lastSeq = parseInt(row.invoice_number.slice(prefix.length), 10);
    if (!Number.isNaN(lastSeq)) seq = lastSeq + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

async function deductServiceMaterials(tx, serviceId, multiplier, itemName, invoiceNumber) {
  const svc = await tx.get('SELECT material_consumption_json FROM services WHERE id = ?', serviceId);
  if (!svc?.material_consumption_json) return;
  let materials = [];
  try {
    materials = JSON.parse(svc.material_consumption_json);
  } catch {
    return;
  }
  for (const mat of materials) {
    if (!mat.productId || !mat.qty) continue;
    const prod = await tx.get('SELECT * FROM products WHERE id = ?', mat.productId);
    if (!prod) continue;
    const deductQty = mat.qty * multiplier;
    const prev = prod.current_stock;
    const next = Math.max(0, prev - deductQty);
    await tx.run("UPDATE products SET current_stock = ?, updated_at = datetime('now', 'localtime') WHERE id = ?", next, prod.id);
    await tx.run(
      `INSERT INTO stock_movements (product_id, movement_type, quantity, reference_type, reference_id, previous_stock, new_stock, note, created_by)
       VALUES (?, 'service_consumption', ?, 'print_order', NULL, ?, ?, ?, NULL)`,
      prod.id,
      deductQty,
      prev,
      next,
      `Print order ${itemName} (${invoiceNumber})`
    );
  }
}

// Public: get shop info & printing/binding price list for students
router.get('/public/print-config', wrap(async (_req, res) => {
  const services = await db.all('SELECT * FROM services WHERE is_active = 1 ORDER BY id ASC');
  const settings = await getShopSettingsMap();
  return res.json({
    services,
    shop: {
      shop_name: settings.shop_name || 'SmartPrint Stationery & Printing',
      shop_address: settings.shop_address || '',
      shop_phone: settings.shop_phone || '',
      shop_upi_id: settings.shop_upi_id || '',
      shop_upi_name: settings.shop_upi_name || settings.shop_name || 'SmartPrint',
    },
  });
}));

// Public: upload document and inspect page count
router.post('/public/upload-inspect', (req, res) => {
  upload.single('document')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'File upload failed' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Please select a document to upload' });
    }
    try {
      const ext = path.extname(req.file.originalname || '').toLowerCase();
      const buf = useVercelBlob ? req.file.buffer : fs.readFileSync(req.file.path);
      const detectedPages = ext === '.pdf' ? detectPdfPagesFromBuffer(buf) : 1;

      let storedFilename = req.file.filename;
      if (isVercel && !useVercelBlob) {
        return res.status(500).json({
          error: 'BLOB_READ_WRITE_TOKEN is missing on Vercel. Connect your Public Blob store to this project and redeploy.',
        });
      }
      if (useVercelBlob) {
        const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin';
        const blobName = `print-orders/print-${Date.now()}-${Math.round(Math.random() * 1e6)}${safeExt}`;
        const blob = await put(blobName, req.file.buffer, {
          access: 'public',
          contentType: req.file.mimetype || 'application/octet-stream',
        });
        storedFilename = blob.url;
      }

      return res.json({
        stored_filename: storedFilename,
        original_filename: req.file.originalname,
        mime_type: req.file.mimetype,
        file_size_bytes: req.file.size,
        detected_pages: detectedPages,
      });
    } catch (uploadErr) {
      return res.status(500).json({ error: uploadErr.message || 'Upload processing failed' });
    }
  });
});

// Public: generate UPI QR code for online payment
router.post('/public/upi-qr', wrap(async (req, res) => {
  const { amount_paise = 0, note = 'Print Order' } = req.body || {};
  const settings = await getShopSettingsMap();
  const upiId = (settings.shop_upi_id || '').trim();
  const upiName = (settings.shop_upi_name || settings.shop_name || 'SmartPrint').trim();
  if (!upiId) {
    return res.json({ qr_data_url: null, upi_id: '', upi_uri: '' });
  }
  const amountRupees = (Math.max(0, Number(amount_paise)) / 100).toFixed(2);
  const params = new URLSearchParams({
    pa: upiId,
    pn: upiName,
    am: amountRupees,
    cu: 'INR',
    tn: note.slice(0, 50),
  });
  const upiUri = `upi://pay?${params.toString()}`;
  const qrDataUrl = await QRCode.toDataURL(upiUri, { width: 240, margin: 1 });
  return res.json({ qr_data_url: qrDataUrl, upi_id: upiId, upi_name: upiName, upi_uri: upiUri });
}));

const createOrderSchema = z.object({
  student_name: z.string().min(1, 'Student name is required'),
  classroom: z.string().optional().default(''),
  roll_number: z.string().optional().default(''),
  student_phone: z.string().optional().default(''),
  stored_filename: z.string().min(1, 'Uploaded document is required'),
  original_filename: z.string().min(1),
  mime_type: z.string().optional().default(''),
  file_size_bytes: z.number().int().min(0).optional().default(0),
  page_count: z.number().int().min(1, 'Page count must be at least 1'),
  copies: z.number().int().min(1, 'Copies must be at least 1'),
  print_service_id: z.number().int().positive('Please select a print type'),
  sides: z.enum(['single', 'double']).default('single'),
  binding_service_id: z.number().int().positive().nullable().optional(),
  payment_ref: z.string().min(1, 'Online payment reference / confirmation is required'),
  notes: z.string().optional().default(''),
});

// Public: submit paid student print order
router.post('/public/print-orders', wrap(async (req, res) => {
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid print order' });
  }
  const d = parsed.data;

  const isRemoteBlob = d.stored_filename.startsWith('https://');
  const safeStoredName = isRemoteBlob ? d.stored_filename : path.basename(d.stored_filename);
  if (!isRemoteBlob) {
    const fullPath = path.join(uploadsDir, safeStoredName);
    if (!fs.existsSync(fullPath)) {
      return res.status(400).json({ error: 'Uploaded file not found. Please upload the document again.' });
    }
  }

  const printSvc = await db.get('SELECT * FROM services WHERE id = ? AND is_active = 1', d.print_service_id);
  if (!printSvc) {
    return res.status(400).json({ error: 'Selected printing service is not available' });
  }

  let bindingSvc = null;
  if (d.binding_service_id) {
    bindingSvc = await db.get('SELECT * FROM services WHERE id = ? AND is_active = 1', d.binding_service_id);
  }

  const isBwDoubleSided =
    d.sides === 'double' &&
    (printSvc.default_price_paise === 200 || /b\/w|photocopy/i.test(printSvc.name));
  const printUnitPrice = isBwDoubleSided ? 300 : (printSvc.default_price_paise || 0);
  const billableUnits = isBwDoubleSided ? Math.ceil(d.page_count / 2) * d.copies : d.page_count * d.copies;
  const printSubtotal = billableUnits * printUnitPrice;

  const bindingUnitPrice = bindingSvc ? (bindingSvc.default_price_paise || 0) : 0;
  const bindingSubtotal = bindingSvc ? bindingUnitPrice * d.copies : 0;

  const totalPaise = printSubtotal + bindingSubtotal;
  if (totalPaise <= 0) {
    return res.status(400).json({ error: 'Selected service has ₹0 rate. Please contact shop staff.' });
  }

  const customerLabel = d.classroom.trim()
    ? `${d.student_name.trim()} (${d.classroom.trim()})`
    : d.student_name.trim();

  try {
    const result = await db.transaction(async (tx) => {
      const orderNumber = await generateOrderNumber(tx);
      const invoiceNumber = await generateInvoiceNumber(tx);

      const saleInfo = await tx.run(
        `INSERT INTO sales (invoice_number, customer_name, customer_phone, sale_type, subtotal_paise, discount_paise, total_paise, payment_method, payment_status, notes, created_by)
         VALUES (?, ?, ?, 'quick_service', ?, 0, ?, 'online', 'paid', ?, NULL)`,
        invoiceNumber,
        customerLabel,
        d.student_phone.trim(),
        totalPaise,
        totalPaise,
        `Online Print Order ${orderNumber} | File: ${d.original_filename} | Ref: ${d.payment_ref.trim()}`
      );
      const saleId = saleInfo.lastInsertRowid;

      const printItemName = isBwDoubleSided
        ? `${printSvc.name} (${Math.ceil(d.page_count / 2)} sheets / ${d.page_count}p × ${d.copies}c, 2-sided)`
        : `${printSvc.name} (${d.page_count}p × ${d.copies}c, ${d.sides === 'double' ? '2-sided' : '1-sided'})`;
      await tx.run(
        `INSERT INTO sale_items (sale_id, item_type, product_id, service_id, item_name, quantity, unit_price_paise, cost_price_paise, discount_paise, total_paise)
         VALUES (?, 'service', NULL, ?, ?, ?, ?, 0, 0, ?)`,
        saleId,
        printSvc.id,
        printItemName,
        billableUnits,
        printUnitPrice,
        printSubtotal
      );

      await deductServiceMaterials(tx, printSvc.id, billableUnits, printItemName, invoiceNumber);

      if (bindingSvc && bindingSubtotal > 0) {
        await tx.run(
          `INSERT INTO sale_items (sale_id, item_type, product_id, service_id, item_name, quantity, unit_price_paise, cost_price_paise, discount_paise, total_paise)
           VALUES (?, 'service', NULL, ?, ?, ?, ?, 0, 0, ?)`,
          saleId,
          bindingSvc.id,
          bindingSvc.name,
          d.copies,
          bindingUnitPrice,
          bindingSubtotal
        );

        await deductServiceMaterials(tx, bindingSvc.id, d.copies, bindingSvc.name, invoiceNumber);
      }

      const orderInfo = await tx.run(
        `INSERT INTO print_orders (
          order_number, student_name, classroom, roll_number, student_phone,
          original_filename, stored_filename, mime_type, file_size_bytes,
          page_count, copies, print_service_id, print_service_name, print_unit_price_paise,
          sides, binding_service_id, binding_service_name, binding_price_paise,
          total_paise, payment_method, payment_status, payment_ref, order_status, notes, sale_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'online', 'paid', ?, 'queued', ?, ?)`,
        orderNumber,
        d.student_name.trim(),
        d.classroom.trim(),
        d.roll_number.trim(),
        d.student_phone.trim(),
        d.original_filename,
        safeStoredName,
        d.mime_type,
        d.file_size_bytes,
        d.page_count,
        d.copies,
        printSvc.id,
        printSvc.name,
        printUnitPrice,
        d.sides,
        bindingSvc ? bindingSvc.id : null,
        bindingSvc ? bindingSvc.name : '',
        bindingSubtotal,
        totalPaise,
        d.payment_ref.trim(),
        d.notes.trim(),
        saleId
      );

      const order = await tx.get('SELECT * FROM print_orders WHERE id = ?', orderInfo.lastInsertRowid);
      const sale = await tx.get('SELECT * FROM sales WHERE id = ?', saleId);
      return { order, sale };
    });

    return res.status(201).json(result);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
}));

// Public: track print order status by order_number
router.get('/public/print-orders/:orderNumber', wrap(async (req, res) => {
  const order = await db.get(
    `SELECT order_number, student_name, classroom, original_filename, page_count, copies,
           print_service_name, sides, binding_service_name, total_paise, payment_status,
           order_status, created_at, updated_at
     FROM print_orders
     WHERE order_number = ?`,
    req.params.orderNumber.trim()
  );

  if (!order) return res.status(404).json({ error: 'Order not found. Check your order number.' });
  return res.json({ order });
}));

// Staff: list all print orders with status counts
router.get('/print-orders', authenticate, wrap(async (req, res) => {
  const { status = '', search = '', limit = 100 } = req.query;
  const conditions = [];
  const params = [];

  if (status && status !== 'all') {
    conditions.push('po.order_status = ?');
    params.push(status);
  }
  if (search.trim()) {
    conditions.push('(po.order_number LIKE ? OR po.student_name LIKE ? OR po.classroom LIKE ? OR po.roll_number LIKE ? OR po.original_filename LIKE ?)');
    const q = `%${search.trim()}%`;
    params.push(q, q, q, q, q);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const orders = await db.all(
    `SELECT po.*, s.invoice_number
     FROM print_orders po
     LEFT JOIN sales s ON po.sale_id = s.id
     ${where}
     ORDER BY po.id DESC
     LIMIT ?`,
    ...params,
    Number(limit)
  );

  const countRows = await db.all('SELECT order_status, COUNT(*) AS cnt FROM print_orders GROUP BY order_status');
  const counts = { queued: 0, printing: 0, ready: 0, completed: 0, cancelled: 0, total: 0 };
  for (const r of countRows) {
    counts[r.order_status] = r.cnt;
    counts.total += r.cnt;
  }

  return res.json({ orders, counts });
}));

// Staff: update order status
router.patch('/print-orders/:id/status', authenticate, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const { order_status } = req.body || {};
  const valid = ['queued', 'printing', 'ready', 'completed', 'cancelled'];
  if (!valid.includes(order_status)) {
    return res.status(400).json({ error: 'Invalid order status' });
  }
  const existing = await db.get('SELECT * FROM print_orders WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'Print order not found' });

  await db.run("UPDATE print_orders SET order_status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?", order_status, id);
  const updated = await db.get(
    `SELECT po.*, s.invoice_number
     FROM print_orders po
     LEFT JOIN sales s ON po.sale_id = s.id
     WHERE po.id = ?`,
    id
  );
  return res.json({ order: updated });
}));

// Staff: view or download uploaded document for printing
router.get('/print-orders/:id/file', authenticate, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const order = await db.get('SELECT * FROM print_orders WHERE id = ?', id);
  if (!order) return res.status(404).json({ error: 'Print order not found' });

  const download = req.query.download === '1';
  const safeOrig = order.original_filename.replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', order.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${safeOrig}"`);

  if (order.stored_filename.startsWith('https://')) {
    const upstream = await fetch(order.stored_filename);
    if (!upstream.ok) return res.status(404).json({ error: 'Cloud document file not found' });
    const buf = Buffer.from(await upstream.arrayBuffer());
    return res.send(buf);
  }

  const filePath = path.join(uploadsDir, path.basename(order.stored_filename));
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Document file missing on disk' });
  }
  return res.sendFile(filePath);
}));

export default router;
