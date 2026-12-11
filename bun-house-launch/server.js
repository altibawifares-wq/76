import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { fileTypeFromBuffer } from 'file-type';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const { Pool } = pg;
const isProduction = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3000);
const DATABASE_URL = process.env.DATABASE_URL;
const SESSION_SECRET = process.env.SESSION_SECRET;
const ADMIN_EMAIL = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const uploadDir = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, 'data', 'uploads'));

if (!DATABASE_URL) throw new Error('DATABASE_URL is required. Copy .env.example to .env and configure PostgreSQL.');
if (!SESSION_SECRET || SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters.');
if (!ADMIN_EMAIL || ADMIN_PASSWORD.length < 14) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 14 characters) before starting.');

const pool = new Pool({
  connectionString: DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  ssl: process.env.PGSSLMODE === 'require' ? { rejectUnauthorized: false } : undefined
});

const PgSession = connectPgSimple(session);
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://unpkg.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://unpkg.com', 'https://fonts.googleapis.com'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https://images.unsplash.com', 'https://*.tile.openstreetmap.org', 'https://unpkg.com'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"]
    }
  }
}));
app.use(express.json({ limit: '60kb' }));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(session({
  store: new PgSession({ pool, tableName: 'user_sessions', createTableIfMissing: true }),
  name: 'bunhouse.sid',
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, secure: isProduction, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 7 }
}));

const apiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 240, standardHeaders: 'draft-8', legacyHeaders: false });
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'محاولات كثيرة. حاول بعد قليل.' } });
const orderLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'تم تجاوز عدد الطلبات المسموح به مؤقتاً. حاول لاحقاً.' } });
app.use('/api', apiLimiter);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 8, fieldSize: 5 * 1024 },
  fileFilter: (_req, file, cb) => {
    const accepted = ['image/jpeg', 'image/png', 'image/webp'];
    if (accepted.includes(file.mimetype)) return cb(null, true);
    const err = new Error('الصور المقبولة JPG وPNG وWEBP فقط.');
    err.status = 400;
    cb(err);
  }
});

const statuses = new Set(['received', 'confirmed', 'preparing', 'on_the_way', 'delivered', 'cancelled']);
const statusLabels = {
  received: 'تم استلام الطلب', confirmed: 'تم تأكيد الطلب', preparing: 'جاري التحضير',
  on_the_way: 'الطلب في الطريق', delivered: 'تم التوصيل', cancelled: 'تم إلغاء الطلب'
};
const extraPrices = { cheese: 0.250, patty: 0.500, sauce: 0.150 };
const extraLabels = { cheese: 'جبنة إضافية', patty: 'قطعة لحم إضافية', sauce: 'صوص إضافي' };

