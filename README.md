# FreshPoint — Your Everyday Fresh Market

An installable PWA and marketing site for **OrganicPoint / FreshPoint**, an agricultural marketplace operating under OnePlan Enterprise. FreshPoint sells fresh produce directly to customers, with reliable sourcing and doorstep delivery across South Sudan.

The app includes:

- A full landing page: hero, product categories, fresh picks, why FreshPoint, how it works, service area and contact details.
- Password login with **phone**, **email** or **username**, and signup that sets the password. The phone country selector defaults to **South Sudan (+211)**.
- SMS one-time-code verification powered by Supabase Auth.
- A mobile-first customer app after login: dashboard, shop, basket/checkout, order history and profile.
- A separate admin console at `/admin`: overview, order management, products, customers and website editing.
- A manager workspace at `/manager`: incoming orders, fulfillment and read-only customer context.
- Installable PWA support with an offline-capable service worker, web manifest and app icons, including same-origin push notifications that work while the app is closed.
- Self-service profile photos stored in Cloudflare R2, with the object key kept in server-managed account metadata.
- Account-specific in-app notifications for order creation and every status change, plus new-order alerts for staff.
- Real business analytics on the admin overview: sessions, catalogue intent, checkout funnel, order views, notification interactions and profile/support actions.
- Rate-limited sign-in and one-time-code verification, with server-only push subscriptions and hardened profile updates.

## Quick start

