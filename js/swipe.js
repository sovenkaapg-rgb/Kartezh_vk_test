import { DOM, tg, playerProfile, isDrawing, apiFetch, haptic, toast } from './config.js';
import { checkCooldownStatus, renderThreeClosedCards } from './cards.js';
import { rarityClassOf, burnValue } from './rarity.js'; // Импорты строго в начале файла

const say = (text) => { if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = text; };

// cardPromise — промис с данными карты (придёт после ответа сервера)
export function initSwipeMechanic(cardEl, cardPromise, onError) {
    const innerEl = cardEl.querySelector('.card-inner');
    const FULL_TURN_PX = 200;    // сколько пикселей протянуть пальцем для разворота на 180°
    const COMMIT_ANGLE = 50;     // с этого угла карта доворачивается сама
    const WAIT_MAX_ANGLE = 60;   // пока лицо не пришло, дальше не крутим

    let cardData = null;
    let failed = false;
    let flipRequested = 0;       // если игрок успел тапнуть до ответа: направление ±180
    let dragging = false, moved = false;
    let startX = 0, angle = 0, lastTick = 0;

    const setAngle = (deg, scale = 1.04) => {
        innerEl.style.transform = `rotateY(${deg}deg) scale(${scale})`;
    };
    const flip = (direction) => {
        if (failed || !cardData) return;
        flipAndRevealCard(cardEl, cardData, direction);
    };

    cardPromise.then(
        (data) => {
            cardData = data;
            cardEl.classList.remove('is-loading');
            if (flipRequested) flip(flipRequested);
            else say('Смахни карту или просто нажми на неё...');
        },
        (err) => { failed = true; onError?.(err); }
    );

    cardEl.addEventListener('pointerdown', (e) => {
        if (failed || flipRequested || cardEl.classList.contains('flipped')) return;
        dragging = true;
        moved = false;
        startX = e.clientX;
        angle = 0;
        lastTick = 0;
        cardEl.setPointerCapture(e.pointerId);
        innerEl.style.transition = 'none';
        haptic('impactOccurred', 'light');
    });

    cardEl.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        if (Math.abs(dx) > 8) moved = true;
        const limit = cardData ? 180 : WAIT_MAX_ANGLE;
        angle = Math.max(-limit, Math.min(limit, (dx / FULL_TURN_PX) * 180));
        setAngle(angle);

        const tick = Math.floor(Math.abs(angle) / 30);
        if (tick !== lastTick) { haptic('impactOccurred', 'soft'); lastTick = tick; }
    });

    const release = (cancelled) => {
        if (!dragging) return;
        dragging = false;

        const tap = !moved && !cancelled;
        const commit = tap || (!cancelled && Math.abs(angle) >= COMMIT_ANGLE);

        if (!commit) {   // не дотянул: возвращаем на место
            innerEl.style.transition = 'transform 0.45s cubic-bezier(0.22, 1, 0.36, 1)';
            setAngle(0, 1);
            haptic('notificationOccurred', 'warning');
            return;
        }

        const direction = angle < 0 ? -180 : 180;
        if (cardData) { flip(direction); return; }

        // Лицо ещё не пришло: запоминаем намерение, карта приподнимается и ждёт
        flipRequested = direction;
        innerEl.style.transition = 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)';
        setAngle(direction > 0 ? 18 : -18);
        say('Сейчас, сейчас... карта ещё тасуется.');
    };

    cardEl.addEventListener('pointerup', () => release(false));
    cardEl.addEventListener('pointercancel', () => release(true));
}

// Финальное раскрытие
function flipAndRevealCard(cardEl, cardData, direction) {
    if (cardEl.classList.contains('flipped')) return;
    const innerEl = cardEl.querySelector('.card-inner');

    cardEl.classList.add('flipped');
    cardEl.classList.remove('is-loading');
    innerEl.style.transition = 'transform 0.75s cubic-bezier(0.22, 1, 0.36, 1)';
    innerEl.style.transform = `rotateY(${direction}deg) scale(1)`;
    haptic('notificationOccurred', 'success');

    setTimeout(() => renderInPlaceActionButtons(cardData, cardEl), 750);
}

