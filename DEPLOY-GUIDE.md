# 🚀 All About Uttarakhand — ₹0 Free Hosting & Domain Setup Guide

Aapki nayi website **Astro** par bani hai aur ismein aapke saare **53 purane WordPress posts** (Blogs, Pahadi Food, ताजा खबरें) migrate ho chuke hain. Isse aap **hamesha ke liye ₹0/month** mein live rakh sakte hain!

---

## Step 1: Code ko GitHub par upload karo (Free)
1. [github.com](https://github.com) par free account banao (agar nahi hai).
2. **"New Repository"** par click karo, naam rakho `all-about-uttarakhand` (Public ya Private dono chalega) aur create karo.
3. Is folder (`all-about-uttarakhand`) ko GitHub par push karo:
   ```bash
   git init
   git add .
   git commit -m "Initial All About Uttarakhand site"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/all-about-uttarakhand.git
   git push -u origin main
   ```

---

## Step 2: Cloudflare Pages par FREE Host karo (₹0/month, Unlimited Bandwidth)
1. [dash.cloudflare.com](https://dash.cloudflare.com) par free account banao.
2. Left menu mein **Workers & Pages → Create → Pages → Connect to Git** par click karo.
3. Apna `all-about-uttarakhand` GitHub repo select karo.
4. Build settings mein ye daalo:
   - **Framework preset:** `Astro`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
5. **Save and Deploy** par click karo — 1 minute mein site live ho jayegi!

---

## Step 3: Apne Dono Domains Connect karo (`allaboututtarakhand.com` + `.in` Redirect)

### A) Main Domain (`allaboututtarakhand.com`)
1. Cloudflare Pages project → **Custom domains** → **Set up a custom domain**.
2. `allaboututtarakhand.com` enter karo (aur `www.allaboututtarakhand.com` bhi add kar sakte ho).
3. Apne domain registrar (GoDaddy / Hostinger / Namecheap / BigRock) mein Cloudflare ke diye hue **Nameservers** ya **CNAME record** update kar do.
4. 5–15 minute mein free HTTPS (SSL) lock ke saath **`https://allaboututtarakhand.com`** live ho jayega!

### B) Secondary Domain (`allaboututtarakhand.in` → `.com` Redirect)
1. Cloudflare Dashboard mein `allaboututtarakhand.in` ko add karo (Free plan).
2. Left menu mein **Rules → Redirect Rules → Create rule**:
   - **Rule name:** `Redirect .in to .com`
   - **When incoming requests match:** `All incoming requests`
   - **Then:** Type `Dynamic`, Expression: `concat("https://allaboututtarakhand.com", http.request.uri.path)`
   - **Status code:** `301` (Permanent Redirect — SEO ke liye best!)
3. DNS tab mein `@` (root) aur `www` ke liye Proxied (Orange cloud ON) `AAAA` record `100::` add kar do.
Ab koi bhi `allaboututtarakhand.in` kholega toh automatically `allaboututtarakhand.com` par pahunch jayega!

---

## Step 4: Free WordPress-Style Admin Dashboard (Pages CMS — ₹0)
Naye Hindi/English blog posts aur photos bina coding ke publish karne ke liye:
1. [app.pagescms.org](https://app.pagescms.org) par jao aur apne **GitHub account se Sign In** karo.
2. Apna `all-about-uttarakhand` repo select karo (`.pages.yml` pehle se configured hai!).
3. Ab aap phone ya laptop se:
   - **"Posts (Blogs, ताजा खबरें & Pahadi Food)"** par click karo
   - **"+ Add an entry"** daba kar naya post likho, photo upload karo, category choose karo, aur **Save** karo!
   - Save karte hi 30–60 seconds mein aapki live website automatically update ho jayegi!

---

## Step 5: Contact Form Activate karo (Optional — ₹0)
1. [web3forms.com](https://web3forms.com) par apna email daal kar **free Access Key** lo (250 messages/month free).
2. `src/pages/contact.astro` mein `YOUR_ACCESS_KEY_HERE` ki jagah apna key paste kar do.
