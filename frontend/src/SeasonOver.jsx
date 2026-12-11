import { TEAM_COLORS } from './teams';

function Champion({ title, name, standing, constructorId }) {
  return (
    <div className="champion" style={{ '--team-color': TEAM_COLORS[constructorId] || 'var(--accent)' }}>
      <span className="champion-title">{title}</span>
      <span className="champion-name">{name}</span>
      <span className="champion-pts">{standing.points} pts · {standing.wins}W</span>
    </div>
  );
}

// Takes the place of the countdown once the last race has been run.
function SeasonOver({ season, standingsFinal, driverStandings, constructorStandings }) {
  const driver = driverStandings[0];
  const team = constructorStandings[0];

  return (
    <section className="panel">
      <h1>{season} Season Complete</h1>
      {standingsFinal && driver && team ? (
        <div className="champions">
          <Champion
            title="Drivers' champion"
            name={`${driver.Driver.givenName} ${driver.Driver.familyName}`}
            standing={driver}
            constructorId={driver.Constructors[0]?.constructorId}
          />
          <Champion
            title="Constructors' champion"
            name={team.Constructor.name}
            standing={team}
            constructorId={team.Constructor.constructorId}
          />
        </div>
      ) : (
        <p>The last race has been run. The final standings aren't confirmed yet.</p>
      )}
      <p className="season-over-note">See you in {season + 1}!</p>
    </section>
  );
}

export default SeasonOver;
