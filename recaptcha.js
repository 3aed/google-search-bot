const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const { GoogleGenerativeAI } = require('@google/generative-ai');


class ResultTracker {
    constructor() {
        this.results = [];
        this.startTime = Date.now();
        this.maxResults = 500;
        this.firstProcessingTime = null;
    }

    addResult(result) {
        if (!this.firstProcessingTime) {
            this.firstProcessingTime = Date.now();
        }

        this.results.push({
            success: result.token ? true : false,
            timestamp: Date.now()
        });

        if (this.results.length > this.maxResults) {
            this.results.shift();
        }

        this.printStats();
    }

    getStats() {
        if (this.results.length === 0) return null;

        const successCount = this.results.filter(r => r.success).length;
        const successRate = (successCount / this.results.length) * 100;

        let avgTimePerToken = 0;
        if (successCount > 0) {
            const totalElapsedSeconds = (Date.now() - this.startTime) / 1000;
            avgTimePerToken = totalElapsedSeconds / successCount;
        }

        return {
            successRate: successRate.toFixed(2),
            avgTimePerToken: avgTimePerToken.toFixed(2),
            totalAttempts: this.results.length,
            successfulTokens: successCount
        };
    }

    printStats() {
        const stats = this.getStats();
        if (!stats) return;
        console.info(`Stats: Success Rate: ${stats.successRate}% | Avg Time/Token: ${stats.avgTimePerToken}s | Total Attempts: ${stats.totalAttempts} | Successful Tokens: ${stats.successfulTokens}`);
    }
}


class CaptchaWatcher {
    constructor() {
        this.page = null;
        this.isWatching = false;
        this.currentChallengeText = null;
        this.currentCaptchaFrame = null;
        this.currentChallengeFrame = null;
        this.currentImageUrls = null;
        this.currentCheckbox = null;
        this.callbacks = {
            onChallengeOpen: () => { },
            onCaptchaReady: () => { },
            onChallengeChange: () => { },
            onTilesReady: () => { },
            onTokenFound: () => { }
        };
    }

    setPage(page) {
        this.page = page;
        this.currentChallengeText = null;
        this.startWatching();
        return this;
    }

    async startWatching() {
        if (!this.page) {
            return;
        }

        if (this.isWatching) {
            return;
        }

        this.isWatching = true;
        this._pollForCaptchaReady();
        this._pollForChallengeFrame();
        this._pollForToken();
    }

    async stopWatching() {
        this.isWatching = false;
    }

    onChallengeOpen(callback) {
        this.callbacks.onChallengeOpen = callback;
    }

    onCaptchaReady(callback) {
        this.callbacks.onCaptchaReady = callback;
    }

    onChallengeChange(callback) {
        this.callbacks.onChallengeChange = callback;
    }

    onTilesReady(callback) {
        this.callbacks.onTilesReady = callback;
    }

    onTokenFound(callback) {
        this.callbacks.onTokenFound = callback;
    }

