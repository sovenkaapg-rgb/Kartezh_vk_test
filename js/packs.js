import { DOM, playerProfile, apiFetch, haptic, toast } from './config.js';
import { invalidateDeck } from './deck.js';
import { rarityClassOf } from './rarity.js';

export function initPackSystem() {
    const packScreen = document.getElementById('pack-screen');
    const envelope = document.getElementById('envelope');
    const fanContainer = document.getElementById('pack-cards-fan');
    const collectBtn = document.getElementById('btn-collect-pack');
    const hint = document.getElementById('pack-hint');
    let currentPackCards = [];
    async function loadShopStats() {
        try {
            const res = await apiFetch('/api/stats');
            if (!res.ok) return;
            const d = await res.json();
            const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
            const r = d.by_rarity || {};
            set('st-drawn', d.total_drawn);
            set('st-burned', d.total_burned);
            set('st-unique', d.total_cards ? `${d.unique_cards}/${d.total_cards}` : d.unique_cards);
            set('st-r-common', r['обыч'] || 0);
            set('st-r-rare', r['редкая'] || 0);
            set('st-r-leg', r['лега'] || 0);
            set('st-r-winter', r['Зимняя'] || 0);
            const w = document.getElementById('st-winter-wrap');
            if (w) w.style.display = (r['Зимняя'] || 0) > 0 ? '' : 'none';
        } catch (e) { /* статистика не критична */ }
    }

    let busy = false;   // идёт покупка или открыт экран пака: повторные нажатия игнорируем
    const sortControls = document.getElementById('sort-controls');

    // Переключение вкладок в Колоде
    const tabCollection = document.getElementById('tab-collection');
    const tabShop = document.getElementById('tab-shop');
    const viewCollection = document.getElementById('collection-view');
    const viewShop = document.getElementById('shop-view');

    // Функция проверки монет для кнопок магазина
    function updateShopButtons() {
        const prices = { common: 50, rare: 150, legendary: 500 };
        document.querySelectorAll('.btn-buy-pack').forEach(btn => {
            const packType = btn.dataset.pack;
            const price = prices[packType];
            
            if (playerProfile.points < price) {
                btn.disabled = true;
                btn.textContent = `${price} 🪙 (Мало)`;
            } else {
                btn.disabled = false;
                btn.textContent = `${price} 🪙`;
            }
        });
    }

    if (tabCollection && tabShop) {
        tabCollection.onclick = () => {
            tabCollection.classList.add('active'); tabShop.classList.remove('active');
            viewCollection.style.display = 'block'; viewShop.style.display = 'none';
            if (sortControls) sortControls.style.display = 'flex';
        };
        tabShop.onclick = () => {
            tabShop.classList.add('active'); tabCollection.classList.remove('active');
            viewShop.style.display = 'block'; viewCollection.style.display = 'none';
            if (sortControls) sortControls.style.display = 'none';
            updateShopButtons(); // Обновляем цены при входе в магазин
            loadShopStats();
        };
    }

    // Покупка пака: сервер списывает монеты и сразу возвращает 3 карты
    document.querySelectorAll('.btn-buy-pack[data-pack]').forEach(btn => {
        btn.onclick = async () => {
            if (busy) return;
            busy = true;
            const packType = btn.dataset.pack;
            document.querySelectorAll('.btn-buy-pack[data-pack]').forEach(b => b.disabled = true);
            try {
                const res = await apiFetch('/api/buy-pack', {
                    method: 'POST', headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({ pack_type: packType })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                    toast(data.detail || "Ошибка покупки");
                    busy = false;
                    updateShopButtons();
                    return;
                }
                playerProfile.points = data.new_points;
                if (DOM.coinBalanceEl) DOM.coinBalanceEl.textContent = data.new_points;
                haptic('notificationOccurred', 'success');
                invalidateDeck();            // карты уже в БД
                showPack(data.cards);        // busy сбрасывается кнопкой «Забрать карты»
            } catch (e) {
                toast("Нет связи с сервером");
                busy = false;
                updateShopButtons();
            }
        };
    });

    // --- МЕХАНИКА ОТКРЫТИЯ ПАКА ---
    function showPack(cards) {
        currentPackCards = cards;

        packScreen.style.display = 'flex';
        envelope.classList.remove('opened');
        fanContainer.innerHTML = '';
        collectBtn.style.display = 'none';
        hint.style.display = 'block';
        hint.textContent = "Нажми на конверт, чтобы открыть";

        cards.forEach(card => {
            const rc = rarityClassOf(card.rarity);
            const el = document.createElement('div');
            el.className = 'fan-card';
            el.innerHTML = `
                <div class="card-inner">
                    <div class="fan-card-front"></div>
                    <div class="fan-card-back rarity-${rc}">
                        <img src="${card.image_url}" alt="">
                        <div class="fan-card-plate">
                            <div class="fan-card-title">${card.title}</div>
                            <div class="fan-card-rarity">${(card.rarity || 'обыч').toUpperCase()}</div>
                        </div>
                    </div>
                </div>`;
            el.onclick = (e) => {
                e.stopPropagation();
                if (!el.classList.contains('revealed') || el.classList.contains('flipped')) return;
                el.classList.add('flipped');
                haptic('impactOccurred', 'light');
                checkAllFlipped();
            };
            fanContainer.appendChild(el);
        });
    }

    // Клик по конверту
    envelope.onclick = () => {
        if (envelope.classList.contains('opened')) return;
        envelope.classList.add('opened');
        hint.style.display = 'none';
        haptic('impactOccurred', 'heavy');
        
        // Анимация веера
        const cards = fanContainer.querySelectorAll('.fan-card');
        const angles = [-25, 0, 25];
        const xOffsets = [-60, 0, 60];
        const yOffsets = [20, 0, 20];

        cards.forEach((card, i) => {
            setTimeout(() => {
                card.classList.add('revealed');
                card.style.transform = `translate(calc(-50% + ${xOffsets[i]}px), calc(-50% + ${yOffsets[i]}px)) rotate(${angles[i]}deg)`;
            }, i * 150); 
        });

    };

    // Проверка, открыты ли все карты
    function checkAllFlipped() {
        const total = currentPackCards.length;
        const flipped = fanContainer.querySelectorAll('.fan-card.flipped').length;
        
        if (flipped === total) {
            setTimeout(() => {
                collectBtn.style.display = 'block';
                haptic('notificationOccurred', 'success');
            }, 400);
        }
    }

    // Кнопка "Забрать карты"
    collectBtn.onclick = () => {
        packScreen.style.display = 'none';
        busy = false;
        updateShopButtons();
        loadShopStats();
        toast('Карты добавлены в коллекцию!');
        
        // Возвращаемся на вкладку "Коллекция"
        document.getElementById('tab-collection').click();
        
        // Перерисовываем колоду, чтобы новые карты появились
        import('./deck.js').then(m => m.renderDeckGrid());
    };
}