# Run the shop on your computer (owner guide)

For the owner. About 45 minutes the first time, most of it waiting. You only run the shop here; Claude writes the code.
You need about 16 GB of memory in the computer and 20 GB of free disk space.

## Step 1 · Programs

**Windows**
1. Open **PowerShell** as administrator, run `wsl --install`, restart, then choose a user name and password for Ubuntu.
2. Install **Docker Desktop** from docker.com and open it. In its Settings, check that **WSL integration** is on for Ubuntu.
3. Open the **Ubuntu** app. Every command below goes there, not in PowerShell.

**Mac**
1. Install **Docker Desktop** from docker.com and open it. Settings → Resources → Memory: at least **6 GB**.
2. Open the **Terminal** app. The first `git` command may offer to install Apple's tools: accept.

**Both:** install nvm (it installs the right Node.js) with the command on https://github.com/nvm-sh/nvm, then close and
reopen the window.

## Step 2 · Download the shop
```bash
git clone https://github.com/shivawebsite07-max/shiwa-website-.git
```
```bash
cd shiwa-website-
```
```bash
nvm install
```
```bash
npm install -g pnpm@10.28.0
```
```bash
cp .env.example .env
```

## Step 3 · Photos in Cloudflare R2
1. Cloudflare → R2 → `shiva-jewel-dev` → **Settings** → **Public Development URL** → **Enable**. Copy the address.
2. Open the settings file: Windows `notepad.exe .env`, Mac `open -e .env`.
3. Find the part "Product photos: Cloudflare R2". The lines are already there: change `FILE_STORAGE` to `s3` and fill in
   `S3_ENDPOINT`, `S3_FILE_URL` (the address from 1), `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` (from Bitwarden).
   The Access Key ID has 32 characters, the Secret Access Key 64. Save. Never paste the keys in a chat.

## Step 4 · Start and test
```bash
pnpm dev:up
```
```bash
pnpm storage:test
```
```bash
pnpm catalogue:import catalogue/sample/products-dummy.csv catalogue/sample/images confirm publish
```
Expected: "✔ Ready", then "Photo storage works … the bucket shiva-jewel-dev, folder /dev/", then "Result: created 20."
Send Claude those lines. If something else appears, send that instead (check first that it shows no key).

## Step 5 · Look at it
http://localhost:9000/app, login `admin@example.com` / `devpassword123` (a test login for your computer only).
Look at Products, one product's "Jewellery details", and Import catalogue.

## Later
- Stop: `pnpm dev:down` (your data stays). Start: `pnpm dev:up`.
- New version: `pnpm dev:down`, `git pull`, `pnpm install`, `pnpm dev:up`, in this order.
- Products imported before R2 was on keep their photos on the computer: `pnpm dev:reset`, start, import again.
- `pnpm dev:reset` deletes all shop data on your computer.

## Step 6 · Razorpay test key (needed from Task 6.3 on)
1. Razorpay's dashboard, switched to **Test mode** → Account & Settings → **API keys** → make a new key. Keep both parts in Bitwarden.
2. Open the settings file (step 3) and fill in `RAZORPAY_KEY_ID` (starts with `rzp_test_`) and `RAZORPAY_KEY_SECRET`. Save. Never paste them in a chat.
3. Put the same new key into the cloud environment "shiwa-website" (network secret for `api.razorpay.com`: user name = key id, password = secret).
4. Start again and test:
```bash
pnpm dev:up
```
```bash
pnpm razorpay:check
```
Expected: "Razorpay works (test mode): order order_… of ₹1 was made and read." No money moves.
