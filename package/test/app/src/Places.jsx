import { useState } from 'react';

// Ten things to click, of the kinds that real projects have. Everything else that can be clicked here is next to one of them.
export function Places() {
  const [hits] = useState(() => (window.__hits ??= []));
  const hit = name => e => { e.preventDefault(); hits.push(name); };
  return (
    <div className="places">
      <aside>
        <nav>
          <a href="#home" onClick={hit('near')}>Home</a>
          <a href="#products" className="p1" onClick={hit('p1')}><svg viewBox="0 0 9 9"><path d="M0 0h9v9z" /></svg><span>Products</span></a>
          <a href="#orders" onClick={hit('near')}>Orders</a>
        </nav>
      </aside>
      <main>
        <div className="bar">
          <button className="plain" onClick={hit('near')}>Cancel</button>
          <button className="p2 plain" onClick={hit('p2')}>Create role</button>
          <button className="plain" onClick={hit('near')}>Import</button>
        </div>
        <div className="bar">
          <button className="p3 icon" aria-label="Edit" onClick={hit('p3')}><svg viewBox="0 0 9 9"><path d="M0 0h9v9z" /></svg></button>
          <button className="icon" aria-label="Delete" onClick={hit('near')}>×</button>
          <a className="p4 round" href="#more" onClick={hit('p4')}>Read more</a>
        </div>
        <div role="tablist">
          <button role="tab" onClick={hit('near')}>Week</button>
          <button role="tab" className="p7" onClick={hit('p7')}>Month</button>
          <button role="tab" onClick={hit('near')}>Year</button>
        </div>
        <div className="grid">
          <a className="p5 tile" href="#item" onClick={hit('p5')}><b>A thing to buy</b><p>It is described in a few words, on more than one line.</p></a>
          <a className="tile" href="#item2" onClick={hit('near')}><b>Another</b></a>
        </div>
        <ul>
          <li onClick={hit('near')} tabIndex={0}>First row</li>
          <li className="p6" onClick={hit('p6')} tabIndex={0}>Second row</li>
          <li onClick={hit('near')} tabIndex={0}>Third row</li>
        </ul>
        <label className="p8" onClick={hit('p8')}>Remember me, on this computer</label>
        <div className="p9 tile wide9" onClick={hit('p9')}><b>A card that opens</b><p>With a button of its own.</p><button className="own9 plain" onClick={e => { e.stopPropagation(); hits.push('own9'); }}>Save</button></div>
        <button className="p10" onClick={hit('p10')}>Cuts off what sticks out</button>
      </main>
    </div>
  );
}
