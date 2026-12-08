import { apiFetch } from './config.js';

let promptShownThisSession = false;

export async function checkLoyaltyPrompt(force = false) {
    if (promptShownThisSession && !force) return;
    try {
        const res = await apiFetch('/api/loyalty/pending');
        if (!res.ok) return;
        const data = await res.json();
        if (data.question) {
            promptShownThisSession = true;
            showLoyaltyModal(data.question, data.affinity);
        }
    } catch (e) {
        console.warn('Loyalty check failed', e);
    }
}

function showLoyaltyModal(question, currentAffinity) {
    if (document.getElementById('loyalty-modal')) return;

    const modal = document.createElement('div');
    modal.id = 'loyalty-modal';
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(0,0,0,0.9);
        display: flex; align-items: center; justify-content: center;
        z-index: 1000001; padding: 20px; box-sizing: border-box;
    `;
    modal.innerHTML = `
        <div style="background:#1a1a2e;border:1px solid #444;border-radius:16px;
                    padding:24px;max-width:360px;width:100%;color:#fff;
                    font-family:inherit;">
            <h3 style="margin:0 0 16px;color:#ffb800;">🫀 Она хочет знать</h3>
            <p style="font-size:16px;line-height:1.5;margin:0 0 20px;">${question.text}</p>
            <div style="display:flex;flex-direction:column;gap:10px;">
                <button class="loy-btn" data-choice="a"
                    style="padding:14px;border-radius:10px;border:1px solid #555;
                           background:#2a2a3e;color:#fff;font-weight:bold;cursor:pointer;">
                    ${question.button_a}
                </button>
                <button class="loy-btn" data-choice="b"
                    style="padding:14px;border-radius:10px;border:1px solid #555;
                           background:#2a2a3e;color:#fff;font-weight:bold;cursor:pointer;">
                    ${question.button_b}
                </button>
            </div>
            <div id="loy-reply" style="margin-top:16px;color:#aaa;font-size:14px;min-height:20px;"></div>
        </div>
    `;
    document.body.appendChild(modal);

    modal.querySelectorAll('.loy-btn').forEach(btn => {
        btn.onclick = async () => {
            const choice = btn.dataset.choice;
            const replyEl = modal.querySelector('#loy-reply');
            modal.querySelectorAll('.loy-btn').forEach(b => b.disabled = true);
            replyEl.textContent = '...';
            try {
                const res = await apiFetch('/api/loyalty/answer', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ question_id: question.id, choice }),
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                    replyEl.style.color = '#4ade80';
                    replyEl.textContent = data.reply || 'Запомнила.';
                    // Обновляем affinity в профиле
                    if (window.playerProfile) {
                        window.playerProfile.affinity = data.new_affinity;
                    }
                    try {
                        const m = await import('./main.js');
                        if (m.updateUI) m.updateUI();
                    } catch (_) {}
                    setTimeout(() => modal.remove(), 2500);
                } else {
                    replyEl.style.color = '#ff6b6b';
                    replyEl.textContent = data.detail || 'Ошибка';
                    modal.querySelectorAll('.loy-btn').forEach(b => b.disabled = false);
                }
            } catch (e) {
                replyEl.style.color = '#ff6b6b';
                replyEl.textContent = 'Сервер молчит';
                modal.querySelectorAll('.loy-btn').forEach(b => b.disabled = false);
            }
        };
    });
}