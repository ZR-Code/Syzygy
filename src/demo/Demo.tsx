// A late-night radio site. Every part marked data-piece can be picked up.
import { useState } from 'react';
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const MENU: [string, string][] = [['Add to queue', 'M3 5h10M3 10h10M3 15h6M15 12v6M12 15h6'], ['Send to a friend', 'M17 3 9 11M17 3l-5 14-3-6-6-3 14-5Z'], ['Download for later', 'M10 3v10M6 9.5l4 4 4-4M4 17h12'], ['Hide this show', 'M3 3l14 14M8.5 5.2A7.6 7.6 0 0 1 18 10a9 9 0 0 1-2.2 2.9M5 6.6A9.500 9.500 0 0 0 2 10a8.300 8.300 0 0 0 10.500 4.500']];

export function Demo() {
  const [live, setLive] = useState(false), [kept, keep] = useState(false);
  return <main className="page">
    <header className="top"><strong className="mark" data-piece="Logo">Nightjar</strong><nav><a href="#tonight">Tonight</a><a href="#archive">Archive</a><a href="#hosts">Hosts</a></nav></header>
    <div className="tonight">
      <h1 data-piece="Headline">Radio for people who should be asleep</h1>
      <button className="listen" data-piece="Button" aria-pressed={live} onClick={() => setLive(!live)}><Icon d={live ? 'M7 4v12M13 4v12' : 'M6 3.500 16 10 6 16.500Z'} />{live ? 'Pause' : 'Listen live'}</button>
    </div>
    <article className="card" data-piece="Card">
      <div className="cover" data-piece="Cover"><span>Low Tide</span></div>
      <h2>Low Tide with Ines Varga</h2><p>Slow records, harbour recordings and one long story, from midnight until the first ferry.</p>
      <footer><span>00:00 to 04:30</span><span>Episode 212</span></footer>
    </article>
    <section className="dialog" data-piece="Dialog" aria-label="Reminder">
      <h2>Wake you when it starts?</h2><p>We’ll play thirty seconds of rain, then turn the show up slowly.</p>
      <div><button onClick={() => keep(false)}>Let me sleep</button><button className="yes" aria-pressed={kept} onClick={() => keep(true)}>{kept ? 'Set for midnight' : 'Wake me'}</button></div>
    </section>
    <aside className="notice" data-piece="Notification"><i /><div><strong>Ines is on air in 5 minutes</strong><p>Tonight’s story: the lighthouse that moved.</p></div></aside>
    <ul className="menu" data-piece="Menu">{MENU.map(([t, d]) => <li key={t}><button data-piece="Menu item"><Icon d={d} />{t}</button></li>)}</ul>
  </main>;
}
