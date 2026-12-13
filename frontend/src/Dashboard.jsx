import { FIRST_CONSTRUCTORS_SEASON, TEAM_COLORS } from './teams';

function formatPoints(points) {
  return `${points} pt${points === 1 ? '' : 's'}`;
}

// The gap to the rival directly ahead or, for the leader, to the one directly behind.
function describeGap(standings, index, getName) {
  const rival = standings[index === 0 ? 1 : index - 1];
  if (!rival) return null;

  const gap = Math.abs(Number(standings[index].points) - Number(rival.points));
  if (gap === 0) return `Level on points with ${getName(rival)}`;
  return `${formatPoints(gap)} ${index === 0 ? 'ahead of' : 'behind'} ${getName(rival)}`;
}

// "P4", or the reason there's no finishing position ("Retired").
function describeFinish(result) {
  return /^\d+$/.test(result.positionText) ? `P${result.positionText}` : result.status;
}

function FavoriteCard({ title, standings, index, getName, constructorId, raceName, raceLines, noStandingsText }) {
  const standing = standings[index];

  return (
    <div className="dash-card" style={{ '--team-color': TEAM_COLORS[constructorId] || 'var(--accent)' }}>
      <span className="dash-title">{title}</span>
      {standing ? (
        <>
          <div className="dash-headline">
            <span className="dash-pos">P{standing.position ?? '–'}</span>
            <div>
              <span className="dash-name">{getName(standing)}</span>
              <span className="dash-pts">{formatPoints(Number(standing.points))} · {standing.wins}W</span>
            </div>
          </div>
          <p>{describeGap(standings, index, getName)}</p>
        </>
      ) : (
        <p>{standings.length === 0 ? noStandingsText : 'Not in this season\'s standings.'}</p>
      )}
      {raceName && (
        <div className="dash-race">
          <span className="dash-race-name">Last race: {raceName}</span>
          {raceLines.length > 0
            ? raceLines.map((line, i) => <span key={i} className="dash-race-line">{line}</span>)
            : <span className="dash-race-line">Did not take part</span>}
        </div>
      )}
    </div>
  );
}

// Follows the logged-in user's favourite driver and team.
function Dashboard({ season, user, driverStandings, constructorStandings, latestRace }) {
  const { favoriteDriver, favoriteTeam } = user;
  const results = latestRace?.Results ?? [];

  const driverIndex = driverStandings.findIndex(d => d.Driver.driverId === favoriteDriver);
  const teamIndex = constructorStandings.findIndex(c => c.Constructor.constructorId === favoriteTeam);

  const driverLines = results
    .filter(result => result.Driver.driverId === favoriteDriver)
    .map(result => `${describeFinish(result)} · ${formatPoints(Number(result.points))}`);
  const teamLines = results
    .filter(result => result.Constructor.constructorId === favoriteTeam)
    .map(result => `${result.Driver.familyName}: ${describeFinish(result)} · ${formatPoints(Number(result.points))}`);

  return (
    <section className="panel">
      <h1>Your Dashboard</h1>
      <div className="dash-cards">
        {favoriteDriver && (
          <FavoriteCard
            title="Favourite driver"
            standings={driverStandings}
            index={driverIndex}
            getName={d => `${d.Driver.givenName} ${d.Driver.familyName}`}
            constructorId={driverStandings[driverIndex]?.Constructors[0]?.constructorId}
            raceName={latestRace?.raceName}
            raceLines={driverLines}
            noStandingsText="Standings aren't available yet."
          />
        )}
        {favoriteTeam && (
          <FavoriteCard
            title="Favourite team"
            standings={constructorStandings}
            index={teamIndex}
            getName={c => c.Constructor.name}
            constructorId={favoriteTeam}
            raceName={latestRace?.raceName}
            raceLines={teamLines}
            noStandingsText={Number(season) < FIRST_CONSTRUCTORS_SEASON
              ? `There was no constructors' championship before ${FIRST_CONSTRUCTORS_SEASON}.`
              : 'Standings aren\'t available yet.'}
          />
        )}
      </div>
      {(!favoriteDriver || !favoriteTeam) && (
        <p className="fav-hint">
          Tap ☆ in the championship standings to follow a favourite{' '}
          {favoriteDriver ? 'team' : favoriteTeam ? 'driver' : 'driver and team'} here.
        </p>
      )}
    </section>
  );
}

export default Dashboard;
