import { DOM, playerProfile, apiFetch } from './config.js';
import { openModal } from './swipe.js';
import { rarityClassOf } from './rarity.js';

let isDeckLoading = false;
let deckCache = null; // { allCards, userCards }
let currentSort = 'id'; // 'id' или 'rarity'
let seasonalOnly = false; // Задел на будущее (фильтр зимних карт)

// Строит HTML для имеющейся карты
function ownedHtml(card, quantity) {
    const rc = rarityClassOf(card.rarity);
let glare = '';
if (rc === 'legendary') glare = '<div class="legendary-glare"></div>';
if (rc === 'winter') glare = '<div class="winter-glare"></div>';
    // Бейдж сезона (если в БД есть поле season или is_seasonal, либо если редкость Зимняя)
    const isWinter = rc === 'winter' || card.is_seasonal || (card.season && card.season.includes('winter'));
    const seasonBadge = isWinter 
        ? `<div class="season-badge">❄ ЗИМА</div>` 
        : '';

    return `
        <div class="card-inner" style="transform: none !important;">
            <div class="card-back rarity-${rc}" style="transform: rotateY(0deg) !important; position: relative !important;">
                <img class="card-image-bg" src="${card.image_url || ''}">
                <div class="card-frame-border"></div>
                <div class="card-id-badge">${card.id || '?'}</div>
                <div class="card-text-plate">
                    <div class="card-title-text">${card.title || 'Без имени'}</div>
                    <div class="card-rarity-text">${card.rarity ? card.rarity.toUpperCase() : 'ОБЫЧНАЯ'}</div>
                </div>
                ${glare}
                ${seasonBadge}
            </div>
            ${quantity > 1 ? `<div class="card-badge">x${quantity}</div>` : ''}
        </div>`;
}

// Строит HTML для заблокированной карты
function lockedHtml(card) {
    const rc = rarityClassOf(card.rarity);
    return `
        <div class="card-inner" style="transform: none !important;">
            <div class="card-back rarity-${rc}" style="transform: rotateY(0deg) !important; position: relative !important;">
                <img class="card-image-bg" src="${card.image_url || ''}">
                <div class="card-frame-border"></div>
                <div class="card-text-plate">
                    <div class="card-title-text">???</div>
                    <div class="card-rarity-text">${card.rarity ? card.rarity.toUpperCase() : 'ОБЫЧНАЯ'}</div>
                </div>
            </div>
        </div>`;
}

// Функция сортировки карт
function sortCards(cards) {
    return [...cards].sort((a, b) => {
        if (currentSort === 'rarity') {
            const getWeight = (r) => {
                const str = (r || '').toLowerCase();
                if (str.startsWith('лега')) return 4;
                if (str.startsWith('зим'))  return 3; // Зимняя между легой и редкой
                if (str.startsWith('ред'))  return 2;
                return 1; // Обычная и все остальные
            };

            const weightA = getWeight(a.rarity);
            const weightB = getWeight(b.rarity);

            if (weightA !== weightB) {
                return weightB - weightA; // Сначала высшие редкости
            }
            return a.id - b.id; // Если редкость одинаковая, сортируем по ID
        } else {
            // По умолчанию сортируем по ID
            return a.id - b.id;
        }
    });
}

// Отрисовка сетки карт
function buildGrid(grid, allCards, userCards) {
    let cardsToShow = allCards;
    
    // Фильтр по сезону (если когда-то добавите вкладку "Зимние")
    if (seasonalOnly) {
        cardsToShow = allCards.filter(c => 
            c.is_seasonal || 
            (c.season && c.season.includes('winter')) || 
            rarityClassOf(c.rarity) === 'winter'
        );
    }

    const sorted = sortCards(cardsToShow);
    const frag = document.createDocumentFragment();
    
    sorted.forEach(card => {
        const owned = userCards.find(uc => String(uc.card_id) === String(card.id));
        const el = document.createElement('div');
        el.dataset.cardId = card.id;
        if (owned) {
            el.className = 'card-container';
            el.innerHTML = ownedHtml(card, owned.quantity || 1);
            el.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                openModal({ ...card, quantity: owned.quantity || 1 });
            });
        } else {
            el.className = 'card-container card-locked';
            el.innerHTML = lockedHtml(card);
        }
        frag.appendChild(el);
    });
    grid.replaceChildren(frag);
}

