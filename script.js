import { CONFIG } from './config.js';

const STORAGE_KEY = 'watchlist_data';
const STORAGE_KEY_USER = 'watchlist_user';

function getUser() {
    const userStr = localStorage.getItem(STORAGE_KEY_USER);
    return userStr ? JSON.parse(userStr) : null;
}

if (!getUser()) {
    window.location.href = 'login.html';
}

function sanitizeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

function showToast(message, type = 'success') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.style.cssText = 'position:fixed;top:1.5rem;right:1.5rem;z-index:9999;display:flex;flex-direction:column;gap:0.5rem;pointer-events:none;';
        document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    const colors = {
        success: 'background:rgba(0,217,165,0.95);color:#fff;',
        error: 'background:rgba(239,68,68,0.95);color:#fff;',
        info: 'background:rgba(116,185,255,0.95);color:#fff;'
    };
    toast.style.cssText = `${colors[type] || colors.info}padding:0.75rem 1.25rem;border-radius:10px;font-size:0.875rem;font-family:'Inter',sans-serif;pointer-events:auto;box-shadow:0 4px 20px rgba(0,0,0,0.3);transform:translateX(120%);transition:transform 0.3s cubic-bezier(0.4,0,0.2,1);max-width:320px;`;
    toast.textContent = message;
    container.appendChild(toast);
    requestAnimationFrame(() => { toast.style.transform = 'translateX(0)'; });
    setTimeout(() => {
        toast.style.transform = 'translateX(120%)';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

function trapFocus(modal) {
    const focusableEls = modal.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    const firstEl = focusableEls[0];
    const lastEl = focusableEls[focusableEls.length - 1];

    function handleTab(e) {
        if (e.key !== 'Tab') return;
        if (e.shiftKey) {
            if (document.activeElement === firstEl) { lastEl.focus(); e.preventDefault(); }
        } else {
            if (document.activeElement === lastEl) { firstEl.focus(); e.preventDefault(); }
        }
    }

    modal._trapHandler = handleTab;
    modal.addEventListener('keydown', handleTab);
    if (firstEl) firstEl.focus();
}

function releaseFocusTrap(modal) {
    if (modal._trapHandler) {
        modal.removeEventListener('keydown', modal._trapHandler);
        modal._trapHandler = null;
    }
}

let dbPromise = null;
let db = null;

function getDb() {
    if (db) return Promise.resolve(db);
    if (!dbPromise) {
        dbPromise = import('./database-api.js').then(m => {
            db = m;
            return db;
        });
    }
    return dbPromise;
}

const APIs = {
    jikan: {
        name: 'Jikan (MyAnimeList)',
        baseUrl: 'https://api.jikan.moe/v4',
        type: 'anime',
        normalize: (data) => data.map(anime => ({
            mal_id: anime.mal_id,
            title: anime.title,
            titleEnglish: anime.title_english,
            titleJapanese: anime.title_japanese,
            images: anime.images,
            type: anime.type,
            episodes: anime.episodes,
            status: anime.status,
            year: anime.year,
            aired: anime.aired,
            synopsis: anime.synopsis,
            genres: anime.genres?.map(g => g.name) || [],
            score: anime.score,
            studios: anime.studios?.map(s => s.name) || [],
            season: anime.season,
            seasonYear: anime.year,
            source: 'jikan'
        }))
    },
    kitsu: {
        name: 'Kitsu',
        baseUrl: 'https://kitsu.io/api/edge',
        type: 'anime',
        normalize: (data) => {
            const items = data.data || [];
            return items.map(anime => {
                const attr = anime.attributes;
                return {
                    mal_id: `kitsu_${anime.id}`,
                    title: attr.titles?.en || attr.titles?.en_jp || attr.canonicalTitle,
                    titleEnglish: attr.titles?.en,
                    titleJapanese: attr.titles?.ja_jp,
                    images: { jpg: { large_image_url: attr.posterImage?.large, image_url: attr.posterImage?.medium }, backdrop: attr.coverImage?.original || attr.coverImage?.large || null },
                    type: attr.showType?.toUpperCase() || 'TV',
                    episodes: attr.episodeCount || null,
                    status: attr.status === 'finished' ? 'Finished Airing' : 'Airing',
                    year: attr.startDate?.split('-')[0],
                    aired: { string: attr.startDate },
                    synopsis: attr.synopsis,
                    genres: attr.genres?.map(g => g.attributes?.name) || [],
                    score: attr.averageRating ? parseFloat(attr.averageRating) / 10 : null,
                    studios: [],
                    season: null,
                    seasonYear: attr.startDate?.split('-')[0],
                    source: 'kitsu'
                };
            });
        }
    },
    tmdb: {
        name: 'TMDB',
        baseUrl: 'https://api.themoviedb.org/3',
        type: 'series',
        apiKey: CONFIG.TMDB_API_KEY,
        normalize: (data) => {
            const items = Array.isArray(data) ? data : data.results ? data.results : [data];

            return items.filter(show => show.id).map(show => {
                const seasonData = show.seasons?.map(s => ({
                    season: s.season_number,
                    episodes: s.episode_count || 0
                })).filter(s => s.episodes > 0 && s.season > 0) || [];

                return {
                    mal_id: `tmdb_${show.id}`,
                    tmdb_id: show.id,
                    title: show.name || show.title,
                    titleEnglish: show.original_name || show.original_title,
                    titleJapanese: null,
                    images: show.poster_path
                        ? { jpg: { large_image_url: `https://image.tmdb.org/t/p/w500${show.poster_path}`, image_url: `https://image.tmdb.org/t/p/w342${show.poster_path}` }, backdrop: show.backdrop_path ? `https://image.tmdb.org/t/p/w1280${show.backdrop_path}` : null }
                        : (show.backdrop_path ? { backdrop: `https://image.tmdb.org/t/p/w1280${show.backdrop_path}` } : null),
                    type: 'TV',
                    episodes: show.number_of_episodes || null,
                    status: show.first_air_date ? 'Released' : 'Upcoming',
                    year: show.first_air_date ? show.first_air_date.split('-')[0] : null,
                    aired: show.first_air_date ? { string: show.first_air_date } : null,
                    synopsis: show.overview || show.synopsis,
                    genres: show.genres?.map(g => g.name) || [],
                    score: show.vote_average ? show.vote_average / 2 : null,
                    source: 'tmdb',
                    seasons: seasonData,
                    seasonsCount: show.number_of_seasons || null
                };
            });
        }
    },
    tmdbMovie: {
        name: 'TMDB',
        baseUrl: 'https://api.themoviedb.org/3',
        type: 'movies',
        apiKey: CONFIG.TMDB_API_KEY,
        normalize: (data) => {
            const items = Array.isArray(data) ? data : data.results ? data.results : [data];
            return items.filter(movie => movie.id).map(movie => ({
                mal_id: `tmdb_movie_${movie.id}`,
                tmdb_id: movie.id,
                title: movie.title || movie.original_title,
                titleEnglish: movie.original_title || null,
                titleJapanese: null,
                images: movie.poster_path
                    ? { jpg: { large_image_url: `https://image.tmdb.org/t/p/w500${movie.poster_path}`, image_url: `https://image.tmdb.org/t/p/w342${movie.poster_path}` }, backdrop: movie.backdrop_path ? `https://image.tmdb.org/t/p/w1280${movie.backdrop_path}` : null }
                    : (movie.backdrop_path ? { backdrop: `https://image.tmdb.org/t/p/w1280${movie.backdrop_path}` } : null),
                type: 'Movie',
                episodes: null,
                runtime: movie.runtime || null,
                status: movie.release_date ? 'Released' : 'Upcoming',
                year: movie.release_date ? movie.release_date.split('-')[0] : null,
                aired: movie.release_date ? { string: movie.release_date } : null,
                synopsis: movie.overview || null,
                genres: movie.genres?.map(g => g.name) || [],
                score: movie.vote_average ? movie.vote_average / 2 : null,
                source: 'tmdb'
            }));
        }
    },
    tvdb: {
        name: 'TVDb',
        baseUrl: 'https://api.tvmaze.com',
        type: 'series',
        normalize: (data) => {
            const items = data || [];
            return items.map(show => {
                const seasonData = show._embedded?.seasons?.map(s => ({
                    season: s.number,
                    episodes: s.episodeCount || s.episodeOrder || 0
                })).filter(s => s.episodes > 0) || [];

                return {
                    mal_id: `tvdb_${show.id}`,
                    tvdb_id: show.id,
                    title: show.name,
                    titleEnglish: show.name,
                    titleJapanese: null,
                    images: show.image?.original
                        ? { jpg: { large_image_url: show.image.original, image_url: show.image.medium } }
                        : null,
                    type: 'TV',
                    episodes: seasonData.reduce((sum, s) => sum + s.episodes, 0) || null,
                    status: show.status || 'Running',
                    year: show.premiered ? show.premiered.split('-')[0] : null,
                    aired: show.premiered ? { string: show.premiered } : null,
                    synopsis: show.summary?.replace(/<[^>]*>/g, ''),
                    genres: show.genres || [],
                    score: show.rating?.average ? show.rating.average / 2 : null,
                    source: 'tvdb',
                    seasons: seasonData,
                    seasonsCount: seasonData.length || null
                };
            });
        }
    },
    omdb: {
        name: 'OMDb',
        baseUrl: 'https://www.omdbapi.com',
        type: 'series',
        apiKey: CONFIG.OMDb_API_KEY,
        normalize: (data) => {
            if (data.Response === 'False') return [];
            return [{
                mal_id: `omdb_${data.imdbID}`,
                imdb_id: data.imdbID,
                title: data.Title,
                titleEnglish: data.Title,
                titleJapanese: null,
                images: data.Poster !== 'N/A'
                    ? { jpg: { large_image_url: data.Poster, image_url: data.Poster } }
                    : null,
                type: 'TV',
                episodes: data.totalSeasons ? parseInt(data.totalSeasons) : null,
                status: data.Released !== 'N/A' ? 'Released' : 'Unknown',
                year: data.Year?.split('-')[0] || null,
                aired: data.Released !== 'N/A' ? { string: data.Released } : null,
                synopsis: data.Plot !== 'N/A' ? data.Plot : null,
                genres: data.Genre !== 'N/A' ? data.Genre.split(', ') : [],
                score: data.imdbRating !== 'N/A' ? parseFloat(data.imdbRating) / 2 : null,
                source: 'omdb',
                seasonsCount: data.totalSeasons ? parseInt(data.totalSeasons) : null
            }];
        }
    }
};

const API_ORDER = {
    anime: ['kitsu', 'jikan'],
    series: ['tmdb', 'tvdb', 'omdb'],
    movies: ['tmdbMovie']
};

const DEFAULT_WATCHLIST = {
    anime: { all: [], favoritos: [], vistos: [], planos: [], assistindo: [], dropados: [] },
    series: { all: [], favoritos: [], vistos: [], planos: [], assistindo: [], dropados: [] },
    movies: { all: [], favoritos: [], vistos: [], planos: [], assistindo: [], dropados: [] }
};

const FILTER_CONFIG = {
    home: {
        title: 'Início',
        subtitle: 'Visão geral da sua coleção',
        heroTitle: 'WatchList',
        showHero: true,
        showSearch: false,
        searchable: false,
        isHomeView: true,
        isListView: false,
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>`
    },
    all: {
        title: 'Todos',
        subtitle: 'Veja todos os itens salvos',
        heroTitle: 'Meus Animes',
        showHero: true,
        showSearch: true,
        searchable: true,
        isListView: true,
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>`
    },
    favoritos: {
        title: 'Favoritos',
        subtitle: 'Seus animes, séries e filmes favoritos',
        heroTitle: 'Favoritos',
        showHero: true,
        showSearch: true,
        searchable: true,
        isListView: true,
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`
    },
    vistos: {
        title: 'Vistos',
        subtitle: 'Itens que você já assistiu',
        heroTitle: 'Vistos',
        showHero: true,
        showSearch: true,
        searchable: true,
        isListView: true,
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`
    },
    planos: {
        title: 'Plano pra Ver',
        subtitle: 'Itens que você quer assistir',
        heroTitle: 'Plano pra Ver',
        showHero: true,
        showSearch: true,
        searchable: true,
        isListView: true,
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`
    },
    assistindo: {
        title: 'Assistindo',
        subtitle: 'Itens que você está assistindo',
        heroTitle: 'Assistindo',
        showHero: true,
        showSearch: true,
        searchable: true,
        isListView: true,
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>`
    },
    dropados: {
        title: 'Dropados',
        subtitle: 'Itens que você desistiu de assistir',
        heroTitle: 'Dropados',
        showHero: true,
        showSearch: true,
        searchable: true,
        isListView: true,
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/></svg>`
    },
    search: {
        title: 'Buscar',
        subtitle: 'Busque novos animes, séries ou filmes para adicionar',
        heroTitle: 'Buscar',
        showHero: true,
        showSearch: true,
        searchable: false,
        isListView: false,
        icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>`
    }
};

let watchlist = DEFAULT_WATCHLIST;
let currentCategory = 'anime';
let currentFilter = 'home';
let searchTimeout = null;
let selectedAnime = null;
let selectedAnimeData = null;

function isMovie(anime) {
    return anime?.type?.toLowerCase() === 'movie';
}

function getCategoryLabel() {
    if (currentCategory === 'series') return 'Séries';
    if (currentCategory === 'movies') return 'Filmes';
    return 'Animes';
}

function getSearchPlaceholder() {
    if (currentCategory === 'series') return 'Busque uma série';
    if (currentCategory === 'movies') return 'Busque um filme';
    return 'Busque um anime';
}

const detailModal = document.getElementById('detailModal');
const detailModalClose = document.getElementById('detailModalClose');
const detailModalContent = document.getElementById('detailModalContent');
const statusModal = document.getElementById('statusModal');
const modalClose = document.getElementById('modalClose');
const confirmModal = document.getElementById('confirmModal');
const confirmModalTitle = document.getElementById('confirmModalTitle');
const confirmModalText = document.getElementById('confirmModalText');
const confirmModalCancel = document.getElementById('confirmModalCancel');
const confirmModalOk = document.getElementById('confirmModalOk');
const modalAnimeInfo = document.getElementById('modalAnimeInfo');
const rewatchModal = document.getElementById('rewatchModal');

function getFavoritesCount(cat) {
    const allItems = [
        ...(cat.vistos || []),
        ...(cat.planos || []),
        ...(cat.assistindo || []),
        ...(cat.dropados || [])
    ];
    return allItems.filter(item => item._progress?.is_favorite === true).length;
}

function updateCounts() {
    const animeData = watchlist.anime || DEFAULT_WATCHLIST.anime;
    const seriesData = watchlist.series || DEFAULT_WATCHLIST.series;
    const moviesData = watchlist.movies || DEFAULT_WATCHLIST.movies;

    const animeFavoritosCount = getFavoritesCount(animeData);
    const seriesFavoritosCount = getFavoritesCount(seriesData);
    const moviesFavoritosCount = getFavoritesCount(moviesData);

    const animeAllCount = animeData.vistos.length + animeData.planos.length + animeData.assistindo.length + animeData.dropados.length;
    const seriesAllCount = seriesData.vistos.length + seriesData.planos.length + seriesData.assistindo.length + seriesData.dropados.length;
    const moviesAllCount = moviesData.vistos.length + moviesData.planos.length + moviesData.assistindo.length + moviesData.dropados.length;

    document.getElementById('anime-all-count').textContent = animeAllCount;
    document.getElementById('anime-favoritos-count').textContent = animeFavoritosCount;
    document.getElementById('anime-vistos-count').textContent = animeData.vistos.length;
    document.getElementById('anime-planos-count').textContent = animeData.planos.length;
    document.getElementById('anime-assistindo-count').textContent = animeData.assistindo.length;
    document.getElementById('anime-dropados-count').textContent = animeData.dropados.length;

    document.getElementById('series-all-count').textContent = seriesAllCount;
    document.getElementById('series-favoritos-count').textContent = seriesFavoritosCount;
    document.getElementById('series-vistos-count').textContent = seriesData.vistos.length;
    document.getElementById('series-planos-count').textContent = seriesData.planos.length;
    document.getElementById('series-assistindo-count').textContent = seriesData.assistindo.length;
    document.getElementById('series-dropados-count').textContent = seriesData.dropados.length;

    document.getElementById('movies-all-count').textContent = moviesAllCount;
    document.getElementById('movies-favoritos-count').textContent = moviesFavoritosCount;
    document.getElementById('movies-vistos-count').textContent = moviesData.vistos.length;
    document.getElementById('movies-planos-count').textContent = moviesData.planos.length;
    document.getElementById('movies-dropados-count').textContent = moviesData.dropados.length;
}

function getStatus(anime) {
    if (anime._categorySlug) return anime._categorySlug;
    const id = anime.mal_id?.toString();
    const cat = watchlist[currentCategory] || DEFAULT_WATCHLIST[currentCategory];
    if (cat.favoritos?.some(a => a.mal_id?.toString() === id)) return 'favoritos';
    if (cat.vistos?.some(a => a.mal_id?.toString() === id)) return 'vistos';
    if (cat.planos?.some(a => a.mal_id?.toString() === id)) return 'planos';
    if (cat.assistindo?.some(a => a.mal_id?.toString() === id)) return 'assistindo';
    if (cat.dropados?.some(a => a.mal_id?.toString() === id)) return 'dropados';
    if (cat.all?.some(a => a.mal_id?.toString() === id)) return 'all';
    return null;
}

function getProgress(anime) {
    if (anime._progress) {
        return {
            episodesWatched: anime._progress.episodes_watched || 0,
            totalEpisodes: anime._progress.total_episodes || anime.episodes || 0,
            currentSeason: anime._progress.current_season || 1,
            totalSeasons: anime._progress.total_seasons || 1,
            seasons: anime._progress.seasons || anime.seasons || null,
            isFavorite: anime._progress.is_favorite === true,
            isPriority: anime._progress.is_priority === true,
            priorityOrder: anime._progress.priority_order,
            watchCount: anime._progress.watch_count || 1
        };
    }
    const id = anime.mal_id?.toString();
    const cat = watchlist[currentCategory] || DEFAULT_WATCHLIST[currentCategory];
    const lists = [cat.vistos, cat.planos, cat.assistindo, cat.dropados, cat.all];
    for (const list of lists) {
        const found = list.find(a => a.mal_id?.toString() === id);
        if (found) return found.progress || null;
    }
    return null;
}

function closeDetailModal() {
    releaseFocusTrap(detailModal);
    detailModal.classList.remove('active');
    document.body.style.overflow = '';
    selectedAnime = null;
    selectedAnimeData = null;
}

function closeStatusModal() {
    releaseFocusTrap(statusModal);
    statusModal.classList.remove('active');
    document.body.style.overflow = '';
    selectedAnime = null;
}

function createProgressSelector(anime, status) {
    const isSeries = anime.type?.toLowerCase() === 'tv' || anime.type?.toLowerCase() === 'series';
    const movie = isMovie(anime);
    const seasonsData = anime.seasons || [];
    const hasMultipleSeasons = seasonsData.length > 1;
    const totalSeasons = seasonsData.length || 1;

    let html = '<div class="add-with-progress">';

    if (movie) {
        if (status === 'vistos') {
            html += `<p class="progress-info">O filme será marcado como visto.</p>`;
        } else {
            html += `<p class="progress-info">Nenhum progresso será registrado.</p>`;
        }
    } else if (status === 'assistindo' && isSeries && seasonsData.length > 0) {
        const firstSeasonEps = seasonsData[0]?.episodes || 1;
        html += `
            <div class="progress-selectors">
                ${hasMultipleSeasons ? `
                <div class="progress-row">
                    <span class="progress-label">Temporada:</span>
                    <select class="progress-select" id="progressSeason" onchange="updateSeasonEpisodes()">
                        ${seasonsData.map(s => `<option value="${s.season}" data-eps="${s.episodes}">Temporada ${s.season} (${s.episodes} eps)</option>`).join('')}
                    </select>
                </div>
                ` : ''}
                <div class="progress-row">
                    <span class="progress-label">Episódio:</span>
                    <select class="progress-select" id="progressEpisode">
                        ${Array.from({length: Math.max(firstSeasonEps, 1)}, (_, i) => `<option value="${i + 1}">Ep ${i + 1}${i === 0 ? ' (iniciando)' : ''}</option>`).join('')}
                    </select>
                </div>
            </div>
        `;
    } else if (status === 'assistindo') {
        const totalEps = anime.episodes || 1;
        html += `
            <div class="progress-selectors">
                <div class="progress-row">
                    <span class="progress-label">Episódio:</span>
                    <select class="progress-select" id="progressEpisode">
                        ${Array.from({length: Math.max(totalEps, 1)}, (_, i) => `<option value="${i + 1}">Ep ${i + 1}${i === 0 ? ' (iniciando)' : ''}</option>`).join('')}
                    </select>
                </div>
            </div>
        `;
    } else if (status === 'vistos') {
        const totalEps = anime.episodes || 1;
        if (isSeries && seasonsData.length > 0) {
            const seasonInfo = seasonsData.map(s => `Temp ${s.season}: ${s.episodes} eps`).join(', ');
            html += `<p class="progress-info">Todos os episódios serão marcados como vistos.<br><small>${seasonInfo}</small></p>`;
        } else {
            html += `<p class="progress-info">Todos os ${totalEps} episódios serão marcados como vistos.</p>`;
        }
    } else if (status === 'planos') {
        html += `<p class="progress-info">Nenhum progresso será registrado.</p>`;
    }

    const statusLabels = { vistos: 'Marcar como Visto', planos: 'Adicionar à Lista', assistindo: 'Marcar Assistindo' };
    html += `
        <button class="add-btn-primary" onclick="confirmAddToList('${status}')">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 5v14M5 12h14"/>
            </svg>
            ${statusLabels[status] || 'Adicionar'}
        </button>
    </div>`;

    return html;
}

function updateSeasonEpisodes() {
    const seasonSelect = document.getElementById('progressSeason');
    const episodeSelect = document.getElementById('progressEpisode');
    if (!seasonSelect || !episodeSelect) return;

    const selectedOption = seasonSelect.options[seasonSelect.selectedIndex];
    const eps = parseInt(selectedOption.dataset.eps) || 1;

    episodeSelect.innerHTML = Array.from({length: Math.max(eps, 1)}, (_, i) =>
        `<option value="${i + 1}">Ep ${i + 1}${i === 0 ? ' (iniciando)' : ''}</option>`
    ).join('');
}

function renderDetailModal(anime) {
    const image = anime.images?.jpg?.large_image_url || anime.images?.jpg?.image_url;
    const displayTitle = sanitizeHtml(anime.titleEnglish || anime.title);
    const isSeries = anime.type?.toLowerCase() === 'tv' || anime.type?.toLowerCase() === 'series';
    const isMovieItem = isMovie(anime);
    const totalEps = anime.episodes || '?';
    const totalSeasons = anime.seasonsCount || anime.seasons || '?';
    const epsLabel = isMovieItem ? (anime.runtime ? `${anime.runtime} min` : '') : (isSeries ? (totalSeasons !== '?' ? `${totalSeasons} temp` : '?') : `${totalEps} eps`);
    const score = anime.score ? anime.score.toFixed(1) : 'N/A';
    const status = getStatus(anime);
    const progress = getProgress(anime);
    
    let progressHtml = '';
    let editProgressHtml = '';
    
    if (progress && !isMovieItem) {
        const percent = progress.totalEpisodes > 0 ? (progress.episodesWatched / progress.totalEpisodes) * 100 : 0;
        const isSeries = anime.type?.toLowerCase() === 'tv' || anime.type?.toLowerCase() === 'series';
        const progressLabel = isSeries && progress.totalSeasons > 1
            ? `Temp ${progress.currentSeason}: ${progress.episodesWatched}/${progress.totalEpisodes}`
            : `${progress.episodesWatched}/${progress.totalEpisodes} eps`;
        progressHtml = `
            <div class="detail-progress">
                <div class="detail-progress-label">Progresso</div>
                <div class="detail-progress-bar">
                    <div class="detail-progress-fill" style="width: ${percent}%"></div>
                </div>
                <div class="detail-progress-text">
                    <span>${progressLabel}</span>
                    <span>${percent.toFixed(0)}%</span>
                </div>
            </div>
        `;

        if (status === 'assistindo') {
            const currentEp = progress.episodesWatched || 1;
            const currentSeason = progress.currentSeason || 1;
            const seasonsData = progress.seasons || anime.seasons || [];
            const hasMultipleSeasons = seasonsData.length > 1;

            let epsInSeason = progress.totalEpisodes || 1;
            if (hasMultipleSeasons) {
                const seasonInfo = seasonsData.find(s => s.season === currentSeason);
                if (seasonInfo) {
                    epsInSeason = seasonInfo.episodes;
                }
            }

            editProgressHtml = `
                <div class="detail-section">
                    <h4 class="detail-section-title">Editar Progresso</h4>
                    <div class="progress-selectors">
                        ${hasMultipleSeasons ? `
                        <div class="progress-row">
                            <span class="progress-label">Temporada:</span>
                            <select class="progress-select" id="editProgressSeason" onchange="updateProgressSeason()">
                                ${seasonsData.map(s => `<option value="${s.season}" data-eps="${s.episodes}" ${currentSeason === s.season ? 'selected' : ''}>Temporada ${s.season} (${s.episodes} eps)</option>`).join('')}
                            </select>
                        </div>
                        ` : ''}
                        <div class="progress-row">
                            <span class="progress-label">Episódio:</span>
                            <select class="progress-select" id="editProgressEpisode" onchange="updateProgress()">
                                ${Array.from({length: Math.max(epsInSeason, 1)}, (_, i) => `<option value="${i + 1}" ${currentEp === i + 1 ? 'selected' : ''}>Ep ${i + 1}</option>`).join('')}
                            </select>
                            <button class="progress-btn-plus" onclick="incrementEpisode()">
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M12 5v14M5 12h14"/>
                                </svg>
                            </button>
                        </div>
                    </div>
                </div>
            `;
        } else if (status === 'dropados') {
            editProgressHtml = '';
        }
    }
    
    let statusActionsHtml = '';
    if (!status) {
        statusActionsHtml = `
            <div class="detail-section">
                <h4 class="detail-section-title">Adicionar à lista</h4>
                <div class="modal-options">
                    <button class="modal-option" onclick="openStatusModal('vistos')">
                        <span class="modal-option-icon" style="background: rgba(0, 217, 165, 0.15); color: #00d9a5;">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                                <polyline points="22 4 12 14.01 9 11.01"/>
                            </svg>
                        </span>
                        <span class="modal-option-text">
                            <span class="modal-option-title">Vistos</span>
                            <span class="modal-option-desc">${isMovieItem ? 'Marcar filme como visto' : 'Marcar todos os eps como vistos'}</span>
                        </span>
                    </button>
                    <button class="modal-option" onclick="openStatusModal('planos')">
                        <span class="modal-option-icon" style="background: rgba(253, 203, 110, 0.15); color: #fdcb6e;">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
                            </svg>
                        </span>
                        <span class="modal-option-text">
                            <span class="modal-option-title">Plano pra Ver</span>
                            <span class="modal-option-desc">Adicionar à lista de planos</span>
                        </span>
                    </button>
                    ${!isMovieItem ? `
                    <button class="modal-option" onclick="openStatusModal('assistindo')">
                        <span class="modal-option-icon" style="background: rgba(116, 185, 255, 0.15); color: #74b9ff;">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <polygon points="5 3 19 12 5 21 5 3"/>
                            </svg>
                        </span>
                        <span class="modal-option-text">
                            <span class="modal-option-title">Assistindo</span>
                            <span class="modal-option-desc">Definir progresso atual</span>
                        </span>
                    </button>
                    ` : ''}
                </div>
            </div>
        `;
    } else if (status === 'assistindo') {
        const isComplete = progress && progress.episodesWatched >= progress.totalEpisodes;
        const isFav = progress?.isFavorite;
        statusActionsHtml = `
            <div class="detail-section">
                <button class="add-btn-fav" id="toggleFavBtn" style="${isFav ? 'background: rgba(243, 156, 18, 0.2); color: #f39c12; border-color: rgba(243, 156, 18, 0.3);' : ''}">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="${isFav ? '#f39c12' : 'none'}" stroke="#f39c12" stroke-width="2">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                    </svg>
                    ${isFav ? 'Remover dos Favoritos' : 'Adicionar aos Favoritos'}
                </button>
                ${isComplete ? `
                <button class="add-btn-primary" onclick="markAsVisto()" style="background: rgba(0, 217, 165, 0.9);">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                        <polyline points="22 4 12 14.01 9 11.01"/>
                    </svg>
                    Marcar como Visto
                </button>
                ` : ''}
                <button class="add-btn-danger" onclick="dropAnime()" style="background: rgba(225, 112, 85, 0.15); color: #e17055; border-color: rgba(225, 112, 85, 0.3);">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="12" cy="12" r="10"/>
                        <path d="m15 9-6 6M9 9l6 6"/>
                    </svg>
                    Dropar
                </button>
                <button class="add-btn-danger" onclick="removeFromList()">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                    </svg>
                    Remover da lista
                </button>
            </div>
        `;
    } else if (status === 'planos') {
        const isFav = progress?.isFavorite;
        statusActionsHtml = `
            <div class="detail-section">
                ${isMovieItem ? `
                <button class="add-btn-primary" onclick="markAsVisto()" style="background: rgba(0, 217, 165, 0.9);">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                        <polyline points="22 4 12 14.01 9 11.01"/>
                    </svg>
                    Marcar como Visto
                </button>
                ` : `
                <button class="add-btn-primary" id="startWatchingBtn" style="background: rgba(0, 217, 165, 0.9);">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polygon points="5 3 19 12 5 21 5 3"/>
                    </svg>
                    Começar a assistir
                </button>
                `}
                <button class="add-btn-fav" id="toggleFavBtn" style="${isFav ? 'background: rgba(243, 156, 18, 0.2); color: #f39c12; border-color: rgba(243, 156, 18, 0.3);' : ''}">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="${isFav ? '#f39c12' : 'none'}" stroke="#f39c12" stroke-width="2">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                    </svg>
                    ${isFav ? 'Remover dos Favoritos' : 'Adicionar aos Favoritos'}
                </button>
                <button class="add-btn-danger" onclick="removeFromList()">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                    </svg>
                    Remover da lista
                </button>
            </div>
        `;
    } else if (status === 'dropados') {
        const isFav = progress?.isFavorite;
        statusActionsHtml = `
            <div class="detail-section">
                ${isMovieItem ? `
                <button class="add-btn-primary" onclick="markAsVisto()" style="background: rgba(0, 217, 165, 0.9);">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                        <polyline points="22 4 12 14.01 9 11.01"/>
                    </svg>
                    Marcar como Visto
                </button>
                ` : `
                <button class="add-btn-primary" onclick="continueWatchingDrop()" style="background: rgba(116, 185, 255, 0.9);">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polygon points="5 3 19 12 5 21 5 3"/>
                    </svg>
                    Continuar Assistindo
                </button>
                `}
                <button class="add-btn-fav" id="toggleFavBtn" style="${isFav ? 'background: rgba(243, 156, 18, 0.2); color: #f39c12; border-color: rgba(243, 156, 18, 0.3);' : ''}">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="${isFav ? '#f39c12' : 'none'}" stroke="#f39c12" stroke-width="2">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                    </svg>
                    ${isFav ? 'Remover dos Favoritos' : 'Adicionar aos Favoritos'}
                </button>
                <button class="add-btn-danger" onclick="removeFromList()">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                    </svg>
                    Remover da lista
                </button>
            </div>
        `;
    } else {
        const isFav = progress?.isFavorite;
        const isVistos = status === 'vistos';
        const watchCount = progress?.watchCount || 1;
        statusActionsHtml = `
            <div class="detail-section">
                ${isVistos ? `
                <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.75rem;">
                    <button class="add-btn-primary" onclick="openRewatchModal()" style="background: rgba(253, 203, 110, 0.9); flex: 1;">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M1 4v6h6"/>
                            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
                        </svg>
                        ${isMovieItem ? 'Rever Filme' : 'Rever Anime'}
                    </button>
                </div>
                ${watchCount > 1 ? `
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.75rem; padding: 0.5rem 0.75rem; background: rgba(253, 203, 110, 0.1); border-radius: 8px; border: 1px solid rgba(253, 203, 110, 0.2);">
                    <span style="color: var(--text-secondary); font-size: 0.85rem;">Assistido <strong style="color: #fdcb6e;">${watchCount}x</strong></span>
                    <button onclick="removeRewatchCount()" style="background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 0.8rem; text-decoration: underline; padding: 0.2rem 0.4rem;">Remover contagem</button>
                </div>
                ` : ''}
                ` : ''}
                <button class="add-btn-fav" id="toggleFavBtn" style="${isFav ? 'background: rgba(243, 156, 18, 0.2); color: #f39c12; border-color: rgba(243, 156, 18, 0.3);' : ''}">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="${isFav ? '#f39c12' : 'none'}" stroke="#f39c12" stroke-width="2">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                    </svg>
                    ${isFav ? 'Remover dos Favoritos' : 'Adicionar aos Favoritos'}
                </button>
                <button class="add-btn-danger" onclick="removeFromList()">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                    </svg>
                    Remover da lista
                </button>
            </div>
        `;
    }
    
    detailModalContent.innerHTML = `
        <div class="detail-header">
            <img class="detail-poster" src="${image || ''}" alt="${displayTitle}" onerror="this.style.background='linear-gradient(135deg, #2d2d4a, #1a1a2e)'">
            <div class="detail-info">
                <h2 class="detail-title">${displayTitle}</h2>
                ${anime.titleJapanese ? `<p class="detail-title-jp">${sanitizeHtml(anime.titleJapanese)}</p>` : ''}
                <div class="detail-meta">
                    <span class="detail-badge">${anime.type || 'Anime'}</span>
                    ${epsLabel ? `<span class="detail-badge">${epsLabel}</span>` : ''}
                    <span class="detail-badge">${anime.status || '?'}</span>
                    ${anime.seasonYear ? `<span class="detail-badge">${anime.seasonYear}</span>` : ''}
                    ${anime.source ? `<span class="detail-badge">${anime.source}</span>` : ''}
                </div>
                ${anime.score ? `<span class="detail-badge score">⭐ ${score}</span>` : ''}
                ${progressHtml}
            </div>
        </div>
        ${anime.synopsis ? `<p class="detail-synopsis">${sanitizeHtml(anime.synopsis)}</p>` : ''}
        ${anime.genres?.length ? `
            <div class="detail-genres">
                ${anime.genres.map(g => `<span class="detail-genre">${sanitizeHtml(g)}</span>`).join('')}
            </div>
        ` : ''}
        ${editProgressHtml}
        ${statusActionsHtml}
    `;
    
    selectedAnimeData = anime;

    const startBtn = document.getElementById('startWatchingBtn');
    if (startBtn) {
        startBtn.addEventListener('click', () => startWatching(selectedAnimeData));
    }

    const favBtn = document.getElementById('toggleFavBtn');
    if (favBtn) {
        favBtn.addEventListener('click', () => {
            toggleFavorite();
            const isNow = selectedAnimeData?._progress?.is_favorite;
            favBtn.innerHTML = `
                <svg width="16" height="16" viewBox="0 0 24 24" fill="${isNow ? '#f39c12' : 'none'}" stroke="#f39c12" stroke-width="2">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                </svg>
                ${isNow ? 'Remover dos Favoritos' : 'Adicionar aos Favoritos'}
            `;
            favBtn.style.background = isNow ? 'rgba(243, 156, 18, 0.2)' : '';
            favBtn.style.color = isNow ? '#f39c12' : '';
            favBtn.style.borderColor = isNow ? 'rgba(243, 156, 18, 0.3)' : '';
        });
    }
}

function openDetailModal(anime) {
    selectedAnime = anime;
    renderDetailModal(anime);
    detailModal.classList.add('active');
    document.body.style.overflow = 'hidden';
    trapFocus(detailModal);
}

function openStatusModal(status) {
    if (!selectedAnimeData) return;

    const anime = selectedAnimeData;
    const image = anime.images?.jpg?.large_image_url || anime.images?.jpg?.image_url;
    const displayTitle = sanitizeHtml(anime.titleEnglish || anime.title);
    const totalEps = anime.episodes || 1;
    const totalSeasons = anime.seasonsCount || anime.seasons || 1;
    const isSeries = anime.type?.toLowerCase() === 'tv' || anime.type?.toLowerCase() === 'series';
    const epsLabel = isMovie(anime)
        ? (anime.runtime ? `${anime.runtime} min` : 'Filme')
        : (isSeries ? (totalSeasons > 1 ? `${totalSeasons} temp` : `${totalSeasons} temporada`) : `${totalEps} eps`);

    modalAnimeInfo.innerHTML = `
        <img class="modal-anime-poster" src="${image || ''}" alt="${displayTitle}" onerror="this.style.background='linear-gradient(135deg, #2d2d4a, #1a1a2e)'">
        <div class="modal-anime-details">
            <div class="modal-anime-title">${displayTitle}</div>
            <div class="modal-anime-meta">${sanitizeHtml(anime.type || 'Anime')} • ${epsLabel}</div>
        </div>
    `;
    
    const optionsContainer = statusModal.querySelector('.modal-options');
    optionsContainer.innerHTML = `
        <div class="detail-section" style="border: none; padding: 0; margin-bottom: 1rem;">
            <h4 class="detail-section-title">Definir progresso</h4>
            ${createProgressSelector(anime, status)}
        </div>
    `;
    
    statusModal.classList.add('active');
    document.body.style.overflow = 'hidden';
    trapFocus(statusModal);
}

function confirmAddToList(status) {
    if (!selectedAnimeData) return;

    const anime = selectedAnimeData;
    const isSeries = anime.type?.toLowerCase() === 'tv' || anime.type?.toLowerCase() === 'series';
    const seasonsData = anime.seasons || [];

    let progress = null;

    if (status === 'vistos') {
        if (isMovie(anime)) {
            progress = {
                episodesWatched: 0,
                totalEpisodes: 0,
                currentSeason: 1,
                totalSeasons: 1,
                seasons: null
            };
        } else {
            progress = {
                episodesWatched: anime.episodes || 0,
                totalEpisodes: anime.episodes || 0,
                currentSeason: seasonsData.length || 1,
                totalSeasons: seasonsData.length || 1,
                seasons: seasonsData
            };
        }
    } else if (status === 'assistindo') {
        const seasonSelect = document.getElementById('progressSeason');
        const episodeSelect = document.getElementById('progressEpisode');
        const currentSeason = seasonSelect ? parseInt(seasonSelect.value) : 1;
        const currentEpisode = parseInt(episodeSelect?.value || 1);

        let totalEpsWatched = 0;
        if (isSeries && seasonsData.length > 0) {
            for (let i = 0; i < seasonsData.length; i++) {
                const s = seasonsData[i];
                if (s.season < currentSeason) {
                    totalEpsWatched += s.episodes;
                } else if (s.season === currentSeason) {
                    totalEpsWatched += currentEpisode;
                }
            }
        } else {
            totalEpsWatched = currentEpisode;
        }

        progress = {
            episodesWatched: totalEpsWatched,
            totalEpisodes: anime.episodes || totalEpsWatched,
            currentSeason: currentSeason,
            totalSeasons: seasonsData.length || 1,
            seasons: seasonsData
        };
    }

    addToList(status, progress);
}

function showConfirmModal(title, text, okText = 'Remover') {
    return new Promise(resolve => {
        confirmModalTitle.textContent = title;
        confirmModalText.textContent = text;
        confirmModalOk.textContent = okText;
        confirmModal.classList.add('active');

        const onOk = () => {
            cleanup();
            resolve(true);
        };
        const onCancel = () => {
            cleanup();
            resolve(false);
        };
        const onOverlay = (e) => {
            if (e.target === confirmModal) onCancel();
        };
        const onKey = (e) => {
            if (e.key === 'Escape') onCancel();
        };
        const cleanup = () => {
            confirmModal.classList.remove('active');
            confirmModalOk.removeEventListener('click', onOk);
            confirmModalCancel.removeEventListener('click', onCancel);
            confirmModal.removeEventListener('click', onOverlay);
            document.removeEventListener('keydown', onKey);
        };

        confirmModalOk.addEventListener('click', onOk);
        confirmModalCancel.addEventListener('click', onCancel);
        confirmModal.addEventListener('click', onOverlay);
        document.addEventListener('keydown', onKey);
    });
}

function removeFromList() {
    if (!selectedAnimeData) return;

    const listId = selectedAnimeData._listId;
    if (!listId) return;

    showConfirmModal('Remover da lista?', 'Tem certeza que deseja remover este item?').then(confirmed => {
        if (!confirmed) return;

        getDb().then(db => {
            return db.removeFromList(listId);
        }).then(() => {
            return getDb().then(db => db.getUserList());
        }).then(data => {
            watchlist = data;
            updateCounts();
            closeDetailModal();
            renderList();
            showToast('Removido da lista.');
        }).catch(err => {
            console.error('Error removing:', err);
            showToast('Erro ao remover item.', 'error');
        });
    });
}

function startWatching(anime) {
    if (isMovie(anime)) return;
    const listId = anime._listId;
    if (!listId) return;

    const existingProgress = anime._progress || {};
    const newProgress = {
        ...existingProgress,
        episodes_watched: 0,
        total_episodes: anime.episodes || existingProgress.total_episodes || 0,
        current_season: 1,
        total_seasons: anime.seasons?.length || existingProgress.total_seasons || 1,
        seasons: anime.seasons || existingProgress.seasons || null
    };

    getDb().then(db => {
        return db.updateListCategory(listId, 'assistindo', newProgress);
    }).then(() => {
        return getDb().then(db => db.getUserList());
    }).then(data => {
        watchlist = data;
        updateCounts();
        closeDetailModal();
        showToast('Começou a assistir!');
        if (currentFilter !== 'search') renderList();
        else renderHome();
    }).catch(err => {
        console.error('Error starting to watch:', err);
        showToast('Erro ao mover item.', 'error');
    });
}

function dropAnime(anime) {
    const animeData = anime || selectedAnimeData;
    if (!animeData) return;

    const listId = animeData._listId;
    if (!listId) return;

    const seasonSelect = document.getElementById('editProgressSeason');
    const episodeSelect = document.getElementById('editProgressEpisode');
    const currentSeason = seasonSelect ? parseInt(seasonSelect.value) : (animeData._progress?.current_season || 1);
    const currentEpisode = episodeSelect ? parseInt(episodeSelect.value) : (animeData._progress?.episodes_watched || 0);

    const newProgress = {
        ...animeData._progress,
        episodes_watched: currentEpisode,
        current_season: currentSeason,
        dropped_at_episode: currentEpisode,
        dropped_at_season: currentSeason
    };

    getDb().then(db => {
        return db.updateListCategory(listId, 'dropados', newProgress);
    }).then(() => {
        return getDb().then(db => db.getUserList());
    }).then(data => {
        watchlist = data;
        updateCounts();
        closeDetailModal();
        showToast(isMovie(animeData) ? 'Filme dropado!' : 'Anime dropado!');
        if (currentFilter !== 'search') renderList();
        else renderHome();
    }).catch(err => {
        console.error('Error dropping anime:', err);
        showToast('Erro ao dropar item.', 'error');
    });
}

function continueWatchingDrop(anime) {
    const animeData = anime || selectedAnimeData;
    if (!animeData) return;

    const listId = animeData._listId;
    if (!listId) return;

    const newProgress = {
        ...animeData._progress,
        episodes_watched: animeData._progress?.dropped_at_episode || 0,
        current_season: animeData._progress?.dropped_at_season || 1,
        dropped_at_episode: undefined,
        dropped_at_season: undefined
    };

    getDb().then(db => {
        return db.updateListCategory(listId, 'assistindo', newProgress);
    }).then(() => {
        return getDb().then(db => db.getUserList());
    }).then(data => {
        watchlist = data;
        updateCounts();
        closeDetailModal();
        showToast('Continuando assistindo!');
        if (currentFilter !== 'search') renderList();
        else renderHome();
    }).catch(err => {
        console.error('Error continuing watching:', err);
        showToast('Erro ao retomar item.', 'error');
    });
}

function togglePriority(malId) {
    let cat = null;
    let item = null;
    const categories = [currentCategory, ...Object.keys(watchlist)];

    for (const categoryKey of categories) {
        const candidateCat = watchlist[categoryKey];
        if (!candidateCat) continue;
        for (const listKey of ['vistos', 'planos', 'assistindo', 'dropados']) {
            item = candidateCat[listKey]?.find(a => a.mal_id?.toString() === malId?.toString());
            if (item) break;
        }
        if (item) {
            cat = candidateCat;
            currentCategory = categoryKey;
            break;
        }
    }
    if (!item || !cat) return;

    if (!item._progress) item._progress = {};
    const newPriority = !item._progress.is_priority;
    item._progress.is_priority = newPriority;

    if (newPriority) {
        const planos = cat.planos || [];
        item._progress.priority_order = planos.filter(p => p._progress?.is_priority).length;
    } else {
        item._progress.priority_order = undefined;
    }

    getDb().then(db => {
        return db.updatePriorityStatus(item._listId, { ...item._progress });
    }).then(() => {
        updateCounts();
        showToast(newPriority ? 'Adicionado às prioridades!' : 'Removido das prioridades.');
        renderList();
    }).catch(err => {
        console.error('Error toggling priority:', err);
        renderList();
    });
}

function savePriorityOrder() {
    const cat = watchlist[currentCategory];
    if (!cat) return;

    const planos = cat.planos || [];
    const priorityItems = planos.filter(p => p._progress?.is_priority);

    const updates = priorityItems.map((item, index) => {
        item._progress.priority_order = index;
        return getDb().then(db => db.updatePriorityStatus(item._listId, { ...item._progress }));
    });

    Promise.all(updates).catch(err => {
        console.error('Error saving priority order:', err);
    });
}

function startRewatch() {
    if (!selectedAnimeData) return;

    const anime = selectedAnimeData;
    const listId = anime._listId;
    if (!listId) return;

    const currentWatchCount = anime._progress?.watch_count || 1;
    const newWatchCount = currentWatchCount + 1;
    const newProgress = { ...anime._progress, watch_count: newWatchCount };

    getDb().then(db => {
        return db.updateWatchCount(listId, newProgress);
    }).then(() => {
        return getDb().then(db => db.getUserList());
    }).then(data => {
        watchlist = data;
        updateCounts();
        closeRewatchModal();
        closeDetailModal();
        showToast(`Marcado como ${newWatchCount}x assistido!`);
        if (currentFilter !== 'search') renderList();
        else renderHome();
    }).catch(err => {
        console.error('Error starting rewatch:', err);
        showToast('Erro ao iniciar reassisto.', 'error');
    });
}

function removeRewatchCount() {
    if (!selectedAnimeData) return;

    const listId = selectedAnimeData._listId;
    if (!listId) return;

    const newProgress = { ...selectedAnimeData._progress, watch_count: 1 };

    getDb().then(db => {
        return db.updateWatchCount(listId, newProgress);
    }).then(() => {
        return getDb().then(db => db.getUserList());
    }).then(data => {
        watchlist = data;
        updateCounts();
        closeDetailModal();
        showToast('Contagem de reassisto removida.');
        if (currentFilter !== 'search') renderList();
        else renderHome();
    }).catch(err => {
        console.error('Error removing rewatch count:', err);
        showToast('Erro ao remover contagem.', 'error');
    });
}

function openRewatchModal() {
    if (!selectedAnimeData) return;
    rewatchModal.classList.add('active');
    document.body.style.overflow = 'hidden';
    trapFocus(rewatchModal);
}

function closeRewatchModal() {
    releaseFocusTrap(rewatchModal);
    rewatchModal.classList.remove('active');
    document.body.style.overflow = '';
}

function setupPriorityDragAndDrop() {
    const priorityGrid = document.querySelector('.priority-grid');
    if (!priorityGrid) return;

    let draggedCard = null;

    // Desktop: HTML5 Drag and Drop API
    priorityGrid.addEventListener('dragstart', (e) => {
        draggedCard = e.target.closest('.media-card');
        if (draggedCard) {
            draggedCard.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
        }
    });

    priorityGrid.addEventListener('dragend', (e) => {
        if (draggedCard) {
            draggedCard.classList.remove('dragging');
            draggedCard = null;
        }
        priorityGrid.querySelectorAll('.media-card').forEach(card => {
            card.classList.remove('drag-over');
        });
    });

    priorityGrid.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const target = e.target.closest('.media-card');
        if (target && target !== draggedCard) {
            target.classList.add('drag-over');
        }
    });

    priorityGrid.addEventListener('dragleave', (e) => {
        const target = e.target.closest('.media-card');
        if (target) {
            target.classList.remove('drag-over');
        }
    });

    priorityGrid.addEventListener('drop', (e) => {
        e.preventDefault();
        const target = e.target.closest('.media-card');
        if (target && target !== draggedCard && draggedCard) {
            const cards = [...priorityGrid.querySelectorAll('.media-card')];
            const draggedIndex = cards.indexOf(draggedCard);
            const targetIndex = cards.indexOf(target);

            if (draggedIndex < targetIndex) {
                target.after(draggedCard);
            } else {
                target.before(draggedCard);
            }

            const newOrder = [...priorityGrid.querySelectorAll('.media-card')].map(card => {
                const data = JSON.parse(card.querySelector('.info').dataset.raw);
                return data.mal_id;
            });

            const cat = watchlist[currentCategory];
            const planos = cat.planos || [];
            newOrder.forEach((malId, index) => {
                const item = planos.find(p => p.mal_id?.toString() === malId?.toString());
                if (item && item._progress) {
                    item._progress.priority_order = index;
                }
            });

            savePriorityOrder();
        }
        priorityGrid.querySelectorAll('.media-card').forEach(card => {
            card.classList.remove('drag-over');
        });
    });

    // Mobile: Touch events for drag-and-drop
    let touchDraggedCard = null;
    let touchGhost = null;
    let touchStartY = 0;
    let touchStartX = 0;
    let longPressTimer = null;
    let isDragging = false;
    let currentTouchTarget = null;

    function getCardUnderTouch(touchX, touchY) {
        const elements = document.elementsFromPoint(touchX, touchY);
        return elements.find(el => el.closest('.media-card') && el.closest('.media-card') !== touchDraggedCard)?.closest('.media-card') || null;
    }

    function finishTouchDrag() {
        if (touchGhost) {
            touchGhost.remove();
            touchGhost = null;
        }
        if (touchDraggedCard) {
            touchDraggedCard.classList.remove('dragging');
        }
        priorityGrid.querySelectorAll('.media-card').forEach(card => {
            card.classList.remove('drag-over');
        });
        if (isDragging && touchDraggedCard && currentTouchTarget && currentTouchTarget !== touchDraggedCard) {
            const cards = [...priorityGrid.querySelectorAll('.media-card')];
            const draggedIndex = cards.indexOf(touchDraggedCard);
            const targetIndex = cards.indexOf(currentTouchTarget);
            if (draggedIndex < targetIndex) {
                currentTouchTarget.after(touchDraggedCard);
            } else {
                currentTouchTarget.before(touchDraggedCard);
            }
            const newOrder = [...priorityGrid.querySelectorAll('.media-card')].map(card => {
                const data = JSON.parse(card.querySelector('.info').dataset.raw);
                return data.mal_id;
            });
            const cat = watchlist[currentCategory];
            const planos = cat.planos || [];
            newOrder.forEach((malId, index) => {
                const item = planos.find(p => p.mal_id?.toString() === malId?.toString());
                if (item && item._progress) {
                    item._progress.priority_order = index;
                }
            });
            savePriorityOrder();
        }
        touchDraggedCard = null;
        currentTouchTarget = null;
        isDragging = false;
        clearTimeout(longPressTimer);
        longPressTimer = null;
    }

    priorityGrid.addEventListener('touchstart', (e) => {
        const card = e.target.closest('.media-card');
        if (!card) return;

        const touch = e.touches[0];
        touchStartX = touch.clientX;
        touchStartY = touch.clientY;
        touchDraggedCard = card;
        isDragging = false;

        longPressTimer = setTimeout(() => {
            isDragging = true;
            touchDraggedCard.classList.add('dragging');

            touchGhost = touchDraggedCard.cloneNode(true);
            touchGhost.style.position = 'fixed';
            touchGhost.style.zIndex = '10000';
            touchGhost.style.pointerEvents = 'none';
            touchGhost.style.opacity = '0.85';
            touchGhost.style.transform = 'scale(1.05) rotate(2deg)';
            touchGhost.style.width = touchDraggedCard.offsetWidth + 'px';
            touchGhost.style.boxShadow = '0 8px 24px rgba(0,0,0,0.4)';
            touchGhost.style.left = (touch.clientX - touchDraggedCard.offsetWidth / 2) + 'px';
            touchGhost.style.top = (touch.clientY - 40) + 'px';
            document.body.appendChild(touchGhost);
        }, 300);
    }, { passive: true });

    priorityGrid.addEventListener('touchmove', (e) => {
        if (!touchDraggedCard) return;

        const touch = e.touches[0];
        const dx = Math.abs(touch.clientX - touchStartX);
        const dy = Math.abs(touch.clientY - touchStartY);

        if (!isDragging && (dx > 10 || dy > 10) && !longPressTimer) {
            touchDraggedCard = null;
            return;
        }

        if (!isDragging && dx > 10) {
            clearTimeout(longPressTimer);
            longPressTimer = null;
            touchDraggedCard = null;
            return;
        }

        if (isDragging) {
            e.preventDefault();
            if (touchGhost) {
                touchGhost.style.left = (touch.clientX - touchDraggedCard.offsetWidth / 2) + 'px';
                touchGhost.style.top = (touch.clientY - 40) + 'px';
            }

            const target = getCardUnderTouch(touch.clientX, touch.clientY);
            if (target !== currentTouchTarget) {
                if (currentTouchTarget) currentTouchTarget.classList.remove('drag-over');
                if (target) target.classList.add('drag-over');
                currentTouchTarget = target;
            }
        }
    }, { passive: false });

    priorityGrid.addEventListener('touchend', () => {
        finishTouchDrag();
    });

    priorityGrid.addEventListener('touchcancel', () => {
        finishTouchDrag();
    });
}

