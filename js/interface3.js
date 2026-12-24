const TableCore = (typeof window !== 'undefined' && window.TableCore) ? window.TableCore : null;
if (!TableCore) {
    console.error('TanStack TableCore is not loaded. Check network access to unpkg.com.');
}

const {
    createColumnHelper,
    createTable,
    getCoreRowModel,
    getFilteredRowModel,
    getSortedRowModel,
} = TableCore || {};

function flexRender(comp, props) {
    if (typeof comp === 'function') return comp(props);
    return comp ?? '';
}

function parseMaybeNumber(v) {
    const s = String(v ?? '').trim();
    if (!s) return null;
    const cleaned = s.replace(/[^\d.-]/g, '');
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
}

function isHeaderRow(r) {
    if (!Array.isArray(r) || r.length < 1) return false;
    const c0 = String(r[0]).trim().toLowerCase();
    return c0 === 'id_programme' || c0.indexOf('id_') === 0;
}

function isResultatsHeaderRow(r) {
    if (!Array.isArray(r) || r.length < 2) return false;
    const c0 = String(r[0]).trim();
    const c1 = String(r[1]).trim();
    return c0 === 'ID_Resultat' || c1 === 'ID_Programme';
}

// Supprime les zéros de tête d'un nombre ("010" -> "10", "03" -> "3", "0100" -> "100")
function stripLeadingZeros(v) {
    if (v === undefined || v === null) return v;
    return String(v).replace(/^0+(?=\d)/, '');
}

// Affichage d'un compteur : retire les zéros de tête ("010" -> "10"), "—" si vide
function formatCount(v) {
    if (v === undefined || v === null || String(v).trim() === '') return '—';
    return stripLeadingZeros(String(v).trim());
}

const NUMERIC_STAT_IDS = ['res-w-in', 'res-w-ni', 'res-nw-in', 'res-nw-ni', 'res-emp-dec', 'res-emp-ndec', 'res-participants'];

function statVal(id) {
    const el = document.getElementById(id);
    return el ? el.value.trim() : '';
}

function setStatVal(id, v) {
    const el = document.getElementById(id);
    if (!el) return;
    let out = v === undefined || v === null ? '' : String(v);
    if (NUMERIC_STAT_IDS.indexOf(id) !== -1) out = stripLeadingZeros(out);
    el.value = out;
}

    function sanitizeAmountText(v) {
        const raw = String(v === undefined || v === null ? '' : v);
        const normalizedSep = raw.replace(/[.;:،؛'"’‘“”]/g, ',');
        const kept = normalizedSep.replace(/[^\d,]/g, '');
        return kept.replace(/,{2,}/g, ',').replace(/^,/, '').replace(/^0+(?=\d)/, '');
    }

    function parseMaybeAmount(v) {
        const s = String(v ?? '').trim();
        if (!s) return null;
        const cleaned = s.replace(/[^\d]/g, '');
        if (!cleaned) return null;
        const n = Number(cleaned);
        return Number.isFinite(n) ? n : null;
    }

    // Reference format: 1 250 500 (no trailing decimals added)
    // Separator = espace insécable (U+00A0) : même rendu qu'une espace, mais
    // garde l'ordre des chiffres en contexte RTL (sinon "7 000" s'affiche "000 7").
    function formatMontant(v) {
        const n = parseMaybeAmount(v);
        if (n === null) return '';
        const intPart = String(Math.trunc(n));
        return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
    }

function initAmountInputs() {
    const ids = ['res-manq-tot', 'res-manq-ok', 'res-manq-nok'];
    ids.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('input', () => {
            const next = sanitizeAmountText(el.value);
            if (el.value !== next) el.value = next;
        });
        el.addEventListener('blur', () => {
            const next = sanitizeAmountText(el.value);
            if (el.value !== next) el.value = next;
        });
    });
}

function findColumnIndex(headers, names) {
    for (let i = 0; i < headers.length; i++) {
        const h = String(headers[i] || '').trim().toLowerCase().replace(/\s+/g, '_');
        for (const n of names) {
            if (h === n || h.indexOf(n) !== -1) return i;
        }
    }
    return -1;
}