// Главная функция загрузки колоды
export async function renderDeckGrid() {
    const grid = document.querySelector('.deck-grid');
    if (!grid || !playerProfile || isDeckLoading) return;
    isDeckLoading = true;

    // Есть кэш — показываем сразу, без «Загрузки»
    if (deckCache) {
        buildGrid(grid, deckCache.allCards, deckCache.userCards);
    } else {
        grid.innerHTML = `<div style="color:#aaa; text-align:center; padding:20px; grid-column: 1/-1;">Загрузка колоды...</div>`;
    }

    try {
        const response = await apiFetch('/api/deck');
        if (!response.ok) throw new Error('Ошибка сервера при получении колоды');
        const data = await response.json();
        const fresh = { allCards: data.all_cards || [], userCards: data.user_cards || [] };

        if (fresh.allCards.length === 0) {
            grid.innerHTML = `<div style="color:#aaa; text-align:center; padding:20px; grid-column: 1/-1;">В базе данных нет карт!</div>`;
            return;
        }

        // Перерисовываем только если что-то реально изменилось
        const changed = !deckCache
            || deckCache.allCards.length !== fresh.allCards.length
            || JSON.stringify(deckCache.userCards) !== JSON.stringify(fresh.userCards);
            
        if (changed) {
            const scroll = DOM.deckScreen?.scrollTop || 0;
            buildGrid(grid, fresh.allCards, fresh.userCards);
            if (DOM.deckScreen) DOM.deckScreen.scrollTop = scroll;
            deckCache = fresh;
        }

    } catch (error) {
        console.error("Ошибка при выполнении renderDeckGrid:", error);
        if (!deckCache) {
            grid.innerHTML = `<div style="color:#ff6b6b; text-align:center; padding:20px; grid-column: 1/-1;">Не удалось загрузить карты...</div>`;
        }
    } finally {
        isDeckLoading = false;
    }
}

// Инициализация кнопок сортировки (вызывается при открытии колоды)
export function initSortButtons() {
    const sortBtns = document.querySelectorAll('.sort-btn');
    if (!sortBtns.length) return;

    // Восстанавливаем активный класс в зависимости от текущего состояния
    sortBtns.forEach(btn => {
        if (btn.dataset.sort === currentSort) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }

        // Вешаем обработчик (сначала удаляем старый, если был, чтобы не дублировались)
        btn.onclick = () => {
            if (currentSort === btn.dataset.sort) return; // Уже выбрано
            
            sortBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            currentSort = btn.dataset.sort;
            
            // Мгновенно перерисовываем из кэша
            if (deckCache) {
                const grid = document.querySelector('.deck-grid');
                const scroll = DOM.deckScreen?.scrollTop || 0;
                buildGrid(grid, deckCache.allCards, deckCache.userCards);
                if (DOM.deckScreen) DOM.deckScreen.scrollTop = scroll;
            }
        };
    });
}

// Установка фильтра по сезону (задел на будущее)
export function setSeasonalFilter(on) {
    seasonalOnly = !!on;
    if (deckCache) {
        const grid = document.querySelector('.deck-grid');
        buildGrid(grid, deckCache.allCards, deckCache.userCards);
    }
}

// Сожгли карту: правим одну плитку на месте, без запроса и перерисовки
export function applyBurn(cardId) {
    if (!deckCache) return;
    const uc = deckCache.userCards.find(u => String(u.card_id) === String(cardId));
    if (!uc) return;
    
    uc.quantity = (uc.quantity || 1) - 1;

    const card = deckCache.allCards.find(c => String(c.id) === String(cardId));
    const el = document.querySelector(`.deck-grid [data-card-id="${cardId}"]`);
    
    if (uc.quantity <= 0) {
        deckCache.userCards = deckCache.userCards.filter(u => u !== uc);
        if (el && card) {
            el.className = 'card-container card-locked';
            el.innerHTML = lockedHtml(card);
            el.replaceWith(el.cloneNode(true)); // снимаем старый обработчик клика
        }
    } else if (el && card) {
        el.innerHTML = ownedHtml(card, uc.quantity);
    }
}

// Новая карта из «Моей колоды» на столе: следующий вход перечитает всё
export function invalidateDeck() { deckCache = null; }