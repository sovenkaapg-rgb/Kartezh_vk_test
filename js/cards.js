import { DOM, playerProfile, isDrawing, apiFetch, haptic, askNotifyPermissionOnce, now, syncServerTime } from './config.js';
import { initSwipeMechanic } from './swipe.js';
import { rarityClassOf } from './rarity.js';

// Страховка от «залипшего» isDrawing.
// Если на столе нет ни одной активной карты/кнопок — значит предыдущий свайп умер,
// сбрасываем флаг, чтобы не блокировать показ конвертов навсегда.
function resetStuckDrawingFlag() {
    if (isDrawing.value !== true) return;
    const active = document.querySelector(
        '.card-zoom-and-fly, .inline-action-buttons, .card-container'
    );
    if (!active) {
        console.warn('[cards] isDrawing залип — сбрасываю');
        isDrawing.value = false;
    }
}

export function checkCooldownStatus() {
    if (!playerProfile) return;
    if (!DOM.cardsDropZone || !document.body.contains(DOM.cardsDropZone)) {
        DOM.cardsDropZone = document.querySelector('.cards-drop-zone');
        if (!DOM.cardsDropZone) return;
    }

    resetStuckDrawingFlag();
    if (isDrawing.value === true) return;

    if (document.querySelector('.card-zoom-and-fly') || document.querySelector('.inline-action-buttons')) return;

    askNotifyPermissionOnce();

    const last = playerProfile.last_pack_opened;
    const lastMs = last ? new Date(last).getTime() : 0;
    const diff = lastMs ? (lastMs + 4 * 3600000) - now() : 0;

    if (diff > 0) {
        DOM.cardsDropZone.innerHTML = '';
        return;
    }

    if (document.querySelector('.inline-action-buttons') || document.querySelector('.card-zoom-and-fly')) {
        return;
    }
    if (!DOM.cardsDropZone.querySelector('.card-container')) {
        renderThreeClosedCards();
    }
}

export function renderThreeClosedCards() {
    isDrawing.value = false;

    if (!DOM.cardsDropZone || !document.body.contains(DOM.cardsDropZone)) {
        DOM.cardsDropZone = document.querySelector('.cards-drop-zone');
        if (!DOM.cardsDropZone) return;
    }
    if (document.querySelector('.card-zoom-and-fly') || document.querySelector('.inline-action-buttons')) {
        return;
    }

    DOM.cardsDropZone.innerHTML = '';
    const sceneOverlay = document.querySelector('.scene-dark-overlay');
    if (sceneOverlay) sceneOverlay.classList.remove('active');

    for (let i = 1; i <= 3; i++) {
        const cardContainer = document.createElement('div');
        cardContainer.className = 'card-container closed-choice-card card-enter-left';
        cardContainer.innerHTML = `<div class="card-inner"><div class="card-front"></div></div>`;
        cardContainer.addEventListener('click', () => handleCardClick(cardContainer));
        DOM.cardsDropZone.appendChild(cardContainer);
    }
    if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = "Выбирай с умом... или хватай любую.";
}

function preloadImage(url, timeout = 4000) {
    return new Promise((resolve) => {
        if (!url) return resolve();
        const img = new Image();
        const t = setTimeout(resolve, timeout);
        img.onload = img.onerror = () => { clearTimeout(t); resolve(); };
        img.src = url;
    });
}

async function loadCard(cardEl) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    let response, result;
    try {
        response = await apiFetch('/api/draw-card', { method: 'POST', signal: ctrl.signal });
        result = await response.json().catch(() => ({}));
    } finally {
        clearTimeout(timer);
    }

    if (!response.ok || result.status !== 'success') {
        const err = new Error(result.detail || 'Призыв сорвался!');
        err.serverData = result;
        throw err;
    }

    if (result.server_time) syncServerTime(result.server_time);

    const card = result.card;
    const rc = rarityClassOf(card.rarity);
    let glare = '';
    if (rc === 'legendary') glare = '<div class="legendary-glare"></div>';
    if (rc === 'winter') glare = '<div class="winter-glare"></div>';
    cardEl.querySelector('.card-inner').insertAdjacentHTML('beforeend', `
        <div class="card-back rarity-${rc}">
            <img class="card-image-bg" src="${card.image_url}">
            <div class="card-frame-border"></div>
            <div class="card-id-badge">${card.id || '?'}</div>
            <div class="card-text-plate">
                <div class="card-title-text">${card.title}</div>
                <div class="card-rarity-text">${card.rarity ? card.rarity.toUpperCase() : 'ОБЫЧНАЯ'}</div>
            </div>
            ${glare}
        </div>`);

    playerProfile.last_pack_opened = result.last_pack_opened || new Date().toISOString();
    await preloadImage(card.image_url);
    return { ...card, bot_phrase: result.bot_phrase };
}

function abortDraw(cardEl, err) {
    console.error('draw-card:', err);
    if (DOM.speechBubbleEl) {
        DOM.speechBubbleEl.textContent = err?.serverData
            ? `Ой-ой... ${err.message}`
            : 'Хм... В АДу не ловит. Проблемы со связью!';
    }
    cardEl.remove();
    document.querySelector('.scene-dark-overlay')?.classList.remove('active');
    isDrawing.value = false;
}

async function handleCardClick(clickedCard) {
    if (isDrawing.value) return;
    isDrawing.value = true;
    haptic('impactOccurred', 'medium');

    DOM.cardsDropZone.querySelectorAll('.card-container').forEach(card => {
        if (card !== clickedCard) {
            card.classList.remove('card-enter-left');
            card.classList.add('card-leave-right');
            card.addEventListener('animationend', () => card.remove(), { once: true });
        }
    });

    document.body.appendChild(clickedCard);
    document.querySelector('.scene-dark-overlay')?.classList.add('active');

    clickedCard.classList.remove('closed-choice-card', 'card-enter-left');
    clickedCard.classList.add('card-zoom-and-fly', 'is-loading');
    if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = 'Тасую судьбу... Можешь уже тянуть карту.';

    initSwipeMechanic(clickedCard, loadCard(clickedCard), (err) => abortDraw(clickedCard, err));
}