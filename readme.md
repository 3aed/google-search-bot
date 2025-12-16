# Google Search Bot with reCAPTCHA Solver (Puppeteer + Gemini)

An automated bot that performs Google search queries using **Puppeteer**, with optional automatic solving of **reCAPTCHA v2 (image challenges)** powered by **Google Gemini Vision AI**.

> ⚠️ **Important Warning**  
> This project is intended **for educational and research purposes only**. Using automated bots to perform mass searches or bypass reCAPTCHA protections may violate Google’s Terms of Service and could result in **IP bans or account suspension**. The developer is not responsible for any misuse.

---

## ✨ Features

- Open multiple browser windows simultaneously (up to **10**).
- Proxy support (single proxy or proxy list file).
- Automatic detection and solving of **reCAPTCHA v2 (image-based)** using **Gemini Vision**.
- Two modes:
  - **Free Mode**: No reCAPTCHA solving.
  - **Premium Mode**: reCAPTCHA solving via Gemini AI.
- Simple and user-friendly **CLI interface**.

---

## 📦 Requirements

- **Node.js** v16 or newer
- **Google Gemini API Key** (Premium mode only)

---

## ⚙️ Installation

1. Clone the repository:

```bash
git clone https://github.com/3aed/google-search-bot.git
cd google-search-bot
```

2. Install dependencies:

```bash
npm install
```

3. (Premium mode) Add your Gemini API key:

- Create a `.env` file in the project root:

```env
GEMINI_API_KEY=your_gemini_api_key_here
```

> ⚠️ **Note:** You can hardcode the API key inside `recaptcha.js`, but this is **not recommended**.

---

## ▶️ Usage

```bash
node jawa.js [options]
```

### 🔧 Available Options

| Option | Short | Description | Default |
|------|-------|-------------|---------|
| `--browser` | `-b` | Number of browser windows to open (max 10) | 1 |
| `--keyword` | `-k` | Google search keyword | "test" |
| `--proxy` | `-p` | Single proxy or path to `proxy.txt` file | None |

---

## 🧪 Examples

### 🔹 Basic search with 3 browsers

```bash
node jawa.js -b 3 -k "best laptop 2025"
```

### 🔹 Using proxy list from file

```bash
node jawa.js -b 5 -k "buy shoes online" -p proxy.txt
```

### 🔹 Using a single proxy

```bash
node jawa.js -k "free games" -p http://user:pass@ip:port
```

---

## 📁 Project Structure

```
├── jawa.js        # Main script (Free / Premium)
├── recaptcha.js  # reCAPTCHA solver using Gemini AI (Premium only)
├── proxy.txt     # (Optional) Proxy list (one per line)
├── .env          # Gemini API key
└── README.md
```

---

## 📝 Notes

- If `recaptcha.js` does not exist:
  - The bot automatically runs in **Free Mode**.
  - It will stop when a CAPTCHA appears.
- The browser runs in **visible mode** (`headless: false`) so you can monitor activity.
- Browser windows are automatically arranged side-by-side for easier monitoring.

---

## 📄 License

**MIT License**

---

## 👨‍💻 Author

Developed by **@3aed.hf**  
For educational and research purposes only.