Use Node 22 or newer (the test script uses Node's built-in TypeScript stripping).

```bash
npm install
cp .env.example .env
# Add your Supabase URL and anon key to .env
# Put secret keys in the gitignored .env.local instead
npm run dev
```

Open http://localhost:5173.

Without Supabase credentials the site still loads, but sending/verifying a code will show a generic error to the user. Auth errors are never surfaced verbatim to customers.

## Supabase setup

1. Create a project at [supabase.com](https://supabase.com) and copy its URL and anon key into `.env`.
2. Keep **Authentication → Providers → Email** enabled. Signup confirmation codes are delivered by Resend, so no SMS provider is needed. Phone sign-in can be added later if you enable a phone provider.
3. In **Authentication → URL Configuration**, add your site URL (e.g. `http://localhost:5173` locally, your deployed domain in production), and add `http://localhost:5173/**` / `https://your-domain/**` to the redirect allow list.
4. Run these SQL files in the Supabase SQL editor, in order:

   | File | Purpose |
   | --- | --- |
   | [`schema.sql`](supabase/schema.sql) | `profiles`, `products`, `orders`, `order_items`, RLS policies, triggers, OTP tables and login lookup functions |
   | [`audit-logging.sql`](supabase/audit-logging.sql) | `audit_logs`, the shared source for notifications and behaviour analytics |
   | [`login-rate-limit.sql`](supabase/login-rate-limit.sql) | Atomic `consume_login_attempt` RPC for login throttling |
   | [`security-hardening.sql`](supabase/security-hardening.sql) | Revokes public identity lookups, guards profile roles, adds atomic `consume_otp_attempt` |
   | [`push-subscriptions.sql`](supabase/push-subscriptions.sql) | Server-only Web Push subscriptions |
   | [`manager-roles.sql`](supabase/manager-roles.sql) | Aligns the role constraint and RLS for managers (existing databases) |

   Every migration is idempotent, so re-running it is safe. Without `login-rate-limit.sql` the API falls back to an atomic compare-and-swap row in `email_confirmations`; without `security-hardening.sql` OTP consumption uses the same CAS fallback. Both work, but the RPCs are preferable under heavy concurrency.
5. Optionally run [`supabase/seed.sql`](supabase/seed.sql) to load the starter catalogue. Product `image` values are Cloudflare R2 object keys and can be filled in later.
6. Run the identity RPCs with the service role only: `security-hardening.sql` revokes `anon`/`authenticated` execute on `username_exists`, `login_identifier_for_username` and `login_identifier_for_phone` so the public anon key cannot enumerate accounts.
7. Set Site URL in Supabase to your production domain before going live.

### Auth flow

- **Signup:** email and password are required; phone is optional and may be added for phone sign-in later. Every new account is a customer — there are no account types to choose. After signup, Resend emails a 6-digit confirmation code. Entering it confirms the address, saves the profile, signs the user in, and sends a designed welcome email.
- **Login:** choose **Phone**, **Email** or **Username** and enter the password. Username is resolved to the linked email (or phone) through a safe SQL function. Phone login also resolves the linked email first, so it keeps working even if a project has not enabled Supabase phone sign-in; direct phone-password auth is used when no linked email exists.
- **Role-based destination:** the shared `/login` screen sends admins to `/admin`, managers to `/manager` and customers to `/app/shop`. `/admin/login` is reserved for admins.
- **Password reset:** email-only via `/forgot-password` → emailed code → `/reset-password`; no SMS or username-based recovery.
- Authentication errors are never shown verbatim to customers — the UI uses friendly, generic messages.
- The country selector builds E.164 numbers (for example `+211900123456`). South Sudan is the default; 40+ countries are included in [`src/lib/countries.ts`](src/lib/countries.ts).
- Signed-in visitors are taken to their account instead of seeing the login form again.
- The UI is mobile-first: single-column layouts and 48px+ touch targets by default, with wider layouts added at larger breakpoints.

### Cloudflare R2 images

- Create an R2 bucket and enable public access through a custom domain (recommended, e.g. `https://images.freshpointltd.com`) or its `r2.dev` URL.
- Set `VITE_R2_PUBLIC_BASE_URL` to that base URL, with no trailing slash, in `.env` and in Vercel’s build-time environment variables.
- Upload the hero photo as `hero-market.jpg` and set `VITE_R2_HERO_KEY` to that key. If either variable is blank, the bundled `/images/hero-market.jpg` is used instead.
- Product images are R2 object keys such as `products/tomatoes.jpg`. Enter the key in the admin product form; a full `https://` URL also works. With no key, the emoji tile is shown.
- Landing-page copy is stored as `site/settings.json` in a public Supabase Storage bucket named `site`. The admin **Website** screen edits that file through a role-protected API; the browser never receives the Supabase secret key. Seed it from `src/lib/site-defaults.json`.
- The SQL tables store only keys/URLs, never image binaries. Logos and PWA icons stay in `public/` so installation and offline UI keep working.

The project bucket is `freshpoint` (account `1a5b866551a41273b73330df9fdd06f5`). S3 credentials are stored in the gitignored `.env.local` and are used only by the upload script:

```bash
npm run r2:upload -- public/images/hero-market.jpg hero-market.jpg
npm run r2:upload -- ./tomatoes.jpg products/tomatoes.jpg
```

Public access is enabled at `https://pub-02d90611e0b0445387154d48c4ce9521.r2.dev`, which is set as `VITE_R2_PUBLIC_BASE_URL` locally and in Vercel. If it is ever unavailable, the app falls back to its bundled images/emoji tiles.

### Resend email

Confirmation codes and the welcome email are sent by serverless API routes that call Resend directly. The browser never receives the Resend or Supabase secret keys.

- `api/signup.ts` creates the Supabase Auth user, stores a hashed code in the server-only `email_confirmations` table, and emails the code.
- `api/verify-email.ts` checks the code, confirms the email, saves the profile, starts a Supabase session and sends the branded welcome email.
- `api/resend-code.ts` issues a fresh code with a 30-second cooldown.
- Set `RESEND_API_KEY`, `SUPABASE_SECRET_KEY` (both sensitive), `RESEND_FROM_EMAIL` and `SITE_URL` in Vercel. Use `FreshPoint <hello@freshpointltd.com>` as the verified sender and `https://freshpointltd.com` as `SITE_URL`; it builds account, welcome and password-reset links.
- While testing, `RESEND_FROM_EMAIL` can be `FreshPoint <onboarding@resend.dev>`. Production uses `FreshPoint <hello@freshpointltd.com>` on the verified Resend domain.

### Password reset

Password recovery is email-only. Both login screens link to `/forgot-password`.

- `api/forgot-password.ts` looks up the profile by email, stores a hashed 6-digit code in the server-only `password_resets` table, and emails a reset link plus code through Resend. Unknown addresses return the same success response so accounts cannot be enumerated.
- `api/reset-password.ts` validates the code (5 attempts, 10-minute expiry), updates the Supabase Auth password with the secret key, emails a “password changed” notice, and removes the code.
- The reset page accepts the emailed link or manual code entry, and can request a new code after a 30-second cooldown.
- Codes are consumed atomically. `consume_otp_attempt` (from `security-hardening.sql`) locks the row in Postgres; the CAS fallback in `server/freshpoint.ts` gives the same 5-attempt guarantee when the RPC is unavailable. Verification, reset, resend and forgot-password also share account and IP throttles.

### Sign-in throttling

- `/api/customers?view=login` allows 8 failed attempts per account per 15 minutes and 200 per IP per 15 minutes, then blocks for 15 minutes. Successful sign-in clears both counters.
- `consume_login_attempt` from `login-rate-limit.sql` is authoritative. If it is missing, `server/freshpoint.ts` uses an atomic compare-and-swap row in the server-only `email_confirmations` table — never an unlocked read-then-write.
- The IP is taken from `x-vercel-forwarded-for` first, then `x-real-ip`/`x-forwarded-for`, and is only ever stored as a keyed hash. Both login screens guard against double submission with a submit ref.
- Unknown usernames and phone numbers still perform a dummy password check so response timing does not reveal which accounts exist.

### Behaviour analytics

- Every tracked action is written to `audit_logs` through the same server-only path that feeds notifications. No new API function is needed: the admin overview reads `/api/customers?view=events` with `limit`/`offset` pagination (1000 rows per page).
- The overview filters `actorRole = customer` for shopper metrics (sessions, catalogue engagement, basket adds, checkout, notification and support actions). Staff activity is reported separately. Funnel conversion is measured against the previous step's cohort, and all percentages are capped at 100%.
- Tracked actions include `session.open`, `session.login`, `catalogue.search`, `catalogue.filter`, `catalogue.add`, `catalogue.increase`, `catalogue.decrease`, `cart.open`, `checkout.start`, `order.created`, `order.view`, `notification.open`, `notification.read`, `notification.read_all`, `notification.enable`, `notification.prompt_dismiss`, `profile.update` and `support.contact`.
- Legacy `auth.login_attempt` rows are excluded from the events feed.

### Profile photos

- Open **Profile → Profile photo** (or tap the avatar) to pick any image the browser can read, in any format and at any size. `src/lib/resize-image.ts` decodes it, respects EXIF orientation, and downscales/re-encodes it to at most 512px as WebP (JPEG fallback), so typical uploads are only tens of KB. `PUT /api/customers?view=photo` stores those resized bytes in `avatars/<user-id>/<uuid>` in R2 after checking the file signature, then saves the object key in the signed-in user's metadata via the service role.
- Replacing a photo deletes the previous object; `DELETE /api/customers?view=photo` removes both the object and the metadata key. Failed metadata writes roll back the new upload.
- The browser builds the display URL with `imageUrl()` from `src/lib/assets.ts`, using `VITE_R2_PUBLIC_BASE_URL`. Staff customer lists show the same photo. No database migration is needed for this feature.

### Web push notifications

- Generate VAPID keys with `npx web-push generate-vapid-keys`. Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` in `.env.local` and in Vercel; the private key is never sent to the browser.
- `/api/customers?view=push` returns the public key to `src/lib/use-push-notifications.ts`. Subscriptions are saved to the server-only `push_subscriptions` table, limited to five devices per account, and endpoint hosts are validated at save and send time (https, no localhost or IP literals).
- Order creation and every status change deliver an in-app notification to the account and a push to that account's devices. New orders also notify admins and managers.
- The service worker registers a navigation route to `/index.html`, so a push that opens `/app/orders` resolves even offline. Notification URLs are restricted to same-origin relative paths.
- On iOS, FreshPoint must be installed to the home screen before web push can be enabled; the first signed-in visit shows a short explanation prompt, which stays out of the way while other sheets are open.

### Customer app and admin console

- Signed-in customers land at `/app`. Tabs cover **Home** (overview), **Shop** (searchable catalogue), **Basket** (quantity controls and checkout), **Orders** and **Account**.
- Checkout writes the order and its line items to the Supabase `orders` and `order_items` tables, so customers, admins and managers see the same incoming orders from any device. The basket stays in `localStorage` with a 7-day expiry; the catalogue comes from the public `products` table and starts empty.
- `/admin/login` is a separate, chrome-free sign-in for admins. After sign-in, the console is at `/admin` with orders, products, customers and **Website** screens.
- Products can be added, edited, hidden or deleted from the admin console. The **Website** screen edits every public section: brand/contact details, header links and announcements, hero, stats, categories, product section, reasons, steps, location and footer content.
- Roles are `admin`, `manager` and `customer`, stored in `app_metadata.role` and mirrored in `profiles.role`. Admins promote ordinary accounts to manager from **Customers**; managers sign in at `/login`, land at `/manager`, can update order statuses and mark orders fulfilled, and have no access to products, website, settings or role changes. Existing databases can run [`supabase/manager-roles.sql`](supabase/manager-roles.sql) to align the role constraint and RLS policies.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Typecheck and build for production |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run oxlint |
| `npm run typecheck` | Typecheck app and Node/Vercel sources |
| `npm test` | Run the checked-in Node test suite |
| `npm run r2:upload -- <file> <key>` | Upload an image to the `freshpoint` R2 bucket |

`.github/workflows/ci.yml` runs lint, typecheck, tests and the production build on pushes and pull requests.

## PWA / deployment

The production build is generated in `dist/`. `vite-plugin-pwa` generates the service worker and manifest automatically. The manifest `start_url` is `/login`, so an installed PWA opens straight to the login screen. Set the `VITE_*` variables at build time and users can install FreshPoint from their browser’s “Add to home screen” action. Signup needs the `/api/*` serverless routes, so deploy to a host that runs them (Vercel is configured); a purely static host will only serve the UI.

## Customise before launch

- Use the admin **Website → Brand & contact** screen to replace placeholder contact details, brand copy and the hero image key. `config.ts` now only holds backwards-compatible defaults.
- Replace `public/images/hero-market.jpg` with your own farm/produce photography, or upload it to R2 and set the hero image key in the admin Website screen. The local file remains the offline fallback.
- The “Fresh picks” section uses the first eight active products from the shared catalogue, so product edits in the admin console update the landing page.
- Extend `src/lib/countries.ts` if a customer country is missing.
- Brand assets live in `public/`: `logo.png` (header), `logo-light.png` (dark surfaces), `favicon.png`, and `icons/` (PWA icons generated from the supplied FreshPoint logo).

## Structure

```
api/             Serverless auth, customers, orders, products, uploads and site settings routes
server/          Shared Supabase/Resend helpers, rate limiting, push delivery and email templates
src/
  components/    Header, Footer, Layout, Logo, auth/customer/admin shells, guards, sheets
  lib/           Supabase client, auth/store contexts, R2 asset helper, push and sheet helpers
  pages/user/    Dashboard, Shop, Cart, Orders, Profile
  pages/admin/   Admin login, Dashboard, Orders, Products, Customers, Website, Audit
  pages/manager/ Dashboard, Orders, Customers
  pages/         Home, Login, Signup, Verify, Forgot/reset password, 404
  styles/        Design system split into tokens, landing, auth, app, admin and responsive files
  sw.js          Workbox service worker with offline navigation and push handling
  config.ts      Brand and contact defaults
public/images/   Bundled hero fallback
public/icons/    PWA app icons
supabase/        Schema, audit logging, rate limits, hardening, push and role migrations
tests/           Node tests for security helpers and response encoding
.github/workflows/ Continuous integration
```

© FreshPoint — A OnePlan Enterprise brand.
