// The front door's cast (glow-up G3, #7555): the six robots and a few of the
// Hedgerow Hustle animals, from the portraits the Blender pipeline already
// renders (public/robots, public/racers). Decoration only: aria-hidden.
const ROBOTS = [0, 1, 2, 3, 4, 5];
const CRITTERS = ['hare', 'badger', 'otter', 'fox', 'hedgehog', 'mouse'];

export function HeroLineup() {
  return (
    <div className="hero-lineup" aria-hidden="true">
      <div className="hero-row hero-robots">
        {ROBOTS.map((seat, i) => (
          <img key={seat} src={`/robots/portrait-${seat}.webp`} alt="" style={{ animationDelay: `${i * 0.18}s` }} />
        ))}
      </div>
      <div className="hero-row hero-critters">
        {CRITTERS.map((id, i) => (
          <img key={id} src={`/racers/${id}.png`} alt="" style={{ animationDelay: `${0.09 + i * 0.18}s` }} />
        ))}
      </div>
      <p className="hero-caption">
        <span className="hero-tag hero-tag-factory">Drone Derby</span> robots in a factory ·{' '}
        <span className="hero-tag hero-tag-meadow">Hedgerow Hustle</span> animals in a meadow
      </p>
    </div>
  );
}