document.addEventListener('DOMContentLoaded', async () => {
    if (!TableCore) return;
    const postAction = window.postAction;
    const bootstrap = window.bootstrap;

    const theadEl = document.getElementById('results-thead');
    const tbodyEl = document.getElementById('results-tbody');
    const resultsTotalEl = document.getElementById('results-total');
    const resultsTableWrap = document.getElementById('results-table-wrap');
    const resultsTableLoader = document.getElementById('results-table-loader');

    const filterTypeEl = document.getElementById('filter-type');
    const filterBrEl = document.getElementById('filter-br');
    const filterZoneEl = document.getElementById('filter-zone');
    const filterStatusEl = document.getElementById('filter-status');
    const filterYearEl = document.getElementById('filter-year');
    const btnResetEl = document.getElementById('btn-filters-reset');
    const btnExportXlsx = document.getElementById('btn-export-xlsx');
    const btnExportPdf = document.getElementById('btn-export-pdf');
    const paginationWrap = document.getElementById('results-pagination');
    const btnPrevPage = document.getElementById('res-prev');
    const btnNextPage = document.getElementById('res-next');
    const resPages = document.getElementById('res-pages');

    let user = null;
    try {
        user = (typeof window.getCurrentUser === 'function') ? window.getCurrentUser() : JSON.parse(localStorage.getItem('campagnes_currentUser') || 'null');
    } catch {}
    if (!user || !user.token) {
        window.location.href = 'index.html';
        return;
    }

    // Admin pages: admins see all bureaus, visionnaires see their own bureau only (read-only)
    const _ut3 = (user.userType || '').trim().toLowerCase();
    if (_ut3 !== 'admin' && _ut3 !== 'visionnaire') {
        window.location.href = 'main-page.html';
        return;
    }
    const isVisionnaire = _ut3 === 'visionnaire';
    const visionBr = isVisionnaire ? String(user.codeBr || '').trim() : '';
    if (isVisionnaire) {
        // Read-only view: no user management link
        var _unav3 = document.querySelector('a[href="users_management.html"]');
        if (_unav3) _unav3.style.display = 'none';
    }

    if (typeof window !== 'undefined' && typeof window.isSessionExpired === 'function' && window.isSessionExpired()) {
        if (typeof window.logoutToLogin === 'function') window.logoutToLogin();
        else window.location.href = 'index.html';
        return;
    }

    const userInfoEl = document.getElementById('user-info');
    if (userInfoEl) {
        const name = user.frName || user.arName || '';
        userInfoEl.textContent = name ? String(name).trim() : '--';
    }
    document.getElementById('btn-logout')?.addEventListener('click', () => {
        if (typeof window.logoutToLogin === 'function') window.logoutToLogin();
    });

    function setResultsLoading(isLoading) {
        if (resultsTableWrap) resultsTableWrap.classList.toggle('is-loading', Boolean(isLoading));
        if (resultsTableLoader) resultsTableLoader.setAttribute('aria-hidden', isLoading ? 'false' : 'true');
    }

    let bureauMap = new Map();
    let programmeIdsWithResultats = new Set();
    const resultatsCache = new Map();
    const statsModalEl = document.getElementById('modal-stats-campagne');
    const statsModal = bootstrap ? bootstrap.Modal.getOrCreateInstance(statsModalEl) : null;
    let currentProgrammeRow = null;
    let currentResultatId = null;

    const choiceSelectOpts = {
        searchEnabled: false,
        shouldSort: false,
        itemSelectText: '',
        allowHTML: false,
        position: 'bottom',
    };
    if (filterTypeEl && typeof window !== 'undefined' && window.Choices) {
        try {
            new window.Choices(filterTypeEl, choiceSelectOpts);
        } catch {}
    }
    if (filterStatusEl && typeof window !== 'undefined' && window.Choices) {
        try { new window.Choices(filterStatusEl, choiceSelectOpts); } catch {}
    }
    let choicesYear = null;
    if (filterYearEl && typeof window !== 'undefined' && window.Choices) {
        try { choicesYear = new window.Choices(filterYearEl, { ...choiceSelectOpts, searchEnabled: false }); } catch {}
    }

    let serverYear = null;
    function extractYearFromDate(val) {
        const s = String(val || '').trim();
        return s.length >= 4 ? s.substring(0, 4) : '';
    }
    function populateYearFilter() {
        if (!filterYearEl) return;
        const years = new Set();
        for (const row of rowsAll) {
            const prog = row.programmeRow;
            const y = extractYearFromDate(prog?.[5]) || extractYearFromDate(prog?.[4]);
            if (y) years.add(y);
        }
        const sorted = [...years].sort((a, b) => b.localeCompare(a));
        const prev = filterYearEl.value;
        filterYearEl.innerHTML = '<option value="">الكل</option>';
        for (const y of sorted) {
            const opt = document.createElement('option');
            opt.value = y;
            opt.textContent = y;
            filterYearEl.appendChild(opt);
        }
        if (prev && sorted.includes(prev)) {
            filterYearEl.value = prev;
        } else if (serverYear && sorted.includes(String(serverYear))) {
            filterYearEl.value = String(serverYear);
        }
        if (choicesYear) {
            try { choicesYear.destroy(); } catch {}
            choicesYear = null;
        }
        if (filterYearEl && typeof window !== 'undefined' && window.Choices) {
            try { choicesYear = new window.Choices(filterYearEl, { ...choiceSelectOpts, searchEnabled: false }); } catch {}
        }
    }

    function populateBrFilter() {
        if (!filterBrEl) return;
        if (isVisionnaire && visionBr) {
            // Locked to their own bureau
            filterBrEl.value = visionBr;
            try { filterBrEl.disabled = true; } catch {}
            return;
        }
        filterBrEl.value = '';
    }

    initAmountInputs();

    function populateModalFromCache(progRow) {
        currentResultatId = null;
        const pid = String(progRow[0] ?? '').trim();
        const data = resultatsCache.get(pid) || null;

        setStatVal('res-type-hamla', progRow[2]);
        setStatVal('res-activite-zone', progRow[3]);
        // Full text on hover (long activity names)
        try {
            const _t = document.getElementById('res-type-hamla');
            if (_t) _t.title = _t.value;
            const _z = document.getElementById('res-activite-zone');
            if (_z) {
                _z.title = _z.value;
                // Grow to fit the whole text (works even while modal hidden)
                try { _z.rows = Math.min(6, Math.max(2, Math.ceil(String(_z.value).length / 55))); } catch {}
            }
        } catch {}

        if (data && data.length >= 2) {
            currentResultatId = data[0] != null && String(data[0]).trim() !== '' ? String(data[0]).trim() : null;
            setStatVal('res-w-in', data[2]);
            setStatVal('res-w-ni', data[3]);
            setStatVal('res-nw-in', data[4]);
            setStatVal('res-nw-ni', data[5]);
            setStatVal('res-emp-dec', data[6]);
            setStatVal('res-emp-ndec', data[7]);
            if (data.length >= 12) {
                setStatVal('res-manq-tot', formatMontant(data[8]));
                setStatVal('res-manq-ok', formatMontant(data[9]));
                setStatVal('res-manq-nok', formatMontant(data[10]));
                setStatVal('res-participants', data[11]);
            } else {
                setStatVal('res-manq-tot', '');
                setStatVal('res-manq-ok', formatMontant(data[8]));
                setStatVal('res-manq-nok', formatMontant(data[9]));
                setStatVal('res-participants', data.length > 10 ? data[10] : '');
            }
        } else {
            setStatVal('res-w-in', '');
            setStatVal('res-w-ni', '');
            setStatVal('res-nw-in', '');
            setStatVal('res-nw-ni', '');
            setStatVal('res-emp-dec', '');
            setStatVal('res-emp-ndec', '');
            setStatVal('res-manq-tot', '');
            setStatVal('res-manq-ok', '');
            setStatVal('res-manq-nok', '');
            setStatVal('res-participants', '');
        }
    }

    function openStatsModal(programmeRow) {
        if (!statsModal) return;
        currentProgrammeRow = programmeRow;
        const pid = String(programmeRow[0] ?? '').trim();
        const elType = document.getElementById('modal-prog-type');
        const elZone = document.getElementById('modal-prog-zone');
        const elPeriod = document.getElementById('modal-prog-period');
        const elEff = document.getElementById('modal-prog-effectif');
        if (elType) elType.textContent = programmeRow[2] ?? '';
        if (elZone) elZone.textContent = programmeRow[3] ?? '';
        if (elPeriod) elPeriod.innerHTML = `<span dir="ltr">${programmeRow[4] ?? ''} ⟻ ${programmeRow[5] ?? ''}</span>`;
        if (elEff) elEff.textContent = programmeRow[6] != null ? stripLeadingZeros(programmeRow[6]) : '';
        populateModalFromCache(programmeRow);
        statsModal.show();
    }

    const columnHelper = createColumnHelper();

    const columns = [
        columnHelper.accessor('br', {
            id: 'br',
            header: () => 'BR',
            cell: (info) => String(info.getValue() ?? '—'),
            filterFn: 'includesString',
        }),
        columnHelper.accessor('typeCampagne', {
            id: 'typeCampagne',
            header: () => 'نوع الحملة',
            cell: (info) => {
                const v = String(info.getValue() ?? '').trim();
                let cls = 'badge campagne-type-badge';
                if (v === 'لا شيء' || v === '') cls += ' campagne-type-badge--rien';
                else if (v === 'جغرافية') cls += ' campagne-type-badge--geo';
                return `<span class="${cls}">${v}</span>`;
            },
            filterFn: 'includesString',
        }),
        columnHelper.accessor('zone', {
            id: 'zone',
            header: () => 'نوع النشاط / المنطقة الجغرافية',
            cell: (info) => window.renderZoneActivity(info.getValue()),
            filterFn: 'includesString',
        }),
        columnHelper.accessor('periode', {
            id: 'periode',
            header: () => 'الفترة الزمنية',
            cell: (info) => `<span dir="ltr">${info.getValue() ?? '—'}</span>`,
            filterFn: 'includesString',
        }),
        columnHelper.accessor('effectif', {
            id: 'effectif',
            header: () => 'عدد المراقبين',
            cell: (info) => formatCount(info.getValue()),
            filterFn: (row, columnId, filterValue) => {
                const min = filterValue === '' || filterValue == null ? null : Number(filterValue);
                if (min == null || !Number.isFinite(min)) return true;
                const v = parseMaybeNumber(row.getValue(columnId)) ?? 0;
                return v >= min;
            },
            sortingFn: (a, b) => (parseMaybeNumber(a.getValue('effectif')) ?? 0) - (parseMaybeNumber(b.getValue('effectif')) ?? 0),
        }),
    ];

    const TABLE_COLS = 5;

    let table = null;
    let tableState = null;
    let rowsAll = [];
    let resultsPageSize = 5;
    let resultsPage = 1;
    let pageFit = null;

    function totalResultsPages(totalRows) {
        return Math.max(1, Math.ceil((totalRows || 0) / resultsPageSize));
    }

    function renderResultsPage(page) {
        if (!table) return;
        const totalRows = (table.getRowModel()?.rows || []).length;
        const pages = totalResultsPages(totalRows);
        resultsPage = Math.min(Math.max(1, page), pages);
        renderTanstackTable();
    }

    function updateResultsPaginationUI(totalRows) {
        const pages = totalResultsPages(totalRows);
        const show = (totalRows || 0) > resultsPageSize;
        if (paginationWrap) paginationWrap.classList.toggle('d-none', !show);
        if (btnPrevPage) btnPrevPage.disabled = resultsPage <= 1;
        if (btnNextPage) btnNextPage.disabled = resultsPage >= pages;
        if (resPages) {
            resPages.innerHTML = '';
            if (show) {
                // Fenêtre glissante : 15 numéros de page maximum autour de la page courante
                const MAX_PAGE_BTNS = 15;
                const start = Math.max(1, Math.min(resultsPage - Math.floor(MAX_PAGE_BTNS / 2), pages - MAX_PAGE_BTNS + 1));
                const end = Math.min(pages, start + MAX_PAGE_BTNS - 1);
                for (let i = start; i <= end; i++) {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'programmes-page-number' + (i === resultsPage ? ' is-active' : '');
                    btn.textContent = i;
                    btn.addEventListener('click', () => renderResultsPage(i));
                    resPages.appendChild(btn);
                }
            }
        }
    }

    btnPrevPage?.addEventListener('click', () => renderResultsPage(resultsPage - 1));
    btnNextPage?.addEventListener('click', () => renderResultsPage(resultsPage + 1));

    // Lignes par page adaptées à la hauteur disponible du tableau (viewport)
    if (typeof window.createTablePageFit === 'function') {
        pageFit = window.createTablePageFit({
            wrap: () => resultsTableWrap,
            getSize: () => resultsPageSize,
            setSize: (n) => { resultsPageSize = n; },
            getPage: () => resultsPage,
            setPage: (p) => { resultsPage = p; },
            getTotalRows: () => (table ? table.getRowModel().rows.length : 0),
            isReady: () => rowsAll.length > 0 && !!resultsTableWrap && !resultsTableWrap.classList.contains('is-loading'),
            render: () => renderTanstackTable(),
        });
    }

    function updateTotalUI(countAll, countFiltered) {
        if (!resultsTotalEl) return;
        if (countAll === 0) {
            resultsTotalEl.textContent = '';
            return;
        }
        resultsTotalEl.textContent =
            countAll === countFiltered ? `${countAll} ${countAll > 1 ? 'حملات' : 'حملة'}` : `${countFiltered} / ${countAll} حملات`;
    }

    function renderTanstackTable() {
        if (!table || !theadEl || !tbodyEl) return;

        const getSortingState = () => {
            try {
                const s = table.getState ? table.getState().sorting : (table.options?.state?.sorting ?? []);
                return Array.isArray(s) ? s : [];
            } catch {
                return [];
            }
        };
        const setSortingState = (next) => {
            tableState = { ...(tableState || {}), sorting: next };
            table.setOptions((prev) => ({
                ...prev,
                state: {
                    ...(prev.state || {}),
                    sorting: next,
                },
            }));
        };

        theadEl.innerHTML = '';
        const headerGroups = table.getHeaderGroups();

        headerGroups.forEach((hg) => {
            const tr = document.createElement('tr');
            tr.className = 'results-head-top';
            hg.headers.forEach((header) => {
                const th = document.createElement('th');
                th.colSpan = header.colSpan;
                th.rowSpan = header.rowSpan || 1;
                th.className = header.isPlaceholder ? 'is-placeholder' : '';
                if (!header.isPlaceholder) {
                    const canSort = header.column.getCanSort();
                    const div = document.createElement('div');
                    div.className = canSort ? 'results-th-sortable' : 'results-th-static';
                    if (canSort) {
                        div.setAttribute('role', 'button');
                        div.tabIndex = 0;
                        const toggle = () => {
                            const id = header.column.id;
                            const cur = getSortingState();
                            const curEntry = cur.find((x) => x && x.id === id);
                            let next = [];
                            if (!curEntry) next = [{ id, desc: false }];
                            else next = [{ id, desc: !curEntry.desc }];
                            setSortingState(next);
                            resultsPage = 1;
                            renderTanstackTable();
                        };
                        div.addEventListener('click', toggle);
                        div.addEventListener('keydown', (e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggle();
                            }
                        });
                    }
                    div.innerHTML = flexRender(header.column.columnDef.header, header.getContext());
                    const s = header.column.getIsSorted();
                    if (s) {
                        const badge = document.createElement('span');
                        badge.className = 'results-sort-indicator';
                        badge.textContent = s === 'asc' ? '▼' : '▲';
                        div.appendChild(badge);
                    }
                    th.appendChild(div);
                }
                tr.appendChild(th);
            });
            theadEl.appendChild(tr);
        });

        const rowModel = table.getRowModel();
        tbodyEl.innerHTML = '';
        if (!rowModel.rows.length) {
            tbodyEl.innerHTML = `<tr><td colspan="${TABLE_COLS}" class="text-center text-muted">لا توجد نتائج</td></tr>`;
            updateTotalUI(rowsAll.length, 0);
            updateResultsPaginationUI(0);
            if (pageFit) pageFit.schedule();
            return;
        }
        updateTotalUI(rowsAll.length, rowModel.rows.length);

        const totalFiltered = rowModel.rows.length;
        const pages = totalResultsPages(totalFiltered);
        if (resultsPage > pages) resultsPage = pages;
        updateResultsPaginationUI(totalFiltered);

        const start = (resultsPage - 1) * resultsPageSize;
        const pageRows = rowModel.rows.slice(start, start + resultsPageSize);

        pageRows.forEach((row) => {
            const tr = document.createElement('tr');
            const programmeId = String(row.original?.programmeId ?? '').trim();
            const hasResultats = programmeIdsWithResultats.has(programmeId);
            if (hasResultats) {
                tr.className = 'results-row-with-resultats results-row-clickable';
                tr.setAttribute('role', 'button');
                tr.tabIndex = 0;
                tr.addEventListener('click', () => {
                    if (row.original?.programmeRow) openStatsModal(row.original.programmeRow);
                });
                tr.addEventListener('keydown', (e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && row.original?.programmeRow) {
                        e.preventDefault();
                        openStatsModal(row.original.programmeRow);
                    }
                });
                tr.setAttribute('aria-label', 'عرض إحصائيات هذه الحملة');
            }

            row.getVisibleCells().forEach((cell) => {
                const td = document.createElement('td');
                td.innerHTML = flexRender(cell.column.columnDef.cell, cell.getContext());
                if (cell.column.id === 'zone') td.title = String(cell.getValue() ?? '');
                tr.appendChild(td);
            });
            tbodyEl.appendChild(tr);
        });

        // Hauteur disponible → nombre de lignes par page
        if (pageFit) pageFit.schedule();
    }

    function applyFiltersToState() {
        if (!table) return;

        const type = (filterTypeEl?.value || '').trim();
        const br = (filterBrEl?.value || '').trim();
        const zone = (filterZoneEl?.value || '').trim();
        const status = (filterStatusEl?.value || '').trim();
        const year = (filterYearEl?.value || '').trim();

        const nextColumnFilters = [];
        if (type) nextColumnFilters.push({ id: 'typeCampagne', value: type });
        if (br) nextColumnFilters.push({ id: 'br', value: br });
        if (zone) nextColumnFilters.push({ id: 'zone', value: zone });

        table.setOptions((prev) => ({
            ...prev,
            state: {
                ...prev.state,
                globalFilter: '',
                columnFilters: nextColumnFilters,
            },
        }));

        let filtered = rowsAll;
        if (type) filtered = filtered.filter((r) => r.typeCampagne === type);
        if (br) filtered = filtered.filter((r) => String(r.br).toLowerCase().includes(br.toLowerCase()));
        if (zone) filtered = filtered.filter((r) => String(r.zone).toLowerCase().includes(zone.toLowerCase()));
        if (status === 'realized') filtered = filtered.filter((r) => programmeIdsWithResultats.has(String(r.programmeId).trim()));
        if (status === 'not-realized') filtered = filtered.filter((r) => !programmeIdsWithResultats.has(String(r.programmeId).trim()));
        if (year) {
            filtered = filtered.filter((r) => {
                const prog = r.programmeRow;
                const ry = extractYearFromDate(prog?.[5]) || extractYearFromDate(prog?.[4]);
                return ry === year;
            });
        }

        table.setOptions((prev) => ({
            ...prev,
            data: filtered,
            state: {
                ...prev.state,
                globalFilter: '',
                columnFilters: [],
            },
        }));
        resultsPage = 1;
        renderTanstackTable();
    }

    function bindFilterHandlers() {
        filterTypeEl?.addEventListener('change', applyFiltersToState);
        filterBrEl?.addEventListener('input', applyFiltersToState);
        filterZoneEl?.addEventListener('input', applyFiltersToState);
        filterStatusEl?.addEventListener('change', applyFiltersToState);
        filterYearEl?.addEventListener('change', applyFiltersToState);
        btnResetEl?.addEventListener('click', () => {
            if (filterTypeEl) filterTypeEl.value = '';
            if (filterBrEl && !isVisionnaire) filterBrEl.value = '';
            if (isVisionnaire && filterBrEl && visionBr) { filterBrEl.value = visionBr; }
            if (filterZoneEl) filterZoneEl.value = '';
            if (filterStatusEl) filterStatusEl.value = '';
            const resetYear = serverYear ? String(serverYear) : '';
            if (filterYearEl) filterYearEl.value = resetYear;
            if (choicesYear) {
                try { choicesYear.setChoiceByValue(resetYear); } catch {}
            }
            applyFiltersToState();
        });
    }
    bindFilterHandlers();

    function buildExportRowsFromTable() {
        if (!table) return [];
        const rowModel = table.getRowModel();
        const rows = rowModel?.rows || [];
        return rows.map((r) => r.original || {});
    }

    async function exportToXlsx() {
        if (typeof window === 'undefined' || !window.exportStyledAoA) {
            alert('XLSX library not loaded.');
            return;
        }
        const data = buildExportRowsFromTable();
        const headers = [
            'BR',
            'نوع الحملة',
            'نوع النشاط / المنطقة الجغرافية',
            'الفترة الزمنية',
            'عدد المراقبين',
        ];
        const aoa = [
            headers,
            ...data.map((r) => [
                r.br ?? '',
                r.typeCampagne ?? '',
                r.zone ?? '',
                r.periode ?? '',
                r.effectif ?? '',
            ]),
        ];

        const filename = `campagnes_${new Date().toISOString().slice(0, 10)}.xlsx`;
        const ok = await window.exportStyledAoA(filename, 'Campagnes', aoa);
        if (!ok) alert('XLSX library not loaded.');
    }

    function exportToPdf() {
        const tableEl = document.querySelector('.page-admin .results-table');
        if (!tableEl || !table) return;

        const filenameBase = `campagnes_${new Date().toISOString().slice(0, 10)}`;

        const theadSrc = tableEl.querySelector('thead');
        const theadClone = theadSrc ? theadSrc.cloneNode(true) : null;
        if (theadClone) theadClone.querySelectorAll('.results-sort-indicator').forEach((el) => el.remove());
        const theadHtml = theadClone ? theadClone.outerHTML : '';

        const rowModel = table.getRowModel();
        const rows = rowModel?.rows || [];
        const tbodyHtml =
            rows.length === 0
                ? `<tbody><tr><td colspan="${TABLE_COLS}" style="text-align:center;color:#777;">لا توجد نتائج</td></tr></tbody>`
                : `<tbody>${rows
                      .map((row) => {
                          const tds = row
                              .getVisibleCells()
                              .map((cell) => `<td>${flexRender(cell.column.columnDef.cell, cell.getContext())}</td>`)
                              .join('');
                          return `<tr>${tds}</tr>`;
                      })
                      .join('')}</tbody>`;

        const tableHtml = `<table class="${tableEl.className}" dir="rtl">${theadHtml}${tbodyHtml}</table>`;

        const totalCount = rows.length;
        const totalLabel = totalCount === 1 ? 'حملة' : 'حملات';
        const totalBadge = `<span style="position:absolute;left:10mm;font-size:14pt;font-weight:700;">${totalCount} ${totalLabel}</span>`;

        const html = `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="utf-8" />
    <title>${filenameBase}</title>
    <style>
      @page { size: A4 landscape; margin: 10mm; }
      body { font-family: Arial, "Segoe UI", Tahoma, sans-serif; direction: rtl; color: #111; }
      h1 { text-align: center; font-size: 18pt; margin: 0 0 10mm 0; position: relative; }
      table { width: 100%; border-collapse: collapse; table-layout: fixed; }
      thead th { background: #f2f2f2; font-weight: 700; }
      th, td { border: 1px solid #999; padding: 4px 6px; font-size: 9pt; text-align: center; word-wrap: break-word; }
      tr { page-break-inside: avoid; break-inside: avoid; }
    </style>
  </head>
  <body>
    <h1>${totalBadge}جميع الحملات</h1>
    ${tableHtml}
    <script>
      (function () {
        try { document.title = "${filenameBase}"; } catch (e) {}
        var hasInvokedPrint = false;
        function closeMeSoon() {
          setTimeout(function () {
            try { window.close(); } catch (e) {}
          }, 120);
        }
        window.onafterprint = closeMeSoon;
        if (window.matchMedia) {
          var mql = window.matchMedia('print');
          var handler = function (e) {
            if (hasInvokedPrint && e && e.matches === false) closeMeSoon();
          };
          if (mql && typeof mql.addEventListener === 'function') mql.addEventListener('change', handler);
          else if (mql && typeof mql.addListener === 'function') mql.addListener(handler);
        }
        window.addEventListener('focus', function () {
          if (hasInvokedPrint) closeMeSoon();
        });
        window.onload = function () {
          setTimeout(function () {
            window.focus();
            hasInvokedPrint = true;
            window.print();
          }, 200);
        };
      })();
    <\/script>
  </body>
</html>`;

        const win = window.open('', '_blank');
        if (!win) {
            alert('Popup blocked. Please allow popups to export PDF.');
            return;
        }
        win.document.open();
        win.document.write(html);
        win.document.close();
    }

    btnExportXlsx?.addEventListener('click', exportToXlsx);
    btnExportPdf?.addEventListener('click', exportToPdf);

    async function loadAndBuildTable() {
        setResultsLoading(true);
        if (tbodyEl) tbodyEl.innerHTML = '';
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            setResultsLoading(false);
            if (tbodyEl) tbodyEl.innerHTML = `<tr><td colspan="${TABLE_COLS}" class="text-center text-muted">Pas de connexion internet</td></tr>`;
            return;
        }

        let progRes = null;
        let bureauxRes = null;
        let resultatsRes = null;
        try {
            [progRes, bureauxRes, resultatsRes] = await Promise.all([
                postAction('getAdminSheet', { sheet: 'Programmes' }),
                postAction('getAdminSheet', { sheet: 'Bureaux' }),
                postAction('getAdminSheet', { sheet: 'Resultats' }),
            ]);
        } catch (e) {
            setResultsLoading(false);
            if (tbodyEl) tbodyEl.innerHTML = `<tr><td colspan="${TABLE_COLS}" class="text-center text-muted">Erreur réseau</td></tr>`;
            return;
        }

        if (!progRes || !progRes.ok || !Array.isArray(progRes.rows)) {
            if (progRes && progRes.error === 'unauthorized') {
                if (typeof window !== 'undefined' && typeof window.logoutToLogin === 'function') window.logoutToLogin();
                else window.location.href = 'index.html';
                return;
            }
            setResultsLoading(false);
            const isOffline =
                (typeof navigator !== 'undefined' && navigator.onLine === false) ||
                !progRes ||
                (progRes && (progRes.error === 'network_error' || progRes.error === 'http_error'));
            if (tbodyEl) {
                tbodyEl.innerHTML = `<tr><td colspan="${TABLE_COLS}" class="text-center text-muted">${
                    isOffline ? 'Pas de connexion internet' : 'Impossible de charger les programmes (API).'
                }</td></tr>`;
            }
            return;
        }

        bureauMap = new Map();
        if (bureauxRes && bureauxRes.ok && Array.isArray(bureauxRes.rows)) {
            const bHeaders = bureauxRes.rows[0] || [];
            const bData = bureauxRes.rows.slice(1);
            const codeIdx = findColumnIndex(bHeaders, ['code_bureau', 'code_br', 'code', 'bureau_code']);
            const nameIdx = findColumnIndex(bHeaders, ['nom_bureau', 'bureau_name', 'name']);
            for (const r of bData) {
                if (!r) continue;
                const code = codeIdx >= 0 ? String(r[codeIdx] || '').trim() : '';
                const name = nameIdx >= 0 ? String(r[nameIdx] || '').trim() : code;
                if (code) bureauMap.set(code, name);
            }
        }
        populateBrFilter();

        programmeIdsWithResultats = new Set();
        resultatsCache.clear();
        if (resultatsRes && resultatsRes.ok && Array.isArray(resultatsRes.rows)) {
            for (const r of resultatsRes.rows) {
                if (!r || isResultatsHeaderRow(r) || r.length < 2) continue;
                const pid = String(r[1]).trim();
                if (pid) {
                    programmeIdsWithResultats.add(pid);
                    resultatsCache.set(pid, r);
                }
            }
        }

        rowsAll = [];
        progRes.rows.forEach((r) => {
            if (!r || !r.length || isHeaderRow(r)) return;
            const id = String(r[0] ?? '').trim();
            if (!id) return;
            const brCode = String(r[1] ?? '').trim();
            const brName = bureauMap.get(brCode) || '';
            const brLabel = brName ? `${brCode} - ${brName}` : brCode;
            rowsAll.push({
                programmeId: id,
                br: brLabel,
                programmeRow: r,
                typeCampagne: r[2] ?? '',
                zone: r[3] ?? '',
                periode: `${r[4] ?? ''} ⟻ ${r[5] ?? ''}`,
                effectif: r[6] ?? '',
            });
        });

        // Visionnaires: restrict to their own bureau (exact code match)
        if (isVisionnaire && visionBr) {
            rowsAll = rowsAll.filter((r) => r && r.programmeRow && String(r.programmeRow[1] || '').trim() === visionBr);
        }

        const resolvedOptions = {
            data: rowsAll,
            columns,
            globalFilterFn: (row, columnId, filterValue) => {
                const q = String(filterValue ?? '').trim().toLowerCase();
                if (!q) return true;
                const r = row.original;
                const hay = [r.br, r.typeCampagne, r.zone, r.periode, r.effectif]
                    .map((v) => String(v ?? '').toLowerCase())
                    .join(' ');
                return hay.includes(q);
            },
            getCoreRowModel: getCoreRowModel(),
            getFilteredRowModel: getFilteredRowModel(),
            getSortedRowModel: getSortedRowModel(),
            state: {},
            onStateChange: () => {},
            renderFallbackValue: null,
        };

        table = createTable(resolvedOptions);
        tableState = table.initialState;
        table.setOptions((prev) => ({
            ...prev,
            ...resolvedOptions,
            state: {
                ...tableState,
                sorting: [{ id: 'br', desc: false }],
                globalFilter: '',
            },
            onStateChange: (updater) => {
                if (typeof updater === 'function') {
                    tableState = updater(tableState);
                } else {
                    tableState = updater;
                }
                table.setOptions((p2) => ({ ...p2, state: { ...tableState, ...p2.state } }));
                renderTanstackTable();
            },
        }));

        populateYearFilter();
        applyFiltersToState();
        renderTanstackTable();
        setResultsLoading(false);
    }

    if (typeof window.getServerYear === 'function') {
        serverYear = await window.getServerYear();
    }
    await loadAndBuildTable();
});
