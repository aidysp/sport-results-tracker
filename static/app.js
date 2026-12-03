const METRIC_LABELS = {
    distance: { name: 'Дистанция', unit: 'м/км' },
    time: { name: 'Время', unit: 'сек/мин' },
    weight: { name: 'Вес', unit: 'кг' }
};

const resultsGrid = document.getElementById('resultsGrid');
const recordsGrid = document.getElementById('recordsGrid');
const sportFilter = document.getElementById('sportFilter');
const sortSelect = document.getElementById('sortSelect');
const chartContainer = document.getElementById('chartContainer');
const chartHint = document.getElementById('chartHint');

const modal = document.getElementById('resultModal');
const modalTitle = document.getElementById('modalTitle');
const resultForm = document.getElementById('resultForm');
const formError = document.getElementById('formError');

document.addEventListener('DOMContentLoaded', () => {
    loadAllData();
});

async function loadAllData() {
    await Promise.all([fetchResults(), fetchRecords()]);
}

async function fetchResults() {
    const sport = sportFilter.value;
    const sort = sortSelect.value;
    const params = new URLSearchParams();
    if (sport) params.append('sport', sport);
    if (sort) params.append('sort', sort);

    try {
        const res = await fetch(`/api/results?${params.toString()}`);
        const data = await res.json();
        renderResults(data);
        updateSportFilterOptions(data, sport);
        renderChart(data, sport);
    } catch (err) {
        console.error(err);
    }
}

async function fetchRecords() {
    try {
        const res = await fetch('/api/records');
        const records = await res.json();
        renderRecords(records);
    } catch (err) {
        console.error(err);
    }
}

function renderResults(items) {
    resultsGrid.innerHTML = '';
    if (items.length === 0) {
        resultsGrid.innerHTML = '<p class="hint-text">Записей пока нет. Добавьте первый результат!</p>';
        return;
    }

    items.forEach(item => {
        const card = document.createElement('article');
        card.className = 'card';

        const metricInfo = METRIC_LABELS[item.metric] || { name: item.metric, unit: '' };

        const header = document.createElement('div');
        header.className = 'card-header';

        const title = document.createElement('span');
        title.className = 'sport-title';
        title.textContent = item.sport;

        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = metricInfo.name;

        header.append(title, badge);

        const val = document.createElement('div');
        val.className = 'card-value';
        val.textContent = `${item.value} ${metricInfo.unit}`;

        const footer = document.createElement('div');
        footer.className = 'card-footer';

        const dateSpan = document.createElement('span');
        dateSpan.textContent = item.date;

        const actions = document.createElement('div');
        actions.className = 'card-actions';

        const editBtn = document.createElement('button');
        editBtn.className = 'btn btn-edit';
        editBtn.textContent = 'Изм.';
        editBtn.setAttribute('aria-label', `Редактировать ${item.sport}`);
        editBtn.onclick = () => openEditModal(item);

        const delBtn = document.createElement('button');
        delBtn.className = 'btn btn-danger';
        delBtn.textContent = 'Удалить';
        delBtn.setAttribute('aria-label', `Удалить ${item.sport}`);
        delBtn.onclick = () => deleteResult(item.id);

        actions.append(editBtn, delBtn);
        footer.append(dateSpan, actions);
        card.append(header, val, footer);
        resultsGrid.appendChild(card);
    });
}

function renderRecords(records) {
    recordsGrid.innerHTML = '';
    if (records.length === 0) {
        recordsGrid.innerHTML = '<p class="hint-text">Рекорды появятся после добавления первых тренировок.</p>';
        return;
    }

    records.forEach(rec => {
        const card = document.createElement('article');
        card.className = 'card record-card';
        const metricInfo = METRIC_LABELS[rec.metric] || { name: rec.metric, unit: '' };

        card.innerHTML = `
            <div class="card-header">
                <span class="sport-title">🏅 ${escapeHTML(rec.sport)}</span>
                <span class="badge">${metricInfo.name}</span>
            </div>
            <div class="card-value">${rec.value} ${metricInfo.unit}</div>
            <div class="card-footer">
                <span>Установлен: ${escapeHTML(rec.date)}</span>
            </div>
        `;
        recordsGrid.appendChild(card);
    });
}

function updateSportFilterOptions(items, currentSelected) {
    if (currentSelected !== '') return;
    const sports = [...new Set(items.map(i => i.sport))];
    sportFilter.innerHTML = '<option value="">Все виды спорта</option>';
    sports.forEach(sport => {
        const opt = document.createElement('option');
        opt.value = sport;
        opt.textContent = sport;
        sportFilter.appendChild(opt);
    });
}