// Создание кнопок "В колоду" и "Сжечь" прямо под картой
export function renderInPlaceActionButtons(cardData, cardEl) {
    if (document.querySelector('.inline-action-buttons')) return;

    if (DOM.speechBubbleEl) DOM.speechBubbleEl.textContent = cardData.bot_phrase || "Решай судьбу этой карты...";

    // Подставляем правильное значение сжигания (для зимних карт будет 60, для обычных 10)
    const burnPrice = cardData.point_value || burnValue(cardData.rarity);

    const btnWrapper = document.createElement('div');
    btnWrapper.className = 'inline-action-buttons';
    btnWrapper.innerHTML = `
        <button class="btn-inline-keep">В колоду</button>
        <button class="btn-inline-burn">🔥 Сжечь (+${burnPrice} 🪙)</button>
    `;
    
    document.body.appendChild(btnWrapper); 
    setTimeout(() => btnWrapper.classList.add('visible'), 50);

    btnWrapper.querySelector('.btn-inline-keep').onclick = async () => {
        btnWrapper.classList.remove('visible');
        await apiFetch('/api/confirm-card', { method: 'POST' });
        
        cardEl.style.transition = 'all 0.5s cubic-bezier(0.25, 1, 0.5, 1)';
        cardEl.style.transform = 'translateY(150px) scale(0) rotate(15deg)';
        cardEl.style.opacity = '0';

        setTimeout(() => {
            btnWrapper.remove();
            cardEl.remove(); 
            DOM.cardsDropZone.innerHTML = '';
            const sceneOverlay = document.querySelector('.scene-dark-overlay');
            if (sceneOverlay) sceneOverlay.classList.remove('active');
            
            isDrawing.value = false;
            checkCooldownStatus();
        }, 500);
    };

    btnWrapper.querySelector('.btn-inline-burn').onclick = async (e) => {
        const btn = e.currentTarget;
        if (btn.disabled) return;
        btn.disabled = true;
        btnWrapper.classList.remove('visible');
        const configModule = await import('./config.js');
        configModule.showLoader(); 
        
        try {
            isDrawing.value = true;
            const response = await apiFetch(`/api/burn-card/${cardData.id}`, { method: 'POST' });
            if (!response.ok) throw new Error('burn failed');
            const resData = await response.json();
            
            playerProfile.points = resData.new_points;
            if (DOM.coinBalanceEl) DOM.coinBalanceEl.textContent = playerProfile.points;
            
            if (DOM.speechBubbleEl && resData.bot_phrase) {
                DOM.speechBubbleEl.textContent = resData.bot_phrase;
            }
            if (resData.last_pack_opened) {
                playerProfile.last_pack_opened = resData.last_pack_opened;
            }

            cardEl.classList.add('card-burn-animation');
            
            setTimeout(() => {
                btnWrapper.remove();
                cardEl.remove();
                DOM.cardsDropZone.innerHTML = '';
                
                const sceneOverlay = document.querySelector('.scene-dark-overlay');
                if (sceneOverlay) sceneOverlay.classList.remove('active');
                
                configModule.hideLoader(); 
                isDrawing.value = false;
                checkCooldownStatus();
            }, 800);

        } catch (e) {
            console.error("Ошибка при сжигании карты:", e);
            if (DOM.speechBubbleEl) {
                DOM.speechBubbleEl.textContent = "Огонь не разгорелся... Попробуй ещё раз.";
            }
            btnWrapper.classList.add('visible');
            configModule.hideLoader(); 
            isDrawing.value = false;
        }
    };
}

function askConfirm(message) {
    return new Promise((resolve) => {
        if (tg?.initData && tg.isVersionAtLeast?.('6.2') && tg.showConfirm) tg.showConfirm(message, resolve);
        else resolve(window.confirm(message));
    });
}

