const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
export const API_URL = isLocal
    ? "http://127.0.0.1:8000"
    : "https://retrogule.pythonanywhere.com";

// VK Bridge
export const vkBridge = window.vkBridge || null;

// Совместимость: оставляем tg как null, чтобы старый код не падал
export const tg = null;

export let user = { id: null, username: null };
export let playerProfile = null;
export const isDrawing = { value: false };

export function setPlayerProfile(data) { playerProfile = data; }
export function setUser(data) { user = data; }

export const DOM = {
    authOverlay: document.getElementById('auth-overlay'),
    manualInput: document.getElementById('manual-username'),
    manualLoginBtn: document.getElementById('btn-manual-login'),
    coinBalanceEl: document.querySelector('.coin-amount'),
    timeLeftEl: document.querySelector('.cooldown-box'),
    buyHourBtn: document.querySelector('.btn-buy-hour'),
    hourglassIcon: document.querySelector('.spinning-hourglass'),
    speechBubbleEl: document.querySelector('.bot-speech-bubble'),
    affinityFillEl: document.querySelector('.affinity-bar-fill'),
    affinityLabelEl: document.querySelector('.affinity-header'),
    cardsDropZone: document.querySelector('.cards-drop-zone'),
    deckScreen: document.querySelector('.deck-screen'),
    deckGrid: document.querySelector('.deck-grid'),
    cardModal: document.querySelector('.card-modal')
};

export function refreshDOM() {
    DOM.coinBalanceEl = document.querySelector('.coin-amount');
    DOM.timeLeftEl = document.querySelector('.cooldown-box');
    DOM.buyHourBtn = document.querySelector('.btn-buy-hour');
    DOM.hourglassIcon = document.querySelector('.spinning-hourglass');
    DOM.affinityFillEl = document.querySelector('.affinity-bar-fill');
    DOM.affinityLabelEl = document.querySelector('.affinity-header');
}

export let authToken = null;
export function setAuthToken(t) { authToken = t; }

export function apiFetch(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    return fetch(`${API_URL}${path}`, { ...options, headers });
}

// === HAPTIC через VK Bridge ===
export function haptic(kind, type) {
    try {
        if (localStorage.getItem('haptics_disabled') === 'true') return;

        // VK Bridge: kind -> VKWebAppTaptic*, type -> light/medium/heavy/success/error/warning
        if (vkBridge && vkBridge.send) {
            const map = {
                impactOccurred:        'VKWebAppTapticImpactOccurred',
                notificationOccurred:  'VKWebAppTapticNotificationOccurred',
                selectionChanged:      'VKWebAppTapticSelectionChanged',
            };
            const method = map[kind];
            if (!method) return;
            // VK ожидает type в {light, medium, heavy} для impact
            // и {error, success, warning} для notification
            vkBridge.send(method, { type }).catch(() => {});
            return;
        }

        // Фоллбэк для браузера
        if (navigator.vibrate) {
            const patterns = {
                light: 10, medium: 25, heavy: 50,
                success: [15, 40, 15], error: [50, 40, 50], warning: [30, 30, 30],
            };
            navigator.vibrate(patterns[type] || 15);
        }
    } catch (e) {
        console.log("Haptic не поддерживается окружением");
    }
}

export function showLoader() {
    document.body.style.pointerEvents = 'none';
    if (DOM.hourglassIcon) DOM.hourglassIcon.classList.add('hourglass-fast-spin');
}
export function hideLoader() {
    document.body.style.pointerEvents = 'auto';
    if (DOM.hourglassIcon) DOM.hourglassIcon.classList.remove('hourglass-fast-spin');
}

export function toast(text, ms = 2400) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, ms);
}

// В VK нет requestWriteAccess. Оставляем no-op, чтобы не ломалось
export function askNotifyPermissionOnce() {
    // В VK Mini Apps уведомления запрашиваются отдельно (VKWebAppAllowNotifications),
    // но это делается по кнопке, не автоматически. Пока просто заглушка.
    return;
}