function updateProgressSeason() {
    if (!selectedAnimeData) return;

    const seasonSelect = document.getElementById('editProgressSeason');
    const episodeSelect = document.getElementById('editProgressEpisode');
    if (!seasonSelect || !episodeSelect) return;

    const currentSeason = parseInt(seasonSelect.value);
    const seasonsData = selectedAnimeData.seasons || selectedAnimeData._progress?.seasons || [];

    let epsInSeason = selectedAnimeData.episodes || 1;
    if (seasonsData.length > 0) {
        const seasonInfo = seasonsData.find(s => s.season === currentSeason);
        if (seasonInfo) {
            epsInSeason = seasonInfo.episodes;
        }
    }

    const currentEp = parseInt(episodeSelect.value) || 1;
    const newEp = Math.min(currentEp, epsInSeason);

    episodeSelect.innerHTML = Array.from({length: Math.max(epsInSeason, 1)}, (_, i) =>
        `<option value="${i + 1}" ${newEp === i + 1 ? 'selected' : ''}>Ep ${i + 1}</option>`
    ).join('');
}

function updateProgress() {
    if (!selectedAnimeData) return;

    const listId = selectedAnimeData._listId;
    if (!listId) return;

    const seasonSelect = document.getElementById('editProgressSeason');
    const episodeSelect = document.getElementById('editProgressEpisode');

    const currentSeason = seasonSelect ? parseInt(seasonSelect.value) : 1;
    const currentEpisode = parseInt(episodeSelect?.value || 1);
    const seasonsData = selectedAnimeData.seasons || selectedAnimeData._progress?.seasons || [];

    let epsInSeason = selectedAnimeData.episodes || 1;
    if (seasonsData.length > 0) {
        const seasonInfo = seasonsData.find(s => s.season === currentSeason);
        if (seasonInfo) {
            epsInSeason = seasonInfo.episodes;
        }
    }

    const newProgress = {
        ...selectedAnimeData._progress,
        episodes_watched: currentEpisode,
        current_season: currentSeason,
        total_episodes: epsInSeason
    };

    getDb().then(db => {
        return db.updateProgress(listId, newProgress);
    }).then(() => {
        selectedAnimeData._progress = newProgress;
        updateCounts();
        renderDetailModal(selectedAnimeData);
        showToast('Progresso atualizado!');
    }).catch(err => console.error('Error updating progress:', err));
}

