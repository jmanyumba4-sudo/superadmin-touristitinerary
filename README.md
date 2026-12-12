# Super Admin Console (Isolated Folder)

Yeh folder **sirf Platform Super Admin** ke liye alag banaya gaya hai — main Agency CRM (`src/`) ke andar Super Admin ka koi bhi option ya route ab nahi hai.

## Ismein Kya Features Hain?
- Sirf Platform Super Admin (`is_platform_admin`) login kar sakta hai.
- Registered travel agencies ki list, Email/Phone verification status, aur unka attached Google Drive link dikhta hai (kisi bhi agency ke client trips ya PDFs yahan save nahi hote).
- **Approve / Reject / Enable / Disable / Delete** actions.
- **Excel (.csv)** export.

## Kaise Chalayein?
1. Local Wrangler server (`http://127.0.0.1:8787`) chalakar `superadmin/index.html` ko serve karein ya Cloudflare Worker domain ke saath host karein (same-origin HTTP-only session cookie security ke liye).
2. Login form mein Backend API URL (default `http://127.0.0.1:8787` ya aapka live `*.workers.dev` URL) set karke Super Admin credentials se Sign In karein.
