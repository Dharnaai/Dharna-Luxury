# DHARNA LUXURY — Cloudflare Workers project

This is a separate project from DHARNA AI. It uses Cloudflare Workers + Static Assets and D1 for products, orders, and store settings.

## Included
- Mobile-first storefront with product catalogue, category filters, search, and cart
- Checkout with customer and delivery details
- Bank-transfer instructions at checkout
- Orders remain pending until an admin verifies the funds in the bank account
- Admin product management, stock, order status, payment status, and store settings
- Product images can be selected directly from a phone or computer and stored in a private Cloudflare R2 bucket
- Branded page metadata and social preview artwork
- Password-based admin session using an HttpOnly, Secure, SameSite=Strict cookie

## Current Cloudflare configuration
- Worker name: `dharna-luxury`
- D1 database: `dharna-luxury-db`
- D1 binding: `DB`
- Static assets directory: `./public`
- Static assets binding: `ASSETS`

The D1 database ID is configured in `wrangler.jsonc`. Product images use an R2 bucket named `dharna-luxury-images`, bound to the Worker as `PRODUCT_IMAGES`.

## Required setup before the store can operate
1. Confirm the GitHub repository `Dharnaai/Dharna-Luxury` is connected to Cloudflare Workers Builds.
2. Confirm the Worker deploy command is `npx wrangler deploy` and the root directory is `/`.
3. Apply `schema.sql` to the remote D1 database.
4. Set Worker secrets `ADMIN_PASSWORD` and `SESSION_SECRET` in Cloudflare. Use a unique strong admin password and a long random session secret. Never commit either value to GitHub.
5. Deploy and verify the public Worker URL, storefront, admin login, product creation, and checkout.

## D1 initialization
From a terminal with Wrangler authenticated:
```bash
npx wrangler d1 execute dharna-luxury-db --remote --file=./schema.sql
```

## Secrets
From a terminal with Wrangler authenticated:
```bash
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
```
Alternatively, add these as encrypted Worker secrets in the Cloudflare dashboard. Never paste secret values into chat or commit them to GitHub.

## Admin setup
After deployment, open `/admin.html`, sign in, and configure the receiving bank name, account name, account number, delivery charges, and support contact details. Add products by selecting an image file directly from your phone or computer (JPG, PNG, WebP, GIF or AVIF; maximum 5 MB).

Direct image uploads require the `dharna-luxury-images` R2 bucket and the `PRODUCT_IMAGES` binding in `wrangler.jsonc`. R2 Standard includes a monthly free tier; usage above the included allowance is billed. See Cloudflare's R2 pricing page before increasing usage.

## Money and fulfilment
Prices are stored in kobo. Admin price and delivery-fee inputs are entered in naira. Checkout calculates totals on the server using database prices rather than trusting browser-supplied prices. Customer transfer receipts are not proof of payment. Mark an order paid only after confirming the funds arrived in the bank account.

## Before a public launch
- Add Cloudflare Turnstile or equivalent bot protection and rate limiting to login and order creation.
- Add transactional stock reservation/rollback for failed order creation and cancellation.
- Add order confirmation email/SMS if required.
- Review applicable consumer, privacy, tax, and delivery obligations.
- Configure D1 backups and an order reconciliation routine.
- Test all storefront and admin flows on real Android devices.
- Connect a custom domain when ready.

Payment gateway integration (such as Paystack) can be added later. This version intentionally starts with manual bank transfer.

Cloudflare build note: deploy from the latest `main` branch revision so the tracked Worker entry point is `src/index.js` (without a trailing dot).
