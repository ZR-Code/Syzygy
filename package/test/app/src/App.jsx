import { useEffect, useRef, useState } from 'react';
import { Card } from './Card.jsx';
import { Box } from './Box.jsx';

const ROWS = ['One', 'Two', 'Three'];

export function App() {
  const [sheet, setSheet] = useState('');
  const [n, count] = useState(0), [menu, open] = useState(false), [there, show] = useState(true), dialog = useRef(null), fades = useRef(null), [slid, slide] = useState(false), [told, tell] = useState(false), box = useRef(null);
  useEffect(() => {
    const away = e => { if (!box.current?.contains(e.target)) open(false); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, []);
  useEffect(() => { const key = e => { if (e.key === 'n') count(q => q + 1); }; document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key); }, []);
  const late = useRef(null); useEffect(() => { const e = late.current; e.classList.add('late'); const a = setTimeout(() => e.classList.add('in'), 50), b = setTimeout(() => e.classList.add('done'), 700); return () => { clearTimeout(a); clearTimeout(b); }; }, []);
  return (
    <>
      <header className="top"><strong>Trial</strong><a className="pill" href="#away">Go away</a></header>
      <main className="wide">
        <button className="count" onClick={() => count(n + 1)}>Counted {n}</button>
        <input aria-label="Name" />
        <button className="remove" onClick={() => setTimeout(() => show(q => !q), 3000)}>Remove later</button>
        {there && <section className="fleeting">Here for a while</section>}
        <Card title="First" id="first" />
        <Card title="Second" />
        <ul className="rows">{ROWS.map(r => <li key={r} className="row">{r}</li>)}</ul>
        <div className="center">In the middle</div>
        <p ref={late}>It comes in by itself</p>
        <div className="spin">Busy</div>
        <div className="scroller"><div className="tall"><p className="deep">Deep inside</p></div></div>
        <div ref={box}><button className="opens" onClick={() => open(true)}>Menu</button>{menu && <div className="menu" role="menu"><button role="menuitem">Cut</button></div>}</div>
        <button className="tips" ref={e => e?.setAttribute("popovertarget", "tip")}>Tips</button><div popover="auto" id="tip" className="tip">Closes by itself</div>
        <Box as="section" className="either">Either</Box>
        <button className="slides" onClick={() => slide(!slid)}>Drawer</button><div className="drawer" data-open={slid}>It slides</div>
        <button className="fades" onClick={() => fades.current.showModal()}>Soft dialog</button><dialog ref={fades} className="gentle"><p>Softly</p></dialog>
        <button className="sheets" onClick={() => setSheet('open')}>Sheet</button>{sheet && <div className="sheet" data-state={sheet} onAnimationEnd={() => sheet === 'closed' && setSheet('')}>From below <button className="shuts" onClick={() => setSheet('closed')}>Shut</button></div>}
        <button className="tells" onClick={() => tell(q => !q)}>Tell</button>{told && <div className="toast"><button onClick={() => count(q => q + 10)}>Ten</button></div>}
        <button className="modal" onClick={() => dialog.current.showModal()}>Dialog</button>
        <dialog ref={dialog} className="strict" onPointerDown={e => { if (e.target === e.currentTarget && !document.querySelector(':popover-open')) e.currentTarget.close(); }}><p className="asks">Sure?</p></dialog>
        <div className="far">Far down</div>
      </main>
    </>
  );
}
