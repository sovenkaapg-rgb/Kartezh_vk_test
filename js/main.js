import { API_URL, DOM, tg, playerProfile, isDrawing, setPlayerProfile, setUser, setAuthToken, apiFetch } from './config.js';
import { checkCooldownStatus } from './cards.js';
import { renderDeckGrid } from './deck.js';
import { initPackSystem } from './packs.js';
import { initMinigame } from './minigame.js';
import { rarityClassOf } from './rarity.js';
import { checkLoyaltyPrompt } from './loyalty.js';

function say(text) {
    if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = text;
}

// === VK ЛАУНЧ-ПАРАМЕТРЫ ===
let vkLaunchParams = null;
let vkUser = null;

async function startApp() {
    // 1. Инициализация VK Bridge
    if (window.vkBridge) {
        try {
            await window.vkBridge.send('VKWebAppInit');
        } catch (e) {
            console.error('VKWebAppInit:', e);
        }
    }
         // Запрашиваем разрешение на уведомления (только VK)
    if (window.vkBridge) {
        try { await requestNotificationPermission(); } catch (_) {}
    }
    // 2. Получаем launch params (нужны для подписи на сервере) и юзера
    if (window.vkBridge) {
        try {
            vkLaunchParams = await window.vkBridge.send('VKWebAppGetLaunchParams');
        } catch (e) {
            console.warn('VKWebAppGetLaunchParams:', e);
        }
        try {
            vkUser = await window.vkBridge.send('VKWebAppGetUserInfo');
        } catch (e) {
            console.warn('VKWebAppGetUserInfo:', e);
        }
    }

    // 3. Если есть VK — пытаемся войти по VK
    if (vkLaunchParams && vkLaunchParams.vk_user_id) {
        const ok = await loginWithVkId();
        if (ok) return;   // уже залогинен, ничего не показываем
    }

    // 4. Фоллбэк: сохранённый ник (для браузера/теста)
    const saved = localStorage.getItem("saved_game_username");
    if (saved) {
        await loginWithNickname(saved);
    } else {
        document.getElementById('auth-overlay')?.style.setProperty('display', 'flex', 'important');
        // В VK-режиме подменим текст на форме, чтобы объяснить перенос
        const subtitle = document.querySelector('.auth-subtitle');
        if (subtitle) {
            subtitle.textContent = 'Вход по VK ID не удался. Введи ник из Telegram-версии, чтобы перенести прогресс.';
        }
    }
}
async function requestNotificationPermission() {
    if (!window.vkBridge) return;
    // Если уже разрешено в launch params — не спрашиваем
    if (vkLaunchParams && String(vkLaunchParams.vk_are_notifications_enabled) === '1') return;
    try {
        await window.vkBridge.send('VKWebAppAllowNotifications');
        console.log('[vk] notifications allowed');
    } catch (e) {
        console.warn('[vk] notifications denied', e);
    }
}
// === ВХОД ЧЕРЕЗ VK ===
async function loginWithVkId() {
    if (!vkLaunchParams) return false;
    const username = vkUser ? `vk_${vkUser.id}` : `vk_${vkLaunchParams.vk_user_id}`;
    try {
        const response = await fetch(`${API_URL}/api/auth/vk`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                launch_params: vkLaunchParams,
                username: username,
            })
        });
        if (!response.ok) {
            const err = await response.json().catch(() => ({}));
            console.error('auth/vk:', err);
            say(err.detail || 'Не удалось войти через VK.');
            return false;
        }
        const data = await response.json();
        await finishLogin(data);
        // После VK-входа спрашиваем про перенос, если аккаунт "пустой"
        maybeOfferLinkTG(data.player);
        return true;
    } catch (e) {
        console.error('loginWithVkId:', e);
        say("Сервер отключился)");
        return false;
    }
}

