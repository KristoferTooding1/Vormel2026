const express = require('express');
const cors = require('cors');
const path = require('path');
const { createAuth } = require('./auth');

require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const PORT = Number(process.env.PORT || 3001);
const JOLPICA_BASE = process.env.JOLPICA_BASE || 'https://api.jolpi.ca/ergast/f1';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'vormel.db');
const CORS_ORIGINS = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:8080')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);
const COOKIE_SECURE = process.env.COOKIE_SECURE === 'true';
const CACHE_TTL_MS = Number(process.env.CACHE_TTL_SECONDS || 300) * 1000;
const CACHE_MAX_ENTRIES = 200;
const RACE_DURATION_MS = 3 * 60 * 60 * 1000;
// Formula 1 started in 1950; the constructors' championship in 1958.
const SEASON_PATTERN = /^(19[5-9]\d|20\d\d)$/;
const FIRST_CONSTRUCTORS_SEASON = 1958;
// Jolpica returns 30 rows by default; early seasons have more drivers than that.
const ALL_ROWS = '?limit=100';
const USER_AGENT = 'Vormel2026 (+https://github.com/KristoferTooding1/Vormel2026)';

async function fetchJolpica(endpoint, { baseUrl = JOLPICA_BASE, fetchImpl = fetch } = {}) {
    // Jolpica rejects Node's default user agent; identify the app as their API policy asks.
    const response = await fetchImpl(`${baseUrl}${endpoint}`, {
        headers: { 'User-Agent': USER_AGENT },
    });

    if (!response.ok) {
        const text = await response.text();
        throw new Error(`Jolpica request failed (${response.status}): ${text.slice(0, 200)}`);
    }

    return response.json();
}

// Wraps fetchJolpica with an in-memory TTL cache. Concurrent requests for the same
// endpoint share one upstream call, and if Jolpica fails after an entry has expired
// the stale copy is served rather than an error.
function createJolpicaClient({
    baseUrl = JOLPICA_BASE,
    fetchImpl = fetch,
    ttlMs = CACHE_TTL_MS,
    maxEntries = CACHE_MAX_ENTRIES,
    now = Date.now,
} = {}) {
    const cache = new Map();
    const inFlight = new Map();

    function store(endpoint, data) {
        cache.delete(endpoint);
        cache.set(endpoint, { data, expiresAt: now() + ttlMs });

        // Map keeps insertion order, so the first key is the least recently stored.
        if (cache.size > maxEntries) {
            cache.delete(cache.keys().next().value);
        }
    }

    return function fetchCached(endpoint) {
        const entry = cache.get(endpoint);

        if (entry && entry.expiresAt > now()) {
            return Promise.resolve(entry.data);
        }

        if (inFlight.has(endpoint)) {
            return inFlight.get(endpoint);
        }

        const request = fetchJolpica(endpoint, { baseUrl, fetchImpl })
            .then(data => {
                store(endpoint, data);
                return data;
            })
            .catch(error => {
                if (entry) {
                    console.warn(`Serving stale cache for ${endpoint}:`, error.message);
                    return entry.data;
                }
                throw error;
            })
            .finally(() => inFlight.delete(endpoint));

        inFlight.set(endpoint, request);
        return request;
    };
}

function raceStart(race) {
    return Date.parse(`${race.date}T${race.time || '00:00:00Z'}`);
}

// A race still counts as the next one while it is being run. Without a start time, that's the whole day.
function raceEnd(race) {
    return race.time ? raceStart(race) + RACE_DURATION_MS : Date.parse(`${race.date}T23:59:59Z`);
}

