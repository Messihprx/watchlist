import { getSupabase, getUser } from './auth.js';

let categoriesCache = null;
let userExistsCache = false;

async function ensureUserExists() {
    if (userExistsCache) return;

    const user = getUser();
    if (!user) throw new Error('Not authenticated');

    const client = await getSupabase();

    const { data: existingUser } = await client
        .from('users')
        .select('id')
        .eq('id', user.id)
        .single();

    if (!existingUser) {
        const { error } = await client
            .from('users')
            .insert({ id: user.id, email: user.email });

        if (error && error.code !== '23505') {
            console.error('Error creating user record:', error);
        }
    }
    userExistsCache = true;
}

async function getCategories() {
    if (categoriesCache) return categoriesCache;

    const client = await getSupabase();
    const { data, error } = await client
        .from('categories')
        .select('*');

    if (error) throw error;

    if (!data || data.length === 0) {
        await client.from('categories').insert([
            { name: 'Todos', slug: 'all', icon: 'home', color: '#6c5ce7', sort_order: 0 },
            { name: 'Vistos', slug: 'vistos', icon: 'check-circle', color: '#00d9a5', sort_order: 1 },
            { name: 'Plano pra Ver', slug: 'planos', icon: 'bookmark', color: '#fdcb6e', sort_order: 2 },
            { name: 'Assistindo', slug: 'assistindo', icon: 'play', color: '#74b9ff', sort_order: 3 }
        ]);
        const { data: newData } = await client.from('categories').select('*');
        categoriesCache = newData;
    } else {
        categoriesCache = data;
    }
    return categoriesCache;
}

async function getCategoryId(slug) {
    const cats = await getCategories();
    const cat = cats.find(c => c.slug === slug);
    return cat?.id;
}

export async function findOrCreateMedia(anime, mediaType = 'anime') {
    const client = await getSupabase();
    const sourceApi = anime.source || 'jikan';
    const malId = anime.mal_id;

    const existingImages = anime.images || {};
    const imagesWithBackdrop = existingImages.backdrop ? existingImages : 
        (anime.backdrop ? { ...existingImages, backdrop: anime.backdrop } : existingImages);

    const mediaData = {
        mal_id: malId,
        title: anime.title,
        title_english: anime.titleEnglish || null,
        title_japanese: anime.titleJapanese || null,
        images: imagesWithBackdrop,
        type: mediaType,
        episodes: anime.seasonsCount || anime.episodes || null,
        status: anime.status || null,
        season: anime.season || null,
        season_year: anime.seasonYear || anime.year || null,
        year: anime.year || null,
        aired: anime.aired || null,
        synopsis: anime.synopsis || null,
        genres: anime.genres || [],
        studios: anime.studios || [],
        source: anime.source || null,
        score: anime.score || null,
        source_api: sourceApi
    };

    const { data, error } = await client
        .from('media')
        .upsert(mediaData, { onConflict: 'mal_id,source_api' })
        .select()
        .single();

    if (error) throw error;
    return data;
}

export async function addToList(anime, categorySlug, progress = null, mediaType = 'anime') {
    const user = getUser();
    if (!user) throw new Error('Not authenticated');

    await ensureUserExists();

    const client = await getSupabase();
    const media = await findOrCreateMedia(anime, mediaType);
    const categoryId = await getCategoryId(categorySlug);

    const { data: existing } = await client
        .from('user_lists')
        .select('id')
        .eq('user_id', user.id)
        .eq('media_id', media.id)
        .single();

    if (existing) {
        return await updateListCategory(existing.id, categorySlug, progress);
    }

    let progressData;
    if (progress) {
        progressData = {
            episodes_watched: progress.episodesWatched || 0,
            total_episodes: progress.totalEpisodes || anime.episodes || 0,
            current_season: progress.currentSeason || 1,
            total_seasons: progress.totalSeasons || 1,
            seasons: progress.seasons || null
        };
    } else {
        progressData = {
            episodes_watched: categorySlug === 'vistos' ? (anime.episodes || 0) : 0,
            total_episodes: anime.episodes || 0,
            current_season: 1,
            total_seasons: anime.seasonsCount || anime.seasons?.length || 1,
            seasons: anime.seasons || null
        };
    }

    if (categorySlug === 'vistos') {
        progressData.episodes_watched = anime.episodes || progressData.total_episodes;
    }

    const { data, error } = await client
        .from('user_lists')
        .insert({
            user_id: user.id,
            media_id: media.id,
            category_id: categoryId,
            progress: progressData
        })
        .select()
        .single();

    if (error) throw error;
    return data;
}

export async function removeFromList(listId) {
    const user = getUser();
    if (!user) throw new Error('Not authenticated');

    const client = await getSupabase();
    const { error } = await client
        .from('user_lists')
        .delete()
        .eq('id', listId)
        .eq('user_id', user.id);

    if (error) throw error;
}

export async function updateProgress(listId, episodesWatched, currentSeason = null) {
    const user = getUser();
    if (!user) throw new Error('Not authenticated');

    const client = await getSupabase();

    const { data: item } = await client
        .from('user_lists')
        .select('progress')
        .eq('id', listId)
        .eq('user_id', user.id)
        .single();

    if (!item) throw new Error('Item not found');

    const newProgress = {
        ...item.progress,
        episodes_watched: episodesWatched,
        current_season: currentSeason || item.progress.current_season || 1
    };

    const { error } = await client
        .from('user_lists')
        .update({ progress: newProgress })
        .eq('id', listId)
        .eq('user_id', user.id);

    if (error) throw error;
}

