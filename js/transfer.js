import { API_URL, playerProfile } from './config.js';

const declinedKey = (vkId) => `vk_link_declined_${vkId}`;

// Показывать ли окно переноса само: только для VK-аккаунта без прогресса и если игрок ещё не отказывался
export function shouldAutoOffer(player, launchParams) {
    if (!player || player.user_id >= 0) return false;                 // уже привязан к TG-аккаунту
    if ((player.points || 0) > 0 || player.last_pack_opened) return false; // уже играл в VK
    return localStorage.getItem(declinedKey(launchParams?.vk_user_id)) !== '1';
}

export function openTransferModal(launchParams) {
    if (document.getElementById('link-tg-modal')) return;
    const vkId = launchParams?.vk_user_id;

    const modal = document.createElement('div');
    modal.id = 'link-tg-modal';
    modal.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,0.85);display:flex;
        align-items:center;justify-content:center;z-index:1000000;padding:20px;box-sizing:border-box;`;
    modal.innerHTML = `
        <div style="background:#1a1a2e;border:1px solid #333;border-radius:16px;padding:24px;
                    max-width:360px;width:100%;color:#fff;font-family:inherit;">
            <h3 style="margin:0 0 12px;color:#ffb800;">Ты уже играл в Telegram?</h3>
            <p style="margin:0 0 16px;font-size:14px;color:#ccc;line-height:1.4;">
                Отправь TG-боту команду <b>/vk</b>, скопируй ключ и вставь сюда.
                Карты, монеты и таймеры переедут в VK. Если ты уже успел поиграть здесь,
                карты и монеты сложатся.
            </p>
            <input id="vk-key-input" type="text" placeholder="ключ из TG-бота" autocomplete="off"
                   style="width:100%;box-sizing:border-box;padding:12px;border-radius:8px;border:1px solid #444;
                          background:#0f0f1a;color:#fff;font-size:16px;margin-bottom:12px;">
            <div style="display:flex;gap:8px;">
                <button id="vk-key-skip" style="flex:1;padding:12px;border-radius:8px;border:1px solid #444;
                        background:transparent;color:#aaa;font-weight:bold;cursor:pointer;">Я новый</button>
                <button id="vk-key-submit" style="flex:1;padding:12px;border-radius:8px;border:none;
                        background:#ffb800;color:#000;font-weight:bold;cursor:pointer;">Перенести</button>
            </div>
            <div id="vk-key-error" style="color:#ff6b6b;font-size:13px;margin-top:10px;min-height:16px;"></div>
        </div>`;
    document.body.appendChild(modal);

    const input = modal.querySelector('#vk-key-input');
    const errEl = modal.querySelector('#vk-key-error');
    const btn = modal.querySelector('#vk-key-submit');

    modal.querySelector('#vk-key-skip').onclick = () => {
        if (vkId) localStorage.setItem(declinedKey(vkId), '1');
        modal.remove();
    };

    btn.onclick = async () => {
        const key = input.value.trim();
        if (!key) { errEl.textContent = 'Введи ключ'; return; }
        btn.disabled = true; btn.textContent = 'Переношу...'; errEl.textContent = '';
        try {
            const res = await fetch(`${API_URL}/api/auth/vk-key`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ key, launch_params: launchParams }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                errEl.textContent = data.detail || 'Не удалось перенести';
                btn.disabled = false; btn.textContent = 'Перенести';
                return;
            }
            // Теперь vk_user_id привязан к TG-аккаунту: при следующем входе /api/auth/vk сам найдёт его.
            // Перезагрузка самый надёжный способ: чистое состояние, колода, таймеры, бейджи.
            modal.querySelector('div').innerHTML =
                '<h3 style="color:#4ade80;margin:0 0 8px;">Готово!</h3><p style="color:#ccc;margin:0;">Прогресс перенесён. Перезапускаю игру...</p>';
            setTimeout(() => location.reload(), 1200);
        } catch (e) {
            errEl.textContent = 'Сервер недоступен';
            btn.disabled = false; btn.textContent = 'Перенести';
        }
    };
}
