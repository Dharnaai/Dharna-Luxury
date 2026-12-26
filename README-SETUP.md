# DHARNA LUXURY — Cloudflare Workers project

This is a separate project from DHARNA AI. It uses Cloudflare Workers + Static Assets, D1 for products/orders/settings, and R2 for product images.

## Included
- Mobile-first storefront with product catalogue, category filters, search and cart
- Checkout with customer/delivery details and bank-transfer instructions
- Orders stay `pending_payment` until an admin confirms funds in the bank account
- Admin product management, image upload, stock, order status and store/bank settings
- Branded metadata and social preview artwork
- Password-based admin session using HttpOnly, Secure, SameSite=Strict cookie

## Important: not launch-ready until Cloudflare resources and secrets are configured
No account credentials or bank details are included in this project. Do not put secrets in GitHub.

## Cloudflare resources to create
1. A D1 database named `dharna-luxury-db`.
2. An R2 bucket named `dharna-luxury-images`.
3. Set Worker secrets `ADMIN_PASSWORD` and `SESSION_SECRET` (use a long random secret for the latter).
4. Replace `REPLACE_WITH_D1_DATABASE_ID` in `wrangler.jsonc` with the D1 database ID.
5. Apply `schema.sql` to the D1 database.
6. Connect the repository to Cloudflare Workers Builds and deploy the Worker.

The D1 binding name must be `DB`; the R2 binding name must be `PRODUCT_IMAGES`; the static assets binding must be `ASSETS`.

## D1 initialization
From a terminal with Wrangler authenticated:
```bash
npx wrangler d1 execute dharna-luxury-db --remote --file=./schema.sql
```

## Secrets
```bash
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
```
Never commit secret values. `SESSION_SECRET` should be a long random string.

## Configure the Worker
The project uses `wrangler.jsonc`. Keep `compatibility_date` current when maintaining the project. Use the Cloudflare dashboard or Wrangler to set the bindings and secrets. Do not deploy publicly until database initialization and secrets are complete.

## Admin
After deployment, visit `/admin.html`. Set bank details and delivery charges in Store settings. Add products. Uploaded images are stored in R2.

## Money and fulfilment
All prices are stored in kobo. Admin price inputs and delivery fees are entered in naira. The checkout calculates totals on the server from database prices; it does not trust browser-supplied prices. Customer transfer receipts are not proof of payment. Mark an order paid only after verifying the funds arrived.

## Limitations / next hardening before a public launch
- Add Cloudflare Turnstile or equivalent bot protection and rate limiting to login and order creation.
- Add order confirmation email/SMS integration.
- Add explicit transactional stock reservation/rollback for failed order creation and cancellation.
- Review local consumer, privacy, tax and delivery obligations.
- Set a custom domain and test on real Android devices.
- Configure D1 backups and an operational order reconciliation routine.
- Payment gateway integration (e.g. Paystack) can be added later; this version intentionally starts with manual bank transfer.