function incrementEpisode() {
    if (!selectedAnimeData) return;

    const listId = selectedAnimeData._listId;
    if (!listId) return;

    const currentProgress = selectedAnimeData._progress || {};
    const seasonsData = selectedAnimeData.seasons || currentProgress.seasons || [];
    const currentSeason = currentProgress.current_season || 1;

    let epsInSeason = currentProgress.total_episodes || selectedAnimeData.episodes || 1;
    if (seasonsData.length > 0) {
        const seasonInfo = seasonsData.find(s => s.season === currentSeason);
        if (seasonInfo) {
            epsInSeason = seasonInfo.episodes;
        }
    }

    const currentEp = currentProgress.episodes_watched || 1;

    if (currentEp >= epsInSeason) return;

    const newProgress = {
        ...currentProgress,
        episodes_watched: currentEp + 1,
        total_episodes: epsInSeason
    };

    getDb().then(db => {
        return db.updateProgress(listId, newProgress);
    }).then(() => {
        selectedAnimeData._progress = newProgress;
        updateCounts();
        renderDetailModal(selectedAnimeData);
        showToast('Episódio incrementado!');
    }).catch(err => console.error('Error incrementing:', err));
}

function markAsVisto() {
    if (!selectedAnimeData) return;

    const listId = selectedAnimeData._listId;
    if (!listId) return;

    const movie = isMovie(selectedAnimeData);
    const seasonsData = selectedAnimeData.seasons || selectedAnimeData._progress?.seasons || [];
    const totalEps = movie ? 0 : (selectedAnimeData.episodes || 1);
    const totalSeasons = movie ? 1 : (seasonsData.length || selectedAnimeData.seasonsCount || selectedAnimeData._progress?.total_seasons || 1);

    const newProgress = {
        ...selectedAnimeData._progress,
        episodes_watched: totalEps,
        total_episodes: totalEps,
        current_season: totalSeasons,
        total_seasons: totalSeasons,
        seasons: seasonsData.length > 0 ? seasonsData : null
    };

    getDb().then(db => {
        return db.updateListCategory(listId, 'vistos', newProgress);
    }).then(() => {
        return getDb().then(db => db.getUserList());
    }).then(data => {
        watchlist = data;
        updateCounts();
        closeDetailModal();
        renderList();
        showToast('Marcado como visto!');
    }).catch(err => console.error('Error marking as visto:', err));
}

