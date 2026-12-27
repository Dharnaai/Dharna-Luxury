const CORS_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: CORS_HEADERS });
}
function text(value) { return String(value ?? "").trim(); }
function money(value) { return Number.isSafeInteger(value) && value >= 0; }
function id() { return crypto.randomUUID(); }
function htmlEscape(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));
}
async function hmac(secret, value) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
async function makeSession(env) {
  const payload = btoa(JSON.stringify({ exp: Date.now() + 8 * 60 * 60 * 1000, nonce: id() }));
  return payload + "." + await hmac(env.SESSION_SECRET, payload);
}
async function validSession(request, env) {
  const raw = request.headers.get("Cookie") || "";
  const token = raw.split(";").map(x => x.trim()).find(x => x.startsWith("dl_admin="))?.slice(9);
  if (!token || !env.SESSION_SECRET) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const expected = await hmac(env.SESSION_SECRET, parts[0]);
  if (expected.length !== parts[1].length) return false;
  let diff = 0;
  for (let i=0;i<expected.length;i++) diff |= expected.charCodeAt(i) ^ parts[1].charCodeAt(i);
  if (diff) return false;
  try { return JSON.parse(atob(parts[0])).exp > Date.now(); } catch { return false; }
}
async function body(request) {
  try { return await request.json(); } catch { return null; }
}
async function setting(env, key) {
  const row = await env.DB.prepare("SELECT setting_value FROM store_settings WHERE setting_key=?").bind(key).first();
  return row?.setting_value || "";
}
const DELIVERY_RATES = {
  ikorodu: 350000,
  nearby_ikorodu: 400000,
  ajah_sangotedo: 500000,
  ikeja_maryland_gbagada: 550000,
  yaba_surulere_ojota: 600000,
  lekki1_ikoyi_vi: 700000,
  lekki2_epe: 850000,
  far_lagos: 900000,
  nearby_ogun: 650000,
  further_ogun: 800000
};
const EXPRESS_SURCHARGE_KOBO = 200000;
function deliveryFee(area, method) {
  if (!Object.prototype.hasOwnProperty.call(DELIVERY_RATES, area)) return null;
  return DELIVERY_RATES[area] + (method === "express" ? EXPRESS_SURCHARGE_KOBO : 0);
}