const defaultProducts = [
  ['دبل سماش', 'برجر', 'قطعتان لحم سماش، شيدر ذايب، صوص البيت وخبز بريوش.', 2.750, '🍔', 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=85', true],
  ['كلاسيك هاوس', 'برجر', 'لحم مشوي، خس طازج، طماطم، مخلل وصوص كلاسيك.', 2.250, '🍔', 'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&w=900&q=85', false],
  ['BBQ هاوس', 'برجر', 'لحم مشوي، جبنة، بصل مكرمل وصوص باربكيو.', 2.950, '🍔', 'https://images.unsplash.com/photo-1550317138-10000687a72b?auto=format&fit=crop&w=900&q=85', true],
  ['كريسبي تشيكن', 'دجاج', 'دجاج مقرمش، خس، مخلل ومايونيز بالثوم.', 2.400, '🍗', 'https://images.unsplash.com/photo-1606755962773-d324e0a13086?auto=format&fit=crop&w=900&q=85', false],
  ['لودد فرايز', 'إضافات', 'بطاطا مقرمشة مع جبنة سايحة وصوص البيت.', 1.350, '🍟', 'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?auto=format&fit=crop&w=900&q=85', false],
  ['ميلك شيك شوكولاتة', 'مشروبات', 'ميلك شيك كريمي بنكهة الشوكولاتة.', 1.250, '🥤', 'https://images.unsplash.com/photo-1572490122747-3968b75cc699?auto=format&fit=crop&w=900&q=85', false]
];

async function initializeDatabase() {
  await fs.mkdir(uploadDir, { recursive: true });
  await pool.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name VARCHAR(80) NOT NULL,
      email VARCHAR(254) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role VARCHAR(12) NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS products (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name VARCHAR(100) NOT NULL,
      category VARCHAR(40) NOT NULL,
      description VARCHAR(500) NOT NULL DEFAULT '',
      price NUMERIC(8,3) NOT NULL CHECK (price >= 0),
      emoji VARCHAR(12) NOT NULL DEFAULT '🍔',
      image_url TEXT,
      featured BOOLEAN NOT NULL DEFAULT FALSE,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS orders (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tracking_token VARCHAR(80) UNIQUE NOT NULL,
      user_id UUID REFERENCES users(id) ON DELETE SET NULL,
      customer_name VARCHAR(100) NOT NULL,
      customer_phone VARCHAR(30) NOT NULL,
      delivery_address VARCHAR(500) NOT NULL,
      delivery_note VARCHAR(300) NOT NULL DEFAULT '',
      items JSONB NOT NULL,
      subtotal NUMERIC(9,3) NOT NULL,
      discount NUMERIC(9,3) NOT NULL DEFAULT 0,
      total NUMERIC(9,3) NOT NULL,
      coupon_code VARCHAR(30),
      status VARCHAR(24) NOT NULL DEFAULT 'received',
      location_lat DOUBLE PRECISION,
      location_lng DOUBLE PRECISION,
      courier_note VARCHAR(200),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS order_events (
      id BIGSERIAL PRIMARY KEY,
      order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      status VARCHAR(24) NOT NULL,
      message VARCHAR(200) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS orders_created_idx ON orders(created_at DESC);
    CREATE INDEX IF NOT EXISTS order_events_order_idx ON order_events(order_id, created_at);
  `);
  const count = await pool.query('SELECT COUNT(*)::int AS n FROM products');
  if (count.rows[0].n === 0) {
    for (const p of defaultProducts) {
      await pool.query('INSERT INTO products (name,category,description,price,emoji,image_url,featured) VALUES ($1,$2,$3,$4,$5,$6,$7)', p);
    }
  }
  const existing = await pool.query('SELECT id, role FROM users WHERE email=$1', [ADMIN_EMAIL]);
  if (existing.rowCount === 0) {
    const hash = await bcrypt.hash(ADMIN_PASSWORD, 12);
    await pool.query("INSERT INTO users (name,email,password_hash,role) VALUES ($1,$2,$3,'admin')", ['مدير BUN HOUSE', ADMIN_EMAIL, hash]);
    console.log('Initial administrator account created from environment variables.');
  } else if (existing.rows[0].role !== 'admin') {
    throw new Error('ADMIN_EMAIL is already registered as a customer. Set ADMIN_EMAIL to a different address.');
  }
}

function cleanText(value, max = 300) {
  return String(value ?? '').replace(/[<>\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function validEmail(value) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254; }
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const aa = Buffer.from(a), bb = Buffer.from(b);
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function csrf(req, res, next) {
  const given = req.get('x-csrf-token');
  if (!safeEqual(given, req.session.csrfToken)) return res.status(403).json({ error: 'انتهت صلاحية الجلسة. حدّث الصفحة وحاول مرة ثانية.' });
  next();
}
async function requireUser(req, res, next) {
  try {
    if (!req.session.userId) return res.status(401).json({ error: 'سجّل الدخول أولاً.' });
    const result = await pool.query('SELECT id,name,email,role FROM users WHERE id=$1', [req.session.userId]);
    if (!result.rowCount) return res.status(401).json({ error: 'الحساب غير موجود.' });
    req.user = result.rows[0];
    next();
  } catch (e) { next(e); }
}
function requireAdmin(req, res, next) {
  requireUser(req, res, err => {
    if (err) return next(err);
    if (!req.user || req.user.role !== 'admin') return res.status(403).json({ error: 'ليس لديك صلاحية الإدارة.' });
    next();
  });
}
function regenerateSession(req, user) {
  return new Promise((resolve, reject) => {
    req.session.regenerate(err => {
      if (err) return reject(err);
      req.session.userId = user.id;
      req.session.csrfToken = crypto.randomBytes(32).toString('hex');
      req.session.save(saveErr => saveErr ? reject(saveErr) : resolve());
    });
  });
}

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/csrf', (req, res) => {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  res.json({ token: req.session.csrfToken });
});
app.get('/api/me', async (req, res, next) => {
  try {
    if (!req.session.userId) return res.json({ user: null });
    const r = await pool.query('SELECT id,name,email,role FROM users WHERE id=$1', [req.session.userId]);
    res.json({ user: r.rows[0] || null });
  } catch (e) { next(e); }
});
app.post('/api/auth/register', authLimiter, csrf, async (req, res, next) => {
  try {
    const name = cleanText(req.body.name, 80);
    const email = cleanText(req.body.email, 254).toLowerCase();
    const password = String(req.body.password || '');
    if (name.length < 2 || !validEmail(email) || password.length < 10 || password.length > 100) return res.status(400).json({ error: 'تأكد من الاسم والبريد وكلمة المرور (10 أحرف على الأقل).' });
    const hash = await bcrypt.hash(password, 12);
    const result = await pool.query("INSERT INTO users (name,email,password_hash,role) VALUES ($1,$2,$3,'customer') RETURNING id,name,email,role", [name,email,hash]);
    await regenerateSession(req, result.rows[0]);
    res.status(201).json({ user: result.rows[0] });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'هذا البريد مسجل مسبقاً.' });
    next(e);
  }
});
app.post('/api/auth/login', authLimiter, csrf, async (req, res, next) => {
  try {
    const email = cleanText(req.body.email, 254).toLowerCase();
    const password = String(req.body.password || '');
    const result = await pool.query('SELECT id,name,email,password_hash,role FROM users WHERE email=$1', [email]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: 'البريد أو كلمة المرور غير صحيحة.' });
    await regenerateSession(req, user);
    res.json({ user: { id:user.id,name:user.name,email:user.email,role:user.role } });
  } catch (e) { next(e); }
});
app.post('/api/auth/logout', csrf, (req, res, next) => {
  req.session.destroy(err => {
    if (err) return next(err);
    res.clearCookie('bunhouse.sid', { httpOnly: true, secure: isProduction, sameSite: 'lax' });
    res.json({ ok: true });
  });
});

app.get('/api/products', async (_req, res, next) => {
  try { const r = await pool.query('SELECT id,name,category,description,price::float,emoji,image_url,featured FROM products WHERE active=TRUE ORDER BY featured DESC, created_at DESC'); res.json({ products:r.rows }); }
  catch (e) { next(e); }
});
app.post('/api/admin/products', csrf, requireAdmin, upload.single('image'), async (req, res, next) => {
  try {
    const name=cleanText(req.body.name,100), category=cleanText(req.body.category,40), description=cleanText(req.body.description,500);
    const price=Number(req.body.price); const emoji=cleanText(req.body.emoji || '🍔',12); const featured=req.body.featured==='true';
    if (!name || !category || !description || !Number.isFinite(price) || price < 0 || price > 10000) return res.status(400).json({error:'بيانات المنتج غير مكتملة أو السعر غير صحيح.'});
    const imageUrl=await saveUploadedImage(req.file);
    const r=await pool.query('INSERT INTO products (name,category,description,price,emoji,image_url,featured) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id,name,category,description,price::float,emoji,image_url,featured',[name,category,description,price,emoji,imageUrl,featured]);
    res.status(201).json({product:r.rows[0]});
  } catch(e) { next(e); }
});
app.put('/api/admin/products/:id', csrf, requireAdmin, upload.single('image'), async (req,res,next)=>{
  try {
    const name=cleanText(req.body.name,100), category=cleanText(req.body.category,40), description=cleanText(req.body.description,500), price=Number(req.body.price), emoji=cleanText(req.body.emoji||'🍔',12), featured=req.body.featured==='true';
    if(!name||!category||!description||!Number.isFinite(price)||price<0||price>10000) return res.status(400).json({error:'تحقق من بيانات المنتج.'});
    const imageUrl=req.file?await saveUploadedImage(req.file):undefined;
    const sql=imageUrl
      ? 'UPDATE products SET name=$1,category=$2,description=$3,price=$4,emoji=$5,featured=$6,image_url=$7 WHERE id=$8 AND active=TRUE RETURNING id,name,category,description,price::float,emoji,image_url,featured'
      : 'UPDATE products SET name=$1,category=$2,description=$3,price=$4,emoji=$5,featured=$6 WHERE id=$7 AND active=TRUE RETURNING id,name,category,description,price::float,emoji,image_url,featured';
    const vals=imageUrl?[name,category,description,price,emoji,featured,imageUrl,req.params.id]:[name,category,description,price,emoji,featured,req.params.id];
    const r=await pool.query(sql,vals); if(!r.rowCount) return res.status(404).json({error:'المنتج غير موجود.'}); res.json({product:r.rows[0]});
  } catch(e){next(e);}
});
app.delete('/api/admin/products/:id', csrf, requireAdmin, async(req,res,next)=>{
  try{const r=await pool.query('UPDATE products SET active=FALSE WHERE id=$1 AND active=TRUE RETURNING id',[req.params.id]);if(!r.rowCount)return res.status(404).json({error:'المنتج غير موجود.'});res.json({ok:true});}catch(e){next(e);}
});
async function saveUploadedImage(file) {
  if (!file) return null;
  const detected=await fileTypeFromBuffer(file.buffer);
  const extByMime={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
  if(!detected||!extByMime[detected.mime]) throw Object.assign(new Error('محتوى الصورة غير صالح.'),{status:400});
  const filename=`${crypto.randomUUID()}.${extByMime[detected.mime]}`;
  await fs.writeFile(path.join(uploadDir,filename),file.buffer,{flag:'wx',mode:0o640});
  return `/uploads/${filename}`;
}

app.post('/api/orders', orderLimiter, csrf, async(req,res,next)=>{
  try{
    const customerName=cleanText(req.body.customerName,100), phone=cleanText(req.body.phone,30), address=cleanText(req.body.address,500), note=cleanText(req.body.note,300);
    const items=Array.isArray(req.body.items)?req.body.items:[]; const coupon=cleanText(req.body.coupon,30).toUpperCase();
    if(customerName.length<2||phone.length<6||address.length<8||items.length<1||items.length>15) return res.status(400).json({error:'أكمل بيانات التوصيل وأضف منتجات للسلة.'});
    const normalized=items.map(i=>({id:String(i.id||''),qty:Number(i.qty),extras:Array.isArray(i.extras)?i.extras.filter(x=>Object.hasOwn(extraPrices,x)):[]}));
    if(normalized.some(i=>!i.id||!Number.isInteger(i.qty)||i.qty<1||i.qty>10)) return res.status(400).json({error:'تفاصيل المنتجات غير صالحة.'});
    const ids=[...new Set(normalized.map(i=>i.id))]; const productsResult=await pool.query('SELECT id,name,price::float,emoji FROM products WHERE id=ANY($1::uuid[]) AND active=TRUE',[ids]);
    const byId=new Map(productsResult.rows.map(p=>[p.id,p])); if(byId.size!==ids.length) return res.status(400).json({error:'أحد المنتجات لم يعد متاحاً.'});
    let subtotal=0; const orderItems=normalized.map(i=>{const p=byId.get(i.id);const extrasTotal=i.extras.reduce((a,x)=>a+extraPrices[x],0);const line=(Number(p.price)+extrasTotal)*i.qty;subtotal+=line;return {id:p.id,name:p.name,emoji:p.emoji,qty:i.qty,extras:i.extras.map(x=>({key:x,name:extraLabels[x],price:extraPrices[x]})),unitPrice:Number(p.price)+extrasTotal,lineTotal:line};});
    const discount=coupon==='FRIEND10'?Math.round(subtotal*0.1*1000)/1000:0; const total=Math.max(0,Math.round((subtotal-discount)*1000)/1000);
    const trackingToken=crypto.randomBytes(28).toString('base64url');
    const userId=req.session.userId||null;
    const created=await pool.query(`INSERT INTO orders (tracking_token,user_id,customer_name,customer_phone,delivery_address,delivery_note,items,subtotal,discount,total,coupon_code)
      VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11) RETURNING id,total::float,created_at`,[trackingToken,userId,customerName,phone,address,note,JSON.stringify(orderItems),subtotal,discount,total,discount?coupon:null]);
    await pool.query('INSERT INTO order_events (order_id,status,message) VALUES ($1,$2,$3)',[created.rows[0].id,'received',statusLabels.received]);
    res.status(201).json({orderId:created.rows[0].id,trackingToken,total:created.rows[0].total,createdAt:created.rows[0].created_at});
  }catch(e){next(e);}
});
app.get('/api/track/:token',async(req,res,next)=>{
  try{
    const token=String(req.params.token||''); if(token.length<30||token.length>80) return res.status(404).json({error:'رقم التتبع غير صحيح.'});
    const r=await pool.query('SELECT id,tracking_token,items,total::float,status,location_lat,location_lng,courier_note,created_at,updated_at FROM orders WHERE tracking_token=$1',[token]);
    if(!r.rowCount)return res.status(404).json({error:'لم نعثر على طلب بهذا الرقم.'});
    const o=r.rows[0],events=await pool.query('SELECT status,message,created_at FROM order_events WHERE order_id=$1 ORDER BY created_at ASC',[o.id]);
    res.json({order:{trackingToken:o.tracking_token,items:o.items,total:o.total,status:o.status,statusLabel:statusLabels[o.status]||o.status,location:o.location_lat!==null&&o.location_lng!==null?{lat:o.location_lat,lng:o.location_lng}:null,courierNote:o.courier_note,createdAt:o.created_at,updatedAt:o.updated_at,events:events.rows}});
  }catch(e){next(e);}
});
app.get('/api/orders/mine',requireUser,async(req,res,next)=>{
  try{const r=await pool.query('SELECT tracking_token,total::float,status,created_at FROM orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 30',[req.user.id]);res.json({orders:r.rows});}catch(e){next(e);}
});
app.get('/api/admin/orders',requireAdmin,async(_req,res,next)=>{
  try{const r=await pool.query('SELECT id,tracking_token,customer_name,customer_phone,delivery_address,delivery_note,items,total::float,status,location_lat,location_lng,courier_note,created_at FROM orders ORDER BY created_at DESC LIMIT 100');res.json({orders:r.rows});}catch(e){next(e);}
});
app.put('/api/admin/orders/:id/status',csrf,requireAdmin,async(req,res,next)=>{
  try{const status=String(req.body.status||'');if(!statuses.has(status))return res.status(400).json({error:'حالة الطلب غير معروفة.'});const r=await pool.query('UPDATE orders SET status=$1,updated_at=NOW() WHERE id=$2 RETURNING id',[status,req.params.id]);if(!r.rowCount)return res.status(404).json({error:'الطلب غير موجود.'});await pool.query('INSERT INTO order_events(order_id,status,message) VALUES($1,$2,$3)',[req.params.id,status,statusLabels[status]]);res.json({ok:true});}catch(e){next(e);}
});
app.put('/api/admin/orders/:id/location',csrf,requireAdmin,async(req,res,next)=>{
  try{
    const lat=Number(req.body.lat),lng=Number(req.body.lng),note=cleanText(req.body.note,200),live=req.body.live===true;
    if(!Number.isFinite(lat)||!Number.isFinite(lng)||lat < -90||lat>90||lng < -180||lng>180)return res.status(400).json({error:'إحداثيات الموقع غير صحيحة.'});
    const r=await pool.query('UPDATE orders SET location_lat=$1,location_lng=$2,courier_note=CASE WHEN $3 THEN courier_note ELSE $4 END,updated_at=NOW() WHERE id=$5 RETURNING id,status',[lat,lng,live,note||null,req.params.id]);
    if(!r.rowCount)return res.status(404).json({error:'الطلب غير موجود.'});
    if(!live) await pool.query('INSERT INTO order_events(order_id,status,message) VALUES($1,$2,$3)',[req.params.id,r.rows[0].status,note||'تم تحديث موقع التوصيل']);
    res.json({ok:true});
  }catch(e){next(e);}
});

app.use('/uploads',express.static(uploadDir,{dotfiles:'deny',index:false,maxAge:'7d',immutable:true}));
app.use(express.static(path.join(__dirname,'public'),{extensions:['html'],index:'index.html'}));
app.use((err,_req,res,_next)=>{
  if(err instanceof multer.MulterError) return res.status(400).json({error:err.code==='LIMIT_FILE_SIZE'?'حجم الصورة أكبر من 5 ميغابايت.':'تعذر رفع الصورة.'});
  const status=Number(err.status)||500;
  if(status>=500) console.error(err);
  res.status(status).json({error:status===500?'حدث خطأ في الخادم. حاول مرة ثانية.':cleanText(err.message,200)});
});

await initializeDatabase();
app.listen(PORT,'0.0.0.0',()=>console.log(`BUN HOUSE is running on port ${PORT}`));