function toggleFavorite() {
    if (!selectedAnimeData) {
        return;
    }

    const listId = selectedAnimeData._listId;
    const currentProgress = selectedAnimeData._progress || {};
    const isFavorite = currentProgress.is_favorite === true;
    const newIsFavorite = !isFavorite;

    const cat = watchlist[currentCategory];
    if (cat) {
        for (const listKey of ['vistos', 'planos', 'assistindo', 'dropados']) {
            const item = cat[listKey]?.find(a => a._listId === listId);
            if (item) {
                if (!item._progress) item._progress = {};
                item._progress.is_favorite = newIsFavorite;
                break;
            }
        }
    }

    const newProgress = { ...currentProgress, is_favorite: newIsFavorite };

    getDb().then(db => {
        return db.updateFavoriteStatus(listId, newProgress);
    }).then(() => {
        updateCounts();
        renderList();
        showToast(newIsFavorite ? 'Adicionado aos favoritos!' : 'Removido dos favoritos.');
    }).catch(err => {
        console.error('Error toggling favorite:', err);
        renderList();
    });
}

function addToList(status, progress = null) {
    if (!selectedAnimeData) return;

    const animeToAdd = { ...selectedAnimeData };
    if (progress) {
        animeToAdd.progress = progress;
    }

    const progressToSave = progress ? {
        episodesWatched: progress.episodesWatched || 0,
        totalEpisodes: progress.totalEpisodes || animeToAdd.episodes || 0,
        currentSeason: progress.currentSeason || 1,
        totalSeasons: progress.totalSeasons || 1,
        seasons: progress.seasons || animeToAdd.seasons || null
    } : null;

    const mediaType = isMovie(animeToAdd) ? 'movies' : currentCategory;

    getDb().then(db => {
        return db.addToList(animeToAdd, status, progressToSave, mediaType);
    }).then(() => {
        return getDb().then(db => db.getUserList());
    }).then(data => {
        watchlist = data;
        updateCounts();
        closeStatusModal();
        closeDetailModal();
        showToast('Adicionado à lista!');
        if (currentFilter !== 'search') {
            renderList();
        }
    }).catch(err => {
        console.error('Error adding to list:', err);
        closeStatusModal();
        closeDetailModal();
    });
}

