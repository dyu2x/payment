import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import bcrypt from 'bcryptjs';
import helmet from 'helmet';
import crypto from 'node:crypto';
import pg from 'pg';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;
const app = express();
const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(here, '..', 'public');
const pool = new Pool({host:process.env.PGHOST||'db',port:Number(process.env.PGPORT||5432),database:process.env.PGDATABASE,user:process.env.PGUSER,password:process.env.PGPASSWORD||process.env.POSTGRES_PASSWORD,options:'-c timezone=Asia/Manila'});
const required = ['ADMIN_EMAIL','ADMIN_INITIAL_PASSWORD','SESSION_SECRET','JWT_SECRET','DEVICE_SHARED_SECRET','POSTGRES_PASSWORD'];
for (const key of required) if (!process.env[key] || process.env[key].startsWith('CHANGE_ME')) throw new Error(`Set a strong value for ${key} in .env`);
if (process.env.SESSION_SECRET.length < 48 || process.env.JWT_SECRET.length < 48) throw new Error('SESSION_SECRET and JWT_SECRET must each be at least 48 characters.');
if (process.env.POSTGRES_PASSWORD.length < 32) throw new Error('POSTGRES_PASSWORD must be at least 32 characters.');
if (process.env.DEVICE_SHARED_SECRET.length < 48) throw new Error('DEVICE_SHARED_SECRET must be at least 48 characters.');
process.env.TZ = 'Asia/Manila';
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);
app.use(helmet({contentSecurityPolicy:{directives:{defaultSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'"],scriptSrc:["'self'"],imgSrc:["'self'","data:","blob:"],connectSrc:["'self'"],objectSrc:["'none'"],frameAncestors:["'none'"]}}}));
app.use(express.json({limit:'1mb'}));
// Serve the UI bundle before API routes. Explicit absolute path avoids working-directory
// ambiguity in Docker; no-store prevents browsers/proxies retaining stale unstyled HTML.
app.use(express.static(publicDir,{etag:false,lastModified:false,setHeaders(res){res.setHeader('Cache-Control','no-store, max-age=0, must-revalidate');}}));
// Browser-origin guard for state-changing requests. VPN access is an additional
// network boundary, not a replacement for application authentication.
const expectedOrigin = process.env.PUBLIC_URL ? new URL(process.env.PUBLIC_URL).origin : null;
app.use((req,res,next)=>{
  if (!['POST','PUT','PATCH','DELETE'].includes(req.method)) return next();
  const origin = req.get('origin');
  const fetchSite = req.get('sec-fetch-site');
  if (fetchSite === 'cross-site' || (origin && expectedOrigin && origin !== expectedOrigin)) {
    return res.status(403).json({error:'Cross-origin request rejected'});
  }
  next();
});
const loginAttempts = new Map();
app.use('/api/auth/login',(req,res,next)=>{
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const item = loginAttempts.get(key) || {count:0, resetAt:now+15*60*1000};
  if (now > item.resetAt) { item.count=0; item.resetAt=now+15*60*1000; }
  if (item.count >= 10) return res.status(429).json({error:'Too many login attempts. Try again in 15 minutes.'});
  loginAttempts.set(key,item);
  next();
});
const PgSession = connectPgSimple(session);
app.use(session({store:new PgSession({pool,tableName:'gateway_sessions',createTableIfMissing:true}),secret:process.env.SESSION_SECRET,resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production' && process.env.PUBLIC_URL?.startsWith('https://'),maxAge:8*60*60*1000}}));

async function bootstrap() {
  const email = process.env.ADMIN_EMAIL.trim().toLowerCase();
  const hash = await bcrypt.hash(process.env.ADMIN_INITIAL_PASSWORD, 12);
  const superRole = await pool.query("SELECT id FROM roles WHERE name='Super Admin'");
  await pool.query(`INSERT INTO users(email,display_name,password_hash,role_id,is_active,is_super_admin)
    VALUES($1,'Super Admin',$2,$3,true,true)
    ON CONFLICT(email) DO UPDATE SET is_super_admin=true,role_id=EXCLUDED.role_id,is_active=true`,
    [email,hash,superRole.rows[0].id]);
}
const asyncRoute = fn => (req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
async function actor(req) {
  if (!req.session.userId) return null;
  const q=await pool.query(`SELECT u.id,u.email,u.display_name,u.is_active,u.is_super_admin,r.name role_name
    FROM users u LEFT JOIN roles r ON r.id=u.role_id WHERE u.id=$1`,[req.session.userId]);
  return q.rows[0]||null;
}
const auth = asyncRoute(async(req,res,next)=>{const u=await actor(req);if(!u||!u.is_active){req.session.destroy(()=>{});return res.status(401).json({error:'Authentication required'});}req.user=u;next();});
const requirePermission = key => asyncRoute(async(req,res,next)=>{
  if(req.user.is_super_admin){return next();}
  const q=await pool.query(`SELECT 1 FROM role_permissions rp JOIN users u ON u.role_id=rp.role_id WHERE u.id=$1 AND rp.permission_key=$2`,[req.user.id,key]);
  if(!q.rowCount)return res.status(403).json({error:'Permission denied',permission:key});next();
});
async function audit(userId,action,type,id,details={}) {
  await pool.query('INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5)',[userId,action,type,String(id??''),details]);
}
app.get('/api/health',asyncRoute(async(req,res)=>{await pool.query('SELECT 1');res.json({status:'ok',application:'Payment Notification Gateway',version:'0.3.0',timezone:'Asia/Manila'});}));
app.get('/api/public-config',asyncRoute(async(req,res)=>{const q=await pool.query("SELECT value FROM app_settings WHERE key='branding'");res.json(q.rows[0]?.value||{});}));
app.post('/api/auth/login',asyncRoute(async(req,res)=>{
  const email=String(req.body.email||'').trim().toLowerCase(), password=String(req.body.password||'');
  const q=await pool.query('SELECT id,email,password_hash,is_active FROM users WHERE email=$1',[email]);const u=q.rows[0];
  if(!u||!u.is_active||!u.password_hash||!await bcrypt.compare(password,u.password_hash))return res.status(401).json({error:'Invalid email or password'});
  loginAttempts.delete(req.ip || req.socket.remoteAddress || 'unknown');
  req.session.regenerate(err=>{if(err)return res.status(500).json({error:'Unable to create session'});req.session.userId=u.id;req.session.save(e=>{if(e)return res.status(500).json({error:'Unable to save session'});res.json({ok:true});});});
}));
app.post('/api/auth/logout',(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get('/api/auth/me',auth,asyncRoute(async(req,res)=>{
  const p=await pool.query(`SELECT p.permission_key AS key FROM role_permissions p JOIN users u ON u.role_id=p.role_id WHERE u.id=$1`,[req.user.id]);
  res.json({user:req.user,permissions:req.user.is_super_admin?['*']:p.rows.map(x=>x.key)});
}));
app.get('/api/dashboard',auth,requirePermission('dashboard.view'),asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT count(*)::int total,count(*) FILTER(WHERE verification_status='Verified')::int verified,
 count(*) FILTER(WHERE verification_status='Pending Verification')::int pending,
 count(*) FILTER(WHERE verification_status='Requires Review')::int review FROM payment_transactions`);
 res.json({stats:q.rows[0],timezone:'Asia/Manila',now:new Date().toISOString()});
}));
app.get('/api/transactions',auth,requirePermission('transactions.view'),asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT mesina_reference,provider,provider_reference,amount,currency,sender_name,sender_phone,payment_message,
 transaction_at,first_observed_at,verified_at,verification_status FROM payment_transactions ORDER BY first_observed_at DESC LIMIT 500`);
 res.json(q.rows);
}));
app.get('/api/admin/roles',auth,requirePermission('roles.manage'),asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT r.id,r.name,r.description,COALESCE(json_agg(rp.permission_key) FILTER(WHERE rp.permission_key IS NOT NULL),'[]') permissions
 FROM roles r LEFT JOIN role_permissions rp ON rp.role_id=r.id GROUP BY r.id ORDER BY r.id`);
 const p=await pool.query('SELECT key,description FROM permissions ORDER BY key');res.json({roles:q.rows,permissions:p.rows});
}));
app.put('/api/admin/roles/:id/permissions',auth,requirePermission('roles.manage'),asyncRoute(async(req,res)=>{
 const id=Number(req.params.id), keys=Array.isArray(req.body.permissions)?req.body.permissions:[];
 const role=await pool.query('SELECT name,is_system FROM roles WHERE id=$1',[id]);if(!role.rowCount)return res.status(404).json({error:'Role not found'});
 if(role.rows[0].name==='Super Admin')return res.status(400).json({error:'Super Admin permissions are immutable and unrestricted'});
 const allowed=await pool.query('SELECT key FROM permissions WHERE key=ANY($1::text[])',[keys]);
 if(allowed.rowCount!==new Set(keys).size)return res.status(400).json({error:'Unknown permission key'});
 const c=await pool.connect();try{await c.query('BEGIN');await c.query('DELETE FROM role_permissions WHERE role_id=$1',[id]);for(const k of keys)await c.query('INSERT INTO role_permissions(role_id,permission_key) VALUES($1,$2)',[id,k]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 await audit(req.user.id,'role.permissions.updated','role',id,{permissions:keys});res.json({ok:true});
}));
app.get('/api/admin/branding',auth,requirePermission('branding.manage'),asyncRoute(async(req,res)=>{const q=await pool.query("SELECT value FROM app_settings WHERE key='branding'");res.json(q.rows[0].value);}));
app.put('/api/admin/branding',auth,requirePermission('branding.manage'),asyncRoute(async(req,res)=>{
 const allowed=['appName','subtitle','companyName','logoDataUrl','faviconDataUrl','loginBackgroundDataUrl','primaryColor','secondaryColor','accentColor','theme','footerText'];
 const value={};for(const k of allowed)if(req.body[k]!==undefined)value[k]=req.body[k];
 if(Object.values(value).some(v=>typeof v==='string'&&v.length>1500000))return res.status(413).json({error:'Branding asset too large (1.5 MB limit)'});
 await pool.query("UPDATE app_settings SET value=value || $1::jsonb,updated_by=$2,updated_at=now() WHERE key='branding'",[JSON.stringify(value),req.user.id]);
 await audit(req.user.id,'branding.updated','settings','branding',Object.keys(value));res.json({ok:true});
}));
// Payment account directory: stores non-secret personal account metadata only.
app.get('/api/admin/payment-accounts',auth,requirePermission('accounts.manage'),asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT id,provider,institution_name,account_label,account_holder,account_identifier,account_type,notes,is_active,integration_status,created_at,updated_at FROM payment_accounts ORDER BY provider,account_label`);
 res.json(q.rows);
}));
app.post('/api/admin/payment-accounts',auth,requirePermission('accounts.manage'),asyncRoute(async(req,res)=>{
 const provider=String(req.body.provider||''), label=String(req.body.account_label||'').trim(), identifier=String(req.body.account_identifier||'').trim();
 if(!['GCash','Maya','Bank'].includes(provider)||!label||!identifier) return res.status(400).json({error:'Provider, account label and account identifier are required.'});
 const institution=String(req.body.institution_name||'').trim(), holder=String(req.body.account_holder||'').trim(), type=String(req.body.account_type||'').trim(), notes=String(req.body.notes||'').trim();
 if([label,identifier,institution,holder,type,notes].some(x=>x.length>160)||notes.length>1000) return res.status(400).json({error:'Account fields exceed the allowed length.'});
 const q=await pool.query(`INSERT INTO payment_accounts(provider,institution_name,account_label,account_holder,account_identifier,account_type,notes,created_by,updated_by)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING id`,[provider,institution,label,holder,identifier,type,notes,req.user.id]);
 await audit(req.user.id,'payment_account.created','payment_account',q.rows[0].id,{provider,account_label:label});res.status(201).json({ok:true,id:q.rows[0].id});
}));
app.put('/api/admin/payment-accounts/:id',auth,requirePermission('accounts.manage'),asyncRoute(async(req,res)=>{
 const id=Number(req.params.id), provider=String(req.body.provider||''), label=String(req.body.account_label||'').trim(), identifier=String(req.body.account_identifier||'').trim();
 if(!Number.isSafeInteger(id)||id<1||!['GCash','Maya','Bank'].includes(provider)||!label||!identifier)return res.status(400).json({error:'Invalid account details.'});
 const status=String(req.body.integration_status||'Not connected');
 if(!['Not connected','Configured only','Connected - unverified','Verified integration'].includes(status))return res.status(400).json({error:'Invalid integration status.'});
 const vals=[String(req.body.institution_name||'').trim(),label,String(req.body.account_holder||'').trim(),identifier,String(req.body.account_type||'').trim(),String(req.body.notes||'').trim()];
 if(vals.some(x=>x.length>160)||vals[5].length>1000)return res.status(400).json({error:'Account fields exceed the allowed length.'});
 const q=await pool.query(`UPDATE payment_accounts SET provider=$1,institution_name=$2,account_label=$3,account_holder=$4,account_identifier=$5,account_type=$6,notes=$7,is_active=$8,integration_status=$9,updated_by=$10,updated_at=now() WHERE id=$11 RETURNING id`,[provider,...vals,req.body.is_active!==false,status,req.user.id,id]);
 if(!q.rowCount)return res.status(404).json({error:'Payment account not found.'});
 await audit(req.user.id,'payment_account.updated','payment_account',id,{provider,account_label:label,is_active:req.body.is_active!==false,integration_status:status});res.json({ok:true});
}));
app.delete('/api/admin/payment-accounts/:id',auth,requirePermission('accounts.manage'),asyncRoute(async(req,res)=>{
 const id=Number(req.params.id);const q=await pool.query('UPDATE payment_accounts SET is_active=false,updated_by=$1,updated_at=now() WHERE id=$2 RETURNING id',[req.user.id,id]);
 if(!q.rowCount)return res.status(404).json({error:'Payment account not found.'});await audit(req.user.id,'payment_account.deactivated','payment_account',id,{});res.json({ok:true});
}));

app.post('/api/payment-bridge/notifications',asyncRoute(async(req,res)=>{
 const deviceId=String(req.get('X-Mesina-Device-Id')||''), password=String(req.get('X-Mesina-Device-Password')||'');
 const q=await pool.query('SELECT * FROM payment_devices WHERE device_id=$1 AND is_active=true',[deviceId]);
 if(!q.rowCount||!await bcrypt.compare(password,q.rows[0].password_hash))return res.status(401).json({error:'Invalid device credentials'});
 const d=q.rows[0], provider=String(req.body.provider||''), amount=Number(req.body.amount);
 if(!d.provider_allowlist.includes(provider)||!Number.isFinite(amount)||amount<=0)return res.status(400).json({error:'Invalid provider or amount'});
 const message=String(req.body.payment_message||'');if(!/^mfp/i.test(message.trim()))return res.status(422).json({error:'Payment message does not match configured MFP prefix'});
 const ref=String(req.body.provider_transaction_id||'').trim()||null;
 if(!ref)return res.status(422).json({error:'Provider transaction reference is required for safe duplicate detection'});
 const fingerprint=crypto.createHash('sha256').update(JSON.stringify({provider,ref,amount,message,at:req.body.transaction_at||''})).digest('hex');
 const c=await pool.connect();try{
  await c.query('BEGIN');
  await c.query('UPDATE payment_devices SET last_seen_at=now() WHERE id=$1',[d.id]);
  let tx;
  if(ref){const old=await c.query('SELECT * FROM payment_transactions WHERE provider=$1 AND provider_reference=$2 FOR UPDATE',[provider,ref]);if(old.rowCount)tx=old.rows[0];}
  if(!tx){const ins=await c.query(`INSERT INTO payment_transactions(provider,provider_reference,amount,payment_message,transaction_at,raw_first_notification)
    VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[provider,ref,amount,message,req.body.transaction_at||null,req.body]);tx=ins.rows[0];
   await c.query("INSERT INTO notifications(title,body,category,transaction_id) VALUES($1,$2,'payment.pending',$3)",['Payment detected',`${provider} payment ₱${amount.toFixed(2)} received for review.`,tx.id]);
  } else {
   const matches=Number(tx.amount)===amount&&tx.payment_message===message;
   if(!matches){await c.query("UPDATE payment_transactions SET verification_status='Requires Review',verification_note='Second observation conflicts with first observation' WHERE id=$1",[tx.id]);}
  }
  const obs=await c.query(`INSERT INTO payment_observations(transaction_id,device_id,observation_fingerprint,raw_notification)
    VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`,[tx.id,d.id,fingerprint,req.body]);
  const count=await c.query('SELECT count(*)::int n FROM payment_observations WHERE transaction_id=$1',[tx.id]);
  const n=count.rows[0].n;
  // A repeated Android notification is not independent proof of settlement.
  // This release deliberately never auto-promotes a transaction to Verified.
  await c.query('COMMIT');res.status(202).json({ok:true,mesina_reference:tx.mesina_reference,observations:n,verification_status:tx.verification_status,verification_note:'Pending authoritative provider/account reconciliation'});
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}));
app.get('/api/notifications',auth,asyncRoute(async(req,res)=>{const q=await pool.query('SELECT id,title,body,category,transaction_id,created_at,read_at FROM notifications ORDER BY created_at DESC LIMIT 100');res.json(q.rows);}));
app.get('*',(req,res)=>{res.setHeader('Cache-Control','no-store, max-age=0, must-revalidate');res.sendFile(path.join(publicDir,'index.html'));});
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:'Internal server error'});});
const port=Number(process.env.PORT||3000);
await bootstrap();
app.listen(port,'0.0.0.0',()=>console.log(`Payment Notification Gateway listening on ${port} (${process.env.APP_TIMEZONE||'Asia/Manila'})`));
