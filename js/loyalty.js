import { apiFetch, playerProfile } from './config.js';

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
    modal.innerHTML = `
        <div class="loy-card">
            <div class="loy-title">
                <img src="assets/hourglass.png" class="loy-icon" alt="">
                <h3>НЕАЖИДАНЫЙ ВОПРОС ОТ КАРТЕЖНИКА</h3>
            </div>
            <p class="loy-text">${question.text}</p>
            <div class="loy-actions">
                <button class="loy-btn" data-choice="a">${question.button_a}</button>
                <button class="loy-btn" data-choice="b">${question.button_b}</button>
            </div>
            <div id="loy-reply" class="loy-reply"></div>
        </div>
    `;
    document.body.appendChild(modal);

    modal.querySelectorAll('.loy-btn').forEach(btn => {
        btn.onclick = async () => {
            const choice = btn.dataset.choice;
            const replyEl = modal.querySelector('#loy-reply');
            modal.querySelectorAll('.loy-btn').forEach(b => b.disabled = true);
            replyEl.textContent = '...';
            replyEl.className = 'loy-reply';
            try {
                const res = await apiFetch('/api/loyalty/answer', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ question_id: question.id, choice }),
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                    replyEl.classList.add('success');
                    replyEl.textContent = data.reply || 'Запомнил.';
                    if (playerProfile) playerProfile.affinity = data.new_affinity;
                    try {
                        const m = await import('./main.js');
                        if (m.updateUI) m.updateUI();
                    } catch (_) {}
                    setTimeout(() => modal.remove(), 2500);
                } else {
                    replyEl.classList.add('error');
                    replyEl.textContent = data.detail || 'Ошибка';
                    modal.querySelectorAll('.loy-btn').forEach(b => b.disabled = false);
                }
            } catch (e) {
                replyEl.classList.add('error');
                replyEl.textContent = 'Сервер молчит';
                modal.querySelectorAll('.loy-btn').forEach(b => b.disabled = false);
            }
        };
    });
}