function createCard(anime, showAddButton = false) {
    const status = getStatus(anime);
    const progress = getProgress(anime);
    const card = document.createElement('div');
    card.className = 'media-card';
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    
    if (status && currentFilter === 'search') {
        card.onclick = () => openDetailModal(anime);
    } else if (!status) {
        card.onclick = () => openDetailModal(anime);
    } else {
        card.onclick = () => openDetailModal(anime);
    }
    
    const image = anime.images?.jpg?.large_image_url || anime.images?.jpg?.image_url;
    const year = anime.year || (anime.aired?.string?.match(/\d{4}/)?.[0]) || 'N/A';
    const displayTitle = anime.titleEnglish || anime.title;

    card.setAttribute('aria-label', `Ver detalhes de ${displayTitle}`);
    
    const statusDot = status && status !== 'all' 
        ? `<div class="status-dot ${status}"></div>` 
        : '';

    const rewatchBadge = (status === 'vistos' && progress && progress.watchCount > 1)
        ? `<div class="rewatch-badge">${progress.watchCount}x</div>`
        : '';
    
    let progressBar = '';
    if (progress && progress.totalEpisodes > 0) {
        const percent = (progress.episodesWatched / progress.totalEpisodes) * 100;
        const isSeries = anime.type?.toLowerCase() === 'tv' || anime.type?.toLowerCase() === 'series';
        const progressText = isSeries && progress.totalSeasons > 1
            ? `${progress.episodesWatched}/${progress.totalEpisodes}`
            : `${progress.episodesWatched}/${progress.totalEpisodes} eps`;
        progressBar = `
            <div class="card-progress">
                <div class="card-progress-bar">
                    <div class="card-progress-fill" style="width: ${percent}%"></div>
                </div>
                <span class="card-progress-text">${progressText}</span>
            </div>
        `;
    }
    
    card.innerHTML = `
        <div class="poster-wrapper">
            ${statusDot ? `<div class="status-indicator">${statusDot}${rewatchBadge}</div>` : ''}
            ${status === 'planos' ? `
                ${!isMovie(anime) ? `
                <button class="start-btn" aria-label="Começar a ver ${displayTitle}" onclick="event.stopPropagation(); startWatching(JSON.parse(this.closest('.media-card').querySelector('.info').dataset.raw))">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                        <polygon points="5 3 19 12 5 21 5 3"/>
                    </svg>
                </button>
                ` : ''}
                <button class="priority-btn ${progress?.isPriority ? 'active' : ''}" aria-label="Prioridade" onclick="event.stopPropagation(); togglePriority('${anime.mal_id}')">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="${progress?.isPriority ? '#fdcb6e' : 'none'}" stroke="#fdcb6e" stroke-width="2">
                        <path d="M12 19V5M5 12l7-7 7 7"/>
                    </svg>
                </button>
            ` : ''}
            ${status === 'assistindo' ? `
                <button class="drop-btn" aria-label="Dropar ${displayTitle}" onclick="event.stopPropagation(); dropAnime(JSON.parse(this.closest('.media-card').querySelector('.info').dataset.raw))">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                        <circle cx="12" cy="12" r="10"/>
                        <path d="m15 9-6 6M9 9l6 6"/>
                    </svg>
                </button>
            ` : ''}
            ${status === 'dropados' ? `
                <button class="continue-btn" aria-label="Continuar assistindo ${displayTitle}" onclick="event.stopPropagation(); continueWatchingDrop(JSON.parse(this.closest('.media-card').querySelector('.info').dataset.raw))">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                        <polygon points="5 3 19 12 5 21 5 3"/>
                    </svg>
                </button>
            ` : ''}
            ${(status === 'vistos' || status === 'assistindo' || status === 'dropados' || progress?.isFavorite) ? `
                <button class="favorite-btn ${progress?.isFavorite ? 'active' : ''}" data-mal="${anime.mal_id}" aria-label="Favoritar ${displayTitle}" onclick="event.stopPropagation(); handleFavoriteClick('${anime.mal_id}')">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="${progress?.isFavorite ? '#f39c12' : 'none'}" stroke="#f39c12" stroke-width="2">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                    </svg>
                </button>
            ` : ''}
            <img class="poster" src="${image || ''}" alt="${displayTitle}" onerror="this.style.background='linear-gradient(135deg, #2d2d4a, #1a1a2e)'">
        </div>
        ${showAddButton && !status ? `<button class="add-btn" aria-label="Adicionar ${displayTitle}" data-anime='${JSON.stringify(anime).replace(/'/g, "&#39;")}'>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                <path d="M12 5v14M5 12h14"/>
            </svg>
        </button>` : ''}
        <div class="info" data-raw='${JSON.stringify(anime).replace(/'/g, "&#39;")}'>
            <h3 class="title">${displayTitle}</h3>
            <div class="meta">
                <span>${anime.type || 'Anime'}</span>
                <span class="meta-divider"></span>
                <span>${year}</span>
            </div>
            ${progressBar}
        </div>
    `;
    
    if (showAddButton && !status) {
        const addBtn = card.querySelector('.add-btn');
        if (addBtn) {
            addBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const animeData = JSON.parse(addBtn.dataset.anime);
                openDetailModal(animeData);
            });
        }
    }
    
    card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            card.click();
        }
    });

    return card;
}