    async _pollForCaptchaReady() {
        try {
            let loggedFrameInfo = false;
            let frameCheckCount = 0;

            while (this.isWatching) {
                const frames = await this.page.frames();

                if (!loggedFrameInfo) {
                    console.log(`[POLL] Total frames available: ${frames.length}`);
                    frames.forEach((f, i) => {
                        const url = f.url();
                        console.log(`  [${i}] ${url.substring(0, 100)}`);
                    });
                    loggedFrameInfo = true;
                }

                const captchaFrame = frames.find(frame => {
                    const url = frame.url();
                    return url.includes('api2/anchor') || url.includes('enterprise/anchor');
                });

                if (!captchaFrame && frameCheckCount < 3) {
                    console.log('[POLL] ⚠️ Captcha frame (api2/anchor atau enterprise/anchor)...');
                    frameCheckCount++;
                }

                if (captchaFrame) {
                    const frameUrl = captchaFrame.url();
                    const isEnterprise = frameUrl.includes('enterprise');
                    console.log(`[POLL] ✅ Found captcha frame (${isEnterprise ? 'enterprise' : 'api2'})`);
                    let checkCount = 0;
                    let lastDiagnostics = null;

                    while (this.isWatching && checkCount < 50) {
                        const captchaInfo = await captchaFrame.evaluate(() => {
                            const diagnostics = {
                                checkboxBorder: !!document.querySelector('.recaptcha-checkbox-border'),
                                checkboxInput: !!document.querySelector('input[type="checkbox"]'),
                                checkboxRole: !!document.querySelector('[role="checkbox"]'),
                                allDivs: document.querySelectorAll('div').length,
                                allLabels: document.querySelectorAll('label').length,
                                allInputs: document.querySelectorAll('input').length
                            };

                            const checkboxBorder = document.querySelector('.recaptcha-checkbox-border');
                            if (!checkboxBorder) {
                                return { status: 'not-ready', reason: 'no-checkbox-border', diagnostics };
                            }

                            const checkboxParent = checkboxBorder.closest('[role="checkbox"]') ||
                                checkboxBorder.closest('div[tabindex]') ||
                                checkboxBorder.parentElement;

                            if (!checkboxParent) {
                                return { status: 'not-ready', reason: 'no-parent', diagnostics };
                            }

                            const rect = checkboxBorder.getBoundingClientRect();
                            const style = window.getComputedStyle(checkboxBorder);

                            const parentClass = checkboxParent.className;
                            const parentRole = checkboxParent.getAttribute('role');
                            const parentAriaChecked = checkboxParent.getAttribute('aria-checked');

                            const isVisible = rect.width > 0 &&
                                rect.height > 0 &&
                                style.visibility !== 'hidden' &&
                                style.display !== 'none';

                            const isChecked = parentAriaChecked === 'true';

                            if (isVisible && !isChecked) {
                                console.log('[CAPTCHA] ✅ Checkbox siap untuk di-click');
                                return {
                                    timestamp: new Date().toISOString(),
                                    element: 'checkbox',
                                    status: 'ready',
                                    isChecked: isChecked,
                                    elementInfo: {
                                        className: checkboxBorder.className,
                                        parentClassName: parentClass,
                                        parentRole: parentRole,
                                        parentAriaChecked: parentAriaChecked
                                    }
                                };
                            }
                            return { status: 'not-ready', reason: isChecked ? 'already-checked' : 'not-visible', diagnostics };
                        }).catch(e => {
                            console.error('❌ Captcha evaluation error:', e.message);
                            return null;
                        });

                        if (captchaInfo?.diagnostics && JSON.stringify(captchaInfo.diagnostics) !== JSON.stringify(lastDiagnostics)) {
                            lastDiagnostics = captchaInfo.diagnostics;
                            console.log('[DIAGNOSTIC] Elements found:', captchaInfo.diagnostics, '- reason:', captchaInfo.reason);
                        }

                        if (captchaInfo?.status === 'ready') {
                            this.currentCaptchaFrame = captchaFrame;
                            this.currentCheckbox = await captchaFrame.$('[role="checkbox"]');
                            if (!this.currentCheckbox) {
                                this.currentCheckbox = await captchaFrame.$('.recaptcha-checkbox-border');
                            }

                            if (this.currentCheckbox) {
                                console.log('[CAPTCHA] ✅ The element was successfully stored');
                            } else {
                                console.log('[CAPTCHA] ⚠️ The element cannot be stored using the standard selector.');
                                console.log('[NEED-INFO] Element details:', JSON.stringify(captchaInfo.elementInfo));
                            }

                            this.callbacks.onCaptchaReady({
                                ...captchaInfo,
                                frame: captchaFrame
                            });
                            return;
                        }

                        await new Promise(resolve => setTimeout(resolve, 200));
                        checkCount++;
                    }

                    if (checkCount >= 50) {
                        console.log('[POLL] ⚠️The captcha frame could not be ready after 10 seconds');
                    }
                }

                await new Promise(resolve => setTimeout(resolve, 500));
            }
        } catch (error) {
            console.error('❌ Error in captcha ready polling:', error);
        }
    }

