-- ============================================
-- WATCHLIST - ESTRUTURA DO BANCO DE DADOS
-- Plataforma: Supabase (PostgreSQL)
-- ============================================

-- ============================================
-- EXTENSÕES
-- ============================================
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================
-- TABELAS PRINCIPAIS
-- ============================================

-- Tabela de usuários (integração com Supabase Auth)
CREATE TABLE IF NOT EXISTS public.users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email TEXT UNIQUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Tabela de mídias (animes e séries)
CREATE TABLE IF NOT EXISTS public.media (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    mal_id INTEGER,
    kitsu_id TEXT,
    title TEXT NOT NULL,
    title_english TEXT,
    title_japanese TEXT,
    images JSONB,
    type TEXT DEFAULT 'anime',
    episodes INTEGER,
    total_episodes INTEGER,
    current_episode INTEGER DEFAULT 0,
    status TEXT,
    season TEXT,
    season_year INTEGER,
    year INTEGER,
    aired JSONB,
    synopsis TEXT,
    genres JSONB DEFAULT '[]'::JSONB,
    studios JSONB DEFAULT '[]'::JSONB,
    source TEXT,
    score NUMERIC(4, 2),
    source_api TEXT DEFAULT 'jikan',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Adicionar constraint unique para media (se não existir)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'media_mal_id_source_api_key'
    ) THEN
        ALTER TABLE public.media ADD CONSTRAINT media_mal_id_source_api_key UNIQUE (mal_id, source_api);
    END IF;
END $$;

-- Tabela de categorias (listas)
CREATE TABLE IF NOT EXISTS public.categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    icon TEXT,
    color TEXT,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Inserir categorias padrão
INSERT INTO public.categories (name, slug, icon, color, sort_order) VALUES
    ('Todos', 'all', 'home', '#6c5ce7', 0),
    ('Favoritos', 'favoritos', 'star', '#f39c12', 1),
    ('Vistos', 'vistos', 'check-circle', '#00d9a5', 2),
    ('Plano pra Ver', 'planos', 'bookmark', '#fdcb6e', 3),
    ('Assistindo', 'assistindo', 'play', '#74b9ff', 4),
    ('Dropados', 'dropados', 'x-circle', '#e17055', 5)
ON CONFLICT (slug) DO NOTHING;

-- ============================================
-- TABELAS DE RELACIONAMENTO
-- ============================================

-- Tabela de lista do usuário (itens salvos)
CREATE TABLE IF NOT EXISTS public.user_lists (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    media_id UUID NOT NULL REFERENCES public.media(id) ON DELETE CASCADE,
    category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
    progress JSONB DEFAULT '{
        "episodes_watched": 0,
        "total_episodes": 0,
        "current_season": 1,
        "total_seasons": 1
    }'::JSONB,
    status TEXT DEFAULT 'active',
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, media_id)
);

-- Índice para otimizar buscas
CREATE INDEX IF NOT EXISTS idx_user_lists_user_id ON public.user_lists(user_id);
CREATE INDEX IF NOT EXISTS idx_user_lists_category_id ON public.user_lists(category_id);
CREATE INDEX IF NOT EXISTS idx_user_lists_media_id ON public.user_lists(media_id);

-- Tabela de histórico de alterações
CREATE TABLE IF NOT EXISTS public.status_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    media_id UUID NOT NULL REFERENCES public.media(id) ON DELETE CASCADE,
    from_category_id UUID REFERENCES public.categories(id),
    to_category_id UUID REFERENCES public.categories(id),
    progress JSONB,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_status_history_user_id ON public.status_history(user_id);
CREATE INDEX IF NOT EXISTS idx_status_history_media_id ON public.status_history(media_id);
CREATE INDEX IF NOT EXISTS idx_status_history_created_at ON public.status_history(created_at);

-- ============================================
-- TABELAS DE CACHE (opcional)
-- ============================================