function getFilterConfig() {
    return FILTER_CONFIG[currentFilter] || FILTER_CONFIG.search;
}

function updateHero() {
    const config = getFilterConfig();
    const hero = document.getElementById('hero');
    const heroTitle = document.getElementById('heroTitle');
    const heroSubtitle = document.getElementById('heroSubtitle');
    const searchInput = document.getElementById('searchInput');
    const heroSearchWrapper = document.getElementById('heroSearchWrapper');

    const categoryLabel = getCategoryLabel();

    if (currentFilter === 'home') {
        heroTitle.textContent = 'WatchList';
        heroSubtitle.textContent = 'Organize seus animes, séries e filmes favoritos';
    } else if (currentFilter === 'search') {
        heroTitle.textContent = 'WatchList';
        heroSubtitle.textContent = 'Busque e organize seus animes, séries e filmes favoritos';
    } else {
        heroTitle.textContent = config.heroTitle === 'Meus Animes' ? `Meus ${categoryLabel}` : config.heroTitle;
        heroSubtitle.textContent = config.subtitle;
    }

    if (config.showHero) {
        hero.classList.remove('hidden');
        if (heroSearchWrapper) {
            heroSearchWrapper.style.display = config.showSearch ? '' : 'none';
        }
        if (config.searchable) {
            searchInput.placeholder = `Filtrar em ${config.title.toLowerCase()}...`;
        } else {
            const searchNoun = currentCategory === 'series' ? 'série' : currentCategory === 'movies' ? 'filme' : 'anime';
            searchInput.placeholder = `Buscar ${searchNoun}...`;
        }
    } else {
        hero.classList.add('hidden');
    }
}