// Окно детального просмотра (из коллекции)
export function openModal(card) {
    const realCardModal = document.querySelector('.card-modal') || document.getElementById('card-modal');
    if (!realCardModal) return;

    const modalPlaceholder = realCardModal.querySelector('.modal-card-placeholder');
    if (modalPlaceholder) {
        // Вызываем функцию напрямую. Никаких import внутри функции!
        const rarityClass = rarityClassOf(card.rarity);
        
        let glareHtml = '';
        if (rarityClass === 'legendary') glareHtml = '<div class="legendary-glare"></div>';
        if (rarityClass === 'winter') glareHtml = '<div class="winter-glare"></div>';
        modalPlaceholder.innerHTML = `
            <div class="card-container modal-view">
                <div class="card-inner" style="transform: none !important;">
                    <div class="card-back rarity-${rarityClass}" style="transform: none !important; position: relative !important;">
                        <img class="card-image-bg" src="${card.image_url}">
                        <div class="card-frame-border"></div>
                        <div class="card-id-badge">${card.id || '?'}</div>
                        <div class="card-text-plate">
                            <div class="card-title-text">${card.title}</div>
                            <div class="card-rarity-text">${card.rarity ? card.rarity.toUpperCase() : 'ОБЫЧНАЯ'}</div>
                        </div>
                        ${glareHtml}
                    </div>
                </div>
            </div>`;
    }
    
    realCardModal.style.setProperty('display', 'flex', 'important');
    realCardModal.style.setProperty('z-index', '999999', 'important');
    requestAnimationFrame(() => realCardModal.style.opacity = '1');

    setTimeout(() => {
        const tiltCard = realCardModal.querySelector('.modal-view');
        if (!tiltCard) return;

        let ticking = false;
        const updateTilt = (clientX, clientY) => {
            const rect = tiltCard.getBoundingClientRect();
            const x = clientX - rect.left - rect.width / 2;
            const y = clientY - rect.top - rect.height / 2;
            let rotateX = (-y / (rect.height / 2)) * 12;
            let rotateY = (x / (rect.width / 2)) * 12;
            rotateX = Math.max(-12, Math.min(12, rotateX));
            rotateY = Math.max(-12, Math.min(12, rotateY));
            tiltCard.style.transform = `perspective(1200px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale(1.05)`;
            ticking = false;
        };

        const handleMove = (e) => {
            const clientX = e.touches ? e.touches[0].clientX : e.clientX;
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            if (!ticking) {
                requestAnimationFrame(() => updateTilt(clientX, clientY));
                ticking = true;
            }
        };

        const resetTilt = () => {
            tiltCard.style.transform = `perspective(1200px) rotateX(0deg) rotateY(0deg) scale(1)`;
        };

        tiltCard.addEventListener('mousemove', handleMove);
        tiltCard.addEventListener('mouseleave', resetTilt);
        tiltCard.addEventListener('touchmove', handleMove, { passive: true });
        tiltCard.addEventListener('touchend', resetTilt);
    }, 150);

    // Логика кнопки закрытия модального окна предпросмотра
    const keepBtn = realCardModal.querySelector('.btn-keep');
    if (keepBtn) {
        keepBtn.onclick = () => {
            realCardModal.style.opacity = '0';
            setTimeout(() => { realCardModal.style.display = 'none'; }, 400);
        };
    }

    // Логика кнопки сжигания дубликатов из коллекции
    const burnBtn = realCardModal.querySelector('.btn-burn');
    if (burnBtn) {
        // Берем цену из point_value, либо вычисляем через маппер редкости
        const pts = card.point_value || burnValue(card.rarity);
        burnBtn.disabled = false;
        burnBtn.textContent = `🔥 Сжечь (+${pts} 🪙)`;

        burnBtn.onclick = async () => {
            if (burnBtn.disabled) return;

            const qty = card.quantity || 1;
            // Если карта единственная, редкая, лега или зимняя — запрашиваем строгое подтверждение
            const risky = qty <= 1 || /^(ред|лега|зим)/i.test(card.rarity || '');
            if (risky) {
                const ok = await askConfirm(
                    qty <= 1 ? `Это твоя единственная «${card.title}». Сжечь?` : `Сжечь копию «${card.title}»?`
                );
                if (!ok) return;
            }

            burnBtn.disabled = true;
            try {
                // Атомарный запрос на сжигание
                const response = await apiFetch(`/api/burn-card/${card.id}`, { method: 'POST' });
                const data = await response.json().catch(() => ({}));
                if (!response.ok) {
                    toast(data.detail || 'Огонь не разгорелся...');
                    burnBtn.disabled = false;
                    return;
                }

                playerProfile.points = data.new_points;
                if (DOM.coinBalanceEl) DOM.coinBalanceEl.textContent = data.new_points;

                // Запуск CSS-анимации превращения в пепел
                realCardModal.querySelector('.modal-card-placeholder .card-container')
                    ?.classList.add('card-burn-animation');

                // Точечно правим кэш и плитку в UI колоды без перезагрузки
                const { applyBurn } = await import('./deck.js');
                applyBurn(card.id);   
                if (data.bot_phrase) toast(data.bot_phrase);

                setTimeout(() => {
                    realCardModal.style.opacity = '0';
                    setTimeout(() => { realCardModal.style.display = 'none'; }, 250);
                }, 800);
            } catch (e) {
                toast('Нет связи с сервером, огонь затухает...');
                burnBtn.disabled = false;
            }
        };
    }
}