function createApp({ dbPath = DB_PATH, jolpica = createJolpicaClient() } = {}) {
    const app = express();
    const auth = createAuth({ dbPath, secureCookies: COOKIE_SECURE });

    // Jolpica publishes the last race some time after it ends, so the championship leaders
    // are only confirmed champions once the standings include that round.
    async function standingsIncludeRound(season, round) {
        try {
            const [drivers, constructors] = await Promise.all([
                jolpica(`/${season}/driverStandings.json${ALL_ROWS}`),
                jolpica(`/${season}/constructorStandings.json${ALL_ROWS}`),
            ]);
            const includesRound = data => data.MRData.StandingsTable.StandingsLists[0]?.round === round;
            return includesRound(drivers)
                && (includesRound(constructors) || Number(season) < FIRST_CONSTRUCTORS_SEASON);
        } catch (error) {
            console.error('Final standings check failed:', error);
            return false;
        }
    }

    // All seasons Jolpica has, oldest first. Jolpica adds a season once its calendar is published.
    async function listSeasons() {
        const data = await jolpica('/seasons.json?limit=100');
        return data.MRData.SeasonTable.Seasons.map(season => season.season);
    }

    // The newest season that has started, so a season stays the default until the next one
    // begins, even after the next calendar is published.
    async function defaultSeason() {
        const thisYear = String(new Date().getUTCFullYear());
        try {
            const seasons = await listSeasons();
            return seasons.filter(season => season <= thisYear).at(-1) ?? seasons.at(-1) ?? thisYear;
        } catch (error) {
            console.error('Season list fetch failed:', error);
            return thisYear;
        }
    }

    // Round numbers go straight into the upstream URL (and the cache key), so only accept 1-99.
    app.param('round', (req, res, next, round) => {
        if (!/^[1-9]\d?$/.test(round)) {
            return res.status(400).json({ error: 'Round must be a number between 1 and 99.' });
        }
        next();
    });

    // Credentialed requests (the session cookie) require explicit origins, not "*".
    app.use(cors({ origin: CORS_ORIGINS, credentials: true }));

    app.use('/api/auth', auth.router);

    app.get('/health', (req, res) => {
        res.json({ status: 'ok', uptime: process.uptime() });
    });

    // Every data endpoint below takes an optional ?season=YYYY and defaults to the current season.
    // The season goes into the upstream URL (and the cache key), so it is validated first.
    app.use('/api', async (req, res, next) => {
        const { season } = req.query;

        if (season === undefined) {
            req.season = await defaultSeason();
        } else if (typeof season === 'string' && SEASON_PATTERN.test(season)) {
            req.season = season;
        } else {
            return res.status(400).json({ error: 'Season must be a year from 1950 onwards.' });
        }

        next();
    });

    app.get('/api/seasons', async (req, res) => {
        try {
            const seasons = await listSeasons();
            res.json({ seasons: seasons.reverse(), current: await defaultSeason() });
        } catch (error) {
            console.error('Seasons fetch failed:', error);
            res.status(502).json({ error: 'Unable to load the list of seasons right now.' });
        }
    });

    app.get('/api/schedule', async (req, res) => {
        try {
            const data = await jolpica(`/${req.season}.json`);
            res.json(data.MRData.RaceTable.Races);
        } catch (error) {
            console.error('Schedule fetch failed:', error);
            res.status(502).json({ error: 'Unable to load the season schedule right now.' });
        }
    });

    app.get('/api/next-race', async (req, res) => {
        try {
            const data = await jolpica(`/${req.season}.json`);
            const races = data.MRData.RaceTable.Races;
            const now = Date.now();
            const nextRace = races.find(race => raceEnd(race) >= now);

            if (!nextRace) {
                const seasonOver = races.length > 0;
                return res.status(404).json({
                    error: seasonOver ? 'The season is over.' : 'No upcoming races found.',
                    seasonOver,
                    standingsFinal: seasonOver && await standingsIncludeRound(req.season, races.at(-1).round),
                });
            }

            res.json(nextRace);
        } catch (error) {
            console.error('Next race fetch failed:', error);
            res.status(502).json({ error: 'Unable to load the upcoming race right now.' });
        }
    });

    // The most recent race with published results.
    app.get('/api/latest-results', async (req, res) => {
        try {
            const data = await jolpica(`/${req.season}.json`);
            const now = Date.now();
            // Results can lag behind the race, so fall back to the rounds before it.
            const started = data.MRData.RaceTable.Races.filter(race => raceStart(race) <= now);

            for (const { round } of started.reverse().slice(0, 3)) {
                const results = await jolpica(`/${req.season}/${round}/results.json${ALL_ROWS}`);
                const race = results.MRData.RaceTable.Races[0];
                if (race) return res.json(race);
            }

            res.status(404).json({ error: 'No race results available yet' });
        } catch (error) {
            console.error('Latest results fetch failed:', error);
            res.status(502).json({ error: 'Unable to load the latest race results right now.' });
        }
    });

    app.get('/api/results/:round', async (req, res) => {
        const { round } = req.params;

        try {
            const data = await jolpica(`/${req.season}/${round}/results.json${ALL_ROWS}`);
            const race = data.MRData.RaceTable.Races[0];

            if (!race) {
                return res.status(404).json({ error: 'No results found for that round yet' });
            }

            res.json(race);
        } catch (error) {
            console.error(`Results fetch failed for round ${round}:`, error);
            res.status(502).json({ error: 'Unable to load race results right now.' });
        }
    });

    app.get('/api/qualifying/:round', async (req, res) => {
        const { round } = req.params;

        try {
            const data = await jolpica(`/${req.season}/${round}/qualifying.json${ALL_ROWS}`);
            const race = data.MRData.RaceTable.Races[0];

            if (!race) {
                return res.status(404).json({ error: 'No qualifying results found yet' });
            }

            res.json(race);
        } catch (error) {
            console.error(`Qualifying fetch failed for round ${round}:`, error);
            res.status(502).json({ error: 'Unable to load qualifying results right now.' });
        }
    });

    app.get('/api/sprint/:round', async (req, res) => {
        const { round } = req.params;

        try {
            const data = await jolpica(`/${req.season}/${round}/sprint.json${ALL_ROWS}`);
            const race = data.MRData.RaceTable.Races[0];

            if (!race) {
                return res.status(404).json({ error: 'No sprint results found — this weekend may not have a sprint' });
            }

            res.json(race);
        } catch (error) {
            console.error(`Sprint fetch failed for round ${round}:`, error);
            res.status(502).json({ error: 'Unable to load sprint results right now.' });
        }
    });

    app.get('/api/driver-standings', async (req, res) => {
        try {
            const data = await jolpica(`/${req.season}/driverStandings.json${ALL_ROWS}`);
            const standings = data.MRData.StandingsTable.StandingsLists[0];

            if (!standings) {
                return res.status(404).json({ error: 'No standings available yet' });
            }

            res.json(standings.DriverStandings);
        } catch (error) {
            console.error('Driver standings fetch failed:', error);
            res.status(502).json({ error: 'Unable to load driver standings right now.' });
        }
    });

    app.get('/api/constructor-standings', async (req, res) => {
        try {
            const data = await jolpica(`/${req.season}/constructorStandings.json${ALL_ROWS}`);
            const standings = data.MRData.StandingsTable.StandingsLists[0];

            if (!standings) {
                return res.status(404).json({ error: 'No standings available yet' });
            }

            res.json(standings.ConstructorStandings);
        } catch (error) {
            console.error('Constructor standings fetch failed:', error);
            res.status(502).json({ error: 'Unable to load constructor standings right now.' });
        }
    });

    app.use((err, req, res, next) => {
        // Malformed or oversized request bodies are the client's fault, not a server error.
        if (err.status >= 400 && err.status < 500) {
            return res.status(err.status).json({ error: 'Invalid request.' });
        }

        console.error('Unhandled server error:', err);
        res.status(500).json({ error: 'Internal server error' });
    });

    return app;
}

if (require.main === module) {
    const app = createApp();
    app.listen(PORT, () => {
        console.log(`API running on http://localhost:${PORT}`);
    });
}

module.exports = { createApp, createJolpicaClient, fetchJolpica };