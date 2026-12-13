import { useState, useEffect } from 'react';
import './App.css';
import AuthBar from './AuthBar';
import Dashboard from './Dashboard';
import SeasonOver from './SeasonOver';
import { fetchJson, authRequest } from './api';
import { formatLong, formatShort, USER_TIME_ZONE } from './dates';
import { FIRST_CONSTRUCTORS_SEASON, TEAM_COLORS } from './teams';

const SESSION_TYPES = [
  { key: 'FirstPractice', label: 'Free Practice 1', hasResults: false },
  { key: 'SecondPractice', label: 'Free Practice 2', hasResults: false },
  { key: 'ThirdPractice', label: 'Free Practice 3', hasResults: false },
  { key: 'SprintQualifying', label: 'Sprint Qualifying', hasResults: false },
  { key: 'Sprint', label: 'Sprint', hasResults: true, endpoint: 'sprint' },
  { key: 'Qualifying', label: 'Qualifying', hasResults: true, endpoint: 'qualifying' },
];

const COUNTRY_CODES = {
  Australia: 'au', China: 'cn', Japan: 'jp', USA: 'us', Italy: 'it',
  Monaco: 'mc', Spain: 'es', Canada: 'ca', Austria: 'at', UK: 'gb',
  Belgium: 'be', Hungary: 'hu', Netherlands: 'nl', Azerbaijan: 'az',
  Singapore: 'sg', Mexico: 'mx', Brazil: 'br', Qatar: 'qa',
  'UAE': 'ae', Bahrain: 'bh', Malaysia: 'my',
  // Countries that hosted races in earlier seasons.
  Argentina: 'ar', France: 'fr', Germany: 'de', India: 'in', Korea: 'kr',
  Morocco: 'ma', Portugal: 'pt', Russia: 'ru', 'Saudi Arabia': 'sa',
  'South Africa': 'za', Sweden: 'se', Switzerland: 'ch', Turkey: 'tr',
  'United States': 'us',
};

function getWeekendSessions(race) {
  return SESSION_TYPES
    .filter(s => race[s.key])
    .map(s => ({
      label: s.label,
      date: race[s.key].date,
      time: race[s.key].time,
      hasResults: s.hasResults,
      endpoint: s.endpoint,
    }))
    .sort((a, b) => new Date(`${a.date}T${a.time}`) - new Date(`${b.date}T${b.time}`));
}

// Marks rows of the user's favourite team or driver and exposes the team colour to CSS.
function favoriteProps({ constructorId, driverId }, user) {
  const isFavorite = Boolean(user) && (
    (constructorId && constructorId === user.favoriteTeam) || (driverId && driverId === user.favoriteDriver)
  );
  if (!isFavorite) return {};
  return {
    className: 'favorite',
    style: { '--team-color': TEAM_COLORS[constructorId] || 'var(--accent)' },
  };
}

function FavoriteButton({ name, kind, active, onToggle }) {
  return (
    <button
      className={`fav-btn ${active ? 'active' : ''}`}
      aria-pressed={active}
      aria-label={active ? `Remove ${name} as favourite ${kind}` : `Set ${name} as favourite ${kind}`}
      title={active ? `Your favourite ${kind}` : `Set as favourite ${kind}`}
      onClick={onToggle}
    >
      {active ? '★' : '☆'}
    </button>
  );
}

