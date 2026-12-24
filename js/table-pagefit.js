/* ── Table page-fit : nombre de lignes par page adapté à la hauteur du viewport ──
   Même principe que l'app courriers : on mesure la hauteur réellement disponible
   dans le conteneur du tableau (en-tête + pied déduits) et on divise par la
   hauteur d'une ligne. Le tableau remplit ainsi l'écran sans dépasser le viewport
   (pas de scroll vertical de page) et sans laisser un grand vide sous les lignes.
   La première ligne visible est conservée comme ancre lors d'un redimensionnement. */
(function () {
    if (window.createTablePageFit) return;

    window.createTablePageFit = function (opts) {
        opts = opts || {};
        const getWrap = opts.wrap;
        const getSize = opts.getSize;
        const setSize = opts.setSize;
        const getPage = opts.getPage;
        const setPage = opts.setPage;
        const getTotalRows = opts.getTotalRows || function () { return 0; };
        const isReady = opts.isReady || function () { return true; };
        const render = opts.render;
        const minRows = opts.min || 1;
        const maxRows = opts.max || 50;
        const reserve = opts.reserve == null ? 2 : opts.reserve;

        let raf = 0;
        let ro = null;
        let initialized = false;
        // Hauteur de ligne stable : mesurée une fois par largeur de tableau, puis
        // réutilisée pour toutes les pages (sinon la taille de page varie selon
        // les lignes de la page courante et la pagination saute).
        let cachedRowH = 0;
        let cachedWrapW = -1;

        function computeCapacity() {
            const wrap = typeof getWrap === 'function' ? getWrap() : getWrap;
            if (!wrap) return 0;
            const thead = wrap.querySelector('thead');
            const tbody = wrap.querySelector('tbody');
            if (!thead || !tbody) return 0;

            const trs = tbody.querySelectorAll('tr');
            const wrapW = wrap.clientWidth;
            if (!(cachedRowH > 0) || wrapW !== cachedWrapW) {
                let maxH = 0;
                let found = false;
                for (let i = 0; i < trs.length; i++) {
                    const r = trs[i];
                    if (r.id && /loader/i.test(r.id)) continue;
                    if (trs.length === 1 && r.querySelector('td[colspan]')) continue;
                    const h = r.getBoundingClientRect().height;
                    if (h > maxH) maxH = h;
                    found = true;
                }
                if (found && maxH > 0) {
                    cachedRowH = maxH;
                    cachedWrapW = wrapW;
                }
            }
            if (!(cachedRowH > 0)) return 0;
            const rowH = cachedRowH;
            const headH = thead.getBoundingClientRect().height;

            // Le pied de totaux (tfoot) n'est visible que sur la dernière page :
            // on réserve toujours sa hauteur pour que le nombre de lignes ne
            // dépende pas de la page courante (sinon oscillation de pagination).
            const tfoot = wrap.querySelector('tfoot');
            let footH = 0;
            if (tfoot && tfoot.children.length) {
                const wasHidden = tfoot.classList.contains('d-none');
                if (wasHidden) {
                    tfoot.classList.remove('d-none');
                    tfoot.style.visibility = 'hidden';
                }
                footH = tfoot.getBoundingClientRect().height;
                if (wasHidden) {
                    tfoot.classList.add('d-none');
                    tfoot.style.visibility = '';
                }
            }

            const avail = wrap.clientHeight - headH - footH - reserve;
            if (!(avail > 0)) return 0;
            return Math.max(minRows, Math.min(maxRows, Math.floor(avail / rowH)));
        }

        function sync() {
            if (isReady && !isReady()) return;
            const next = computeCapacity();
            if (!next) return;
            const cur = getSize();
            if (!cur || next === cur) return;

            const oldPage = getPage();
            const anchorIndex = Math.max(0, (oldPage - 1) * cur);
            setSize(next);
            const total = getTotalRows() || 0;
            const pages = Math.max(1, Math.ceil(total / next));
            const newPage = Math.min(pages, Math.floor(anchorIndex / next) + 1);
            if (newPage !== oldPage) setPage(newPage);
            if (typeof render === 'function') render();
        }

        function schedule() {
            if (raf) cancelAnimationFrame(raf);
            raf = requestAnimationFrame(function () {
                raf = 0;
                sync();
            });
        }

        function init() {
            if (initialized) return;
            initialized = true;
            const wrap = typeof getWrap === 'function' ? getWrap() : getWrap;
            if (wrap && typeof ResizeObserver !== 'undefined' && !ro) {
                ro = new ResizeObserver(schedule);
                ro.observe(wrap);
            }
            window.addEventListener('resize', schedule);
            if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
                document.fonts.ready.then(function () {
                    cachedRowH = 0;
                    cachedWrapW = -1;
                    schedule();
                }).catch(function () {});
            }
            schedule();
        }

        // Le conteneur existe déjà au moment où les scripts de page s'exécutent.
        init();

        return { schedule: schedule, sync: sync };
    };
})();
