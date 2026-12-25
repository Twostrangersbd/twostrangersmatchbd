# Two Strangers Match — Real Site চালু করার নির্দেশনা

এটা তোমার real chat site-এর code. Demo-র মতো simulated মানুষ না — এখানে
**সত্যিকারের দুজন মানুষ** একসঙ্গে ঢুকলে match হয়ে chat করতে পারবে।

পুরো site-টা **একটাই service**-এ চলবে (website + chat server একসঙ্গে),
তাই free-তে চালু করা সহজ।

---

## ধাপ ১: GitHub-এ code তোলা

1. **github.com**-এ যাও, free account খোলো (email লাগবে)।
2. উপরে ডানদিকে **+** চেপে **New repository** বেছে নাও।
3. নাম দাও: `two-strangers-match` → **Create repository** চাপো।
4. পরের page-এ **uploading an existing file** লেখাটায় click করো।
5. এই ZIP-টা খুলে (unzip করে) ভেতরের সব file/folder drag করে upload করো:
   - `server.js`
   - `package.json`
   - `public` folder (ভেতরে `index.html`)
   - `README-BANGLA.md`
   - ⚠️ `node_modules` folder থাকলে সেটা upload কোরো না (দরকার নেই)।
6. নিচে **Commit changes** চাপো।

> Phone দিয়েও করা যায়, তবে computer/laptop থাকলে এই ধাপটা সহজ হবে।

## ধাপ ২: Render-এ free deploy করা

1. **render.com**-এ যাও → **Get Started** → GitHub দিয়ে sign up করো
   (card লাগবে না)।
2. Dashboard-এ **New +** → **Web Service** বেছে নাও।
3. তোমার `two-strangers-match` repository-টা select করো
   (প্রথমবার GitHub connect করার অনুমতি চাইবে — **Connect** দাও)।
4. এইভাবে সাজাও:
   - **Name:** `two-strangers-match` (এই নামেই link হবে)
   - **Region:** Singapore (বাংলাদেশের সবচেয়ে কাছে)
   - **Branch:** `main`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type / Plan:** **Free**
5. নিচে **Environment Variables**-এ একটা যোগ করো:
   - Key: `ADMIN_KEY`
   - Value: তোমার নিজের গোপন একটা লম্বা password বানিয়ে দাও
     (যেমন: `amar-gopon-key-2026-xyz`) — এটা কাউকে দিও না।
   - `PORT` যোগ করতে হবে না, Render নিজে দিয়ে দেয়।
6. **Create Web Service** চাপো। ২–৫ মিনিট অপেক্ষা করো।
7. উপরে তোমার free link দেখাবে, এমন:
   `https://two-strangers-match.onrender.com`
   — এই link-টাই সবাইকে দেবে। 🎉

## ধাপ ৩: দুটো phone দিয়ে test করা

1. একটা phone-এ link-টা খোলো, ১৮+ টিক দিয়ে **Start Chatting** চাপো।
2. আরেকটা phone (বা বন্ধুর phone)-এ একই link খুলে Start করো।
3. দুজনের match হয়ে chat শুরু হওয়ার কথা।
4. ১০টা message পাঠিয়ে Friend Request, তারপর অনুমতি নিয়ে
   ছবি/voice — সব test করে দেখো।

## Admin page (report দেখা)

Browser-এ যাও:
`https://two-strangers-match.onrender.com/admin?key=তোমার_ADMIN_KEY`

এখানে সব report দেখতে পাবে, আর খারাপ user-কে **Ban** করতে পারবে।

## Free plan-এর সীমা (জেনে রাখো)

- **ঘুমিয়ে যায়:** ১৫ মিনিট কেউ site-এ না এলে server ঘুমিয়ে পড়ে।
  পরের জন ঢুকলে জাগতে প্রায় **১ মিনিট** লাগতে পারে — প্রথমবার
  page খুলতে দেরি হলে ভয় পেয়ো না, একটু অপেক্ষা করে refresh দাও।