-- Cache de buscas (para reduzir chamadas às APIs)
CREATE TABLE IF NOT EXISTS public.search_cache (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    query TEXT NOT NULL,
    source_api TEXT NOT NULL,
    results JSONB NOT NULL,
    cached_at TIMESTAMPTZ DEFAULT NOW(),
    expires_at TIMESTAMPTZ DEFAULT NOW() + INTERVAL '1 day'
);

CREATE INDEX IF NOT EXISTS idx_search_cache_query ON public.search_cache(query);
CREATE INDEX IF NOT EXISTS idx_search_cache_expires_at ON public.search_cache(expires_at);

-- ============================================
-- FUNÇÕES E TRIGGERS
-- ============================================

-- Função para atualizar updated_at
CREATE OR REPLACE FUNCTION public.update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger para media.updated_at
DROP TRIGGER IF EXISTS trigger_media_updated_at ON public.media;
CREATE TRIGGER trigger_media_updated_at
    BEFORE UPDATE ON public.media
    FOR EACH ROW
    EXECUTE FUNCTION public.update_updated_at();

-- Trigger para user_lists.updated_at
DROP TRIGGER IF EXISTS trigger_user_lists_updated_at ON public.user_lists;
CREATE TRIGGER trigger_user_lists_updated_at
    BEFORE UPDATE ON public.user_lists
    FOR EACH ROW
    EXECUTE FUNCTION public.update_updated_at();

-- Trigger para users.updated_at
DROP TRIGGER IF EXISTS trigger_users_updated_at ON public.users;
CREATE TRIGGER trigger_users_updated_at
    BEFORE UPDATE ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.update_updated_at();

-- Função para registrar histórico ao mudar de status
CREATE OR REPLACE FUNCTION public.record_status_change()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.category_id IS DISTINCT FROM NEW.category_id THEN
        INSERT INTO public.status_history (user_id, media_id, from_category_id, to_category_id, progress)
        VALUES (NEW.user_id, NEW.media_id, OLD.category_id, NEW.category_id, NEW.progress);
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger para registrar mudanças
DROP TRIGGER IF EXISTS trigger_record_status_change ON public.user_lists;
CREATE TRIGGER trigger_record_status_change
    AFTER UPDATE ON public.user_lists
    FOR EACH ROW
    EXECUTE FUNCTION public.record_status_change();

-- ============================================
-- POLÍTICAS DE SEGURANÇA (RLS)
-- ============================================

-- Habilitar RLS
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

-- Políticas para users (usuários só veem seus próprios dados)
CREATE POLICY "Users can view own profile" ON public.users
    FOR SELECT USING (auth.uid() = id);

CREATE POLICY "Users can update own profile" ON public.users
    FOR UPDATE USING (auth.uid() = id);

-- Políticas para user_lists
CREATE POLICY "Users can view own list" ON public.user_lists
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own list items" ON public.user_lists
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own list items" ON public.user_lists
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own list items" ON public.user_lists
    FOR DELETE USING (auth.uid() = user_id);

-- Políticas para status_history
CREATE POLICY "Users can view own history" ON public.status_history
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own history" ON public.status_history
    FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Políticas para media (pode ver todos, mas só inserir via API)
CREATE POLICY "Anyone can view media" ON public.media
    FOR SELECT USING (true);

CREATE POLICY "Service role can insert media" ON public.media
    FOR INSERT WITH CHECK (true);

-- Políticas para categories (pode ver todos)
CREATE POLICY "Anyone can view categories" ON public.categories
    FOR SELECT USING (true);

-- ============================================
-- STORAGE (para futuras imagens)
-- ============================================

-- Bucket para avatares (se precisar)
-- INSERT INTO storage.buckets (id, name, public) VALUES ('avatars', 'avatars', true);

-- ============================================
-- FUNÇÕES AUXILIARES ÚTEIS
-- ============================================