function renderChart(items, selectedSport) {
    if (!selectedSport || items.length < 2) {
        chartContainer.classList.add('hidden');
        chartHint.classList.remove('hidden');
        chartHint.textContent = selectedSport 
            ? 'Для построения графика нужно минимум 2 записи по этому виду спорта.'
            : 'Выберите конкретный вид спорта в фильтре выше, чтобы увидеть график прогресса.';
        return;
    }

    chartHint.classList.add('hidden');
    chartContainer.classList.remove('hidden');

    const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date));
    const values = sorted.map(d => d.value);
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const range = maxVal - minVal || 1;

    const width = 700;
    const height = 220;
    const padX = 50;
    const padY = 30;

    const points = sorted.map((item, idx) => {
        const x = padX + (idx / (sorted.length - 1)) * (width - padX * 2);
        const y = height - padY - ((item.value - minVal) / range) * (height - padY * 2);
        return { x, y, item };
    });

    const polylinePoints = points.map(p => `${p.x},${p.y}`).join(' ');

    const circlesSVG = points.map(p => `
        <circle cx="${p.x}" cy="${p.y}" r="5" fill="#2563eb" />
        <text x="${p.x}" y="${p.y - 10}" text-anchor="middle" font-size="11" fill="#0f172a" font-weight="bold">${p.item.value}</text>
        <text x="${p.x}" y="${height - 8}" text-anchor="middle" font-size="10" fill="#64748b">${p.item.date.slice(5)}</text>
    `).join('');

    chartContainer.innerHTML = `
        <svg viewBox="0 0 ${width} ${height}" width="100%" height="220" role="img" aria-label="График динамики результатов">
            <line x1="${padX}" y1="${height - padY}" x2="${width - padX}" y2="${height - padY}" stroke="#cbd5e1" stroke-width="1"/>
            <polyline fill="none" stroke="#2563eb" stroke-width="3" points="${polylinePoints}" />
            ${circlesSVG}
        </svg>
    `;
}

document.getElementById('openModalBtn').onclick = () => {
    modalTitle.textContent = 'Добавить результат';
    resultForm.reset();
    document.getElementById('resultId').value = '';
    document.getElementById('dateInput').valueAsDate = new Date();
    formError.classList.add('hidden');
    modal.classList.remove('hidden');
};

function openEditModal(item) {
    modalTitle.textContent = 'Редактировать результат';
    document.getElementById('resultId').value = item.id;
    document.getElementById('sportInput').value = item.sport;
    document.getElementById('metricInput').value = item.metric;
    document.getElementById('valueInput').value = item.value;
    document.getElementById('dateInput').value = item.date;
    formError.classList.add('hidden');
    modal.classList.remove('hidden');
}

const closeModal = () => modal.classList.add('hidden');
document.getElementById('closeModalBtn').onclick = closeModal;
document.getElementById('cancelBtn').onclick = closeModal;

resultForm.onsubmit = async (e) => {
    e.preventDefault();
    formError.classList.add('hidden');

    const id = document.getElementById('resultId').value;
    const payload = {
        sport: document.getElementById('sportInput').value.trim(),
        metric: document.getElementById('metricInput').value,
        value: parseFloat(document.getElementById('valueInput').value),
        date: document.getElementById('dateInput').value
    };

    if (payload.value <= 0 || isNaN(payload.value)) {
        showError('Значение должно быть строго больше 0');
        return;
    }

    const url = id ? `/api/results/${id}` : '/api/results';
    const method = id ? 'PUT' : 'POST';

    try {
        const res = await fetch(url, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const errData = await res.json();
            showError(errData.error || 'Ошибка сохранения');
            return;
        }

        closeModal();
        sportFilter.value = '';
        await loadAllData();
    } catch (err) {
        showError('Ошибка соединения с сервером');
    }
};

async function deleteResult(id) {
    if (!confirm('Удалить этот результат?')) return;
    try {
        const res = await fetch(`/api/results/${id}`, { method: 'DELETE' });
        if (res.ok) {
            sportFilter.value = '';
            await loadAllData();
        }
    } catch (err) {
        alert('Не удалось удалить запись');
    }
}

function showError(msg) {
    formError.textContent = msg;
    formError.classList.remove('hidden');
}

function escapeHTML(str) {
    return str.replace(/[&<>'"]/g, tag => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[tag]));
}

sportFilter.onchange = fetchResults;
sortSelect.onchange = fetchResults;

