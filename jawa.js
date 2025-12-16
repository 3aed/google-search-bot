const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const { Command } = require('commander');
const fs = require('fs');
const path = require('path');

puppeteer.use(StealthPlugin());

const program = new Command();

program
    .name('google-search-bot')
    .description(`🚀 @3aed.hf ?> / Auto Search With Puppeteer (${fs.existsSync(path.join(__dirname, 'recaptcha.js')) ? 'Premium' : 'Free'})`)
    .version('1.0')
    .option('-b, --browser <number>', 'Number of browsers to open (default: 1)', '1')
    .option('-k, --keyword <keyword>', 'Keyword to search on Google (default: "test")', 'test')
    .option('-p, --proxy <proxy>', 'Proxy server or path to proxy.txt file')
    .parse();

const options = program.opts();
const browserCount = parseInt(options.browser);
const keyword = options.keyword;
const proxyOption = options.proxy;

if (browserCount > 10) {
    console.log("you will die if you use 10 page");
    process.exit(1);
}

function normalizeProxy(proxy) {
    if (!proxy) return null;
    if (proxy.startsWith('http://') || proxy.startsWith('https://')) {
        return proxy;
    }
    return `http://${proxy}`;
}

let proxyList = [];
if (proxyOption) {
    if (fs.existsSync(proxyOption)) {
        proxyList = readProxyList(proxyOption);
    } else {
        proxyList = [normalizeProxy(proxyOption)];
    }
}

function readProxyList(filePath) {
    try {
        const data = fs.readFileSync(filePath, 'utf8');
        return data.split('\n')
            .filter(line => line.trim() !== '')
            .map(proxy => normalizeProxy(proxy.trim()));
    } catch (err) {
        console.error(`Error: ${err.message}`);
        return [];
    }
}

const runSearch = async (index) => {
    let attempt = 0;
    const proxy = proxyList.length > 0 ? proxyList[index % proxyList.length] : null;

    while (attempt <= 10) {
        const offsetX = 420 * index;
        const windowArgs = [
            `--window-size=400,800`,
            `--window-position=${offsetX},100`,
            proxy ? `--proxy-server=${proxy}` : ''
        ].filter(Boolean);

        const browser = await puppeteer.launch({
            headless: false,
            defaultViewport: null,
            args: windowArgs
        });

        const page = await browser.newPage();

        try {
            await page.goto('https://www.google.com', { waitUntil: 'domcontentloaded' });
            await page.waitForSelector('body');
            await new Promise(r => setTimeout(r, 5000));

            const logoutXPath = "//span[contains(text(), 'Tetap logout')]";

            const hasLogoutButton = await page.evaluate(xpath => {
                const result = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
                return !!result.singleNodeValue;
            }, logoutXPath);

            if (hasLogoutButton) {
                await page.evaluate(xpath => {
                    const result = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
                    if (result.singleNodeValue) result.singleNodeValue.click();
                }, logoutXPath);
            }

            const searchSelector = 'textarea#APjFqb';
            await page.waitForSelector(searchSelector);
            await page.focus(searchSelector);
            await page.type(searchSelector, keyword || "test", { delay: 10 });
            await page.keyboard.press('Enter');

            await new Promise(r => setTimeout(r, 4000));

            const isRecaptcha = await page.evaluate(() => {
                return (
                    document.querySelector('#captcha-form') !== null ||
                    document.querySelector('.g-recaptcha') !== null ||
                    Array.from(document.querySelectorAll('iframe')).some(iframe =>
                        iframe.src.includes('recaptcha/api2/anchor')
                    )
                );
            });

            if (isRecaptcha) {
                console.log(`🚧 CAPTCHA detected in the browser #${index + 1}`);
                const recaptcha = require('./recaptcha');
                const token = await recaptcha(page, { token: "", model: "recaptcha-1.0-basic" });
                if (token) {
                    console.log('✅ CAPTCHA successfully solved', index + 1);
                }
            }

            await new Promise(r => setTimeout(r, 8000));

            const results = await page.evaluate(() => {
                const nodes = document.querySelectorAll('div#search h3');
                const data = [];
                for (const h3 of nodes) {
                    const a = h3.closest('a');
                    if (a && h3.innerText) {
                        data.push({
                            title: h3.innerText.trim(),
                            link: a.href
                        });
                    }
                }
                return data;
            });

            if (results.length > 0) {
                console.log(`✅ [Browser #${index + 1}] Result found:\n`, JSON.stringify(results, null, 2));
                await browser.close();
                break;
            } else {
                console.log(`❌ [Browser #${index + 1}] No results. Reconnecting to-${attempt + 1}`);
                await browser.close();
                attempt++;
            }

        } catch (err) {
            console.error(`🔥 [Browser #${index + 1}] Error:`, err);
            await browser.close();
            attempt++;
        }
    }
};

(async () => {
    console.log("Running ?> @3aed.hf || ", fs.existsSync(path.join(__dirname, 'recaptcha.js')) ? 'Premium' : 'Free', proxyList.length > 0 ? `with proxies from ${proxyOption}` : 'without proxy');
    for (let i = 0; i < browserCount; i++) {
        runSearch(i);
    }
})();