function App() {
  const [user, setUser] = useState(null);
  // The season shown: ?season= from the address, or the current season once the list has loaded.
  const [season, setSeason] = useState(() => new URLSearchParams(window.location.search).get('season'));
  const [seasonList, setSeasonList] = useState({ seasons: [], current: null });
  const [favoriteError, setFavoriteError] = useState('');
  // status: 'loading' | 'ready' (with race) | 'over' (with standingsFinal) | 'error'
  const [nextRaceState, setNextRaceState] = useState({ status: 'loading' });
  const [latestRace, setLatestRace] = useState(null);
  const [schedule, setSchedule] = useState([]);
  const [selectedResults, setSelectedResults] = useState(null);
  const [selectedRace, setSelectedRace] = useState(null);
  const [countdown, setCountdown] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  const [driverStandings, setDriverStandings] = useState([]);
  const [constructorStandings, setConstructorStandings] = useState([]);
  const [standingsView, setStandingsView] = useState('drivers');
  const nextRace = nextRaceState.race ?? null;
  const favoriteTeam = user?.favoriteTeam ?? null;
  const favoriteDriver = user?.favoriteDriver ?? null;
  const currentSeason = seasonList.current;
  const isCurrentSeason = season === currentSeason;

  function changeSeason(nextSeason) {
    setSeason(nextSeason);
    setNextRaceState({ status: 'loading' });
    setLatestRace(null);
    setSchedule([]);
    setDriverStandings([]);
    setConstructorStandings([]);
    setSelectedRace(null);
    setSelectedResults(null);

    // Keep the season in the address so the page can be shared or reloaded.
    const url = new URL(window.location.href);
    if (nextSeason === currentSeason) {
      url.searchParams.delete('season');
    } else {
      url.searchParams.set('season', nextSeason);
    }
    window.history.replaceState(null, '', url);
  }

  async function saveFavorite(kind, body) {
    setFavoriteError('');
    try {
      const data = await authRequest(`/favorite-${kind}`, body);
      setUser(data.user);
    } catch (error) {
      console.error(`Failed to save favourite ${kind}:`, error);
      setFavoriteError(`Could not save your favourite ${kind}. Please try again.`);
    }
  }

  function toggleFavoriteTeam(constructorId) {
    saveFavorite('team', { constructorId: constructorId === favoriteTeam ? null : constructorId });
  }

  function toggleFavoriteDriver(driverId) {
    saveFavorite('driver', { driverId: driverId === favoriteDriver ? null : driverId });
  }

  async function viewResults(round, raceName) {
    try {
      const data = await fetchJson(`/api/results/${round}?season=${season}`);
      setSelectedResults(data);
    } catch (error) {
      console.error('Failed to load race results:', error);
      setSelectedResults({ raceName, Results: [], error: true });
    }
  }

  async function viewSessionResults(round, raceName, sessionLabel, endpoint) {
    if (!endpoint) {
      setSelectedResults({ raceName: sessionLabel, Results: [], notTracked: true });
      return;
    }

    const resultsKey = endpoint === 'qualifying' ? 'QualifyingResults' : 'SprintResults';

    try {
      const data = await fetchJson(`/api/${endpoint}/${round}?season=${season}`);
      setSelectedResults({ raceName: sessionLabel, Results: data[resultsKey] });
    } catch (error) {
      console.error('Failed to load session results:', error);
      setSelectedResults({ raceName: sessionLabel, Results: [], error: true });
    }
  }

  function handleRaceClick(race) {
    setSelectedRace(race);
    setSelectedResults(null);
  }

  useEffect(() => {
    authRequest('/me')
      .then(data => setUser(data.user))
      .catch(error => console.error('Failed to check login status:', error));

    fetchJson('/api/seasons')
      .then(data => {
        setSeasonList(data);
        setSeason(requested => (data.seasons.includes(requested) ? requested : data.current));
      })
      .catch(error => {
        console.error('Failed to load the list of seasons:', error);
        const thisYear = String(new Date().getFullYear());
        setSeasonList({ seasons: [], current: thisYear });
        setSeason(requested => (/^\d{4}$/.test(requested ?? '') ? requested : thisYear));
      });
  }, []);

  useEffect(() => {
    if (!season || !currentSeason) return;

    // Responses that arrive after the season has changed again are dropped.
    let cancelled = false;
    const query = `?season=${season}`;

    function load(path, onData) {
      fetchJson(path + query)
        .then(data => { if (!cancelled) onData(data); })
        .catch(error => console.error(`Failed to load ${path}:`, error));
    }

    fetchJson('/api/next-race' + query)
      .then(race => { if (!cancelled) setNextRaceState({ status: 'ready', race }); })
      .catch(error => {
        if (cancelled) return;
        if (error.data?.seasonOver) {
          setNextRaceState({ status: 'over', standingsFinal: error.data.standingsFinal });
        } else {
          console.error('Failed to load the next race:', error);
          setNextRaceState({ status: 'error' });
        }
      });

    load('/api/schedule', setSchedule);
    load('/api/driver-standings', setDriverStandings);
    if (Number(season) >= FIRST_CONSTRUCTORS_SEASON) {
      load('/api/constructor-standings', setConstructorStandings);
    }
    load('/api/latest-results', setLatestRace);

    return () => { cancelled = true; };
  }, [season, currentSeason]);

  useEffect(() => {
    if (!nextRace?.time) return;

    const raceTime = new Date(`${nextRace.date}T${nextRace.time}`);

    function updateCountdown() {
      const now = new Date();
      const diff = raceTime - now;

      if (diff <= 0) {
        setCountdown({ days: 0, hours: 0, minutes: 0, seconds: 0, live: true });
        return;
      }

      setCountdown({
        days: Math.floor(diff / (1000 * 60 * 60 * 24)),
        hours: Math.floor((diff / (1000 * 60 * 60)) % 24),
        minutes: Math.floor((diff / (1000 * 60)) % 60),
        seconds: Math.floor((diff / 1000) % 60),
      });
    }

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);

    return () => clearInterval(interval);
  }, [nextRace]);

  return (
    <div>
      <AuthBar user={user} onUserChange={setUser}>
        {seasonList.seasons.length > 0 && (
          <label className="season-picker">
            <span>Season</span>
            <select value={season ?? ''} onChange={event => changeSeason(event.target.value)}>
              {seasonList.seasons.map(year => <option key={year} value={year}>{year}</option>)}
            </select>
          </label>
        )}
      </AuthBar>

      {user && (
        <>
          <Dashboard
            season={season}
            user={user}
            driverStandings={driverStandings}
            constructorStandings={constructorStandings}
            latestRace={latestRace}
          />
          <div className="stripe"></div>
        </>
      )}

      {nextRaceState.status === 'over' && (
        <SeasonOver
          season={Number(season)}
          isCurrent={isCurrentSeason}
          standingsFinal={nextRaceState.standingsFinal}
          driverStandings={driverStandings}
          constructorStandings={constructorStandings}
        />
      )}

      {(nextRaceState.status === 'loading' || nextRaceState.status === 'error') && (
        <section className="panel">
          <h1>{isCurrentSeason ? 'Next Race' : `${season} Season`}</h1>
          <p>{nextRaceState.status === 'loading' ? 'Loading...' : 'The next race could not be loaded right now.'}</p>
        </section>
      )}

      {nextRace && (
      <section className="panel">
        <h1>Next Race</h1>
        <div className="race-title-row">
          {COUNTRY_CODES[nextRace.Circuit.Location.country] && (
            <img
              src={`https://flagcdn.com/w80/${COUNTRY_CODES[nextRace.Circuit.Location.country]}.png`}
              alt={nextRace.Circuit.Location.country}
              className="flag"
            />
          )}
          <h2>{nextRace.raceName}</h2>
        </div>
        <p>{nextRace.Circuit.circuitName}, {nextRace.Circuit.Location.locality}, {nextRace.Circuit.Location.country}</p>
        <p>{formatLong(nextRace.date, nextRace.time)}</p>
        {!nextRace.time ? (
          <p>Start time to be confirmed.</p>
        ) : countdown.live ? (
          <p className="countdown-live">Race weekend is live!</p>
        ) : (
          <div className="countdown-clock">
            <div className="countdown-unit">
              <span className="countdown-value">{String(countdown.days).padStart(2, '0')}</span>
              <span className="countdown-label">Days</span>
            </div>
            <div className="countdown-unit">
              <span className="countdown-value">{String(countdown.hours).padStart(2, '0')}</span>
              <span className="countdown-label">Hrs</span>
            </div>
            <div className="countdown-unit">
              <span className="countdown-value">{String(countdown.minutes).padStart(2, '0')}</span>
              <span className="countdown-label">Min</span>
            </div>
            <div className="countdown-unit">
              <span className="countdown-value">{String(countdown.seconds).padStart(2, '0')}</span>
              <span className="countdown-label">Sec</span>
            </div>
          </div>
        )}
      </section>
      )}

      <div className="stripe"></div>

      {driverStandings.length >= 3 && (
        <section className="panel">
          <h1>Podium</h1>
          <div className="podium">
            <div className="podium-block p2">
              <span className="podium-pos">2</span>
              <span className="podium-name">{driverStandings[1].Driver.givenName} {driverStandings[1].Driver.familyName}</span>
              <span className="podium-pts">{driverStandings[1].points} pts</span>
            </div>
            <div className="podium-block p1">
              <span className="podium-pos">1</span>
              <span className="podium-name">{driverStandings[0].Driver.givenName} {driverStandings[0].Driver.familyName}</span>
              <span className="podium-pts">{driverStandings[0].points} pts</span>
            </div>
            <div className="podium-block p3">
              <span className="podium-pos">3</span>
              <span className="podium-name">{driverStandings[2].Driver.givenName} {driverStandings[2].Driver.familyName}</span>
              <span className="podium-pts">{driverStandings[2].points} pts</span>
            </div>
          </div>
        </section>
      )}

      <div className="stripe"></div>

      <section className="panel">
        <h1>{season} Championship Standings</h1>
        <div className="toggle-group">
          <button
            className={`toggle-btn ${standingsView === 'drivers' ? 'active' : ''}`}
            onClick={() => setStandingsView('drivers')}
          >
            Drivers
          </button>
          <button
            className={`toggle-btn ${standingsView === 'constructors' ? 'active' : ''}`}
            onClick={() => setStandingsView('constructors')}
          >
            Constructors
          </button>
        </div>

        <div className="standings-list">
          {standingsView === 'drivers'
            ? driverStandings.map(d => {
              const constructorId = d.Constructors[0]?.constructorId;
              const { driverId, givenName, familyName } = d.Driver;
              const fav = favoriteProps({ constructorId, driverId }, user);
              return (
              <div
                key={driverId}
                className={`standings-row ${user ? 'with-fav' : ''} ${fav.className || ''}`}
                style={{ borderLeftColor: TEAM_COLORS[constructorId] || 'var(--border)', ...fav.style }}
              >
                <span className="standings-pos">{d.position ?? d.positionText}</span>
                <span className="standings-name">{givenName} {familyName}</span>
                <span className="standings-pts">{d.points} pts</span>
                <span className="standings-wins">{d.wins}W</span>
                {user && (
                  <FavoriteButton
                    name={`${givenName} ${familyName}`}
                    kind="driver"
                    active={driverId === favoriteDriver}
                    onToggle={() => toggleFavoriteDriver(driverId)}
                  />
                )}
              </div>
              );
            })
            : constructorStandings.map(c => {
              const { constructorId, name } = c.Constructor;
              const fav = favoriteProps({ constructorId }, user);
              return (
              <div
                key={constructorId}
                className={`standings-row ${user ? 'with-fav' : ''} ${fav.className || ''}`}
                style={{ borderLeftColor: TEAM_COLORS[constructorId] || 'var(--border)', ...fav.style }}
              >
                <span className="standings-pos">{c.position ?? c.positionText}</span>
                <span className="standings-name">{name}</span>
                <span className="standings-pts">{c.points} pts</span>
                <span className="standings-wins">{c.wins}W</span>
                {user && (
                  <FavoriteButton
                    name={name}
                    kind="team"
                    active={constructorId === favoriteTeam}
                    onToggle={() => toggleFavoriteTeam(constructorId)}
                  />
                )}
              </div>
              );
            })}
        </div>
        <p className="fav-hint">
          {!user
            ? 'Log in to pick a favourite driver and team.'
            : favoriteTeam || favoriteDriver
              ? 'Your favourites are highlighted across standings and results.'
              : 'Tap ☆ to pick a favourite driver and team.'}
        </p>
        {standingsView === 'constructors' && Number(season) < FIRST_CONSTRUCTORS_SEASON && (
          <p className="results-empty">There was no constructors' championship before {FIRST_CONSTRUCTORS_SEASON}.</p>
        )}
        {favoriteError && <p className="auth-error" role="alert">{favoriteError}</p>}
      </section>

      <div className="stripe"></div>

      <section className="panel">
        <h1>{season} Schedule</h1>
        <p>Times are shown in your timezone ({USER_TIME_ZONE}).</p>
        <div className="schedule-list">
          {schedule.map(race => (
            <div
              key={race.round}
              className={`schedule-row ${race.round === nextRace?.round ? 'next' : ''} ${selectedRace?.round === race.round ? 'selected' : ''}`}
              onClick={() => handleRaceClick(race)}
            >
              <span className="schedule-round">{race.round}</span>
              {COUNTRY_CODES[race.Circuit.Location.country] ? (
                <img
                  src={`https://flagcdn.com/w40/${COUNTRY_CODES[race.Circuit.Location.country]}.png`}
                  alt={race.Circuit.Location.country}
                  className="schedule-flag"
                />
              ) : (
                <span className="schedule-flag"></span>
              )}
              <span className="schedule-name">{race.raceName}</span>
              <span className="schedule-date">{formatShort(race.date, race.time)}</span>
            </div>
          ))}
        </div>
      </section>

      {selectedRace && (
        <>
          <div className="stripe"></div>
          <section className="panel">
            <h1>{selectedRace.raceName} Weekend</h1>
            <div className="session-tabs">
              {getWeekendSessions(selectedRace).map(session => (
                <button
                  key={session.label}
                  className="session-tab"
                  onClick={() => viewSessionResults(selectedRace.round, selectedRace.raceName, session.label, session.endpoint)}
                >
                  {session.label}
                  <span className="session-time">{formatShort(session.date, session.time)}</span>
                </button>
              ))}
              <button
                className="session-tab race"
                onClick={() => viewResults(selectedRace.round, selectedRace.raceName)}
              >
                Race
                <span className="session-time">{formatShort(selectedRace.date, selectedRace.time)}</span>
              </button>
            </div>
          </section>
        </>
      )}

      {selectedResults && (
        <>
          <div className="stripe"></div>
          <section className="panel">
            <h1>{selectedResults.raceName} Results</h1>
            {selectedResults.error ? (
              <p className="results-empty">Results could not be loaded right now.</p>
            ) : selectedResults.notTracked ? (
              <p className="results-empty">Results aren't tracked for this session.</p>
            ) : selectedResults.Results.length === 0 ? (
              <p className="results-empty">Results not available yet — check back after the session.</p>
            ) : (
              <div className="results-table">
                {selectedResults.Results.map((result, i) => {
                  const fav = favoriteProps(
                    { constructorId: result.Constructor.constructorId, driverId: result.Driver.driverId },
                    user,
                  );
                  return (
                  <div
                    key={`${result.position}-${result.Driver.driverId}`}
                    className={`results-row pos-${i < 3 ? i + 1 : 'other'} ${fav.className || ''}`}
                    style={fav.style}
                  >
                    <span className="results-pos">{result.position}</span>
                    <span className="results-name">
                      {result.Driver.givenName} {result.Driver.familyName}
                      {favoriteDriver === result.Driver.driverId && <span className="fav-mark" title="Your favourite driver"> ★</span>}
                    </span>
                    <span className="results-team">{result.Constructor.name}</span>
                    <span className="results-time">
                      {result.Q1 !== undefined
                        ? `Q1 ${result.Q1 || '—'}  Q2 ${result.Q2 || '—'}  Q3 ${result.Q3 || '—'}`
                        : (result.Time?.time ?? result.status)}
                    </span>
                  </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export default App;