- **তথ্য মুছে যেতে পারে:** Friend list, report, ban — এগুলো server-এর
  file-এ থাকে। Free plan-এ server restart/redeploy হলে এই file মুছে
  যেতে পারে। Test-এর জন্য ঠিক আছে; মানুষ বাড়লে database লাগবে।
- একসঙ্গে অনেক মানুষ (শত শত) এলে free server ধীর হয়ে যাবে।

## মানুষ বাড়লে upgrade

- Render-এ একই service-এর plan **Starter ($7/মাস)** নিলে server আর
  ঘুমাবে না, অনেক বেশি মানুষ একসঙ্গে chat করতে পারবে।
- নিজের domain (যেমন `twostrangersmatch.com`) কিনে Render-এর
  **Settings → Custom Domains** থেকে যোগ করা যায়।
- Friend list স্থায়ী রাখতে পরে free database (Neon / Render Postgres)
  যোগ করা যাবে — তখন code-এ ছোট্ট বদল লাগবে।

## যা যা আছে এই site-এ

- Male / Female / Anonymous পরিচয় + কার সঙ্গে কথা বলবে বাছাই
- Mood status অনুযায়ী match (যেমন: মন খারাপ, আড্ডা চাই)
- শুধু বাংলাদেশ / সারা পৃথিবী, অপর পাশের দেশ ও ওখানকার live সময়
- ৮টা mood theme (Romantic, 🇧🇩 সবুজ, রাত, শান্ত, Sunset,
  Ocean, Dreamy, Cozy)
- Nickname + emoji avatar, আগ্রহ বাছাই, online কতজন দেখা যায়
- Typing…, Seen ✓✓, emoji reaction, sticker/GIF, quick reply
- Icebreaker প্রশ্ন, mini game (Would You Rather, Truth or Dare,
  Rock Paper Scissors)
- ১০ message-এ Friend Request; বন্ধু হলেই ছবি/voice, তবু প্রথমবার
  অনুমতি নিতে হবে; ছবি blur হয়ে আসে
- Next-এ “Sure?” জিজ্ঞেস করে; Report / Block আছে
- Friend list — বন্ধু online থাকলে আবার chat করা যায়,
  friendship level/badge বাড়ে
- Safety filter: phone number, link, email, social ID আটকে দেয়

## সীমাবদ্ধতা (সৎভাবে বলছি)

- **Translate:** Bangla ↔ English অনুবাদ এখন ছোট্ট একটা built-in
  dictionary দিয়ে হয় — শুধু চেনা সাধারণ বাক্যের অনুবাদ দেখাবে,
  সব বাক্যের না। পরে আসল translation API যোগ করা যায়।
- **দেশ:** কে কোন দেশে আছে সেটা user নিজে বেছে নেয় (IP দিয়ে
  যাচাই হয় না)। “শুধু বাংলাদেশ” সেই বাছাই অনুযায়ীই কাজ করে।
- **বয়স যাচাই:** ১৮+ শুধু টিক দেওয়ার ওপর — আসল বয়স যাচাই হয় না।
  Report/block আর filter-ই মূল safety।
- GIF এখন emoji animation দিয়ে বানানো (আসল GIF file না) —
  হালকা আর free রাখার জন্য।

## সমস্যা হলে

- **Page খুলছে না / দেরি হচ্ছে:** free server ঘুম থেকে জাগছে,
  ১ মিনিট অপেক্ষা করে refresh দাও।
- **Match হচ্ছে না:** দুজনকে একই সময়ে online থাকতে হবে।
  Mood/পরিচয়ের বাছাই খুব কড়া হলে match পেতে দেরি হতে পারে —
  ৮ সেকেন্ড পর mood-এর শর্ত শিথিল হয়ে যায়।
- **Deploy fail:** Render-এর **Logs** tab-এ লাল লেখা দেখো,
  Build Command `npm install` আর Start Command `npm start` ঠিক আছে কিনা মেলাও।
