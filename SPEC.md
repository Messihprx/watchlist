# WatchList - Anime & Series Tracker

## Concept & Vision

An elegant, minimalist tracker for anime and series. The experience should feel premium and sophisticated — like a high-end streaming service interface. Dark purple tones create a cozy, immersive atmosphere for browsing and organizing your watchlist.

## Design Language

### Aesthetic Direction
Luxurious dark theme with purple gradients. Inspired by premium streaming platforms like Crunchyroll meets Spotify's elegance.

### Color Palette
- **Primary Dark**: `#1a1a2e` (deep purple-black)
- **Primary Light**: `#6c5ce7` (vibrant purple)
- **Accent**: `#a29bfe` (soft lavender)
- **Background Gradient**: `#1a1a2e` → `#16213e`
- **Card Background**: `rgba(255, 255, 255, 0.05)`
- **Text Primary**: `#ffffff`
- **Text Secondary**: `#a0a0b0`
- **Success**: `#00d9a5` (visto)
- **Warning**: `#fdcb6e` (planos)
- **Info**: `#74b9ff` (assistido)

### Typography
- **Headings**: 'Poppins', sans-serif (600-700 weight)
- **Body**: 'Inter', sans-serif (400-500 weight)

### Motion Philosophy
- Subtle hover lifts on cards (transform: translateY(-4px))
- Smooth opacity transitions (300ms ease)
- Gradient shimmer on hero section
- Card reveal animations on scroll

## Layout & Structure

### Hero Section
- Full viewport height with gradient background
- Centered logo/title with animated gradient text
- Search bar prominently displayed
- Tagline below title

### Navigation Tabs
- Three tabs: "Vistos", "Planos pra Ver", "Assistido"
- Pill-style active indicators
- Sticky positioning below hero on scroll

### Results Grid
- Responsive card grid (auto-fill, min 280px)
- Cards show poster, title, year, and status badge
- Hover reveals quick-action buttons

### Responsive Strategy
- Mobile: single column, full-width cards
- Tablet: 2-column grid
- Desktop: 3-4 column grid

## Features & Interactions

### Search
- Real-time search with debounce (300ms)
- Search by anime/series name via Jikan API
- Loading skeleton during fetch
- Empty state with helpful message

### Lists Management
- **Vistos**: Green badge, checkmark icon
- **Planos pra Ver**: Yellow badge, bookmark icon
- **Assistido**: Blue badge, play icon
- Click card to cycle through statuses
- Status persisted to localStorage

### Card Interactions
- Hover: lift effect + shadow increase
- Click: opens status modal or cycles status
- Long description truncated with "..."

## Component Inventory

### SearchBar
- Large input with search icon
- Focus state: purple glow border
- Placeholder: "Buscar anime ou série..."

### MediaCard
- Poster image (or gradient placeholder)
- Title (truncated to 2 lines)
- Year and type badge
- Status indicator dot
- Hover: scale(1.02) + shadow

### StatusTabs
- Three horizontal pills
- Active: filled purple background
- Inactive: transparent with border
- Count badge on each tab

### EmptyState
- Centered illustration/icon
- Friendly message
- Suggestion text

## Technical Approach

- **Stack**: Vanilla HTML, CSS, JavaScript
- **API**: Jikan API v4 (free anime database)
- **Storage**: localStorage for user lists
- **No build step**: Single HTML file with embedded styles and script