function renderHome() {
    const container = document.getElementById('resultsContainer');
    const title = document.getElementById('resultsTitle');
    const sourceContainer = document.getElementById('sourceBadgeContainer');
    const contentHeader = document.getElementById('contentHeader');
    
    contentHeader.classList.add('home-header');
    
    title.innerHTML = `
        <div class="home-title-row">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
                <polyline points="9 22 9 12 15 12 15 22"/>
            </svg>
            <span>Início</span>
        </div>
    `;
    sourceContainer.innerHTML = '';
    container.innerHTML = '';

    const animeData = watchlist.anime || DEFAULT_WATCHLIST.anime;
    const seriesData = watchlist.series || DEFAULT_WATCHLIST.series;
    const moviesData = watchlist.movies || DEFAULT_WATCHLIST.movies;

    const animeVistos = animeData.vistos.length;
    const animePlanos = animeData.planos.length;
    const animeAssistindo = animeData.assistindo.length;
    const animeDropados = animeData.dropados.length;
    const animeFavs = getFavoritesCount(animeData);
    const animeTotal = animeVistos + animePlanos + animeAssistindo + animeDropados;

    const seriesVistos = seriesData.vistos.length;
    const seriesPlanos = seriesData.planos.length;
    const seriesAssistindo = seriesData.assistindo.length;
    const seriesDropados = seriesData.dropados.length;
    const seriesFavs = getFavoritesCount(seriesData);
    const seriesTotal = seriesVistos + seriesPlanos + seriesAssistindo + seriesDropados;

    const moviesVistos = moviesData.vistos.length;
    const moviesPlanos = moviesData.planos.length;
    const moviesDropados = moviesData.dropados.length;
    const moviesFavs = getFavoritesCount(moviesData);
    const moviesTotal = moviesVistos + moviesPlanos + moviesDropados;

    const grandTotal = animeTotal + seriesTotal + moviesTotal;

    const greeting = getGreeting();

    let html = `<div class="home-page">`;

    html += `
        <div class="home-greeting">
            <h2 class="home-greeting-title">${greeting}</h2>
            <p class="home-greeting-sub">${grandTotal > 0 ? `Sua coleção tem <strong>${grandTotal}</strong> ${grandTotal === 1 ? 'item' : 'itens'}` : 'Comece adicionando animes, séries e filmes à sua coleção'}</p>
        </div>
    `;

    if (grandTotal > 0) {
        html += `<div class="home-stats">`;
        html += `
            <div class="home-stat-card" onclick="document.querySelector('[data-category=\\'anime\\'][data-filter=\\'all\\']').click()">
                <div class="home-stat-icon" style="background:rgba(108,92,231,0.15);color:#6c5ce7;">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="20" rx="2"/><path d="M7 2v20M17 2v20M2 12h20"/></svg>
                </div>
                <div class="home-stat-info">
                    <span class="home-stat-number">${animeTotal}</span>
                    <span class="home-stat-label">${animeTotal === 1 ? 'Anime' : 'Animes'}</span>
                </div>
            </div>
            <div class="home-stat-card" onclick="document.querySelector('[data-category=\\'series\\'][data-filter=\\'all\\']').click()">
                <div class="home-stat-icon" style="background:rgba(116,185,255,0.15);color:#74b9ff;">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="15" rx="2"/><polyline points="17 2 12 7 7 2"/></svg>
                </div>
                <div class="home-stat-info">
                    <span class="home-stat-number">${seriesTotal}</span>
                    <span class="home-stat-label">${seriesTotal === 1 ? 'Série' : 'Séries'}</span>
                </div>
            </div>
            <div class="home-stat-card" onclick="document.querySelector('[data-category=\\'movies\\'][data-filter=\\'all\\']').click()">
                <div class="home-stat-icon" style="background:rgba(253,203,110,0.15);color:#fdcb6e;">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="20" rx="2"/><path d="M7 2v20M17 2v20M2 12h20"/></svg>
                </div>
                <div class="home-stat-info">
                    <span class="home-stat-number">${moviesTotal}</span>
                    <span class="home-stat-label">${moviesTotal === 1 ? 'Filme' : 'Filmes'}</span>
                </div>
            </div>
            <div class="home-stat-card" onclick="document.querySelector('[data-filter=\\'home\\']').click(); document.querySelector('[data-category=\\'anime\\'][data-filter=\\'favoritos\\']').click()">
                <div class="home-stat-icon" style="background:rgba(243,156,18,0.15);color:#f39c12;">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                </div>
                <div class="home-stat-info">
                    <span class="home-stat-number">${animeFavs + seriesFavs + moviesFavs}</span>
                    <span class="home-stat-label">Favoritos</span>
                </div>
            </div>
            <div class="home-stat-card" onclick="document.querySelector('[data-category=\\'anime\\'][data-filter=\\'assistindo\\']').click()">
                <div class="home-stat-icon" style="background:rgba(0,217,165,0.15);color:#00d9a5;">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                </div>
                <div class="home-stat-info">
                    <span class="home-stat-number">${animeAssistindo + seriesAssistindo}</span>
                    <span class="home-stat-label">Assistindo</span>
                </div>
            </div>
        `;
        html += `</div>`;

        const continueWatching = [
            ...(animeData.assistindo || []),
            ...(seriesData.assistindo || [])
        ].filter(item => {
            const p = item._progress;
            return p && p.episodes_watched > 0 && p.episodes_watched < (p.total_episodes || item.episodes || 0);
        }).sort((a, b) => {
            return (b._listId || 0) - (a._listId || 0);
        }).slice(0, 6);

        if (continueWatching.length > 0) {
            html += `
                <div class="home-section">
                    <div class="home-section-header">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                        <h3>Continuar Assistindo</h3>
                    </div>
                    <div class="home-section-grid results-grid">
                        ${continueWatching.map(anime => `<div class="home-card-slot" data-anime='${JSON.stringify(anime).replace(/'/g, "&#39;")}'></div>`).join('')}
                    </div>
                </div>
            `;
        }

        const allFavorites = [
            ...(animeData.vistos || []),
            ...(animeData.planos || []),
            ...(animeData.assistindo || []),
            ...(animeData.dropados || []),
            ...(seriesData.vistos || []),
            ...(seriesData.planos || []),
            ...(seriesData.assistindo || []),
            ...(seriesData.dropados || []),
            ...(moviesData.vistos || []),
            ...(moviesData.planos || []),
            ...(moviesData.dropados || [])
        ].filter(item => item._progress?.is_favorite === true).slice(0, 6);

        if (allFavorites.length > 0) {
            html += `
                <div class="home-section">
                    <div class="home-section-header">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                        <h3>Favoritos</h3>
                    </div>
                    <div class="home-section-grid results-grid">
                        ${allFavorites.map(anime => `<div class="home-card-slot" data-anime='${JSON.stringify(anime).replace(/'/g, "&#39;")}'></div>`).join('')}
                    </div>
                </div>
            `;
        }

        const recentVistos = [
            ...(animeData.vistos || []),
            ...(moviesData.vistos || []),
            ...(seriesData.vistos || [])
        ].slice(-6).reverse();

        if (recentVistos.length > 0) {
            html += `
                <div class="home-section">
                    <div class="home-section-header">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                        <h3>Adicionados Recentemente</h3>
                    </div>
                    <div class="home-section-grid results-grid">
                        ${recentVistos.map(anime => `<div class="home-card-slot" data-anime='${JSON.stringify(anime).replace(/'/g, "&#39;")}'></div>`).join('')}
                    </div>
                </div>
            `;
        }

    } else {
        html += `
            <div class="home-empty">
                <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="color:var(--text-muted);opacity:0.4;margin-bottom:1.5rem;">
                    <circle cx="11" cy="11" r="8"/>
                    <path d="m21 21-4.35-4.35"/>
                </svg>
                <h3>Comece sua coleção</h3>
                <p>Use a aba "Buscar" para encontrar animes, séries e filmes e adicionar à sua lista.</p>
                <button class="home-cta" onclick="document.querySelector('[data-category=\\'anime\\'][data-filter=\\'search\\']').click()">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="11" cy="11" r="8"/>
                        <path d="m21 21-4.35-4.35"/>
                    </svg>
                    Buscar Animes
                </button>
            </div>
        `;
    }

    html += `</div>`;
    container.innerHTML = html;

    container.querySelectorAll('.home-card-slot').forEach(slot => {
        try {
            const animeData = JSON.parse(slot.dataset.anime);
            const card = createCard(animeData, false);
            slot.replaceWith(card);
        } catch (e) {}
    });

    startHeroBanner();
}

function getGreeting() {
    const hour = new Date().getHours();
    if (hour < 12) return 'Bom dia!';
    if (hour < 18) return 'Boa tarde!';
    return 'Boa noite!';
}

let heroBannerInterval = null;
let heroBannerIndex = 0;
let heroBannerImages = [];
let heroBannerActive = 'A';

function collectBannerImages() {
    const animeData = watchlist.anime || DEFAULT_WATCHLIST.anime;
    const seriesData = watchlist.series || DEFAULT_WATCHLIST.series;
    const moviesData = watchlist.movies || DEFAULT_WATCHLIST.movies;
    const allItems = [
        ...(animeData.vistos || []),
        ...(animeData.planos || []),
        ...(animeData.assistindo || []),
        ...(animeData.dropados || []),
        ...(seriesData.vistos || []),
        ...(seriesData.planos || []),
        ...(seriesData.assistindo || []),
        ...(seriesData.dropados || []),
        ...(moviesData.vistos || []),
        ...(moviesData.planos || []),
        ...(moviesData.dropados || [])
    ];

    const banners = [];
    const posters = [];

    for (const item of allItems) {
        const bg = item.backdrop || item.images?.backdrop;
        if (bg) {
            banners.push({ url: bg, title: item.titleEnglish || item.title });
        } else {
            const poster = item.images?.jpg?.large_image_url || item.images?.jpg?.image_url;
            if (poster) {
                posters.push({ url: poster, title: item.titleEnglish || item.title });
            }
        }
    }

    if (banners.length > 0) return banners;
    if (posters.length > 0) return posters;
    return [];
}

function startHeroBanner() {
    stopHeroBanner();

    heroBannerImages = collectBannerImages();
    if (heroBannerImages.length === 0) return;

    heroBannerIndex = 0;
    heroBannerActive = 'A';
    showHeroBanner(heroBannerImages[heroBannerIndex], 'A');

    if (heroBannerImages.length > 1) {
        heroBannerInterval = setInterval(() => {
            heroBannerIndex = (heroBannerIndex + 1) % heroBannerImages.length;
            const next = heroBannerActive === 'A' ? 'B' : 'A';
            const prev = heroBannerActive;

            const nextEl = document.getElementById('heroBanner' + next);
            const prevEl = document.getElementById('heroBanner' + prev);

            nextEl.style.backgroundImage = `url(${heroBannerImages[heroBannerIndex].url})`;
            nextEl.classList.add('active');

            setTimeout(() => {
                prevEl.classList.remove('active');
            }, 1200);

            heroBannerActive = next;
        }, 4000);
    }
}

function stopHeroBanner() {
    if (heroBannerInterval) {
        clearInterval(heroBannerInterval);
        heroBannerInterval = null;
    }
    ['A', 'B'].forEach(id => {
        const el = document.getElementById('heroBanner' + id);
        if (el) {
            el.style.backgroundImage = '';
            el.classList.remove('active');
        }
    });
}

function showHeroBanner(item, layer) {
    const banner = document.getElementById('heroBanner' + layer);
    if (!banner || !item) return;

    banner.style.backgroundImage = `url(${item.url})`;
    banner.classList.add('active');
}

function renderList(filterText = '') {
    const container = document.getElementById('resultsContainer');
    const title = document.getElementById('resultsTitle');
    const sourceContainer = document.getElementById('sourceBadgeContainer');
    const config = getFilterConfig();
    
    title.innerHTML = `${config.icon} ${config.title}`;
    sourceContainer.innerHTML = '';
    container.innerHTML = '';
    
    if (config.isListView) {
        if (currentFilter === 'all') {
            const cat = watchlist[currentCategory] || DEFAULT_WATCHLIST[currentCategory];

            const allItems = [
                ...(cat.vistos || []),
                ...(cat.planos || []),
                ...(cat.assistindo || []),
                ...(cat.dropados || [])
            ];
            const favoriteItems = allItems.filter(item => item._progress?.is_favorite === true);

            const sections = [
                { key: 'favoritos', label: 'Favoritos', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>', items: favoriteItems },
                { key: 'vistos', label: 'Vistos', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>', items: cat.vistos || [] },
                { key: 'planos', label: 'Plano pra Ver', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>', items: cat.planos || [] },
                { key: 'assistindo', label: 'Assistindo', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>', items: cat.assistindo || [] },
                { key: 'dropados', label: 'Dropados', icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/></svg>', items: cat.dropados || [] }
            ];
            
            sections.forEach(section => {
                let items = section.items ? [...section.items] : [...(cat[section.key] || [])];
                if (filterText) {
                    const lowerFilter = filterText.toLowerCase();
                    items = items.filter(anime => {
                        const animeTitle = anime.titleEnglish || anime.title;
                        return animeTitle.toLowerCase().includes(lowerFilter);
                    });
                }
                
                const sectionDiv = document.createElement('div');
                sectionDiv.className = 'results-section';
                
                const visibleItems = items.slice(0, 8);
                const hasMore = items.length > 8;
                
                sectionDiv.innerHTML = `
                    <div class="results-section-header">
                        <span class="results-section-icon">${section.icon}</span>
                        <span class="results-section-title">${section.label}</span>
                        <span class="results-section-count">${items.length}</span>
                    </div>
                    <div class="results-section-content">
                        <div class="results-grid"></div>
                        ${hasMore ? `
                            <div class="results-section-pagination">
                                <button class="pagination-btn show-more" data-section="${section.key}" data-page="1">
                                    Ver mais (${items.length - 8} restantes)
                                </button>
                            </div>
                        ` : ''}
                    </div>
                `;
                
                const grid = sectionDiv.querySelector('.results-grid');
                visibleItems.forEach(anime => grid.appendChild(createCard(anime, false)));
                
                container.appendChild(sectionDiv);
            });
            
            document.querySelectorAll('.pagination-btn.show-more').forEach(btn => {
                btn.addEventListener('click', () => {
                    const section = btn.dataset.section;
                    const page = parseInt(btn.dataset.page);
                    const items = cat[section];
                    const start = (page + 1) * 8;
                    const end = start + 8;
                    const newItems = items.slice(start, end);
                    
                    const grid = btn.closest('.results-section-content').querySelector('.results-grid');
                    newItems.forEach(anime => grid.appendChild(createCard(anime, false)));
                    
                    const paginationDiv = btn.closest('.results-section-pagination');
                    if (end >= items.length) {
                        paginationDiv.remove();
                    } else {
                        btn.dataset.page = page + 1;
                        btn.textContent = `Ver mais (${items.length - end} restantes)`;
                    }
                });
            });
            
            return;
        }
        
        let items;
        if (currentFilter === 'favoritos') {
            const cat = watchlist[currentCategory] || DEFAULT_WATCHLIST[currentCategory];
            const allItems = [
                ...(cat.vistos || []),
                ...(cat.planos || []),
                ...(cat.assistindo || [])
            ];
            items = allItems.filter(item => item._progress?.is_favorite === true);
        } else {
            items = [...((watchlist[currentCategory] || DEFAULT_WATCHLIST[currentCategory])[currentFilter] || [])];
        }
        
        if (filterText) {
            const lowerFilter = filterText.toLowerCase();
            items = items.filter(anime => {
                const animeTitle = anime.titleEnglish || anime.title;
                return animeTitle.toLowerCase().includes(lowerFilter);
            });
        }
        
        if (items.length === 0) {
            const noun = currentCategory === 'anime' ? 'anime' : currentCategory === 'series' ? 'série' : 'filme';
            const nounPlural = currentCategory === 'anime' ? 'animes' : currentCategory === 'series' ? 'séries' : 'filmes';
            const nounPluralCap = nounPlural.charAt(0).toUpperCase() + nounPlural.slice(1);
            let messages = {
                all: { title: `Nenhum ${noun} salvo`, desc: `Busque e adicione ${nounPlural} à sua lista` },
                favoritos: { title: 'Nenhum favorito', desc: `Marque ${nounPlural} como favoritos` },
                vistos: { title: `Nenhum ${noun} visto`, desc: `Marque ${nounPlural} como vistos` },
                planos: { title: 'Lista de planos vazia', desc: `Adicione ${nounPlural} que quer assistir` },
                assistindo: { title: `Nenhum ${noun} assistindo`, desc: `Marque ${nounPlural} que está assistindo` },
                dropados: { title: `Nenhum ${noun} dropado`, desc: `${nounPluralCap} que você desistiu de assistir aparecerão aqui` }
            };
            
            if (filterText) {
                messages[currentFilter] = { 
                    title: `Nenhum resultado para "${filterText}"`, 
                    desc: 'Tente outro termo de busca' 
                };
            }
            
            container.innerHTML = `
                <div class="empty-state">
                    <svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <rect x="3" y="3" width="18" height="18" rx="2"/>
                        <path d="M3 9h18M9 21V9"/>
                    </svg>
                    <h3>${messages[currentFilter]?.title || 'Nenhum anime'}</h3>
                    <p>${messages[currentFilter]?.desc || ''}</p>
                </div>
            `;
            return;
        }
        
        const sortContainer = document.createElement('div');
        sortContainer.className = 'sort-container';
        sortContainer.innerHTML = `
            <label class="sort-label" for="sortSelect">Ordenar por:</label>
            <select class="sort-select" id="sortSelect" aria-label="Ordenar itens">
                <option value="title-asc">Título (A-Z)</option>
                <option value="title-desc">Título (Z-A)</option>
                <option value="year-desc">Mais recente</option>
                <option value="year-asc">Mais antigo</option>
                <option value="score-desc">Melhor nota</option>
            </select>
        `;
        container.appendChild(sortContainer);

        sortContainer.querySelector('#sortSelect').addEventListener('change', (e) => {
            const [key, dir] = e.target.value.split('-');
            items.sort((a, b) => {
                let valA, valB;
                if (key === 'title') {
                    valA = (a.titleEnglish || a.title || '').toLowerCase();
                    valB = (b.titleEnglish || b.title || '').toLowerCase();
                    return dir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
                } else if (key === 'year') {
                    valA = parseInt(a.year) || 0;
                    valB = parseInt(b.year) || 0;
                } else if (key === 'score') {
                    valA = a.score || 0;
                    valB = b.score || 0;
                }
                return dir === 'asc' ? valA - valB : valB - valA;
            });
            const grid = container.querySelector('.results-grid');
            grid.innerHTML = '';
            items.forEach(anime => grid.appendChild(createCard(anime, false)));
        });

        if (currentFilter === 'planos' && !filterText) {
            const priorityItems = items.filter(a => a._progress?.is_priority);
            const regularItems = items.filter(a => !a._progress?.is_priority);

            if (priorityItems.length > 0) {
                const prioritySection = document.createElement('div');
                prioritySection.className = 'results-section priority-section';
                prioritySection.innerHTML = `
                    <div class="results-section-header">
                        <span class="results-section-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 19V5M5 12l7-7 7 7"/></svg></span>
                        <span class="results-section-title">Prioridades</span>
                        <span class="results-section-count">${priorityItems.length}</span>
                    </div>
                    <div class="results-section-content">
                        <div class="results-grid priority-grid" id="priorityGrid"></div>
                    </div>
                `;
                const priorityGrid = prioritySection.querySelector('.priority-grid');
                priorityItems.sort((a, b) => (a._progress?.priority_order || 0) - (b._progress?.priority_order || 0));
                priorityItems.forEach(anime => {
                    const card = createCard(anime, false);
                    card.setAttribute('draggable', 'true');
                    priorityGrid.appendChild(card);
                });
                container.appendChild(prioritySection);
            }

            const regularSection = document.createElement('div');
            regularSection.className = 'results-section';
            regularSection.innerHTML = `
                <div class="results-section-header">
                    <span class="results-section-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg></span>
                    <span class="results-section-title">Plano pra Ver</span>
                    <span class="results-section-count">${regularItems.length}</span>
                </div>
                <div class="results-section-content">
                    <div class="results-grid"></div>
                </div>
            `;
            const regularGrid = regularSection.querySelector('.results-grid');
            regularItems.forEach(anime => regularGrid.appendChild(createCard(anime, false)));
            container.appendChild(regularSection);

            setupPriorityDragAndDrop();
        } else {
            const grid = document.createElement('div');
            grid.className = 'results-grid';
            items.forEach(anime => grid.appendChild(createCard(anime, false)));
            container.appendChild(grid);
        }
    } else {
        container.innerHTML = `
            <div class="empty-state">
                <svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <circle cx="11" cy="11" r="8"/>
                    <path d="m21 21-4.35-4.35"/>
                </svg>
                <h3>${getSearchPlaceholder()}</h3>
                <p>Digite pelo menos 3 caracteres para buscar</p>
            </div>
        `;
    }
}

function showLoading(message = 'Buscando...') {
    const container = document.getElementById('resultsContainer');
    const sourceContainer = document.getElementById('sourceBadgeContainer');
    sourceContainer.innerHTML = '';
    container.innerHTML = `
        <div class="loading">
            <div class="spinner"></div>
            <span class="loading-text">${message}</span>
        </div>
    `;
}

function showError(message = 'Erro ao buscar') {
    const container = document.getElementById('resultsContainer');
    const sourceContainer = document.getElementById('sourceBadgeContainer');
    sourceContainer.innerHTML = '';
    container.innerHTML = `
        <div class="empty-state">
            <svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                <circle cx="12" cy="12" r="10"/>
                <path d="M12 8v4M12 16h.01"/>
            </svg>
            <h3>${message}</h3>
            <p>Tente outro termo de busca</p>
        </div>
    `;
}

function showResults(animes, source) {
    const container = document.getElementById('resultsContainer');
    const sourceContainer = document.getElementById('sourceBadgeContainer');
    const title = document.getElementById('resultsTitle');
    const config = getFilterConfig();
    
    title.innerHTML = `${config.icon} ${config.title}`;
    
    if (!animes || !animes.length) {
        sourceContainer.innerHTML = '';
        container.innerHTML = `
            <div class="empty-state">
                <svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <circle cx="11" cy="11" r="8"/>
                    <path d="m21 21-4.35-4.35"/>
                </svg>
                <h3>Nenhum resultado encontrado</h3>
                <p>Tente outro termo de busca</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = '';
    
    sourceContainer.innerHTML = `
        <div class="source-badge ${source}">
            <span class="dot"></span>
            Fonte: ${APIs[source].name}
        </div>
    `;
    
    const cat = watchlist[currentCategory] || DEFAULT_WATCHLIST[currentCategory];
    const savedIds = new Set([
        ...(cat.all || []).map(a => a.mal_id?.toString()),
        ...(cat.favoritos || []).map(a => a.mal_id?.toString()),
        ...(cat.vistos || []).map(a => a.mal_id?.toString()),
        ...(cat.planos || []).map(a => a.mal_id?.toString()),
        ...(cat.assistindo || []).map(a => a.mal_id?.toString()),
        ...(cat.dropados || []).map(a => a.mal_id?.toString())
    ]);
    
    const filteredAnimes = animes.filter(anime => !savedIds.has(anime.mal_id?.toString()));
    
    if (filteredAnimes.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <circle cx="11" cy="11" r="8"/>
                    <path d="m21 21-4.35-4.35"/>
                </svg>
                <h3>Todos os resultados já estão na sua lista</h3>
                <p>Tente outro termo de busca</p>
            </div>
        `;
        return;
    }
    
    const grid = document.createElement('div');
    grid.className = 'results-grid';
    filteredAnimes.forEach(anime => grid.appendChild(createCard(anime, true)));
    container.appendChild(grid);
    
    document.querySelector('.main-content').scrollIntoView({ behavior: 'smooth' });
}

async function tryAPI(apiKey, query, mediaType = 'anime') {
    const api = APIs[apiKey];
    if (api.type !== mediaType) return null;

    showLoading(`Tentando ${api.name}...`);

    try {
        let url, response, data;

        if (apiKey === 'jikan') {
            url = `${api.baseUrl}/anime?q=${encodeURIComponent(query)}&limit=12`;
            response = await fetch(url);
            if (!response.ok) return null;
            data = await response.json();
            if (data.data?.length) {
                return { items: api.normalize(data.data), source: apiKey };
            }
        } else if (apiKey === 'kitsu') {
            url = `${api.baseUrl}/anime?filter[text]=${encodeURIComponent(query)}&page[limit]=12`;
            response = await fetch(url, { headers: { 'Accept': 'application/vnd.api+json' } });
            if (!response.ok) return null;
            data = await response.json();
            if (data.data?.length) {
                return { items: api.normalize(data), source: apiKey };
            }
        } else if (apiKey === 'tmdb') {
            url = `${api.baseUrl}/search/tv?api_key=${api.apiKey}&query=${encodeURIComponent(query)}&language=pt-BR&page=1`;
            response = await fetch(url);
            if (!response.ok) return null;
            data = await response.json();
            if (data.results?.length) {
                const withDetails = await Promise.all(data.results.slice(0, 6).map(async (show) => {
                    try {
                        const detailRes = await fetch(`${api.baseUrl}/tv/${show.id}?api_key=${api.apiKey}&language=pt-BR`);
                        if (detailRes.ok) {
                            return await detailRes.json();
                        }
                    } catch {}
                    return show;
                }));
                return { items: api.normalize(withDetails), source: apiKey };
            }
        } else if (apiKey === 'tmdbMovie') {
            url = `${api.baseUrl}/search/movie?api_key=${api.apiKey}&query=${encodeURIComponent(query)}&language=pt-BR&page=1`;
            response = await fetch(url);
            if (!response.ok) return null;
            data = await response.json();
            if (data.results?.length) {
                const withDetails = await Promise.all(data.results.slice(0, 6).map(async (movie) => {
                    try {
                        const detailRes = await fetch(`${api.baseUrl}/movie/${movie.id}?api_key=${api.apiKey}&language=pt-BR`);
                        if (detailRes.ok) {
                            return await detailRes.json();
                        }
                    } catch {}
                    return movie;
                }));
                return { items: api.normalize(withDetails), source: apiKey };
            }
        } else if (apiKey === 'tvdb') {
            url = `${api.baseUrl}/search/shows?q=${encodeURIComponent(query)}`;
            response = await fetch(url);
            if (!response.ok) return null;
            data = await response.json();
            if (data?.length) {
                const withDetails = await Promise.all(data.slice(0, 6).map(async (show) => {
                    try {
                        const detailRes = await fetch(`${api.baseUrl}/shows/${show.id}?embed=seasons,episodes`);
                        if (detailRes.ok) {
                            const fullShow = await detailRes.json();
                            if (fullShow._embedded?.episodes) {
                                const episodesBySeason = {};
                                fullShow._embedded.episodes.forEach(ep => {
                                    const s = ep.season;
                                    if (!episodesBySeason[s]) episodesBySeason[s] = 0;
                                    episodesBySeason[s]++;
                                });
                                fullShow._embedded.seasons = fullShow._embedded.seasons.map(season => ({
                                    ...season,
                                    episodeCount: episodesBySeason[season.number] || 0
                                }));
                            }
                            return fullShow;
                        }
                    } catch {}
                    return show;
                }));
                return { items: api.normalize(withDetails), source: apiKey };
            }
        } else if (apiKey === 'omdb') {
            url = `${api.baseUrl}/?apikey=${api.apiKey}&type=series&s=${encodeURIComponent(query)}`;
            response = await fetch(url);
            if (!response.ok) return null;
            data = await response.json();
            if (data.Search?.length) {
                return { items: api.normalize(data), source: apiKey };
            }
        }
        return null;
    } catch (error) {
        console.warn(`${api.name} falhou:`, error);
        return null;
    }
}

async function searchMedia(query) {
    if (!query.trim()) {
        renderList();
        return;
    }

    const mediaType = currentCategory;
    const apiOrder = API_ORDER[mediaType] || API_ORDER.anime;

    for (const apiKey of apiOrder) {
        const result = await tryAPI(apiKey, query, mediaType);
        if (result) {
            showResults(result.items, result.source);
            return;
        }
    }

    showError('Todas as fontes falharam');
}

const searchInput = document.getElementById('searchInput');

searchInput.addEventListener('input', (e) => {
    clearTimeout(searchTimeout);
    const query = e.target.value;
    const currentConfig = getFilterConfig();
    
    if (currentConfig.isHomeView) return;
    
    if (currentConfig.searchable) {
        renderList(query);
    } else {
        if (query.length >= 3) {
            searchTimeout = setTimeout(() => searchMedia(query), 300);
        } else if (query.length === 0) {
            const title = document.getElementById('resultsTitle');
            const container = document.getElementById('resultsContainer');
            const sourceContainer = document.getElementById('sourceBadgeContainer');
            title.innerHTML = `${currentConfig.icon} ${currentConfig.title}`;
            sourceContainer.innerHTML = '';
            container.innerHTML = `
                <div class="empty-state">
                    <svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <circle cx="11" cy="11" r="8"/>
                        <path d="m21 21-4.35-4.35"/>
                    </svg>
                    <h3>${getSearchPlaceholder()}</h3>
                    <p>Digite pelo menos 3 caracteres para buscar</p>
                </div>
            `;
        }
    }
});

document.querySelectorAll('.sidebar-item:not(.disabled)').forEach(item => {
    item.addEventListener('click', () => {
        document.querySelectorAll('.sidebar-item').forEach(i => i.classList.remove('active'));
        item.classList.add('active');
        
        currentCategory = item.dataset.category || 'anime';
        currentFilter = item.dataset.filter || 'search';
        
        searchInput.value = '';
        
        updateHero();
        
        const config = getFilterConfig();
        const contentHeader = document.getElementById('contentHeader');
        if (config.isHomeView) {
            renderHome();
        } else {
            contentHeader.classList.remove('home-header');
            stopHeroBanner();
            if (!config.isListView) {
                const container = document.getElementById('resultsContainer');
                const title = document.getElementById('resultsTitle');
                const sourceContainer = document.getElementById('sourceBadgeContainer');
                title.innerHTML = `${config.icon} ${config.title}`;
                sourceContainer.innerHTML = '';
                container.innerHTML = `
                    <div class="empty-state">
                        <svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                            <circle cx="11" cy="11" r="8"/>
                            <path d="m21 21-4.35-4.35"/>
                        </svg>
                        <h3>${getSearchPlaceholder()}</h3>
                        <p>Digite pelo menos 3 caracteres para buscar</p>
                    </div>
                `;
            } else {
                renderList();
            }
        }
    });
});

detailModalClose.addEventListener('click', closeDetailModal);
detailModal.addEventListener('click', (e) => {
    if (e.target === detailModal) closeDetailModal();
});

modalClose.addEventListener('click', closeStatusModal);
statusModal.addEventListener('click', (e) => {
    if (e.target === statusModal) closeStatusModal();
});

document.getElementById('rewatchCancel').addEventListener('click', closeRewatchModal);
rewatchModal.addEventListener('click', (e) => {
    if (e.target === rewatchModal) closeRewatchModal();
});
document.getElementById('rewatchConfirm').addEventListener('click', () => startRewatch());

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        if (detailModal.classList.contains('active')) closeDetailModal();
        if (statusModal.classList.contains('active')) closeStatusModal();
        if (rewatchModal.classList.contains('active')) closeRewatchModal();
    }
});

async function init() {
    const user = getUser();
    const userEmail = document.getElementById('userEmail');
    if (user && user.email) {
        userEmail.textContent = user.email;
    }

    document.getElementById('logoutBtn').addEventListener('click', async () => {
        const { signOut } = await import('./auth.js');
        signOut();
        window.location.href = 'login.html';
    });

    try {
        const dbModule = await getDb();
        watchlist = await dbModule.getUserList();
    } catch (err) {
        console.error('Error loading list:', err);
    }

    updateCounts();
    updateHero();
    renderHome();
}

window.openDetailModal = openDetailModal;
window.openStatusModal = openStatusModal;
window.confirmAddToList = confirmAddToList;
window.removeFromList = removeFromList;
window.updateProgress = updateProgress;
window.updateProgressSeason = updateProgressSeason;
window.incrementEpisode = incrementEpisode;
window.markAsVisto = markAsVisto;
window.toggleFavorite = toggleFavorite;
window.closeDetailModal = closeDetailModal;
window.closeStatusModal = closeStatusModal;
window.openRewatchModal = openRewatchModal;
window.removeRewatchCount = removeRewatchCount;
window.updateSeasonEpisodes = updateSeasonEpisodes;
window.handleFavoriteClick = handleFavoriteClick;
window.startWatching = startWatching;
window.togglePriority = togglePriority;
window.dropAnime = dropAnime;
window.continueWatchingDrop = continueWatchingDrop;

function handleFavoriteClick(malId) {
    let animeToToggle = null;
    const categories = [currentCategory, ...Object.keys(watchlist)];
    const listsToSearch = ['vistos', 'planos', 'assistindo', 'dropados'];

    for (const categoryKey of categories) {
        const cat = watchlist[categoryKey];
        if (!cat) continue;
        for (const listKey of listsToSearch) {
            animeToToggle = cat[listKey]?.find(a => a.mal_id?.toString() === malId?.toString());
            if (animeToToggle) break;
        }
        if (animeToToggle) {
            currentCategory = categoryKey;
            break;
        }
    }

    if (animeToToggle) {
        selectedAnimeData = animeToToggle;
        toggleFavorite();
    }
}

const hamburgerBtn = document.getElementById('hamburgerBtn');
const sidebarOverlay = document.getElementById('sidebarOverlay');
const sidebar = document.querySelector('.sidebar');

function openSidebar() {
    sidebar.classList.add('open');
    sidebarOverlay.classList.add('active');
    document.body.style.overflow = 'hidden';
}

function closeSidebar() {
    sidebar.classList.remove('open');
    sidebarOverlay.classList.remove('active');
    document.body.style.overflow = '';
}

hamburgerBtn.addEventListener('click', openSidebar);
sidebarOverlay.addEventListener('click', closeSidebar);

document.querySelectorAll('.sidebar-item').forEach(item => {
    item.addEventListener('click', () => {
        if (window.innerWidth <= 600) closeSidebar();
    });
});

init();