// === ПРЕДЛОЖЕНИЕ ПЕРЕНОСА ===
function maybeOfferLinkTG(player) {
    // Показываем, если у игрока мало прогресса и он ещё не линковался
    const isFresh = !player.linked_tg_id &&
                    (player.points || 0) === 0 &&
                    (player.affinity || 0) === 0;
    if (!isFresh) return;

    // Создаём мини-модалку поверх всего
    const modal = document.createElement('div');
    modal.id = 'link-tg-modal';
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(0,0,0,0.85);
        display: flex; align-items: center; justify-content: center;
        z-index: 1000000; padding: 20px; box-sizing: border-box;
    `;
    modal.innerHTML = `
        <div style="background: #1a1a2e; border: 1px solid #333;
                    border-radius: 16px; padding: 24px; max-width: 360px; width: 100%;
                    color: #fff; font-family: inherit;">
            <h3 style="margin: 0 0 12px; color: #ffb800;">Перенести прогресс?</h3>
            <p style="margin: 0 0 16px; font-size: 14px; color: #ccc; line-height: 1.4;">
                Если ты уже играл в Telegram-версии — введи свой ник оттуда.
                Все карты, монеты и редкости переедут сюда.
            </p>
            <input id="link-tg-input" type="text" placeholder="ник из TG-версии"
                   autocomplete="off"
                   style="width: 100%; box-sizing: border-box; padding: 12px;
                          border-radius: 8px; border: 1px solid #444;
                          background: #0f0f1a; color: #fff; font-size: 16px; margin-bottom: 12px;">
            <div style="display: flex; gap: 8px;">
                <button id="link-tg-skip"
                        style="flex: 1; padding: 12px; border-radius: 8px; border: 1px solid #444;
                               background: transparent; color: #aaa; font-weight: bold; cursor: pointer;">
                    Пропустить
                </button>
                <button id="link-tg-submit"
                        style="flex: 1; padding: 12px; border-radius: 8px; border: none;
                               background: #ffb800; color: #000; font-weight: bold; cursor: pointer;">
                    Перенести
                </button>
            </div>
            <div id="link-tg-error" style="color: #ff6b6b; font-size: 13px; margin-top: 10px; min-height: 16px;"></div>
        </div>
    `;
    document.body.appendChild(modal);

    modal.querySelector('#link-tg-skip').onclick = () => modal.remove();

    modal.querySelector('#link-tg-submit').onclick = async () => {
        const input = modal.querySelector('#link-tg-input');
        const errEl = modal.querySelector('#link-tg-error');
        const btn = modal.querySelector('#link-tg-submit');
        const name = input.value.trim().replace('@', '');
        if (!name) { errEl.textContent = 'Введи ник'; return; }

        btn.disabled = true;
        btn.textContent = 'Переношу...';
        errEl.textContent = '';

        try {
            const res = await apiFetch('/api/auth/link-telegram', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: name })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                errEl.textContent = data.detail || 'Не удалось перенести';
                btn.disabled = false;
                btn.textContent = 'Перенести';
                return;
            }
            // Обновляем локальное состояние
            setAuthToken(data.token);
            setPlayerProfile(data.player);
            setUser({ id: data.player.user_id, username: data.player.username });
            updateUI();
            modal.remove();
            // Перезапускаем UI — таймер, колода, пэки
            startCooldownTimer();
            if (data.pending_card) handlePendingCard(data.pending_card);
            say("Прогресс перенесён! Добро пожаловать.");
        } catch (e) {
            console.error(e);
            errEl.textContent = 'Сервер недоступен';
            btn.disabled = false;
            btn.textContent = 'Перенести';
        }
    };
}

// === СТАРЫЙ ВХОД ПО НИКУ (для браузера/отладки) ===
async function loginWithNickname(usernameStr) {
    try {
        const response = await fetch(`${API_URL}/api/auth/simple`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: usernameStr })
        });
        if (!response.ok) {
            const err = await response.json().catch(() => ({}));
            say(`Ты вообще кто? ${err.detail || "Попробуй другой никнейм."}`);
            localStorage.removeItem("saved_game_username");
            if (DOM.authOverlay) DOM.authOverlay.style.display = 'flex';
            return;
        }
        const data = await response.json();
        localStorage.setItem("saved_game_username", data.player.username);
        await finishLogin(data);
    } catch (e) {
        say("Назови хотя бы имя...");
    }
}

// === ВСЁ ОСТАЛЬНОЕ (updateUI, timer, finishLogin, handlePendingCard, setupEventListeners, initParallax) — БЕЗ ИЗМЕНЕНИЙ ===

async function loginWithTelegram() {
    try {
        const response = await fetch(`${API_URL}/api/auth/telegram`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ init_data: tg.initData })
        });
        if (!response.ok) {
            say("Не узнаю тебя... Открой игру через бота в Telegram.");
            return;
        }
        await finishLogin(await response.json());
    } catch (e) {
        say("Сервер отключился)");
    }
}

function updateUI() {
    if (!playerProfile) return;
    if (DOM.coinBalanceEl) DOM.coinBalanceEl.textContent = playerProfile.points;
    
    if (DOM.affinityLabelEl) {
        const aff = playerProfile.affinity;
        let l = aff >= 70 ? "почти терплю" : aff >= 31 ? "ну... ладно" : "едва замечаю";
        DOM.affinityLabelEl.innerHTML = `${l} (${aff}) <div class="affinity-bar-bg"><div class="affinity-bar-fill" style="width: ${aff}%;"></div></div>`;
        DOM.affinityFillEl = document.querySelector('.affinity-bar-fill');
    }
    
    const nameEl = document.querySelector('.fixed-player-username');
    if (nameEl) nameEl.textContent = `@${playerProfile.username}`;
}

let timerState = null; 
function setTimerState(state) {
    if (timerState === state) return;
    timerState = state;
    if (state === 'ready') {
        DOM.hourglassIcon?.classList.add('timer-ended');
        say("Хм-м... Время пришло! Давай посмотрим, что тебе уготовила судьба!");
    } else {
        DOM.hourglassIcon?.classList.remove('timer-ended');
        say("Тут будут карты, когда придет время. Придется немного подождать...");
    }
}

let timerInterval = null;
let timeSkew = 0; 

async function finishLogin(data) {
    setAuthToken(data.token);
    setPlayerProfile(data.player);
    setUser({ id: data.player.user_id, username: data.player.username });

    if (data.server_time) timeSkew = data.server_time - Date.now();

    updateUI();
    startCooldownTimer();
    
    try {
        const res = await apiFetch('/api/minigame/status');
        if (res.ok) {
            const data = await res.json();
            const badge = document.getElementById('mg-attempts-badge');
            if (badge) badge.textContent = `${data.plays_left}/${data.max_plays}`;
        }
    } catch(e) {}
    
    
    setupEventListeners();
    initParallax();
    initPackSystem();
    initMinigame();
    if (data.pending_card) {
        handlePendingCard(data.pending_card);
    }
         // Проверяем опросник после входа
    setTimeout(() => checkLoyaltyPrompt(), 1500);
    if (DOM.authOverlay) DOM.authOverlay.style.display = 'none';
}

async function refreshProfile() {
    if (isDrawing.value || !playerProfile) return;
    try {
        const r = await apiFetch('/api/me');
        if (!r.ok) return;
        const data = await r.json();
        
        if (data.server_time) timeSkew = data.server_time - Date.now();
        
        setPlayerProfile(data.player);
        updateUI();

        if (data.pending_card) {
            handlePendingCard(data.pending_card);
            return;
        }

        const last = data.player.last_pack_opened;
        if (last && new Date(last).getTime() + 4 * 3600000 > (Date.now() + timeSkew)) {
            DOM.cardsDropZone.innerHTML = '';
        }
    } catch (e) {
        setTimeout(refreshProfile, 3000);
    }
}

function startCooldownTimer() {
    if (window.timerInterval) clearInterval(window.timerInterval);
    window.timerInterval = setInterval(() => {
        if (isDrawing.value) return; 
        const last = playerProfile?.last_pack_opened;
        const diff = last ? new Date(last).getTime() + 4 * 3600000 - (Date.now() + timeSkew) : 0;
        if (diff <= 0) {
            DOM.timeLeftEl.textContent = "Готово!";
            setTimerState('ready');
            checkCooldownStatus();
            return;
        }
        setTimerState('waiting');
        const h = String(Math.floor(diff / 3600000)).padStart(2, '0');
        const m = String(Math.floor((diff % 3600000) / 60000)).padStart(2, '0');
        const s = String(Math.floor((diff % 60000) / 1000)).padStart(2, '0');
        DOM.timeLeftEl.textContent = `${h}ч ${m}м ${s}с`;
    }, 1000);
}

function handlePendingCard(pendingCard) {
    isDrawing.value = true;
    DOM.cardsDropZone.innerHTML = '';
    
    const cardContainer = document.createElement('div');
    cardContainer.className = 'card-container card-zoom-and-fly flipped';
    cardContainer.style.filter = 'drop-shadow(0 25px 50px rgba(0,0,0,0.9))';
    cardContainer.innerHTML = `<div class="card-inner" style="transform: rotateY(180deg);"><div class="card-front"></div></div>`;
    document.body.appendChild(cardContainer);
    document.querySelector('.scene-dark-overlay')?.classList.add('active');
    
    // МЫ ЗАМЕНИЛИ ЭТОТ БЛОК:
    const rarityClass = rarityClassOf(pendingCard.rarity);
    
    const innerEl = cardContainer.querySelector('.card-inner');
    if (innerEl) {
        innerEl.innerHTML += `
            <div class="card-back rarity-${rarityClass}">
                <img class="card-image-bg" src="${pendingCard.image_url}">
                <div class="card-frame-border"></div>
                <div class="card-id-badge">${pendingCard.id || '?'}</div>
                <div class="card-text-plate">
                    <div class="card-title-text">${pendingCard.title}</div>
                    <div class="card-rarity-text">${pendingCard.rarity ? pendingCard.rarity.toUpperCase() : 'ОБЫЧНАЯ'}</div>
                </div>
                ${rarityClass === 'legendary' ? '<div class="legendary-glare"></div>' : ''}
            </div>`;
    }
    
    import('./swipe.js').then(m => {
        m.renderInPlaceActionButtons(pendingCard, cardContainer);
    });
} // <--- Убедитесь, что эта скобка на месте!

document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshProfile();
    checkLoyaltyPrompt(true); 
});

function setupEventListeners() {
    const deckBtn = document.querySelector('.deck-button');
    if (deckBtn) {
        deckBtn.onclick = async () => {
            if (DOM.deckScreen.style.display === 'flex') return;
            await refreshProfile();
            await renderDeckGrid();
            import('./deck.js').then(m => m.initSortButtons());
            
            DOM.deckScreen.style.display = 'flex';
            setTimeout(() => DOM.deckScreen.style.opacity = '1', 10);
        };
    }
    
    document.querySelector('.btn-close-deck').onclick = () => {
        DOM.deckScreen.style.opacity = '0';
        setTimeout(() => { DOM.deckScreen.style.display = 'none'; }, 300);
    };
    
    const dailyBtn = document.getElementById('hourglass-daily-btn');
    const badge = document.getElementById('daily-badge');
    const floatingCoins = document.getElementById('floating-coins');

    function updateDailyBadge() {
        const last = playerProfile?.last_daily_claim;
        const diff = last ? new Date(last).getTime() + 24 * 3600000 - Date.now() : 0;

        if (diff <= 0) {
            dailyBtn.classList.add('daily-ready');
            badge.style.display = 'flex';
        } else {
            dailyBtn.classList.remove('daily-ready');
            badge.style.display = 'none';
        }
    }
    
    const magicRing = document.querySelector('.magic-ring-container');
    if (magicRing) {
        magicRing.onclick = () => {
            if (isDrawing.value || document.querySelector('.card-zoom-and-fly')) return;
            
            if (DOM.cardsDropZone.querySelector('.card-container')) {
                if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = "Сначала выбери карту!";
                return;
            }

            const badge = document.getElementById('mg-attempts-badge');
            if (badge && badge.textContent.startsWith('0/')) {
                if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = "Твои силы на сегодня иссякли. Приходи завтра.";
                return;
            }

            if (window.startMinigame) window.startMinigame();
        };
    }

    updateDailyBadge();

    if (dailyBtn) {
        dailyBtn.onclick = async () => {
            const last = playerProfile?.last_daily_claim;
            const diff = last ? new Date(last).getTime() + 24 * 3600000 - Date.now() : 0;
            if (diff > 0) {
                if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = "Эй, не так быстро! Приходи завтра.";
                return;
            }

            const res = await apiFetch('/api/daily-reward', { method: 'POST' });
            const data = await res.json().catch(()=>({}));
            
            if (res.ok) {
                playerProfile.points = data.new_points;
                playerProfile.last_daily_claim = new Date().toISOString();
                
                if (DOM.coinBalanceEl) DOM.coinBalanceEl.textContent = data.new_points;
                
                floatingCoins.textContent = `+${data.reward} 🪙`;
                floatingCoins.classList.remove('show');
                void floatingCoins.offsetWidth;
                floatingCoins.classList.add('show');

                updateDailyBadge();
                
                import('./config.js').then(m => m.haptic('notificationOccurred', 'success'));
                
                if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = "Держи свои монеты. Не трать всё сразу!";
            } else {
                if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = data.detail || "Приходи завтра!";
            }
        };
    }

    if (DOM.buyHourBtn) {
        DOM.buyHourBtn.onclick = async () => {
            if (!playerProfile || playerProfile.points < 20) {
                if (DOM.speechBubbleEl) {
                    import('./config.js').then(m => m.haptic('notificationOccurred', 'error')); 
                    DOM.speechBubbleEl.textContent = "Или твое время или деньги. Нет монет? Отдавай время";
                }
                return;
            }
            
            const configModule = await import('./config.js');
            configModule.showLoader();
            try {
                const response = await apiFetch('/api/buy-hour', { method: 'POST' });        
                if (response.ok) {
                    import('./config.js').then(m => m.haptic('notificationOccurred', 'success'));
                    configModule.haptic('notificationOccurred', 'success');
                    const data = await response.json();                   
                    if (DOM.hourglassIcon) {
                        DOM.hourglassIcon.classList.remove('hourglass-fast-spin');
                        void DOM.hourglassIcon.offsetWidth; 
                        DOM.hourglassIcon.classList.add('hourglass-fast-spin');
                    }
                    playerProfile.points = data.points;
                    playerProfile.last_pack_opened = data.last_pack_opened;
                    updateUI();
                    } else {
                        const res = await response.json().catch(() => ({}));
                        if (DOM.speechBubbleEl) {
                            DOM.speechBubbleEl.textContent = res.detail || "Сервер времени заклинило, не могу отнять час!";
                        }
                    }
            } catch (e) { 
                if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = "Сервер молчит... Попробуй позже.";
            }finally {
                configModule.hideLoader();
            }
        };
    }
    const adBtn = document.getElementById('btn-ad-reward');
    if (adBtn) {
        adBtn.onclick = async () => {
            adBtn.disabled = true;
            adBtn.textContent = 'Ждём...';
            try {
                // ЗАГЛУШКА: здесь в будущем будет вызов VKWebAppShowNativeAds
                const showAdStub = async () => {
                    await new Promise(resolve => setTimeout(resolve, 800)); // Имитация загрузки
                    return true;
                };
                
                const watched = await showAdStub();
                if (!watched) {
                    if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = "Реклама не загрузилась.";
                    return;
                }
                
                const res = await apiFetch('/api/ads/reward', { method: 'POST' });
                const data = await res.json().catch(() => ({}));
                
                if (res.ok) {
                    if (playerProfile) playerProfile.last_pack_opened = data.new_time;
                    updateUI();
                    startCooldownTimer(); // Перезапускаем таймер на экране
                    if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = data.message;
                    
                    // Обновляем статус таймера на лету
                    import('./config.js').then(m => m.haptic('notificationOccurred', 'success'));
                } else {
                    if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = data.detail || "Не вышло.";
                }
            } catch (e) {
                console.error(e);
            } finally {
                adBtn.disabled = false;
                adBtn.textContent = 'Смотреть';
            }
        };
    }
    
}

function initParallax() {
    const bgLayer = document.querySelector('.parallax-bg-layer');
    const botContainer = document.querySelector('.bot-character-container');
    if (!bgLayer || !botContainer) return;

    try {
        window.addEventListener('deviceorientation', (event) => {
            if (!event) return; 
            let x = event.gamma || 0; 
            let y = event.beta || 0;  

            if (x > 30) x = 30; if (x < -30) x = -30;
            if (y > 60) y = 60; if (y < 20) y = 20;

            const bgX = (x / 30) * -15;
            const bgY = ((y - 40) / 20) * -15;
            const botX = (x / 30) * 8;

            bgLayer.style.transform = `scale(1.1) translate(${bgX}px, ${bgY}px)`;
            botContainer.style.transform = `translateX(${botX}px)`;
        });
    } catch (e) {
        console.warn("Параллакс не поддерживается на этом устройстве:", e);
    }
}

if (DOM.manualLoginBtn) {
    DOM.manualLoginBtn.addEventListener('click', async () => {
        let name = DOM.manualInput.value.trim().replace('@', '');
        if (!name) {
            if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = "Сервер молчит... Попробуй позже.";
            return;
        }
        await loginWithNickname(name);
    });
}
window.addEventListener('DOMContentLoaded', () => setTimeout(startApp, 100));