async function admin(request, env) {
  if (!(await validSession(request, env))) return json({ error: "Please sign in again." }, 401);
  return null;
}
async function getProducts(env, includeInactive = false) {
  const sql = `SELECT id,name,description,category,price_kobo,image_url,stock,active,options_json
    FROM products ${includeInactive ? "" : "WHERE active=1"} ORDER BY created_at DESC`;
  const { results } = await env.DB.prepare(sql).all();
  return results || [];
}
async function route(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  // Public product images are served from the private R2 bucket through this Worker.
  if (path.startsWith("/media/") && method === "GET") {
    if (!env.PRODUCT_IMAGES) return new Response("Image storage is not configured.", { status: 503 });
    const key = path.slice("/media/".length);
    if (!/^[a-f0-9-]+\.(?:jpg|png|webp|gif|avif)$/.test(key)) return new Response("Not found", { status: 404 });
    const object = await env.PRODUCT_IMAGES.get(key);
    if (!object) return new Response("Not found", { status: 404 });
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("etag", object.httpEtag);
    headers.set("cache-control", "public, max-age=31536000, immutable");
    headers.set("x-content-type-options", "nosniff");
    headers.set("content-disposition", "inline");
    return new Response(object.body, { headers });
  }

  if (path === "/api/health") return json({ ok: true, service: "DHARNA LUXURY" });

  if (path === "/api/products" && method === "GET") {
    return json({ products: await getProducts(env) });
  }

  if (path === "/api/settings/public" && method === "GET") {
    const keys = ["store_name","bank_name","account_name","account_number","delivery_standard_fee_kobo","delivery_express_fee_kobo","support_phone","support_email"];
    const out = {};
    for (const key of keys) out[key] = await setting(env, key);
    out.delivery_rates = DELIVERY_RATES;
    out.delivery_express_surcharge_kobo = EXPRESS_SURCHARGE_KOBO;
    return json(out);
  }

  if (path === "/api/orders" && method === "POST") {
    // Apply a per-IP limit to anonymous checkout attempts.
    if (env.ORDER_RATE_LIMITER) {
      const clientIp = request.headers.get("cf-connecting-ip");
      if (clientIp) {
        const { success } = await env.ORDER_RATE_LIMITER.limit({ key: clientIp });
        if (!success) return json({ error: "Too many order attempts. Please wait a minute and try again." }, 429);
      }
    }
    const data = await body(request);
    if (!data || !Array.isArray(data.items) || !data.items.length || data.items.length > 30)
      return json({ error: "Your cart is empty or invalid." }, 400);
    const customer = {
      name: text(data.customer?.name), email: text(data.customer?.email),
      phone: text(data.customer?.phone), address: text(data.customer?.address),
      city: text(data.customer?.city), delivery_area: text(data.customer?.delivery_area), delivery: text(data.delivery_method)
    };
    if (Object.values(customer).some(v => !v) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customer.email))
      return json({ error: "Please complete all customer and delivery details with a valid email." }, 400);
    if (!["standard","express"].includes(customer.delivery)) return json({ error: "Choose a delivery option." }, 400);
    const paymentMethod = text(data.payment_method || "bank_transfer");
    if (!["bank_transfer","pay_on_delivery"].includes(paymentMethod))
      return json({ error: "Choose a valid payment method." }, 400);
    const isLagos = /(?:^|[,\s])lagos(?:\s+state)?\s*$/i.test(customer.city);
    if (paymentMethod === "pay_on_delivery" && !isLagos)
      return json({ error: "Pay on Delivery is available only for deliveries within Lagos State. Please choose bank transfer." }, 400);

    let subtotal = 0, cleanItems = [];
    for (const item of data.items) {
      const productId = text(item.id), quantity = Number(item.quantity);
      if (!productId || !Number.isInteger(quantity) || quantity < 1 || quantity > 20)
        return json({ error: "One of the cart items is invalid." }, 400);
      const product = await env.DB.prepare("SELECT id,name,price_kobo,stock,options_json FROM products WHERE id=? AND active=1").bind(productId).first();
      if (!product || product.stock < quantity) return json({ error: "A product is unavailable or has insufficient stock. Please refresh your cart." }, 409);
      let optionConfig = { groups: [] };
      try { optionConfig = JSON.parse(product.options_json || '{"groups":[]}'); } catch {}
      const groups = Array.isArray(optionConfig.groups) ? optionConfig.groups : [];
      const selections = item.selections && typeof item.selections === "object" && !Array.isArray(item.selections) ? item.selections : {};
      for (const group of groups) {
        const selected = text(selections[group.name]);
        const choices = Array.isArray(group.choices) ? group.choices : [];
        if (group.required !== false && !selected)
          return json({ error: `Please choose ${group.name} for ${product.name}.` }, 400);
        if (selected && !choices.some(choice => choice.label === selected))
          return json({ error: `The selected ${group.name} for ${product.name} is not available. Please refresh and choose again.` }, 400);
      }
      const cleanSelections = {};
      for (const group of groups) if (selections[group.name]) cleanSelections[group.name] = text(selections[group.name]);
      subtotal += product.price_kobo * quantity;
      cleanItems.push({ ...product, quantity, selections: cleanSelections });
    }
    if (!Number.isSafeInteger(subtotal)) return json({ error: "Order total is invalid." }, 400);
    const fee = deliveryFee(customer.delivery_area, customer.delivery);
    if (fee === null) return json({ error: "Please select a delivery area so we can calculate the correct delivery fee." }, 400);
    const total = subtotal + fee;
    const orderId = "DL-" + crypto.randomUUID().slice(0,8).toUpperCase();

    try {
      // Add the payment-method column safely for stores whose database predates this feature.
      const orderColumns = await env.DB.prepare("PRAGMA table_info(orders)").all();
      if (!(orderColumns.results || []).some(column => column.name === "payment_method"))
        await env.DB.prepare("ALTER TABLE orders ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'bank_transfer'").run();

      // D1 batch runs these statements as one transaction. The trigger prevents
      // an order line from being inserted if stock is no longer sufficient.
      await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS prevent_order_item_oversell
        BEFORE INSERT ON order_items
        WHEN COALESCE((SELECT stock FROM products WHERE id=NEW.product_id), 0) < NEW.quantity
        BEGIN
          SELECT RAISE(ABORT, 'Insufficient stock');
        END;`).run();

      // Restore reserved stock exactly once when an order is cancelled.
      await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS restore_stock_on_order_cancel
        AFTER UPDATE OF order_status ON orders
        WHEN OLD.order_status <> 'cancelled' AND NEW.order_status = 'cancelled'
        BEGIN
          UPDATE products
          SET stock = stock + COALESCE((
            SELECT SUM(quantity) FROM order_items
            WHERE order_id = NEW.id AND product_id = products.id
          ), 0),
          updated_at = CURRENT_TIMESTAMP
          WHERE id IN (SELECT product_id FROM order_items WHERE order_id = NEW.id);
        END;`).run();

      const statements = [
        env.DB.prepare(`INSERT INTO orders
          (id,customer_name,email,phone,address,city,delivery_method,delivery_fee_kobo,subtotal_kobo,total_kobo,payment_method)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
          .bind(orderId,customer.name,customer.email,customer.phone,customer.address,`${customer.city} — ${customer.delivery_area}`,customer.delivery,fee,subtotal,total,paymentMethod)
      ];
      for (const item of cleanItems) {
        statements.push(
          env.DB.prepare("INSERT INTO order_items(order_id,product_id,product_name,quantity,unit_price_kobo,selected_options_json) VALUES(?,?,?,?,?,?)")
            .bind(orderId,item.id,item.name,item.quantity,item.price_kobo,JSON.stringify(item.selections || {})),
          env.DB.prepare("UPDATE products SET stock=stock-?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND stock>=?")
            .bind(item.quantity,item.id,item.quantity)
        );
      }
      await env.DB.batch(statements);
    } catch (e) {
      console.error("Order transaction failed:", e);
      return json({ error: "We couldn't save the order. Please refresh your cart and try again." }, 409);
    }
    const bank = {
      bank_name: await setting(env,"bank_name"),
      account_name: await setting(env,"account_name"),
      account_number: await setting(env,"account_number")
    };
    return json({ order_id: orderId, delivery_fee_kobo: fee, total_kobo: total, payment_status: "pending_payment", payment_method: paymentMethod, bank }, 201);
  }

  if (path === "/api/admin/login" && method === "POST") {
    const data = await body(request);
    if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return json({ error: "Admin secrets are not configured yet." }, 503);
    if (text(data?.password).length > 200 || text(data?.password) !== env.ADMIN_PASSWORD)
      return json({ error: "Incorrect password." }, 401);
    const token = await makeSession(env);
    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...CORS_HEADERS, "set-cookie": `dl_admin=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800` }
    });
  }
  if (path === "/api/admin/logout" && method === "POST") {
    return new Response(JSON.stringify({ ok:true }), { headers: { ...CORS_HEADERS, "set-cookie":"dl_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0" } });
  }

  if (path.startsWith("/api/admin/")) {
    const denied = await admin(request, env);
    if (denied) return denied;

    if (path === "/api/admin/upload-image" && method === "POST") {
      if (!env.PRODUCT_IMAGES) return json({ error: "Image storage is not connected yet. Please contact the store administrator." }, 503);
      let form;
      try { form = await request.formData(); } catch { return json({ error: "Choose an image file and try again." }, 400); }
      const file = form.get("image");
      if (!file || typeof file.stream !== "function" || !file.size) return json({ error: "Choose an image from your device." }, 400);
      if (file.size > 5 * 1024 * 1024) return json({ error: "Image is too large. Please choose an image under 5 MB." }, 413);
      const extensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };
      const extension = extensions[file.type];
      if (!extension) return json({ error: "Use a JPG, PNG, WebP, GIF or AVIF image." }, 415);
      const key = id() + "." + extension;
      await env.PRODUCT_IMAGES.put(key, file.stream(), { httpMetadata: { contentType: file.type, cacheControl: "public, max-age=31536000, immutable" } });
      return json({ ok: true, image_url: "/media/" + key }, 201);
    }

    if (path === "/api/admin/products" && method === "GET")
      return json({ products: await getProducts(env,true) });

    if (path === "/api/admin/products" && method === "POST") {
      const d = await body(request);
      if (!d || !text(d.name) || !money(Number(d.price_kobo)) || !Number.isInteger(Number(d.stock)) || Number(d.stock)<0)
        return json({ error:"Enter a product name, valid price in kobo and stock quantity." },400);
      const productId = id();
      await env.DB.prepare(`INSERT INTO products(id,name,description,category,price_kobo,image_url,stock,options_json)
        VALUES(?,?,?,?,?,?,?,?)`).bind(productId,text(d.name),text(d.description),text(d.category)||"General",
        Number(d.price_kobo),text(d.image_url),Number(d.stock),JSON.stringify(d.options && Array.isArray(d.options.groups) ? d.options : {groups:[]})).run();
      return json({ ok:true,id:productId },201);
    }

    const productMatch = path.match(/^\/api\/admin\/products\/([a-f0-9-]+)$/i);
    if (productMatch && method === "PUT") {
      const d = await body(request);
      if (!d || !text(d.name) || !money(Number(d.price_kobo)) || !Number.isInteger(Number(d.stock)) || Number(d.stock)<0)
        return json({ error:"Product details are invalid." },400);
      await env.DB.prepare(`UPDATE products SET name=?,description=?,category=?,price_kobo=?,image_url=?,stock=?,active=?,options_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
        .bind(text(d.name),text(d.description),text(d.category)||"General",Number(d.price_kobo),text(d.image_url),Number(d.stock),d.active===false?0:1,JSON.stringify(d.options && Array.isArray(d.options.groups) ? d.options : {groups:[]}),productMatch[1]).run();
      return json({ok:true});
    }

    if (path === "/api/admin/orders" && method === "GET") {
      const {results} = await env.DB.prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT 200").all();
      const orders = results || [];
      if (orders.length) {
        const ids = orders.map(order => order.id);
        const placeholders = ids.map(() => "?").join(",");
        const itemRows = await env.DB.prepare(`SELECT order_id,product_name,quantity,unit_price_kobo,selected_options_json FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id`).bind(...ids).all();
        const byOrder = new Map(orders.map(order => [order.id, []]));
        for (const item of itemRows.results || []) byOrder.get(item.order_id)?.push(item);
        for (const order of orders) order.items = byOrder.get(order.id) || [];
      }
      return json({orders});
    }
    const orderMatch = path.match(/^\/api\/admin\/orders\/([^/]+)$/);
    if (orderMatch && method === "PATCH") {
      const d = await body(request);
      const payment = ["pending_payment","paid","refunded"].includes(d?.payment_status) ? d.payment_status : null;
      const status = ["new","processing","shipped","delivered","cancelled"].includes(d?.order_status) ? d.order_status : null;
      if (!payment && !status) return json({error:"No valid order update supplied."},400);

      const current = await env.DB.prepare("SELECT payment_status,order_status FROM orders WHERE id=?").bind(orderMatch[1]).first();
      if (!current) return json({error:"Order not found."},404);

      const nextPayment = payment || current.payment_status;
      const nextStatus = status || current.order_status;
      if (current.order_status === "cancelled" && status && status !== "cancelled")
        return json({error:"A cancelled order cannot be reopened. Create a new order instead."},409);

      // Payment can only move from pending to paid, then from paid to refunded.
      // A refunded payment is final; a cancelled order must never be marked paid.
      if (current.payment_status === "refunded" && payment && payment !== "refunded")
        return json({error:"A refunded payment cannot be changed back."},409);
      if (payment === "refunded" && current.payment_status !== "paid")
        return json({error:"Only a previously paid order can be marked refunded."},409);
      if (nextStatus === "cancelled" && nextPayment === "paid")
        return json({error:"Refund the payment before cancelling this paid order."},409);
      if (payment === "paid" && current.order_status === "cancelled")
        return json({error:"A cancelled order cannot be marked paid."},409);
      if (["processing","shipped","delivered"].includes(nextStatus) && nextPayment !== "paid")
        return json({error:"Verify payment before processing or completing this order."},409);
      if (status === "cancelled" && ["shipped","delivered"].includes(current.order_status))
        return json({error:"Orders that have been shipped or delivered cannot be cancelled here."},409);

      try {
        const statements = [];
        if (payment) statements.push(env.DB.prepare("UPDATE orders SET payment_status=? WHERE id=?").bind(payment,orderMatch[1]));
        if (status) statements.push(env.DB.prepare("UPDATE orders SET order_status=? WHERE id=?").bind(status,orderMatch[1]));
        if (statements.length) await env.DB.batch(statements);
      } catch (e) {
        console.error("Order update failed:", e);
        return json({error:"This order update could not be completed."},409);
      }
      return json({ok:true});
    }

    if (path === "/api/admin/settings" && method === "GET") {
      const keys=["store_name","bank_name","account_name","account_number","delivery_standard_fee_kobo","delivery_express_fee_kobo","support_phone","support_email"];
      const out={}; for(const k of keys) out[k]=await setting(env,k); return json(out);
    }
    if (path === "/api/admin/settings" && method === "PUT") {
      const d=await body(request);
      const allowed=["store_name","bank_name","account_name","account_number","delivery_standard_fee_kobo","delivery_express_fee_kobo","support_phone","support_email"];
      for(const k of allowed) if(d && Object.prototype.hasOwnProperty.call(d,k))
        await env.DB.prepare("INSERT INTO store_settings(setting_key,setting_value) VALUES(?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value").bind(k,text(d[k])).run();
      return json({ok:true});
    }
  }

  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env, ctx) {
    try { return await route(request,env,ctx); }
    catch (error) {
      console.error("Request failed:",error);
      return json({error:"Something went wrong. Please try again."},500);
    }
  }
};