export async function updateFavoriteStatus(listId, isFavorite) {
    const user = getUser();
    if (!user) throw new Error('Not authenticated');

    const client = await getSupabase();

    const { data: item } = await client
        .from('user_lists')
        .select('progress')
        .eq('id', listId)
        .eq('user_id', user.id)
        .single();

    if (!item) throw new Error('Item not found');

    const newProgress = {
        ...item.progress,
        is_favorite: isFavorite
    };

    const { error } = await client
        .from('user_lists')
        .update({ progress: newProgress })
        .eq('id', listId)
        .eq('user_id', user.id);

    if (error) throw error;
}

export async function updatePriorityStatus(listId, isPriority, priorityOrder = 0) {
    const user = getUser();
    if (!user) throw new Error('Not authenticated');

    const client = await getSupabase();

    const { data: item } = await client
        .from('user_lists')
        .select('progress')
        .eq('id', listId)
        .eq('user_id', user.id)
        .single();

    if (!item) throw new Error('Item not found');

    const newProgress = {
        ...item.progress,
        is_priority: isPriority,
        priority_order: isPriority ? priorityOrder : undefined
    };

    const { error } = await client
        .from('user_lists')
        .update({ progress: newProgress })
        .eq('id', listId)
        .eq('user_id', user.id);

    if (error) throw error;
}

export async function updateListCategory(listId, newCategorySlug, progress = null) {
    const user = getUser();
    if (!user) throw new Error('Not authenticated');

    const client = await getSupabase();
    const categoryId = await getCategoryId(newCategorySlug);

    const updateData = { category_id: categoryId };
    if (progress) {
        const { data: existing } = await client
            .from('user_lists')
            .select('progress')
            .eq('id', listId)
            .eq('user_id', user.id)
            .single();

        const mergedProgress = {
            ...(existing?.progress || {}),
            episodes_watched: progress.episodesWatched || 0,
            total_episodes: progress.totalEpisodes || 0,
            current_season: progress.currentSeason || 1,
            total_seasons: progress.totalSeasons || 1,
            seasons: progress.seasons || null
        };

        if (progress.watchCount !== undefined) {
            mergedProgress.watch_count = progress.watchCount;
        }

        updateData.progress = mergedProgress;
    }

    const { error } = await client
        .from('user_lists')
        .update(updateData)
        .eq('id', listId)
        .eq('user_id', user.id);

    if (error) throw error;
}

export async function updateWatchCount(listId, watchCount) {
    const user = getUser();
    if (!user) throw new Error('Not authenticated');

    const client = await getSupabase();

    const { data: item } = await client
        .from('user_lists')
        .select('progress')
        .eq('id', listId)
        .eq('user_id', user.id)
        .single();

    if (!item) throw new Error('Item not found');

    const newProgress = {
        ...item.progress,
        watch_count: watchCount
    };

    const { error } = await client
        .from('user_lists')
        .update({ progress: newProgress })
        .eq('id', listId)
        .eq('user_id', user.id);

    if (error) throw error;
}

export async function getUserList() {
    const user = getUser();
    if (!user) return { anime: { all: [], vistos: [], planos: [], assistindo: [] }, series: { all: [], vistos: [], planos: [], assistindo: [] } };

    const client = await getSupabase();

    const { data, error } = await client
        .from('user_lists')
        .select(`
            id,
            progress,
            created_at,
            media:media_id (
                mal_id,
                title,
                title_english,
                title_japanese,
                images,
                type,
                episodes,
                status,
                season,
                season_year,
                year,
                aired,
                synopsis,
                genres,
                score,
                source_api
            ),
            category:category_id (
                id,
                name,
                slug
            )
        `)
        .eq('user_id', user.id);

    if (error) throw error;

    const result = {
        anime: { all: [], favoritos: [], vistos: [], planos: [], assistindo: [] },
        series: { all: [], favoritos: [], vistos: [], planos: [], assistindo: [] }
    };

    for (const item of data || []) {
        if (!item.media || !item.category) continue;

        const media = item.media;
        const catSlug = item.category.slug;
        const mediaType = (media.type || 'anime').toLowerCase() === 'anime' ? 'anime' : 'series';

        const animeData = {
            mal_id: media.mal_id,
            title: media.title,
            titleEnglish: media.title_english,
            titleJapanese: media.title_japanese,
            images: media.images,
            backdrop: media.images?.backdrop || null,
            type: media.type,
            episodes: media.episodes,
            status: media.status,
            season: media.season,
            seasonYear: media.season_year,
            year: media.year,
            aired: media.aired,
            synopsis: media.synopsis,
            genres: media.genres,
            score: media.score,
            source: media.source_api,
            seasonsCount: mediaType === 'series' && item.progress?.seasons ? item.progress.seasons.length : (mediaType === 'series' ? media.episodes : null),
            seasons: item.progress?.seasons || null,
            _listId: item.id,
            _progress: item.progress,
            _categorySlug: catSlug
        };

        if (['vistos', 'favoritos', 'planos', 'assistindo'].includes(catSlug)) {
            result[mediaType][catSlug].push(animeData);
        } else {
            result[mediaType].all.push(animeData);
        }
    }

    return result;
}

export async function getListIdByAnime(anime) {
    const user = getUser();
    if (!user) return null;

    const client = await getSupabase();
    const sourceApi = anime.source || 'jikan';
    const malId = anime.mal_id;

    const { data: media } = await client
        .from('media')
        .select('id')
        .eq('mal_id', malId)
        .eq('source_api', sourceApi)
        .single();

    if (!media) return null;

    const { data: listItem } = await client
        .from('user_lists')
        .select('id')
        .eq('user_id', user.id)
        .eq('media_id', media.id)
        .single();

    return listItem?.id || null;
}