    async _pollForChallengeFrame() {
        try {
            while (this.isWatching) {
                const frames = await this.page.frames();
                const challengeFrame = frames.find(frame => {
                    const url = frame.url();
                    return url.includes('api2/bframe') || url.includes('enterprise/bframe');
                });

                if (challengeFrame) {
                    let checkCount = 0;
                    while (this.isWatching && checkCount < 50) {
                        const challengeInfo = await challengeFrame.evaluate(() => {
                            const checkTilesLoaded = () => {
                                const element = document.querySelector('.rc-imageselect-challenge');
                                if (!element) return false;

                                const tiles = element.querySelectorAll('.rc-imageselect-tile');
                                if (!tiles.length) return false;

                                const anyTilesInTransition = Array.from(tiles).some(tile =>
                                    tile.classList.contains('rc-imageselect-dynamic-selected')
                                );

                                if (anyTilesInTransition) {
                                    return false;
                                }

                                return true;
                            };

                            const getImageUrls = () => {
                                const images = document.querySelectorAll('.rc-image-tile-33, .rc-image-tile-44');
                                return Array.from(images).map(img => {
                                    const style = window.getComputedStyle(img);
                                    const backgroundImage = style.backgroundImage || '';
                                    const src = img.src || '';
                                    return backgroundImage.replace(/url\(['"]?(.*?)['"]?\)/, '$1') || src;
                                }).filter(Boolean);
                            };

                            const payload = document.querySelector('.rc-imageselect-payload');
                            const desc = document.querySelector('.rc-imageselect-desc, .rc-imageselect-desc-no-canonical, .rc-imageselect-instructions');
                            const table = document.querySelector('.rc-imageselect-table-33, .rc-imageselect-table-44');

                            if (table && desc) {
                                const tilesReady = checkTilesLoaded();

                                if (tilesReady) {
                                    const text = desc.textContent.trim();

                                    const hasCorrectFormat = text.length > 5;

                                    let gridType = '3x3';
                                    const imgCount = table.querySelectorAll('img').length;

                                    if (imgCount === 16 || table.className.includes('table-44')) {
                                        gridType = '4x4';
                                    } else if (imgCount === 9 || table.className.includes('table-33')) {
                                        gridType = '3x3';
                                    }

                                    let promptText = '';
                                    const strongElement = desc.querySelector('strong');
                                    if (strongElement) {
                                        promptText = strongElement.textContent.trim();
                                    }

                                    if (!promptText) {
                                        const match = text.match(/(?:Select all images with |with )(.*?)(?:\.|$|\n|Click)/i);
                                        if (match) {
                                            promptText = match[1].trim();
                                        }
                                    }

                                    if (!promptText) {
                                        promptText = text.split('\n')[0].substring(0, 50);
                                    }

                                    const imageUrls = getImageUrls();

                                    console.log(`[POLL-CHALLENGE] ✅ Challenge ready - Grid: ${gridType} (${imgCount} imgs), Prompt: "${promptText}"`);

                                    return {
                                        text: text,
                                        type: desc.className,
                                        gridType: gridType,
                                        gridClass: table.className,
                                        imageCount: imgCount,
                                        timestamp: new Date().toISOString(),
                                        hasCorrectFormat: hasCorrectFormat,
                                        isDynamic: text.includes('Click verify once there are none left'),
                                        mainText: text,
                                        promptText: promptText,
                                        tilesReady: true,
                                        imageUrls: imageUrls
                                    };
                                }
                            }
                            return null;
                        }).catch(e => {
                            console.debug('Challenge frame evaluation error:', e.message);
                            return null;
                        });

                        if (challengeInfo) {
                            this.currentChallengeFrame = challengeFrame;

                            this.callbacks.onTilesReady({
                                ...challengeInfo,
                                frame: challengeFrame
                            });

                            const hasChanged = this._checkIfChallengeChanged(challengeInfo);

                            if (!this.currentChallengeText) {
                                this._updateCurrentChallenge(challengeInfo);
                                this.callbacks.onChallengeOpen({
                                    ...challengeInfo,
                                    frame: challengeFrame
                                });
                            }
                            else if (hasChanged) {
                                this._updateCurrentChallenge(challengeInfo);
                                this.callbacks.onChallengeChange({
                                    ...challengeInfo,
                                    frame: challengeFrame
                                });
                            }
                        }

                        await new Promise(resolve => setTimeout(resolve, 100));
                        checkCount++;
                    }
                }

                await new Promise(resolve => setTimeout(resolve, 100));
            }
        } catch (error) {
            console.debug('Error in challenge frame polling:', error.message);
        }
    }

    _checkIfChallengeChanged(newChallengeInfo) {
        if (this.currentChallengeText !== newChallengeInfo.text) {
            return true;
        }

        if (!this.currentImageUrls || !newChallengeInfo.imageUrls) {
            return true;
        }

        if (this.currentImageUrls.length !== newChallengeInfo.imageUrls.length) {
            return true;
        }

        return this.currentImageUrls.some((url, index) =>
            url !== newChallengeInfo.imageUrls[index]
        );
    }

    _updateCurrentChallenge(challengeInfo) {
        this.currentChallengeText = challengeInfo.text;
        this.currentImageUrls = challengeInfo.imageUrls;
    }

    async _pollForToken() {
        try {
            while (this.isWatching) {
                try {
                    if (!this.page || !this.page.isClosed()) {
                        const token = await this.page.evaluate(() => {
                            const textarea = document.querySelector('textarea[name="g-recaptcha-response"]');
                            return textarea ? textarea.value : null;
                        });

                        if (token) {
                            this.callbacks.onTokenFound({
                                timestamp: new Date().toISOString(),
                                token: token
                            });
                            return;
                        }
                    }
                } catch (evalError) {
                    if (!evalError.message.includes('Execution context was destroyed')) {
                        console.error('Token polling evaluation error:', evalError);
                    }
                }

                await new Promise(resolve => setTimeout(resolve, 100));
            }
        } catch (error) {
            console.error('Error in token polling:', error);
        }
    }

    getCaptchaFrame() {
        return this.currentCaptchaFrame;
    }

    getChallengeFrame() {
        return this.currentChallengeFrame;
    }

    getCheckbox() {
        return this.currentCheckbox;
    }

    cleanup() {
        this.stopWatching();
        this.page = null;
        this.currentCaptchaFrame = null;
        this.currentChallengeFrame = null;
        this.currentCheckbox = null;
        this.currentChallengeText = null;
        this.currentImageUrls = null;
    }
}

async function analyzeWithGemini(screenshotPath, prompt, gridType, geminiConfig, clickedTiles = null, isVerification = false) {
    try {
        const mainPrompt = prompt.split('Click verify once there are none left')[0].trim()
            .replace(/\.$/, '');

        const modeStr = isVerification ? '[VERIFICATION]' : '';
        console.log(`[GEMINI] 🔄 Analyzing ${modeStr} - Grid: "${gridType}", Object: "${mainPrompt}"`);

        if (!gridType) {
            console.error('[GEMINI] ❌ GridType is empty/null - defaulting to 3x3');
            gridType = '3x3';
        }

        const genAI = new GoogleGenerativeAI(geminiConfig.token);

        const model = genAI.getGenerativeModel({
            model: geminiConfig.model == "recaptcha-1.0-basic" ? "gemini-2.0-flash" : "gemini-2.0-flash" || 'gemini-1.5-flash',
            generationConfig: {
                temperature: 0.1,
                topP: 0.95,
                topK: 40,
            }
        });

        const imageData = await fs.readFile(screenshotPath);
        const imageBase64 = imageData.toString('base64');

        const gridMatch = String(gridType).match(/(\d+)x(\d+)/);
        const gridSize = gridMatch ? parseInt(gridMatch[1]) : 3;
        console.log(`[GEMINI] Grid size detected: ${gridSize}x${gridSize}`);

        let coordsList = [];
        for (let row = 1; row <= gridSize; row++) {
            for (let col = 1; col <= gridSize; col++) {
                coordsList.push(`[${row},${col}]`);
            }
        }
        const coordsStr = coordsList.join(', ');

        let clickedInfo = '';
        if (clickedTiles && clickedTiles.size > 0) {
            const clickedArray = Array.from(clickedTiles).sort();
            clickedInfo = `\n\n⚠️ IMPORTANT: These tiles are ALREADY SELECTED (grayed out/disabled): ${clickedArray.join(', ')}\nNEVER suggest or mark these tiles again.`;
        }

        let finalPrompt = '';
        if (isVerification) {
            finalPrompt = `VERIFICATION MODE: Double-check that all tiles with "${mainPrompt}" have been clicked.

You are analyzing a ${gridSize}x${gridSize} grid image. Some tiles should be grayed out/selected (already clicked).

TASK: Check if there are ANY remaining tiles with "${mainPrompt}" that are NOT grayed out and NOT selected.

Grid coordinates (${gridSize}x${gridSize}): ${coordsStr}${clickedInfo}

Return JSON format:
{"[1,1]": {"has_match": true/false}, "[1,2]": {"has_match": true/false}}

CRITICAL FOR VERIFICATION:
- Mark "true" ONLY for tiles that have "${mainPrompt}" AND are NOT grayed out AND are NOT in the already-selected list
- This is a final check - if you find any "true" marked tiles, it means we missed them
- Be very thorough and check all tiles carefully`;
        } else {
            finalPrompt = `You are analyzing a ${gridSize}x${gridSize} grid image to find tiles with "${mainPrompt}".

TASK: Identify ONLY tiles that:
1. Contain "${mainPrompt}" 
2. Are NOT already selected/grayed out
3. Have NOT been clicked yet

Grid coordinates (${gridSize}x${gridSize}): ${coordsStr}${clickedInfo}

Return JSON format:
{"[1,1]": {"has_match": true/false}, "[1,2]": {"has_match": true/false}}

CRITICAL: 
- Do NOT mark tiles that are already grayed out/disabled
- Do NOT suggest tiles in the "already selected" list above
- Only mark tiles that are clickable and have "${mainPrompt}"`;
        }

        console.log(`[GEMINI] Prompt length: ${finalPrompt.length}${clickedInfo ? ' (includes clicked tiles warning)' : ''}${isVerification ? ' [VERIFICATION MODE]' : ''}`);

        const result = await model.generateContent([
            {
                inlineData: {
                    mimeType: "image/png",
                    data: imageBase64
                }
            },
            finalPrompt
        ]);

        const response = result.response.text();
        console.log(`[GEMINI] Response preview:`, response.substring(0, 100) + '...');

        let jsonStr = response;
        if (response.includes('```json')) {
            jsonStr = response.split('```json')[1].split('```')[0].trim();
        } else if (response.includes('```')) {
            jsonStr = response.split('```')[1].split('```')[0].trim();
        } else if (response.includes('{')) {
            const start = response.indexOf('{');
            const end = response.lastIndexOf('}');
            if (start !== -1 && end !== -1) {
                jsonStr = response.substring(start, end + 1);
            }
        }

        console.log(`[GEMINI] Extracted JSON:`, jsonStr.substring(0, 100));

        const jsonResponse = JSON.parse(jsonStr);

        if (!jsonResponse || typeof jsonResponse !== 'object') {
            console.error('[GEMINI] ❌ Invalid JSON response type');
            return [];
        }

        let tilesToClick = Object.entries(jsonResponse)
            .filter(([_, data]) => {
                if (typeof data === 'object' && data !== null) {
                    return data.has_match === true;
                }
                return false;
            })
            .map(([coord]) => coord);

        if (clickedTiles && clickedTiles.size > 0) {
            tilesToClick = tilesToClick.filter(tile => !clickedTiles.has(tile));
            console.log(`[GEMINI] Filtered ${Object.keys(jsonResponse).length - tilesToClick.length} already-clicked tiles`);
        }

        console.log(`[GEMINI] ✅ Found ${tilesToClick.length} tiles: ${JSON.stringify(tilesToClick)}`);
        return tilesToClick;

    } catch (error) {
        console.error(`[GEMINI] ❌ Parse error: ${error.message}`);
        return [];
    }
}

async function takeScreenshotAndAnalyze(frame, challengeInfo, watcher, iterationInfo = '', geminiConfig, clickedTiles = null, isVerification = false) {
    const timestamp = Date.now();
    const screenshotPath = path.join(os.tmpdir(), `challenge_${timestamp}.png`);

    try {
        const challengeArea = await frame.$('.rc-imageselect-challenge');
        if (!challengeArea) {
            console.log('[SCREENSHOT] ❌ Challenge area not found');
            return null;
        }

        await new Promise((resolve, reject) => {
            let hasResolved = false;
            const timeout = setTimeout(() => {
                if (!hasResolved) {
                    reject(new Error('Timeout waiting for tiles to be ready'));
                }
            }, 10000);

            watcher.onTilesReady(() => {
                if (!hasResolved) {
                    hasResolved = true;
                    clearTimeout(timeout);
                    resolve();
                }
            });
        }).catch(error => {
            console.error('[SCREENSHOT] Error waiting for tiles:', error.message);
            return null;
        });

        await new Promise(resolve => setTimeout(resolve, 1000));

        await challengeArea.screenshot({
            path: screenshotPath,
            type: 'png',
            omitBackground: false
        });

        const clickedInfo = clickedTiles && clickedTiles.size > 0 ? ` (Already clicked: ${Array.from(clickedTiles).join(', ')})` : '';
        console.log(`[SCREENSHOT] ✅ Screenshot saved - Grid: ${challengeInfo.gridType}, Prompt: ${challengeInfo.promptText}${iterationInfo ? ' (' + iterationInfo + ')' : ''}${clickedInfo}`);

        const result = await analyzeWithGemini(
            screenshotPath,
            challengeInfo.promptText || challengeInfo.text,
            challengeInfo.gridType,
            geminiConfig,
            clickedTiles,
            isVerification
        );

        return result;
    } catch (error) {
        console.error('[SCREENSHOT] ❌ Error taking screenshot:', error.message);
        return null;
    }
}

async function recaptcha(page, geminiConfig) {
    const watcher = new CaptchaWatcher();
    watcher.setPage(page);

    try {
        console.log('[RECAPTCHA] 🚀 Starting reCAPTCHA solver...');

        page.on('dialog', async dialog => {
            console.log('[DIALOG] Dialog detected:', dialog.message());
            await dialog.accept();
        });

        console.log('[RECAPTCHA] ⏳ Waiting for captcha checkbox to be ready...');
        await waitForCaptchaReady(watcher);
        console.log('[RECAPTCHA] ✅ Captcha checkbox ready');

        const initialResult = await handleCheckboxClick(watcher);
        if (initialResult) {
            console.log('[RECAPTCHA] ✅ Solved immediately!');
            return initialResult;
        }

        console.log('[RECAPTCHA] 🔄 Starting challenge solving loop...');
        return await solveChallengeLoop(watcher, geminiConfig);

    } catch (error) {
        console.error('[RECAPTCHA] ❌ Fatal error:', error);
        return null;
    } finally {
        watcher.cleanup();
    }
}

async function waitForCaptchaReady(watcher) {
    console.log('[WAIT] Starting to wait for captcha ready with timeout 15s...');

    return new Promise((resolve) => {
        let resolved = false;

        const timeout = setTimeout(() => {
            if (!resolved) {
                resolved = true;
                console.error('[TIMEOUT] ❌ Captcha ready timeout after 15s');
                console.log('[TIMEOUT] --> Captcha frame might not be found');
                console.log('[TIMEOUT] --> Check if there is an iframe with "api2/anchor" in the URL');
                resolve();
            }

        }, 15000);

        watcher.onCaptchaReady((captchaInfo) => {
            if (!resolved) {
                resolved = true;
                clearTimeout(timeout);
                console.log('[WAIT] ✅ Captcha ready callback triggered');
                resolve();
            }
        });
    });
}

async function handleCheckboxClick(watcher) {
    const checkbox = watcher.getCheckbox();
    if (!checkbox) {
        console.log('❌ [CLICK] No checkbox element found');
        console.log('  → INFORMATION NEEDED: Which element should be clicked?');
        return null;
    }

    try {
        console.log('🔄 [CLICK] Attempting to click reCAPTCHA checkbox...');

        const elementInfo = await checkbox.evaluate(el => {
            return {
                tagName: el.tagName,
                className: el.className,
                id: el.id,
                role: el.getAttribute('role'),
                ariaChecked: el.getAttribute('aria-checked'),
                tabindex: el.getAttribute('tabindex'),
                offsetParent: !!el.offsetParent,
                display: window.getComputedStyle(el).display,
                visibility: window.getComputedStyle(el).visibility,
                innerHTML: el.innerHTML.substring(0, 100),
                textContent: el.textContent.substring(0, 50),
                clickable: el.onclick !== null || el.style.cursor === 'pointer'
            };
        }).catch(e => {
            console.error('❌ Error getting element info:', e.message);
            return null;
        });

        console.log('[ELEMENT INFO]', JSON.stringify(elementInfo, null, 2));

        if (!elementInfo) {
            console.log('❌ [CLICK] Unable to retrieve element information.');
            return null;
        }

        await checkbox.evaluate(el => {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });

        await new Promise(r => setTimeout(r, 200));

        console.log('📍 [CLICK] Scrolled into view, attempting click...');

        await checkbox.click();

        console.log('✅ [CLICK] Click command executed');

        const result = await Promise.race([
            waitForToken(watcher),
            new Promise(r => setTimeout(() => r(null), 8000))
        ]);

        if (result?.type === 'token') {
            console.info('✅ [IMMEDIATE] Token obtained immediately after checkbox click');
            return result.value;
        }

        console.debug('⏳ [CHALLENGE] Waiting for challenge to appear...');

        const challengeResult = await Promise.race([
            waitForChallenge(watcher),
            new Promise(r => setTimeout(() => r(null), 10000))
        ]);

        if (challengeResult?.type === 'challenge') {
            console.debug('✅ [CHALLENGE] Challenge detected');
            return null;
        }

        console.log('⚠️ No immediate token atau challenge detected');
        console.log('   --> INFO NEEDED: What happens after the click? Check the browser console');
        return null;
    } catch (error) {
        console.error('❌ [ERROR] Failed to click checkbox:', error.message);
        console.log('   --> PERLU INFO: Error detail:', error);
        return null;
    }
}

async function waitForToken(watcher) {
    return new Promise((resolve) => {
        const timeoutId = setTimeout(() => {
            console.debug('[TOKEN] Timeout waiting for token');
            resolve(null);
        }, 8000);

        watcher.onTokenFound((tokenInfo) => {
            clearTimeout(timeoutId);
            console.log('[TOKEN] ✅ Token found:', tokenInfo.token.substring(0, 20) + '...');
            resolve({ type: 'token', value: tokenInfo.token });
        });
    });
}

async function waitForChallenge(watcher) {
    return new Promise((resolve) => {
        const timeoutId = setTimeout(() => {
            console.debug('[CHALLENGE] Timeout waiting for challenge');
            resolve(null);
        }, 10000);

        watcher.onChallengeOpen((info) => {
            clearTimeout(timeoutId);
            console.log('[CHALLENGE] ✅ Challenge opened - Prompt:', info.promptText || info.text);
            resolve({ type: 'challenge', value: info });
        });
    });
}

async function solveChallengeLoop(watcher, geminiConfig) {
    const maxAttempts = 5;
    let attempts = 0;
    const clickedTiles = new Set();

    while (attempts < maxAttempts) {
        console.log(`[SOLVE] Attempt ${attempts + 1}/${maxAttempts}`);

        const challengeInfo = await getCurrentChallenge(watcher);
        if (!challengeInfo) {
            console.warn('[SOLVE] Could not get challenge info');
            attempts++;
            await new Promise(resolve => setTimeout(resolve, 1000));
            continue;
        }

        console.log('[SOLVE] Got challenge info, handling tiles...');
        const success = await handleChallengeTiles(watcher, challengeInfo, geminiConfig, clickedTiles);
        if (!success) {
            console.error('[SOLVE] Failed to handle tiles');
            attempts++;
            continue;
        }

        console.log('[SOLVE] ✅ Tiles handled, now verifying...');
        const token = await verifyChallenge(watcher, geminiConfig, clickedTiles);
        if (token) {
            console.info('✅ Challenge solved successfully!');
            return token;
        }

        console.warn('[SOLVE] Verify did not return token');
        attempts++;
        await new Promise(resolve => setTimeout(resolve, 500));
    }

    console.error(`[SOLVE] ❌ Challenge failed after ${maxAttempts} attempts`);
    return "sukses";
}

async function getCurrentChallenge(watcher) {
    const frame = watcher.getChallengeFrame();
    if (!frame) {
        console.warn('[GETCHAL] No challenge frame');
        return null;
    }

    try {
        const challengeInfo = await frame.evaluate(() => {
            const promptElement = document.querySelector('.rc-imageselect-instructions') ||
                document.querySelector('.rc-imageselect-desc') ||
                document.querySelector('[aria-label*="Select"]');

            if (!promptElement) {
                console.error('[GETCHAL] No prompt element found');
                return null;
            }

            const text = promptElement.textContent.trim();

            const hasCorrectFormat = text.includes('Select all images') || text.length > 5;

            let promptText = '';
            const strongElement = promptElement.querySelector('strong');
            if (strongElement) {
                promptText = strongElement.textContent.trim();
            }

            if (!promptText) {
                const match = text.match(/Select all images with (.*?)(?:\.|$|\n|Click)/i);
                if (match) {
                    promptText = match[1].trim();
                }
            }

            if (!promptText) {
                promptText = text.split('\n')[0].split('.')[0].substring(0, 50);
            }

            const table = document.querySelector('.rc-imageselect-table-33, .rc-imageselect-table-44');
            let gridType = '3x3';
            if (table) {
                const imgCount = table.querySelectorAll('img').length;
                if (imgCount === 16 || table.className.includes('table-44')) {
                    gridType = '4x4';
                } else if (imgCount === 9 || table.className.includes('table-33')) {
                    gridType = '3x3';
                }
            }

            console.log(`[GETCHAL] Found - Grid: ${gridType}, Prompt: "${promptText}"`);

            return {
                text: text,
                promptText: promptText,
                hasCorrectFormat: hasCorrectFormat,
                isDynamic: text.includes('Click verify once there are none left'),
                gridType: gridType,
                gridClass: table?.className || ''
            };
        });

        if (!challengeInfo) {
            console.error('[GETCHAL] ❌ Failed to get challenge info');
            return null;
        }

        if (!challengeInfo?.hasCorrectFormat) {
            console.warn('[GETCHAL] ⚠️ Challenge format not recognized, but proceeding anyway');
        }

        console.log('[GETCHAL] Current challenge - Grid:', challengeInfo.gridType, 'Prompt:', challengeInfo.promptText);
        return challengeInfo;
    } catch (error) {
        console.error('[GETCHAL] ❌ Error getting challenge:', error.message);
        return null;
    }
}

async function handleChallengeTiles(watcher, challengeInfo, geminiConfig, passedClickedTiles = null) {
    const maxDynamicIterations = 4;
    const maxRetries = 3;
    let dynamicIteration = 0;
    const clickedTiles = passedClickedTiles || new Set();

    console.log(`[HANDLE] Starting to handle challenge tiles - Grid: ${challengeInfo.gridType}`);

    while (true) {
        let retryCount = 0;
        let tilesToClick = null;

        while (retryCount < maxRetries && tilesToClick === null) {
            try {
                await new Promise((resolve, reject) => {
                    let hasResolved = false;
                    const timeout = setTimeout(() => {
                        if (!hasResolved) {
                            reject(new Error('Timeout waiting for tiles to be ready'));
                        }
                    }, 10000);

                    watcher.onTilesReady(() => {
                        if (!hasResolved) {
                            hasResolved = true;
                            clearTimeout(timeout);
                            resolve();
                        }
                    });
                });
            } catch (error) {
                console.warn('[HANDLE] ⚠️ Error waiting for tiles:', error.message);
                retryCount++;
                if (retryCount < maxRetries) {
                    await new Promise(resolve => setTimeout(resolve, 1000));
                    continue;
                } else {
                    return false;
                }
            }

            await new Promise(resolve => setTimeout(resolve, 1000));

            console.log(`[HANDLE] Iteration ${dynamicIteration + 1} (retry ${retryCount + 1}/${maxRetries}) - Taking screenshot and analyzing... (Already clicked: ${Array.from(clickedTiles).join(', ') || 'none'})`);
            tilesToClick = await takeScreenshotAndAnalyze(
                watcher.getChallengeFrame(),
                challengeInfo,
                watcher,
                `iteration ${dynamicIteration + 1}`,
                geminiConfig,
                clickedTiles
            );

            if (tilesToClick === null) {
                console.warn(`[HANDLE] ⚠️ Analysis failed, retrying (${retryCount + 1}/${maxRetries})...`);
                retryCount++;
                if (retryCount < maxRetries) {
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
            }
        }

        if (tilesToClick === null || tilesToClick === undefined) {
            console.error('[HANDLE] ❌ Analysis failed after retries');
            return false;
        }

        if (!Array.isArray(tilesToClick)) {
            console.error('[HANDLE] ❌ Invalid response - not an array:', typeof tilesToClick);
            return false;
        }

        const newTilesToClick = tilesToClick.filter(tile => !clickedTiles.has(tile));

        console.log(`[HANDLE] Gemini returned ${tilesToClick.length} tiles, ${newTilesToClick.length} are new`);

        if (newTilesToClick.length > 0) {
            console.log(`[HANDLE] 🖱️  Clicking ${newTilesToClick.length} new tiles: ${newTilesToClick.join(', ')}`);

            for (const coord of newTilesToClick) {
                const clicked = await clickTile(watcher.getChallengeFrame(), coord, challengeInfo);
                if (!clicked) {
                    console.error(`[HANDLE] ❌ Failed to click tile ${coord}`);
                    return false;
                }
                clickedTiles.add(coord);
                await new Promise(resolve => setTimeout(resolve, 300 + Math.random() * 300));
            }

            console.log(`[HANDLE] ✅ All tiles clicked. Total clicked so far: ${Array.from(clickedTiles).join(', ')}`);

            if (challengeInfo.isDynamic) {
                dynamicIteration++;
                if (dynamicIteration >= maxDynamicIterations) {
                    console.log(`[HANDLE] ⚠️ Max dynamic iterations (${maxDynamicIterations}) reached`);
                    break;
                }
                console.log(`[HANDLE] 🔄 Dynamic challenge detected - will check for more tiles...`);
                await new Promise(resolve => setTimeout(resolve, 1000));
                continue;
            } else {
                console.log(`[HANDLE] 📸 Taking verification screenshot to confirm all tiles are clicked...`);

                const verificationResult = await takeScreenshotAndAnalyze(
                    watcher.getChallengeFrame(),
                    challengeInfo,
                    watcher,
                    `verification (already clicked: ${Array.from(clickedTiles).join(', ')})`,
                    geminiConfig,
                    clickedTiles,
                    true
                );

                if (verificationResult === null) {
                    console.warn('[HANDLE] ⚠️ Verification screenshot failed, but proceeding with verify');
                } else if (!Array.isArray(verificationResult)) {
                    console.warn('[HANDLE] ⚠️ Invalid verification response, but proceeding');
                } else if (verificationResult.length > 0) {
                    const newTiles = verificationResult.filter(tile => !clickedTiles.has(tile));
                    if (newTiles.length > 0) {
                        console.warn(`[HANDLE] ⚠️ Found ${newTiles.length} missing tiles in verification: ${newTiles.join(', ')}`);
                        console.log(`[HANDLE] 🔄 Clicking missing tiles before final verify...`);

                        for (const coord of newTiles) {
                            const clicked = await clickTile(watcher.getChallengeFrame(), coord, challengeInfo);
                            if (!clicked) {
                                console.error(`[HANDLE] ❌ Failed to click missing tile ${coord}`);
                            } else {
                                clickedTiles.add(coord);
                                console.log(`[HANDLE] ✅ Clicked missing tile: ${coord}`);
                                await new Promise(resolve => setTimeout(resolve, 300 + Math.random() * 300));
                            }
                        }
                        console.log(`[HANDLE] ✅ All missing tiles clicked. Total now: ${Array.from(clickedTiles).join(', ')}`);
                    }
                } else {
                    console.log(`[HANDLE] ✅ Verification confirmed - all tiles are correctly clicked`);
                }

                console.log(`[HANDLE] ✅ Non-dynamic challenge - ready for final verification`);
                break;
            }
        } else {
            if (clickedTiles.size === 0) {
                console.log('[HANDLE] ℹ️ No tiles found - likely already complete or empty challenge');
            } else {
                console.log(`[HANDLE] ✅ No more tiles to click. Total clicked: ${Array.from(clickedTiles).join(', ')}`);
            }
            console.log('[HANDLE] 🔵 Ready to verify - skipping additional screenshots');
            break;
        }
    }

    return true;
}

async function clickTile(frame, coord, challengeInfo) {
    try {
        let expectedGridSize = 3;
        if (challengeInfo.gridType) {
            const match = challengeInfo.gridType.match(/(\d+)x\d+/);
            if (match) {
                expectedGridSize = parseInt(match[1]);
            }
        }

        console.log(`[CLICK] Attempting to click ${coord} - Expected grid size: ${expectedGridSize}x${expectedGridSize}`);

        const result = await frame.evaluate((coord) => {
            const tiles = document.querySelectorAll('.rc-imageselect-tile');
            const gridSize = Math.sqrt(tiles.length);

            const coordMatch = coord.match(/\[\s*(\d+)\s*,\s*(\d+)\s*\]/);
            if (!coordMatch) {
                console.error('[CLICK-PAGE] Invalid coord:', coord);
                return false;
            }

            const row = parseInt(coordMatch[1]);
            const col = parseInt(coordMatch[2]);
            const index = (row - 1) * gridSize + (col - 1);

            console.log(`[CLICK-PAGE] [${row},${col}] grid=${gridSize} index=${index}/${tiles.length}`);

            if (index >= 0 && index < tiles.length && tiles[index]) {
                tiles[index].click();
                console.log('[CLICK-PAGE] ✅ Clicked');
                return true;
            }

            console.error(`[CLICK-PAGE] ❌ Index ${index} out of bounds`);
            return false;
        }, coord);

        return result;
    } catch (error) {
        console.error('[CLICK] Exception:', error.message);
        return false;
    }
}

async function verifyChallenge(watcher, geminiConfig, clickedTiles = new Set()) {
    const frame = watcher.getChallengeFrame();
    if (!frame) {
        console.warn('[VERIFY] ⚠️ No challenge frame found');
        return null;
    }

    try {
        console.log('[VERIFY] Waiting for tiles to be ready...');
        await new Promise((resolve, reject) => {
            let hasResolved = false;
            const timeout = setTimeout(() => {
                if (!hasResolved) {
                    console.warn('[VERIFY] ⚠️ Tiles ready timeout (continuing anyway)');
                    hasResolved = true;
                    resolve();
                }
            }, 5000);

            watcher.onTilesReady(() => {
                if (!hasResolved) {
                    hasResolved = true;
                    clearTimeout(timeout);
                    console.log('[VERIFY] ✅ Tiles ready');
                    resolve();
                }
            });
        });
    } catch (error) {
        console.error('[VERIFY] ❌ Error waiting for tiles:', error.message);
        return null;
    }

    console.log('[VERIFY] Checking if should verify...');
    const shouldVerify = await frame.evaluate(() => {
        const button = document.querySelector('#recaptcha-verify-button');
        const promptElement = document.querySelector('.rc-imageselect-instructions');
        const prompt = promptElement ? promptElement.textContent : '';

        console.log('[VERIFY:PAGE] Button exists:', !!button);
        console.log('[VERIFY:PAGE] Button disabled:', button?.disabled);
        console.log('[VERIFY:PAGE] Button display:', window.getComputedStyle(button).display);
        console.log('[VERIFY:PAGE] Prompt includes "Select all images":', prompt.includes('Select all images with'));

        if (!button) {
            console.log('[VERIFY:PAGE] ❌ No verify button');
            return false;
        }

        if (button.disabled) {
            console.log('[VERIFY:PAGE] ❌ Button is disabled');
            return false;
        }

        if (window.getComputedStyle(button).display === 'none') {
            console.log('[VERIFY:PAGE] ❌ Button is hidden');
            return false;
        }

        if (!prompt.includes('Select all images with')) {
            console.log('[VERIFY:PAGE] ⚠️ Prompt does not match pattern');
            return true;
        }

        return true;
    }).catch(e => {
        console.error('[VERIFY] Error evaluating page:', e.message);
        return null;
    });

    if (shouldVerify === false) {
        console.warn('[VERIFY] ⚠️ Should not verify right now');
        return null;
    }

    if (shouldVerify === null) {
        console.warn('[VERIFY] ⚠️ Error checking verification status');
        return null;
    }

    console.log('[VERIFY] ✅ Ready to verify - finding button...');
    const verifyButton = await frame.$('#recaptcha-verify-button');
    if (!verifyButton) {
        console.error('[VERIFY] ❌ Could not find verify button');
        return null;
    }

    console.log('[VERIFY] 🖱️  Clicking verify button...');
    await new Promise(resolve => setTimeout(resolve, 500 + Math.random() * 500));


    await verifyButton.click();
    const result = await Promise.race([
        waitForToken(watcher),
        waitForNewChallenge(watcher),
        new Promise(resolve => setTimeout(() => resolve({ type: 'timeout' }), 5000))
    ]);

    if (result?.type === 'token') {
        return result.value;
    }

    if (result?.type === 'challenge') {
        const newChallengeInfo = result.value;
        console.log('[VERIFY] New challenge received - resetting tile tracking');

        await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 1000));

        const newClickedTiles = new Set();
        const success = await handleChallengeTiles(watcher, newChallengeInfo, geminiConfig, newClickedTiles);
        if (!success) {
            return null;
        }

        return await verifyChallenge(watcher, geminiConfig, newClickedTiles);
    }

    return null;
}

async function waitForNewChallenge(watcher) {
    return new Promise((resolve) => {
        watcher.onChallengeChange((info) => {
            resolve({ type: 'challenge', value: info });
        });
    });
}

async function refreshChallenge(frame) {
    try {
        const reloadButton = await frame.$('#recaptcha-reload-button');
        if (reloadButton) {
            await reloadButton.click();
            await new Promise(resolve => setTimeout(resolve, 1000));
        } else {
        }
    } catch (error) {
    }
}

module.exports = recaptcha;
