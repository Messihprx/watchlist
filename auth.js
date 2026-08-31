const SUPABASE_URL = 'https://gcrxvyaklzlmcjwfnhhw.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_4AC3qgQIFyx5C3aBmHYNwA_2kym92ZW';

let supabase = null;

async function initSupabase() {
    if (supabase) return supabase;
    
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    return supabase;
}

export async function getSupabase() {
    if (!supabase) {
        await initSupabase();
    }
    return supabase;
}

export async function signUp(email, password) {
    const client = await getSupabase();
    const { data, error } = await client.auth.signUp({
        email,
        password
    });
    if (error) throw error;
    if (data?.user) {
        saveUser(data.user);
    }
    return data;
}

export async function signIn(email, password) {
    const client = await getSupabase();
    const { data, error } = await client.auth.signInWithPassword({
        email,
        password
    });
    if (error) throw error;
    if (data?.user) {
        saveUser(data.user);
    }
    return data;
}

export async function signOut() {
    const client = await getSupabase();
    const { error } = await client.auth.signOut();
    if (error) throw error;
    clearUser();
}

export async function getCurrentUser() {
    const client = await getSupabase();
    const { data: { user } } = await client.auth.getUser();
    return user;
}

export async function onAuthStateChange(callback) {
    const client = await getSupabase();
    return client.auth.onAuthStateChange(callback);
}

export function isAuthenticated() {
    return !!localStorage.getItem('watchlist_user');
}

export function saveUser(user) {
    if (user) {
        localStorage.setItem('watchlist_user', JSON.stringify(user));
    }
}

export function getUser() {
    const userStr = localStorage.getItem('watchlist_user');
    return userStr ? JSON.parse(userStr) : null;
}

export function clearUser() {
    localStorage.removeItem('watchlist_user');
}

export async function requireAuth() {
    if (!isAuthenticated()) {
        window.location.href = 'login.html';
        return false;
    }
    return true;
}