-- Buscar ou criar mídia
CREATE OR REPLACE FUNCTION public.find_or_create_media(
    p_mal_id INTEGER,
    p_kitsu_id TEXT,
    p_title TEXT,
    p_title_english TEXT,
    p_title_japanese TEXT,
    p_images JSONB,
    p_type TEXT,
    p_episodes INTEGER,
    p_status TEXT,
    p_year INTEGER,
    p_synopsis TEXT,
    p_genres JSONB,
    p_score NUMERIC,
    p_source TEXT
) RETURNS UUID AS $$
DECLARE
    v_media_id UUID;
    v_mal_id_exists INTEGER;
BEGIN
    -- Verificar se já existe pelo mal_id e source
    SELECT id INTO v_media_id
    FROM public.media
    WHERE mal_id = p_mal_id AND source_api = p_source;
    
    IF v_media_id IS NOT NULL THEN
        RETURN v_media_id;
    END IF;
    
    -- Criar novo registro
    INSERT INTO public.media (
        mal_id, title, title_english, title_japanese, images,
        type, episodes, status, year, synopsis, genres, score, source_api
    ) VALUES (
        p_mal_id, p_title, p_title_english, p_title_japanese, p_images,
        p_type, p_episodes, p_status, p_year, p_synopsis, p_genres, p_score, p_source
    )
    RETURNING id INTO v_media_id;
    
    RETURN v_media_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Atualizar progresso
CREATE OR REPLACE FUNCTION public.update_progress(
    p_list_id UUID,
    p_episodes_watched INTEGER,
    p_current_season INTEGER DEFAULT NULL
) RETURNS VOID AS $$
DECLARE
    v_current JSONB;
BEGIN
    SELECT progress INTO v_current
    FROM public.user_lists
    WHERE id = p_list_id;
    
    UPDATE public.user_lists
    SET progress = jsonb_set(
        jsonb_set(v_current, '{episodes_watched}', to_jsonb(p_episodes_watched)),
        '{current_season}',
        COALESCE(to_jsonb(p_current_season), v_current->>'current_season')::JSONB
    ),
    updated_at = NOW()
    WHERE id = p_list_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Mover para categoria (com histórico)
CREATE OR REPLACE FUNCTION public.move_to_category(
    p_list_id UUID,
    p_category_slug TEXT
) RETURNS VOID AS $$
DECLARE
    v_category_id UUID;
BEGIN
    SELECT id INTO v_category_id
    FROM public.categories
    WHERE slug = p_category_slug;
    
    IF v_category_id IS NULL THEN
        RAISE EXCEPTION 'Categoria não encontrada: %', p_category_slug;
    END IF;
    
    UPDATE public.user_lists
    SET category_id = v_category_id,
        updated_at = NOW()
    WHERE id = p_list_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================
-- DADOS DE EXEMPLO (opcional - descomente se quiser)
-- ============================================

-- Inserir algumas mídias de exemplo
-- INSERT INTO public.media (mal_id, title, title_english, type, episodes, year, score, source_api) VALUES
--     (21, 'One Punch Man', 'One-Punch Man', 'anime', 12, 2015, 8.50, 'jikan'),
--     (1535, 'Death Note', 'Death Note', 'anime', 37, 2006, 8.63, 'jikan'),
--     (11061, 'Hunter x Hunter (2011)', 'Hunter x Hunter', 'anime', 148, 2011, 9.05, 'jikan')
-- ON CONFLICT DO NOTHING;

-- ============================================
-- TRIGGER PARA CRIAR USER AUTOMATICAMENTE
-- ============================================

-- Função para criar usuário automaticamente no signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.users (id, email)
    VALUES (NEW.id, NEW.email)
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger para executar após signup
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_user();

-- ============================================
-- GRANTS
-- ============================================

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated;

-- ============================================
-- VERIFICAÇÃO
-- ============================================

-- Verificar se tudo foi criado corretamente
SELECT 
    table_name,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_name = t.table_name) as column_count
FROM information_schema.tables t
WHERE table_schema = 'public'
    AND table_type = 'BASE TABLE'
ORDER BY table_name;
