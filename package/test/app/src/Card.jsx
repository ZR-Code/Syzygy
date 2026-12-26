export function Card({ title, className, ...rest }) {
  return (
    <article className={`card ${className ?? ''}`} {...rest}>
      <h2>{title}</h2>
      <p>Read <a href="#more">the rest</a> of it.</p>
    </article>
  );
}
